// Closed-beta allowlist tests (DEV only, no model call — runs without Anthropic credit).
// app_settings.nave_ai_allowlist: row missing → every active student; row present → only the listed ids
// (empty = nobody); the admin is exempt; NaveAI agent only; settings unreadable → NaveAI refused.
// Uses the fictional test student and restores app_settings at the end. Stop the DEV API first.
// node server/services/test_beta_allowlist.mjs
import '../lib/env.js';
import net from 'net';
import { spawn } from 'child_process';
import { createClient } from '@supabase/supabase-js';
import { randomUUID } from 'crypto';
import { ALLOWLIST_KEY, SETTING_KEYS, MESSAGES, reserveUsage, finalizeUsage, invalidateSettingsCache } from '../lib/naveAiLimits.js';

const PORT = Number(process.env.PORT);
const BASE = `http://127.0.0.1:${PORT}`;
const EMAIL = 'dev-student-michal+clerk_test@example.com';
const NAVE_AI_ID = 'c75373cc-18d4-4bab-b932-96605bacf5af';
const sb = createClient(process.env.VITE_SUPABASE_URL, process.env.SUPABASE_SERVICE_KEY);
const clerk = (path, init = {}) => fetch(`https://api.clerk.com/v1${path}`, {
  ...init, headers: { Authorization: `Bearer ${process.env.CLERK_SECRET_KEY}`, 'Content-Type': 'application/json' },
}).then(async r => { const b = await r.json(); if (!r.ok) throw new Error(`Clerk ${path} ${r.status}`); return b; });

const results = [];
const check = (kind, name, ok, detail = '') => { results.push({ ok: !!ok }); console.log(`${ok ? 'PASS' : 'FAIL'}  [${kind}] ${name}${ok ? '' : `  — ${detail}`}`); };

const portFree = () => new Promise(res => { const s = net.createServer().once('error', () => res(false)).once('listening', () => s.close(() => res(true))).listen(PORT); });
if (!(await portFree())) { console.error(`🛑 port ${PORT} busy — stop the DEV API server first`); process.exit(1); }

const [user] = await clerk(`/users?email_address=${encodeURIComponent(EMAIL)}`);
if (!user) throw new Error('test user missing — run scripts/dev-create-test-user.mjs');
const ADMIN = process.env.ADMIN_USER_ID;

const keys = [ALLOWLIST_KEY, SETTING_KEYS.enabled];
const { data: before } = await sb.from('app_settings').select('key, value').in('key', keys);
const setList = async (v) => {
  await sb.from('app_settings').delete().in('key', keys);
  if (v !== null) await sb.from('app_settings').insert({ key: ALLOWLIST_KEY, value: v });
  invalidateSettingsCache();
};
const ledgerRows = async (id) => (await sb.from('nave_ai_usage').select('id', { count: 'exact', head: true }).eq('request_id', id)).count;
async function tryReserve(userId, agent = 'nave-ai') {
  const requestId = randomUUID();
  const r = await reserveUsage({ userId, requestId, agent });
  if (r.ok) await finalizeUsage(requestId, { cost: 0 });
  return { ...r, rows: await ledgerRows(requestId) };
}

let server = null;
try {
  // ── unit (this process) ──
  await setList(null);
  let r = await tryReserve(user.id);
  check('unit', 'no allowlist row → active student allowed (as today)', r.ok, JSON.stringify(r));

  await setList('');
  const stu = await tryReserve(user.id);
  const adm = await tryReserve(ADMIN);
  check('unit', 'empty allowlist → student blocked (403 not_in_beta, Hebrew message, no ledger row); admin allowed',
    !stu.ok && stu.status === 403 && stu.reason === 'not_in_beta' && stu.message === MESSAGES.notInBeta && stu.rows === 0 && adm.ok,
    JSON.stringify({ stu, adm }));

  await setList(`user_someone_else, ${user.id}\nuser_third`);
  r = await tryReserve(user.id);
  check('unit', 'student listed (comma / newline separated) → allowed', r.ok, JSON.stringify(r));

  await setList('user_someone_else');
  r = await tryReserve(user.id, 'content-creator');
  check('unit', 'allowlist applies to NaveAI only (content creator unaffected)', r.ok, JSON.stringify(r));

  // settings unreadable → NaveAI refused for students (fail closed), admin still allowed
  const lib = await import('../lib/supabase.js');
  const svc = lib.sbService();
  const origFrom = svc.from.bind(svc);
  svc.from = (t) => (t === 'app_settings' ? { select: () => ({ in: async () => ({ data: null, error: { message: 'simulated outage' } }) }) } : origFrom(t));
  invalidateSettingsCache();
  const out = await tryReserve(user.id);
  const outAdm = await tryReserve(ADMIN);
  svc.from = origFrom;
  invalidateSettingsCache();
  check('unit', 'settings unreadable → NaveAI refused for a student (503 unavailable), admin allowed',
    !out.ok && out.reason === 'unavailable' && outAdm.ok, JSON.stringify({ out, outAdm }));

  // ── integration: /chat through the server, empty allowlist ──
  await setList('');
  server = spawn(process.execPath, ['server/index.js'], { env: { ...process.env, PORT: String(PORT) }, stdio: ['ignore', 'pipe', 'pipe'] });
  await new Promise((resolve, reject) => {
    const on = b => { if (/API server listening/.test(b.toString())) resolve(); };
    server.stdout.on('data', on); server.stderr.on('data', on);
    server.once('exit', c => reject(new Error(`server exited ${c}`)));
    setTimeout(() => reject(new Error("server start timeout")), 60000);
  });
  const session = await clerk('/sessions', { method: 'POST', body: JSON.stringify({ user_id: user.id }) });
  const tok = (await clerk(`/sessions/${session.id}/tokens`, { method: 'POST' })).jwt;
  const since = new Date().toISOString();
  const res = await fetch(`${BASE}/api/nave-ai/chat`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tok}` },
    body: JSON.stringify({ messages: [{ role: 'user', content: 'היי' }], agentId: NAVE_AI_ID, lastUserText: 'היי' }),
  });
  const body = await res.json().catch(() => ({}));
  const { count } = await sb.from('nave_ai_usage').select('id', { count: 'exact', head: true }).eq('user_id', user.id).gte('created_at', since);
  check('integration', 'student not in the beta: /chat → 403 with the beta message, nothing recorded, no model call',
    res.status === 403 && body.error === 'not_in_beta' && body.message === MESSAGES.notInBeta && count === 0,
    `${res.status} ${JSON.stringify(body)} ledger ${count}`);
  await clerk(`/sessions/${session.id}/revoke`, { method: 'POST' }).catch(() => {});
} catch (e) {
  check('integration', 'run completed', false, e.message);
} finally {
  if (server) { server.kill('SIGTERM'); await new Promise(r => { server.once('exit', r); setTimeout(r, 5000); }); }
  await sb.from('app_settings').delete().in('key', keys);
  if (before?.length) await sb.from('app_settings').insert(before);
}

const p = results.filter(r => r.ok).length, f = results.length - p;
console.log(`\nסה"כ: PASS:${p} FAIL:${f}`);
process.exit(f ? 1 : 0);
