/**
 * import-lesson-resources.mjs
 *
 * שולף את ה-resources המצורפים לכל שיעור מסקול
 * ושומר אותם לטבלת lesson_resources ב-Supabase.
 *
 * הרצה: node server/migrations/import-lesson-resources.mjs
 *
 * דרישות מקדימות:
 *   - קובץ skool-resources.json חייב להיות בתיקיית server/migrations/
 *     (מיוצר על ידי הסקריפט בדפדפן - ראה הוראות בתחתית הקובץ)
 */

import { createClient } from '@supabase/supabase-js';
import { readFileSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';
import dotenv from 'dotenv';

const __dirname = dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: join(__dirname, '../../.env') });

const supabase = createClient(
  process.env.VITE_SUPABASE_URL,
  process.env.SUPABASE_SERVICE_KEY || process.env.VITE_SUPABASE_ANON_KEY
);

const BASE = 'https://www.skool.com/creative-expert-20-4282/classroom/';

// קרא את ה-JSON שחולץ מהדפדפן
const rawPath = join(__dirname, 'skool-resources.json');
const lessonsWithResources = JSON.parse(readFileSync(rawPath, 'utf8'));

console.log(`📦 נמצאו ${lessonsWithResources.length} שיעורים עם resources`);

let inserted = 0;
let skipped = 0;
let errors = 0;

for (const lesson of lessonsWithResources) {
  const { skool_url, resources, links, title } = lesson;

  // מצא את ה-lesson_id לפי skool_url
  const { data: lessonRow, error: findErr } = await supabase
    .from('training_lessons')
    .select('id')
    .eq('skool_url', skool_url)
    .single();

  if (findErr || !lessonRow) {
    console.warn(`⚠️  לא נמצא שיעור: ${title} (${skool_url})`);
    skipped++;
    continue;
  }

  const lessonId = lessonRow.id;

  // מחק resources קיימים לשיעור זה (כדי לאפשר הרצה חוזרת)
  await supabase.from('lesson_resources').delete().eq('lesson_id', lessonId);

  // הכן את הרשומות מ-resources (קישורים + PDF)
  const rows = [];

  for (const r of (resources || [])) {
    if (r.link) {
      rows.push({
        lesson_id: lessonId,
        label: r.title || r.link,
        file_url: r.link,
        kind: 'link',
      });
    } else if (r.file_id) {
      // קובץ PDF — לא נוכל להוריד ישירות, אבל נשמור את שם הקובץ
      rows.push({
        lesson_id: lessonId,
        label: r.title || r.file_name,
        file_url: `skool-file:${r.file_id}`,
        kind: 'pdf',
      });
    }
  }

  // קישורים מגוף השיעור (אם אין resources ייעודיים)
  if (rows.length === 0 && links?.length > 0) {
    for (const l of links) {
      rows.push({
        lesson_id: lessonId,
        label: l.text || l.href,
        file_url: l.href,
        kind: 'link',
      });
    }
  }

  if (rows.length === 0) continue;

  const { error: insertErr } = await supabase.from('lesson_resources').insert(rows);

  if (insertErr) {
    console.error(`❌ שגיאה בשמירת resources ל: ${title}`, insertErr.message);
    errors++;
  } else {
    console.log(`✅ ${title} — ${rows.length} resources`);
    inserted += rows.length;
  }
}

console.log(`\n📊 סיכום:`);
console.log(`   ✅ נשמרו: ${inserted} resources`);
console.log(`   ⚠️  לא נמצאו: ${skipped} שיעורים`);
console.log(`   ❌ שגיאות: ${errors}`);

/*
 * ─────────────────────────────────────────────────────────────
 * הוראות לחילוץ skool-resources.json מהדפדפן:
 * ─────────────────────────────────────────────────────────────
 * 1. פתח את Chrome ומחובר לסקול
 * 2. עבור לכל עמוד classroom (לא משנה באיזה שיעור)
 * 3. פתח Developer Tools → Console
 * 4. הדבק ורוץ את הסקריפט הבא:
 *
const MODULE_IDS = ['7ef3c007','71a29e47','c0983e8c','bc7b44a7','4e72083b','9a477801','afaa275a','af42a899','220f27e3'];
const BASE = 'https://www.skool.com/creative-expert-20-4282/classroom/';

function extractLinksFromTiptap(json) {
  const links = [];
  function walk(node) {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) { node.forEach(walk); return; }
    if (node.marks) {
      for (const mark of node.marks) {
        if (mark.type === 'link' && mark.attrs?.href) {
          links.push({ href: mark.attrs.href, text: node.text || '' });
        }
      }
    }
    if (node.content) walk(node.content);
    for (const v of Object.values(node)) { if (typeof v === 'object') walk(v); }
  }
  try { walk(typeof json === 'string' ? JSON.parse(json) : json); } catch(e) {}
  return links;
}

function collectLessons(node, moduleId) {
  const results = [];
  const c = node?.course || node;
  if (c?.unitType === 'module' && c?.id) {
    const desc = c.metadata?.desc;
    let links = [];
    if (desc && desc.startsWith('[v2]')) {
      try { links = extractLinksFromTiptap(JSON.parse(desc.slice(4))); } catch(e) {}
    }
    let resources = [];
    try { resources = JSON.parse(c.metadata?.resources || '[]'); } catch(e) {}
    if (links.length > 0 || resources.length > 0) {
      results.push({
        moduleId, lessonId: c.id,
        skool_url: `${BASE}${moduleId}?md=${c.id}`,
        title: c.metadata?.title,
        links: [...new Map(links.map(l => [l.href, l])).values()],
        resources
      });
    }
  }
  for (const child of (node?.children || [])) results.push(...collectLessons(child, moduleId));
  return results;
}

const all = [];
for (const modId of MODULE_IDS) {
  const r = await fetch(`${BASE}${modId}`, { credentials: 'include' });
  const html = await r.text();
  const match = html.match(/<script id="__NEXT_DATA__" type="application\/json">(.+?)<\/script>/s);
  if (!match) continue;
  const course = JSON.parse(match[1])?.props?.pageProps?.course;
  all.push(...collectLessons(course, modId));
}

// הורד את הקובץ
const blob = new Blob([JSON.stringify(all, null, 2)], { type: 'application/json' });
const a = document.createElement('a'); a.href = URL.createObjectURL(blob);
a.download = 'skool-resources.json'; a.click();
console.log('✅ הקובץ הורד:', all.length, 'שיעורים עם resources');
 *
 * 5. קובץ skool-resources.json יורד אוטומטית
 * 6. העבר אותו לתיקיית server/migrations/
 * 7. הרץ: node server/migrations/import-lesson-resources.mjs
 * ─────────────────────────────────────────────────────────────
 */
