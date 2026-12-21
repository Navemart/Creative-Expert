/**
 * knowledgeExtraction.js — Phase 3 Knowledge Pipeline
 *
 * extractLesson(lessonId)  — full §0 + §1–10 extraction with atomic CAS save
 * extractDocument(docId)   — §0-only extraction for ai_documents
 *
 * Guards:
 *   - CAS: extraction_attempt_id + transcript_hash prevent race/duplicate runs
 *   - manual edit protection: takeaways_source='manual' blocks auto-overwrite
 *   - truncation: stop_reason !== 'end_turn' → no save
 *   - retry cap: 3 attempts before marking 'failed'
 */

import Anthropic from '@anthropic-ai/sdk';
import crypto from 'crypto';
import { sbService } from '../lib/supabase.js';

const anthropic = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });
const MODEL = 'claude-sonnet-4-6';
const MAX_TOKENS = 16000;
const MAX_RETRIES = 3;

// ── Prompt v0.3 ───────────────────────────────────────────────────────────────
const SYSTEM_PROMPT_LESSON = `אתה מחלץ ידע מקצועי מתמלולי שיעורים של Creative Expert — מנטור מקצועי לעצמאיים.

**המטרה:** לייצר שני מסמכים מכל שיעור:
1. **Knowledge Map Entry (§0)** — רשומה קומפקטית (100–130 מילים בלבד) לניווט.
2. **Deep Knowledge (§1–§10)** — ידע מקצועי מלא, מובנה, מדויק.

---

### Source Guidance
- השתמש בכותרת השיעור כנקודת ייחוס לזיהוי שמות מתודולוגיות מדויקים.
- אם שם מתודולוגיה מופיע בכותרת — השתמש בו כפי שהוא (כולל ™️ אם קיים).
- אל תנחש ראשי תיבות, מספרים, נוסחאות או שמות — סמן ב-⚠️ [נדרש אימות: תיאור].

---

### Classification Table — לכל פריט ב-§5

| סוג | הגדרה | תווית |
|-----|--------|-------|
| סטנדרט מחייב | כלל עקרוני שחל תמיד | **סטנדרט מחייב** |
| המלצה | הכוונה מקצועית, לא חובה | **המלצה** |
| הרגל אישי | מה שנווה עושה עצמו | **דוגמה אישית** |
| דוגמה מדגימה | אנקדוטה להמחשה | **דוגמה מדגימה** |
| ביטוי רטורי | ניסוח דרמטי, לא נתון | **רטורי** |
| לא ברור | אי-ודאות לגיטימית | **⚠️ [נדרש אימות: תיאור]** |

אסור להציג הרגל אישי, דוגמה מדגימה, או ביטוי רטורי כסטנדרט מחייב.

---

### Uncertainty Handling
- אין לנחש ראשי תיבות, מספרים, נוסחאות — סמן: ⚠️ [נדרש אימות: תיאור]
- אם מסגרת כוללת N רכיבים — בדוק שבדיוק N רכיבים מופיעים בחילוץ
- פרטים מדוגמאות שונות לא יתערבבו

---

### Consistency Check (לפני הפלט הסופי)
1. ספור: "מסגרת X כוללת N רכיבים — בחילוץ יש M רכיבים"
2. אם M ≠ N — חזור ותקן
3. בדוק שאין משפט זהה (50+ תווים) בשני סעיפים שונים ב-§1–§10

---

## Output Format

הפלט מורכב משני חלקים מופרדים בתגיות XML:

\`\`\`
<knowledge_map>
...תוכן §0...
</knowledge_map>

<deep_knowledge>
...תוכן §1–§10...
</deep_knowledge>
\`\`\`

---

### §0 — Knowledge Map Entry (בתוך <knowledge_map>)

כתוב רשומה קומפקטית. **100–130 מילים בלבד — לא יותר.** כל שורה: מקסימום 10 מילים.

פורמט קבוע — אין לשנות את המבנה:

## §0 — Knowledge Map Entry: {כותרת השיעור}

**מה כולל:** {שורה אחת: מתודולוגיות/כלים/מסגרות עיקריות}
**בעיות שפותר:** {שורה אחת: הבעיה הספציפית שהידע מתמודד איתה}
**עקרונות:** {עיקרון 1} · {עיקרון 2} · {עיקרון 3}
**מתי להשתמש:** {שורה אחת: טריגר ספציפי בשיחה}
**מתי לא:** {חצי שורה: גבול ברור}

---

### §1–§10 — Deep Knowledge (בתוך <deep_knowledge>)

כתוב את עשרת הסעיפים הבאים. כלול את הניתוח, ההיגיון והשלבים — לא רק תוצרים.

#### §1 — תמצית מנהלים
שורה אחת: מה מלמד השיעור, מה הלומד ירוויח.

#### §2 — הידע הליבתי
הרעיון המרכזי, המסגרת הראשית, ההגדרות. כולל הנמקה מלאה.

#### §3 — מתודולוגיות וכלים
כל שיטה, מסגרת, מודל, תהליך עם מבנהו המדויק.

#### §4 — כללי החלטה
מתי להשתמש, מתי לא, כיצד לבחור — כולל הנמקה, שאלות הבהרה וצעדי היגיון.

#### §5 — סטנדרטים ומחויבויות
כללים, חובות, ציפיות — עם תווית (סטנדרט מחייב / המלצה / דוגמה אישית / דוגמה מדגימה / רטורי). כולל הנמקה מאחורי כל כלל.

#### §6 — יישום ושלבים מעשיים
צעדים, תהליכים, חומרים, לו"ז — רצף יישום מלא.

#### §7 — שאלות ואבחון
שאלות שנווה שואל, בעיות שחוזרות, אבחנות. כולל צעדי חשיבה.

#### §8 — דוגמאות ואנקדוטות
דוגמאות ספציפיות מהתמלול — ברור מאיפה הן (מנווה, מלקוח, היפותטי).

#### §9 — תנאים ומגבלות
מתי הידע לא ישים, חריגים, מקרי קצה.

#### §10 — קישורים לידע אחר
על מה הידע מסתמך, למה הוא מוביל, מה משלים אותו.`;

