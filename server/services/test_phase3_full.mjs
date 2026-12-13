/**
 * test_phase3_full.mjs — בדיקות Phase 3 Knowledge Pipeline (DEV בלבד)
 *
 * הרצה: node server/services/test_phase3_full.mjs
 * env נטען דרך server/lib/env.js — שעוצר את הריצה אם הסביבה אינה DEV.
 *
 * סוגי בדיקות (Testing Integrity):
 *   integration — מריץ את הקוד האמיתי מול DB / API של DEV
 *   unit        — מריץ פונקציה אמיתית מהקוד, ללא DB
 *   static      — קורא את קוד המקור בלבד. לא מוכיח התנהגות בזמן ריצה.
 * בדיקה שלא ניתן לבצע מסומנת NOT_TESTED — לעולם לא PASS.
 * E2E של /chat ובדיקת reconciliation עם שרת כבוי נמצאים בסקריפטים נפרדים.
 */

import '../lib/env.js';
import { createClient } from '@supabase/supabase-js';
import Anthropic from '@anthropic-ai/sdk';
import crypto from 'crypto';
import { readFileSync } from 'fs';
import { extractLesson, parseOutput } from './knowledgeExtraction.js';
import { executeKnowledgeTool } from '../routes/nave-ai.js';

const sb = createClient(process.env.VITE_SUPABASE_URL, process.env.SUPABASE_SERVICE_KEY);
const anthropic = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });

// שיעורי זרע של סביבת dev (scripts/setup-dev-db.sql)
const POC_IDS = [
  { id: 'aaaaaaaa-de00-0000-0001-000000000001', title: '[DEV] הסטנדרט היומי' },
  { id: 'aaaaaaaa-de00-0000-0001-000000000002', title: '[DEV] הפוזיציה שלי' },
  { id: 'aaaaaaaa-de00-0000-0001-000000000004', title: '[DEV] אריזת ההצעה: מבנה ״היהלום״' },
];
const NO_TRANSCRIPT_ID = 'aaaaaaaa-de00-0000-0001-000000000003';
const SEED_DOC_ID = 'bbbbbbbb-de00-0000-0001-000000000001';

// §0 — יעד האפיון: רשומה קומפקטית. אין סף מינימום מילים: דחיסות ודיוק חשובים מאורך.
const MAP_MAX_WORDS = 150; // התקרה הגבוהה מבין מסמכי האפיון (100–150 מילים)
const MAP_REQUIRED_FIELDS = ['**מה כולל:**', '**בעיות שפותר:**', '**עקרונות:**', '**מתי להשתמש:**', '**מתי לא:**'];

// ── Test runner ───────────────────────────────────────────────────────────────
const results = [];
function test(name, group, { kind, action, expected }) {
  return async (fn) => {
    const start = Date.now();
    let status, actual;
    try {
      const r = (await fn()) || {};
      status = r.skip ? 'NOT_TESTED' : 'PASS';
      actual = r.msg || '';
    } catch (e) {
      status = 'FAIL';
      actual = e.message;
    }
    results.push({ name, group, kind, action, expected, actual, status, elapsed: Date.now() - start });
    const icon = status === 'PASS' ? '✅' : status === 'FAIL' ? '❌' : '⏭️ ';
    console.log(`  ${icon} [${group}/${kind}] ${name}`);
    console.log(`       פעולה: ${action}`);
    console.log(`       צפוי:  ${expected}`);
    console.log(`       בפועל: ${actual}`);
  };
}

const resetLesson = (id, extra = {}) => sb.from('training_lessons').update({
  extraction_status: 'pending', extraction_attempt_id: null, extraction_retry_count: 0, takeaways_source: null, ...extra,
}).eq('id', id);

console.log('\n════════════════════════════════════════════════════');
console.log('  Phase 3 — בדיקות Knowledge Pipeline (DEV)');
console.log('════════════════════════════════════════════════════\n');

// ─────────────────────────────────────────────────────────────────────────────
console.log('GROUP A: Infrastructure\n');

await test('חיבור Supabase DEV', 'infra', {
  kind: 'integration', action: 'ספירת training_lessons ב-DEV', expected: 'שאילתה מצליחה',
})(async () => {
  const { count, error } = await sb.from('training_lessons').select('*', { count: 'exact', head: true });
  if (error) throw new Error(error.message);
  return { msg: `${count} שיעורים` };
});

