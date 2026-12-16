/**
 * Transcriptions API
 *  - YouTube  → free, via youtube-transcript (captions scrape)
 *  - Instagram → GetTranscribe (GETTRANSCRIBE_API_KEY); backup: Apify actor, then yt-dlp + Whisper
 *
 * Supabase table (run once):
 * ─────────────────────────────────────────────────────────────
 *  create table transcriptions (
 *    id         uuid primary key default gen_random_uuid(),
 *    user_id    text not null,
 *    platform   text not null default 'youtube',
 *    source_url text not null,
 *    transcript text,
 *    status     text not null default 'complete',
 *    created_at timestamptz default now()
 *  );
 *  alter table transcriptions enable row level security;
 *  create policy "open" on transcriptions
 *    for all using (true) with check (true);
 * ─────────────────────────────────────────────────────────────
 */

import { Router }       from 'express';
import { sbService } from '../lib/supabase.js';
import { requireUser } from '../middleware/requireAdmin.js';
import { transcribeWithGetTranscribe, cleanInstagramUrl } from '../lib/getTranscribe.js';
import OpenAI, { toFile } from 'openai';
import { execFile }     from 'child_process';
import { promisify }    from 'util';
import { randomUUID }   from 'crypto';
import { unlink, readFile } from 'fs/promises';
import { tmpdir }       from 'os';
import { join }         from 'path';

const execFileAsync = promisify(execFile);

const router = Router();

// ── Clients ───────────────────────────────────────────────────
// Service client + an explicit owner filter on every query (the caller is the verified token user).
const supabase = sbService();

const openai = process.env.OPENAI_API_KEY
  ? new OpenAI({ apiKey: process.env.OPENAI_API_KEY })
  : null;

// ── Platform detection ────────────────────────────────────────
function detectPlatform(url) {
  if (/instagram\.com/.test(url))        return 'instagram';
  if (/youtube\.com|youtu\.be/.test(url)) return 'youtube';
  return null;
}

// ── YouTube: extract video ID ─────────────────────────────────
function extractYoutubeId(url) {
  const m = url.match(
    /(?:youtube\.com\/(?:watch\?(?:.*&)?v=|shorts\/|embed\/|live\/)|youtu\.be\/)([a-zA-Z0-9_-]{11})/
  );
  return m ? m[1] : null;
}

// ── YouTube: transcribe via Apify pintostudio/youtube-transcript-scraper ──
const APIFY_TOKEN = process.env.APIFY_TOKEN;
const APIFY_BASE  = 'https://api.apify.com/v2';
const YT_ACTOR_ID = 'pintostudio~youtube-transcript-scraper';

async function transcribeYoutube(url) {
  if (!extractYoutubeId(url)) throw new Error('קישור YouTube לא תקין');
  if (!APIFY_TOKEN) throw new Error('APIFY_TOKEN חסר ב-.env');

  const res = await fetch(
    `${APIFY_BASE}/acts/${encodeURIComponent(YT_ACTOR_ID)}/run-sync-get-dataset-items?token=${APIFY_TOKEN}&timeout=120`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ videoUrl: url }),
    }
  );

  if (!res.ok) {
    const txt = await res.text().catch(() => '');
    throw new Error(`Apify שגיאה ${res.status}: ${txt.slice(0, 200)}`);
  }

  const raw = await res.json();

  function collectText(node) {
    if (!node) return [];
    if (typeof node === 'string') return node ? [node] : [];
    if (Array.isArray(node)) return node.flatMap(collectText);
    if (typeof node === 'object') {
      if (typeof node.text === 'string' && node.text.trim()) return [node.text.trim()];
      if (typeof node.content === 'string' && node.content.trim()) return [node.content.trim()];
      return Object.values(node).flatMap(collectText);
    }
    return [];
  }

  const texts = collectText(raw);
  if (texts.length > 0) return texts.join(' ');

  throw new Error('לא נמצא טקסט בתגובה מ-Apify — ייתכן שלסרטון אין כתוביות');
}

