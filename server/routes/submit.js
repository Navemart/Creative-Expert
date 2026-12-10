/**
 * /api/submit/* — server-side form submissions.
 *
 * SLACK SAFETY RULES:
 * 1. Before every Slack post — re-read the row from DB.
 *    If slack_posted_at is already set → skip (already posted, never double-post).
 * 2. Deals: posted once immediately on submit. No auto-retry ever.
 *    If Slack fails → slack_failed_at is set so admin sees an alert.
 * 3. Wins: posted once immediately. Cron may retry within 24h only.
 */
import express from 'express';
import { sbService } from '../lib/supabase.js';
import { extractUserId } from '../lib/clerkAuth.js';
import { requireAdmin } from '../middleware/requireAdmin.js';

const router = express.Router();

const db = sbService();

const SLACK_TOKEN   = () => process.env.SLACK_BOT_TOKEN;
const SLACK_WINS_CH = () => process.env.SLACK_WINS_CHANNEL;

const RANK_META = {
  'TRAINEE': '', 'CREW': '⚪ CREW / בחודש ₪5K', 'SECOND OFFICER': '🟡 SECOND OFFICER / בחודש ₪10K',
  'CO-PILOT': '🔵 CO-PILOT / בחודש ₪15K', 'CAPTAIN': '🟢 CAPTAIN / בחודש ₪20K', 'EXPERT': '🟣 EXPERT / בחודש ₪30K',
};

/**
 * Post to Slack — returns true on success.
 * Always re-reads `table/id` first to confirm slack_posted_at is still NULL.
 * This is the single gate that prevents double-posting.
 */
async function safeSlackPost({ table, id, channel, blocks, text }) {
  if (!SLACK_TOKEN() || !channel) return false;

  // ── Gate: re-read from DB right before posting ──────────────
  const { data: fresh } = await db.from(table).select('slack_posted_at').eq('id', id).single();
  if (fresh?.slack_posted_at) {
    console.log(`[slack] ${table}/${id} already posted — skipping`);
    return false;
  }

  try {
    const r = await fetch('https://slack.com/api/chat.postMessage', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${SLACK_TOKEN()}` },
      body: JSON.stringify({ channel, blocks, text }),
    });
    const d = await r.json();
    if (d.ok) {
      await db.from(table).update({ slack_posted_at: new Date().toISOString(), slack_failed_at: null }).eq('id', id);
      return true;
    }
    console.error(`[slack] postMessage failed for ${table}/${id}:`, d.error);
    return false;
  } catch (e) {
    console.error(`[slack] network error for ${table}/${id}:`, e.message);
    return false;
  }
}

// ── POST /api/submit/wins ────────────────────────────────────────
router.post('/wins', async (req, res) => {
  const verifiedUserId = await extractUserId(req);
  if (!verifiedUserId) return res.status(401).json({ error: 'Unauthorized' });
  const { user_id, user_name, win_1, win_2, win_3, focus_next_week, blocker, week_date, submitted_at } = req.body;
  if (!user_id || !win_1) return res.status(400).json({ error: 'חסרים שדות חובה' });
  if (verifiedUserId !== user_id) return res.status(403).json({ error: 'Forbidden' });

  // 0. Guard: reject if this user already submitted for this week_date
  const wDate = week_date || new Date().toISOString().slice(0, 10);
  const { data: existing } = await db.from('sunday_wins')
    .select('id').eq('user_id', user_id).eq('week_date', wDate).maybeSingle();
  if (existing) {
    console.warn(`[submit/wins] duplicate blocked — user ${user_id} already submitted for ${wDate}`);
    return res.status(409).json({ error: 'כבר שלחת נצחונות לשבוע הזה', duplicate: true });
  }

  // 1. Save to DB
  const { data: row, error } = await db.from('sunday_wins').insert({
    user_id, user_name,
    wins: win_1, win_1, win_2, win_3,
    focus_next_week, blocker,
    week_date:    wDate,
    submitted_at: submitted_at || new Date().toISOString(),
  }).select('id').single();

  if (error) {
    console.error('[submit/wins] DB error:', error.message);
    return res.status(500).json({ error: 'שגיאה בשמירה: ' + error.message });
  }

  // 2. Try Slack immediately — cron may retry within 24h if this fails
  const lines = [
    `*שם*\n${user_name}`,
    win_1 ? `*הנצחון הכי משמעותי מהשבוע שעבר*\n${win_1}` : null,
    win_2 ? `*הנצחון ה-2 הכי משמעותי*\n${win_2}` : null,
    win_3 ? `*הנצחון ה-3 הכי משמעותי*\n${win_3}` : null,
    focus_next_week ? `*מה הדבר האחד הבא שאני הולך להתמקד בו בשבוע הקרוב*\n${focus_next_week}` : null,
    blocker ? `*מה הדבר האחד שחוסם אותך כרגע?*\n${blocker}` : null,
    `*תאריך:*\n${week_date || ''}`,
  ].filter(Boolean).join('\n\n');

  const winsOk = await safeSlackPost({
    table: 'sunday_wins', id: row.id,
    channel: SLACK_WINS_CH(),
    blocks: [{ type: 'section', text: { type: 'mrkdwn', text: lines } }],
    text: `נצחונות שבועיים — ${user_name}`,
  });

  // If Slack failed → mark so admin sees an alert (no auto-retry)
  if (!winsOk) {
    await db.from('sunday_wins').update({ slack_failed_at: new Date().toISOString() }).eq('id', row.id);
  }

  res.json({ ok: true, id: row.id, slack_ok: winsOk });
});

// ── POST /api/submit/deal ────────────────────────────────────────
router.post('/deal', async (req, res) => {
  const verifiedUserId = await extractUserId(req);
  if (!verifiedUserId) return res.status(401).json({ error: 'Unauthorized' });
  const { user_id, user_name, total_amount, received_amount, next_rank, notes, deal_date } = req.body;
  if (!user_id || !total_amount) return res.status(400).json({ error: 'חסרים שדות חובה' });
  if (verifiedUserId !== user_id) return res.status(403).json({ error: 'Forbidden' });

  const date = deal_date || new Date().toISOString().slice(0, 10);

  // 1. Save to DB
  const { data: row, error } = await db.from('deals').insert({
    user_id, user_name,
    amount:          parseFloat(total_amount),
    total_amount:    parseFloat(total_amount),
    received_amount: parseFloat(received_amount) || 0,
    next_rank:       next_rank || null,
    notes:           notes || null,
    created_at:      date + 'T12:00:00.000Z',
  }).select('id').single();

  if (error) {
    console.error('[submit/deal] DB error:', error.message);
    return res.status(500).json({ error: 'שגיאה בשמירה: ' + error.message });
  }

  // 2. Try Slack once — NO auto-retry ever for deals.
  //    If fails → slack_failed_at is set → admin sees alert → manual post button.
  const lines = [
    '🎉🏆 !!!אליפותתתתממממ',
    `\nהאגדה:  ${user_name}`,
    `\n*סה"כ סכום העסקה כולל:*\n${Number(total_amount).toLocaleString()}₪`,
    `*כסף שנכנס בפועל:*\n${received_amount ? Number(received_amount).toLocaleString() + '₪' : '0₪'}`,
    next_rank ? `*הדרגה הבאה שאני מגיע אליה:*\n${RANK_META[next_rank] || next_rank}` : null,
    notes ? `*פרטים:*\n${notes}` : null,
    date,
  ].filter(Boolean).join('\n');

  const slackOk = await safeSlackPost({
    table: 'deals', id: row.id,
    channel: 'cha-ching',
    blocks: [{ type: 'section', text: { type: 'mrkdwn', text: lines } }],
    text: `עסקה חדשה — ${user_name}`,
  });

  // If Slack failed → mark so admin sees an alert
  if (!slackOk) {
    await db.from('deals').update({ slack_failed_at: new Date().toISOString() }).eq('id', row.id);
  }

  res.json({ ok: true, id: row.id, slack_ok: slackOk });
});

