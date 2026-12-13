// Phase 7 integration tests (DEV only): admin endpoints, kill switch, cost caps, failure stubs, and one real
// /chat conversation for lesson references. Spawns its own server twice on PORT (stop the DEV API first):
//   A) normal env — the fictional test student is NOT admin: 403s, kill switch, caps, lesson refs, hidden stubs
//   B) ADMIN_USER_ID = the test student (fictional) — admin views, aggregation vs DB, export, settings validation
// Writes only DEV data of the fictional test user and app_settings rows, which it restores at the end.
// node server/services/test_nave_ai_admin.mjs
import '../lib/env.js';
import net from 'net';
import { spawn } from 'child_process';
import { createClient } from '@supabase/supabase-js';
import { randomUUID } from 'crypto';
import { SETTING_KEYS, reserveUsage, finalizeUsage, MESSAGES, invalidateSettingsCache } from '../lib/naveAiLimits.js';

const PORT = Number(process.env.PORT);
const BASE = `http://127.0.0.1:${PORT}`;
const EMAIL = 'dev-student-michal+clerk_test@example.com';
const NAVE_AI_ID = 'c75373cc-18d4-4bab-b932-96605bacf5af';
const sb = createClient(process.env.VITE_SUPABASE_URL, process.env.SUPABASE_SERVICE_KEY);
const clerk = (path, init = {}) => fetch(`https://api.clerk.com/v1${path}`, {
  ...init, headers: { Authorization: `Bearer ${process.env.CLERK_SECRET_KEY}`, 'Content-Type': 'application/json' },
}).then(async r => { const b = await r.json(); if (!r.ok) throw new Error(`Clerk ${path} ${r.status}`); return b; });

const results = [];
const check = (kind, name, ok, detail = '') => { results.push({ kind, name, ok: !!ok, detail }); console.log(`${ok ? 'PASS' : 'FAIL'}  [${kind}] ${name}${ok ? '' : `  — ${detail}`}`); };
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

// ── server lifecycle (as in run_mentoring_scenarios.mjs) ──
let server = null;
const log = [];
const portFree = () => new Promise(res => { const s = net.createServer().once('error', () => res(false)).once('listening', () => s.close(() => res(true))).listen(PORT); });
async function start(extraEnv = {}) {
  server = spawn(process.execPath, ['server/index.js'], { env: { ...process.env, PORT: String(PORT), ...extraEnv }, stdio: ['ignore', 'pipe', 'pipe'] });
  await new Promise((resolve, reject) => {
    const on = b => { for (const l of b.toString().split('\n').filter(Boolean)) { log.push(l); if (/\[knowledge-sweep\] (done in|all lessons up-to-date)/.test(l)) resolve(); } };
    server.stdout.on('data', on); server.stderr.on('data', on);
    server.once('exit', c => reject(new Error(`server exited ${c}`)));
    setTimeout(() => reject(new Error('server start timeout')), 300000);
  });
}
async function stop() { if (!server) return; server.kill('SIGTERM'); await new Promise(r => { server.once('exit', r); setTimeout(r, 5000); }); server = null; }

if (!(await portFree())) { console.error(`🛑 port ${PORT} busy — stop the DEV API server first`); process.exit(1); }

const [user] = await clerk(`/users?email_address=${encodeURIComponent(EMAIL)}`);
if (!user) throw new Error('test user missing — run scripts/dev-create-test-user.mjs');
const session = await clerk('/sessions', { method: 'POST', body: JSON.stringify({ user_id: user.id }) });
const jwt = async () => (await clerk(`/sessions/${session.id}/tokens`, { method: 'POST' })).jwt;
const api = async (path, init = {}, token) => fetch(`${BASE}${path}`, { ...init, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(init.headers || {}) } });

// settings snapshot → restored in finally
const keys = Object.values(SETTING_KEYS);
const { data: before } = await sb.from('app_settings').select('key, value').in('key', keys);
async function setSettings(obj) {
  const rows = Object.entries(obj).map(([n, v]) => ({ key: SETTING_KEYS[n], value: String(v) }));
  const { error } = await sb.from('app_settings').upsert(rows, { onConflict: 'key' });
  if (error) throw new Error(error.message);
}
async function restoreSettings() {
  await sb.from('app_settings').delete().in('key', keys);
  if (before?.length) await sb.from('app_settings').insert(before);
}
async function countMsgs(threadId) { const { count } = await sb.from('ai_messages').select('id', { count: 'exact', head: true }).eq('thread_id', threadId); return count; }

