// Unit tests for the projects-tab business status (src/lib/projectStatus.js).
// Run: node scripts/test-project-status.mjs   — no DB, no network.
import assert from 'node:assert/strict';
import {
  projectPaid, projectBalance, projectBizState, inBizFilter, planGap,
  clientBalance, activeWorkCount, parseAmount, checkPartialPayment, checkReceivedCorrection,
  BIZ_ACTIVE, BIZ_AWAITING, BIZ_CLOSED, BIZ_INACTIVE,
} from '../src/lib/projectStatus.js';

let pass = 0, fail = 0;
function t(name, fn) {
  try { fn(); pass++; console.log('PASS', name); }
  catch (e) { fail++; console.log('FAIL', name, '\n  ', e.message); }
}
const plan = (...paid) => paid.map((p, i) => ({ label: `t${i}`, amount: 1000, percentage: 0, paid: p }));
const ALL = [BIZ_ACTIVE, BIZ_AWAITING, BIZ_CLOSED, BIZ_INACTIVE];
// Every project is in exactly one filter
const onlyIn = (p, key) => ALL.forEach(f => assert.equal(inBizFilter(p, f), f === key, `filter ${f}`));

// ── The four groups ───────────────────────────────────────────
t('active, no payment → active only, balance = total', () => {
  const p = { status: 'in_progress', total_amount: 3000, received_amount: 0, installment_plan: [] };
  assert.equal(projectBalance(p), 3000);
  onlyIn(p, BIZ_ACTIVE);
});
t('active, partly paid (plan) → active only', () => {
  const p = { status: 'in_progress', total_amount: 3000, installment_plan: plan(true, false, false) };
  assert.equal(projectPaid(p), 1000); assert.equal(projectBalance(p), 2000);
  onlyIn(p, BIZ_ACTIVE);
});
t('scenario D: fully paid, work not done → active only', () => {
  const p = { status: 'revisions', total_amount: 3000, installment_plan: plan(true, true, true) };
  assert.equal(projectBalance(p), 0);
  onlyIn(p, BIZ_ACTIVE);
});
t('scenario B: completed + balance → awaiting payment only (not in active)', () => {
  const p = { status: 'completed', total_amount: 3000, installment_plan: plan(true, true, false) };
  onlyIn(p, BIZ_AWAITING);
});
t('scenario A: completed + fully paid → closed only', () => {
  const p = { status: 'completed', total_amount: 3000, installment_plan: plan(true, true, true) };
  onlyIn(p, BIZ_CLOSED);
});
t('on hold → inactive only, even when paid or unpaid', () => {
  onlyIn({ status: 'on_hold', total_amount: 100, received_amount: 100 }, BIZ_INACTIVE);
  onlyIn({ status: 'on_hold', total_amount: 3000, installment_plan: plan(true, false, false) }, BIZ_INACTIVE);
});
t('cancelled → inactive only, with or without a balance', () => {
  onlyIn({ status: 'cancelled', total_amount: 0 }, BIZ_INACTIVE);
  onlyIn({ status: 'cancelled', total_amount: 5000, received_amount: 1000 }, BIZ_INACTIVE);
});
t('on hold and cancelled stay two different statuses', () => {
  const held = { status: 'on_hold' }, cancelled = { status: 'cancelled' };
  assert.notEqual(held.status, cancelled.status);
  assert.equal(projectBizState(held), projectBizState(cancelled));
});
t('back to work from on hold → active, payments untouched', () => {
  const held = { status: 'on_hold', total_amount: 3000, installment_plan: plan(true, false, false) };
  const back = { ...held, status: 'in_progress' };
  onlyIn(back, BIZ_ACTIVE);
  assert.equal(projectPaid(back), projectPaid(held));
  assert.deepEqual(back.installment_plan, held.installment_plan);
});
t('every work status lands in exactly one filter', () => {
  for (const status of ['not_started', 'in_progress', 'review', 'revisions', 'completed', 'on_hold', 'cancelled', null, 'legacy_value']) {
    for (const pay of [plan(false, false, false), plan(true, true, true)]) {
      const p = { status, total_amount: 3000, installment_plan: pay };
      assert.equal(ALL.filter(f => inBizFilter(p, f)).length, 1, String(status));
    }
  }
});

// ── Transitions ───────────────────────────────────────────────
t('scenario C: last installment paid on an awaiting project → closed with no status change', () => {
  const p = { status: 'completed', total_amount: 3000, installment_plan: plan(true, true, false) };
  assert.equal(projectBizState(p), BIZ_AWAITING);
  assert.equal(projectBizState({ ...p, installment_plan: plan(true, true, true) }), BIZ_CLOSED);
});
t('scenario E1: reopen a closed project → active', () => {
  const p = { status: 'completed', total_amount: 3000, installment_plan: plan(true, true, true) };
  assert.equal(projectBizState({ ...p, status: 'revisions' }), BIZ_ACTIVE);
});
t('scenario E2: payment corrected on a closed project → awaiting payment', () => {
  const p = { status: 'completed', total_amount: 3000, installment_plan: plan(true, true, true) };
  assert.equal(projectBizState({ ...p, installment_plan: plan(true, false, true) }), BIZ_AWAITING);
});

