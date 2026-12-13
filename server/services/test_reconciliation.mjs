/**
 * test_reconciliation.mjs — בדיקת reconciliation אמיתית (DEV בלבד)
 *
 * כל שלב: שינויים ב-DB בזמן ששרת ה-DEV כבוי → הפעלת server/index.js האמיתי →
 * המתנה ל-startup sweep → עצירה → אימות ב-DB ובלוג השרת.
 *
 * שלב A: transcript שהשתנה; תפיסה יתומה (processing מלפני שעה); תפיסה פעילה (processing מעכשיו)
 * שלב B: תפיסה יתומה עם 2 ניסיונות קודמים (מגבלת ניסיונות); תפיסה יתומה על שיעור ידני
 *
 * הרצה: node server/services/test_reconciliation.mjs   (שרת ה-DEV חייב להיות כבוי)
 */
import '../lib/env.js';
import { createClient } from '@supabase/supabase-js';
import { spawn } from 'child_process';
import crypto from 'crypto';
import net from 'net';

const sb = createClient(process.env.VITE_SUPABASE_URL, process.env.SUPABASE_SERVICE_KEY);
const PORT = Number(process.env.PORT);
const CHANGED_ID = 'aaaaaaaa-de00-0000-0001-000000000002'; // הפוזיציה שלי — קצר, חילוץ זול
const STUCK_ID = 'aaaaaaaa-de00-0000-0001-000000000001';   // הסטנדרט היומי
const INFLIGHT_ID = 'aaaaaaaa-de00-0000-0001-000000000004'; // היהלום
const MARKER = 'תוספת לבדיקת reconciliation: משפט הפוזיציה חייב לכלול תוצאה מדידה ומסגרת זמן, למשל "תוך 30 יום".';
const SWEEP_TIMEOUT_MS = 5 * 60 * 1000;
const HOUR_AGO = () => new Date(Date.now() - 60 * 60 * 1000).toISOString();
const md5 = t => crypto.createHash('md5').update(t || '').digest('hex');

const results = [];
function record(name, action, expected, actual, ok) {
  const status = ok === null ? 'NOT_TESTED' : ok ? 'PASS' : 'FAIL';
  results.push({ name, status });
  const icon = status === 'PASS' ? '✅' : status === 'FAIL' ? '❌' : '⏭️ ';
  console.log(`  ${icon} ${name}\n       פעולה: ${action}\n       צפוי:  ${expected}\n       בפועל: ${actual}`);
}

const portFree = () => new Promise(res => {
  const s = net.createServer().once('error', () => res(false)).once('listening', () => s.close(() => res(true))).listen(PORT, '127.0.0.1');
});
const COLS = 'id, title, transcript, transcript_hash, knowledge_map_md, takeaways_md, takeaways_source, extraction_status, extraction_attempt_id, extraction_started_at, extraction_retry_count';
const readLesson = async id => (await sb.from('training_lessons').select(COLS).eq('id', id).single()).data;
const update = (id, fields) => sb.from('training_lessons').update(fields).eq('id', id);
const readVersion = async () => Number((await sb.from('app_settings').select('value').eq('key', 'knowledge_version').single()).data?.value);

async function runServerSweep(label) {
  const logLines = [];
  const server = spawn(process.execPath, ['server/index.js'], { env: { ...process.env, PORT: String(PORT) }, stdio: ['ignore', 'pipe', 'pipe'] });
  const outcome = await new Promise((resolve) => {
    const onData = buf => {
      for (const line of buf.toString().split('\n').filter(Boolean)) {
        logLines.push(line);
        if (/knowledge-sweep|knowledgeExtraction|listening/.test(line)) console.log(`    [server ${label}] ${line}`);
        if (/\[knowledge-sweep\] (done in|all lessons up-to-date)/.test(line)) resolve(true);
      }
    };
    server.stdout.on('data', onData);
    server.stderr.on('data', onData);
    server.on('exit', code => resolve(`server exited (${code})`));
    setTimeout(() => resolve('timeout'), SWEEP_TIMEOUT_MS);
  });
  server.kill('SIGTERM');
  await new Promise(r => { server.once('exit', r); setTimeout(r, 5000); });
  console.log('');
  return { outcome, logLines };
}

console.log('\n══ Reconciliation — שינויים בזמן שהשרת כבוי ══\n');

if (!(await portFree())) {
  record('שרת ה-DEV כבוי לפני הבדיקה', `בדיקת פורט ${PORT}`, 'פנוי', 'תפוס — שרת DEV רץ; ה-Realtime שלו יתפוס שינויים בזמן אמת', null);
  process.exit(0);
}
record('שרת ה-DEV כבוי לפני הבדיקה', `בדיקת פורט ${PORT}`, 'פנוי', 'פנוי', true);

