/**
 * test_extraction.mjs — בדיקת Phase 3 Knowledge Pipeline
 *
 * בודק חילוץ על 3 שיעורי PoC ומדפיס תוצאות.
 * דורש: מיגרציה knowledge_map_v1.sql הורצה, .env עם ANTHROPIC_API_KEY + Supabase.
 *
 * הרצה: node server/services/test_extraction.mjs
 */

import '../lib/env.js';
import { extractLesson } from './knowledgeExtraction.js';
import { sbService } from '../lib/supabase.js';

const POC_LESSON_IDS = [
  { id: 'aaaaaaaa-de00-0000-0001-000000000001', title: '[DEV] הסטנדרט היומי' },
  { id: 'aaaaaaaa-de00-0000-0001-000000000002', title: '[DEV] הפוזיציה שלי' },
];

async function run() {
  console.log('═'.repeat(60));
  console.log('  Phase 3 Knowledge Pipeline — בדיקת חילוץ על 3 שיעורי PoC');
  console.log('═'.repeat(60));

  const sb = sbService();
  const results = [];

  for (const lesson of POC_LESSON_IDS) {
    console.log(`\n▶ ${lesson.title} (${lesson.id})`);

    // Check if lesson exists and has transcript
    const { data, error } = await sb
      .from('training_lessons')
      .select('id, title, transcript, takeaways_source, extraction_status')
      .eq('id', lesson.id)
      .single();

    if (error || !data) {
      console.log(`  ❌ שיעור לא נמצא בבסיס הנתונים: ${error?.message}`);
      results.push({ ...lesson, ok: false, reason: 'not_in_db' });
      continue;
    }

    console.log(`  transcript: ${data.transcript?.length?.toLocaleString() || 0} תווים`);
    console.log(`  takeaways_source: ${data.takeaways_source || 'null'}`);
    console.log(`  extraction_status: ${data.extraction_status || 'null'}`);

    if (!data.transcript) {
      console.log(`  ⚠️ אין תמלול — מדלג`);
      results.push({ ...lesson, ok: false, reason: 'no_transcript' });
      continue;
    }

    // Reset extraction_status to 'pending' for clean test
    await sb.from('training_lessons').update({
      extraction_status: 'pending',
      extraction_attempt_id: null,
      extraction_retry_count: 0,
    }).eq('id', lesson.id);

    const start = Date.now();
    const result = await extractLesson(lesson.id);
    const elapsed = ((Date.now() - start) / 1000).toFixed(1);

    if (!result.ok) {
      console.log(`  ❌ חילוץ נכשל — reason: ${result.reason}`);
      results.push({ ...lesson, ok: false, reason: result.reason, elapsed });
      continue;
    }

    // Verify save
    const { data: saved } = await sb
      .from('training_lessons')
      .select('extraction_status, knowledge_map_md, takeaways_source')
      .eq('id', lesson.id)
      .single();

    const mapChars = saved?.knowledge_map_md?.length || 0;
    const mapWords = saved?.knowledge_map_md?.split(/\s+/).length || 0;

    console.log(`  ✅ חילוץ הצליח (${elapsed}s)`);
    console.log(`     extraction_status: ${saved?.extraction_status}`);
    console.log(`     takeaways_source: ${saved?.takeaways_source}`);
    console.log(`     knowledge_map_md: ${mapChars} תווים / ~${mapWords} מילים`);
    console.log(`     input_tokens: ${result.input_tokens?.toLocaleString()}`);
    console.log(`     output_tokens: ${result.output_tokens?.toLocaleString()}`);

    results.push({ ...lesson, ok: true, elapsed, mapWords, mapChars });
  }

  console.log('\n' + '═'.repeat(60));
  console.log('  סיכום\n');
  for (const r of results) {
    const status = r.ok ? '✅' : '❌';
    const info = r.ok ? `${r.elapsed}s | §0: ~${r.mapWords} מילים` : `reason: ${r.reason}`;
    console.log(`  ${status} ${r.title.substring(0, 25).padEnd(25)} ${info}`);
  }
  const passed = results.filter(r => r.ok).length;
  console.log(`\n  ${passed}/${results.length} עברו`);

  process.exit(passed === results.length ? 0 : 1);
}

run().catch(e => { console.error('שגיאה:', e); process.exit(1); });