// ── Payment sources and rounding ──────────────────────────────
t('no plan: received_amount is the payment source', () => {
  const p = { status: 'completed', total_amount: 5000, received_amount: 2000, installment_plan: [] };
  assert.equal(projectBalance(p), 3000); assert.equal(projectBizState(p), BIZ_AWAITING);
  assert.equal(projectBizState({ ...p, received_amount: 5000 }), BIZ_CLOSED);
});
t('no plan: less than ₪1 left counts as paid, ₪1 does not', () => {
  assert.equal(projectBalance({ total_amount: 1000, received_amount: 999.5 }), 0);
  assert.equal(projectBalance({ total_amount: 1000, received_amount: 999 }), 1);
});
t('no price (total 0) + completed → closed', () => {
  assert.equal(projectBizState({ status: 'completed', total_amount: 0, received_amount: 0 }), BIZ_CLOSED);
});
t('overpaid → balance 0, never negative', () => {
  assert.equal(projectBalance({ status: 'completed', total_amount: 1000, received_amount: 1500 }), 0);
});
t('rounding: percentage plan 33.33/33.33/33.34 all paid → closed (technical gap ignored)', () => {
  const p = { status: 'completed', total_amount: 1000, installment_plan: [
    { percentage: 33.33, amount: 0, paid: true }, { percentage: 33.33, amount: 0, paid: true }, { percentage: 33.34, amount: 0, paid: true },
  ] };
  assert.equal(planGap(p), 0);
  assert.equal(projectBalance(p), 0); assert.equal(projectBizState(p), BIZ_CLOSED);
});
t('rounding: ₪1 per installment is the most that counts as rounding', () => {
  const p = { status: 'completed', total_amount: 3003, installment_plan: plan(true, true, true) }; // gap ₪3, 3 installments
  assert.equal(planGap(p), 0); assert.equal(projectBizState(p), BIZ_CLOSED);
});
t('real gap: every installment paid but the plan covers less than the deal → still awaiting', () => {
  const p = { status: 'completed', total_amount: 4000, installment_plan: plan(true, true, true) }; // ₪1,000 not covered
  assert.equal(planGap(p), 1000);
  assert.equal(projectBalance(p), 1000); assert.equal(projectBizState(p), BIZ_AWAITING);
});
t('real gap: one small unpaid installment is never rounded away', () => {
  const p = { status: 'completed', total_amount: 1000, installment_plan: [
    { amount: 999.6, paid: true }, { amount: 0.4, paid: false },
  ] };
  assert.equal(projectBalance(p), 0.4); assert.equal(projectBizState(p), BIZ_AWAITING);
});
t('plan larger than the deal (overpaid plan) → balance = unpaid installments only', () => {
  const p = { status: 'completed', total_amount: 2000, installment_plan: plan(true, true, false) }; // plan sums to 3000
  assert.equal(projectBalance(p), 1000);
});
t('null/legacy fields (old projects) do not crash', () => {
  const p = { status: 'completed', total_amount: null, received_amount: null, installment_plan: null };
  assert.equal(projectBalance(p), 0); assert.equal(projectBizState(p), BIZ_CLOSED);
  assert.equal(projectBizState({ status: null }), BIZ_ACTIVE);
});
t('numeric strings from the DB are handled', () => {
  const p = { status: 'completed', total_amount: '3000', received_amount: '1000', installment_plan: [] };
  assert.equal(projectBalance(p), 2000);
});