let stubId = null;
const today = new Date().toISOString().slice(0, 10);
try {
  // ══ Phase A: test student is not admin ══
  await start();
  let tok = await jwt();
  const thread = await (await api('/api/nave-ai/threads', { method: 'POST', body: JSON.stringify({ title: 'בדיקת Phase 7' }) }, tok)).json();
  check('integration', 'test thread created via API', thread?.id, JSON.stringify(thread));

  const adminPaths = ['/usage', '/threads', `/threads/${thread.id}`, '/export', '/settings'];
  const noTok = await Promise.all(adminPaths.map(p => api(`/api/admin/nave-ai${p}`).then(r => r.status)));
  check('integration', 'admin endpoints without a token → 403', noTok.every(s => s === 403), noTok.join(','));
  const asStudent = await Promise.all(adminPaths.map(p => api(`/api/admin/nave-ai${p}`, {}, tok).then(r => r.status)));
  check('integration', 'admin endpoints as a student → 403', asStudent.every(s => s === 403), asStudent.join(','));
  const put = await api('/api/admin/nave-ai/settings', { method: 'PUT', body: JSON.stringify({ enabled: false }) }, tok);
  const { data: afterPut } = await sb.from('app_settings').select('key').eq('key', SETTING_KEYS.enabled);
  check('integration', 'student cannot switch NaveAI off (PUT → 403, nothing written)', put.status === 403 && (afterPut || []).length === (before || []).filter(r => r.key === SETTING_KEYS.enabled).length, `status ${put.status}`);

  const chat = (text) => api('/api/nave-ai/chat', { method: 'POST', body: JSON.stringify({ messages: [{ role: 'user', content: text }], agentId: NAVE_AI_ID, threadId: thread.id, lastUserText: text }) }, tok);

  // kill switch (settings cache is fresh: no chat has run in this server yet)
  await setSettings({ enabled: false });
  let n0 = await countMsgs(thread.id);
  let r = await chat('היי');
  let body = await r.json().catch(() => ({}));
  check('integration', 'kill switch: /chat → 503 with the student message, no model call', r.status === 503 && body.message === MESSAGES.disabled && (await countMsgs(thread.id)) === n0, `${r.status} ${JSON.stringify(body)}`);

  // monthly budget reached (wait out the 30 s settings cache)
  await setSettings({ enabled: true, monthlyBudget: 0 });
  await sleep(31000);
  tok = await jwt();
  n0 = await countMsgs(thread.id);
  r = await chat('היי');
  body = await r.json().catch(() => ({}));
  check('integration', 'monthly budget reached: /chat → 429 with the budget message, no model call', r.status === 429 && body.message === MESSAGES.budget && (await countMsgs(thread.id)) === n0, `${r.status} ${JSON.stringify(body)}`);

  // real conversation: lesson references resolved end-to-end (caps raised: the test user may already be
  // over the default daily cap from today's scenario runs — the cap itself is tested above)
  await setSettings({ enabled: true, monthlyBudget: 1000 });
  await sleep(31000);
  tok = await jwt();
  r = await chat('איזה שיעור בתוכנית מסביר איך לארוז הצעה? תן לי הפניה לשיעור.');
  check('e2e', 'real /chat call answered (200)', r.status === 200, `status ${r.status}`);
  const raw = await r.text();
  const events = raw.split('\n').filter(l => l.startsWith('data: ') && l !== 'data: [DONE]').map(l => { try { return JSON.parse(l.slice(6)); } catch { return {}; } });
  const streamed = events.map(e => e.text || '').join('');
  const final = events.find(e => typeof e.final === 'string')?.final;
  await sleep(1500);
  const saved = (await (await api(`/api/nave-ai/threads/${thread.id}/messages`, {}, await jwt())).json()).filter(m => m.role === 'assistant').pop()?.content || '';
  const tags = [...saved.matchAll(/\[lesson:([^\]|]+)(?:\|([^\]]+))?\]/g)];
  const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-/i;
  const visible = saved.replace(/\[lesson:[^\]]+\]/g, '');
  let tagsOk = tags.length > 0;
  for (const [, title, url] of tags) {
    const id = url?.match(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i)?.[0];
    const { data: l } = id ? await sb.from('training_lessons').select('id, title, module_key').eq('id', id).maybeSingle() : { data: null };
    if (!l || url !== `/training/${encodeURIComponent(l.module_key)}/${l.id}` || title.trim() !== l.title.trim().replace(/[\]|]/g, ' ')) tagsOk = false;
  }
  if (!streamed.includes('[lesson:')) {
    results.push({ kind: 'e2e', name: 'lesson reference in a real /chat answer', ok: null, detail: 'NOT_TESTED: the model gave no lesson tag this time' });
    console.log('NOT_TESTED  [e2e] lesson reference in a real /chat answer — the model gave no lesson tag');
  } else {
    check('e2e', 'lesson reference: saved answer has only real lessons (title + /training route), no visible ID', tagsOk && !UUID.test(visible), `tags=${tags.map(t => t[0]).join(' ')} final=${final !== undefined}`);
    check('e2e', 'lesson reference: the client receives the same normalized text (`final` or unchanged stream)', (final ?? streamed).trim() === saved.trim(), 'final/stream ≠ saved');
  }

  // failure stub: saved for the admin, hidden from the student
  const { data: stub, error: stubErr } = await sb.from('ai_messages').insert({ thread_id: thread.id, role: 'assistant', content: '', stop_reason: 'error' }).select('id').single();
  stubId = stub?.id;
  const visibleMsgs = await (await api(`/api/nave-ai/threads/${thread.id}/messages`, {}, await jwt())).json();
  check('integration', 'empty failure stub is hidden from the student thread', !stubErr && Array.isArray(visibleMsgs) && !visibleMsgs.some(m => m.id === stubId), stubErr?.message || '');
  await stop();

  // ══ Phase B: the fictional test student acts as admin ══
  await start({ ADMIN_USER_ID: user.id });
  tok = await jwt();
  const usage = await (await api(`/api/admin/nave-ai/usage?from=${today}&to=${today}&userId=${user.id}`, {}, tok)).json();
  const { data: tIds } = await sb.from('ai_threads').select('id').eq('user_id', user.id);
  const dayStart = `${today}T00:00:00.000Z`;
  const { data: dbRows } = await sb.from('ai_messages').select('cost:usage_detail->>cost_usd, content, stop_reason').eq('role', 'assistant').gte('created_at', dayStart).in('thread_id', tIds.map(t => t.id));
  const dbCost = dbRows.reduce((t, x) => t + (Number(x.cost) || 0), 0);
  check('integration', 'usage: replies and cost match a direct DB sum (test student, today)', usage.totals?.replies === dbRows.length && Math.abs(usage.totals.cost_usd - dbCost) < 1e-6, `api ${usage.totals?.replies}/${usage.totals?.cost_usd} db ${dbRows.length}/${dbCost}`);
  check('integration', 'usage: by student / day / conversation present', usage.byStudent?.length >= 1 && usage.byDay?.length >= 1 && usage.byThread?.some(t => t.key === thread.id), '');

  const fl = await (await api(`/api/admin/nave-ai/threads?from=${today}&to=${today}&failures=1`, {}, tok)).json();
  check('integration', 'conversations: failures filter includes the stub thread', fl.threads?.some(t => t.thread_id === thread.id && t.failures >= 1), JSON.stringify(fl).slice(0, 200));
  const conv = await (await api(`/api/admin/nave-ai/threads/${thread.id}`, {}, tok)).json();
  check('integration', 'conversation view: full messages, stub marked as failure', conv.messages?.some(m => m.id === stubId && m.failed) && conv.messages?.some(m => m.role === 'user' && m.content), '');

  const csvRes = await api(`/api/admin/nave-ai/export?from=${today}&to=${today}&userId=${user.id}&format=csv`, {}, tok);
  const csv = (await csvRes.text()).replace(/^﻿/, '').trim().split('\n');
  check('integration', 'export CSV: header + one row per reply, no message text column', csvRes.ok && csv.length === dbRows.length + 1 && !/content/.test(csv[0]), `${csv.length - 1} rows, header ${csv[0]}`);
  const json = await (await api(`/api/admin/nave-ai/export?from=${today}&to=${today}&userId=${user.id}&format=json`, {}, tok)).json();
  check('integration', 'export JSON: no message text', Array.isArray(json) && json.length === dbRows.length && json.every(x => !('content' in x)), '');

  const bad = await api('/api/admin/nave-ai/settings', { method: 'PUT', body: JSON.stringify({ monthlyBudget: -1 }) }, tok);
  const good = await api('/api/admin/nave-ai/settings', { method: 'PUT', body: JSON.stringify({ monthlyBudget: 3, enabled: true }) }, tok);
  const g = await good.json();
  check('integration', 'settings: invalid value → 400; valid → saved and returned', bad.status === 400 && good.ok && g.monthlyBudget === 3 && g.enabled === true, `${bad.status} ${JSON.stringify(g)}`);
  await stop();

  // ── unit: admin exempt from the kill switch, but not from the budget (this process, real ADMIN_USER_ID) ──
  await setSettings({ enabled: false, monthlyBudget: 1000 });
  invalidateSettingsCache();
  const admReq = randomUUID();
  const adm = await reserveUsage({ userId: process.env.ADMIN_USER_ID, requestId: admReq, agent: 'nave-ai' });
  if (adm.ok) await finalizeUsage(admReq, { cost: 0 });
  const stu = await reserveUsage({ userId: user.id, requestId: randomUUID(), agent: 'nave-ai' });
  check('unit', 'admin exempt while switched off; student blocked', adm.ok === true && stu.ok === false && stu.reason === 'disabled', JSON.stringify({ adm, stu }));
} catch (e) {
  check('integration', 'run completed', false, e.message);
} finally {
  await stop();
  await restoreSettings();
  if (stubId) await sb.from('ai_messages').delete().eq('id', stubId);
}

const t = results.filter(r => r.ok === true).length, f = results.filter(r => r.ok === false).length, nt = results.filter(r => r.ok === null).length;
console.log(`\nסה"כ: PASS:${t} FAIL:${f} NOT_TESTED:${nt}`);
process.exit(f ? 1 : 0);
