// Read-only check that every Student Context source reaches the model's context, on real data.
// Runs the production code path (getStudentContext + renderStudentContext from server/routes/nave-ai.js) with
// its database client replaced by a read-only psql adapter (SET default_transaction_read_only = on).
// Prints only counts and ✅/❌ per source, never student content. Run through verify-student-context.sh.
import '../server/lib/env.js';
import { spawnSync } from 'child_process';
import { getStudentContext } from '../server/routes/nave-ai.js';

const PSQL = process.env.PSQL, URL = process.env.DB_URL;
const lit = v => `'${String(v).replace(/'/g, "''")}'`;
function sql(q) {
  const r = spawnSync(PSQL, [URL, '-X', '-A', '-t', '-q', '-v', 'ON_ERROR_STOP=1',
    '-c', 'SET default_transaction_read_only = on', '-c', q], { encoding: 'utf8', maxBuffer: 64 << 20 });
  if (r.status !== 0) return { error: { message: (r.stderr || '').trim().split('\n').pop() } };
  return { data: JSON.parse(r.stdout.trim() || '[]') };
}
const errors = [], got = {};
const db = { from(table) {
  const s = { cols: '*', where: [], order: [], limit: null, single: false };
  const b = {
    select(c) { s.cols = c.replace(/\s+/g, ' '); return b; },
    eq(c, v) { s.where.push(`${c} = ${lit(v)}`); return b; },
    not(c, op, v) { if (op === 'is' && v === null) s.where.push(`${c} IS NOT NULL`); return b; },
    order(c, o = {}) { s.order.push(`${c} ${o.ascending === false ? 'DESC' : 'ASC'} NULLS LAST`); return b; },
    limit(n) { s.limit = n; return b; },
    maybeSingle() { s.single = true; return b; },
    then(res, rej) {
      const q = `SELECT coalesce(json_agg(t), '[]') FROM (SELECT ${s.cols} FROM public.${table}` +
        (s.where.length ? ` WHERE ${s.where.join(' AND ')}` : '') + (s.order.length ? ` ORDER BY ${s.order.join(', ')}` : '') +
        (s.limit ? ` LIMIT ${s.limit}` : '') + ') t';
      const r = sql(q);
      if (r.error) errors.push(`${table}: ${r.error.message}`); else got[table] = r.data;
      return Promise.resolve(r.error ? { data: null, error: r.error } : { data: s.single ? (r.data[0] ?? null) : r.data, error: null }).then(res, rej);
    },
  };
  return b;
} };

// Sources of the Student Context stage: table → section header it must produce in the context.
const SRC = [
  ['חדר הקונטקסט (פרופיל עסקי)', 'student_profiles', '## פרופיל עסקי'],
  ['דיווחים חודשיים ומגמות', 'monthly_submissions', '## מגמות עסקיות'],
  ['ניצחונות שבועיים, חסמים', 'sunday_wins', '## דיווחים שבועיים'],
  ['עסקאות', 'deals', '## עסקאות אחרונות'],
  ['פגישות מעקב ופוקוס', 'student_checkins', '## פגישות מעקב אחרונות'],
  ['כרטיס רבעוני, חזון ויעדים', 'quarterly_scorecards', '## חזון ויעדים'],
  ['התקדמות בשיעורים', 'lesson_completions', '## התקדמות בתוכנית'],
  ['הערות לשיעורי החזון', 'lesson_notes', null],
];
// What the code fetched that the renderer can use (the renderer skips empty fields and checkins without focus/bottleneck).
const filled = v => v !== null && v !== undefined && v !== '' && !(Array.isArray(v) && !v.length);
const usable = {
  student_profiles: r => r[0] ? Object.entries(r[0]).filter(([k, v]) => k.startsWith('ctx_') && filled(v)).length : 0,
  student_checkins: r => r.filter(k => String(k.focus || '').trim() || String(k.bottleneck || '').trim()).length,
};
const n = Number(process.env.STUDENTS || 3);
// Students with the most sources filled (counts only; ids are masked in the output).
const counts = sql(`SELECT coalesce(json_agg(u ORDER BY u.score DESC), '[]') FROM (SELECT p.user_id, ` +
  SRC.map(([, t], i) => `(SELECT count(*) FROM public.${t} x WHERE x.user_id = p.user_id) AS c${i}`).join(', ') +
  `, (${SRC.map(([, t]) => `(SELECT count(*) > 0 FROM public.${t} x WHERE x.user_id = p.user_id)::int`).join(' + ')}) AS score
   FROM public.student_profiles p WHERE p.member_status IS DISTINCT FROM 'inactive') u`);