await test('חיבור Anthropic API', 'infra', {
  kind: 'integration', action: 'countTokens מול claude-sonnet-4-6', expected: 'תשובה עם input_tokens',
})(async () => {
  const r = await anthropic.messages.countTokens({ model: 'claude-sonnet-4-6', system: 'test', messages: [{ role: 'user', content: 'x' }] });
  return { msg: `${r.input_tokens} tokens` };
});

await test('עמודות knowledge_map_v1 קיימות', 'infra', {
  kind: 'integration', action: 'select לעמודות המיגרציה', expected: 'כל העמודות קיימות',
})(async () => {
  const { error } = await sb.from('training_lessons')
    .select('knowledge_map_md, extraction_status, takeaways_source, extraction_attempt_id, extraction_retry_count, transcript_hash, ai_include')
    .limit(1);
  if (error) throw new Error(error.message);
  return { msg: 'כל העמודות קיימות' };
});

// ─────────────────────────────────────────────────────────────────────────────
console.log('\nGROUP B: Unit — פונקציות אמיתיות מהקוד\n');

await test('parseOutput: תגיות תקינות', 'unit', {
  kind: 'unit', action: 'parseOutput (knowledgeExtraction.js) על טקסט עם שתי התגיות', expected: 'שני החלקים מוחזרים',
})(async () => {
  const r = parseOutput('<knowledge_map>## §0\nמפה\n</knowledge_map>\n<deep_knowledge>## §1\nידע\n</deep_knowledge>');
  if (!r.knowledge_map_md.includes('§0')) throw new Error('knowledge_map_md שגוי');
  if (!r.takeaways_md.includes('§1')) throw new Error('takeaways_md שגוי');
  return { msg: `map=${r.knowledge_map_md.length}c, deep=${r.takeaways_md.length}c` };
});

await test('parseOutput: תגית knowledge_map חסרה', 'unit', {
  kind: 'unit', action: 'parseOutput על טקסט בלי <knowledge_map>', expected: 'נזרקת שגיאה',
})(async () => {
  let threw = false;
  try { parseOutput('<deep_knowledge>## §1\n</deep_knowledge>'); } catch { threw = true; }
  if (!threw) throw new Error('לא נזרקה שגיאה');
  return { msg: 'שגיאה נזרקה' };
});

// ─────────────────────────────────────────────────────────────────────────────
console.log('\nGROUP C: Integration — חילוץ ושמירה\n');

await test('כל שיעורי ה-PoC קיימים עם transcript', 'db', {
  kind: 'integration', action: `שליפת ${POC_IDS.length} שיעורי PoC`, expected: `${POC_IDS.length} שיעורים, לכולם transcript`,
})(async () => {
  const { data, error } = await sb.from('training_lessons').select('id, transcript').in('id', POC_IDS.map(l => l.id));
  if (error) throw new Error(error.message);
  const withTranscript = (data || []).filter(l => l.transcript?.trim());
  if (withTranscript.length !== POC_IDS.length) throw new Error(`${withTranscript.length}/${POC_IDS.length} עם transcript`);
  return { msg: `${withTranscript.length}/${POC_IDS.length}` };
});

for (const [i, label] of [[0, 'שיעור פילוסופי'], [1, 'שיעור מתודולוגי'], [2, 'שיעור applied ארוך (היהלום)']]) {
  await test(`חילוץ ושמירה — ${label}`, 'db', {
    kind: 'integration', action: `extractLesson(${POC_IDS[i].id.slice(-4)}) ← Anthropic ← שמירת CAS`,
    expected: "status=done, knowledge_map_md + takeaways_md מלאים, takeaways_source=auto, transcript_hash=md5(transcript), attempt_id + started_at ריקים",
  })(async () => {
    const lesson = POC_IDS[i];
    await resetLesson(lesson.id);
    const r = await extractLesson(lesson.id);
    if (!r.ok) throw new Error(`reason: ${r.reason}`);
    const { data: saved } = await sb.from('training_lessons')
      .select('extraction_status, knowledge_map_md, takeaways_md, takeaways_source, transcript_hash, transcript, extraction_attempt_id, extraction_started_at')
      .eq('id', lesson.id).single();
    if (saved.extraction_status !== 'done') throw new Error(`status=${saved.extraction_status}`);
    if (saved.extraction_attempt_id || saved.extraction_started_at) throw new Error('התפיסה לא שוחררה אחרי הצלחה');
    if (!saved.knowledge_map_md) throw new Error('knowledge_map_md ריק');
    if (!saved.takeaways_md) throw new Error('takeaways_md ריק');
    if (saved.takeaways_source !== 'auto') throw new Error(`takeaways_source=${saved.takeaways_source}`);
    const md5 = crypto.createHash('md5').update(saved.transcript).digest('hex');
    if (saved.transcript_hash !== md5) throw new Error('transcript_hash לא תואם ל-transcript');
    return { msg: `in=${r.input_tokens} out=${r.output_tokens}, §0=${saved.knowledge_map_md.split(/\s+/).length} מילים, deep=${saved.takeaways_md.length}c` };
  });
}