// ── Instagram: GetTranscribe, with the previous engine as backup ──
async function transcribeInstagram(url) {
  // No key yet → exactly the previous behavior.
  if (!process.env.GETTRANSCRIBE_API_KEY) return transcribeInstagramBackup(url);
  try {
    return await transcribeWithGetTranscribe(url);
  } catch (err) {
    if (!err.useBackup) throw err;
    console.warn('[IG] GetTranscribe failed — trying the backup engine');
    try {
      return await transcribeInstagramBackup(url);
    } catch (backupErr) {
      console.warn('[IG] Backup engine failed:', backupErr.message);
      throw err; // the main service's message is the clearer one
    }
  }
}

// ── Instagram backup: steadyfetch actor → transcript ─────────
// Then: yt-dlp → m4a → Whisper

const IG_ACTOR = 'steadyfetch~instagram-reel-transcript-scraper';
const YTDLP    = process.env.YTDLP_PATH || 'yt-dlp';

async function transcribeInstagramBackup(url) {
  if (!APIFY_TOKEN) throw new Error('APIFY_TOKEN חסר ב-.env');

  // ── Primary: Apify transcript actor ──────────────────────
  try {
    const res = await fetch(
      `${APIFY_BASE}/acts/${encodeURIComponent(IG_ACTOR)}/run-sync-get-dataset-items?token=${APIFY_TOKEN}&timeout=60`,
      { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ url }) }
    );
    if (res.ok) {
      const items = await res.json();
      const item  = Array.isArray(items) ? items[0] : null;
      if (item?.status === 'no_video_in_post') throw new Error('הקישור מצביע על פוסט תמונה — תמלול זמין רק לסרטונים ו-Reels');
      const transcript = item?.transcript?.trim();
      if (transcript) return transcript;
    }
    console.warn('[IG] Primary actor returned no transcript — trying yt-dlp fallback');
  } catch (e) {
    if (e.message.includes('פוסט תמונה')) throw e;
    console.warn('[IG] Primary actor failed:', e.message, '— trying yt-dlp fallback');
  }

  // ── Fallback: yt-dlp → m4a → Whisper ─────────────────────
  if (!openai) throw new Error('תמלול אינסטגרם נכשל — OPENAI_API_KEY נדרש לתמלול חלופי');

  const tmpFile = join(tmpdir(), `ig_${randomUUID()}.m4a`);
  const cookiesArg = process.env.IG_COOKIES_FILE
    ? ['--cookies', process.env.IG_COOKIES_FILE]
    : ['--cookies-from-browser', 'chrome'];

  try {
    await execFileAsync(YTDLP, [
      '--no-warnings', ...cookiesArg, '-f', 'bestaudio', '-o', tmpFile, '--no-playlist', url,
    ], { timeout: 90_000 });
  } catch (e) {
    if (e.code === 'ENOENT') throw new Error('yt-dlp לא מותקן בשרת — לא ניתן לתמלל רילס אינסטגרם. פנה למנהל המערכת להתקנת yt-dlp.');
    const raw = e.stderr || e.message || '';
    const errLines = raw.split('\n').filter(l => l.startsWith('ERROR:'));
    const errMsg = errLines.length ? errLines[0].replace('ERROR: [Instagram] ', '').trim() : raw.slice(0, 200);
    if (errMsg.includes('No video formats')) throw new Error('הקישור מצביע על פוסט תמונה — תמלול זמין רק לסרטונים ו-Reels');
    throw new Error(`הורדת הרeel נכשלה: ${errMsg}`);
  }

  try {
    const buffer = await readFile(tmpFile);
    const file   = await toFile(buffer, 'reel.m4a', { type: 'audio/mp4' });
    const resp   = await openai.audio.transcriptions.create({ file, model: 'whisper-1' });
    return resp.text;
  } finally {
    unlink(tmpFile).catch(() => {});
  }
}

// ── Save to Supabase ──────────────────────────────────────────
async function saveRow(payload) {
  if (!supabase) return null;
  const { data } = await supabase
    .from('transcriptions')
    .insert(payload)
    .select()
    .single();
  return data;
}