// §0-only prompt for ai_documents
const SYSTEM_PROMPT_DOCUMENT = `אתה מחלץ Knowledge Map Entry ממסמך ידע מקצועי של Creative Expert.

כתוב רשומת ניווט קומפקטית. **100–130 מילים בלבד.**

## Output Format

<knowledge_map>
## §0 — Knowledge Map Entry: {כותרת המסמך}

**מה כולל:** {שורה אחת: נושאים/מסגרות/כלים עיקריים}
**בעיות שפותר:** {שורה אחת: הבעיה הספציפית}
**עקרונות:** {עיקרון 1} · {עיקרון 2} · {עיקרון 3}
**מתי להשתמש:** {שורה אחת: טריגר ספציפי}
**מתי לא:** {חצי שורה: גבול ברור}
</knowledge_map>`;

// ── Helpers ───────────────────────────────────────────────────────────────────

function md5(text) {
  return crypto.createHash('md5').update(text).digest('hex');
}

export function parseOutput(text) {
  const mapMatch = text.match(/<knowledge_map>([\s\S]*?)<\/knowledge_map>/);
  const deepMatch = text.match(/<deep_knowledge>([\s\S]*?)<\/deep_knowledge>/);
  if (!mapMatch) throw new Error('Missing <knowledge_map> tag in model output');
  return {
    knowledge_map_md: mapMatch[1].trim(),
    takeaways_md: deepMatch ? deepMatch[1].trim() : null,
  };
}

// ── extractLesson ─────────────────────────────────────────────────────────────