// ─────────────────────────────────────────────────────────────────────────────
console.log('\nGROUP D: Integration — הגנות\n');

await test('ידע ידני (takeaways_source=manual) לא מוחלף', 'guard', {
  kind: 'integration', action: 'סימון שיעור כ-manual והרצת extractLesson', expected: 'reason=manual_protected, התוכן הידני ללא שינוי',
})(async () => {
  const lesson = POC_IDS[0];
  const { data: before } = await sb.from('training_lessons').select('takeaways_md').eq('id', lesson.id).single();
  await resetLesson(lesson.id, { takeaways_source: 'manual', takeaways_md: 'ידע ידני שלא יוחלף' });
  const r = await extractLesson(lesson.id);
  const { data: saved } = await sb.from('training_lessons').select('takeaways_md, takeaways_source').eq('id', lesson.id).single();
  await resetLesson(lesson.id, { takeaways_md: before?.takeaways_md ?? null, extraction_status: 'done' });
  if (r.ok) throw new Error('החילוץ לא נחסם');
  if (r.reason !== 'manual_protected') throw new Error(`reason=${r.reason}`);
  if (saved.takeaways_md !== 'ידע ידני שלא יוחלף' || saved.takeaways_source !== 'manual') throw new Error('התוכן הידני שונה');
  return { msg: 'נחסם, התוכן הידני נשמר' };
});

await test('עיבוד כפול נחסם (CAS על extraction_attempt_id)', 'guard', {
  kind: 'integration', action: 'סימון processing עם attempt_id קיים והרצת extractLesson', expected: 'reason=concurrent_skip',
})(async () => {
  const lesson = POC_IDS[0];
  await sb.from('training_lessons').update({ extraction_status: 'processing', extraction_attempt_id: crypto.randomUUID() }).eq('id', lesson.id);
  const r = await extractLesson(lesson.id);
  await resetLesson(lesson.id, { extraction_status: 'done' });
  if (r.ok) throw new Error('עובד פעמיים');
  if (r.reason !== 'concurrent_skip') throw new Error(`reason=${r.reason}`);
  return { msg: 'concurrent_skip' };
});

await test('שיעור ללא transcript לא מחולץ', 'guard', {
  kind: 'integration', action: `extractLesson(${NO_TRANSCRIPT_ID.slice(-4)}) — שיעור זרע ללא transcript`, expected: 'reason=no_transcript',
})(async () => {
  const { data } = await sb.from('training_lessons').select('id, transcript').eq('id', NO_TRANSCRIPT_ID).maybeSingle();
  if (!data) return { skip: true, msg: 'שיעור הזרע ללא transcript לא קיים ב-DEV' };
  if (data.transcript?.trim()) return { skip: true, msg: 'לשיעור הזרע יש transcript — תנאי הבדיקה לא מתקיים' };
  const r = await extractLesson(NO_TRANSCRIPT_ID);
  if (r.ok) throw new Error('חולץ ללא transcript');
  if (r.reason !== 'no_transcript') throw new Error(`reason=${r.reason}`);
  return { msg: 'no_transcript' };
});

await test('retry cap — אחרי 3 כשלים מסומן failed', 'guard', {
  kind: 'integration', action: 'extraction_retry_count=3 והרצת extractLesson', expected: 'reason=retry_cap, status=failed',
})(async () => {
  const lesson = POC_IDS[0];
  await resetLesson(lesson.id, { extraction_status: 'failed', extraction_retry_count: 3 });
  const r = await extractLesson(lesson.id);
  const { data: saved } = await sb.from('training_lessons').select('extraction_status').eq('id', lesson.id).single();
  await resetLesson(lesson.id, { extraction_status: 'done' });
  if (r.ok) throw new Error('חולץ למרות retry cap');
  if (r.reason !== 'retry_cap') throw new Error(`reason=${r.reason}`);
  if (saved.extraction_status !== 'failed') throw new Error(`status=${saved.extraction_status}`);
  return { msg: 'retry_cap, status=failed' };
});

