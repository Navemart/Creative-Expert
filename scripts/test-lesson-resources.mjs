// Integration test (DEV only): lesson resources — file upload and links on a lesson page.
// Regression for: /api/lesson-resources was never mounted in server/index.js, so every upload and
// every added link answered 404 ("Cannot POST").
//   1) the DEV API already running on PORT (real ADMIN_USER_ID): the fictional test student is refused (403)
//   2) its own server on TEST_PORT with ADMIN_USER_ID = the fictional test student: upload → save → link →
//      list → rename → delete; then everything it created (rows and the storage object) is removed.
// node scripts/test-lesson-resources.mjs
import '../server/lib/env.js';
import { spawn } from 'child_process';
import { createClient } from '@supabase/supabase-js';

const DEV_PORT = Number(process.env.PORT);
const TEST_PORT = 3121;
const EMAIL = 'dev-student-michal+clerk_test@example.com';
const LESSON_ID = 'aaaaaaaa-de00-0000-0001-000000000003'; // [DEV] seed lesson
const sb = createClient(process.env.VITE_SUPABASE_URL, process.env.SUPABASE_SERVICE_KEY);
const clerk = (path, init = {}) => fetch(`https://api.clerk.com/v1${path}`, {
  ...init, headers: { Authorization: `Bearer ${process.env.CLERK_SECRET_KEY}`, 'Content-Type': 'application/json' },
}).then(async r => { const b = await r.json(); if (!r.ok) throw new Error(`Clerk ${path} ${r.status}`); return b; });

const results = [];
const check = (name, ok, detail = '') => { results.push(ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : `  — ${detail}`}`); };
const sleep = ms => new Promise(r => setTimeout(r, ms));

const [user] = await clerk(`/users?email_address=${encodeURIComponent(EMAIL)}`);
if (!user) throw new Error('test user missing — run scripts/dev-create-test-user.mjs');
const session = await clerk('/sessions', { method: 'POST', body: JSON.stringify({ user_id: user.id }) });
const jwt = async () => (await clerk(`/sessions/${session.id}/tokens`, { method: 'POST' })).jwt;

const created = [];
let storagePath = null;
let server = null;
try {
  // ── 1) running DEV API, the test student is not admin ──
  const base1 = `http://127.0.0.1:${DEV_PORT}`;
  const up = await fetch(`${base1}/api/lesson-resources/upload`, { method: 'POST', headers: { Authorization: `Bearer ${await jwt()}` } });
  const add = await fetch(`${base1}/api/lesson-resources/${LESSON_ID}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${await jwt()}` },
    body: JSON.stringify({ label: 'x', file_url: 'https://example.com', kind: 'link' }),
  });
  check('route is mounted (not 404) and a student cannot upload → 403', up.status === 403, `status ${up.status}`);
  check('a student cannot add a link → 403', add.status === 403, `status ${add.status}`);

  // ── 2) own server where the test student is admin ──
  server = spawn(process.execPath, ['server/index.js'], {
    env: { ...process.env, PORT: String(TEST_PORT), ADMIN_USER_ID: user.id }, stdio: ['ignore', 'ignore', 'ignore'],
  });
  const base = `http://127.0.0.1:${TEST_PORT}`;
  for (let i = 0; i < 60; i++) { try { if ((await fetch(`${base}/health`)).ok) break; } catch {} await sleep(500); }

  const form = new FormData();
  form.append('file', new Blob(['lesson resource test'], { type: 'text/plain' }), 'test-resource.txt');
  const upRes = await fetch(`${base}/api/lesson-resources/upload`, { method: 'POST', headers: { Authorization: `Bearer ${await jwt()}` }, body: form });
  const upBody = await upRes.json().catch(() => ({}));
  check('admin uploads a file → 200 with a public URL', upRes.ok && /\/lesson-files\/lesson-resources\//.test(upBody.url || ''), JSON.stringify(upBody));
  if (upBody.url) storagePath = upBody.url.split('/lesson-files/')[1];
  if (upBody.url) {
    const dl = await fetch(upBody.url);
    check('the uploaded file can be downloaded with the same content', dl.ok && (await dl.text()) === 'lesson resource test', `status ${dl.status}`);
  }

  const post = async body => fetch(`${base}/api/lesson-resources/${LESSON_ID}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${await jwt()}` }, body: JSON.stringify(body),
  });
  const fileRow = await post({ label: 'test-resource.txt', file_url: upBody.url, kind: 'file' });
  const fileBody = await fileRow.json().catch(() => ({}));
  if (fileBody.id) created.push(fileBody.id);
  check('the uploaded file is saved as a lesson resource', fileRow.ok && fileBody.lesson_id === LESSON_ID, JSON.stringify(fileBody));

  const linkRow = await post({ label: 'קישור בדיקה', file_url: 'https://example.com/test', kind: 'link' });
  const linkBody = await linkRow.json().catch(() => ({}));
  if (linkBody.id) created.push(linkBody.id);
  check('admin adds a link', linkRow.ok && linkBody.kind === 'link', JSON.stringify(linkBody));

  const list = await (await fetch(`${base}/api/lesson-resources/${LESSON_ID}`, { headers: { Authorization: `Bearer ${await jwt()}` } })).json();
  check('the lesson lists both new resources', Array.isArray(list) && created.every(id => list.some(r => r.id === id)), JSON.stringify(list));

  const ren = await fetch(`${base}/api/lesson-resources/${linkBody.id}`, {
    method: 'PATCH', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${await jwt()}` }, body: JSON.stringify({ label: 'שם חדש' }),
  });
  const { data: renamed } = await sb.from('lesson_resources').select('label').eq('id', linkBody.id).maybeSingle();
  check('admin renames a resource', ren.ok && renamed?.label === 'שם חדש', `status ${ren.status}, label ${renamed?.label}`);

  const del = await fetch(`${base}/api/lesson-resources/${linkBody.id}`, { method: 'DELETE', headers: { Authorization: `Bearer ${await jwt()}` } });
  const { data: gone } = await sb.from('lesson_resources').select('id').eq('id', linkBody.id).maybeSingle();
  check('admin deletes a resource', del.ok && !gone, `status ${del.status}`);
} finally {
  if (server) server.kill('SIGTERM');
  if (created.length) await sb.from('lesson_resources').delete().in('id', created);
  if (storagePath) await sb.storage.from('lesson-files').remove([decodeURIComponent(storagePath)]);
  await clerk(`/sessions/${session.id}/revoke`, { method: 'POST' }).catch(() => {});
}
const failed = results.filter(ok => !ok).length;
console.log(`\n${results.length - failed}/${results.length} passed`);
process.exit(failed ? 1 : 0);