// ── One client, several projects ──────────────────────────────
t('client with several projects: each project is judged on its own payments', () => {
  const projects = [
    { id: 'a', status: 'in_progress', total_amount: 3000, installment_plan: plan(false, false, false) }, // active, owes 3000
    { id: 'b', status: 'completed',   total_amount: 3000, installment_plan: plan(true, true, false) },   // awaiting, owes 1000
    { id: 'c', status: 'completed',   total_amount: 2000, received_amount: 2000 },                       // closed
    { id: 'd', status: 'on_hold',     total_amount: 1000, received_amount: 0 },                          // inactive, owes 1000
    { id: 'e', status: 'revisions',   total_amount: 3000, installment_plan: plan(true, true, true) },    // active, paid
    { id: 'f', status: 'cancelled',   total_amount: 0 },                                                 // inactive
  ];
  assert.deepEqual(projects.map(projectBizState), [BIZ_ACTIVE, BIZ_AWAITING, BIZ_CLOSED, BIZ_INACTIVE, BIZ_ACTIVE, BIZ_INACTIVE]);
  // The client's total balance (5,000) does not keep project c open, and c's payment does not close b
  assert.equal(clientBalance(projects), 5000);
  assert.equal(projectBalance(projects[2]), 0);
  assert.equal(projectBalance(projects[1]), 1000);
  // Client card counter: only projects that still need work
  assert.equal(activeWorkCount(projects), 2);
  // Paying b in full closes b only
  const paidB = projects.map(p => p.id === 'b' ? { ...p, installment_plan: plan(true, true, true) } : p);
  assert.deepEqual(paidB.map(projectBizState), [BIZ_ACTIVE, BIZ_CLOSED, BIZ_CLOSED, BIZ_INACTIVE, BIZ_ACTIVE, BIZ_INACTIVE]);
  assert.equal(clientBalance(paidB), 4000);
  // Filter counts add up to the number of projects (no duplicates, none missing)
  assert.equal(ALL.reduce((s, f) => s + projects.filter(p => inBizFilter(p, f)).length, 0), projects.length);
});
t('client balance never goes negative because of one overpaid project', () => {
  assert.equal(clientBalance([
    { total_amount: 1000, received_amount: 1500 },
    { total_amount: 1000, received_amount: 0 },
  ]), 1000);
});


// ── Partial payments without a plan ───────────────────────────
t('partial payments add up, then the rest is paid → closed', () => {
  let p = { status: 'completed', total_amount: 5000, received_amount: 0, installment_plan: [] };
  for (const [raw, expect] of [['1000', 1000], ['1,500', 2500], ['499.50', 2999.5]]) {
    const r = checkPartialPayment(p, raw);
    assert.equal(r.error, undefined); assert.equal(r.newReceived, expect);
    p = { ...p, received_amount: r.newReceived };
    assert.equal(projectBizState(p), BIZ_AWAITING);
  }
  assert.equal(projectBalance(p), 2000.5);               // kept to the agora: received + balance = deal
  const last = checkPartialPayment(p, '2000.50');
  p = { ...p, received_amount: last.newReceived };
  assert.equal(p.received_amount, 5000); assert.equal(projectBizState(p), BIZ_CLOSED);
});
t('invalid amounts are refused', () => {
  const p = { total_amount: 5000, received_amount: 1000 };
  for (const raw of ['', ' ', '-5', '0', '0.00', 'abc', '1e3', '12.345', 'NaN', 'Infinity', null, undefined])
    assert.ok(checkPartialPayment(p, raw).error, `should refuse ${JSON.stringify(raw)}`);
});
t('a payment above the balance is refused (no overpayment by mistake)', () => {
  const r = checkPartialPayment({ total_amount: 5000, received_amount: 4000 }, '1000.01');
  assert.match(r.error, /גבוה מהיתרה/);
  assert.equal(checkPartialPayment({ total_amount: 5000, received_amount: 4000 }, '1000').newReceived, 5000);
});
t('no open balance → no payment can be added', () => {
  assert.ok(checkPartialPayment({ total_amount: 5000, received_amount: 5000 }, '1').error);
});
t('correction replaces the total received, 0 … deal amount only', () => {
  const p = { total_amount: 5000, received_amount: 3000 };
  assert.equal(checkReceivedCorrection(p, '2000').newReceived, 2000);
  assert.equal(checkReceivedCorrection(p, '0').newReceived, 0);
  assert.ok(checkReceivedCorrection(p, '-1').error);
  assert.ok(checkReceivedCorrection(p, '5000.01').error);
  assert.ok(checkReceivedCorrection(p, 'x').error);
});
t('parseAmount accepts plain shekel amounts only', () => {
  assert.equal(parseAmount('2,500'), 2500); assert.equal(parseAmount(' 99.9 '), 99.9);
  assert.equal(parseAmount('-1'), null); assert.equal(parseAmount('1e2'), null);
});
t('cancelling or freezing a project never touches its balance', () => {
  const p = { status: 'in_progress', total_amount: 5000, received_amount: 1000, installment_plan: [] };
  for (const status of ['cancelled', 'on_hold']) {
    const q = { ...p, status };
    assert.equal(projectBizState(q), BIZ_INACTIVE);
    assert.equal(projectBalance(q), 4000);
    assert.equal(clientBalance([q]), 4000);          // still counted as debt for the client
  }
});

