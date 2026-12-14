// Focused tests for lesson references (B5): server/lib/lessonRefs.js against the real DEV lessons,
// plus every answer from the two Phase 6 final runs. Read-only (selects lessons and documents only).
// node server/services/test_lesson_refs.mjs
import '../lib/env.js';
import { readFileSync } from 'fs';
import { sbService } from '../lib/supabase.js';
const sb = sbService();
import { buildLessonIndex, normalizeLessonTags } from '../lib/lessonRefs.js';

let pass = 0, fail = 0;
const check = (name, ok, detail = '') => { ok ? pass++ : fail++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : `  — ${detail}`}`); };

const { data: lessons } = await sb.from('training_lessons').select('id, module_key, title, ai_include');
const { data: docs } = await sb.from('ai_documents').select('title').eq('is_active', true);
const live = (lessons || []).filter(l => l.ai_include !== false);
const index = buildLessonIndex(live, docs || []);
const byId = new Map(live.map(l => [l.id, l]));
const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;

// The frontend parser (src/pages/NaveAI.jsx parseLessonTags) — the chip is shown only with an internal route.
const chips = (t) => [...t.matchAll(/\[lesson:([^\]|]+)(?:\|([^\]]+))?\]/g)].map(m => ({ title: m[1].trim(), url: m[2]?.trim() || null }));
const visible = (t) => t.replace(/\[lesson:[^\]]+\]/g, '');

// Every tag in normalized text is a real lesson: exact title + /training/<module_key>/<id>, on its own line.
function validNormalized(t) {
  const problems = [];
  for (const c of chips(t)) {
    const id = c.url?.match(UUID)?.[0];
    const l = id && byId.get(id);
    if (!l) { problems.push(`not a lesson: ${c.title}|${c.url}`); continue; }
    if (c.url !== `/training/${encodeURIComponent(l.module_key)}/${l.id}`) problems.push(`wrong route ${c.url}`);
    if (c.title !== l.title.trim().replace(/[\]|]/g, ' ')) problems.push(`title ≠ lesson title: ${c.title}`);
  }
  for (const line of t.split('\n')) if (line.includes('[lesson:') && line.replace(/\[lesson:[^\]]*\]/g, '').trim()) problems.push(`tag inside a sentence: ${line.slice(0, 50)}`);
  if (UUID.test(visible(t))) problems.push('UUID visible in the text');
  if (/\[lesson:/.test(visible(t))) problems.push('broken tag left in the text');
  return problems;
}

const clean = (l) => l.title && l.module_key && !/[\[\]|]/.test(l.title);
const a = live.find(clean);
const b = live.find(l => l.id !== a.id && clean(l));
console.log(`(${live.filter(l => !clean(l)).length} lesson titles contain [ ] or | — reachable by ID only)`);
const doc = (docs || [])[0]?.title;
const route = (l) => `/training/${encodeURIComponent(l.module_key)}/${l.id}`;

// ── Unit cases (the failure shapes seen in the Phase 6 runs) ──
{
  const r = normalizeLessonTags(`תשובה.\n\n[lesson:${a.title}]`, index);
  check('exact title → title + real route', r.text.endsWith(`[lesson:${a.title.trim().replace(/[\]|]/g, ' ')}|${route(a)}]`), r.text);
}
{
  const r = normalizeLessonTags(`תשובה.\n\n[lesson:${a.id}]`, index);
  check('UUID only (v2 run) → title shown, UUID only inside the route', !validNormalized(r.text).length && r.lessons[0]?.id === a.id, r.text);
}
{
  const r = normalizeLessonTags(`תשובה.\n\n[lesson:${a.title}|lesson:${a.id}]`, index);
  check('title|lesson:UUID (S15/S16) → real route', !validNormalized(r.text).length && r.text.includes(route(a)), r.text);
}
{
  const r = normalizeLessonTags('אפשר להעמיק ב[lesson:...] רק אחרי שתשלחי.', index);
  check('placeholder inside a sentence (S07) → removed, no chip', !r.text.includes('[lesson:') && !r.lessons.length, r.text);
}
{
  const r = normalizeLessonTags(`כדאי לצפות ב[lesson:${a.id}] לפני השיחה.`, index);
  check('resolvable tag inside a sentence → title in the sentence, chip at the end', r.text.startsWith(`כדאי לצפות ב"${a.title.trim()}" לפני השיחה.`) && !validNormalized(r.text).length, r.text);
}
if (doc) {
  const r = normalizeLessonTags(`תשובה.\n\n[lesson:${doc}]`, index);
  check('document title in a lesson tag (S19) → plain text, no chip', !r.text.includes('[lesson:') && r.text.includes(doc), r.text);
}
{
  const r = normalizeLessonTags('תשובה.\n\n[lesson:שיעור שלא קיים בכלל]', index);
  check('unknown title → dropped (no invented link)', r.text === 'תשובה.' && !r.lessons.length, r.text);
}
{
  const r = normalizeLessonTags('תשובה.\n\n[lesson:00000000-0000-4000-8000-000000000000]', index);
  check('unknown UUID → dropped', r.text === 'תשובה.', r.text);
}
{
  const once = normalizeLessonTags(`א\n\n[lesson:${a.id}]\n[lesson:${b.title}]\n[lesson:${a.title}]`, index).text;
  const twice = normalizeLessonTags(once, index);
  check('idempotent (saved text normalizes to itself), duplicates merged', !twice.changed && chips(once).length === 2, once);
}
{
  const r = normalizeLessonTags('בלי הפניות בכלל.', index);
  check('text without tags is untouched', !r.changed && r.text === 'בלי הפניות בכלל.');
}

// ── Source links for documents (playbooks, workshops) and personal lesson access ──
{
  const docsX = [
    { id: '11111111-1111-4111-8111-111111111111', title: 'פלייבוק בדיקה', source_kind: 'playbook', source_url: 'https://www.notion.so/x' },
    { id: '22222222-2222-4222-8222-222222222222', title: 'סדנת בדיקה', source_kind: 'workshop', source_url: '/recordings' },
    { id: '33333333-3333-4333-8333-333333333333', title: 'מסמך בלי קישור', source_kind: 'playbook', source_url: null },
    { id: '44444444-4444-4444-8444-444444444444', title: 'קישור לא בטוח', source_kind: 'playbook', source_url: 'javascript:alert(1)' },
  ];
  const ix = buildLessonIndex(live, docsX);
  const r = normalizeLessonTags(`תשובה.\n\n[source:${a.title}]\n[source:פלייבוק בדיקה]\n[source:סדנת בדיקה]\n[source:פלייבוק בדיקה]`, ix);
  check('lesson + playbook + workshop → three buttons in cited order, no duplicate',
    r.sources.map(x => x.kind).join(',') === 'lesson,playbook,workshop'
    && r.text.endsWith(`[lesson:${a.title.replace(/[\]|]/g, ' ')}|${route(a)}]\n[source:playbook|פלייבוק בדיקה|https://www.notion.so/x]\n[source:workshop|סדנת בדיקה|/recordings]`), r.text);
  const r2 = normalizeLessonTags('תשובה.\n\n[source:מסמך בלי קישור]\n[doc:44444444-4444-4444-8444-444444444444]', ix);
  check('document without a link (or with an unsafe one) → plain title, no button', !r2.sources.length && r2.text === 'תשובה.\n\nמסמך בלי קישור\nקישור לא בטוח', r2.text);
  const r3 = normalizeLessonTags('תשובה.\n\n[doc:11111111-1111-4111-8111-111111111111]', ix);
  check('[doc:<id>] resolves to the document button', r3.sources[0]?.url === 'https://www.notion.so/x', r3.text);
  const r4 = normalizeLessonTags(`תשובה.\n\n[source:${a.title}]\n[source:פלייבוק בדיקה]`, ix, { canOpen: (l) => l.module_key !== a.module_key });
  check('lesson in a module the student cannot open → plain title; playbook button kept',
    r4.sources.length === 1 && r4.sources[0].kind === 'playbook' && r4.text.includes(`\n${a.title}\n`), r4.text);
  const r5 = normalizeLessonTags('אין מקור.', ix);
  check('no source → no buttons', !r5.changed && !r5.sources.length);
  const t2 = normalizeLessonTags(r.text, ix);
  check('normalized source text is stable (saved message unchanged)', !t2.changed, t2.text);
}

