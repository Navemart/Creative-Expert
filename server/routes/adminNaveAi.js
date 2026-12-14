/**
 * /api/admin/nave-ai — NaveAI admin (Phase 7, minimal for beta).
 * Read-only over existing data (ai_threads, ai_messages, student_profiles) via the server service role;
 * writes: the kill switch and caps in app_settings, and a document's source link (ai_documents.source_url/source_kind).
 * No AI calls. Every route: Clerk JWT of ADMIN_USER_ID, otherwise 403.
 */
import express from 'express';
import { sbService } from '../lib/supabase.js';
import { extractAdminId } from '../lib/clerkAuth.js';
import { isSafeSourceUrl, DOC_KINDS } from '../lib/lessonRefs.js';
import { isLibraryOpen, setLibraryOpen } from '../lib/contentLibrary.js';
import { SETTING_KEYS, DEFAULTS, getNaveAiSettings, invalidateSettingsCache, ledgerSpend, periodStarts } from '../lib/naveAiLimits.js';

const router = express.Router();
const supabase = sbService();

router.use(async (req, res, next) => {
  if (!(await extractAdminId(req))) return res.status(403).json({ error: 'Forbidden' });
  next();
});

// Failure markers in ai_messages.stop_reason (see the logging block in nave-ai.js).
export const FAILURE_REASONS = ['refusal', 'leak_suppressed', 'error', 'no_output', 'max_tokens'];
const isFailure = (m) => FAILURE_REASONS.includes(m.stop_reason) || (m.role === 'assistant' && !m.content);

const MSG_COLS = 'id, thread_id, role, created_at, model, stop_reason, input_tokens, output_tokens, cache_read_tokens, cache_write_tokens, tool_calls, cost:usage_detail->>cost_usd';

function range(req) {
  const from = req.query.from ? new Date(`${req.query.from}T00:00:00Z`) : new Date(Date.now() - 30 * 864e5);
  const to = req.query.to ? new Date(`${req.query.to}T00:00:00Z`) : new Date();
  if (req.query.to) to.setUTCDate(to.getUTCDate() + 1); // inclusive end day
  if (isNaN(from) || isNaN(to)) throw Object.assign(new Error('invalid date'), { status: 400 });
  return { from: from.toISOString(), to: to.toISOString() };
}

async function pageAll(build) {
  const out = [];
  for (let i = 0; ; i += 1000) {
    const { data, error } = await build().range(i, i + 999);
    if (error) throw new Error(error.message);
    out.push(...(data || []));
    if (!data || data.length < 1000) return out;
  }
}

async function threadsById(ids) {
  const map = new Map();
  for (let i = 0; i < ids.length; i += 200) {
    const { data, error } = await supabase.from('ai_threads').select('id, user_id, title, created_at, updated_at').in('id', ids.slice(i, i + 200));
    if (error) throw new Error(error.message);
    for (const t of data || []) map.set(t.id, t);
  }
  return map;
}

async function studentNames(userIds) {
  const map = new Map();
  if (!userIds.length) return map;
  const { data } = await supabase.from('student_profiles').select('user_id, display_name, first_name, last_name').in('user_id', userIds);
  for (const p of data || []) map.set(p.user_id, p.display_name || [p.first_name, p.last_name].filter(Boolean).join(' ') || null);
  return map;
}

/** Assistant messages in the period, with thread + student. Optional userId filter. */
async function usageRows(from, to, userId) {
  let threadFilter = null;
  if (userId) {
    const { data } = await supabase.from('ai_threads').select('id').eq('user_id', userId);
    threadFilter = (data || []).map(t => t.id);
    if (!threadFilter.length) return [];
  }
  const rows = await pageAll(() => {
    let q = supabase.from('ai_messages').select(`${MSG_COLS}, content`)
      .eq('role', 'assistant').gte('created_at', from).lt('created_at', to).order('created_at', { ascending: true });
    if (threadFilter) q = q.in('thread_id', threadFilter);
    return q;
  });
  const threads = await threadsById([...new Set(rows.map(r => r.thread_id))]);
  const names = await studentNames([...new Set([...threads.values()].map(t => t.user_id))]);
  return rows.map(r => {
    const t = threads.get(r.thread_id) || {};
    return {
      id: r.id, created_at: r.created_at, thread_id: r.thread_id, thread_title: t.title || null,
      user_id: t.user_id || null, student: names.get(t.user_id) || null,
      model: r.model, stop_reason: r.stop_reason, failed: isFailure(r),
      input_tokens: r.input_tokens, output_tokens: r.output_tokens,
      cache_read_tokens: r.cache_read_tokens, cache_write_tokens: r.cache_write_tokens,
      tool_calls: Array.isArray(r.tool_calls) ? r.tool_calls.length : 0,
      cost_usd: r.cost != null ? Number(r.cost) : null,
    };
  });
}