const orig = {
  changed: await readLesson(CHANGED_ID),
  stuck: await readLesson(STUCK_ID),
  inflight: await readLesson(INFLIGHT_ID),
};
for (const [k, l] of Object.entries(orig)) {
  if (l.extraction_status !== 'done' || l.transcript_hash !== md5(l.transcript) || l.takeaways_source === 'manual') {
    record(`מצב התחלתי עקבי (${k})`, 'status/hash/takeaways_source לפני הבדיקה', 'status=done, hash=md5(transcript), לא ידני',
      `status=${l.extraction_status}, hash_ok=${l.transcript_hash === md5(l.transcript)}, source=${l.takeaways_source}`, null);
    process.exit(0);
  }
}

// ═════ שלב A ═════
console.log('── שלב A ──');
const versionBefore = await readVersion();
const newTranscript = `${orig.changed.transcript}\n\n${MARKER}`;
const stuckAttempt = crypto.randomUUID();
const inflightAttempt = crypto.randomUUID();
const inflightStarted = new Date().toISOString();
await update(CHANGED_ID, { transcript: newTranscript }); // hash נשאר הישן
await update(STUCK_ID, { extraction_status: 'processing', extraction_attempt_id: stuckAttempt, extraction_started_at: HOUR_AGO(), extraction_retry_count: 0 });
await update(INFLIGHT_ID, { extraction_status: 'processing', extraction_attempt_id: inflightAttempt, extraction_started_at: inflightStarted });
console.log(`  • "${orig.changed.title}": transcript שונה, hash ב-DB נשאר הישן`);
console.log(`  • "${orig.stuck.title}": processing מלפני שעה (תפיסה יתומה)`);
console.log(`  • "${orig.inflight.title}": processing מעכשיו (חילוץ פעיל)\n`);

const A = await runServerSweep('A');
record('A: startup sweep רץ והסתיים', 'הפעלת server/index.js והמתנה ל-[knowledge-sweep] done', 'הלוג מופיע לפני timeout',
  A.outcome === true ? 'הופיע' : String(A.outcome), A.outcome === true);

const changedLine = A.logLines.find(l => l.includes(`→ ${orig.changed.title}`));
record('A: שינוי transcript זוהה כ-hash_mismatch', 'שורת ה-sweep של השיעור בלוג', 'reason: hash_mismatch',
  changedLine || 'לא הופיע', !!changedLine?.includes('reason: hash_mismatch'));

const changedAfter = await readLesson(CHANGED_ID);
const hashOk = changedAfter.transcript_hash === md5(newTranscript);
record('A: הידע חולץ מחדש מה-transcript החדש', 'קריאת השיעור מה-DB',
  'status=done, hash=md5(חדש), §0 ו-§1–10 שונים מהקודמים',
  `status=${changedAfter.extraction_status}, hash_ok=${hashOk}, map_changed=${changedAfter.knowledge_map_md !== orig.changed.knowledge_map_md}, deep_changed=${changedAfter.takeaways_md !== orig.changed.takeaways_md}`,
  changedAfter.extraction_status === 'done' && hashOk && changedAfter.knowledge_map_md !== orig.changed.knowledge_map_md && changedAfter.takeaways_md !== orig.changed.takeaways_md);

const mentions = /30 יום|מדיד|מסגרת זמן/.test(changedAfter.takeaways_md || '');
record('A: הידע החדש משקף את התוספת', 'חיפוש "30 יום" / "מדיד" / "מסגרת זמן" ב-takeaways_md', 'לפחות מונח אחד', mentions ? 'מופיע' : 'לא מופיע', mentions);

const releasedLine = A.logLines.find(l => l.includes(`released stuck claim: ${orig.stuck.title}`));
const stuckAfter = await readLesson(STUCK_ID);
record('A: תפיסה יתומה שוחררה וחולצה מחדש', 'processing מלפני שעה → sweep',
  'לוג "released stuck claim", ואחר כך status=done, attempt_id=null, started_at=null, retry=0',
  `log=${releasedLine ? 'yes' : 'no'}, status=${stuckAfter.extraction_status}, attempt=${stuckAfter.extraction_attempt_id}, started_at=${stuckAfter.extraction_started_at}, retry=${stuckAfter.extraction_retry_count}`,
  !!releasedLine && stuckAfter.extraction_status === 'done' && !stuckAfter.extraction_attempt_id && !stuckAfter.extraction_started_at && stuckAfter.extraction_retry_count === 0);

