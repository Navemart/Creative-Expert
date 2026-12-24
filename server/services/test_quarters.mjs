// Quarterly scorecard opening dates: page rule (src/lib/quarters.js) and database rule
// (server/migrations/quarterly_scorecards_open_date.sql).
//   node server/services/test_quarters.mjs
// The database part runs the real migration on a throwaway local Postgres (needs initdb, pg_ctl, psql).
// It never connects to Supabase. Without a local Postgres that part is reported as NOT_TESTED.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { latestOpenQuarter, openQuarters } from '../../src/lib/quarters.js';
import { formFromRecord, rowFromForm, changedColumns } from '../../src/lib/scorecardForm.js';

let failed = 0;
function check(name, actual, expected) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  if (!ok) failed += 1;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : `\n      expected ${JSON.stringify(expected)}\n      actual   ${JSON.stringify(actual)}`}`);
}

// Offsets are written out: Israel is +02:00 in winter and +03:00 in summer.
const CASES = [
  ['2026-12-19T23:59:59+02:00', '2026-Q3', 'last second before Q4 opens'],
  ['2026-12-20T00:00:00+02:00', '2026-Q4', 'Q4 opens at midnight Israel time'],
  ['2026-12-24T12:00:00+02:00', '2026-Q4', 'today'],
  ['2026-12-31T23:59:59+02:00', '2026-Q4', 'last second of the year'],
  ['2027-01-01T00:00:00+02:00', '2026-Q4', 'new year keeps Q4'],
  ['2027-03-19T23:59:59+02:00', '2026-Q4', 'before Q1 opens'],
  ['2027-03-20T00:00:00+02:00', '2027-Q1', 'Q1 opens'],
  ['2027-04-01T00:00:00+03:00', '2027-Q1', 'Q1 to Q2'],
  ['2027-06-19T23:59:59+03:00', '2027-Q1', 'before Q2 opens'],
  ['2027-06-20T00:00:00+03:00', '2027-Q2', 'Q2 opens'],
  ['2027-07-01T00:00:00+03:00', '2027-Q2', 'Q2 to Q3'],
  ['2027-09-19T23:59:59+03:00', '2027-Q2', 'before Q3 opens'],
  ['2027-09-20T00:00:00+03:00', '2027-Q3', 'Q3 opens'],
  ['2027-10-01T00:00:00+03:00', '2027-Q3', 'Q3 to Q4'],
  ['2027-11-25T12:00:00+02:00', '2027-Q3', '20th of a mid-quarter month opens nothing'],
];
console.log('── Page rule');
for (const [at, expected, name] of CASES) check(`${at}  ${name}`, latestOpenQuarter(new Date(at)), expected);
check('list on 2026-12-24', openQuarters(new Date('2026-12-24T12:00:00+02:00')),
  ['2026-Q4', '2026-Q3', '2026-Q2', '2026-Q1', '2025-Q4', '2025-Q3', '2025-Q2', '2025-Q1']);
check('list on 2026-12-19 is the list from before this change', openQuarters(new Date('2026-12-19T12:00:00+02:00')),
  ['2026-Q3', '2026-Q2', '2026-Q1', '2025-Q4', '2025-Q3', '2025-Q2', '2025-Q1']);

console.log('── Form values');
{
  const saved = { id: 'x', quarter: '2026-Q4', reward: 'חופשה', impact_win_1: null, highest_cash_month: 0, goal_cash_month: 20000, clients_to_sign: null,
    current_level: 15000, effort_short: 0, effort_relations: 9, effort_proposals: 3, effort_proposals_note: 'הערה' };
  const form = formFromRecord(saved);
  check('saved answers are loaded, zeros included', [form.reward, form.impact_win_1, form.highest_cash_month, form.goal_cash_month, form.effort_short, form.current_level],
    ['חופשה', '', '0', '20000', 0, 15000]);
  check('opening and saving without edits changes no column', changedColumns(form, saved), {});
  check('only edited columns are sent', changedColumns({ ...form, reward: 'ספר', goal_cash_month: '25000' }, saved), { reward: 'ספר', goal_cash_month: 25000 });
  check('an answer can be cleared on purpose', changedColumns({ ...form, reward: '', goal_cash_month: '' }, saved), { reward: '', goal_cash_month: null });
  const blank = rowFromForm(formFromRecord(null));
  check('blank form: 19 columns, efforts at 5, numbers empty', [Object.keys(blank).length, blank.effort_short, blank.goal_cash_month, blank.reward], [19, 5, null, '']);
}

console.log('── Database rule (local Postgres, real migration)');
let dir;
try {
  execFileSync('initdb', ['--version']);
  dir = mkdtempSync('/tmp/q-');           // short path: Unix socket names are length-limited
} catch { console.log('NOT_TESTED  no local Postgres'); }

if (dir) {
  const env = { ...process.env, PGHOST: dir, PGUSER: 'postgres', PGDATABASE: 'postgres', PGPORT: '5432', LC_ALL: 'C' };
  const psql = (...args) => execFileSync('psql', ['-X', '-q', '-A', '-t', '-v', 'ON_ERROR_STOP=1', ...args], { env, encoding: 'utf8', stdio: 'pipe' }).trim();
  const attempt = sql => { try { psql('-c', sql); return 'ok'; } catch (e) { return /ERROR:\s+(.*)/.exec(e.stderr)?.[1] || String(e); } };
  try {
    execFileSync('initdb', ['-D', `${dir}/d`, '-U', 'postgres', '-A', 'trust', '-E', 'UTF8', '--locale=C'], { env, stdio: 'pipe' });
    execFileSync('pg_ctl', ['-D', `${dir}/d`, '-w', '-l', `${dir}/log`, '-o', `-k ${dir} -c listen_addresses=''`, 'start'], { env, stdio: 'ignore' });
    // Same roles, unique key and own-rows policy as Supabase, plus rows saved before the migration.
    psql('-c', `
      CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role BYPASSRLS;
      CREATE TABLE public.quarterly_scorecards (id serial PRIMARY KEY, user_id text NOT NULL, quarter text NOT NULL,
        reward text, created_at timestamptz DEFAULT now(), UNIQUE (user_id, quarter));
      ALTER TABLE public.quarterly_scorecards ENABLE ROW LEVEL SECURITY;
      CREATE POLICY "own rows" ON public.quarterly_scorecards FOR ALL TO authenticated USING (user_id = 'u1') WITH CHECK (user_id = 'u1');
      GRANT SELECT, INSERT, UPDATE, DELETE ON public.quarterly_scorecards TO authenticated;
      GRANT USAGE ON ALL SEQUENCES IN SCHEMA public TO authenticated;
      INSERT INTO public.quarterly_scorecards (user_id, quarter, reward) VALUES ('u1','2026-Q3','old'), ('u1','2999-Q4','legacy');`);
    const rows = () => psql('-c', 'SELECT id, user_id, quarter, reward, created_at FROM public.quarterly_scorecards ORDER BY id');
    const before = rows();
    const file = fileURLToPath(new URL('../migrations/quarterly_scorecards_open_date.sql', import.meta.url));
    psql('-f', file);
    psql('-f', file);
    check('migration runs twice and leaves existing rows unchanged', rows(), before);

    // Both rules, at the start and end of every Israeli day 2025–2040.
    const instants = psql('-c', `SELECT extract(epoch FROM (d + t) AT TIME ZONE 'Asia/Jerusalem')::bigint
      FROM generate_series(timestamp '2025-03-20', '2040-12-31', '1 day') d, unnest(ARRAY[interval '0', interval '23:59:59']) t ORDER BY 1`).split('\n').map(Number);
    const db = psql('-c', `SELECT (SELECT max(y || '-Q' || q) FROM generate_series(2025, 2041) y, generate_series(1, 4) q
        WHERE public.quarter_is_open(y || '-Q' || q, (d + t) AT TIME ZONE 'Asia/Jerusalem'))
      FROM generate_series(timestamp '2025-03-20', '2040-12-31', '1 day') d, unnest(ARRAY[interval '0', interval '23:59:59']) t
      ORDER BY (d + t) AT TIME ZONE 'Asia/Jerusalem'`).split('\n');
    const diff = instants.filter((s, i) => latestOpenQuarter(new Date(s * 1000)) !== db[i]);
    check(`page and database agree at ${instants.length} instants, 2025–2040`, [instants.length === db.length, diff], [true, []]);

    // Writes as a signed-in student, on today's real date.
    const upsert = (q, reward) => `SET ROLE authenticated; INSERT INTO public.quarterly_scorecards (user_id, quarter, reward)
      VALUES ('u1','${q}','${reward}') ON CONFLICT (user_id, quarter) DO UPDATE SET quarter = excluded.quarter, reward = excluded.reward`;
    const latest = latestOpenQuarter();
    let [y, q] = latest.split('-Q').map(Number);
    const next = q === 4 ? `${y + 1}-Q1` : `${y}-Q${q + 1}`;
    const closed = 'הרבעון הזה עדיין לא נפתח למילוי';
    check(`student saves the latest quarter (${latest})`, attempt(upsert(latest, 'first')), 'ok');
    check('saving it again', attempt(upsert(latest, 'second')), 'ok');
    check('…updates the same row, no duplicate', psql('-c', `SELECT count(*), max(reward) FROM public.quarterly_scorecards WHERE user_id='u1' AND quarter='${latest}'`), '1|second');
    check('student saves an older quarter', attempt(upsert('2025-Q1', 'x')), 'ok');
    check(`next quarter (${next}) is rejected`, attempt(upsert(next, 'x')), closed);
    check('malformed quarter is rejected', attempt(upsert('2026-Q5', 'x')), closed);
    check('moving a saved row to a closed quarter is rejected', attempt(`SET ROLE authenticated; UPDATE public.quarterly_scorecards SET quarter='${next}' WHERE quarter='2025-Q1'`), closed);
    check('an existing row stays editable whatever its quarter', attempt(`SET ROLE authenticated; UPDATE public.quarterly_scorecards SET quarter=quarter, reward='edited' WHERE quarter='2999-Q4'`), 'ok');
  } catch (e) {
    failed += 1;
    console.log('FAIL  database part stopped:', e.stderr?.toString() || e);
  } finally {
    try { execFileSync('pg_ctl', ['-D', `${dir}/d`, '-m', 'immediate', 'stop'], { stdio: 'ignore' }); } catch { /* not started */ }
    rmSync(dir, { recursive: true, force: true });
  }
}
console.log(failed ? `\n${failed} FAILED` : '\nAll passed');
process.exit(failed ? 1 : 0);
