/**
 * verify_chat_e2e.mjs — אימות מה שנשמר ב-DB אחרי שיחה אמיתית דרך /chat (DEV בלבד)
 *
 * לא מבצע שיחה. מניח שהתקיימה שיחה דרך ה-UI ב-localhost עם משתמש הבדיקה,
 * וקורא את השיחה מ-ai_threads / ai_messages: לפי --thread=<id> אם ניתן (מומלץ — מזהה מדויק),
 * אחרת את השיחה האחרונה שלו.
 *
 * הרצה: node server/services/verify_chat_e2e.mjs [--thread=<id>]            — שאלה שדורשת Deep Knowledge (כלי)
 *        node server/services/verify_chat_e2e.mjs business [--thread=<id>]   — שאלה על הנתונים העסקיים של התלמיד
 */
import '../lib/env.js';
import { createClient } from '@supabase/supabase-js';

const MODE = process.argv.includes('business') ? 'business' : 'deep';
const THREAD_ID = process.argv.find(a => a.startsWith('--thread='))?.slice('--thread='.length) || null;
const EMAIL = 'dev-student-michal+clerk_test@example.com';
const sb = createClient(process.env.VITE_SUPABASE_URL, process.env.SUPABASE_SERVICE_KEY);

const results = [];
function record(name, expected, actual, ok) {
  const status = ok === null ? 'NOT_TESTED' : ok ? 'PASS' : 'FAIL';
  results.push({ name, expected, actual, status });
  console.log(`  ${status === 'PASS' ? '✅' : status === 'FAIL' ? '❌' : '⏭️ '} ${name}\n       צפוי:  ${expected}\n       בפועל: ${actual}`);
}

const r = await fetch(`https://api.clerk.com/v1/users?email_address=${encodeURIComponent(EMAIL)}`, {
  headers: { Authorization: `Bearer ${process.env.CLERK_SECRET_KEY}` },
});
const [user] = await r.json();
if (!user) { console.error(`משתמש הבדיקה ${EMAIL} לא קיים ב-Clerk DEV`); process.exit(1); }

let threadQuery = sb.from('ai_threads').select('id, title, user_id, updated_at').eq('user_id', user.id);
threadQuery = THREAD_ID
  ? threadQuery.eq('id', THREAD_ID)
  : threadQuery.order('updated_at', { ascending: false }).limit(1);
const { data: thread } = await threadQuery.maybeSingle();
record(THREAD_ID ? `השיחה ${THREAD_ID} קיימת ושייכת למשתמש הבדיקה` : 'קיימת שיחה של משתמש הבדיקה (האחרונה)',
  'שורה ב-ai_threads עם user_id של משתמש הבדיקה',
  thread ? `thread ${thread.id} ("${thread.title}")` : 'אין', !!thread);
if (!thread) process.exit(1);

const { data: msgs, error } = await sb.from('ai_messages')
  .select('role, content, model, input_tokens, output_tokens, cache_read_tokens, cache_write_tokens, stop_reason, tool_calls, created_at')
  .eq('thread_id', thread.id).order('created_at');
if (error) { record('קריאת ai_messages', 'שאילתה מצליחה', error.message, false); process.exit(1); }

const user_ = [...msgs].reverse().find(m => m.role === 'user');
const asst = [...msgs].reverse().find(m => m.role === 'assistant');
record('הודעת המשתמש נשמרה', 'שורת role=user', user_ ? `"${user_.content.slice(0, 120)}"` : 'אין', !!user_);
record('תשובת NaveAI נשמרה', 'שורת role=assistant עם תוכן', asst ? `${asst.content.length} תווים` : 'אין', !!asst?.content);
if (!asst) process.exit(1);

record('צריכת טוקנים נשמרה', 'model + input_tokens + output_tokens לא ריקים',
  `model=${asst.model} in=${asst.input_tokens} out=${asst.output_tokens} cache_read=${asst.cache_read_tokens} cache_write=${asst.cache_write_tokens} stop=${asst.stop_reason}`,
  !!asst.model && asst.input_tokens > 0 && asst.output_tokens > 0);

const calls = asst.tool_calls || [];
const deep = calls.find(c => c.name === 'get_lesson_knowledge' && c.ok);

if (MODE === 'business') {
  // Proof of access to the student's business data: numbers from the latest monthly report, read from the DB
  const { data: latest } = await sb.from('monthly_submissions')
    .select('month, total_income, price_quotes_sent, price_quotes_approved, closings_count, biggest_win')
    .eq('user_id', user.id).order('month', { ascending: false }).limit(1).maybeSingle();
  if (!latest) {
    record('התשובה מבוססת על הדיווח החודשי', 'דיווח קיים למשתמש הבדיקה', 'אין דיווח', null);
  } else {
    const income = Number(latest.total_income);
    const incomeForms = [String(income), income.toLocaleString('en-US')];
    const mentionsIncome = incomeForms.some(f => asst.content.includes(f));
    const mentionsQuotes = asst.content.includes(String(latest.price_quotes_sent)) && asst.content.includes(String(latest.price_quotes_approved));
    record('התשובה מבוססת על הדיווח החודשי', `התשובה מזכירה את ההכנסה (${incomeForms.join(' / ')}) ואת הצעות המחיר (${latest.price_quotes_approved}/${latest.price_quotes_sent}) מהדיווח של ${latest.month}`,
      `income=${mentionsIncome}, quotes=${mentionsQuotes}`, mentionsIncome && mentionsQuotes);
  }
  record('קריאות כלים נשמרו (אם היו)', 'tool_calls ריק או רשימה תקינה — נתוני התלמיד מגיעים מהקונטקסט, לא מכלי',
    calls.length ? JSON.stringify(calls.map(c => ({ name: c.name, ok: c.ok, source_ids: c.source_ids }))) : 'ללא קריאות כלים',
    Array.isArray(calls));
} else {
  record('קריאות כלים נשמרו', 'tool_calls עם לפחות קריאה אחת',
    calls.length ? JSON.stringify(calls.map(c => ({ round: c.round, name: c.name, input: c.input, ok: c.ok, result_chars: c.result_chars, source_ids: c.source_ids }))) : 'ריק',
    calls.length > 0);
  record('נשלף Deep Knowledge', "קריאת get_lesson_knowledge עם ok=true",
    deep ? `lesson_id=${deep.input.lesson_id}, ${deep.result_chars} תווים` : 'לא נמצאה', !!deep);
}

if (deep) {
  const id = deep.source_ids[0]?.replace('lesson:', '');
  const { data: lesson } = await sb.from('training_lessons').select('id, title, takeaways_md').eq('id', id).maybeSingle();
  record('מזהה מקור הידע קיים ב-DB', 'source_id מצביע על שיעור קיים עם takeaways_md',
    lesson ? `${lesson.id} — "${lesson.title}", takeaways_md=${lesson.takeaways_md?.length || 0} תווים` : `לא נמצא: ${id}`,
    !!lesson?.takeaways_md);
}

console.log('\n  ── תשובת NaveAI המלאה ──\n');
console.log(asst.content);
const c = s => results.filter(r => r.status === s).length;
console.log(`\n  סה"כ: PASS:${c('PASS')} FAIL:${c('FAIL')} NOT_TESTED:${c('NOT_TESTED')}\n`);
process.exit(c('FAIL') ? 1 : 0);