const inflightAfter = await readLesson(INFLIGHT_ID);
record('A: חילוץ פעיל לא נקטע', 'processing שהתחיל עכשיו → sweep',
  'status=processing, אותו attempt_id, אין לוג שחרור',
  `status=${inflightAfter.extraction_status}, same_attempt=${inflightAfter.extraction_attempt_id === inflightAttempt}, released_log=${A.logLines.some(l => l.includes(`released stuck claim: ${orig.inflight.title}`))}`,
  inflightAfter.extraction_status === 'processing' && inflightAfter.extraction_attempt_id === inflightAttempt
    && !A.logLines.some(l => l.includes(`released stuck claim: ${orig.inflight.title}`)));

const versionAfter = await readVersion();
record('A: knowledge_version עלה (ביטול cache)', 'השוואה לפני/אחרי', 'אחרי > לפני', `${versionBefore} → ${versionAfter}`, versionAfter > versionBefore);

// ═════ שלב B ═════
console.log('\n── שלב B ──');
const stuckB = await readLesson(STUCK_ID);
const capAttempt = crypto.randomUUID();
const manualAttempt = crypto.randomUUID();
await update(CHANGED_ID, { transcript: orig.changed.transcript }); // ניקוי שלב A — יחולץ מחדש ב-sweep הזה
await update(STUCK_ID, { extraction_status: 'processing', extraction_attempt_id: capAttempt, extraction_started_at: HOUR_AGO(), extraction_retry_count: 2 });
await update(INFLIGHT_ID, { extraction_status: 'processing', extraction_attempt_id: manualAttempt, extraction_started_at: HOUR_AGO(), takeaways_source: 'manual' });
console.log(`  • "${orig.stuck.title}": processing יתום עם 2 ניסיונות קודמים`);
console.log(`  • "${orig.inflight.title}": processing יתום, takeaways_source=manual\n`);

const B = await runServerSweep('B');
record('B: startup sweep רץ והסתיים', 'הפעלה שנייה של השרת', 'הלוג מופיע לפני timeout',
  B.outcome === true ? 'הופיע' : String(B.outcome), B.outcome === true);

const capAfter = await readLesson(STUCK_ID);
record('B: מגבלת ניסיונות — הקריסה נספרת ונעצר ב-3', 'processing יתום עם retry=2 → sweep',
  'status=failed, retry=3, attempt_id=null, הידע לא חולץ מחדש',
  `status=${capAfter.extraction_status}, retry=${capAfter.extraction_retry_count}, attempt=${capAfter.extraction_attempt_id}, map_unchanged=${capAfter.knowledge_map_md === stuckB.knowledge_map_md}`,
  capAfter.extraction_status === 'failed' && capAfter.extraction_retry_count === 3 && !capAfter.extraction_attempt_id && capAfter.knowledge_map_md === stuckB.knowledge_map_md);

const manualAfter = await readLesson(INFLIGHT_ID);
record('B: שיעור ידני לא נגעו בו', 'processing יתום על שיעור takeaways_source=manual → sweep',
  'status=processing, אותו attempt_id, takeaways_md ללא שינוי',
  `status=${manualAfter.extraction_status}, same_attempt=${manualAfter.extraction_attempt_id === manualAttempt}, takeaways_unchanged=${manualAfter.takeaways_md === orig.inflight.takeaways_md}`,
  manualAfter.extraction_status === 'processing' && manualAfter.extraction_attempt_id === manualAttempt && manualAfter.takeaways_md === orig.inflight.takeaways_md);

const restored = await readLesson(CHANGED_ID);
record('B: ה-transcript המקורי הוחזר וחולץ מחדש', 'החזרת transcript מקורי בזמן שהשרת כבוי → sweep',
  'status=done, hash=md5(מקורי)', `status=${restored.extraction_status}, hash_ok=${restored.transcript_hash === md5(orig.changed.transcript)}`,
  restored.extraction_status === 'done' && restored.transcript_hash === md5(orig.changed.transcript));

// ── ניקוי: החזרת שני השיעורים למצב done עם הידע הקיים ───────────────────────
await update(STUCK_ID, { extraction_status: 'done', extraction_attempt_id: null, extraction_started_at: null, extraction_retry_count: 0 });
await update(INFLIGHT_ID, { extraction_status: 'done', extraction_attempt_id: null, extraction_started_at: null, takeaways_source: orig.inflight.takeaways_source });
console.log('\n  ניקוי: השיעורים הוחזרו ל-done עם הידע הקיים, takeaways_source המקורי הוחזר');

const c = s => results.filter(r => r.status === s).length;
console.log(`\n  סה"כ: PASS:${c('PASS')} FAIL:${c('FAIL')} NOT_TESTED:${c('NOT_TESTED')}\n`);
process.exit(c('FAIL') ? 1 : 0);
