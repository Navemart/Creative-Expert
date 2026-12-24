// NaveAI chat: (1) the answer and its cost are saved although the instance stops when the response ends
// or the student leaves; (2) attached documents reach the model, or are refused with a clear message.
// DEV only, real model calls (~$0.5), fictitious users only. Spawns its own servers on TEST_PORT (default 3141).
//   node server/services/test_chat_save_and_documents.mjs [save|docs]
// TEST_SERVER_ROOT=<other checkout> runs the same checks against another version of the server.
import '../lib/env.js';
import { spawn } from 'child_process';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';
import { createClient } from '@supabase/supabase-js';
import JSZip from 'jszip';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = process.env.TEST_SERVER_ROOT || join(HERE, '../..');
const PORT = process.env.TEST_PORT || '3141';
const BASE = `http://127.0.0.1:${PORT}/api/nave-ai`;
const NAVE_AI_ID = 'c75373cc-18d4-4bab-b932-96605bacf5af';
const only = process.argv[2];
const sb = createClient(process.env.VITE_SUPABASE_URL, process.env.SUPABASE_SERVICE_KEY);
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
let failed = 0;
const check = (name, ok, detail = '') => { if (!ok) failed++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`); };

const clerk = async (path, init = {}) => {
  const r = await fetch(`https://api.clerk.com/v1${path}`, { ...init, headers: { Authorization: `Bearer ${process.env.CLERK_SECRET_KEY}`, 'Content-Type': 'application/json' } });
  if (!r.ok) throw new Error(`Clerk ${path} ${r.status}`);
  return r.json();
};
async function student(email) {
  let [u] = await clerk(`/users?email_address=${encodeURIComponent(email)}`);
  // Active profile for both, so a refusal below is about the conversation and not about membership.
  u ||= await clerk('/users', { method: 'POST', body: JSON.stringify({ email_address: [email], first_name: 'בדיקה', skip_password_requirement: true, public_metadata: { is_fictional: true, env: 'dev' } }) });
  const { data: p } = await sb.from('student_profiles').select('user_id').eq('user_id', u.id).maybeSingle();
  if (!p) { const { error } = await sb.from('student_profiles').insert({ user_id: u.id, display_name: 'בדיקה (פיקטיבי)', member_status: 'active' }); if (error) throw error; }
  const s = await clerk('/sessions', { method: 'POST', body: JSON.stringify({ user_id: u.id }) });
  return { id: u.id, token: async () => (await clerk(`/sessions/${s.id}/tokens`, { method: 'POST' })).jwt };
}

let server;
let log = '';
async function start({ fakeVercel = false, env = {} } = {}) {
  log = '';
  const args = [...(fakeVercel ? ['--import', join(HERE, 'fake_vercel_instance.mjs')] : []), 'server/index.js'];
  const proc = spawn(process.execPath, args, { cwd: ROOT, env: { ...process.env, PORT, ...env } });
  server = proc;
  proc.exited = new Promise(r => proc.once('exit', r));
  for (const s of [proc.stdout, proc.stderr]) s.on('data', d => { log += d; });
  for (let i = 0; i < 100; i++) { if (await fetch(`http://127.0.0.1:${PORT}/api/health`).then(() => true, () => false)) return; await sleep(200); }
  throw new Error(`server did not start\n${log.slice(-1500)}`);
}
async function stop() { server.kill('SIGTERM'); await Promise.race([server.exited, sleep(5000)]); }

