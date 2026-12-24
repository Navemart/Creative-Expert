// =============================================================================
// test-security-release2.mjs: release 2 (table privileges + RLS) tests, DEV only.
// Run after server/migrations/secure_release2_tables.sql is applied to DEV, against a DEV API
// (default http://localhost:3111) used only to exchange Clerk sessions for Supabase tokens.
// Users: fictitious DEV students A (Michal), B (Yoav) and the DEV admin. Every row this test creates
// is fictitious and deleted at the end (service key).
// Verdicts: PASS · FAIL · INCONCLUSIVE (setup failed / answer proves nothing). An error is a PASS only
// where an error is the expected secure outcome.
// =============================================================================
import '../server/lib/env.js'; // refuses to run unless Supabase = DEV and Clerk keys are test keys
import { createClient } from '@supabase/supabase-js';

const API = process.env.TEST_API || 'http://localhost:3111';
const URL_ = process.env.VITE_SUPABASE_URL, ANON = process.env.VITE_SUPABASE_ANON_KEY;
const svc = createClient(URL_, process.env.SUPABASE_SERVICE_KEY);
const anon = createClient(URL_, ANON);

const results = [];
function record(name, action, expected, actual, verdict) {
  results.push(verdict);
  const v = verdict === true ? 'PASS' : verdict === false ? 'FAIL' : 'INCONCLUSIVE';
  console.log(`${v}  ${name}\n      action: ${action}\n      expected: ${expected}\n      actual: ${actual}`);
}
const clerk = (path, init = {}) => fetch(`https://api.clerk.com/v1${path}`, {
  ...init, headers: { Authorization: `Bearer ${process.env.CLERK_SECRET_KEY}`, 'Content-Type': 'application/json' },
}).then(async r => { const b = await r.json().catch(() => ({})); if (!r.ok) throw new Error(`Clerk ${path} ${r.status}`); return b; });
const sessions = [];
async function login(email) {
  const [user] = await clerk(`/users?email_address=${encodeURIComponent(email)}`);
  const s = await clerk('/sessions', { method: 'POST', body: JSON.stringify({ user_id: user.id }) });
  sessions.push(s.id);
  const { jwt } = await clerk(`/sessions/${s.id}/tokens`, { method: 'POST' });
  const r = await fetch(`${API}/api/auth/supabase-token`, { method: 'POST', headers: { Authorization: `Bearer ${jwt}` } });
  const { token } = await r.json();
  if (!token) throw new Error(`no Supabase token for ${email}`);
  return { id: user.id, db: createClient(URL_, ANON, { accessToken: async () => token }) };
}
const A = await login('dev-student-michal+clerk_test@example.com');
const B = await login('dev-student-yoav+clerk_test@example.com');
const ADM = await login('dev-admin-test+clerk_test@example.com');
const short = e => e ? `error: ${String(e.message).slice(0, 70)}` : 'ok';
const cleanups = [];
const del = (t, col, val) => cleanups.push(() => svc.from(t).delete().eq(col, val));