function aggregate(rows, keyFn, labelFn) {
  const m = new Map();
  for (const r of rows) {
    const k = keyFn(r);
    const a = m.get(k) || { key: k, label: labelFn(r), replies: 0, threads: new Set(), cost_usd: 0, unpriced: 0, input_tokens: 0, output_tokens: 0, cache_read_tokens: 0, cache_write_tokens: 0, failures: 0, last_at: null };
    a.replies++; a.threads.add(r.thread_id);
    if (r.cost_usd == null) a.unpriced++; else a.cost_usd += r.cost_usd;
    for (const f of ['input_tokens', 'output_tokens', 'cache_read_tokens', 'cache_write_tokens']) a[f] += r[f] || 0;
    if (r.failed) a.failures++;
    if (!a.last_at || r.created_at > a.last_at) a.last_at = r.created_at;
    m.set(k, a);
  }
  return [...m.values()].map(a => ({ ...a, threads: a.threads.size, cost_usd: Number(a.cost_usd.toFixed(6)) }))
    .sort((x, y) => y.cost_usd - x.cost_usd);
}

const send = (res, fn) => fn().catch(e => res.status(e.status || 500).json({ error: e.message }));

// GET /usage?from=YYYY-MM-DD&to=YYYY-MM-DD&userId= — totals + by student / day / conversation
router.get('/usage', (req, res) => send(res, async () => {
  const { from, to } = range(req);
  const rows = await usageRows(from, to, req.query.userId || null);
  const [total] = aggregate(rows, () => 'all', () => 'סה"כ');
  const students = new Set(rows.map(r => r.user_id).filter(Boolean)).size;
  res.json({
    from, to,
    totals: total ? { ...total, students, cache_hit: hitRate(total) } : { replies: 0, threads: 0, students: 0, cost_usd: 0, unpriced: 0, failures: 0 },
    byStudent: aggregate(rows, r => r.user_id || '—', r => r.student || r.user_id || '—').map(a => ({ ...a, cache_hit: hitRate(a) })),
    byDay: aggregate(rows, r => r.created_at.slice(0, 10), r => r.created_at.slice(0, 10)).sort((a, b) => a.key.localeCompare(b.key)),
    byThread: aggregate(rows, r => r.thread_id, r => r.thread_title || '—').slice(0, 300)
      .map(a => ({ ...a, user_id: rows.find(r => r.thread_id === a.key)?.user_id, student: rows.find(r => r.thread_id === a.key)?.student })),
  });
}));
const hitRate = (a) => {
  const inTotal = (a.input_tokens || 0) + (a.cache_read_tokens || 0) + (a.cache_write_tokens || 0);
  return inTotal ? Number(((a.cache_read_tokens || 0) / inTotal).toFixed(3)) : null;
};

// GET /threads?from&to&userId&failures=1 — conversations with activity in the period
router.get('/threads', (req, res) => send(res, async () => {
  const { from, to } = range(req);
  const rows = await usageRows(from, to, req.query.userId || null);
  let list = aggregate(rows, r => r.thread_id, r => r.thread_title || '—').map(a => {
    const r = rows.find(x => x.thread_id === a.key);
    return { thread_id: a.key, title: a.label, user_id: r?.user_id, student: r?.student, replies: a.replies, failures: a.failures, cost_usd: a.cost_usd, last_at: a.last_at };
  });
  if (req.query.failures === '1') list = list.filter(t => t.failures > 0);
  list.sort((a, b) => (b.last_at || '').localeCompare(a.last_at || ''));
  res.json({ threads: list.slice(0, 500) });
}));

// GET /threads/:id — the full conversation (admin access to conversations, MASTER_SPEC §10–11)
router.get('/threads/:id', (req, res) => send(res, async () => {
  const { data: thread, error } = await supabase.from('ai_threads').select('id, user_id, title, created_at, updated_at').eq('id', req.params.id).maybeSingle();
  if (error) throw new Error(error.message);
  if (!thread) return res.status(404).json({ error: 'Not found' });
  const msgs = await pageAll(() => supabase.from('ai_messages').select(`${MSG_COLS}, content, images`).eq('thread_id', thread.id).order('created_at', { ascending: true }));
  const names = await studentNames([thread.user_id]);
  res.json({
    thread: { ...thread, student: names.get(thread.user_id) || null },
    messages: msgs.map(m => ({
      id: m.id, role: m.role, content: m.content, created_at: m.created_at, model: m.model,
      stop_reason: m.stop_reason, failed: m.role === 'assistant' && isFailure(m),
      images: Array.isArray(m.images) ? m.images.length : 0,
      tools: Array.isArray(m.tool_calls) ? m.tool_calls.map(t => t.name) : [],
      cost_usd: m.cost != null ? Number(m.cost) : null,
      output_tokens: m.output_tokens,
    })),
  });
}));

