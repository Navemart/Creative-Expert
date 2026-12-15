// ── Project payments + business status ───────────────────────
// Pure helpers, shared by the clients & projects page and its tests.
// The business status is DERIVED from two existing sources and never stored:
//   1. the work status   → projects.status ('completed' = the work is done)
//   2. the payments      → projects.installment_plan (paid flags) or, with no plan,
//                          projects.received_amount
// No extra column, no parallel money data.

// Installment amount: the stored ₪ amount, or its percentage of the deal
export function instAmt(inst, total) {
  if (!total) return 0;
  return (inst.amount != null && Number(inst.amount) !== 0)
    ? Number(inst.amount)
    : Math.round((parseFloat(inst.percentage) || 0) / 100 * total);
}

export function computePaid(plan, deal) {
  return plan.filter(i => i.paid).reduce((s, i) => s + instAmt(i, deal), 0);
}

// What the client has paid so far (same source the page always used)
export function projectPaid(proj) {
  const hasPlan = proj.installment_plan?.length > 0;
  return hasPlan ? computePaid(proj.installment_plan, proj.total_amount) : (proj.received_amount || 0);
}

// Open balance in ₪ of ONE project (never mixed with the client's other projects).
// Same rule in the clients tab and the projects tab.
//
// With an installment plan:
//   balance = the unpaid installments + any part of the deal the plan does not cover.
//   Percentage rounding can leave the plan a shekel or so away from the deal; that
//   technical gap (≤ ₪1 per installment) is ignored. A larger gap is real money and
//   stays in the balance, even when every installment is marked paid.
// Without a plan:
//   balance = deal − received; less than ₪1 counts as paid.
export function planGap(proj) {
  const plan  = proj.installment_plan || [];
  const total = Number(proj.total_amount) || 0;
  if (!plan.length || !total) return 0;
  const gap = total - plan.reduce((s, i) => s + instAmt(i, total), 0);
  return Math.abs(gap) <= plan.length ? 0 : gap;   // within tolerance → rounding, not money
}

const round2 = n => Math.round(n * 100) / 100;   // ₪ to the agora

export function projectBalance(proj) {
  const total = Number(proj.total_amount) || 0;
  const plan  = proj.installment_plan || [];
  if (plan.length > 0) {
    const unpaid = plan.filter(i => !i.paid).map(i => instAmt(i, total)).filter(a => a > 0);
    const left   = unpaid.reduce((s, a) => s + a, 0) + Math.max(0, planGap(proj));
    return left > 0 ? round2(left) : 0;              // an unpaid installment is never rounded away
  }
  const left = total - (Number(proj.received_amount) || 0);
  return left >= 1 ? round2(left) : 0;
}

// Four separate groups, no overlap:
//   'active'           — the work still needs doing
//   'awaiting_payment' — the work is done, a balance is still open
//   'closed'           — the work is done and the balance is 0
//   'inactive'         — on hold or cancelled (the original statuses are kept)
export const BIZ_ACTIVE   = 'active';
export const BIZ_AWAITING = 'awaiting_payment';
export const BIZ_CLOSED   = 'closed';
export const BIZ_INACTIVE = 'inactive';
export const INACTIVE_STATUSES = ['on_hold', 'cancelled'];

export function projectBizState(proj) {
  if (INACTIVE_STATUSES.includes(proj.status)) return BIZ_INACTIVE;
  if (proj.status !== 'completed') return BIZ_ACTIVE;
  return projectBalance(proj) > 0 ? BIZ_AWAITING : BIZ_CLOSED;
}

export function inBizFilter(proj, filter) {
  return projectBizState(proj) === filter;
}

// ── Client card (clients tab) ─────────────────────────────────
// A client's open balance is the sum of each project's own balance, so a payment
// gap on one project never closes or opens another project.
export function clientBalance(projects) {
  return projects.reduce((s, p) => s + projectBalance(p), 0);
}
// Projects of the client that still need work (the "פעילים" group only)
export function activeWorkCount(projects) {
  return projects.filter(p => projectBizState(p) === BIZ_ACTIVE).length;
}

// ── Payments without an installment plan (client card) ────────
// Uses the existing projects.received_amount — a running total, nothing new is stored.
const shekel = n => '₪' + Number(n).toLocaleString('he-IL', { maximumFractionDigits: 2 });

// A typed amount: digits with up to 2 decimals (commas allowed). null when not valid.
export function parseAmount(raw) {
  const s = String(raw ?? '').trim().replace(/,/g, '');
  if (!/^\d+(\.\d{1,2})?$/.test(s)) return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

// A new partial payment is ADDED to what was received. Returns { amount, newReceived } or { error }.
export function checkPartialPayment(proj, raw) {
  const total    = Number(proj.total_amount) || 0;
  const received = Number(proj.received_amount) || 0;
  const amount   = parseAmount(raw);
  if (amount == null || amount <= 0) return { error: 'יש להזין סכום חיובי' };
  const left = Math.round((total - received) * 100) / 100;
  if (left <= 0) return { error: 'אין יתרה פתוחה בפרויקט' };
  if (amount > left) return { error: `הסכום גבוה מהיתרה לתשלום (${shekel(left)})` };
  return { amount, newReceived: Math.round((received + amount) * 100) / 100 };
}

// Correcting a mistake: the TOTAL received is replaced, between 0 and the deal amount.
export function checkReceivedCorrection(proj, raw) {
  const total = Number(proj.total_amount) || 0;
  const value = parseAmount(raw);
  if (value == null) return { error: 'יש להזין סכום תקין (0 ומעלה)' };
  if (value > total) return { error: `הסכום שהתקבל לא יכול לעלות על סכום העסקה (${shekel(total)})` };
  return { newReceived: value };
}
