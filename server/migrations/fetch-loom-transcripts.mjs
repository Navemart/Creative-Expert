/**
 * fetch-loom-transcripts.mjs
 * שולף תמלולים מ-Loom ומכין SQL לעדכון training_lessons
 *
 * הרצה: node server/migrations/fetch-loom-transcripts.mjs
 *
 * דרישות: npm install puppeteer
 * הסקריפט פותח Chrome עם הפרופיל שלך (כבר מחובר ל-Loom)
 */

import puppeteer from 'puppeteer';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// --- הגדרות ---
const LOOM_DATA_PATH = '/Users/navemartziano/Desktop/my-loom-data.json';
const OUTPUT_SQL_PATH = path.join(__dirname, 'loom_transcripts_v1.sql');
const DELAY_MS = 2000; // המתנה בין סרטונים

// רשימת IDs של שיעורים (מ-update-loom-urls.mjs) — 54 סרטונים
const LESSON_LOOM_IDS = [
  '6dcf1c8dc3c24a259ea95059c7011673',
  '2e7478d04abb4a71aa0e3c322f13c2f9',
  '357f9d53c9704b179faa9992412572c8',
  '4429817dcccd46dbb8a667ddb175ec8e',
  '496a988da9f94e2981c96f4dfd913489',
  '3e741ad41b314b3fbcb8479681a9b3bf',
  '4179ff3f26ee4ed9a7c05fa6b25168e5',
  '911e83de76e24e2d8bba23b26645abef',
  '78b1f93dda374d78b44d33704abd7b71',
  '52ee4b99d6ac4fd4ac0663aacb66cf5e',
  '186875148063454da4cf71f7e5ae18e3',
  '326d636e26f84683aac507929de41f41',
  'd24776bc432e4575893ba2d200655143',
  '42a1bc98f9b74c698008e68ef7e76012',
  '7534c5e77a764250a5acc310edd5b69f',
  '6576ce9eefdd4d288b6702c46cc1e8c8',
  'dd3988c70bad44f18a2c093124bb39d3',
  'ac4722780d7048e39e0b75a9ec9b3134',
  'ea08e946b1f24a99b0c66b68be1d40e1',
  '7f14a1f9489b43d98fa022ed668765dd',
  'f8368bd416a34f9ea6fda779c945b7db',
  '01f573b7097e45cdbc0e1e2fe254ec87',
  '7e27b4c8b25c484db1c1a12ae4a37891',
  'a2d68721822846ad8af588559f2afb4f',
  '2911548e25414ad5ad80aecee2a0f409',
  '5b3b4507ea654a2dbf8914f99cef7fd7',
  '3e0c74e4884e405a9d8a960dc1fef091',
  'a31907dd108d448e8bb4f9092b0fe176',
  'd0998a6d76a5414ea0efea69203ad085',
  '9638bc15360f44dba861a355b1ae8da1',
  'ff8ff9aee9c44a29ae4e98049db03819',
  '234449a2c8ee46f89724678bbbff8c0d',
  'c65986c8002b410f843b7e2e52132197',
  'adb71461d6a94ac3a43336ec056b05fa',
  '22048972b81f43fcb0a4e0486999eabc',
  'b92c5091d4d041c8a55ffe4387adbb48',
  '71edcac317f2499fbc828bcf7082e94c',
  'b82a5a454d684dd18978c31541222fbb',
  'c8f53724cef340fda437d9dfe5eb0527',
  'e6ec9ebcdfe1451b98b457e65dad0cb9',
  '314e7ee48a534a6ea947b361e23d843d',
  'ffbdd4cf32e44d85bb997629c3809013',
  '7a2e2056370f449998d2754ec29e59f9',
  '99ec5e52792d4e24bf21678ee05e917b',
  '7acddbb65d5b4d509f29455caaf92aed',
  'a42e2c034dbb40f3ad21a22530a75e9c',
  '3c3a7dbcb7b34cc19531c93a24ec34d4',
  '795ecee5d3f64ce4877c645f0a948963',
  'f4b75055fb224036907eb6d6a9189f81',
  '0030da92d8cb457faa8dfce9699b9e05',
  '808f33978fc749dd8a5aee70747f1a66',
  'cde1e5921caf4b048f2236615632ef71',
  '8ad40a4cdea648e785f3d7dd7a521b00',
  // fe4f3208c1c344829f8c47b0e252b801 — לא נמצא ב-JSON, דלג
];

// --- שלוף שמות מה-JSON ---
const loomData = JSON.parse(fs.readFileSync(LOOM_DATA_PATH, 'utf8'));
const videoMap = {};
for (const v of loomData.videos) {
  videoMap[v.id] = v.name;
}

