import { createClient } from '@supabase/supabase-js';
import dotenv from 'dotenv';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';
import { readFileSync } from 'fs';

const __dirname = dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: join(__dirname, '../../.env') });

const supabase = createClient(
  process.env.VITE_SUPABASE_URL,
  process.env.SUPABASE_SERVICE_KEY || process.env.VITE_SUPABASE_ANON_KEY
);

const BASE = 'https://www.skool.com/creative-expert-20-4282/classroom/';

const raw = JSON.parse(
  readFileSync(join(__dirname, 'skool-content-raw.json'), 'utf8')
);

// strip Skool-specific attrs that don't render well: contenteditable, draggable, fileid, originalsrc, ProseMirror-trailingBreak
function cleanHtml(html) {
  if (!html) return null;
  return html
    .replace(/ contenteditable="[^"]*"/g, '')
    .replace(/ draggable="[^"]*"/g, '')
    .replace(/ fileid="[^"]*"/g, '')
    .replace(/ originalsrc="[^"]*"/g, '')
    .replace(/ class="ProseMirror-selectednode"/g, '')
    .replace(/<br class="ProseMirror-trailingBreak">/g, '')
    .replace(/<p><\/p>/g, '')
    .replace(/\s+>/g, '>')
    .trim();
}

async function run() {
  const entries = Object.entries(raw).filter(([, v]) => v !== null);
  console.log(`🚀 מעדכן ${entries.length} שיעורים עם תוכן HTML...`);

  let updated = 0;
  let notFound = 0;
  let errors = 0;

  for (const [key, html] of entries) {
    const [mod, md] = key.split('__');
    const skool_url = `${BASE}${mod}?md=${md}`;
    const content_md = cleanHtml(html);

    const { error, count } = await supabase
      .from('training_lessons')
      .update({ content_md })
      .eq('skool_url', skool_url)
      .select('id', { count: 'exact', head: true });

    if (error) {
      console.error(`❌ ${md}:`, error.message);
      errors++;
    } else if (count === 0) {
      console.warn(`⚠️  לא נמצא: ${md} (${mod})`);
      notFound++;
    } else {
      updated++;
    }
  }

  console.log(`\n✅ עודכנו ${updated} שיעורים`);
  if (notFound) console.log(`⚠️  לא נמצאו: ${notFound}`);
  if (errors)   console.log(`❌ שגיאות: ${errors}`);
}

run().catch(console.error);