// ── POST /api/submit/deal/:id/post-slack (manual admin retry) ───
router.post('/deal/:id/post-slack', requireAdmin, async (req, res) => {
  const { id } = req.params;

  const { data: deal, error } = await db.from('deals').select('*').eq('id', id).single();
  if (error || !deal) return res.status(404).json({ error: 'עסקה לא נמצאה' });

  const lines = [
    '🎉🏆 !!!אליפותתתתממממ',
    `\nהאגדה:  ${deal.user_name}`,
    `\n*סה"כ סכום העסקה כולל:*\n${Number(deal.total_amount).toLocaleString()}₪`,
    `*כסף שנכנס בפועל:*\n${deal.received_amount ? Number(deal.received_amount).toLocaleString() + '₪' : '0₪'}`,
    deal.next_rank ? `*הדרגה הבאה שאני מגיע אליה:*\n${RANK_META[deal.next_rank] || deal.next_rank}` : null,
    deal.notes ? `*פרטים:*\n${deal.notes}` : null,
    (deal.created_at || '').slice(0, 10),
  ].filter(Boolean).join('\n');

  const ok = await safeSlackPost({
    table: 'deals', id,
    channel: 'cha-ching',
    blocks: [{ type: 'section', text: { type: 'mrkdwn', text: lines } }],
    text: `עסקה חדשה — ${deal.user_name}`,
  });

  if (!ok) return res.status(500).json({ error: 'שגיאת Slack' });
  res.json({ ok: true });
});