// ─────────────────────────────────────────────────────────────────────────────
console.log('\nGROUP E: Integration — איכות §0\n');

await test(`§0 קומפקטי — עד ${MAP_MAX_WORDS} מילים בכל שיעור`, 'quality', {
  kind: 'integration', action: 'ספירת מילים ב-knowledge_map_md של כל שיעורי ה-PoC',
  expected: `כל שיעור ≤ ${MAP_MAX_WORDS} מילים (אין סף מינימום — דחיסות חשובה מאורך)`,
})(async () => {
  const { data } = await sb.from('training_lessons').select('id, title, knowledge_map_md').in('id', POC_IDS.map(l => l.id));
  const missing = (data || []).filter(l => !l.knowledge_map_md);
  if (missing.length) throw new Error(`${missing.length} שיעורים ללא knowledge_map_md`);
  const counts = data.map(l => ({ title: l.title.slice(6, 26), words: l.knowledge_map_md.split(/\s+/).length }));
  const over = counts.filter(c => c.words > MAP_MAX_WORDS);
  const detail = counts.map(c => `${c.title}=${c.words}`).join(', ');
  if (over.length) throw new Error(`מעל התקרה: ${detail}`);
  return { msg: detail };
});

await test('§0 מכיל את כל 5 השדות בכל שיעור', 'quality', {
  kind: 'integration', action: 'בדיקת שדות הפורמט הקבוע של §0 בכל שיעורי ה-PoC',
  expected: MAP_REQUIRED_FIELDS.join(' '),
})(async () => {
  const { data } = await sb.from('training_lessons').select('title, knowledge_map_md').in('id', POC_IDS.map(l => l.id));
  const problems = [];
  for (const l of data || []) {
    const missing = MAP_REQUIRED_FIELDS.filter(f => !(l.knowledge_map_md || '').includes(f));
    if (missing.length) problems.push(`${l.title.slice(6, 26)}: חסר ${missing.join(' ')}`);
  }
  if (problems.length) throw new Error(problems.join(' | '));
  return { msg: `${data.length}/${POC_IDS.length} שיעורים עם כל השדות` };
});

// ─────────────────────────────────────────────────────────────────────────────
console.log('\nGROUP F: Integration — כלי שליפת ידע (executeKnowledgeTool האמיתי)\n');

const diamond = POC_IDS[2];

await test('get_lesson_knowledge — Deep Knowledge של שיעור היהלום', 'tools', {
  kind: 'integration', action: `executeKnowledgeTool('get_lesson_knowledge', {lesson_id: …${diamond.id.slice(-4)}})`,
  expected: 'ok=true, source_ids=[lesson:<id>], התוכן = takeaways_md מה-DB',
})(async () => {
  const { data } = await sb.from('training_lessons').select('takeaways_md').eq('id', diamond.id).single();
  const r = await executeKnowledgeTool('get_lesson_knowledge', { lesson_id: diamond.id });
  if (!r.ok) throw new Error(r.content);
  if (r.source_ids[0] !== `lesson:${diamond.id}`) throw new Error(`source_ids=${JSON.stringify(r.source_ids)}`);
  if (!data?.takeaways_md || !r.content.includes(data.takeaways_md)) throw new Error('התוכן לא תואם ל-takeaways_md');
  return { msg: `${r.content.length}c, source=${r.source_ids[0]}` };
});

await test('get_lesson_knowledge — מזהה לא קיים', 'tools', {
  kind: 'integration', action: 'executeKnowledgeTool עם UUID שלא קיים', expected: 'ok=false, הודעת שגיאה',
})(async () => {
  const r = await executeKnowledgeTool('get_lesson_knowledge', { lesson_id: '00000000-0000-0000-0000-000000000000' });
  if (r.ok) throw new Error('ok=true לשיעור שלא קיים');
  return { msg: r.content };
});