// ── Edit window: draft kept after a save conflict (src/lib/editConflict.js) ───────────
const { resolveEditConflict, takeSavedFinancials } = await import('../src/lib/editConflict.js');
const form = over => ({
  name: 'P', status: 'in_progress', notes: '', total_amount: '5000', received_amount: '1000',
  installment_plan: [], stages: [], deadline: '', ...over,
});
t('conflict: notes typed here are kept, a status changed elsewhere is taken (not reverted)', () => {
  const base = form(), draft = form({ notes: 'הערה חדשה' }), fresh = form({ status: 'review' });
  const r = resolveEditConflict(base, draft, fresh);
  assert.equal(r.form.notes, 'הערה חדשה');
  assert.equal(r.form.status, 'review');
  assert.deepEqual(r.changedElsewhere, ['status']); assert.deepEqual(r.keptMine, []);
  assert.equal(r.finConflict, false);
});
t('conflict: a field changed in both places keeps what the user typed and is listed', () => {
  const r = resolveEditConflict(form(), form({ status: 'completed' }), form({ status: 'on_hold' }));
  assert.equal(r.form.status, 'completed'); assert.deepEqual(r.keptMine, ['status']);
});
t('conflict: a payment made elsewhere is shown, never reverted, when the user did not touch money', () => {
  const base = form({ installment_plan: [{ id: 0, amount: '2000', paid: false }] });
  const fresh = form({ received_amount: '3000', installment_plan: [{ id: 0, amount: '2000', paid: true }] });
  const r = resolveEditConflict(base, { ...base, notes: 'x' }, fresh);
  assert.equal(r.finConflict, false);
  assert.equal(r.form.received_amount, '3000'); assert.equal(r.form.installment_plan[0].paid, true);
  assert.equal(r.form.notes, 'x');
});
t('conflict: money changed in both places → no merge, user values kept, save blocked', () => {
  const base = form(), draft = form({ total_amount: '6000' }), fresh = form({ received_amount: '1500' });
  const r = resolveEditConflict(base, draft, fresh);
  assert.equal(r.finConflict, true);
  assert.equal(r.form.total_amount, '6000'); assert.equal(r.form.received_amount, '1000');   // nothing combined
  const loaded = takeSavedFinancials(r.form, fresh);                                         // the user's explicit choice
  assert.equal(loaded.total_amount, '5000'); assert.equal(loaded.received_amount, '1500');
});
t('conflict: money changed only here, other fields elsewhere → no block, user money kept', () => {
  const r = resolveEditConflict(form(), form({ total_amount: '6000' }), form({ notes: 'מחלון אחר' }));
  assert.equal(r.finConflict, false); assert.equal(r.form.total_amount, '6000'); assert.equal(r.form.notes, 'מחלון אחר');
});

// ── Diagnostic log (src/lib/projectWriteLog.js), with an in-memory localStorage ────────
const mem = new Map();
globalThis.localStorage = { getItem: k => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, String(v)), removeItem: k => mem.delete(k) };
const L = await import('../src/lib/projectWriteLog.js');
const proj = { id: 'a', name: 'סוד', notes: 'סוד', status: 'in_progress', total_amount: 6000, received_amount: 2000,
  installment_plan: [{ amount: 2000, paid: true }, { amount: 2000, paid: false }] };
t('log: an unlogged change since the last load is recorded as external', () => {
  L.checkExternalChanges([proj]);                               // first load: snapshot only
  const later = { ...proj, received_amount: 4000, installment_plan: [{ amount: 2000, paid: true }, { amount: 2000, paid: true }] };
  const found = L.checkExternalChanges([later]);
  assert.equal(found.length, 1);
  assert.deepEqual(found[0].fields.sort(), ['installment_plan', 'received_amount']);
  assert.deepEqual(found[0].paid, ['✓·', '✓✓']);
});
t('log: a change made by a logged write (any tab of this browser) is not external', () => {
  L.logProjectEvent({ kind: 'write', action: 'quickProjStatusChange', id: 'a', fields: ['status'], outcome: 'ok' });
  const found = L.checkExternalChanges([{ ...proj, received_amount: 4000, installment_plan: [{ amount: 2000, paid: true }, { amount: 2000, paid: true }], status: 'review' }]);
  assert.equal(found.length, 0);
});
t('log: a refused (stale) write does not explain a change', () => {
  L.logProjectEvent({ kind: 'write', action: 'saveProject', id: 'a', fields: ['notes'], outcome: 'stale' });
  const found = L.checkExternalChanges([{ ...proj, status: 'review', received_amount: 4000, installment_plan: [{ amount: 2000, paid: true }, { amount: 2000, paid: true }], notes: 'אחר' }]);
  assert.deepEqual(found.map(f => f.fields), [['notes']]);
});
t('log: holds no names, notes or amounts', () => {
  const raw = [...mem.values()].join(' ');
  assert.ok(!raw.includes('סוד') && !raw.includes('אחר'), 'text leaked');
  assert.ok(!/\b(2000|4000|6000)\b/.test(raw), 'amount leaked');
  assert.deepEqual(L.describePatch({ notes: 'סוד', received_amount: 5, user_id: 'u' }), { fields: ['notes', 'received_amount'] });
});

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
