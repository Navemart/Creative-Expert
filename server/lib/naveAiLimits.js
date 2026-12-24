// NaveAI access control before any model call (pre-beta, 2026-12-12; ledger 2026-12-13).
//
// Order for every /chat request (all agents — every model call costs money):
//   1. kill switch (NaveAI agent only): NAVE_AI_ENABLED=false in the environment, or app_settings
//   1b. closed beta (NaveAI agent only): if the app_settings row nave_ai_allowlist exists, only the user
//      ids listed in it (comma or whitespace separated) may use NaveAI; an empty value lets nobody in.
//      No row → no list (every active student). Edited with SQL only, not from the admin screen.
//   2. active student: a student_profiles row with member_status 'active' (or unset) and is_active ≠ false
//   3. one monthly budget for all of /chat (every student and the admin together, default $30), checked
//      and reserved atomically in the database (nave_ai_usage_reserve), so parallel requests cannot slip
//      past it; the real cost is written once afterwards (finalizeUsage). Reached → no model call until
//      the next UTC month or until the admin raises the budget.
// The admin (ADMIN_USER_ID) is exempt from 1, 1b and 2 — NOT from the budget.
// Fail closed: if the settings, the ledger or the profile lookup fails, the request is refused (no model call).
//
// Settings live in the existing server-only app_settings table (key/value). Missing rows → DEFAULTS.
// Ledger: public.nave_ai_usage (server/migrations/nave_ai_usage_ledger.sql) — usage and cost only, no
// message content, not deleted with conversations. Periods are UTC.
import { sbService } from './supabase.js';

export const SETTING_KEYS = {
  enabled: 'nave_ai_enabled',
  monthlyBudget: 'nave_ai_budget_monthly_usd',
};
// Not in SETTING_KEYS on purpose: the admin screen's PUT /settings writes only SETTING_KEYS.
export const ALLOWLIST_KEY = 'nave_ai_allowlist';
// Defaults: Sonnet 5.5 (low) costs ~$0.01–0.05 per answer, ~$0.11 for a first message with a cache write.
export const DEFAULTS = { enabled: true, monthlyBudget: 30 };
// Counted while a request runs, until its real cost is written (≈ the most one answer can cost:
// ~40k input tokens + 8,192 output tokens on Sonnet 5.5).
export const RESERVE_USD = 0.2;

export const MESSAGES = {
  disabled: 'NaveAI לא זמין כרגע. אפשר לפנות לנווה ישירות 🙏',
  // Students see this one: never mention the budget (Nave, 2026-12-24). The reason stays in the log and the admin screen.
  budget: 'NaveAI לא זמין כרגע. אפשר לפנות לנווה ישירות 🙏',
  notMember: 'NaveAI זמין לתלמידים פעילים בתוכנית. אם זו טעות, כתוב לנווה 🙏',
  notInBeta: 'NaveAI נמצא כרגע בבטא סגורה לקבוצה קטנה של תלמידים. נעדכן כשהוא ייפתח לכולם 🙏',
  unavailable: 'NaveAI לא זמין כרגע. נסה שוב בעוד כמה דקות 🙏',
};

const block = (reason, status, message) => ({ ok: false, reason, status, message });
// The ledger function's "global" check runs over [p_day_start, now); we pass the month start, so it is monthly.
const BLOCKS = {
  global_daily: () => block('budget', 429, MESSAGES.budget),
};

let _cache = null;
let _cacheAt = 0;
const TTL = 30_000;

export function invalidateSettingsCache() { _cache = null; }

export async function getNaveAiSettings({ fresh = false } = {}) {
  if (!fresh && _cache && Date.now() - _cacheAt < TTL) return _cache;
  const s = { ...DEFAULTS, allowlist: null };
  const { data, error } = await sbService().from('app_settings').select('key, value').in('key', [...Object.values(SETTING_KEYS), ALLOWLIST_KEY]);
  if (error) throw new Error(`app_settings: ${error.message}`);
  for (const [name, key] of Object.entries(SETTING_KEYS)) {
    const row = (data || []).find((r) => r.key === key);
    if (!row) continue;
    if (name === 'enabled') s.enabled = row.value !== 'false';
    else if (Number.isFinite(Number(row.value)) && Number(row.value) >= 0) s[name] = Number(row.value);
  }
  const list = (data || []).find((r) => r.key === ALLOWLIST_KEY);
  if (list) s.allowlist = String(list.value ?? '').split(/[\s,]+/).filter(Boolean);
  _cache = s;
  _cacheAt = Date.now();
  return s;
}

export function periodStarts(now = new Date()) {
  const day = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const month = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  return { day: day.toISOString(), month: month.toISOString() };
}

export const isAdminUser = (userId) => !!process.env.ADMIN_USER_ID && userId === process.env.ADMIN_USER_ID;

