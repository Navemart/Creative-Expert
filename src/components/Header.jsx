import { useState, useEffect, useRef, useCallback } from 'react';
import { Menu, PanelLeftClose, Bell, AlertCircle, Clock, X, Wrench, User, ExternalLink, ChevronLeft, Plus, Trash2, Pencil, ToggleLeft, ToggleRight, Flame, TrendingUp, Send } from 'lucide-react';
import { NavLink } from 'react-router-dom';
import { useUser, useAuth, SignedIn, SignedOut, SignInButton, useClerk } from '@clerk/clerk-react';
import { useNavigate } from 'react-router-dom';
import { usePaymentAlerts }      from '../hooks/usePaymentAlerts.js';
import { useNpsAlerts }          from '../hooks/useNpsAlerts.js';
import { useCheckinAlerts }      from '../hooks/useCheckinAlerts.js';
import { useAttendanceAlerts }   from '../hooks/useAttendanceAlerts.js';

const ADMIN_ID = import.meta.env.VITE_ADMIN_USER_ID;

function fmtAmt(n)  { return n ? '₪' + Number(n).toLocaleString('he-IL') : ''; }
function fmtDate(d) { if (!d) return ''; return new Date(d).toLocaleDateString('he-IL', { day: 'numeric', month: 'short' }); }

// ── Alert row ──────────────────────────────────────────────────
function AlertRow({ item, type, onDismiss }) {
  const isOverdue = type === 'overdue';
  const color = isOverdue ? 'var(--st-bad)' : 'var(--st-warn)';
  const daysLabel = isOverdue
    ? `${Math.abs(item.diff)} י׳ באיחור`
    : item.diff === 0 ? 'היום!' : `${item.diff} ימים`;
  return (
    <div className="group flex items-center gap-3 px-4 py-3 transition-colors hover:bg-white/[0.03]"
      style={{ borderBottom: '1px solid rgba(255,255,255,0.04)' }}>
      <div className="h-2 w-2 rounded-full flex-none" style={{ background: color, boxShadow: isOverdue ? `0 0 6px ${color}55` : 'none' }} />
      <div className="flex-1 min-w-0">
        <div className="text-xs font-semibold truncate" style={{ color: 'rgba(255,255,255,0.88)' }}>{item.clientName}</div>
        <div className="text-[11px] truncate" style={{ color: 'rgba(255,255,255,0.38)' }}>
          {item.label}{item.amount ? ` · ${fmtAmt(item.amount)}` : ''}{' · '}{fmtDate(item.due)}
        </div>
      </div>
      <div className="text-[11px] font-bold flex-none" style={{ color, minWidth: 52 }}>{daysLabel}</div>
      <button onClick={e => { e.stopPropagation(); onDismiss(item); }}
        className="flex-none rounded-full p-1 transition-all"
        style={{ color: 'rgba(255,255,255,0.2)' }}
        onMouseEnter={e => { e.currentTarget.style.color='rgba(255,255,255,0.7)'; e.currentTarget.style.background='rgba(255,255,255,0.08)'; }}
        onMouseLeave={e => { e.currentTarget.style.color='rgba(255,255,255,0.2)'; e.currentTarget.style.background='transparent'; }}>
        <X size={13} />
      </button>
    </div>
  );
}

// ── NPS alert row ──────────────────────────────────────────────
function NpsAlertRow({ item, onDismiss }) {
  return (
    <div className="group flex items-center gap-3 px-4 py-3 transition-colors hover:bg-white/[0.03]"
      style={{ borderBottom: '1px solid rgba(255,255,255,0.04)' }}>
      <div className="h-2 w-2 rounded-full flex-none" style={{ background: 'var(--st-bad)', boxShadow: '0 0 6px rgba(239,79,64,0.33)' }} />
      <div className="flex-1 min-w-0">
        <div className="text-xs font-semibold truncate" style={{ color: 'rgba(255,255,255,0.88)' }}>{item.name}</div>
        <div className="text-[11px]" style={{ color: 'rgba(255,255,255,0.38)' }}>NPS {item.nps}/10 · {item.month}</div>
      </div>
      <span className="text-[11px] font-bold flex-none rounded-md px-2 py-0.5"
        style={{ background: 'rgba(239,79,64,0.18)', color: 'var(--st-bad)', border: '1px solid rgba(239,79,64,0.35)' }}>
        ⚠️ {item.nps}
      </span>
      <button onClick={e => { e.stopPropagation(); onDismiss(item.id); }}
        className="flex-none rounded-full p-1 transition-all"
        style={{ color: 'rgba(255,255,255,0.2)' }}
        onMouseEnter={e => { e.currentTarget.style.color='rgba(255,255,255,0.7)'; e.currentTarget.style.background='rgba(255,255,255,0.08)'; }}
        onMouseLeave={e => { e.currentTarget.style.color='rgba(255,255,255,0.2)'; e.currentTarget.style.background='transparent'; }}>
        <X size={13} />
      </button>
    </div>
  );
}

// ── Rank upgrade row ──────────────────────────────────────────
const RANK_COLORS = {
  'TRAINEE': '#9ca3af', 'CREW': 'var(--st-warn)', 'SECOND OFFICER': '#eab308',
  'CO-PILOT': 'var(--st-good)', 'CAPTAIN': '#06b6d4', 'EXPERT': '#a855f7',
};
function fmtK(n) { const v = Number(n); if (!v) return '—'; return v >= 1000 ? `₪${Math.round(v/1000)}K` : '₪'+Math.round(v).toLocaleString('he-IL'); }