export async function extractLesson(lessonId) {
  const sb = sbService();

  // 1. Load lesson
  const { data: lesson, error: fetchErr } = await sb
    .from('training_lessons')
    .select('id, title, transcript, takeaways_source, extraction_status, extraction_retry_count, transcript_hash')
    .eq('id', lessonId)
    .single();

  if (fetchErr || !lesson) {
    console.error(`[knowledgeExtraction] lesson not found: ${lessonId}`, fetchErr);
    return { ok: false, reason: 'not_found' };
  }

  if (!lesson.transcript || lesson.transcript.trim().length === 0) {
    console.warn(`[knowledgeExtraction] lesson ${lessonId} has no transcript — skipping`);
    return { ok: false, reason: 'no_transcript' };
  }

  // 2. Guard: manual edits must not be overwritten
  if (lesson.takeaways_source === 'manual') {
    console.warn(`[knowledgeExtraction] lesson ${lessonId} has manual takeaways — skipping auto-extraction`);
    return { ok: false, reason: 'manual_protected' };
  }

  // 3. Guard: retry cap
  if ((lesson.extraction_retry_count || 0) >= MAX_RETRIES) {
    console.error(`[knowledgeExtraction] lesson ${lessonId} hit retry cap (${MAX_RETRIES}) — marking failed`);
    await sb.from('training_lessons').update({ extraction_status: 'failed' }).eq('id', lessonId);
    return { ok: false, reason: 'retry_cap' };
  }

  const newHash = md5(lesson.transcript);

  // 4. CAS claim — set processing + attempt_id atomically
  // Only allow pending/stale/failed — not 'done' (attempt_id.is.null was too broad)
  // Use count to detect 0-row updates (Supabase doesn't error on 0 rows matched)
  const attemptId = crypto.randomUUID();
  const { error: claimErr, count: claimCount } = await sb
    .from('training_lessons')
    .update({
      extraction_status: 'processing',
      extraction_attempt_id: attemptId,
      extraction_started_at: new Date().toISOString(), // lets the sweep tell an orphaned claim from an in-flight one
      transcript_hash: newHash, // hash of the transcript this attempt used — a later edit shows as a mismatch, even after failures
    }, { count: 'exact' })
    .eq('id', lessonId)
    .in('extraction_status', ['pending', 'stale', 'failed']);

  if (claimErr || claimCount === 0) {
    console.warn(`[knowledgeExtraction] lesson ${lessonId} already being processed or not eligible — skipping`);
    return { ok: false, reason: 'concurrent_skip' };
  }

  // 5. Run extraction
  const userMessage = `להלן כותרת השיעור: ${lesson.title}\n\nלהלן התמלול המלא:\n\n${lesson.transcript}`;
  let response;
  try {
    response = await anthropic.messages.create({
      model: MODEL,
      max_tokens: MAX_TOKENS,
      system: SYSTEM_PROMPT_LESSON,
      messages: [{ role: 'user', content: userMessage }],
    });
  } catch (apiErr) {
    console.error(`[knowledgeExtraction] API error for lesson ${lessonId}:`, apiErr.message);
    await sb.from('training_lessons').update({
      extraction_status: 'failed',
      extraction_retry_count: (lesson.extraction_retry_count || 0) + 1,
      extraction_attempt_id: null,
      extraction_started_at: null,
    }).eq('id', lessonId).eq('extraction_attempt_id', attemptId);
    return { ok: false, reason: 'api_error', error: apiErr.message };
  }

  // 6. Truncation guard
  if (response.stop_reason !== 'end_turn') {
    console.error(`[knowledgeExtraction] lesson ${lessonId} truncated (stop_reason: ${response.stop_reason}) — not saving`);
    await sb.from('training_lessons').update({
      extraction_status: 'failed',
      extraction_retry_count: (lesson.extraction_retry_count || 0) + 1,
      extraction_attempt_id: null,
      extraction_started_at: null,
    }).eq('id', lessonId).eq('extraction_attempt_id', attemptId);
    return { ok: false, reason: 'truncated', stop_reason: response.stop_reason };
  }

  // 7. Parse output
  let parsed;
  try {
    parsed = parseOutput(response.content[0].text);
  } catch (parseErr) {
    console.error(`[knowledgeExtraction] parse error for lesson ${lessonId}:`, parseErr.message);
    await sb.from('training_lessons').update({
      extraction_status: 'failed',
      extraction_retry_count: (lesson.extraction_retry_count || 0) + 1,
      extraction_attempt_id: null,
      extraction_started_at: null,
    }).eq('id', lessonId).eq('extraction_attempt_id', attemptId);
    return { ok: false, reason: 'parse_error', error: parseErr.message };
  }

  // 8. Atomic CAS save — only if attempt_id matches and not manually protected
  // .or('takeaways_source.is.null,takeaways_source.eq.auto') handles NULL correctly
  // (neq('manual') alone misses NULL rows in PostgreSQL)
  const { error: saveErr } = await sb
    .from('training_lessons')
    .update({
      knowledge_map_md: parsed.knowledge_map_md,
      takeaways_md: parsed.takeaways_md,
      takeaways_source: 'auto',
      extraction_status: 'done',
      extraction_attempt_id: null,
      extraction_started_at: null,
      extraction_retry_count: 0,
      transcript_hash: newHash,
    })
    .eq('id', lessonId)
    .eq('extraction_attempt_id', attemptId)
    .or('takeaways_source.is.null,takeaways_source.eq.auto');

  if (saveErr) {
    console.error(`[knowledgeExtraction] save failed for lesson ${lessonId}:`, saveErr.message);
    return { ok: false, reason: 'save_error', error: saveErr.message };
  }

  // 9. Bump knowledge_version for cache invalidation
  await bumpKnowledgeVersion(sb);

  const usage = response.usage;
  console.log(`[knowledgeExtraction] ✅ lesson ${lessonId} (${lesson.title}) — input:${usage.input_tokens} output:${usage.output_tokens}`);

  return {
    ok: true,
    lessonId,
    input_tokens: usage.input_tokens,
    output_tokens: usage.output_tokens,
    cache_read: usage.cache_read_input_tokens || 0,
    knowledge_map_chars: parsed.knowledge_map_md.length,
    takeaways_chars: parsed.takeaways_md?.length || 0,
  };
}

