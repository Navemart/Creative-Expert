/**
 * import-skool-content.mjs
 * מתאים את תוכן ה-HTML מ-skool-content-raw.json לשיעורים לפי skool_url
 * ומעדכן את עמודת content_md בטבלת training_lessons
 */
import { createClient } from '@supabase/supabase-js';
import { readFileSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';
import dotenv from 'dotenv';

dotenv.config();

const __dir = dirname(fileURLToPath(import.meta.url));

const supabase = createClient(
  process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL,
  process.env.SUPABASE_SERVICE_KEY
);

// טוען את מפת התכנים מסקול: { "moduleId__lessonId": "<html>" }
const skoolContent = JSON.parse(
  readFileSync(join(__dir, 'skool-content-raw.json'), 'utf8')
);

// מחלץ lessonId מה-URL (אחרי md=)
function extractLessonId(url) {
  if (!url) return null;
  const m = url.match(/[?&]md=([a-f0-9]+)/i);
  return m ? m[1] : null;
}

// מחלץ moduleId מה-URL (classroom/<moduleId>)
function extractModuleId(url) {
  if (!url) return null;
  const m = url.match(/classroom\/([a-f0-9]+)/i);
  return m ? m[1] : null;
}

async function run() {
  // שולף את כל השיעורים עם skool_url
  const { data: lessons, error } = await supabase
    .from('training_lessons')
    .select('id, title, skool_url, content_md');

  if (error) { console.error('שגיאה בשליפה:', error.message); process.exit(1); }

  console.log(`נמצאו ${lessons.length} שיעורים בסה"כ`);

  let updated = 0, skipped = 0, noContent = 0;

  for (const lesson of lessons) {
    const moduleId = extractModuleId(lesson.skool_url);
    const lessonId = extractLessonId(lesson.skool_url);

    if (!moduleId || !lessonId) {
      console.log(`⏭  אין URL — דילוג: "${lesson.title}"`);
      skipped++;
      continue;
    }

    const key = `${moduleId}__${lessonId}`;
    const html = skoolContent[key];

    if (!html) {
      console.log(`❓ לא נמצא תוכן לשיעור: "${lesson.title}" (${key})`);
      noContent++;
      continue;
    }

    const { error: updateErr } = await supabase
      .from('training_lessons')
      .update({ content_md: html })
      .eq('id', lesson.id);

    if (updateErr) {
      console.error(`❌ שגיאה בעדכון "${lesson.title}":`, updateErr.message);
    } else {
      console.log(`✅ עודכן: "${lesson.title}"`);
      updated++;
    }
  }

  console.log('\n──────────────────────────────');
  console.log(`עודכנו:   ${updated}`);
  console.log(`דולגו:    ${skipped}`);
  console.log(`ללא תוכן: ${noContent}`);
}

run();