/** Active student = profile row exists, member_status 'active' (unset counts as active, as in the admin view), is_active ≠ false. */
export async function isActiveMember(userId) {
  const { data, error } = await sbService().from('student_profiles')
    .select('member_status, is_active').eq('user_id', userId).maybeSingle();
  if (error) throw new Error(`student_profiles: ${error.message}`);
  return !!data && (data.member_status ?? 'active') === 'active' && data.is_active !== false;
}

/**
 * Decide and record before the model call. Returns { ok: true } or { ok: false, reason, status, message }.
 * On ok, a 'reserved' ledger row exists for requestId and finalizeUsage(requestId, …) must follow.
 */
export async function reserveUsage({ userId, requestId, agent, threadId = null, reserveUsd = RESERVE_USD }) {
  const admin = isAdminUser(userId);
  const naveAi = agent === 'nave-ai';
  if (naveAi && process.env.NAVE_AI_ENABLED === 'false' && !admin) return block('disabled', 503, MESSAGES.disabled);

  let s;
  try { s = await getNaveAiSettings(); } catch (e) {
    // The switch and the beta list live in settings: NaveAI must not open up because they could not be read.
    if (naveAi && !admin) {
      console.error('[nave-ai][limits] settings unavailable — refusing NaveAI (fail closed)', e.message);
      return block('unavailable', 503, MESSAGES.unavailable);
    }
    console.error('[nave-ai][limits] settings unavailable — using default caps', e.message);
    s = { ...DEFAULTS, allowlist: null };
  }
  if (naveAi && !s.enabled && !admin) return block('disabled', 503, MESSAGES.disabled);
  if (naveAi && !admin && s.allowlist && !s.allowlist.includes(userId)) return block('not_in_beta', 403, MESSAGES.notInBeta);

  try {
    if (!admin && !(await isActiveMember(userId))) return block('not_member', 403, MESSAGES.notMember);
    const { month } = periodStarts();
    // Existing ledger function, no DB change: enforced for everyone (admin included); the "global" window
    // starts at the month start; per-user caps off (NULL never trips); threshold = budget − one reservation,
    // so a request is admitted only if its reservation still fits under the budget.
    const { data, error } = await sbService().rpc('nave_ai_usage_reserve', {
      p_request_id: requestId, p_user_id: userId, p_agent: agent, p_thread_id: threadId ?? null,
      p_reserve_usd: reserveUsd, p_enforce: true,
      p_user_daily: null, p_user_monthly: null, p_global_daily: Math.max(0, s.monthlyBudget - reserveUsd),
      p_day_start: month, p_month_start: month,
    });
    if (error) throw new Error(`nave_ai_usage_reserve: ${error.message}`);
    if (data === 'ok') return { ok: true };
    if (BLOCKS[data]) return BLOCKS[data]();
    throw new Error(`nave_ai_usage_reserve returned ${data}`);
  } catch (e) {
    console.error('[nave-ai][limits] access check failed — refusing (fail closed)', e.message);
    return block('unavailable', 503, MESSAGES.unavailable);
  }
}

/** Write the real cost once (a second call changes nothing). Never throws. */
export async function finalizeUsage(requestId, { cost = null, model = null, usage = null, modelCalls = 0, stopReason = null } = {}) {
  try {
    const { data, error } = await sbService().rpc('nave_ai_usage_finalize', {
      p_request_id: requestId,
      p_cost_usd: cost,
      p_model: model,
      p_input: usage?.input ?? null,
      p_output: usage?.output ?? null,
      p_cache_read: usage?.cache_read ?? null,
      p_cache_write: usage?.cache_write ?? null,
      p_model_calls: modelCalls,
      p_stop_reason: stopReason,
    });
    if (error) throw new Error(error.message);
    if (!data) console.warn('[nave-ai][limits] finalize: no reserved row', { requestId });
    return !!data;
  } catch (e) {
    console.error('[nave-ai][limits] finalize failed — the reserved estimate stays counted', { requestId, err: e.message });
    return false;
  }
}

/** Spend since `since` from the ledger (finalized cost, or the reserved estimate while running). */
export async function ledgerSpend(since, userId = null) {
  let total = 0;
  for (let from = 0; ; from += 1000) {
    let q = sbService().from('nave_ai_usage').select('cost_usd, reserved_usd')
      .gte('created_at', since).order('created_at', { ascending: true }).range(from, from + 999);
    if (userId) q = q.eq('user_id', userId);
    const { data, error } = await q;
    if (error) throw new Error(`nave_ai_usage: ${error.message}`);
    for (const r of data || []) total += Number(r.cost_usd ?? r.reserved_usd) || 0;
    if (!data || data.length < 1000) break;
  }
  return total;
}