function RankUpgradeRow({ item, onApprove, onReject }) {
  const [loading, setLoading] = useState(false);
  const fromColor = RANK_COLORS[item.current_rank]  || '#9ca3af';
  const toColor   = RANK_COLORS[item.proposed_rank] || '#a855f7';

  async function handle(action) {
    setLoading(true);
    await action();
    setLoading(false);
  }

  return (
    <div style={{ padding: '12px 16px', borderBottom: '1px solid rgba(255,255,255,0.04)' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 8 }}>
        <div style={{ width: 30, height: 30, borderRadius: '50%', overflow: 'hidden', flexShrink: 0, background: 'rgba(255,255,255,0.07)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '0.875rem', fontWeight: 700, color: 'rgba(255,255,255,0.3)' }}>
          {item.image_url ? <img src={item.image_url} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} /> : (item.first_name || '?')[0].toUpperCase()}
        </div>
        <div style={{ flex: 1, minWidth: 0 }}>
          <p style={{ margin: 0, fontSize: '0.875rem', fontWeight: 700, color: 'rgba(255,255,255,0.88)' }}>{item.first_name}</p>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 2 }}>
            <span style={{ fontSize: '0.625rem', fontWeight: 700, color: fromColor }}>{item.current_rank}</span>
            <span style={{ fontSize: '0.625rem', color: 'rgba(255,255,255,0.3)' }}>→</span>
            <span style={{ fontSize: '0.625rem', fontWeight: 700, color: toColor }}>{item.proposed_rank}</span>
          </div>
        </div>
      </div>
      <div style={{ display: 'flex', gap: 8, fontSize: '0.75rem', color: 'rgba(255,255,255,0.4)', marginBottom: 10 }}>
        <span>{fmtK(item.month_1_income)}</span>
        <span>·</span>
        <span>{fmtK(item.month_2_income)}</span>
        <span style={{ marginRight: 'auto', color: 'var(--st-good)', fontWeight: 700 }}>ממוצע {fmtK(item.avg_income)}</span>
      </div>
      <div style={{ display: 'flex', gap: 8 }}>
        <button onClick={() => handle(onReject)} disabled={loading}
          style={{ flex: 1, padding: '6px 0', borderRadius: 8, border: '1px solid rgba(255,255,255,0.12)', background: 'transparent', color: 'rgba(255,255,255,0.5)', fontSize: '0.75rem', fontWeight: 600, cursor: 'pointer' }}>
          דחה
        </button>
        <button onClick={() => handle(onApprove)} disabled={loading}
          style={{ flex: 2, padding: '6px 0', borderRadius: 8, border: 'none', background: toColor, color: 'var(--navy)', fontSize: '0.75rem', fontWeight: 700, cursor: 'pointer' }}>
          {loading ? '...' : `✓ אשר — ${item.proposed_rank}`}
        </button>
      </div>
    </div>
  );
}

// ── Slack failure row ─────────────────────────────────────────
function SlackFailureRow({ item, onPost }) {
  const [loading, setLoading] = useState(false);
  const [done,    setDone]    = useState(false);

  async function handlePost() {
    setLoading(true);
    const type = item.type === 'deal' ? 'deal' : 'wins';
    try {
      const res = await fetch(`/api/submit/${type}/${item.id}/post-slack`, { method: 'POST' });
      if (res.ok) { setDone(true); onPost(item.id, item.type); }
    } catch {}
    setLoading(false);
  }

  const label = item.type === 'deal'
    ? `עסקה — ${item.user_name} · ${item.total_amount ? '₪' + Number(item.total_amount).toLocaleString('he-IL') : ''}`
    : `נצחונות — ${item.user_name}`;

  if (done) return null;
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '10px 16px', borderBottom: '1px solid rgba(255,255,255,0.04)' }}>
      <div style={{ width: 8, height: 8, borderRadius: '50%', flexShrink: 0, background: 'var(--st-warn)', boxShadow: '0 0 6px rgba(255,146,39,0.33)' }} />
      <div style={{ flex: 1, minWidth: 0 }}>
        <p style={{ margin: 0, fontSize: '0.875rem', fontWeight: 600, color: 'rgba(255,255,255,0.85)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{label}</p>
        <p style={{ margin: '2px 0 0', fontSize: '0.75rem', color: 'rgba(255,255,255,0.35)' }}>לא פורסם בסלאק</p>
      </div>
      <button onClick={handlePost} disabled={loading}
        style={{ display: 'flex', alignItems: 'center', gap: 5, padding: '5px 11px', borderRadius: 8, border: 'none', background: 'var(--st-warn)', color: 'var(--white)', fontSize: '0.75rem', fontWeight: 700, cursor: loading ? 'not-allowed' : 'pointer', flexShrink: 0, opacity: loading ? 0.6 : 1 }}>
        <Send size={12} />
        {loading ? '...' : 'שלח'}
      </button>
    </div>
  );
}