// ── POST /api/transcriptions ──────────────────────────────────
router.post('/', requireUser, async (req, res) => {
  let { url = '' } = req.body;
  const userId = req.userId;
  if (!url.trim())
    return res.status(400).json({ error: 'נדרש url' });

  const platform = detectPlatform(url.trim());
  if (!platform)
    return res.status(400).json({ error: 'קישור לא מזוהה — תומך ב-YouTube ואינסטגרם' });

  if (platform === 'instagram') {
    url = cleanInstagramUrl(url.trim());
    if (!url)
      return res.status(400).json({ error: 'הקישור לא תקין. העתיקו קישור לרילס או לפוסט וידאו מאינסטגרם.' });
  }

  try {
    const transcript = platform === 'instagram'
      ? await transcribeInstagram(url.trim())
      : await transcribeYoutube(url.trim());

    const payload = { user_id: userId, platform, source_url: url.trim(), status: 'complete', transcript };
    const saved   = await saveRow(payload);

    return res.json({
      data: saved ?? { id: crypto.randomUUID(), created_at: new Date().toISOString(), ...payload },
    });
  } catch (err) {
    const errMsg  = err.message || 'שגיאה בתמלול';
    const payload = { user_id: userId, platform: platform ?? 'unknown', source_url: url.trim(), status: 'error', transcript: errMsg };
    const saved   = await saveRow(payload);

    return res.json({
      data:  saved ?? { id: crypto.randomUUID(), created_at: new Date().toISOString(), ...payload },
      error: errMsg,
    });
  }
});

// ── GET /api/transcriptions: the caller's own rows (any ?userId= is ignored) ──
router.get('/', requireUser, async (req, res) => {
  const userId = req.userId;

  const { data, error } = await supabase
    .from('transcriptions')
    .select('*')
    .eq('user_id', userId)
    .order('created_at', { ascending: false });

  if (error) return res.status(500).json({ error: error.message });
  res.json({ data: data ?? [] });
});

// ── POST /api/transcriptions/:id/analyze ─────────────────────
// Requires `analysis text` column in the transcriptions table:
//   ALTER TABLE transcriptions ADD COLUMN IF NOT EXISTS analysis text;
router.post('/:id/analyze', requireUser, async (req, res) => {
  if (!openai)   return res.status(400).json({ error: 'OPENAI_API_KEY חסר ב-.env' });

  // Fetch transcript (+ cached analysis if exists). Only the owner's row: someone else's id → 404.
  const { data: row, error: fetchErr } = await supabase
    .from('transcriptions')
    .select('transcript, analysis')
    .eq('id', req.params.id)
    .eq('user_id', req.userId)
    .single();

  if (fetchErr || !row)  return res.status(404).json({ error: 'תמלול לא נמצא' });
  if (!row.transcript)   return res.status(400).json({ error: 'אין תמלול לניתוח' });

  // Return cached analysis (free, instant)
  if (row.analysis) return res.json({ analysis: row.analysis });

  try {
    const completion = await openai.chat.completions.create({
      model: 'gpt-4o-mini',
      temperature: 0.7,
      max_tokens: 900,
      messages: [
        {
          role: 'system',
          content: `אתה מומחה אסטרטגיית תוכן ליוצרים עצמאיים.
נתח את תמלול הסרטון וספק תשובה מסודרת עם שלושה חלקים בדיוק:

## סיכום
2-3 משפטים תמציתיים על הנושא המרכזי של הסרטון.

## הוקים ומסרים מרכזיים
- רשום 3-5 נקודות מפתח שהדובר הדגיש

## רעיונות לתוכן בהשראת הסרטון
- רשום 4-5 רעיונות קונקרטיים לפוסטים / רילס / סרטונים

ענה בעברית. היה תמציתי, מעשי וישיר.`,
        },
        {
          role: 'user',
          content: row.transcript.slice(0, 8000),
        },
      ],
    });

    const analysis = completion.choices[0].message.content;

    // Cache in Supabase
    await supabase
      .from('transcriptions')
      .update({ analysis })
      .eq('id', req.params.id)
      .eq('user_id', req.userId);

    res.json({ analysis });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ── DELETE /api/transcriptions/:id ───────────────────────────
router.delete('/:id', requireUser, async (req, res) => {
  // Only the owner's row; someone else's id deletes nothing and returns 404.
  const { data, error } = await supabase.from('transcriptions').delete()
    .eq('id', req.params.id).eq('user_id', req.userId).select('id');
  if (error) return res.status(500).json({ error: error.message });
  if (!data?.length) return res.status(404).json({ error: 'תמלול לא נמצא' });
  res.json({ success: true });
});

export default router;