// ── Every answer from the two Phase 6 final runs ──
let tagged = 0, before = 0, after = 0;
for (const f of ['phase6-final-sonnet-5-5-low', 'phase6-final-sonnet-5-5-low-v2']) {
  const d = JSON.parse(readFileSync(new URL(`../../docs/test-reports/phase4/${f}.json`, import.meta.url)));
  for (const x of d.results) {
    const ans = x.result.answer;
    if (!ans.includes('[lesson:')) continue;
    tagged++;
    const bad0 = chips(ans).some(c => !c.url?.startsWith('/training/')) || UUID.test(visible(ans)) || ans.split('\n').some(l => l.includes('[lesson:') && l.replace(/\[lesson:[^\]]*\]/g, '').trim());
    if (bad0) before++;
    const p = validNormalized(normalizeLessonTags(ans, index).text);
    if (p.length) { after++; console.log(`   ${f} ${x.scenario.id}: ${p.join(' | ')}`); }
  }
}
check(`real answers: ${tagged} with tags, ${before} without a working chip before → 0 after`, after === 0 && tagged > 0, `${after} still broken`);

// ── Frontend guard: the chip is rendered only for an internal route (static check of NaveAI.jsx) ──
const jsx = readFileSync(new URL('../../src/pages/NaveAI.jsx', import.meta.url), 'utf8');
check('static: NaveAI.jsx renders a chip only for /training/ routes', /url\?\.startsWith\('\/training\/'\)/.test(jsx));
check('static: NaveAI.jsx opens external sources in a new tab without opener', /target="_blank" rel="noopener noreferrer"/.test(jsx));
check('static: NaveAI.jsx applies the server `final` text', /\.final\b/.test(jsx));

console.log(`\nסה"כ: PASS:${pass} FAIL:${fail}`);
process.exit(fail ? 1 : 0);
