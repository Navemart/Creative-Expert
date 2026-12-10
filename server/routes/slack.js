import express from 'express';
import { requireAdmin } from '../middleware/requireAdmin.js';

const router = express.Router();

// Every route here posts to or reads the Slack workspace, so all of them are admin-only
// (verified Clerk token). Students' wins/deals reach Slack through /api/submit, server-side.

const RANK_META = {
  'TRAINEE':        { emoji: '',   amount: '₪0'   },
  'CREW':           { emoji: '⚪', amount: '₪5K'  },
  'SECOND OFFICER': { emoji: '🟡', amount: '₪10K' },
  'CO-PILOT':       { emoji: '🔵', amount: '₪15K' },
  'CAPTAIN':        { emoji: '🟢', amount: '₪20K' },
  'EXPERT':         { emoji: '🟣', amount: '₪30K' },
};

router.post('/wins', requireAdmin, async (req, res) => {
  const { name, win_1, win_2, win_3, focus_next_week, blocker, date } = req.body;

  const token   = process.env.SLACK_BOT_TOKEN;
  const channel = process.env.SLACK_WINS_CHANNEL;

  if (!token || !channel) {
    return res.status(500).json({ error: 'Slack לא מוגדר' });
  }

  // בנה את ההודעה בפורמט זהה ל-Airtable
  const lines = [
    `*שם*\n${name}`,
    win_1          ? `*הנצחון הכי משמעותי מהשבוע שעבר*\n${win_1}` : null,
    win_2          ? `*הנצחון ה-2 הכי משמעותי*\n${win_2}` : null,
    win_3          ? `*הנצחון ה-3 הכי משמעותי*\n${win_3}` : null,
    focus_next_week ? `*מה הדבר האחד הבא שאני הולך להתמקד בו בשבוע הקרוב*\n${focus_next_week}` : null,
    blocker        ? `*מה הדבר האחד שחוסם אותך כרגע? מה אתה יכול לשאול אותי כדי לפתור את זה*\n${blocker}` : null,
    `*תאריך:*\n${date}`,
  ].filter(Boolean);

  const text = lines.join('\n\n');

  const blocks = [
    {
      type: 'section',
      text: { type: 'mrkdwn', text },
    },
  ];

  try {
    const response = await fetch('https://slack.com/api/chat.postMessage', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ channel, blocks, text: `נצחונות שבועיים — ${name}` }),
    });

    const data = await response.json();

    if (!data.ok) {
      console.error('Slack error:', data.error);
      return res.status(500).json({ error: data.error });
    }

    res.json({ ok: true });
  } catch (err) {
    console.error('Slack fetch error:', err);
    res.status(500).json({ error: 'שגיאה בשליחה לסלאק' });
  }
});

router.post('/deals', requireAdmin, async (req, res) => {
  const { name, total_amount, received_amount, next_rank, notes, date } = req.body;

  const token   = process.env.SLACK_BOT_TOKEN;
  const channel = 'cha-ching';

  if (!token) return res.status(500).json({ error: 'Slack לא מוגדר' });

  const rankMeta = RANK_META[next_rank] || {};
  const rankLine = next_rank
    ? `${rankMeta.emoji ? rankMeta.emoji + ' ' : ''}${next_rank}${rankMeta.amount ? ` / בחודש ${rankMeta.amount}` : ''}`
    : null;

  const lines = [
    `🎉🏆 !!!אליפותתתתממממ`,
    `\nהאגדה:  ${name}`,
    `\n*סה"כ סכום העסקה כולל:*\n${total_amount ? `${Number(total_amount).toLocaleString()}₪` : '—'}`,
    `*כסף שנכנס בפועל:*\n${received_amount ? `${Number(received_amount).toLocaleString()}₪` : '0₪'}`,
    rankLine ? `*הדרגה הבאה שאני מגיע אליה:*\n${rankLine}` : null,
    notes ? `*פרטים:*\n${notes}` : null,
    date,
  ].filter(Boolean);

  const text = lines.join('\n');

  try {
    const response = await fetch('https://slack.com/api/chat.postMessage', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({
        channel,
        text,
        unfurl_links: false,
        blocks: [
          { type: 'section', text: { type: 'mrkdwn', text } },
          { type: 'image', image_url: 'https://media2.giphy.com/media/JpG2A9P3dPHXaTYrwu/giphy.gif', alt_text: 'cha-ching!' },
        ],
      }),
    });

    const data = await response.json();
    if (!data.ok) return res.status(500).json({ error: data.error });
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: 'שגיאה בשליחה לסלאק' });
  }
});

router.post('/rank-upgrade', requireAdmin, async (req, res) => {
  const { name, current_rank, proposed_rank, avg_income } = req.body;
  const token   = process.env.SLACK_BOT_TOKEN;
  const channel = 'level-ups';

  if (!token) return res.status(500).json({ error: 'Slack לא מוגדר' });

  const newMeta = RANK_META[proposed_rank] || {};
  const oldMeta = RANK_META[current_rank]  || {};

  const text = [
    `🎉 *עליית דרגה!* 🎉`,
    `*שם התלמיד:* ${name}`,
    `*מהדרגה:* ${oldMeta.emoji ? oldMeta.emoji + ' ' : ''}${current_rank}`,
    `*לדרגה:* ${newMeta.emoji ? newMeta.emoji + ' ' : ''}*${proposed_rank}* · ${newMeta.amount || ''}`,
    `*ממוצע הכנסה שהביא לשדרוג:* ₪${Number(avg_income || 0).toLocaleString()}`,
    `מזל טוב! 🚀`,
  ].join('\n');

  try {
    const response = await fetch('https://slack.com/api/chat.postMessage', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({
        channel,
        text,
        blocks: [{ type: 'section', text: { type: 'mrkdwn', text } }],
      }),
    });
    const data = await response.json();
    if (!data.ok) return res.status(500).json({ error: data.error });
    res.json({ ok: true });
  } catch (err) {
    console.error('Slack rank-upgrade error:', err);
    res.status(500).json({ error: 'שגיאה בשליחה לסלאק' });
  }
});

// ── GET /api/slack/member-photos — returns { email: photo_url } map ──
let _photoCache = null;
let _photoCacheAt = 0;
router.get('/member-photos', requireAdmin, async (req, res) => {
  const token = process.env.SLACK_BOT_TOKEN;
  if (!token) return res.json({});
  // Cache 10 minutes
  if (_photoCache && Date.now() - _photoCacheAt < 600_000) return res.json(_photoCache);
  try {
    const r = await fetch('https://slack.com/api/users.list?limit=200', {
      headers: { Authorization: `Bearer ${token}` },
    });
    const d = await r.json();
    if (!d.ok) return res.json({});
    const map = {};
    (d.members || []).forEach(m => {
      if (m.deleted || m.is_bot) return;
      const email = m.profile?.email;
      const photo = m.profile?.image_192 || m.profile?.image_72;
      if (email && photo) map[email.toLowerCase()] = photo;
    });
    _photoCache = map;
    _photoCacheAt = Date.now();
    res.json(map);
  } catch (e) {
    console.error('[slack/member-photos]', e.message);
    res.json({});
  }
});

export default router;
