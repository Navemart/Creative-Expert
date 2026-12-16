// GetTranscribe: transcribes public Instagram videos (https://www.gettranscribe.ai/api-documentation/documentation).
// Server only: the key (GETTRANSCRIBE_API_KEY) must never reach the browser.
//
// The service is asynchronous: create a job → poll it → read the finished transcript.
// A finished job uses paid minutes. A new job is created only after the previous one has failed
// (failed jobs are not charged), never while an earlier one may still be running.

const BASE       = 'https://api.gettranscribe.ai';
const POLL_MS    = 3_000;   // the docs recommend every 2–5 seconds
const TIMEOUT_MS = 180_000; // leaves room for the backup engine inside the 300s Vercel limit
const REQUEST_MS = 20_000;
const MAX_JOBS   = 3;       // seen live: an Instagram download fails at random and works on the next try

// message: Hebrew, shown to the student. useBackup: whether another engine could still succeed.
export class GetTranscribeError extends Error {
  constructor(message, { useBackup }) {
    super(message);
    this.useBackup = useBackup;
  }
}

const unavailable = () => new GetTranscribeError('שירות התמלול לא זמין כרגע. נסו שוב בעוד כמה דקות.', { useBackup: true });
const quota       = () => new GetTranscribeError('מכסת התמלולים של המערכת נוצלה. פנו לצוות כדי לחדש אותה.', { useBackup: true });
const timedOut    = () => new GetTranscribeError('התמלול לוקח יותר זמן מהרגיל. נסו שוב בעוד כמה דקות.', { useBackup: false });
const noSpeech    = () => new GetTranscribeError('לא נמצא דיבור בסרטון הזה, ולכן אין מה לתמלל.', { useBackup: false });

// The docs list the failure kinds but not the exact error_code values, so match on the words.
function errorFromText(text) {
  if (/rate.?limit|too many requests/i.test(text)) return unavailable();
  // Seen live: DownloadFailed lists every possible cause ("private, deleted, or temporarily
  // unavailable"), so it must not be reported as private, and the backup may still get the video.
  if (/DownloadFailed|unable to download/i.test(text))
    return new GetTranscribeError('לא הצלחנו להוריד את הסרטון מאינסטגרם. בדקו שהחשבון ציבורי ושהסרטון קיים, ונסו שוב בעוד כמה דקות.', { useBackup: true });
  if (/insufficient|balance|quota|credits|limit ?(?:reached|exceeded)|reached your .*limit|exceed\w* .*limit|upgrade your plan/i.test(text)) return quota();
  if (/private|login|restricted|not accessible/i.test(text))
    return new GetTranscribeError('הסרטון פרטי או מוגבל. אפשר לתמלל רק סרטונים מחשבון ציבורי.', { useBackup: false });
  if (/no (?:audio|speech)|without audio/i.test(text)) return noSpeech();
  if (/too (?:large|long|big)/i.test(text))
    return new GetTranscribeError('הסרטון גדול מדי לתמלול.', { useBackup: false });
  if (/no video|image post|not a video/i.test(text))
    return new GetTranscribeError('הקישור מצביע על פוסט תמונה. אפשר לתמלל רק סרטונים ורילסים.', { useBackup: false });
  if (/invalid url|unsupported url|not found|(?:video|post|reel|content) (?:is )?(?:unavailable|not available)|deleted|removed/i.test(text))
    return new GetTranscribeError('הסרטון לא נמצא. בדקו שהקישור נכון ושהסרטון עדיין קיים.', { useBackup: true });
  return null;
}

