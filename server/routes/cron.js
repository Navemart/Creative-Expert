// ── Vercel Cron endpoints ─────────────────────────────────────
// Vercel serverless functions don't keep a process alive, so in-process
// node-cron timers (used for local dev) never reliably fire in production.
// Vercel's native Cron Jobs feature instead makes an HTTP GET to these
// routes on schedule (see vercel.json "crons"), which works correctly
// because Vercel itself invokes the function fresh each time.

import express from 'express';
import { sbService as sb } from '../lib/supabase.js';

const router = express.Router();

function authorized(req) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return false; // block when CRON_SECRET is not set
  return req.headers['authorization'] === `Bearer ${secret}`;
}

// ── NaveAI knowledge library sweep (05:00) ───────────────────
// The realtime listener and its 15-minute sweep only run where the server listens (local), never on
// Vercel. 2 lessons per run (longest extraction ~105 s) to stay inside maxDuration 300 s; the first
// fill after launch is triggered by hand until "stale" is 0 (see docs/PRODUCTION_ROLLOUT_PLAN_NAVE_AI.md §5).
router.get('/knowledge-sweep', async (req, res) => {
  if (!authorized(req)) return res.status(401).json({ error: 'Unauthorized' });
  try {
    const { runReconciliationSweep } = await import('../services/knowledgeRealtime.js');
    const result = await runReconciliationSweep({ reason: 'cron', limit: 2 });
    res.json(result); // { checked, stale, processed, ok (count), skipped, errors } — HTTP 200 = the sweep ran
  } catch (e) {
    console.error('[cron] knowledge sweep error:', e.message);
    res.status(500).json({ error: e.message });
  }
});

// ── Instagram daily refresh (06:00) ───────────────────────────
router.get('/instagram-refresh', async (req, res) => {
  if (!authorized(req)) return res.status(401).json({ error: 'Unauthorized' });
  try {
    const { dailyRefreshAll } = await import('./instagram-apify.js');
    const count = await dailyRefreshAll();
    console.log(`[cron] Instagram refresh done — ${count} profiles updated`);
    res.json({ ok: true, count });
  } catch (e) {
    console.error('[cron] Instagram refresh error:', e.message);
    res.status(500).json({ error: e.message });
  }
});

// ── Notion nightly summary sync (03:00) ───────────────────────
router.get('/notion-sync', async (req, res) => {
  if (!authorized(req)) return res.status(401).json({ error: 'Unauthorized' });
  if (!process.env.NOTION_TOKEN) return res.json({ ok: true, skipped: true });
  try {
    const { syncAllNotionSummaries } = await import('./zoom.js');
    const count = await syncAllNotionSummaries();
    console.log(`[cron] Synced ${count} new summaries from Notion`);
    res.json({ ok: true, count });
  } catch (e) {
    console.error('[cron] Notion sync error:', e.message);
    res.status(500).json({ error: e.message });
  }
});

// ── Slack retry — unposted wins & deals (09:00) ───────────────
router.get('/slack-retry', async (req, res) => {
  if (!authorized(req)) return res.status(401).json({ error: 'Unauthorized' });
  try {
    const result = await retrySlackPosts();
    res.json({ ok: true, ...result });
  } catch (e) {
    console.error('[cron] Slack retry error:', e.message);
    res.status(500).json({ error: e.message });
  }
});

// Slack retry is intentionally disabled.
// Deals and wins are posted once on submit via /api/submit/*.
// If Slack fails → slack_failed_at is set → admin sees alert → manual post button.
// The cron no longer touches Slack to prevent flooding.
export async function retrySlackPosts() {
  return { skipped: true, reason: 'manual-only mode' };
}

// ── Daily DB backup (04:00) ────────────────────────────────────
router.get('/db-backup', async (req, res) => {
  if (!authorized(req)) return res.status(401).json({ error: 'Unauthorized' });
  try {
    const result = await runDbBackup();
    res.json({ ok: true, ...result });
  } catch (e) {
    console.error('[cron] Backup error:', e.message);
    res.status(500).json({ error: e.message });
  }
});

const BACKUP_TABLES = ['zoom_meta', 'monthly_submissions', 'deals', 'sunday_wins', 'routine_tasks'];

export async function runDbBackup() {
  const db = sb();
  let backed = 0;
  for (const table of BACKUP_TABLES) {
    const { data, error } = await db.from(table).select('*');
    if (error) { console.error(`[cron] backup read error (${table}):`, error.message); continue; }
    await db.from('db_backups').insert({ table_name: table, snapshot: data || [] });
    backed++;
  }
  const cutoff = new Date(Date.now() - 30 * 24 * 3600000).toISOString();
  await db.from('db_backups').delete().lt('created_at', cutoff);
  console.log(`[cron] Backed up ${backed} tables`);
  return { tablesBackedUp: backed };
}

// ── Zoom upcoming meetings daily sync (07:00) ─────────────────
router.get('/zoom-upcoming-sync', async (req, res) => {
  if (!authorized(req)) return res.status(401).json({ error: 'Unauthorized' });
  try {
    const { syncUpcomingMeetings } = await import('./zoom.js');
    const count = await syncUpcomingMeetings();
    console.log(`[cron] Zoom upcoming sync done — ${count} meetings cached`);
    res.json({ ok: true, count });
  } catch (e) {
    console.error('[cron] Zoom upcoming sync error:', e.message);
    res.status(500).json({ error: e.message });
  }
});

export default router;
