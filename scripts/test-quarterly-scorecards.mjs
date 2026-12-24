// Quarterly scorecards against the real DEV database: first save, loading saved answers, editing,
// duplicates, isolation between students, and what NaveAI reads afterwards. DEV only.
// Needs the fictitious students (scripts/dev-create-test-user.mjs on dev), the migration
// quarterly_scorecards_open_date.sql on DEV, and a DEV API to exchange the token.
//   TEST_API=http://localhost:3101 node scripts/test-quarterly-scorecards.mjs
import '../server/lib/env.js'; // refuses to run unless Supabase = DEV and Clerk keys are test keys
import { createClient } from '@supabase/supabase-js';
import { latestOpenQuarter } from '../src/lib/quarters.js';
import { formFromRecord, rowFromForm, changedColumns } from '../src/lib/scorecardForm.js';
import { getStudentContext } from '../server/routes/nave-ai.js';

const API = process.env.TEST_API || 'http://localhost:3101';
const URL_ = process.env.VITE_SUPABASE_URL, ANON = process.env.VITE_SUPABASE_ANON_KEY;
const svc = createClient(URL_, process.env.SUPABASE_SERVICE_KEY);
const T = 'quarterly_scorecards';
let failed = 0;
function check(action, expected, actual, ok) {
  if (!ok) failed += 1;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${action}\n      expected: ${expected}\n      actual:   ${actual}`);
}
const clerk = (path, init = {}) => fetch(`https://api.clerk.com/v1${path}`, {
  ...init, headers: { Authorization: `Bearer ${process.env.CLERK_SECRET_KEY}`, 'Content-Type': 'application/json' },
}).then(async r => { if (!r.ok) throw new Error(`Clerk ${path} ${r.status}`); return r.json(); });
const sessions = [];
async function login(email) {
  const [user] = await clerk(`/users?email_address=${encodeURIComponent(email)}`);
  if (!user) throw new Error(`NOT_TESTED: no DEV test user ${email}`);
  const s = await clerk('/sessions', { method: 'POST', body: JSON.stringify({ user_id: user.id }) });
  sessions.push(s.id);
  const { jwt } = await clerk(`/sessions/${s.id}/tokens`, { method: 'POST' });
  const { token } = await (await fetch(`${API}/api/auth/supabase-token`, { method: 'POST', headers: { Authorization: `Bearer ${jwt}` } })).json();
  if (!token) throw new Error(`no Supabase token for ${email}`);
  return { id: user.id, db: createClient(URL_, ANON, { accessToken: async () => token }) };
}

const quarter = latestOpenQuarter();
const tag = `PROBE-Q-${Date.now()}`;
let A, id;
try {
  A = await login('dev-student-michal+clerk_test@example.com');
  const B = await login('dev-student-yoav+clerk_test@example.com');
  const mine = () => A.db.from(T).select('*').eq('user_id', A.id).eq('quarter', quarter);
  if ((await mine()).data?.length) throw new Error(`the DEV test student already has a ${quarter} scorecard; not touching it`);

  const first = { ...formFromRecord(null), reward: tag, vision_next: `${tag} חזון ראשון`, goal_cash_month: '20000', effort_short: 0, fun_month_1: 'טיול' };
  const ins = await A.db.from(T).insert({ user_id: A.id, quarter, ...rowFromForm(first) }).select('*').single();
  id = ins.data?.id;
  check(`student saves ${quarter}`, 'saved', ins.error?.message || 'saved', !!id);
  if (!id) throw new Error('first save failed; nothing more to test');

  const loaded = (await mine()).data[0];
  check('saved answers load back into the form', 'identical to what was typed', JSON.stringify(changedColumns(first, loaded)),
    JSON.stringify(formFromRecord(loaded)) === JSON.stringify(formFromRecord({ ...rowFromForm(first) })));

  const changes = changedColumns({ ...formFromRecord(loaded), vision_next: `${tag} חזון מעודכן` }, loaded);
  const up = await A.db.from(T).update(changes).eq('id', id).eq('user_id', A.id).select('id');
  const after = (await mine()).data;
  const { vision_next: _a, ...restBefore } = loaded, { vision_next: vision, ...restAfter } = after[0];
  check('student edits one answer', 'one row; only vision_next differs', `${up.error?.message || 'ok'}, rows=${after.length}, sent=${Object.keys(changes)}`,
    !up.error && after.length === 1 && vision === `${tag} חזון מעודכן` && JSON.stringify(restBefore) === JSON.stringify(restAfter));

  const dup = await A.db.from(T).insert({ user_id: A.id, quarter, ...rowFromForm(formFromRecord(null)) }).select('id');
  const kept = (await mine()).data;
  check('a second blank save of the same quarter (stale tab)', '23505, answers kept', `${dup.error?.code}, rows=${kept.length}`,
    dup.error?.code === '23505' && kept.length === 1 && kept[0].vision_next === vision);

  const br = await B.db.from(T).select('id').eq('id', id);
  check('another student reads it', '0 rows', `rows=${br.data?.length}`, !br.error && br.data.length === 0);
  const bu = await B.db.from(T).update({ reward: 'X' }).eq('id', id).select('id');
  const bd = await B.db.from(T).delete().eq('id', id).select('id');
  const still = (await mine()).data;
  check('another student edits or deletes it', '0 rows, unchanged', `updated=${bu.data?.length ?? 0}, deleted=${bd.data?.length ?? 0}`,
    still.length === 1 && still[0].reward === tag);

  const { ctx } = await getStudentContext(A.id);
  check('NaveAI reads the edited scorecard', 'updated vision, not the first one', `updated=${ctx.includes('חזון מעודכן')}, first=${ctx.includes('חזון ראשון')}`,
    ctx.includes(`${tag} חזון מעודכן`) && !ctx.includes('חזון ראשון') && ctx.includes(quarter));
  const other = await getStudentContext(B.id);
  check("NaveAI context of another student", 'does not contain it', `contains=${other.ctx.includes(tag)}`, !other.ctx.includes(tag));
} catch (e) {
  failed += 1;
  console.log('STOPPED ', e.message);
} finally {
  if (id) await svc.from(T).delete().eq('id', id);
  for (const s of sessions) await clerk(`/sessions/${s}/revoke`, { method: 'POST' }).catch(() => {});
}
console.log(failed ? `\n${failed} FAILED` : '\nAll passed');
process.exit(failed ? 1 : 0);