async function call(path, init = {}, requestMs = REQUEST_MS) {
  let res;
  try {
    res = await fetch(`${BASE}${path}`, {
      ...init,
      headers: { 'Content-Type': 'application/json', 'x-api-key': process.env.GETTRANSCRIBE_API_KEY },
      signal: AbortSignal.timeout(requestMs),
    });
  } catch (e) {
    console.error(`[GetTranscribe] ${path} unreachable:`, e.message);
    throw Object.assign(unavailable(), { transient: true, noAnswer: e.name === 'TimeoutError' });
  }
  const body = await res.json().catch(() => null);
  if (res.ok && body) return body;

  console.error(`[GetTranscribe] ${path} → ${res.status}:`, String(body?.message || '').slice(0, 300));
  if (res.status === 402) throw quota();
  if (res.status === 429 || res.status >= 500 || res.ok) throw Object.assign(unavailable(), { transient: true });
  // 401 = wrong key: our configuration problem, not something the student can fix.
  if (res.status === 401) throw unavailable();
  throw errorFromText(`${body?.data?.name || ''} ${body?.message || ''}`) || unavailable();
}

const wait = ms => new Promise(r => setTimeout(r, ms));

// Returns the transcript text in the language spoken in the video (detected by the service).
export async function transcribeWithGetTranscribe(url, { pollMs = POLL_MS, timeoutMs = TIMEOUT_MS, requestMs = REQUEST_MS } = {}) {
  const deadline = Date.now() + timeoutMs;
  const outOfTime = () => Date.now() + pollMs >= deadline;

  // Reading is free, so a momentary failure while polling is retried until the deadline.
  async function read(path) {
    for (;;) {
      try {
        return await call(path, {}, requestMs);
      } catch (e) {
        if (!e.transient || outOfTime()) throw e;
        await wait(pollMs);
      }
    }
  }

  // Seen live: the service did not answer the create request, yet ran (and charged) the job two
  // minutes later. So on no answer we look for that job instead of giving up or creating another.
  async function createJob() {
    const since = Date.now() - 5_000; // small allowance for clock differences
    try {
      return await call('/transcription-jobs', { method: 'POST', body: JSON.stringify({ url, source: 'api' }) }, requestMs);
    } catch (e) {
      if (!e.noAnswer) throw e;
      while (!outOfTime()) {
        await wait(pollMs);
        const { data = [] } = await read('/transcription-jobs?$limit=20&$sort[created_at]=-1');
        const job = data.find(j => j.url === url && new Date(j.created_at) >= since);
        if (job) return job;
      }
      throw e;
    }
  }

  async function runJob() {
    let job = await createJob();
    while (job.status !== 'completed') {
      if (job.status === 'failed') {
        const reason = `${job.error_code || ''} ${job.error_message || ''}`;
        console.error(`[GetTranscribe] job ${job.id} failed:`, reason.slice(0, 300));
        throw Object.assign(errorFromText(reason) || unavailable(), { retry: /DownloadFailed|unable to download/i.test(reason) });
      }
      if (outOfTime()) {
        console.error(`[GetTranscribe] job ${job.id} still ${job.status} at the time limit`);
        throw timedOut();
      }
      await wait(pollMs);
      job = await read(`/transcription-jobs/${job.id}`);
    }
    return job;
  }

  let job;
  for (let n = 1; !job; n++) {
    try {
      job = await runJob();
    } catch (e) {
      if (!e.retry || n >= MAX_JOBS || outOfTime()) throw e;
      await wait(pollMs);
    }
  }

  const result = await read(`/transcriptions/${job.transcription_id}`);
  const text = (result.transcription || result.original_transcription || '').trim();
  // Seen live on two music-only reels: the engine invents this sentence when nobody speaks.
  if (!text || /^thanks for watching[.!]*$/i.test(text)) throw noSpeech();
  return text;
}

// Accepts only links to an Instagram video post and returns a clean link without tracking
// parameters, or null. Anything else never leaves our server.
export function cleanInstagramUrl(raw) {
  let url;
  try {
    url = new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`);
  } catch {
    return null;
  }
  if (!/^(?:www\.|m\.)?instagram\.com$/i.test(url.hostname)) return null;
  const path = url.pathname.match(/^\/(?:[\w.]+\/)?(?:p|reel|reels|tv)\/[\w-]+(?=\/|$)|^\/stories\/[\w.]+\/\d+(?=\/|$)/);
  return path ? `https://www.instagram.com${path[0]}/` : null;
}