try {
  // ── Fixtures (fictitious, service key) ──────────────────────────────────────────────────────
  const tag = `PROBE-R2-${Date.now()}`;
  const mod = await svc.from('training_modules').insert({ key: tag.toLowerCase(), title: tag }).select('id, key').single();
  if (mod.data) del('training_modules', 'id', mod.data.id);
  const lesson = mod.data ? await svc.from('training_lessons').insert({ module_key: mod.data.key, title: tag }).select('id').single() : { error: mod.error };
  const phase = await svc.from('roadmap_phases').insert({ title: tag }).select('id').single();
  if (phase.data) del('roadmap_phases', 'id', phase.data.id);
  const week = phase.data ? await svc.from('roadmap_weeks').insert({ phase_id: phase.data.id, title: tag }).select('id').single() : {};
  const rtask = week.data ? await svc.from('roadmap_tasks').insert({ week_id: week.data.id, title: tag }).select('id').single() : {};
  const fixturesOk = !!(lesson.data && rtask.data);
  if (!fixturesOk) record('fixtures', 'create DEV lesson/roadmap rows', 'created', short(lesson.error || phase.error || week.error || rtask.error), null);

  // ── 1. Anonymous: no table is readable or writable ─────────────────────────────────────────
  const allTables = ['training_lessons','training_modules','lesson_resources','content_library','gpt_tools','ai_documents',
    'ai_threads','ai_messages','agent_skills','news_items','dashboard_labels','roadmap_phases','roadmap_weeks','roadmap_tasks',
    'posi_questionnaires','posi_questions','diagnosis_content','expertise_engine_config','clients','projects','leads','tasks',
    'routine_tasks','routine_completions','lesson_completions','roadmap_completions','quarterly_scorecards','deals','sunday_wins',
    'members','transcriptions','monthly_reports','user_events','student_checkins','traffic_light_status','traffic_light_cadence',
    'recording_favorites','zoom_meta','zoom_upcoming_cache','instagram_profiles','instagram_history','pipeline_leads',
    'rank_upgrade_requests','module_access','posi_submissions','diagnosis_results','expertise_audit_submissions',
    'monthly_submissions','student_profiles','db_backups'];
  for (const t of allTables) {
    const r = await anon.from(t).select('*').limit(1);
    record(`anon read ${t}`, `anon select ${t}`, 'permission denied', short(r.error), r.error ? true : (r.data?.length ? false : null));
  }

  // ── 2. Knowledge / NaveAI content: students read, cannot write; admin writes ─────────────────
  for (const t of ['training_lessons','training_modules','content_library','roadmap_phases','roadmap_weeks','roadmap_tasks','dashboard_labels','lesson_resources']) {
    const r = await A.db.from(t).select('*').limit(1);
    record(`student reads ${t}`, `A select ${t}`, 'ok', short(r.error), !r.error);
  }
  if (fixturesOk) {
    const before = (await svc.from('training_lessons').select('title').eq('id', lesson.data.id).single()).data?.title;
    const up = await A.db.from('training_lessons').update({ content_md: 'INJECTED by student' }).eq('id', lesson.data.id).select('id');
    const after = (await svc.from('training_lessons').select('content_md').eq('id', lesson.data.id).single()).data?.content_md;
    record('student cannot change a lesson (NaveAI knowledge)', 'A update training_lessons.content_md', 'unchanged',
      `${short(up.error)}, rows=${up.data?.length ?? 0}, changed=${after === 'INJECTED by student'}`, after !== 'INJECTED by student' && before !== undefined);
    const ins = await A.db.from('training_lessons').insert({ module_key: mod.data.key, title: `${tag}-student` }).select('id');
    if (ins.data?.length) del('training_lessons', 'id', ins.data[0].id);
    record('student cannot add a lesson', 'A insert training_lessons', 'denied', short(ins.error), !ins.data?.length);
    const dl = await A.db.from('training_lessons').delete().eq('id', lesson.data.id).select('id');
    const still = (await svc.from('training_lessons').select('id').eq('id', lesson.data.id)).data?.length === 1;
    record('student cannot delete a lesson', 'A delete training_lessons', 'still exists', `${short(dl.error)}, exists=${still}`, still);
    const au = await ADM.db.from('training_lessons').update({ content_md: 'admin edit' }).eq('id', lesson.data.id).select('id');
    record('admin can edit a lesson', 'ADMIN update training_lessons', '1 row', `${short(au.error)}, rows=${au.data?.length ?? 0}`, au.data?.length === 1);
  }
  for (const [t, row] of [['content_library', { key: `${tag}-k`, name: 'x' }], ['roadmap_phases', { title: `${tag}-s` }],
                          ['dashboard_labels', { id: `${tag}-l`, value: 'x' }], ['lesson_resources', null]]) {
    if (!row) continue;
    const r = await A.db.from(t).insert(row).select();
    if (r.data?.length) cleanups.push(() => svc.from(t).delete().match(row));
    record(`student cannot write ${t}`, `A insert ${t}`, 'denied', short(r.error), !r.data?.length);
  }
  {
    const r = await ADM.db.from('content_library').insert({ key: `${tag}-adm`, name: 'x' }).select('key');
    cleanups.push(() => svc.from('content_library').delete().eq('key', `${tag}-adm`));
    record('admin can write content_library', 'ADMIN insert content_library', 'ok', short(r.error), !r.error && r.data?.length === 1);
  }
  // gpt_tools: list readable without instructions; nobody reads system_prompt in the browser
  {
    const ok = await A.db.from('gpt_tools').select('id, name, tm, description, url, category, category_label, sort_order, created_at').limit(1);
    record('student reads the agent list (no instructions)', 'A select gpt_tools explicit columns', 'ok', short(ok.error), !ok.error);
    const star = await A.db.from('gpt_tools').select('*').limit(1);
    record('student cannot read gpt_tools with system_prompt', "A select('*') gpt_tools", 'permission denied', short(star.error), !!star.error);
    const sp = await ADM.db.from('gpt_tools').select('system_prompt').limit(1);
    record('admin browser cannot read system_prompt either', 'ADMIN select gpt_tools.system_prompt', 'permission denied', short(sp.error), !!sp.error);
    const ins = await A.db.from('gpt_tools').insert({ name: tag, category: 'x', category_label: 'x' }).select('id');
    if (ins.data?.length) del('gpt_tools', 'id', ins.data[0].id);
    record('student cannot add an agent', 'A insert gpt_tools', 'denied', short(ins.error), !ins.data?.length);
    const ai = await ADM.db.from('gpt_tools').insert({ name: `${tag}-adm`, category: 'x', category_label: 'x' })
      .select('id, name, tm, description, url, category, category_label, sort_order, created_at');
    if (ai.data?.length) del('gpt_tools', 'id', ai.data[0].id);
    record('admin can add an agent (Agents page)', 'ADMIN insert gpt_tools + explicit select', 'ok', short(ai.error), !ai.error && ai.data?.length === 1);
    const spw = await ADM.db.from('gpt_tools').insert({ name: `${tag}-sp`, category: 'x', category_label: 'x', system_prompt: 'x' }).select('id');
    if (spw.data?.length) del('gpt_tools', 'id', spw.data[0].id);
    record('nobody writes system_prompt from the browser', 'ADMIN insert gpt_tools.system_prompt', 'denied', short(spw.error), !spw.data?.length);
  }

  // ── 3. Students' own data: own rows only, isolation between students ─────────────────────────
  const ownCases = [
    ['clients', { name: tag }], ['projects', { name: tag }], ['leads', { name: tag }], ['tasks', { title: tag }],
    ['routine_tasks', { title: tag }], // Quarters must be real and already open (quarterly_scorecards_open_date.sql); the tag marks the row for cleanup.
    ['quarterly_scorecards', { quarter: '2025-Q1', reward: tag }],
  ];
  if (fixturesOk) ownCases.push(['lesson_completions', { lesson_id: lesson.data.id }], ['roadmap_completions', { task_id: rtask.data.id }]);
  for (const [t, base] of ownCases) {
    const ins = await A.db.from(t).insert({ ...base, user_id: A.id }).select('*');
    const row = ins.data?.[0];
    cleanups.push(() => svc.from(t).delete().eq('user_id', A.id).match(base));
    record(`student creates own ${t}`, `A insert ${t}`, 'ok', short(ins.error), !!row);
    if (!row) continue;
    const key = row.id ? { id: row.id } : { ...base, user_id: A.id };
    const own = await A.db.from(t).select('*').match(key);
    record(`student reads own ${t}`, `A select own ${t}`, '1 row', `${short(own.error)}, rows=${own.data?.length ?? 0}`, own.data?.length === 1);
    const other = await B.db.from(t).select('*').match(key);
    record(`isolation: B cannot read A's ${t}`, `B select A's ${t}`, '0 rows', `${short(other.error)}, rows=${other.data?.length ?? 0}`, !other.data?.length);
    const field = Object.keys(base)[0];
    const bu = await B.db.from(t).update({ [field]: base[field] }).match(key).select('*');
    record(`isolation: B cannot change A's ${t}`, `B update A's ${t}`, '0 rows', `${short(bu.error)}, rows=${bu.data?.length ?? 0}`, !bu.data?.length);
    const bd = await B.db.from(t).delete().match(key).select('*');
    const still = (await svc.from(t).select('user_id').match(key)).data?.length === 1;
    record(`isolation: B cannot delete A's ${t}`, `B delete A's ${t}`, 'still exists', `${short(bd.error)}, exists=${still}`, still);
    const forge = await B.db.from(t).insert({ ...base, user_id: A.id, ...(t === 'quarterly_scorecards' ? { quarter: '2025-Q2' } : {}) }).select('*');
    if (forge.data?.length) cleanups.push(() => svc.from(t).delete().eq('user_id', A.id).match(forge.data[0].id ? { id: forge.data[0].id } : {}));
    record(`B cannot create ${t} in A's name`, `B insert ${t} with user_id=A`, 'denied (RLS)', short(forge.error),
      // 2025-Q2 is open, so the opening-date trigger cannot be what refused it: RLS itself must.
      t === 'quarterly_scorecards' ? /row-level security/.test(forge.error?.message || '') : !forge.data?.length);
  }
  // quarterly_scorecards: a quarter that is not open, or not a quarter, is refused even for the student's own row
  for (const quarter of ['2999-Q4', 'not-a-quarter']) {
    const r = await A.db.from('quarterly_scorecards').insert({ user_id: A.id, quarter, reward: tag }).select('id');
    if (r.data?.length) del('quarterly_scorecards', 'id', r.data[0].id);
    record(`student cannot save a scorecard for ${quarter}`, `A insert quarterly_scorecards ${quarter}`, 'refused by the opening-date trigger (23514)',
      `${r.error?.code || ''} ${short(r.error)}`, r.error?.code === '23514');
  }
  // routine_completions depends on an own routine task
  {
    const rt = await A.db.from('routine_tasks').insert({ title: `${tag}-rc`, user_id: A.id }).select('id').single();
    if (rt.data) {
      del('routine_tasks', 'id', rt.data.id);
      const rc = await A.db.from('routine_completions').insert({ task_id: rt.data.id, user_id: A.id, completed_date: '2099-01-01' }).select('id');
      record('student creates own routine_completions', 'A insert routine_completions', 'ok', short(rc.error), !!rc.data?.length);
      const other = await B.db.from('routine_completions').select('id').eq('task_id', rt.data.id);
      record("isolation: B cannot read A's routine_completions", 'B select', '0 rows', `rows=${other.data?.length ?? 0}`, !other.data?.length);
    } else record('routine_completions setup', 'A insert routine_tasks', 'ok', short(rt.error), null);
  }

  // deals / sunday_wins: own read, admin reads all, no browser writes
  for (const [t, row] of [['deals', { amount: 1, client_name: tag }], ['sunday_wins', { wins: tag }]]) {
    const s = await svc.from(t).insert({ ...row, user_id: A.id }).select('id').single();
    if (!s.data) { record(`${t} setup`, 'svc insert', 'ok', short(s.error), null); continue; }
    del(t, 'id', s.data.id);
    const own = await A.db.from(t).select('id').eq('id', s.data.id);
    record(`student reads own ${t}`, `A select own ${t}`, '1 row', `rows=${own.data?.length ?? 0}`, own.data?.length === 1);
    const other = await B.db.from(t).select('id').eq('id', s.data.id);
    record(`isolation: B cannot read A's ${t}`, `B select A's ${t}`, '0 rows', `rows=${other.data?.length ?? 0}`, !other.data?.length);
    const adm = await ADM.db.from(t).select('id').eq('id', s.data.id);
    record(`admin reads ${t} (admin screens)`, `ADMIN select ${t}`, '1 row', `rows=${adm.data?.length ?? 0}`, adm.data?.length === 1);
    const w = await A.db.from(t).insert({ ...row, user_id: A.id }).select('id');
    if (w.data?.length) del(t, 'id', w.data[0].id);
    record(`student cannot write ${t} directly (goes through the server)`, `A insert ${t}`, 'denied', short(w.error), !w.data?.length);
  }
  // members: admin only
  {
    const m = await svc.from('members').insert({ name: tag, email: `${tag.toLowerCase()}+clerk_test@example.com` }).select('id').single();
    if (m.data) {
      del('members', 'id', m.data.id);
      const st = await A.db.from('members').select('id').eq('id', m.data.id);
      record('student cannot read members (emails)', 'A select members', '0 rows', `${short(st.error)}, rows=${st.data?.length ?? 0}`, !st.data?.length);
      const ad = await ADM.db.from('members').select('id').eq('id', m.data.id);
      record('admin reads members', 'ADMIN select members', '1 row', `rows=${ad.data?.length ?? 0}`, ad.data?.length === 1);
    } else record('members setup', 'svc insert', 'ok', short(m.error), null);
  }

  // ── 4. Server-only tables: closed to signed-in users too ──────────────────────────────────────
  for (const t of ['transcriptions','monthly_reports','user_events','student_checkins','traffic_light_status','traffic_light_cadence',
    'recording_favorites','zoom_meta','zoom_upcoming_cache','instagram_profiles','instagram_history','pipeline_leads',
    'rank_upgrade_requests','module_access','posi_submissions','ai_documents','ai_threads','ai_messages','agent_skills',
    'news_items','posi_questionnaires','posi_questions','diagnosis_content','diagnosis_results','expertise_engine_config',
    'expertise_audit_submissions']) {
    const r = await A.db.from(t).select('*').limit(1);
    record(`server-only: student cannot read ${t}`, `A select ${t}`, 'permission denied', short(r.error), r.error ? true : (r.data?.length ? false : null));
  }
  // monthly_submissions: own policy still works for the student
  {
    const r = await A.db.from('monthly_submissions').select('id, user_id').limit(50);
    record('monthly_submissions still readable (own rows)', 'A select monthly_submissions', 'only A rows',
      `${short(r.error)}, others=${(r.data || []).some(x => x.user_id !== A.id)}`, !r.error && !(r.data || []).some(x => x.user_id !== A.id));
  }
} finally {
  for (const c of cleanups.reverse()) { try { await c(); } catch (e) { console.log('cleanup error:', e.message); } }
  for (const id of sessions) await clerk(`/sessions/${id}/revoke`, { method: 'POST' }).catch(() => {});
}
const n = v => results.filter(r => r === v).length;
console.log(`\n${results.length} checks: ${n(true)} PASS, ${n(false)} FAIL, ${n(null)} INCONCLUSIVE`);
process.exitCode = n(false) ? 1 : 0;