// ── extractDocument ───────────────────────────────────────────────────────────

export async function extractDocument(docId) {
  const sb = sbService();

  const { data: doc, error: fetchErr } = await sb
    .from('ai_documents')
    .select('id, title, content, extraction_status, extraction_retry_count')
    .eq('id', docId)
    .single();

  if (fetchErr || !doc) {
    console.error(`[knowledgeExtraction] document not found: ${docId}`, fetchErr);
    return { ok: false, reason: 'not_found' };
  }

  if (!doc.content || doc.content.trim().length === 0) {
    return { ok: false, reason: 'no_content' };
  }

  if ((doc.extraction_retry_count || 0) >= MAX_RETRIES) {
    await sb.from('ai_documents').update({ extraction_status: 'failed' }).eq('id', docId);
    return { ok: false, reason: 'retry_cap' };
  }

  const newHash = md5(doc.content);
  const attemptId = crypto.randomUUID();

  const { error: claimErr } = await sb
    .from('ai_documents')
    .update({ extraction_status: 'processing', extraction_attempt_id: attemptId })
    .eq('id', docId)
    .or('extraction_status.in.(pending,stale,failed),extraction_attempt_id.is.null');

  if (claimErr) {
    return { ok: false, reason: 'concurrent_skip' };
  }

  const userMessage = `להלן כותרת המסמך: ${doc.title}\n\nלהלן תוכן המסמך:\n\n${doc.content}`;
  let response;
  try {
    response = await anthropic.messages.create({
      model: MODEL,
      max_tokens: 1200, // §0 only — much shorter
      system: SYSTEM_PROMPT_DOCUMENT,
      messages: [{ role: 'user', content: userMessage }],
    });
  } catch (apiErr) {
    await sb.from('ai_documents').update({
      extraction_status: 'failed',
      extraction_retry_count: (doc.extraction_retry_count || 0) + 1,
      extraction_attempt_id: null,
    }).eq('id', docId).eq('extraction_attempt_id', attemptId);
    return { ok: false, reason: 'api_error', error: apiErr.message };
  }

  if (response.stop_reason !== 'end_turn') {
    await sb.from('ai_documents').update({
      extraction_status: 'failed',
      extraction_retry_count: (doc.extraction_retry_count || 0) + 1,
      extraction_attempt_id: null,
    }).eq('id', docId).eq('extraction_attempt_id', attemptId);
    return { ok: false, reason: 'truncated' };
  }

  let parsed;
  try {
    parsed = parseOutput(response.content[0].text);
  } catch (parseErr) {
    await sb.from('ai_documents').update({
      extraction_status: 'failed',
      extraction_retry_count: (doc.extraction_retry_count || 0) + 1,
      extraction_attempt_id: null,
    }).eq('id', docId).eq('extraction_attempt_id', attemptId);
    return { ok: false, reason: 'parse_error' };
  }

  const { error: saveErr } = await sb
    .from('ai_documents')
    .update({
      knowledge_map_md: parsed.knowledge_map_md,
      extraction_status: 'done',
      extraction_attempt_id: null,
      extraction_retry_count: 0,
      content_hash: newHash,
    })
    .eq('id', docId)
    .eq('extraction_attempt_id', attemptId);

  if (saveErr) {
    return { ok: false, reason: 'save_error', error: saveErr.message };
  }

  await bumpKnowledgeVersion(sb);

  console.log(`[knowledgeExtraction] ✅ document ${docId} (${doc.title})`);
  return { ok: true, docId, knowledge_map_chars: parsed.knowledge_map_md.length };
}

// ── Helpers ───────────────────────────────────────────────────────────────────

async function bumpKnowledgeVersion(sb) {
  try {
    const { data } = await sb.from('app_settings').select('value').eq('key', 'knowledge_version').single();
    const next = String((parseInt(data?.value || '0', 10) + 1));
    await sb.from('app_settings').update({ value: next }).eq('key', 'knowledge_version');
  } catch (e) {
    console.warn('[knowledgeExtraction] could not bump knowledge_version:', e.message);
  }
}