// --- פונקציית שליפת תמלול ---
async function fetchTranscript(browser, loomId) {
  const page = await browser.newPage();
  await page.setViewport({ width: 1280, height: 800 });

  try {
    const url = `https://www.loom.com/share/${loomId}`;
    await page.goto(url, { waitUntil: 'networkidle2', timeout: 30000 });

    // המתן לטעינת הדף
    await new Promise(r => setTimeout(r, 3000));

    // לחץ על טאב Transcript לפי טקסט
    await page.evaluate(() => {
      const all = document.querySelectorAll('button, [role="tab"], [role="button"]');
      for (const el of all) {
        const txt = el.textContent.trim().toLowerCase();
        if (txt === 'transcript' || txt.includes('transcript')) {
          el.click();
          return;
        }
      }
    });
    await new Promise(r => setTimeout(r, 2000));

    // המתן לטעינת התמלול
    try {
      await page.waitForSelector('[class*="phrase-list-item_transcript"], [class*="transcript"]', { timeout: 8000 });
    } catch {
      return null; // אין תמלול לסרטון זה
    }

    const transcript = await page.evaluate(() => {
      // נסה סלקטורים שונים
      let items = document.querySelectorAll('[class*="phrase-list-item_transcript"]');
      if (!items.length) items = document.querySelectorAll('[class*="TranscriptItem"]');
      if (!items.length) items = document.querySelectorAll('[data-testid*="transcript"]');
      return Array.from(items).map(el => el.textContent.trim()).filter(Boolean).join(' ');
    });

    return transcript || null;
  } finally {
    await page.close();
  }
}

// --- escape לSQL ---
function sqlEscape(str) {
  return str.replace(/'/g, "''");
}

// --- main ---
async function main() {
  console.log('🚀 פותח Chrome...');

  const tmpDir = `/tmp/puppeteer-loom-session`;
  const browser = await puppeteer.launch({
    headless: false,
    userDataDir: tmpDir,
    args: ['--no-first-run', '--no-default-browser-check', '--disable-blink-features=AutomationControlled'],
  });

  // פתח עמוד להתחברות
  const loginPage = await browser.newPage();
  await loginPage.setViewport({ width: 1280, height: 800 });

  // נווט ל-Loom וחכה להתחברות ידנית
  console.log('\n👋 Chrome נפתח. התחבר ל-Loom ואז חזור לטרמינל ולחץ Enter להמשך...');
  await loginPage.goto('https://www.loom.com/login', { waitUntil: 'networkidle2', timeout: 30000 });
  await new Promise(resolve => {
    process.stdin.resume();
    process.stdin.once('data', () => { process.stdin.pause(); resolve(); });
  });
  console.log('✅ ממשיך...\n');
  try { await loginPage.close(); } catch { /* דף כבר נסגר */ }

  const results = [];
  const failed = [];

  for (const loomId of LESSON_LOOM_IDS) {
    const name = videoMap[loomId] || loomId;
    process.stdout.write(`📹 ${name}... `);

    try {
      const transcript = await fetchTranscript(browser, loomId);

      if (transcript && transcript.length > 50) {
        console.log(`✅ (${transcript.length} תווים)`);
        results.push({ loomId, name, transcript });
      } else {
        console.log(`⚠️  אין תמלול`);
        failed.push({ loomId, name, reason: 'no transcript' });
      }
    } catch (err) {
      console.log(`❌ שגיאה: ${err.message}`);
      failed.push({ loomId, name, reason: err.message });
    }

    await new Promise(r => setTimeout(r, DELAY_MS));
  }

  await browser.close();

  // --- כתוב SQL ---
  const lines = [
    '-- loom_transcripts_v1.sql',
    '-- עדכון transcript בטבלת training_lessons לפי loom_url',
    '',
  ];

  for (const { loomId, name, transcript } of results) {
    lines.push(`-- ${name}`);
    lines.push(`UPDATE training_lessons`);
    lines.push(`  SET transcript = '${sqlEscape(transcript)}'`);
    lines.push(`  WHERE loom_url LIKE '%${loomId}%';`);
    lines.push('');
  }

  fs.writeFileSync(OUTPUT_SQL_PATH, lines.join('\n'), 'utf8');

  console.log(`\n✅ סיום! ${results.length} תמלולים נשמרו`);
  console.log(`📄 קובץ SQL: ${OUTPUT_SQL_PATH}`);

  // --- דיווח: סרטונים ללא תמלול (צריך להקליט מחדש) ---
  const noTranscript = failed.filter(f => f.reason === 'no transcript');
  const errors = failed.filter(f => f.reason !== 'no transcript');

  if (noTranscript.length) {
    console.log(`\n🎙️  סרטונים ללא תמלול — צריך להוסיף תמלול ב-Loom (${noTranscript.length}):`);
    noTranscript.forEach(f => console.log(`   ❌ ${f.name}  (https://www.loom.com/share/${f.loomId})`));
  }
  if (errors.length) {
    console.log(`\n⚠️  שגיאות טכניות (${errors.length}):`);
    errors.forEach(f => console.log(`   - ${f.name}: ${f.reason}`));
  }
}

main().catch(console.error);