const threads = [];
async function newThread(user) {
  const { data, error } = await sb.from('ai_threads').insert({ user_id: user.id, title: 'בדיקת שמירה ומסמכים' }).select('id').single();
  if (error) throw error;
  threads.push(data.id);
  return data.id;
}
async function send(user, threadId, text, docs = [], { leaveAfterFirstText = false, history = [], extraDocs = [] } = {}) {
  const ctrl = new AbortController();
  const content = [text, ...docs.map(d => `[מסמך: ${d.name}]`)].filter(Boolean).join('\n');
  const res = await fetch(`${BASE}/chat`, {
    method: 'POST', signal: ctrl.signal,
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${await user.token()}` },
    body: JSON.stringify({ messages: [...history, { role: 'user', content }], lastUserText: text, documentAttachments: [...docs, ...extraDocs], agentId: NAVE_AI_ID, threadId }),
  });
  if (!res.ok) return { status: res.status, ...(await res.json().catch(() => ({}))) };
  let raw = '';
  try {
    for await (const c of res.body.pipeThrough(new TextDecoderStream())) {
      raw += c;
      if (leaveAfterFirstText && raw.includes('"text"')) { ctrl.abort(); break; }
    }
  } catch { /* left the page */ }
  const events = raw.split('\n').filter(l => l.startsWith('data: {')).flatMap(l => { try { return [JSON.parse(l.slice(6))]; } catch { return []; } });
  return { status: 200, text: events.findLast(e => e.final)?.final ?? events.map(e => e.text || '').join(''), done: raw.includes('[DONE]') };
}
async function saved(threadId) {
  const { data: msgs } = await sb.from('ai_messages').select('role, content, images, stop_reason, usage_detail').eq('thread_id', threadId);
  const { data: ledger } = await sb.from('nave_ai_usage').select('status, cost_usd, reserved_usd, model_calls, stop_reason').eq('thread_id', threadId);
  return { users: msgs.filter(m => m.role === 'user'), answers: msgs.filter(m => m.role === 'assistant'), ledger };
}
function checkSaved(label, s) {
  check(`${label}: exactly one question and one non-empty answer in the history`, s.users.length === 1 && s.answers.length === 1 && !!s.answers[0]?.content, `${s.users.length}/${s.answers.length}, ${s.answers[0]?.content?.length ?? 0} chars`);
  const l = s.ledger[0];
  check(`${label}: one ledger row with the real cost, equal to the message's cost`,
    s.ledger.length === 1 && l.status === 'final' && Number(l.cost_usd) > 0 && Math.abs(Number(l.cost_usd) - Number(s.answers[0]?.usage_detail?.cost_usd)) < 1e-5,
    `${l?.status}, $${l?.cost_usd ?? l?.reserved_usd}`);
}

// ── fictitious documents ──
const b64 = (x) => Buffer.from(x).toString('base64');
function pdf(line) {
  const stream = `BT /F1 16 Tf 60 700 Td (${line}) Tj ET`;
  const objs = ['<</Type/Catalog/Pages 2 0 R>>', '<</Type/Pages/Kids[3 0 R]/Count 1>>',
    '<</Type/Page/Parent 2 0 R/MediaBox[0 0 612 792]/Contents 4 0 R/Resources<</Font<</F1 5 0 R>>>>>>',
    `<</Length ${stream.length}>>\nstream\n${stream}\nendstream`, '<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>'];
  let out = '%PDF-1.4\n'; const at = [];
  objs.forEach((o, i) => { at.push(out.length); out += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const xref = out.length;
  return `${out}xref\n0 6\n0000000000 65535 f \n${at.map(a => `${String(a).padStart(10, '0')} 00000 n \n`).join('')}trailer<</Size 6/Root 1 0 R>>\nstartxref\n${xref}\n%%EOF`;
}
async function docx(line) {
  const z = new JSZip();
  z.file('[Content_Types].xml', '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>');
  z.file('_rels/.rels', '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="r1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>');
  z.file('word/document.xml', `<?xml version="1.0"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>${line}</w:t></w:r></w:p></w:body></w:document>`);
  return z.generateAsync({ type: 'nodebuffer' });
}
const win1255 = (s) => Buffer.from([...s].map(c => { const n = c.charCodeAt(0); return n >= 0x5d0 && n <= 0x5ea ? n - 0x5d0 + 0xe0 : n; }));

const A = await student('dev-student-michal+clerk_test@example.com');
const B = await student('dev-student-dana+clerk_test@example.com');
try {
  if (only !== 'docs') {
    console.log('\n— instance stops when the response ends / the student leaves —');
    for (const [label, opts, env] of [
      ['full answer', {}, {}],
      ['student leaves mid-answer', { leaveAfterFirstText: true }, {}],
      ['model stream breaks mid-answer', {}, { TEST_CUT_STREAM: '12' }],
    ]) {
      const t = await newThread(A);
      await start({ fakeVercel: true, env });
      const r = await send(A, t, 'כתוב לי שלושה משפטים על איך לפתוח שיחת מכירה', [], opts);
      await Promise.race([server.exited, sleep(120_000)]);
      check(`${label}: instance stopped by itself`, log.includes('[fake-vercel] instance stopped'));
      const s = await saved(t);
      checkSaved(label, s);
      if (env.TEST_CUT_STREAM) check(`${label}: saved text is what the student saw, marked as an error`, !!s.answers[0]?.content && r.text.startsWith(s.answers[0].content) && s.answers[0].stop_reason === 'error');
      await stop();
    }
  }
  if (only !== 'save') {
    console.log('\n— documents —');
    await start();
    const ask = 'מה שם הלקוח ומה הסכום הכולל שמופיעים במסמך? ענה במשפט אחד.';
    const good = [
      { name: 'הצעת מחיר.pdf', data: b64(pdf('Client: Zolmira Studio. Total price: 48,731 ILS')), expect: /zolmira/i },
      { name: 'הצעה.docx', data: (await docx('לקוח: סטודיו זולמירה. סכום כולל: 48,731 ש״ח')).toString('base64'), expect: /זולמירה/ },
      { name: 'טבלה.csv', data: win1255('לקוח,סכום כולל\nסטודיו זולמירה,48731\n').toString('base64'), expect: /זולמירה/ },
      { name: 'notes.md', data: b64('# סיכום\nלקוח: סטודיו זולמירה\nסכום כולל: 48,731 ש״ח'), expect: /זולמירה/ },
    ];
    for (const { expect, ...doc } of good) {
      const t = await newThread(A);
      const r = await send(A, t, ask, [doc]);
      check(`${doc.name}: the answer uses the document`, r.status === 200 && r.done && expect.test(r.text) && /48,?731/.test(r.text), (r.text || r.message || '').slice(0, 90));
      const s = await saved(t);
      checkSaved(doc.name, s);
      check(`${doc.name}: history has the file name, not its content`, s.users[0]?.content === `${ask}\n[מסמך: ${doc.name}]` && !s.users[0]?.images);
    }
    const history = [
      { role: 'user', content: `מה הסכום בהצעה?\n[מסמך: ${good[1].name}]` },
      { role: 'assistant', content: 'הסכום הכולל בהצעה הוא 48,731 ש״ח.' },
    ];
    const follow = 'מה שם הלקוח שכתוב במסמך? ענה במשפט אחד.';
    let r = await send(A, await newThread(A), follow, [], { history, extraDocs: [{ name: good[1].name, data: good[1].data, turn: 0 }] });
    check('follow-up in the open chat: still reads the earlier document', /זולמירה/.test(r.text), r.text?.slice(0, 90));
    r = await send(A, await newThread(A), follow, [], { history });
    check('follow-up after reopening the chat: asks to attach again, does not take back the earlier answer', /לצרף|תצרפ|צרפ|צרף/.test(r.text) && !/המצאתי|לא נלקח|טעות|סליחה|מתנצל/.test(r.text), r.text?.slice(0, 200));

    check('no document content in the server log', !/48,?731/.test(log));

    const bad = [
      ['unsupported type', { name: 'גיליון.xlsx', data: b64('x') }],
      ['broken PDF', { name: 'שבור.pdf', data: b64('%PDF-1.4 broken') }],
      ['not a PDF', { name: 'מזויף.pdf', data: b64('hello') }],
      ['broken docx', { name: 'שבור.docx', data: b64('hello') }],
      ['empty file', { name: 'ריק.txt', data: '' }],
      ['too long', { name: 'ארוך.txt', data: b64('מסמך ארוך מאוד על עיצוב ומיתוג. '.repeat(9000)) }],
    ];
    const t = await newThread(A);
    for (const [label, doc] of bad) {
      const r = await send(A, t, ask, [doc]);
      check(`${label}: refused with a message`, r.status === 400 && r.error === 'attachment' && /[א-ת]/.test(r.message), r.message);
    }
    const s = await saved(t);
    check('refused documents: nothing saved, nothing charged', !s.users.length && !s.answers.length && !s.ledger.length);

    const other = await send(B, t, ask, [{ name: good[3].name, data: good[3].data }]);
    check("another student's conversation → 403", other.status === 403);
    const peek = await fetch(`${BASE}/threads/${t}/messages`, { headers: { Authorization: `Bearer ${await B.token()}` } });
    check("another student's history → 403", peek.status === 403);
    await stop();
  }
} finally {
  if (server && server.exitCode === null) await stop();
  if (threads.length) await sb.from('ai_threads').delete().in('id', threads);
}
console.log(failed ? `\n${failed} FAILED` : '\nALL PASS');
process.exit(failed ? 1 : 0);