// ── POST /api/submit/wins/:id/post-slack (manual admin retry) ───
router.post('/wins/:id/post-slack', requireAdmin, async (req, res) => {
  const { id } = req.params;

  const { data: w, error } = await db.from('sunday_wins').select('*').eq('id', id).single();
  if (error || !w) return res.status(404).json({ error: 'נצחון לא נמצא' });

  const lines = [
    `*שם*\n${w.user_name}`,
    w.win_1 ? `*הנצחון הכי משמעותי מהשבוע שעבר*\n${w.win_1}` : null,
    w.win_2 ? `*הנצחון ה-2 הכי משמעותי*\n${w.win_2}` : null,
    w.win_3 ? `*הנצחון ה-3 הכי משמעותי*\n${w.win_3}` : null,
    w.focus_next_week ? `*מה הדבר האחד הבא שאני הולך להתמקד בו בשבוע הקרוב*\n${w.focus_next_week}` : null,
    w.blocker ? `*מה הדבר האחד שחוסם אותך כרגע?*\n${w.blocker}` : null,
    `*תאריך:*\n${w.week_date || ''}`,
  ].filter(Boolean).join('\n\n');

  const ok = await safeSlackPost({
    table: 'sunday_wins', id,
    channel: SLACK_WINS_CH(),
    blocks: [{ type: 'section', text: { type: 'mrkdwn', text: lines } }],
    text: `נצחונות שבועיים — ${w.user_name}`,
  });

  if (!ok) return res.status(500).json({ error: 'שגיאת Slack' });
  res.json({ ok: true });
});

// Fields allowed in monthly_submissions to prevent mass-assignment
const MONTHLY_ALLOWED_FIELDS = [
  'month', 'year', 'month_date', 'report_month', 'submitted_at',
  'revenue', 'revenue_goal', 'deals_count',
  'total_income', 'total_new_deals', 'retainers', 'amount',
  'software_expenses', 'variable_expenses', 'paid_ads',
  'current_rank', 'achieved_next_rank',
  'business_confidence', 'sales_confidence',
  'sales_calls_set', 'sales_calls_showed', 'closings_count', 'strategy_calls',
  'leads', 'proposals', 'price_quotes_sent', 'price_quotes_approved',
  'active_clients', 'new_clients', 'retainers_count',
  'client_satisfaction', 'on_time_delivery',
  'followers', 'reach', 'posts_count', 'content_confidence', 'avg_views', 'engagement_rate',
  'biggest_win', 'main_project', 'systems_needed', 'recommendation', 'focus_next_month',
  'nps', 'program_feedback',
  'wins', 'focus', 'blocker', 'notes',
  'rank', 'next_rank', 'pending_upgrade',
  // Not accepted from students: 'status', 'reviewed_at', 'reviewer_notes' (admin review fields).
];

// Fields a student may send for a rank-upgrade request. user_id and status are always set by the server.
const UPGRADE_ALLOWED_FIELDS = [
  'first_name', 'current_rank', 'proposed_rank',
  'month_1', 'month_1_income', 'month_2', 'month_2_income', 'avg_income',
];

// ── POST /api/submit/monthly ─────────────────────────────────────
router.post('/monthly', async (req, res) => {
  const verifiedUserId = await extractUserId(req);
  if (!verifiedUserId) return res.status(401).json({ error: 'Unauthorized' });
  const { user_id, payload, existing_id, pending_upgrade } = req.body;
  if (!user_id || !payload) return res.status(400).json({ error: 'חסרים שדות חובה' });
  if (verifiedUserId !== user_id) return res.status(403).json({ error: 'Forbidden' });

  const safePayload = Object.fromEntries(
    Object.entries(payload).filter(([k]) => MONTHLY_ALLOWED_FIELDS.includes(k))
  );

  let error;
  if (existing_id) {
    // Service key bypasses RLS: the row must belong to the verified user, or nothing is updated
    let updated;
    ({ data: updated, error } = await db.from('monthly_submissions').update(safePayload)
      .eq('id', existing_id).eq('user_id', user_id).select('id'));
    if (!error && !updated?.length) return res.status(404).json({ error: 'הדיווח לא נמצא' });
  } else {
    ({ error } = await db.from('monthly_submissions').insert({ user_id, ...safePayload }));
  }

  if (error) {
    console.error('[submit/monthly] DB error:', error.message);
    return res.status(500).json({ error: 'שגיאה בשמירה: ' + error.message });
  }

  if (pending_upgrade && typeof pending_upgrade === 'object') {
    // Only the allowed fields, always for the verified user: a request can't be filed for someone else.
    const upgrade = Object.fromEntries(
      Object.entries(pending_upgrade).filter(([k]) => UPGRADE_ALLOWED_FIELDS.includes(k))
    );
    const { error: upErr } = await db.from('rank_upgrade_requests')
      .insert({ ...upgrade, user_id: verifiedUserId, status: 'pending' });
    if (upErr) console.error('[submit/monthly] rank upgrade request error:', upErr.message);
  }

  res.json({ ok: true });
});

export default router;