if (counts.error) { console.log('🛑 ' + counts.error.message); process.exit(1); }
// Also every student whose profile or follow-up meetings hold content the renderer uses (those are rare).
const rare = sql(`SELECT coalesce(json_agg(DISTINCT user_id), '[]') FROM (
  SELECT user_id FROM public.student_checkins WHERE coalesce(trim(focus), '') <> '' OR coalesce(trim(bottleneck), '') <> ''
  UNION SELECT user_id FROM public.student_profiles p WHERE EXISTS (SELECT 1 FROM jsonb_each(to_jsonb(p)) e
    WHERE e.key LIKE 'ctx\\_%' AND e.value NOT IN ('null', '""', '[]', '{}'))) z`);
const students = counts.data.slice(0, n);
for (const id of rare.data || []) if (!students.some(x => x.user_id === id)) { const x = counts.data.find(c => c.user_id === id); if (x) students.push(x); }
// Isolation: no student's context may contain another student's business name or display name.
const names = sql(`SELECT coalesce(json_agg(json_build_object('u', user_id, 'n', n)), '[]') FROM (SELECT user_id, unnest(ARRAY[business_name, display_name]) n FROM public.student_profiles) z WHERE length(trim(coalesce(n, ''))) >= 4`).data || [];
let fail = 0;
for (const [k, st] of students.entries()) {
  errors.length = 0; for (const t in got) delete got[t];
  const { ctx } = await getStudentContext(st.user_id, { db });
  console.log(`\n== student ${k + 1} (${st.user_id.slice(0, 9)}…), context ${ctx.length} chars, sources with data: ${st.score}/${SRC.length}`);
  SRC.forEach(([name, , head], i) => {
    const rows = st[`c${i}`], t = SRC[i][1], g = got[t] ?? [];
    const use = (usable[t] || (r => r.length))(Array.isArray(g) ? g : [g]);
    const unit = t === 'student_profiles' ? 'שדות מלאים' : 'רשומות שימושיות';
    let mark;
    if (!rows) mark = '— אין נתונים אצל התלמיד';
    else if (!use && head) mark = `— ${unit}: 0 (הרשומות ריקות מתוכן, הקוד לא מציג סעיף ריק)`;
    else if (!head) mark = /החזון|מספר החופש/.test(ctx) ? '✅ (נמצאו הערות; מוצגות רק לשיעורי החזון)' : 'ℹ️ יש הערות, לא לשיעורי החזון — לפי התכנון לא מוצגות';
    else if (ctx.includes(head)) mark = '✅ מופיע בקונטקסט';
    else { mark = '❌ יש נתונים אך הסעיף חסר'; fail++; }
    console.log(`  ${name}: ${rows} רשומות, ${unit}: ${use} · ${mark}`);
  });
  const leaks = names.filter(x => x.u !== st.user_id && ctx.includes(x.n.trim())).length;
  console.log(`  בידוד: שמות של תלמידים אחרים בקונטקסט: ${leaks}${leaks ? ' ❌' : ' ✅'}`); if (leaks) fail++;
  if (errors.length) { fail++; console.log('  🛑 query errors: ' + errors.join(' | ')); }
}
console.log(fail ? `\n🛑 ${fail} problems` : '\n✅ every source with data reaches the context, no query errors');
process.exit(fail ? 1 : 0);