// ── Attendance alert row ──────────────────────────────────────
function AttendanceAlertRow({ item, onDismiss }) {
  const navigate = useNavigate();
  const fmtDate = d => d ? new Date(d).toLocaleDateString('he-IL', { day: 'numeric', month: 'short' }) : '';
  return (
    <div style={{ display: 'flex', alignItems: 'center', borderBottom: '1px solid rgba(255,255,255,0.04)' }}>
      <button
        onClick={() => navigate(`/admin/students/${item.id}`)}
        style={{ flex: 1, display: 'flex', alignItems: 'center', gap: 10, padding: '10px 16px', background: 'none', border: 'none', cursor: 'pointer', textAlign: 'right' }}
        onMouseEnter={e => { e.currentTarget.style.background = 'rgba(255,255,255,0.03)'; }}
        onMouseLeave={e => { e.currentTarget.style.background = 'none'; }}
      >
        <div style={{ width: 30, height: 30, borderRadius: '50%', overflow: 'hidden', flexShrink: 0, background: 'rgba(255,255,255,0.07)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '0.875rem', fontWeight: 700, color: 'rgba(255,255,255,0.3)' }}>
          {item.image_url
            ? <img src={item.image_url} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
            : (item.name || '?')[0].toUpperCase()}
        </div>
        <div style={{ flex: 1, minWidth: 0, textAlign: 'right' }}>
          <p style={{ margin: 0, fontSize: '0.875rem', fontWeight: 600, color: 'rgba(255,255,255,0.85)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{item.name}</p>
          <p style={{ margin: '2px 0 0', fontSize: '0.75rem', color: 'var(--st-bad)' }}>
            לא הגיע ל-3 פגישות ברצף {item.missed_since ? `· מ-${fmtDate(item.missed_since)}` : ''}
          </p>
        </div>
      </button>
      <button onClick={e => { e.stopPropagation(); onDismiss('attendance', item.id); }}
        className="flex-none rounded-full p-1 ml-2 mr-3 transition-all"
        style={{ color: 'rgba(255,255,255,0.2)' }}
        onMouseEnter={e => { e.currentTarget.style.color='rgba(255,255,255,0.7)'; e.currentTarget.style.background='rgba(255,255,255,0.08)'; }}
        onMouseLeave={e => { e.currentTarget.style.color='rgba(255,255,255,0.2)'; e.currentTarget.style.background='transparent'; }}>
        <X size={13} />
      </button>
    </div>
  );
}

// ── Notification panel ─────────────────────────────────────────
function CheckinAlertRow({ student, onDismiss }) {
  const navigate = useNavigate();
  const isOverdue = student.column === 'overdue';
  return (
    <div style={{ display: 'flex', alignItems: 'center', borderBottom: '1px solid rgba(255,255,255,0.04)' }}>
      <button onClick={() => navigate('/admin/checkins')}
        style={{ flex: 1, display: 'flex', alignItems: 'center', gap: 10, padding: '10px 16px', background: 'none', border: 'none', cursor: 'pointer', textAlign: 'right' }}
        onMouseEnter={e => { e.currentTarget.style.background = 'rgba(255,255,255,0.03)'; }}
        onMouseLeave={e => { e.currentTarget.style.background = 'none'; }}
      >
        <div style={{ width: 30, height: 30, borderRadius: '50%', overflow: 'hidden', flexShrink: 0, background: 'rgba(255,255,255,0.07)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '0.875rem', fontWeight: 700, color: 'rgba(255,255,255,0.3)' }}>
          {student.image_url
            ? <img src={student.image_url} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
            : (student.name || '?')[0].toUpperCase()}
        </div>
        <div style={{ flex: 1, minWidth: 0, textAlign: 'right' }}>
          <p style={{ margin: 0, fontSize: '0.875rem', fontWeight: 600, color: 'rgba(255,255,255,0.85)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{student.name}</p>
          <p style={{ margin: '2px 0 0', fontSize: '0.75rem', color: isOverdue ? 'var(--st-bad)' : 'var(--st-warn)' }}>
            {isOverdue
              ? student.days_since ? `פנייה לפני ${student.days_since} ימים` : 'מעולם לא נפנה'
              : 'צ׳קאין בקרוב'}
          </p>
        </div>
        {student.phase && (
          <span style={{ fontSize: '0.625rem', fontWeight: 600, padding: '2px 7px', borderRadius: 8, background: 'rgba(253,211,36,0.1)', color: 'rgba(253,211,36,0.6)', flexShrink: 0 }}>{student.phase}</span>
        )}
      </button>
      <button onClick={e => { e.stopPropagation(); onDismiss('checkin', student.id); }}
        className="flex-none rounded-full p-1 ml-2 mr-3 transition-all"
        style={{ color: 'rgba(255,255,255,0.2)' }}
        onMouseEnter={e => { e.currentTarget.style.color='rgba(255,255,255,0.7)'; e.currentTarget.style.background='rgba(255,255,255,0.08)'; }}
        onMouseLeave={e => { e.currentTarget.style.color='rgba(255,255,255,0.2)'; e.currentTarget.style.background='transparent'; }}>
        <X size={13} />
      </button>
    </div>
  );
}

const DISMISSED_KEY = 'notif_dismissed_v1';
function loadDismissed() {
  try { return new Set(JSON.parse(localStorage.getItem(DISMISSED_KEY)) || []); } catch { return new Set(); }
}

function NotificationPanel({ upcoming, overdue, onDismiss, onDismissLocal, npsAlerts, dismissNps, checkinOverdue, checkinUpcoming, rankUpgrades, onApproveRank, onRejectRank, attendanceAlerts, slackFailures, onSlackPosted }) {
  const payTotal = upcoming.length + overdue.length;
  const slackTotal = (slackFailures?.deals?.length || 0) + (slackFailures?.wins?.length || 0);
  const total    = payTotal + npsAlerts.length + checkinOverdue.length + checkinUpcoming.length + rankUpgrades.length + attendanceAlerts.length + slackTotal;
  return (
    <div className="fixed inset-x-2 sm:inset-x-auto sm:absolute sm:left-0 top-16 sm:top-full sm:mt-2 z-50 overflow-hidden rounded"
      style={{ width: 340, maxWidth: 'calc(100vw - 1rem)', background: 'var(--navy-light)', border: '1px solid var(--line-strong)', boxShadow: '0 24px 48px -28px rgba(0,0,0,0.55)' }}>
      <div className="flex items-center justify-between px-4 py-3" style={{ borderBottom: '1px solid rgba(255,255,255,0.08)' }}>
        <span className="text-base font-bold text-white">התראות</span>
        <span className="text-xs" style={{ color: 'rgba(255,255,255,0.3)' }}>{total === 0 ? 'הכל תקין ✓' : `${total} התראות`}</span>
      </div>
      {total === 0 ? (
        <div className="flex flex-col items-center gap-2 py-10">
          <span style={{ fontSize: '2.5rem' }}>🎉</span>
          <span className="text-base" style={{ color: 'rgba(255,255,255,0.32)' }}>אין התראות פתוחות</span>
        </div>
      ) : (
        <div className="panel-scroll-capped" style={{ maxHeight: 420, overflowY: 'auto' }}>
          {/* שגיאות סלאק */}
          {slackTotal > 0 && (
            <>
              <div className="flex items-center gap-1.5 px-4 py-2 text-[11px] font-bold uppercase tracking-widest"
                style={{ background: 'rgba(255,146,39,0.08)', color: 'var(--st-warn)' }}>
                <AlertCircle size={11} /> שגיאות סלאק — {slackTotal}
              </div>
              {[...(slackFailures.deals || []), ...(slackFailures.wins || [])].map(item => (
                <SlackFailureRow key={`${item.type}-${item.id}`} item={item} onPost={onSlackPosted} />
              ))}
            </>
          )}
          {/* היעדרויות ברצף */}
          {attendanceAlerts.length > 0 && (
            <>
              <div className="flex items-center gap-1.5 px-4 py-2 text-[11px] font-bold uppercase tracking-widest"
                style={{ background: 'rgba(239,79,64,0.07)', color: 'var(--st-bad)' }}>
                <AlertCircle size={11} /> היעדרויות ברצף — {attendanceAlerts.length}
              </div>
              {attendanceAlerts.map(item => <AttendanceAlertRow key={item.id} item={item} onDismiss={onDismissLocal} />)}
            </>
          )}
          {/* עליות דרגה ממתינות */}
          {rankUpgrades.length > 0 && (
            <>
              <div className="flex items-center gap-1.5 px-4 py-2 text-[11px] font-bold uppercase tracking-widest"
                style={{ background: 'rgba(168,85,247,0.08)', color: '#a855f7' }}>
                <TrendingUp size={11} /> עליית דרגה — לאישור — {rankUpgrades.length}
              </div>
              {rankUpgrades.map(item => (
                <RankUpgradeRow key={item.id} item={item}
                  onApprove={() => onApproveRank(item.id)}
                  onReject={() => onRejectRank(item.id)} />
              ))}
            </>
          )}
          {/* צ'קאינס באיחור */}
          {checkinOverdue.length > 0 && (
            <>
              <div className="flex items-center gap-1.5 px-4 py-2 text-[11px] font-bold uppercase tracking-widest"
                style={{ background: 'rgba(239,79,64,0.07)', color: 'var(--st-bad)' }}>
                <AlertCircle size={11} /> צ׳קאין באיחור — {checkinOverdue.length}
              </div>
              {checkinOverdue.map(s => <CheckinAlertRow key={s.id} student={s} onDismiss={onDismissLocal} />)}
            </>
          )}
          {/* צ'קאינס בקרוב */}
          {checkinUpcoming.length > 0 && (
            <>
              <div className="flex items-center gap-1.5 px-4 py-2 text-[11px] font-bold uppercase tracking-widest"
                style={{ background: 'rgba(253,211,36,0.06)', color: 'var(--yellow)' }}>
                <Clock size={11} /> צ׳קאין בקרוב — {checkinUpcoming.length}
              </div>
              {checkinUpcoming.map(s => <CheckinAlertRow key={s.id} student={s} onDismiss={onDismissLocal} />)}
            </>
          )}
          {/* NPS נמוך */}
          {npsAlerts.length > 0 && (
            <>
              <div className="flex items-center gap-1.5 px-4 py-2 text-[11px] font-bold uppercase tracking-widest"
                style={{ background: 'rgba(239,79,64,0.07)', color: 'var(--st-bad)' }}>
                <AlertCircle size={11} /> NPS נמוך — {npsAlerts.length}
              </div>
              {npsAlerts.map(item => <NpsAlertRow key={item.id} item={item} onDismiss={dismissNps} />)}
            </>
          )}
          {/* תשלומים באיחור */}
          {overdue.length > 0 && (
            <>
              <div className="flex items-center gap-1.5 px-4 py-2 text-[11px] font-bold uppercase tracking-widest"
                style={{ background: 'rgba(239,79,64,0.07)', color: 'var(--st-bad)' }}>
                <AlertCircle size={11} /> תשלומים באיחור — {overdue.length}
              </div>
              {overdue.map((item, i) => <AlertRow key={i} item={item} type="overdue" onDismiss={onDismiss} />)}
            </>
          )}
          {/* קרוב לפירעון */}
          {upcoming.length > 0 && (
            <>
              <div className="flex items-center gap-1.5 px-4 py-2 text-[11px] font-bold uppercase tracking-widest"
                style={{ background: 'rgba(255,146,39,0.07)', color: 'var(--st-warn)' }}>
                <Clock size={11} /> קרוב לפירעון — {upcoming.length}
              </div>
              {upcoming.map((item, i) => <AlertRow key={i} item={item} type="upcoming" onDismiss={onDismiss} />)}
            </>
          )}
        </div>
      )}
      {total > 0 && (
        <div className="px-4 py-2.5 text-center text-[11px]"
          style={{ borderTop: '1px solid rgba(255,255,255,0.06)', color: 'rgba(255,255,255,0.2)' }}>
          ✕ לחיצה על X מסמנת כטופל
        </div>
      )}
    </div>
  );
}

// ── Tools config (localStorage) ───────────────────────────────
const TOOLS_DEFAULT = [
  { id:1, label:'מחשבון תמחור', icon:'🧮', href:'/pricing-calculator', internal:true,  enabled:true },
  { id:2, label:'ספריית תכנים', icon:'📚', href:'/content-library',    internal:true,  enabled:true },
  { id:4, label:'תמלול ריילס', icon:'🎙️', href:'/transcriptions',     internal:true,  enabled:true },
];
const TOOLS_KEY = 'header_tools_config';
function loadTools() {
  try { return JSON.parse(localStorage.getItem(TOOLS_KEY)) || TOOLS_DEFAULT; }
  catch { return TOOLS_DEFAULT; }
}
function saveTools(t) { localStorage.setItem(TOOLS_KEY, JSON.stringify(t)); }

// ── Daily Standard ─────────────────────────────────────────────
const DAILY_ITEMS = [
  { id: 'steps',   emoji: '🧠', label: '10,000 צעדים' },
  { id: 'reading', emoji: '📚', label: '10 עמודים בספר' },
  { id: 'soul',    emoji: '🧘', label: '20 דק׳ לנפש' },
  { id: 'goals',   emoji: '🎯', label: 'מטרות — 3 פעמים' },
  { id: 'content', emoji: '📲', label: '100 דק׳ תוכן' },
  { id: 'outreach',emoji: '🤝', label: '30 דק׳ פניות יזומות' },
];

function todayKey() { return 'daily_' + new Date().toISOString().slice(0, 10); }

function loadDaily() {
  try {
    const raw = localStorage.getItem(todayKey());
    return raw ? JSON.parse(raw) : {};
  } catch { return {}; }
}

function loadStreak() {
  try { return JSON.parse(localStorage.getItem('daily_streak') || '{"count":0,"last":""}'); }
  catch { return { count: 0, last: '' }; }
}

const LEVELS = [
  { v: 1, label: 'מעט',   dot: 'var(--st-warn)' },
  { v: 2, label: 'חלקי',  dot: 'var(--yellow)' },
  { v: 3, label: 'מושלם', dot: 'var(--st-good)' },
];

function DailyPanel({ onClose }) {
  const [scores, setScores] = useState(loadDaily);
  const [streak, setStreak] = useState(loadStreak);

  const totalScore  = DAILY_ITEMS.reduce((s, i) => s + (scores[i.id] || 0), 0);
  const maxScore    = DAILY_ITEMS.length * 3;
  const pct         = Math.round((totalScore / maxScore) * 100);
  const allDone     = DAILY_ITEMS.every(i => (scores[i.id] || 0) > 0);
  const allPerfect  = DAILY_ITEMS.every(i => scores[i.id] === 3);
  const barColor    = pct >= 100 ? 'var(--st-good)' : pct >= 60 ? 'var(--yellow)' : 'var(--st-warn)';

  return (
    <div className="fixed inset-x-2 sm:inset-x-auto sm:absolute sm:left-0 top-16 sm:top-full sm:mt-2 z-50 rounded overflow-hidden" dir="rtl"
      style={{ width: 270, maxWidth: 'calc(100vw - 1rem)', background: 'var(--navy-light)', border: '1px solid var(--line-strong)', boxShadow: '0 24px 48px -28px rgba(0,0,0,0.55)' }}>

      {/* Header */}
      <div className="flex items-center justify-between px-4 py-3" style={{ borderBottom: '1px solid rgba(255,255,255,0.08)' }}>
        <div className="flex items-center gap-2">
          <p className="text-xs font-bold uppercase tracking-widest" style={{ color: 'rgba(255,255,255,0.35)' }}>סטנדרט יומי</p>
          {streak.count > 0 && (
            <span className="flex items-center gap-0.5 text-[11px] font-bold" style={{ color: 'var(--yellow)' }}>
              <Flame size={11} /> {streak.count}
            </span>
          )}
        </div>
        <span className="text-[11px] font-bold tabular-nums" style={{ color: pct === 0 ? 'rgba(255,255,255,0.2)' : barColor }}>
          {pct}%
        </span>
      </div>

      {/* Progress bar */}
      <div className="h-0.5 w-full" style={{ background: 'rgba(255,255,255,0.06)' }}>
        <div className="h-full transition-all duration-300" style={{ width: `${pct}%`, background: barColor }} />
      </div>

      {/* Legend */}
      <div className="flex items-center gap-3 px-4 pt-2.5 pb-1">
        {LEVELS.map(l => (
          <span key={l.v} className="flex items-center gap-1 text-[11px]" style={{ color: 'rgba(255,255,255,0.3)' }}>
            <span className="h-2 w-2 rounded-full flex-none" style={{ background: l.dot }} />
            {l.label}
          </span>
        ))}
      </div>

      {/* Items */}
      <div className="py-1">
        {DAILY_ITEMS.map(item => {
          const v = scores[item.id] || 0;
          return (
            <div key={item.id} className="flex items-center gap-2 px-4 py-2">
              <span className="flex-1 text-base" style={{ color: v > 0 ? 'rgba(255,255,255,0.8)' : 'rgba(255,255,255,0.45)' }}>
                {item.emoji} {item.label}
              </span>
              <div className="flex gap-1.5 flex-none">
                {LEVELS.map(l => (
                  <button key={l.v} onClick={() => setScores(prev => {
                    const next = { ...prev, [item.id]: prev[item.id] === l.v ? 0 : l.v };
                    localStorage.setItem(todayKey(), JSON.stringify(next));
                    const allDone = DAILY_ITEMS.every(i => (next[i.id] || 0) > 0);
                    const today = new Date().toISOString().slice(0, 10);
                    if (allDone && streak.last !== today) {
                      const yesterday = new Date(Date.now() - 86400000).toISOString().slice(0, 10);
                      const newStreak = { count: streak.last === yesterday ? streak.count + 1 : 1, last: today };
                      setStreak(newStreak);
                      localStorage.setItem('daily_streak', JSON.stringify(newStreak));
                    }
                    return next;
                  })}
                    className="h-3 w-3 rounded-full transition-all hover:scale-125"
                    style={{
                      background: v >= l.v ? l.dot : 'rgba(255,255,255,0.1)',
                      boxShadow: v === l.v && l.v === 3 ? '0 0 6px rgba(99,204,89,0.53)' : 'none',
                    }}
                  />
                ))}
              </div>
            </div>
          );
        })}
      </div>

      {/* Footer */}
      {allDone && (
        <div className="px-4 py-2.5 text-center text-xs font-semibold" style={{ borderTop: '1px solid rgba(255,255,255,0.06)', color: allPerfect ? 'var(--st-good)' : 'var(--yellow)' }}>
          {allPerfect ? '🔥 יום מושלם!' : '✅ סיימת את הסטנדרט היומי'}
        </div>
      )}
    </div>
  );
}

function ToolsPanel({ onClose, isAdmin }) {
  const [tools,      setTools]      = useState(loadTools);
  const [editingId,  setEditingId]  = useState(null);
  const [editMode,   setEditMode]   = useState(false);
  const [draft,      setDraft]      = useState({});
  const [addingNew,  setAddingNew]  = useState(false);
  const [newItem,    setNewItem]    = useState({ label:'', icon:'🔗', href:'', internal:false });

  function persist(updated) { setTools(updated); saveTools(updated); }
  function toggle(id)       { persist(tools.map(t => t.id===id ? {...t, enabled:!t.enabled} : t)); }
  function remove(id)       { persist(tools.filter(t => t.id!==id)); }
  function startEdit(t)     { setEditingId(t.id); setDraft({label:t.label,icon:t.icon,href:t.href}); }
  function saveEdit(id)     { persist(tools.map(t => t.id===id ? {...t,...draft} : t)); setEditingId(null); }
  function addTool()        {
    if (!newItem.label.trim() || !newItem.href.trim()) return;
    persist([...tools, { ...newItem, id: Date.now(), enabled: true }]);
    setNewItem({ label:'', icon:'🔗', href:'', internal:false }); setAddingNew(false);
  }

  const visible = editMode ? tools : tools.filter(t => t.enabled);
  const inp = { background:'rgba(255,255,255,0.08)', border:'1px solid rgba(253,211,36,0.4)', borderRadius:8, padding:'3px 8px', fontSize:'0.75rem', color:'white', outline:'none', fontFamily:'inherit', width:'100%' };

  return (
    <div className="fixed inset-x-2 sm:inset-x-auto sm:absolute sm:left-0 top-16 sm:top-full sm:mt-2 z-50 rounded overflow-hidden"
      style={{ width: 280, maxWidth: 'calc(100vw - 1rem)', background: 'var(--navy-light)', border: '1px solid var(--line-strong)', boxShadow: '0 24px 48px -28px rgba(0,0,0,0.55)' }}>

      {/* Header */}
      <div className="flex items-center justify-between px-4 py-3" style={{ borderBottom:'1px solid rgba(255,255,255,0.08)' }}>
        <p className="text-xs font-bold uppercase tracking-widest" style={{ color:'rgba(255,255,255,0.35)' }}>כלי עבודה</p>
        {isAdmin && (
          <button onClick={() => setEditMode(e => !e)}
            className="flex items-center gap-1 text-[11px] font-semibold rounded-md px-2 py-0.5 transition hover:bg-white/10"
            style={{ color: editMode ? 'var(--yellow)' : 'rgba(255,255,255,0.4)', border:`1px solid ${editMode?'rgba(253,211,36,0.3)':'rgba(255,255,255,0.1)'}` }}>
            <Pencil size={10} /> {editMode ? 'סיום' : 'ערוך'}
          </button>
        )}
      </div>

      {/* Tools list */}
      <div className="py-1">
        {visible.map(t => (
          <div key={t.id} className="flex items-center gap-2 px-3 py-2 group hover:bg-white/04 transition-colors">
            {editMode && (
              <button onClick={() => toggle(t.id)} style={{ color: t.enabled?'var(--yellow)':'rgba(255,255,255,0.25)', flexShrink:0, background:'none', border:'none', cursor:'pointer', display:'flex', padding:0 }}>
                {t.enabled ? <ToggleRight size={18}/> : <ToggleLeft size={18}/>}
              </button>
            )}

            {editingId === t.id ? (
              <div className="flex-1 space-y-1.5 py-0.5">
                <div className="flex gap-1.5">
                  <input value={draft.icon} onChange={e=>setDraft(d=>({...d,icon:e.target.value}))} style={{...inp,width:36}} />
                  <input value={draft.label} onChange={e=>setDraft(d=>({...d,label:e.target.value}))} placeholder="שם" style={inp} />
                </div>
                <input value={draft.href} onChange={e=>setDraft(d=>({...d,href:e.target.value}))} placeholder="קישור או /נתיב" style={inp} dir="ltr" />
                <div className="flex gap-1.5 justify-end">
                  <button onClick={()=>setEditingId(null)} style={{background:'none',border:'none',cursor:'pointer',color:'rgba(255,255,255,0.3)',fontSize:'0.6875rem'}}>ביטול</button>
                  <button onClick={()=>saveEdit(t.id)} style={{background:'var(--yellow)',border:'none',borderRadius:8,cursor:'pointer',color:'var(--navy)',fontSize:'0.6875rem',fontWeight:700,padding:'2px 10px'}}>שמור</button>
                </div>
              </div>
            ) : (
              <>
                {t.internal ? (
                  <NavLink to={t.href} onClick={onClose}
                    className="flex items-center gap-2.5 flex-1 text-base"
                    style={{ color: t.enabled?'rgba(255,255,255,0.85)':'rgba(255,255,255,0.3)', textDecoration:'none' }}>
                    <span style={{fontSize:'0.9375rem'}}>{t.icon}</span>
                    <span>{t.label}</span>
                    {!editMode && <ChevronLeft size={12} className="mr-auto opacity-25"/>}
                  </NavLink>
                ) : (
                  <a href={t.href} target="_blank" rel="noopener noreferrer" onClick={onClose}
                    className="flex items-center gap-2.5 flex-1 text-base"
                    style={{ color: t.enabled?'rgba(255,255,255,0.85)':'rgba(255,255,255,0.3)', textDecoration:'none' }}>
                    <span style={{fontSize:'0.9375rem'}}>{t.icon}</span>
                    <span>{t.label}</span>
                    {!editMode && <ExternalLink size={11} className="mr-auto opacity-25"/>}
                  </a>
                )}

                {editMode && (
                  <div className="flex gap-1 flex-shrink-0">
                    <button onClick={()=>startEdit(t)} style={{background:'none',border:'none',cursor:'pointer',color:'rgba(255,255,255,0.3)',display:'flex',padding:2}} title="ערוך">
                      <Pencil size={11}/>
                    </button>
                    <button onClick={()=>remove(t.id)} style={{background:'none',border:'none',cursor:'pointer',color:'rgba(252,165,165,0.5)',display:'flex',padding:2}} title="מחק">
                      <Trash2 size={11}/>
                    </button>
                  </div>
                )}
              </>
            )}
          </div>
        ))}

        {/* Add new — admin edit mode */}
        {editMode && isAdmin && (
          addingNew ? (
            <div className="px-3 py-2 space-y-1.5" style={{ borderTop:'1px solid rgba(255,255,255,0.06)' }}>
              <div className="flex gap-1.5">
                <input value={newItem.icon} onChange={e=>setNewItem(n=>({...n,icon:e.target.value}))} style={{...inp,width:36}} />
                <input value={newItem.label} onChange={e=>setNewItem(n=>({...n,label:e.target.value}))} placeholder="שם הכלי" style={inp} />
              </div>
              <input value={newItem.href} onChange={e=>setNewItem(n=>({...n,href:e.target.value}))} placeholder="https://... או /נתיב" style={inp} dir="ltr" />
              <div className="flex gap-1.5 justify-end">
                <button onClick={()=>setAddingNew(false)} style={{background:'none',border:'none',cursor:'pointer',color:'rgba(255,255,255,0.3)',fontSize:'0.6875rem'}}>ביטול</button>
                <button onClick={addTool} style={{background:'var(--yellow)',border:'none',borderRadius:8,cursor:'pointer',color:'var(--navy)',fontSize:'0.6875rem',fontWeight:700,padding:'2px 10px'}}>הוסף</button>
              </div>
            </div>
          ) : (
            <button onClick={()=>setAddingNew(true)}
              className="flex items-center gap-2 w-full px-3 py-2.5 text-xs transition hover:bg-white/05"
              style={{ color:'rgba(255,255,255,0.35)', borderTop:'1px solid rgba(255,255,255,0.06)' }}>
              <Plus size={13}/> הוסף כלי
            </button>
          )
        )}
      </div>
    </div>
  );
}

// ── Profile avatar ─────────────────────────────────────────────
function ProfileAvatar() {
  const { user } = useUser();
  const navigate = useNavigate();
  const initial = (user?.firstName || user?.primaryEmailAddress?.emailAddress || '?')[0].toUpperCase();
  const photo   = user?.imageUrl;
  const firstName = user?.firstName || '';
  return (
    <button onClick={() => navigate('/settings')} title="פרופיל"
      className="flex items-center gap-2 rounded px-2.5 py-1.5 transition hover:bg-white/[0.06]"
      style={{ border: '1px solid rgba(255,255,255,0.1)' }}>
      <div className="flex-none rounded-full overflow-hidden" style={{ width: 26, height: 26 }}>
        {photo
          ? <img src={photo} alt="avatar" style={{ width: 26, height: 26, objectFit: 'cover' }} />
          : <div className="w-full h-full flex items-center justify-center text-xs font-bold"
              style={{ background: 'rgba(253,211,36,0.2)', color: 'var(--yellow)' }}>{initial}</div>
        }
      </div>
      {firstName && <span className="header-profile-name text-base font-medium" style={{ color: 'rgba(255,255,255,0.75)' }}>{firstName}</span>}
    </button>
  );
}

// ── Header ─────────────────────────────────────────────────────
export default function Header({ onOpenMobile }) {
  const { user } = useUser();
  const { getToken } = useAuth();
  const isAdmin = user?.id === ADMIN_ID;
  const [bellOpen,    setBellOpen]    = useState(false);
  const [toolsOpen,   setToolsOpen]   = useState(false);
  const [dailyOpen,   setDailyOpen]   = useState(false);
  const [moduleTitle, setModuleTitle] = useState('');

  useEffect(() => {
    const handler = (e) => setModuleTitle(e.detail || '');
    window.addEventListener('module-title-change', handler);
    return () => window.removeEventListener('module-title-change', handler);
  }, []);
  const bellRef  = useRef(null);
  const toolsRef = useRef(null);
  const dailyRef = useRef(null);

  const { upcoming, overdue, total: payTotal, dismiss, reload } = usePaymentAlerts();
  const { npsAlerts, dismissNps, npsTotal } = useNpsAlerts();
  const { checkinOverdue: allCheckinOverdue, checkinUpcoming: allCheckinUpcoming, reloadCheckins } = useCheckinAlerts();
  const { alerts: allAttendanceAlerts, reload: reloadAttendance } = useAttendanceAlerts();

  // Dismissed check-in / attendance alerts live here so the bell count and the panel always match
  const [dismissed, setDismissed] = useState(loadDismissed);
  function dismissLocal(type, id) {
    setDismissed(prev => {
      const next = new Set(prev);
      next.add(`${type}:${id}`);
      try { localStorage.setItem(DISMISSED_KEY, JSON.stringify([...next])); } catch {}
      return next;
    });
  }
  const checkinOverdue   = allCheckinOverdue.filter(s => !dismissed.has(`checkin:${s.id}`));
  const checkinUpcoming  = allCheckinUpcoming.filter(s => !dismissed.has(`checkin:${s.id}`));
  const attendanceAlerts = allAttendanceAlerts.filter(s => !dismissed.has(`attendance:${s.id}`));

  const [rankUpgrades,   setRankUpgrades]   = useState([]);
  const [slackFailures,  setSlackFailures]  = useState({ deals: [], wins: [] });

  const reloadRankUpgrades = useCallback(async () => {
    if (!isAdmin) return;
    try {
      const token = await getToken().catch(() => null);
      if (!token) return;
      const res = await fetch('/api/admin/rank-upgrades', { headers: { Authorization: `Bearer ${token}` } });
      if (res.ok) { const d = await res.json(); setRankUpgrades(d.requests || []); }
    } catch {}
  }, [isAdmin, getToken]);

  const reloadSlackFailures = useCallback(async () => {
    if (!isAdmin) return;
    try {
      const token = await getToken().catch(() => null);
      if (!token) return;
      const res = await fetch('/api/admin/slack-failures', { headers: { Authorization: `Bearer ${token}` } });
      if (res.ok) { const d = await res.json(); setSlackFailures({ deals: d.deals || [], wins: d.wins || [] }); }
    } catch {}
  }, [isAdmin, getToken]);

  function handleSlackPosted(id, type) {
    setSlackFailures(prev => ({
      deals: type === 'deal' ? prev.deals.filter(d => d.id !== id) : prev.deals,
      wins:  type === 'win'  ? prev.wins.filter(w => w.id !== id)  : prev.wins,
    }));
  }

  async function approveRank(id) {
    const token = await getToken().catch(() => null);
    if (!token) return;
    await fetch(`/api/admin/rank-upgrades/${id}/approve`, { method: 'POST', headers: { Authorization: `Bearer ${token}` } });
    setRankUpgrades(prev => prev.filter(r => r.id !== id));
  }
  async function rejectRank(id) {
    const token = await getToken().catch(() => null);
    if (!token) return;
    await fetch(`/api/admin/rank-upgrades/${id}/reject`, { method: 'POST', headers: { Authorization: `Bearer ${token}` } });
    setRankUpgrades(prev => prev.filter(r => r.id !== id));
  }

  const rankUpgradeTotal = rankUpgrades.length;
  const slackTotal = slackFailures.deals.length + slackFailures.wins.length;
  const total      = payTotal + npsTotal + checkinOverdue.length + checkinUpcoming.length + rankUpgradeTotal + attendanceAlerts.length + slackTotal;
  const hasOverdue = overdue.length > 0 || npsTotal > 0 || checkinOverdue.length > 0;
  const badgeColor = hasOverdue ? 'var(--st-bad)' : rankUpgradeTotal > 0 ? '#a855f7' : slackTotal > 0 ? 'var(--st-warn)' : 'var(--st-warn)';

  useEffect(() => { if (bellOpen) { reload(); reloadCheckins(); reloadRankUpgrades(); reloadAttendance(); reloadSlackFailures(); } }, [bellOpen]);

  useEffect(() => {
    function handle(e) {
      if (bellRef.current  && !bellRef.current.contains(e.target))  setBellOpen(false);
      if (toolsRef.current && !toolsRef.current.contains(e.target)) setToolsOpen(false);
      if (dailyRef.current && !dailyRef.current.contains(e.target)) setDailyOpen(false);
    }
    document.addEventListener('mousedown', handle);
    return () => document.removeEventListener('mousedown', handle);
  }, []);

  return (
    <header className="sticky top-0 z-20 flex h-16 flex-none items-center gap-3 px-4 sm:px-6"
      style={{ background: 'var(--navy)', borderBottom: '1px solid var(--line)' }}>

      {/* Mobile hamburger */}
      <button type="button" onClick={onOpenMobile}
        className="rounded-md p-2 md:hidden hover:bg-white/10"
        style={{ color: 'rgba(255,255,255,0.75)' }}>
        <Menu size={20} />
      </button>


      {/* Spacer / module title */}
      <div className="flex-1 flex items-center">
        {moduleTitle && (
          <span style={{ fontSize: 22, fontWeight: 600, color: 'white', lineHeight: 1.2 }}>
            {moduleTitle}
          </span>
        )}
      </div>

      <div className="flex items-center gap-2">

        {/* ── Bell ── */}
        <div ref={bellRef} className="relative">
          <button type="button" onClick={() => setBellOpen(o => !o)}
            className="relative rounded-md p-2 hover:bg-white/10 transition-colors"
            style={{ color: total > 0 ? badgeColor : 'rgba(255,255,255,0.75)' }}>
            <Bell size={18} className={total > 0 ? 'bell-ring' : ''} />
            {total > 0 && (
              <span className={`absolute -top-0.5 -right-0.5 flex h-[18px] min-w-[18px] items-center justify-center rounded-full px-1 text-[11px] font-bold leading-none${hasOverdue ? ' badge-pulse' : ''}`}
                style={{ background: badgeColor, color: 'white' }}>
                {total}
              </span>
            )}
          </button>
          {bellOpen && <NotificationPanel upcoming={upcoming} overdue={overdue} onDismiss={dismiss} onDismissLocal={dismissLocal} npsAlerts={npsAlerts} dismissNps={dismissNps} checkinOverdue={checkinOverdue} checkinUpcoming={checkinUpcoming} rankUpgrades={rankUpgrades} onApproveRank={approveRank} onRejectRank={rejectRank} attendanceAlerts={attendanceAlerts} slackFailures={slackFailures} onSlackPosted={handleSlackPosted} />}
        </div>

        {/* ── Daily Standard (flame) ── */}
        <div ref={dailyRef} className="relative">
          <button type="button" onClick={() => setDailyOpen(o => !o)}
            className="rounded-md p-2 hover:bg-white/10 transition-colors"
            style={{ color: dailyOpen ? 'var(--yellow)' : 'rgba(255,255,255,0.75)' }}
            title="סטנדרט יומי">
            <Flame size={18} />
          </button>
          {dailyOpen && <DailyPanel onClose={() => setDailyOpen(false)} />}
        </div>

        {/* ── Profile avatar → Settings ── */}
        <SignedIn>
          <ProfileAvatar />
        </SignedIn>
        <SignedOut>
          <SignInButton mode="modal" />
        </SignedOut>

      </div>
    </header>
  );
}