// GET /export?from&to&userId&format=csv|json — one row per reply: usage only, no message text
router.get('/export', (req, res) => send(res, async () => {
  const { from, to } = range(req);
  const rows = (await usageRows(from, to, req.query.userId || null));
  const name = `nave-ai-usage_${from.slice(0, 10)}_${to.slice(0, 10)}`;
  if (req.query.format === 'json') {
    res.setHeader('Content-Disposition', `attachment; filename="${name}.json"`);
    return res.json(rows);
  }
  const cols = ['created_at', 'student', 'user_id', 'thread_id', 'thread_title', 'model', 'stop_reason', 'failed', 'input_tokens', 'output_tokens', 'cache_read_tokens', 'cache_write_tokens', 'tool_calls', 'cost_usd'];
  const esc = (v) => {
    if (v == null) return '';
    let s = String(v);
    if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`; // spreadsheet formula injection (titles are user text)
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const csv = '﻿' + [cols.join(','), ...rows.map(r => cols.map(c => esc(r[c])).join(','))].join('\n');
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${name}.csv"`);
  res.send(csv);
}));

// GET /settings — kill switch, caps and today's spend
router.get('/settings', (req, res) => send(res, async () => {
  const s = await getNaveAiSettings({ fresh: true });
  const { month } = periodStarts();
  // Spend as the budget sees it: the usage ledger, everyone incl. the admin (kept when conversations are deleted).
  let thisMonth = null;
  try { thisMonth = await ledgerSpend(month); }
  catch (e) { console.error('[admin/nave-ai][settings] ledger', e.message); }
  res.json({ ...s, defaults: DEFAULTS, envDisabled: process.env.NAVE_AI_ENABLED === 'false', spend: { month: thisMonth }, libraryOpen: await isLibraryOpen() });
}));

// PUT /settings { enabled?, monthlyBudget? }
router.put('/settings', (req, res) => send(res, async () => {
  const rows = [];
  for (const [name, key] of Object.entries(SETTING_KEYS)) {
    if (!(name in (req.body || {}))) continue;
    const v = req.body[name];
    if (name === 'enabled') {
      if (typeof v !== 'boolean') return res.status(400).json({ error: 'enabled must be boolean' });
      rows.push({ key, value: String(v) });
    } else {
      const n = Number(v);
      if (!Number.isFinite(n) || n < 0 || n > 10000) return res.status(400).json({ error: `${name} must be a number 0–10000` });
      rows.push({ key, value: String(n) });
    }
  }
  if (!rows.length) return res.status(400).json({ error: 'nothing to update' });
  const { error } = await supabase.from('app_settings').upsert(rows, { onConflict: 'key' });
  if (error) throw new Error(error.message);
  invalidateSettingsCache();
  console.log('[nave-ai][admin] settings updated', rows);
  res.json(await getNaveAiSettings({ fresh: true }));
}));

// PUT /library { open } — the content library switch (independent of the NaveAI switch; no deployment needed).
router.put('/library', (req, res) => send(res, async () => {
  if (typeof req.body?.open !== 'boolean') return res.status(400).json({ error: 'open must be boolean' });
  await setLibraryOpen(req.body.open);
  console.log('[library][admin] switch', { open: req.body.open });
  res.json({ libraryOpen: await isLibraryOpen() });
}));

// GET /sources — every document in the knowledge library with its link (new documents appear automatically).
router.get('/sources', (req, res) => send(res, async () => {
  const { data, error } = await supabase.from('ai_documents')
    .select('id, title, is_active, source_url, source_kind, sort_order').order('sort_order').order('title');
  if (error) throw new Error(error.message);
  res.json({ sources: data, kinds: DOC_KINDS });
}));

// PUT /sources/:id { source_url: string|null, source_kind } — https:// or an in-app path; empty clears the link.
router.put('/sources/:id', (req, res) => send(res, async () => {
  const url = typeof req.body?.source_url === 'string' ? req.body.source_url.trim() : null;
  const kind = req.body?.source_kind;
  if (url && !isSafeSourceUrl(url)) return res.status(400).json({ error: 'הקישור חייב להתחיל ב-https:// או בנתיב פנימי שמתחיל ב-/' });
  if (!DOC_KINDS[kind]) return res.status(400).json({ error: 'סוג לא תקין' });
  const { data, error } = await supabase.from('ai_documents')
    .update({ source_url: url || null, source_kind: kind }).eq('id', req.params.id)
    .select('id, title, is_active, source_url, source_kind, sort_order').maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) return res.status(404).json({ error: 'not found' });
  // The mentor's library (and its link index) rebuilds on the next request, on every server instance.
  const { data: v } = await supabase.from('app_settings').select('value').eq('key', 'knowledge_version').maybeSingle();
  await supabase.from('app_settings').upsert({ key: 'knowledge_version', value: String((parseInt(v?.value || '0', 10) || 0) + 1) }, { onConflict: 'key' });
  console.log('[nave-ai][admin] source link updated', { id: data.id, kind, linked: !!url });
  res.json(data);
}));

export default router;
