// Student context tests (DEV): privacy of every query, edge cases of the renderer, and the real context
// for the fictitious test student. Run: node server/services/test_student_context.mjs [--write-dir=<dir>]
import '../lib/env.js';
import { writeFileSync } from 'fs';
import { getStudentContext, renderStudentContext } from '../routes/nave-ai.js';
import { sbService } from '../lib/supabase.js';

const results = [];
const check = (name, ok, detail = '') => { results.push({ name, ok: !!ok, detail }); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${!ok && detail ? ` — ${detail}` : ''}`); };
const NOW = new Date('2026-12-12T09:00:00Z');
const clean = (c) => !/undefined|NaN|Infinity|\bnull\b|\[object/.test(c);
const sub = (month, extra = {}) => ({ month: `${month}-01`, created_at: `${month}-28T10:00:00Z`, ...extra });

// ── A. Privacy: every student-owned query is filtered by the signed-in user ──
{
  const calls = [];
  const builder = (table) => {
    const rec = { table, filters: [] };
    calls.push(rec);
    const b = {
      select() { return b; }, order() { return b; }, limit() { return b; },
      eq(col, val) { rec.filters.push([col, val]); return b; },
      maybeSingle() { rec.single = true; return b; },
      then(res) { return Promise.resolve({ data: rec.single ? null : [], error: null }).then(res); },
    };
    return b;
  };
  const uid = 'user_fixture_signed_in';
  await getStudentContext(uid, { db: { from: builder }, now: NOW });
  const shared = new Set(['training_modules', 'training_lessons']);
  const own = calls.filter(c => !shared.has(c.table));
  check('privacy: every student table filtered by user_id of the signed-in user',
    own.length >= 10 && own.every(c => c.filters.some(([k, v]) => k === 'user_id' && v === uid)),
    JSON.stringify(own.filter(c => !c.filters.some(([k, v]) => k === 'user_id' && v === uid)).map(c => c.table)));
  check('privacy: unfiltered queries are only shared program metadata',
    calls.filter(c => !c.filters.length).every(c => shared.has(c.table)), calls.filter(c => !c.filters.length).map(c => c.table).join(','));
  const empty = await getStudentContext(null, { db: { from: builder }, now: NOW });
  check('privacy: no user → no context and no queries for it', empty.ctx === '');
}

// ── B. Renderer edge cases (fixtures, fictitious) ──
{
  const c = renderStudentContext({}, NOW);
  check('empty: today in system time zone', c.includes('היום: 2026-12-12'));
  check('empty: missing data stated, not invented', c.includes('דיווח חודשי: אין דיווחים') && c.includes('חסר במערכת: חזון, יעד הכנסה, מספר החופש (אין שדה במערכת), שעות וימי עבודה רצויים (אין שדה במערכת)'));
  check('empty: no undefined/NaN/null in output', clean(c));
}
{
  const c = renderStudentContext({ submissions: [
    sub('2026-10', { total_income: 0, leads: 0, price_quotes_sent: 0, price_quotes_approved: 0, sales_calls_set: 0, sales_calls_showed: 0 }),
    sub('2026-11', { total_income: 5000, leads: 4, price_quotes_sent: 2, price_quotes_approved: 1, sales_calls_set: 2, sales_calls_showed: 0 }),
  ] }, NOW);
  check('division by zero: change from 0 not computed', c.includes('2026-11: לא ניתן לחשב (בסיס 0)') && c.includes('הכנסה 2026-10→2026-11: לא ניתן לחשב (בסיס 0)'));
  check('division by zero: rate with 0 denominator shown as —', c.includes('אחוז אישור הצעות מחיר: — → 50%') && c.includes('אחוז הגעה לשיחות שנקבעו: — → 0%'));
  check('zero reported is 0', /\| הכנסה ₪ \| 0 \| 5,000 \|/.test(c));
  check('division by zero: clean output', clean(c));
}
{
  const c = renderStudentContext({ submissions: [sub('2026-07', { total_income: 8000 }), sub('2026-09', { total_income: 9000 }), sub('2026-11', { total_income: 12000, leads: null })] }, NOW);
  check('missing months: shown as "אין", not 0', /\| הכנסה ₪ \| 8,000 \| אין \| 9,000 \| אין \| 12,000 \|/.test(c));
  check('missing months: listed as overdue', c.includes('לא הוגשו אף שמועד ההגשה עבר: 2026-08, 2026-10'));
  check('missing months: no month-over-month change across a gap', !c.includes('שינוי בהכנסה מהחודש הקודם') && c.includes('(יש חודשים ללא דיווח בטווח)'));
  check('missing months: average over reported months only', c.includes('ממוצע הכנסה: ₪9,667 (על 3 חודשים מדווחים)'));
  check('all-empty metric row omitted', !c.includes('| לידים |'));
}
{
  const c = renderStudentContext({ submissions: [sub('2026-10', { total_income: 7000, leads: 3 }), sub('2026-11', { total_income: 7500, leads: null })] }, NOW);
  check('unfilled field shown as "?" (distinct from 0 and from missing month)', /\| לידים \| 3 \| \? \|/.test(c));
}
{
  // Client names are not sent to the model by default (Nave, 2026-12-12): even if a row carries one.
  const c = renderStudentContext({ deals: [{ created_at: '2026-11-20T10:00:00Z', total_amount: 7500, client_name: 'לקוחה בדיקה פיקטיבית', notes: null }] }, NOW);
  check('deals: amount shown, client name never sent', c.includes('7,500') && !c.includes('לקוחה בדיקה פיקטיבית') && !c.includes('לקוח:'), c.slice(c.indexOf('עסקאות'), c.indexOf('עסקאות') + 120));
}

{
  const late = renderStudentContext({ submissions: [sub('2026-10', { total_income: 7000 })] }, NOW);
  check('overdue: November report missing after Dec 10', late.includes('לא הוגשו אף שמועד ההגשה עבר: 2026-11') && /\| הכנסה ₪ \| 7,000 \| אין \|/.test(late));
  const early = renderStudentContext({ submissions: [sub('2026-10', { total_income: 7000 })] }, new Date('2026-12-05T09:00:00Z'));
  check('not overdue before the 10th', !early.includes('לא הוגשו') && early.includes('הבא: 2026-11, עד 2026-12-10'));
}
{
  const c = renderStudentContext({ submissions: [sub('2026-11', { total_income: 1000, created_at: '2026-12-01T10:00:00Z' }), sub('2026-11', { total_income: 2000, created_at: '2026-12-03T10:00:00Z' })] }, NOW);
  check('duplicate month: latest submission wins', c.includes('| הכנסה ₪ | 2,000 |'));
}
{
  const base = { display_name: 'פיקטיבי', business_name: 'בדיקה', ctx_specialization: 'מיתוג' };
  const stale = renderStudentContext({ profile: { ...base, updated_at: '2026-05-01T10:00:00Z' } }, NOW);
  const fresh = renderStudentContext({ profile: { ...base, updated_at: '2026-12-09T10:00:00Z' } }, NOW);
  check('stale profile flagged with age', stale.includes('עודכן 2026-05-01, לפני 225 ימים — לא עודכן מעל 90 יום'));
  check('fresh profile not flagged', fresh.includes('לפני 3 ימים') && !fresh.includes('לא עודכן מעל'));
  check('profile section carries update date', fresh.includes('## פרופיל עסקי (חדר הקונטקסט, עודכן 2026-12-09)'));
  const offers = renderStudentContext({ profile: { ...base, ctx_offers: [{ offer_name: '', offer_price: '' }, { offer_name: '', offer_price: '4,500 ₪' }] } }, NOW);
  check('empty offer hidden, partial offer kept', !offers.includes('שירות 1: —') && offers.includes('### שירות 1: (ללא שם)\nמחיר: 4,500 ₪'));
  const noOffers = renderStudentContext({ profile: { ...base, ctx_offers: [{ offer_name: '' }] } }, NOW);
  check('only empty offers → no offers section', !noOffers.includes('שירותים והצעות'));
}
{
  const d = {
    submissions: [sub('2026-11', { total_income: 14800 })],
    scorecard: [{ quarter: 'Q4-2026', created_at: '2026-10-02T10:00:00Z', vision_next: 'סטודיו עם 3 לקוחות קבועים', goal_cash_month: 20000, fun_freedom: 'יום חופשי בשבוע' }],
    checkins: [{ checked_date: '2026-12-01', focus: 'להעלות מחיר ל-9,000', bottleneck: 'פחד מסירוב' }],
    lessons: [{ id: 'L5', module_key: 'level-1', title: '5. מספר החופש™ שלכם' }, { id: 'L9', module_key: 'level-1', title: 'שיעור אחר' }],
    notes: [{ lesson_id: 'L5', body: 'צריכה 18 אלף בחודש', updated_at: '2026-11-20T10:00:00Z' }, { lesson_id: 'L9', body: 'לא רלוונטי', updated_at: '2026-11-20T10:00:00Z' }],
    modules: [{ key: 'foundation', title: 'שלב 0 — יסודות' }, { key: 'level-1', title: 'החזון' }],
    access: [], completions: [{ lesson_id: 'L5', created_at: '2026-11-21T10:00:00Z' }],
    posi: [{ module_key: 'level-1', status: 'submitted', attempt_number: 1, submitted_at: '2026-11-22T10:00:00Z' }],
  };
  const c = renderStudentContext(d, NOW);
  check('goals: quarterly vision and goal with source', c.includes('חזון לרבעון הבא (כרטיס רבעוני Q4-2026): סטודיו עם 3 לקוחות קבועים'));
  check('goals: income vs goal computed in code', c.includes('ההכנסה ב-2026-11 היא 74% מהיעד (מחושב)'));
  check('goals: fun_freedom not presented as freedom number', c.includes('(כרטיס רבעוני Q4-2026; זה אינו מספר החופש)') && c.includes('מספר החופש (אין שדה במערכת)'));
  check('vision exercise notes used only from vision lessons, labeled as free text', c.includes('הערות שכתב בשיעור «5. מספר החופש™ שלכם» (2026-11-20; טקסט חופשי, לא שדה מובנה): צריכה 18 אלף בחודש') && !c.includes('לא רלוונטי'));
  check('check-ins with meeting date', c.includes('- 2026-12-01: פוקוס שסוכם: להעלות מחיר ל-9,000 | צוואר בקבוק: פחד מסירוב'));
  check('progress: counts, POSI status, no inferred skill', c.includes('שיעורים שסומנו כהושלמו: 1 מתוך 2 (החזון 1/2; אחרון 2026-11-21)') && c.includes('החזון: הוגש, ממתין לבדיקה') && c.includes('לא מעיד על יישום או על יכולת מקצועית'));
  check('progress: no module_access rows → all open (existing app rule)', c.includes('אין הגבלת שלבים'));
  const zeroGoal = renderStudentContext({ ...d, scorecard: [{ ...d.scorecard[0], goal_cash_month: 0 }] }, NOW);
  check('goal 0 → no percentage', !zeroGoal.includes('מהיעד (מחושב)') && clean(zeroGoal));
  check('full fixture: clean output', clean(c));
}
{
  const c = renderStudentContext({}, new Date('2026-12-31T22:30:00Z'));
  check('time zone: 22:30 UTC on Dec 31 is Jan 1 in Israel', c.includes('היום: 2027-01-01'));
}

// ── C. Real context for the fictitious DEV test student ──
const email = 'dev-student-michal+clerk_test@example.com';
const users = await fetch('https://api.clerk.com/v1/users?email_address=' + encodeURIComponent(email), { headers: { Authorization: `Bearer ${process.env.CLERK_SECRET_KEY}` } }).then(r => r.json());
if (!users?.[0]?.id) check('real DEV context', false, 'test user not found (NOT_TESTED)');
else {
  const { ctx } = await getStudentContext(users[0].id, { now: NOW });
  // The date the profile row really holds: the test user is re-created from time to time.
  const { data: row } = await sbService().from('student_profiles').select('updated_at').eq('user_id', users[0].id).single();
  const updated = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem' }).format(new Date(row.updated_at));
  check('real: today, profile date and report freshness present', ctx.includes('היום: 2026-12-12') && ctx.includes(`עודכן ${updated}`) && ctx.includes('דיווח חודשי: אחרון לחודש 2026-11'));
  check('real: chronological table and computed trends', ctx.includes('| מדד | 2026-09 | 2026-10 | 2026-11 |') && ctx.includes('2026-10: +26%, 2026-11: +23%') && ctx.includes('הכנסה 2026-09→2026-11: +56%'));
  check('real: empty offer not shown', !ctx.includes('שירות 1'));
  check('real: missing goals stated', ctx.includes('חסר במערכת: חזון, יעד הכנסה'));
  check('real: clean output', clean(ctx));
  const dir = process.argv.find(a => a.startsWith('--write-dir='))?.split('=')[1];
  if (dir) writeFileSync(`${dir}/ctx_after_impl.txt`, ctx);
}

const failed = results.filter(r => !r.ok).length;
console.log(`\nסה"כ: PASS:${results.length - failed} FAIL:${failed}`);
process.exit(failed ? 1 : 0);
