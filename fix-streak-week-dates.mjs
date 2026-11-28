/**
 * fix-streak-week-dates.mjs
 *
 * Streak rule: Fri/Sat/Sun submissions count for the PREVIOUS week's window.
 * Sunday = last day of the submission window, NOT start of a new week.
 *
 * isoWeekKey logic (mirrors Dashboard.jsx):
 *   Mon–Sat → Sunday that started this week
 *   Sun     → Sunday of the PREVIOUS week (adjustedDay = 7)
 *
 * This script finds every sunday_wins row whose week_date maps to the wrong
 * week key (vs. what submitted_at says) and corrects week_date to the IL
 * local date of submitted_at, so the updated isoWeekKey maps it correctly.
 *
 * Run: node fix-streak-week-dates.mjs [--dry-run]
 */

import 'dotenv/config';
import { createClient } from '@supabase/supabase-js';

const DRY_RUN = process.argv.includes('--dry-run');

const db = createClient(
  process.env.VITE_SUPABASE_URL,
  process.env.SUPABASE_SERVICE_KEY || process.env.VITE_SUPABASE_ANON_KEY,
);

// Mirror of Dashboard.jsx isoWeekKey — Sun→prev week
function isoWeekKey(dateStr) {
  const d = new Date(dateStr + 'T12:00:00');
  const day = d.getDay();
  const adjustedDay = day === 0 ? 7 : day;
  const sunday = new Date(d);
  sunday.setDate(d.getDate() - adjustedDay);
  return sunday.toISOString().slice(0, 10);
}

// Correct week key for a submitted_at ISO timestamp, using Israel time.
// IL = UTC+2 winter / UTC+3 summer (we use UTC+2 as conservative floor;
// even at UTC+3, a 23:00 IST Sunday = 20:00 UTC = still Sunday).
function correctKeyFromSubmittedAt(isoDatetime) {
  const d = new Date(isoDatetime);
  // Shift to IL local date (UTC+2 is the safe minimum for Israel winter)
  const IL_OFFSET_MS = 2 * 60 * 60 * 1000;
  const ilLocal = new Date(d.getTime() + IL_OFFSET_MS);
  const ilYear  = ilLocal.getUTCFullYear();
  const ilMonth = String(ilLocal.getUTCMonth() + 1).padStart(2, '0');
  const ilDay   = String(ilLocal.getUTCDate()).padStart(2, '0');
  const ilDateStr = `${ilYear}-${ilMonth}-${ilDay}`; // YYYY-MM-DD in IL local
  return isoWeekKey(ilDateStr); // apply the same Sun→prev-week shift
}

async function main() {
  console.log(DRY_RUN ? '=== DRY RUN (no changes) ===' : '=== LIVE RUN ===');

  const { data: rows, error } = await db
    .from('sunday_wins')
    .select('id, user_id, user_name, week_date, submitted_at')
    .order('submitted_at', { ascending: true });

  if (error) { console.error('DB error:', error.message); process.exit(1); }
  console.log(`Total rows: ${rows.length}`);

  // Build per-user map of weekKey → row (using CURRENT isoWeekKey with the fix)
  const byUser = {};
  for (const r of rows) {
    if (!byUser[r.user_id]) byUser[r.user_id] = [];
    byUser[r.user_id].push(r);
  }

  const toFix    = [];
  const skipped  = [];
  const alreadyOk = [];

  for (const [, userRows] of Object.entries(byUser)) {
    // weekKey → row (to detect conflicts)
    const keyMap = {};
    for (const r of userRows) {
      const k = isoWeekKey(r.week_date);
      if (!keyMap[k]) keyMap[k] = [];
      keyMap[k].push(r);
    }

    for (const row of userRows) {
      if (!row.submitted_at) continue;

      const correctKey  = correctKeyFromSubmittedAt(row.submitted_at);
      const currentKey  = isoWeekKey(row.week_date);

      if (currentKey === correctKey) {
        alreadyOk.push(row);
        continue;
      }

      // Need to fix: week_date maps to wrong week.
      // The new week_date = IL local date of submitted_at (isoWeekKey will map it correctly).
      const IL_OFFSET_MS = 2 * 60 * 60 * 1000;
      const ilLocal = new Date(new Date(row.submitted_at).getTime() + IL_OFFSET_MS);
      const newWeekDate = `${ilLocal.getUTCFullYear()}-${String(ilLocal.getUTCMonth()+1).padStart(2,'0')}-${String(ilLocal.getUTCDate()).padStart(2,'0')}`;

      // Check conflict: does another row already map to the correct key?
      const conflict = (keyMap[correctKey] || []).find(r => r.id !== row.id);
      if (conflict) {
        skipped.push({ ...row, correctKey, currentKey, newWeekDate, conflictId: conflict.id });
        continue;
      }

      toFix.push({ ...row, correctKey, currentKey, newWeekDate });
    }
  }

  console.log(`\nAlready correct: ${alreadyOk.length}`);
  console.log(`Rows to fix: ${toFix.length}`);
  console.log(`Skipped (conflict — duplicate in same week): ${skipped.length}`);

  if (toFix.length > 0) {
    console.log('\n--- Rows to fix ---');
    for (const r of toFix) {
      console.log(`  ${r.user_name} | ${r.week_date} → ${r.newWeekDate} (key: ${r.currentKey} → ${r.correctKey}) | submitted: ${r.submitted_at}`);
    }
  }

  if (skipped.length > 0) {
    console.log('\n--- Skipped (manual review needed) ---');
    for (const r of skipped) {
      console.log(`  ${r.user_name} | ${r.week_date} → ${r.newWeekDate} CONFLICT with id=${r.conflictId} | submitted: ${r.submitted_at}`);
    }
  }

  if (!DRY_RUN && toFix.length > 0) {
    console.log('\nApplying fixes...');
    let fixed = 0, failed = 0;
    for (const r of toFix) {
      const { error: updateErr } = await db
        .from('sunday_wins')
        .update({ week_date: r.newWeekDate })
        .eq('id', r.id);
      if (updateErr) {
        console.error(`  FAILED id=${r.id}: ${updateErr.message}`);
        failed++;
      } else {
        console.log(`  ✓ ${r.user_name}: ${r.week_date} → ${r.newWeekDate}`);
        fixed++;
      }
    }
    console.log(`\nDone: ${fixed} fixed, ${failed} failed`);
    if (skipped.length > 0) {
      console.log(`\n${skipped.length} rows skipped (conflict). These are duplicate submissions for the same week — safe to delete the stale ones from Supabase manually.`);
    }
  } else if (DRY_RUN) {
    console.log('\n(Dry run — no changes made. Remove --dry-run to apply.)');
  } else {
    console.log('\nNothing to fix.');
  }
}

main();