await test('search_knowledge — חיפוש "יהלום" מוצא את שיעור היהלום', 'tools', {
  kind: 'integration', action: "executeKnowledgeTool('search_knowledge', {query: 'יהלום'})",
  expected: `source_ids כולל lesson:${diamond.id}`,
})(async () => {
  const r = await executeKnowledgeTool('search_knowledge', { query: 'יהלום' });
  if (!r.ok) throw new Error(r.content);
  if (!r.source_ids.includes(`lesson:${diamond.id}`)) throw new Error(`לא נמצא. תוצאה: ${r.content.slice(0, 120)}`);
  return { msg: `${r.source_ids.length} תוצאות` };
});

await test('get_document — מסמך זרע', 'tools', {
  kind: 'integration', action: `executeKnowledgeTool('get_document', {doc_id: …${SEED_DOC_ID.slice(-4)}})`,
  expected: 'ok=true, source_ids=[doc:<id>]',
})(async () => {
  const r = await executeKnowledgeTool('get_document', { doc_id: SEED_DOC_ID });
  if (!r.ok) throw new Error(r.content);
  if (r.source_ids[0] !== `doc:${SEED_DOC_ID}`) throw new Error(`source_ids=${JSON.stringify(r.source_ids)}`);
  return { msg: `${r.content.length}c` };
});

// ─────────────────────────────────────────────────────────────────────────────
console.log('\nGROUP G: Integration — Cache\n');

await test('extractLesson מעלה את knowledge_version', 'cache', {
  kind: 'integration', action: 'קריאת knowledge_version, חילוץ שיעור, קריאה חוזרת', expected: 'הערך עלה ב-1 לפחות',
})(async () => {
  const read = async () => Number((await sb.from('app_settings').select('value').eq('key', 'knowledge_version').single()).data?.value);
  const before = await read();
  await resetLesson(POC_IDS[1].id);
  const r = await extractLesson(POC_IDS[1].id);
  if (!r.ok) throw new Error(`extract: ${r.reason}`);
  const after = await read();
  if (!(after > before)) throw new Error(`before=${before} after=${after}`);
  return { msg: `${before} → ${after}` };
});

// ─────────────────────────────────────────────────────────────────────────────
console.log('\nGROUP S: Static — קריאת קוד בלבד, לא מוכיח התנהגות בזמן ריצה\n');

const naveSrc = readFileSync('./server/routes/nave-ai.js', 'utf8');
const staticCheck = (name, action, expected, cond) => test(name, 'static', { kind: 'static', action, expected })(async () => {
  if (!cond()) throw new Error('לא נמצא בקוד');
  return { msg: 'נמצא בקוד' };
});
await staticCheck('לולאת הכלים מוגבלת ל-3 סבבים', 'חיפוש MAX_TOOL_ROUNDS = 3 ב-nave-ai.js', 'קיים', () => naveSrc.includes('MAX_TOOL_ROUNDS = 3'));
await staticCheck('כלים מופעלים רק לסוכן NaveAI', 'חיפוש const useTools = isNaveAI', 'קיים', () => naveSrc.includes('const useTools = isNaveAI'));
await staticCheck('buildIPLibrary מבטל cache לפי knowledge_version', 'חיפוש versionChanged + knowledge_version', 'קיים', () => naveSrc.includes('versionChanged') && naveSrc.includes('knowledge_version'));
await staticCheck('הנחיית §0 קומפקטית בפרומפט החילוץ', 'חיפוש "100–130 מילים" ב-knowledgeExtraction.js', 'קיים',
  () => readFileSync('./server/services/knowledgeExtraction.js', 'utf8').includes('100–130 מילים'));

// ─────────────────────────────────────────────────────────────────────────────
// דוח
// ─────────────────────────────────────────────────────────────────────────────
console.log('\n════════════════════════════════════════════════════');
console.log('  דוח סופי\n');
for (const kind of ['integration', 'unit', 'static']) {
  const k = results.filter(r => r.kind === kind);
  if (!k.length) continue;
  const c = s => k.filter(r => r.status === s).length;
  console.log(`  ${kind.padEnd(12)} PASS:${c('PASS')} FAIL:${c('FAIL')} NOT_TESTED:${c('NOT_TESTED')}`);
}
const total = s => results.filter(r => r.status === s).length;
console.log(`\n  סה"כ: PASS:${total('PASS')} FAIL:${total('FAIL')} NOT_TESTED:${total('NOT_TESTED')}`);
console.log('  לא כלול כאן: E2E דרך /chat, reconciliation עם שרת כבוי (סקריפטים נפרדים).\n');

process.exit(total('FAIL') > 0 ? 1 : 0);
