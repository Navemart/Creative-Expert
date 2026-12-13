// Monthly budget tests (DEV only, no model call — runs without Anthropic credit).
// One budget for all of /chat: every student and the admin together, from the usage ledger, reserved
// atomically (existing nave_ai_usage_reserve). Reached → 429, no model call, nothing recorded, until the
// next UTC month or a higher budget. Uses the fictional test student; restores app_settings. Stop the DEV API first.
// node server/services/test_monthly_budget.mjs
import '../lib/env.js';
import net from 'net';
import { spawn } from 'child_process';
import { createClient } from '@supabase/supabase-js';
import { randomUUID } from 'crypto';
import { SETTING_KEYS, ALLOWLIST_KEY, DEFAULTS, MESSAGES, RESERVE_USD, reserveUsage, finalizeUsage, invalidateSettingsCache, ledgerSpend, periodStarts } from '../lib/naveAiLimits.js';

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
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const portFree = () => new Promise(res => { const s = net.createServer().once('error', () => res(false)).once('listening', () => s.close(() => res(true))).listen(PORT); });
if (!(await portFree())) { console.error(`🛑 port ${PORT} busy — stop the DEV API server first`); process.exit(1); }

const [user] = await clerk(`/users?email_address=${encodeURIComponent(EMAIL)}`);
if (!user) throw new Error('test user missing — run scripts/dev-create-test-user.mjs');
const ADMIN = process.env.ADMIN_USER_ID;

const keys = [...Object.values(SETTING_KEYS), ALLOWLIST_KEY];
const { data: before } = await sb.from('app_settings').select('key, value').in('key', keys);
const setBudget = async (v) => {
  await sb.from('app_settings').delete().in('key', keys);
  if (v !== null) await sb.from('app_settings').insert({ key: SETTING_KEYS.monthlyBudget, value: String(v) });
  invalidateSettingsCache();
};
const rows = async (id) => (await sb.from('nave_ai_usage').select('id', { count: 'exact', head: true }).eq('request_id', id)).count;
const pending = [];
async function attempt(userId) {
  const requestId = randomUUID();
  const r = await reserveUsage({ userId, requestId, agent: 'nave-ai' });
  if (r.ok) pending.push(requestId);
  return { ...r, rows: await rows(requestId) };
}
const settle = async () => { while (pending.length) await finalizeUsage(pending.pop(), { cost: 0 }); };

let server = null;
try {
  const { month } = periodStarts();
  await setBudget(null);
  const { getNaveAiSettings } = await import('../lib/naveAiLimits.js');
  check('unit', 'default: one monthly budget of $30, no daily or per-student caps',
    DEFAULTS.monthlyBudget === 30 && Object.keys(SETTING_KEYS).join() === 'enabled,monthlyBudget' && (await getNaveAiSettings({ fresh: true })).monthlyBudget === 30,
    JSON.stringify({ DEFAULTS, SETTING_KEYS }));

  // budget just under this month's spend → the admin is blocked too, nothing recorded
  let spent = await ledgerSpend(month);
  await setBudget((spent + 0.1).toFixed(4));
  const adm = await attempt(ADMIN);
  const stu = await attempt(user.id);
  check('unit', 'budget reached: admin AND student blocked (429 budget, Hebrew message, no ledger row)',
    !adm.ok && adm.status === 429 && adm.reason === 'budget' && adm.message === MESSAGES.budget && adm.rows === 0 && !stu.ok && stu.reason === 'budget' && stu.rows === 0,
    JSON.stringify({ spent, adm, stu }));

  // raising the budget unblocks at once (the admin screen invalidates the cache the same way)
  await setBudget((spent + 5).toFixed(4));
  const up = await attempt(user.id);
  check('unit', 'budget raised → requests allowed again', up.ok && up.rows === 1, JSON.stringify(up));
  await settle();

  // concurrency: room for exactly 3 reservations of $0.20 (budget − reservation = threshold)
  spent = await ledgerSpend(month);
  await setBudget((spent + 0.79).toFixed(4));
  const outs = await Promise.all(Array.from({ length: 10 }, (_, i) => attempt(i % 2 ? ADMIN : user.id)));
  const oks = outs.filter(o => o.ok).length, blocked = outs.filter(o => o.reason === 'budget').length;
  const after = await ledgerSpend(month);
  check('unit', '10 parallel requests (students + admin) with room for 3 → exactly 3 admitted, 7 blocked, total ≤ budget',
    oks === 3 && blocked === 7 && after <= spent + 0.79 + 1e-9, JSON.stringify({ oks, blocked, spent, after, reserve: RESERVE_USD }));
  await settle();

  // the window is the UTC month: the same ledger function with next month's start admits again
  const next = new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth() + 1, 1)).toISOString();
  const rid = randomUUID();
  const { data: nm } = await sb.rpc('nave_ai_usage_reserve', {
    p_request_id: rid, p_user_id: user.id, p_agent: 'test', p_thread_id: null, p_reserve_usd: 0, p_enforce: true,
    p_user_daily: null, p_user_monthly: null, p_global_daily: 0.0001, p_day_start: next, p_month_start: next,
  });
  if (nm === 'ok') await finalizeUsage(rid, { cost: 0 });
  check('unit', 'new month: spend counted from the month start, so the budget starts again', nm === 'ok', String(nm));

  // ── integration: /chat through the server with the budget reached ──
  await setBudget(0);
  server = spawn(process.execPath, ['server/index.js'], { env: { ...process.env, PORT: String(PORT) }, stdio: ['ignore', 'pipe', 'pipe'] });
  await new Promise((resolve, reject) => {
    const on = b => { if (/API server listening/.test(b.toString())) resolve(); };
    server.stdout.on('data', on); server.stderr.on('data', on);
    server.once('exit', c => reject(new Error(`server exited ${c}`)));
    setTimeout(() => reject(new Error('server start timeout')), 60000);
  });
  const session = await clerk('/sessions', { method: 'POST', body: JSON.stringify({ user_id: user.id }) });
  const tok = async () => (await clerk(`/sessions/${session.id}/tokens`, { method: 'POST' })).jwt;
  const chat = async () => fetch(`${BASE}/api/nave-ai/chat`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${await tok()}` },
    body: JSON.stringify({ messages: [{ role: 'user', content: 'היי' }], agentId: NAVE_AI_ID, lastUserText: 'היי' }),
  });
  const since = new Date().toISOString();
  const res = await chat();
  const body = await res.json().catch(() => ({}));
  const { count } = await sb.from('nave_ai_usage').select('id', { count: 'exact', head: true }).eq('user_id', user.id).gte('created_at', since);
  check('integration', 'budget reached: /chat → 429 with the budget message, nothing recorded, no model call',
    res.status === 429 && body.error === 'budget' && body.message === MESSAGES.budget && count === 0, `${res.status} ${JSON.stringify(body)} ledger ${count}`);
  await clerk(`/sessions/${session.id}/revoke`, { method: 'POST' }).catch(() => {});
} catch (e) {
  check('integration', 'run completed', false, e.message);
} finally {
  await settle().catch(() => {});
  if (server) { server.kill('SIGTERM'); await new Promise(r => { server.once('exit', r); setTimeout(r, 5000); }); }
  await sb.from('app_settings').delete().in('key', keys);
  if (before?.length) await sb.from('app_settings').insert(before);
}

const p = results.filter(r => r.ok).length, f = results.length - p;
console.log(`\nסה"כ: PASS:${p} FAIL:${f}`);
process.exit(f ? 1 : 0);
