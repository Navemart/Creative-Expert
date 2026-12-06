import { useEffect, useState, useRef, useMemo } from 'react';
import { useUser, useAuth } from '@clerk/clerk-react';
import { useLocation } from 'react-router-dom';
import { supabase } from '../lib/supabase.js';
import {
  TrendingDown, Calendar, ArrowUp, Users, RefreshCw,
  Circle, ArrowUpRight, ArrowDownRight, Minus,
  Archive, RotateCcw, ChevronDown, Trash2,
} from 'lucide-react';

const ADMIN_ID = import.meta.env.VITE_ADMIN_USER_ID;

const SEGMENTS = [
  { label: 'TRAINEE',        min: 0,     color: 'var(--st-bad)' },
  { label: 'CREW',           min: 5000,  color: 'var(--st-warn)' },
  { label: 'SECOND OFFICER', min: 10000, color: '#eab308' },
  { label: 'CO-PILOT',       min: 15000, color: 'var(--st-good)' },
  { label: 'CAPTAIN',        min: 20000, color: '#06b6d4' },
  { label: 'EXPERT',         min: 30000, color: '#a855f7' },
];
function getRankColor(label) {
  return SEGMENTS.find(s => s.label === label)?.color || 'rgba(255,255,255,0.4)';
}
function fmtILS(n) {
  if (n == null || n === '') return '—';
  const v = Number(n); if (isNaN(v)) return '—';
  if (v >= 1000) return `₪${Math.round(v / 1000)}K`;
  return '₪' + Math.round(v).toLocaleString('he-IL');
}
function fmtFull(n) {
  if (n == null || n === '') return '—';
  const v = Number(n); if (isNaN(v)) return '—';
  return '₪' + Math.round(v).toLocaleString('he-IL');
}
function fmtDate(d) {
  if (!d) return null;
  try { return new Date(d).toLocaleDateString('he-IL', { day: 'numeric', month: 'short', year: 'numeric' }); }
  catch { return d; }
}
function monthsAgo(d) {
  if (!d) return null;
  return Math.floor((Date.now() - new Date(d)) / (1000 * 60 * 60 * 24 * 30.44));
}
// FIX: handle "2025-04" format safely (append day to avoid cross-browser issues)
function fmtMonth(d) {
  if (!d) return '—';
  try {
    const normalized = /^\d{4}-\d{2}$/.test(String(d)) ? d + '-01' : d;
    return new Date(normalized).toLocaleString('he-IL', { month: 'long', year: 'numeric', timeZone: 'UTC' });
  } catch { return String(d); }
}
function num(v) { const n = Number(v); return isNaN(n) ? 0 : n; }

const HEALTH = {
  green:  { label: 'סבבה',       color: 'var(--st-good)', bg: 'rgba(99,204,89,0.15)'   },
  yellow: { label: 'צריך יחס',   color: 'var(--yellow)',  bg: 'rgba(253,211,36,0.15)'  },
  red:    { label: 'עזרה צמודה', color: 'var(--st-bad)',  bg: 'rgba(239,79,64,0.15)'   },
};

// ── Health picker ───────────────────────────────────────────
function HealthPicker({ current, onChange }) {
  const [open, setOpen] = useState(false);
  const [rect, setRect] = useState(null);
  const btnRef = useRef(null);
  const h = current ? HEALTH[current] : null;

  function toggle(e) {
    e.stopPropagation();
    if (!open && btnRef.current) {
      const r = btnRef.current.getBoundingClientRect();
      setRect({ top: r.bottom + 6, left: r.left });
    }
    setOpen(o => !o);
  }
  useEffect(() => {
    if (!open) return;
    const close = () => setOpen(false);
    setTimeout(() => document.addEventListener('click', close), 0);
    return () => document.removeEventListener('click', close);
  }, [open]);

  return (
    <div className="relative">
      <button ref={btnRef} onClick={toggle}
        className="flex items-center gap-1.5 rounded-lg px-2 py-1.5 transition hover:opacity-80"
        style={h
          ? { background: h.bg, border: `1px solid ${h.color}44` }
          : { background: 'rgba(255,255,255,0.05)', border: '1px dashed rgba(255,255,255,0.15)' }}>
        <Circle size={8} style={{ fill: h?.color || 'transparent', color: h?.color || 'rgba(255,255,255,0.25)', flexShrink: 0 }} />
        <span className="text-[11px] font-semibold hidden sm:inline" style={{ color: h?.color || 'rgba(255,255,255,0.3)' }}>
          {h ? h.label : 'בריאות'}
        </span>
      </button>
      {open && rect && (
        <div style={{ position: 'fixed', top: rect.top, left: rect.left, zIndex: 9999, minWidth: 140, borderRadius: 8, overflow: 'hidden', background: 'rgb(var(--bg-elevated))', border: '1px solid rgba(255,255,255,0.15)', boxShadow: 'var(--shadow)' }}
          onClick={e => e.stopPropagation()}>
          {[null, 'green', 'yellow', 'red'].map(k => {
            const h2 = k ? HEALTH[k] : null;
            return (
              <button key={k ?? 'none'} onClick={e => { e.stopPropagation(); onChange(k); setOpen(false); }}
                className="w-full flex items-center gap-2.5 px-3 py-2.5 text-xs font-medium transition hover:bg-white/5"
                style={{ color: h2?.color || 'rgba(255,255,255,0.35)' }}>
                <Circle size={8} style={{ fill: h2?.color || 'transparent', color: h2?.color || 'rgba(255,255,255,0.25)', flexShrink: 0 }} />
                {h2 ? h2.label : 'הסר סימון'}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

// ── Delta indicator ─────────────────────────────────────────
function Delta({ value, prev }) {
  if (prev == null || prev === 0 || value == null) return null;
  const d = Math.round((value - prev) / Math.abs(prev) * 100);
  if (isNaN(d)) return null;
  const color = d > 0 ? 'var(--st-good)' : d < 0 ? 'var(--st-bad)' : 'rgba(255,255,255,0.3)';
  const Icon  = d > 0 ? ArrowUpRight : d < 0 ? ArrowDownRight : Minus;
  return (
    <span className="flex items-center gap-0.5 text-[11px] font-bold mt-1" style={{ color }}>
      <Icon size={10} />{d > 0 ? '+' : ''}{d}%
    </span>
  );
}

// ── Stat chip ────────────────────────────────────────────────
function Chip({ label, value, prev, color = 'rgba(255,255,255,0.85)', fmt = v => v }) {
  const display = value == null || value === '' ? '—' : fmt(value);
  return (
    <div className="rounded p-3" style={{ background: 'rgba(255,255,255,0.04)', border: '1px solid rgba(255,255,255,0.07)' }}>
      <p className="text-[11px] mb-1 leading-tight" style={{ color: 'rgba(255,255,255,0.35)' }}>{label}</p>
      <p className="text-base font-black leading-none" style={{ color }}>{display}</p>
      {prev != null && prev !== '' && value != null && <Delta value={num(value)} prev={num(prev)} />}
    </div>
  );
}

// ── Slider display ────────────────────────────────────────────
function SliderDisplay({ value, color = 'var(--yellow)' }) {
  const v = num(value);
  if (!v) return <span style={{ color: 'rgba(255,255,255,0.25)' }}>—</span>;
  return (
    <div className="flex items-center gap-2">
      <div className="flex-1 rounded-full overflow-hidden" style={{ height: 4, background: 'rgba(255,255,255,0.08)' }}>
        <div style={{ width: `${v * 10}%`, height: '100%', background: color, borderRadius: 999 }} />
      </div>
      <span className="text-xs font-bold" style={{ color }}>{v}/10</span>
    </div>
  );
}

// ── Section header ────────────────────────────────────────────
function SectionHeader({ label }) {
  return (
    <p className="text-[11px] font-bold uppercase tracking-widest mb-2 mt-1" style={{ color: 'rgba(255,255,255,0.28)' }}>
      {label}
    </p>
  );
}

// ── Monthly stats panel ─────────────────────────────────────
function MonthlyPanel({ monthly, onUpdateProfile, studentId, enrolled_at, total_paid }) {
  const sorted = [...monthly].sort((a, b) => a.month.localeCompare(b.month));
  const [idx, setIdx] = useState(() => Math.max(0, sorted.length - 1));
  useEffect(() => { setIdx(Math.max(0, sorted.length - 1)); }, [studentId, sorted.length]);

  const cur  = sorted[idx]     ?? null;
  const prev = sorted[idx - 1] ?? null;

  const sparkData = sorted.slice(-6);
  const maxIncome = Math.max(...sparkData.map(m => num(m.total_income || m.amount)), 1);
  const curIncome  = cur ? num(cur.total_income || cur.amount) : 0;
  const prevIncome = prev ? num(prev.total_income || prev.amount) : null;
  const curExp     = cur ? num(cur.software_expenses) + num(cur.variable_expenses) + num(cur.paid_ads) : 0;
  const curNet     = curIncome - curExp;
  const prevNet    = prev ? num(prev.total_income || prev.amount) - num(prev.software_expenses) - num(prev.variable_expenses) - num(prev.paid_ads) : null;
  const incomeD    = prevIncome != null && prevIncome !== 0 ? Math.round((curIncome - prevIncome) / Math.abs(prevIncome) * 100) : null;

  return (
    <div className="px-4 pb-6 pt-3 space-y-5">

      {/* ── Profile meta ── */}
      <div className="flex flex-wrap items-center gap-3 pb-3" style={{ borderBottom: '1px solid rgba(255,255,255,0.06)' }}>
        <div className="flex items-center gap-2">
          <span className="text-[11px] font-semibold uppercase tracking-wider" style={{ color: 'rgba(255,255,255,0.3)' }}>הצטרף</span>
          <input key={`enroll-${studentId}-${enrolled_at}`} type="date" defaultValue={enrolled_at || ''}
            onBlur={e => onUpdateProfile(studentId, { enrolled_at: e.target.value || null })}
            className="rounded-lg px-2 py-1 text-xs outline-none"
            style={{ background: 'rgba(255,255,255,0.07)', border: '1px solid rgba(255,255,255,0.1)', color: 'white', colorScheme: 'dark' }} />
        </div>
        <div className="flex items-center gap-2">
          <span className="text-[11px] font-semibold uppercase tracking-wider" style={{ color: 'rgba(255,255,255,0.3)' }}>שילם ₪</span>
          <input key={`paid-${studentId}-${total_paid}`} type="number" defaultValue={total_paid ?? ''} placeholder="0"
            onBlur={e => onUpdateProfile(studentId, { total_paid: e.target.value ? parseInt(e.target.value, 10) : null })}
            className="w-24 rounded-lg px-2 py-1 text-xs outline-none text-white"
            style={{ background: 'rgba(255,255,255,0.07)', border: '1px solid rgba(255,255,255,0.1)', colorScheme: 'dark' }} />
        </div>
      </div>

      {!cur ? (
        <p className="text-xs py-4 text-center" style={{ color: 'rgba(255,255,255,0.28)' }}>אין נתונים חודשיים עדיין</p>
      ) : (<>

        {/* ── Month tabs ── */}
        <div className="overflow-x-auto" style={{ scrollbarWidth: 'none' }}>
          <div className="flex gap-1.5 pb-1" style={{ minWidth: 'max-content' }}>
            {sorted.map((m, i) => {
              const isActive = i === idx;
              return (
                <button key={m.id ?? m.month} onClick={() => setIdx(i)}
                  title={`id: ${m.id} | month: ${m.month}`}
                  className="rounded-lg px-3 py-1.5 transition-all whitespace-nowrap"
                  style={{ background: isActive ? 'rgba(253,211,36,0.12)' : 'rgba(255,255,255,0.04)', border: `1px solid ${isActive ? 'rgba(253,211,36,0.45)' : 'rgba(255,255,255,0.07)'}` }}>
                  <span className="text-[11px] font-semibold" style={{ color: isActive ? 'var(--yellow)' : 'rgba(255,255,255,0.45)' }}>
                    {fmtMonth(m.month)}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* ══ HERO ROW — הנתונים הכי חשובים ══ */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          {/* הכנסה — הגדול */}
          <div className="col-span-1 rounded p-5 flex flex-col justify-between"
            style={{ background: 'rgba(253,211,36,0.08)', border: '1px solid rgba(253,211,36,0.25)' }}>
            <p className="text-[11px] uppercase tracking-widest font-bold mb-3" style={{ color: 'rgba(253,211,36,0.6)' }}>הכנסה חודשית</p>
            <p className="text-4xl font-black leading-none" style={{ color: 'var(--yellow)' }}>{fmtFull(curIncome)}</p>
            {incomeD != null && (
              <span className="mt-2 self-start text-xs font-bold rounded px-2 py-1"
                style={{ background: incomeD > 0 ? 'rgba(99,204,89,0.15)' : 'rgba(239,79,64,0.15)', color: incomeD > 0 ? 'var(--st-good)' : 'var(--st-bad)' }}>
                {incomeD > 0 ? '↑' : '↓'} {Math.abs(incomeD)}% לעומת {fmtMonth(prev?.month)}
              </span>
            )}
          </div>
          {/* רווח נטו */}
          <div className="rounded p-5 flex flex-col justify-between"
            style={{ background: curNet >= 0 ? 'rgba(99,204,89,0.07)' : 'rgba(239,79,64,0.07)', border: `1px solid ${curNet >= 0 ? 'rgba(99,204,89,0.25)' : 'rgba(239,79,64,0.25)'}` }}>
            <p className="text-[11px] uppercase tracking-widest font-bold mb-3" style={{ color: 'rgba(255,255,255,0.35)' }}>רווח נטו</p>
            <p className="text-3xl font-black leading-none" style={{ color: curNet >= 0 ? 'var(--st-good)' : 'var(--st-bad)' }}>{fmtFull(curNet)}</p>
            <p className="text-[11px] mt-2" style={{ color: 'rgba(255,255,255,0.3)' }}>הוצ׳ {fmtFull(curExp)}</p>
          </div>
          {/* דרגה */}
          <div className="rounded p-5 flex flex-col justify-between"
            style={{ background: getRankColor(cur.current_rank) + '12', border: `1px solid ${getRankColor(cur.current_rank)}40` }}>
            <p className="text-[11px] uppercase tracking-widest font-bold mb-3" style={{ color: 'rgba(255,255,255,0.35)' }}>דרגה נוכחית</p>
            <p className="text-2xl font-black leading-none" style={{ color: getRankColor(cur.current_rank) }}>{cur.current_rank || '—'}</p>
          </div>
          {/* ספארקליין */}
          {sparkData.length > 1 && (
            <div className="rounded p-5" style={{ background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.08)' }}>
              <p className="text-[11px] uppercase tracking-widest font-bold mb-3" style={{ color: 'rgba(255,255,255,0.28)' }}>היסטוריה</p>
              <div className="flex items-end gap-1.5 h-12">
                {sparkData.map((m, i) => {
                  const barH = Math.max(6, Math.round(num(m.total_income || m.amount) / maxIncome * 48));
                  const isActive = m.month === cur.month;
                  return (
                    <div key={i} onClick={() => setIdx(sorted.findIndex(s => s.month === m.month))}
                      title={`${fmtMonth(m.month)}: ${fmtFull(num(m.total_income || m.amount))}`}
                      className="cursor-pointer rounded transition-opacity hover:opacity-80 flex-1"
                      style={{ height: barH, background: isActive ? 'var(--yellow)' : 'rgba(253,211,36,0.2)' }} />
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* ══ לבלוט — תוכן ══ */}
        <div className="rounded p-4" style={{ background: 'rgba(255,146,39,0.05)', border: '1px solid rgba(255,146,39,0.15)' }}>
          <p className="text-xs font-bold mb-3" style={{ color: 'var(--st-warn)' }}>🎬 לבלוט — תוכן</p>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-4">
            {[
              { label: 'עוקבים',  value: cur.followers,    prev: prev?.followers,   color: '#e1306c', fmt: v => Number(v).toLocaleString('he-IL') },
              { label: 'חשיפה',   value: cur.reach,        prev: prev?.reach,       color: '#38bdf8', fmt: v => num(v) >= 1000 ? `${Math.round(num(v)/1000)}K` : String(v) },
              { label: 'פוסטים',  value: cur.posts_count,  prev: prev?.posts_count, color: '#fcd34d', fmt: v => v },
              { label: 'ממומן',   value: cur.paid_ads,     prev: prev?.paid_ads,    color: 'var(--st-warn)', fmt: fmtFull },
            ].map(({ label, value, prev: p, color, fmt }) => (
              <div key={label}>
                <p className="text-[11px] mb-1" style={{ color: 'rgba(255,255,255,0.4)' }}>{label}</p>
                <p className="text-2xl font-black" style={{ color }}>{value != null && value !== '' ? fmt(value) : '—'}</p>
                {p != null && p !== '' && value != null && <Delta value={num(value)} prev={num(p)} />}
              </div>
            ))}
          </div>
          <div>
            <p className="text-[11px] mb-1.5" style={{ color: 'rgba(255,255,255,0.35)' }}>ביטחון בתוכן</p>
            <SliderDisplay value={cur.content_confidence} color="var(--st-warn)" />
          </div>
        </div>

        {/* ══ להוביל — מכירות ══ */}
        <div className="rounded p-4" style={{ background: 'rgba(139,92,246,0.05)', border: '1px solid rgba(139,92,246,0.15)' }}>
          <p className="text-xs font-bold mb-3" style={{ color: '#8b5cf6' }}>🤝 להוביל — מכירות</p>
          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-3 mb-4">
            {[
              { label: 'לידים',          value: cur.leads,                prev: prev?.leads,                color: '#a78bfa' },
              { label: 'הצעות',          value: cur.proposals,            prev: prev?.proposals,            color: '#818cf8' },
              { label: 'שיחות נקבעו',    value: cur.sales_calls_set,      prev: prev?.sales_calls_set,      color: '#6366f1' },
              { label: 'הגיעו לשיחה',    value: cur.sales_calls_showed,   prev: prev?.sales_calls_showed,   color: '#6366f1' },
              { label: 'נסגרו',          value: cur.closings_count,       prev: prev?.closings_count,       color: 'var(--st-good)' },
              { label: 'הצ״מ נשלחו',    value: cur.price_quotes_sent,    prev: prev?.price_quotes_sent,    color: '#c4b5fd' },
              { label: 'הצ״מ אושרו',    value: cur.price_quotes_approved,prev: prev?.price_quotes_approved,color: '#c4b5fd' },
              { label: 'שיחות אסטרטגיה',value: cur.strategy_calls,       prev: prev?.strategy_calls,       color: '#818cf8' },
            ].map(({ label, value, prev: p, color }) => (
              <div key={label}>
                <p className="text-[11px] mb-1" style={{ color: 'rgba(255,255,255,0.4)' }}>{label}</p>
                <p className="text-2xl font-black" style={{ color }}>{value != null && value !== '' ? value : '—'}</p>
                {p != null && p !== '' && value != null && <Delta value={num(value)} prev={num(p)} />}
              </div>
            ))}
          </div>
          <div>
            <p className="text-[11px] mb-1.5" style={{ color: 'rgba(255,255,255,0.35)' }}>ביטחון בתהליך המכירה</p>
            <SliderDisplay value={cur.sales_confidence} color="#8b5cf6" />
          </div>
        </div>

        {/* ══ לשלוט + לספק — שורה אחת ══ */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {/* לשלוט */}
          <div className="rounded p-4" style={{ background: 'rgba(99,204,89,0.05)', border: '1px solid rgba(99,204,89,0.15)' }}>
            <p className="text-xs font-bold mb-3" style={{ color: 'var(--st-good)' }}>📋 לשלוט — לקוחות</p>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 mb-4">
              {[
                { label: 'לקוחות חדשים',    value: cur.new_clients,     prev: prev?.new_clients,     color: 'var(--st-good)' },
                { label: 'לקוחות פעילים',   value: cur.active_clients,  prev: prev?.active_clients,  color: 'var(--st-good)' },
                { label: 'ריטיינרים (מס׳)', value: cur.retainers_count, prev: prev?.retainers_count, color: '#2dd4bf' },
              ].map(({ label, value, prev: p, color }) => (
                <div key={label}>
                  <p className="text-[11px] mb-1" style={{ color: 'rgba(255,255,255,0.4)' }}>{label}</p>
                  <p className="text-2xl font-black" style={{ color }}>{value != null && value !== '' ? value : '—'}</p>
                  {p != null && p !== '' && value != null && <Delta value={num(value)} prev={num(p)} />}
                </div>
              ))}
            </div>
            {cur.main_project && (
              <div className="rounded px-3 py-2 mb-3" style={{ background: 'rgba(255,255,255,0.05)' }}>
                <p className="text-[11px] mb-0.5" style={{ color: 'rgba(255,255,255,0.35)' }}>פרויקט מרכזי</p>
                <p className="text-base font-semibold" style={{ color: 'rgba(255,255,255,0.85)' }}>{cur.main_project}</p>
              </div>
            )}
            <div>
              <p className="text-[11px] mb-1.5" style={{ color: 'rgba(255,255,255,0.35)' }}>שביעות רצון לקוחות</p>
              <SliderDisplay value={cur.client_satisfaction} color="var(--st-good)" />
            </div>
          </div>

          {/* לספק */}
          <div className="rounded p-4" style={{ background: 'rgba(59,130,246,0.05)', border: '1px solid rgba(59,130,246,0.15)' }}>
            <p className="text-xs font-bold mb-3" style={{ color: '#3b82f6' }}>💰 לספק — עסקים</p>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 mb-4">
              {[
                { label: 'עסקאות חדשות', value: cur.total_new_deals,  prev: prev?.total_new_deals, color: 'rgba(255,255,255,0.85)', fmt: fmtFull },
                { label: 'ריטיינרים (₪)',value: cur.retainers,        prev: prev?.retainers,       color: '#fcd34d',                fmt: fmtFull },
                { label: 'הוצ׳ תוכנות',  value: cur.software_expenses,prev: null,                  color: 'var(--st-bad)',                fmt: fmtFull },
                { label: 'הוצ׳ משתנות',  value: cur.variable_expenses,prev: null,                  color: 'var(--st-bad)',                fmt: fmtFull },
              ].map(({ label, value, prev: p, color, fmt }) => (
                <div key={label}>
                  <p className="text-[11px] mb-1" style={{ color: 'rgba(255,255,255,0.4)' }}>{label}</p>
                  <p className="text-lg font-black leading-tight" style={{ color }}>{value != null && value !== '' ? fmt(value) : '—'}</p>
                  {p != null && value != null && <Delta value={num(value)} prev={num(p)} />}
                </div>
              ))}
            </div>
            <div>
              <p className="text-[11px] mb-1.5" style={{ color: 'rgba(255,255,255,0.35)' }}>ביטחון בביצועים העסקיים</p>
              <SliderDisplay value={cur.business_confidence} color="#3b82f6" />
            </div>
          </div>
        </div>

        {/* ══ רפלקשן ══ */}
        <div className="rounded p-4" style={{ background: 'rgba(236,72,153,0.05)', border: '1px solid rgba(236,72,153,0.15)' }}>
          <div className="flex items-start justify-between gap-6 mb-4">
            <p className="text-xs font-bold" style={{ color: '#ec4899' }}>🔮 רפלקשן</p>
            <div className="flex items-center gap-3">
              <p className="text-[11px]" style={{ color: 'rgba(255,255,255,0.35)' }}>NPS</p>
              <div className="flex items-center gap-2" style={{ minWidth: 180 }}>
                <SliderDisplay value={cur.nps} color="#ec4899" />
              </div>
            </div>
          </div>
          <div className="grid grid-cols-2 lg:grid-cols-3 gap-3">
            {[
              { label: '🏆 הנצחון הגדול',         value: cur.biggest_win,      color: 'var(--yellow)' },
              { label: '👤 למי ימליץ להצטרף',     value: cur.recommendation,   color: 'rgba(255,255,255,0.78)' },
              { label: '🛠 כלים / הכוונה שצריך',  value: cur.systems_needed,   color: 'rgba(255,255,255,0.78)' },
              { label: '🎯 פוקוס לחודש הבא',       value: cur.focus_next_month, color: '#38bdf8' },
              { label: '💬 פידבק לתוכנית',         value: cur.program_feedback, color: 'rgba(255,255,255,0.6)' },
            ].filter(f => f.value).map(({ label, value, color }) => (
              <div key={label} className="rounded px-3 py-3"
                style={{ background: 'rgba(255,255,255,0.04)', border: '1px solid rgba(255,255,255,0.07)' }}>
                <p className="text-[11px] mb-1.5" style={{ color: 'rgba(255,255,255,0.35)' }}>{label}</p>
                <p className="text-base leading-relaxed font-medium" style={{ color }}>{value}</p>
              </div>
            ))}
          </div>
        </div>

      </>)}
    </div>
  );
}

// ── Student card ─────────────────────────────────────────────
function StudentCard({ student, onHealthChange, onApproveRank, onUpdateProfile }) {
  const [approving, setApproving] = useState(false);

  const { name, latest_rank, health_status, rank_request,
    enrolled_at, total_paid, is_active } = student;

  const rankColor = getRankColor(latest_rank);
  const h = health_status ? HEALTH[health_status] : null;

  async function handleApprove(e) {
    e.stopPropagation();
    setApproving(true);
    try { await onApproveRank(rank_request); }
    finally { setApproving(false); }
  }

  return (
    <div className="rounded"
      style={{
        background: 'rgb(var(--bg-surface))',
        border: `1px solid ${h ? h.color + '28' : 'rgba(255,255,255,0.07)'}`,
        borderRight: `3px solid ${h ? h.color : 'rgba(255,255,255,0.08)'}`,
      }}>

      <div className="flex items-center gap-3 px-4 py-3">

        {/* Avatar */}
        <div className="h-9 w-9 rounded-full flex-none flex items-center justify-center text-base font-black"
          style={{ background: h?.bg || 'rgba(255,255,255,0.08)', color: h?.color || 'rgba(255,255,255,0.5)' }}>
          {(name || '?').slice(0, 1).toUpperCase()}
        </div>

        {/* Name */}
        <div className="flex-1 min-w-0 text-right">
          <p className="text-base font-semibold text-white truncate">{name}</p>
        </div>

        {/* 4 fields */}
        <div className="hidden sm:flex items-center gap-5 flex-shrink-0">
          {/* בריאות */}
          <HealthPicker current={health_status} onChange={v => onHealthChange(student.id, v)} />

          {/* דרגה */}
          {latest_rank ? (
            <span className="text-[11px] rounded px-2 py-0.5 font-bold whitespace-nowrap"
              style={{ background: rankColor + '22', color: rankColor }}>
              {latest_rank}
            </span>
          ) : (
            <span className="text-[11px]" style={{ color: 'rgba(255,255,255,0.2)' }}>—</span>
          )}

          {/* תאריך הצטרפות */}
          <span className="text-[11px] whitespace-nowrap" style={{ color: 'rgba(255,255,255,0.35)' }}>
            {enrolled_at ? fmtDate(enrolled_at) : '—'}
          </span>

          {/* סכום ששילם */}
          <span className="text-base font-bold whitespace-nowrap" style={{ color: total_paid ? 'var(--st-good)' : 'rgba(255,255,255,0.2)' }}>
            {total_paid ? fmtFull(total_paid) : '—'}
          </span>
        </div>

        {/* Actions */}
        <div className="flex items-center gap-1.5 flex-shrink-0">
          {rank_request && (
            <button onClick={handleApprove} disabled={approving}
              className="rounded-lg px-2.5 py-1.5 text-[11px] font-bold transition hover:opacity-80"
              style={{ background: 'var(--yellow)', color: 'var(--navy)' }}>
              {approving ? '...' : '✓ אשר דרגה'}
            </button>
          )}
          <button onClick={() => onUpdateProfile(student.id, { is_active: !is_active })}
            title={is_active ? 'ארכיון' : 'שחזר'}
            className="p-1.5 rounded-lg transition hover:bg-white/10"
            style={{ color: is_active ? 'rgba(255,255,255,0.18)' : 'var(--st-good)' }}>
            {is_active ? <Archive size={13} /> : <RotateCcw size={13} />}
          </button>
        </div>
      </div>

      {/* Mobile: show fields below */}
      <div className="sm:hidden flex flex-wrap gap-3 px-4 pb-3" onClick={e => e.stopPropagation()}>
        <HealthPicker current={health_status} onChange={v => onHealthChange(student.id, v)} />
        {latest_rank && <span className="text-[11px] rounded px-2 py-0.5 font-bold" style={{ background: rankColor + '22', color: rankColor }}>{latest_rank}</span>}
        {enrolled_at && <span className="text-[11px]" style={{ color: 'rgba(255,255,255,0.35)' }}>{fmtDate(enrolled_at)}</span>}
        {total_paid && <span className="text-base font-bold" style={{ color: 'var(--st-good)' }}>{fmtFull(total_paid)}</span>}
      </div>

      {false && ( // keep MonthlyPanel import alive
        <div>
          <MonthlyPanel
            monthly={[]}
            studentId=""
            enrolled_at={null}
            total_paid={null}
            onUpdateProfile={onUpdateProfile}
          />
        </div>
      )}
    </div>
  );
}

// ── Weekly Wins Table ─────────────────────────────────────────
function WeeklyWinsTable({ students }) {
  const [search,  setSearch]  = useState('');
  const [sortKey, setSortKey] = useState('week_date');
  const [sortDir, setSortDir] = useState(-1);

  const rows = useMemo(() => {
    const flat = students.flatMap(s =>
      (s.wins || []).map(w => ({ ...w, name: s.name }))
    );
    return flat
      .filter(r => !search || r.name?.toLowerCase().includes(search.toLowerCase()))
      .sort((a, b) => {
        const av = a[sortKey] ?? ''; const bv = b[sortKey] ?? '';
        return String(av).localeCompare(String(bv), 'he') * sortDir;
      });
  }, [students, search, sortKey, sortDir]);

  const LIMIT = 80; // chars before truncation

  function TruncCell({ text, color }) {
    const [open, setOpen] = useState(false);
    if (!text) return <span style={{ color: 'rgba(255,255,255,0.2)' }}>—</span>;
    const long = text.length > LIMIT;
    return (
      <span style={{ color: color || 'rgba(255,255,255,0.85)' }}>
        {long && !open ? text.slice(0, LIMIT) + '…' : text}
        {long && (
          <button onClick={e => { e.stopPropagation(); setOpen(o => !o); }}
            className="mr-1.5 text-[11px] font-semibold underline underline-offset-2 hover:opacity-70 transition"
            style={{ color: 'var(--yellow)' }}>
            {open ? 'פחות' : 'עוד'}
          </button>
        )}
      </span>
    );
  }

  function toggleSort(key) {
    if (sortKey === key) setSortDir(d => d * -1); else { setSortKey(key); setSortDir(-1); }
  }

  const COLS = [
    { k: 'name',            l: 'שם' },
    { k: 'week_date',       l: 'שבוע' },
    { k: 'win_1',           l: 'ניצחון' },
    { k: 'blocker',         l: 'חסם' },
    { k: 'focus_next_week', l: 'פוקוס שבוע הבא' },
    { k: 'submitted_at',    l: 'הוגש' },
  ];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex items-center gap-2 rounded px-3 py-2 flex-1 min-w-[200px]"
          style={{ background: 'rgba(255,255,255,0.06)', border: '1px solid rgba(255,255,255,0.1)' }}>
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="rgba(255,255,255,0.35)" strokeWidth="2.5"><circle cx="11" cy="11" r="8"/><path d="m21 21-4.35-4.35"/></svg>
          <input value={search} onChange={e => setSearch(e.target.value)} placeholder="חיפוש לפי שם..."
            className="bg-transparent outline-none text-base w-full text-white placeholder:text-white/30" />
        </div>
        <span className="text-xs" style={{ color: 'rgba(255,255,255,0.3)' }}>
          {rows.length} ניצחונות · {students.length} תלמידים · {students.filter(s=>s.wins?.length>0).length} עם נצחונות
        </span>
      </div>

      <div className="overflow-x-auto rounded" style={{ border: '1px solid rgba(255,255,255,0.07)' }}>
        <table className="w-full text-base" style={{ borderCollapse: 'collapse', minWidth: 700 }}>
          <thead>
            <tr style={{ background: 'rgba(255,255,255,0.04)', borderBottom: '1px solid rgba(255,255,255,0.07)' }}>
              {COLS.map(c => (
                <th key={c.k} onClick={() => toggleSort(c.k)}
                  className="px-4 py-3 text-right cursor-pointer select-none hover:bg-white/5 transition whitespace-nowrap"
                  style={{ color: sortKey === c.k ? 'var(--yellow)' : 'rgba(255,255,255,0.35)', fontSize: '0.75rem', fontWeight: 700, letterSpacing: '0.05em' }}>
                  {c.l}{sortKey === c.k && <span className="mr-1">{sortDir === -1 ? '↓' : '↑'}</span>}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.length === 0
              ? <tr><td colSpan={COLS.length} className="py-10 text-center text-base" style={{ color: 'rgba(255,255,255,0.25)' }}>אין נתונים</td></tr>
              : rows.map((r, i) => (
                  <tr key={`${r.user_id}-${r.week_date}-${i}`}
                    style={{ borderBottom: '1px solid rgba(255,255,255,0.04)', background: i % 2 === 0 ? 'transparent' : 'rgba(255,255,255,0.015)' }}
                    className="hover:bg-white/[0.03] transition">
                    <td className="px-4 py-3 whitespace-nowrap font-medium" style={{ color: 'white' }}>{r.name}</td>
                    <td className="px-4 py-3 whitespace-nowrap" style={{ color: 'rgba(255,255,255,0.5)', fontSize: '0.75rem' }}>{fmtDate(r.week_date)}</td>
                    <td className="px-4 py-3" style={{ maxWidth: 260 }}><TruncCell text={r.win_1} /></td>
                    <td className="px-4 py-3" style={{ maxWidth: 200 }}><TruncCell text={r.blocker} color="var(--st-bad)" /></td>
                    <td className="px-4 py-3" style={{ maxWidth: 220 }}><TruncCell text={r.focus_next_week} color="rgba(255,255,255,0.7)" /></td>
                    <td className="px-4 py-3 whitespace-nowrap" style={{ color: 'rgba(255,255,255,0.4)', fontSize: '0.75rem' }}>{fmtDate(r.submitted_at)}</td>
                  </tr>
                ))
            }
          </tbody>
        </table>
      </div>
    </div>
  );
}

// ── Deals KPI cards ───────────────────────────────────────────
function DealsKPIs({ students }) {
  const allDeals = students.flatMap(s => s.deals || []);

  const totalEver = allDeals.reduce((s, d) => s + num(d.total_amount), 0);

  // Best month by total_amount grouped by YYYY-MM of created_at
  const byMonth = {};
  allDeals.forEach(d => {
    if (!d.created_at) return;
    const month = d.created_at.slice(0, 7);
    byMonth[month] = (byMonth[month] || 0) + num(d.total_amount);
  });
  const bestMonth = Object.entries(byMonth).sort((a, b) => b[1] - a[1])[0] || null;

  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
      {/* כרטיסייה 1 — סה"כ כל הזמנים */}
      <div className="rounded p-5 flex items-center gap-4"
        style={{ background: 'rgba(253,211,36,0.07)', border: '1px solid rgba(253,211,36,0.2)' }}>
        <div className="flex-none h-12 w-12 rounded flex items-center justify-center text-2xl"
          style={{ background: 'rgba(253,211,36,0.12)' }}>
          💰
        </div>
        <div>
          <p className="text-xs font-semibold uppercase tracking-widest mb-1" style={{ color: 'rgba(253,211,36,0.6)' }}>
            סה״כ עסקאות — כל הזמנים
          </p>
          <p className="text-3xl font-black leading-none" style={{ color: 'var(--yellow)' }}>
            ₪{totalEver.toLocaleString('he-IL')}
          </p>
          <p className="text-xs mt-1" style={{ color: 'rgba(255,255,255,0.3)' }}>
            {allDeals.length} עסקאות · {students.length} תלמידים
          </p>
        </div>
      </div>

      {/* כרטיסייה 2 — החודש הכי טוב */}
      <div className="rounded p-5 flex items-center gap-4"
        style={{ background: 'rgba(99,204,89,0.07)', border: '1px solid rgba(99,204,89,0.2)' }}>
        <div className="flex-none h-12 w-12 rounded flex items-center justify-center text-2xl"
          style={{ background: 'rgba(99,204,89,0.12)' }}>
          🏆
        </div>
        <div>
          <p className="text-xs font-semibold uppercase tracking-widest mb-1" style={{ color: 'rgba(99,204,89,0.7)' }}>
            החודש הכי טוב
          </p>
          {bestMonth ? (
            <>
              <p className="text-3xl font-black leading-none" style={{ color: 'var(--st-good)' }}>
                ₪{bestMonth[1].toLocaleString('he-IL')}
              </p>
              <p className="text-xs mt-1" style={{ color: 'rgba(255,255,255,0.3)' }}>
                {fmtMonth(bestMonth[0] + '-01')}
              </p>
            </>
          ) : (
            <p className="text-2xl font-black" style={{ color: 'rgba(255,255,255,0.2)' }}>—</p>
          )}
        </div>
      </div>
    </div>
  );
}

// ── Deals Table ───────────────────────────────────────────────
function DealsTable({ students, onRefresh }) {
  const { getToken } = useAuth();
  const [search,      setSearch]      = useState('');
  const [sortKey,     setSortKey]     = useState('created_at');
  const [sortDir,     setSortDir]     = useState(-1);
  const [expandedRow, setExpandedRow] = useState(null);
  const [deletingId,  setDeletingId]  = useState(null); // id ממתין לאישור
  const [deleting,    setDeleting]    = useState(false);

  async function confirmDelete(id) {
    setDeleting(true);
    try {
      const token = await getToken().catch(() => null);
      const res = await fetch(`/api/admin/deals/${id}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) { const d = await res.json(); console.error('delete deal error:', d.error); }
      else if (onRefresh) onRefresh();
    } finally {
      setDeleting(false);
      setDeletingId(null);
    }
  }

  const allRows = useMemo(() => {
    const flat = students.flatMap(s =>
      (s.deals || []).map(d => ({ ...d, name: s.name }))
    );
    return flat.filter(r => !search || r.name?.toLowerCase().includes(search.toLowerCase()));
  }, [students, search]);

  // Group by month (YYYY-MM), months sorted newest-first
  // Within each month apply the selected sort
  const grouped = useMemo(() => {
    const byMonth = {};
    allRows.forEach(r => {
      let month = 'unknown';
      if (r.created_at) {
        const d = new Date(r.created_at);
        d.setMonth(d.getMonth() - 1); // דיווח תמיד על החודש הקודם
        month = d.toISOString().slice(0, 7);
      }
      if (!byMonth[month]) byMonth[month] = [];
      byMonth[month].push(r);
    });
    const monthsSorted = Object.keys(byMonth).sort((a, b) => b.localeCompare(a));
    return monthsSorted.map(month => {
      const rows = [...byMonth[month]].sort((a, b) => {
        const av = a[sortKey] ?? ''; const bv = b[sortKey] ?? '';
        if (!isNaN(Number(av)) && !isNaN(Number(bv))) return (Number(av) - Number(bv)) * sortDir;
        return String(av).localeCompare(String(bv), 'he') * sortDir;
      });
      const monthTotal    = rows.reduce((s, r) => s + num(r.total_amount), 0);
      const monthReceived = rows.reduce((s, r) => s + num(r.received_amount), 0);
      return { month, rows, monthTotal, monthReceived };
    });
  }, [allRows, sortKey, sortDir]);

  const totalAmount   = allRows.reduce((s, r) => s + num(r.total_amount), 0);
  const totalReceived = allRows.reduce((s, r) => s + num(r.received_amount), 0);

  const COLS = [
    { key: 'name',            label: 'שם',            align: 'right' },
    { key: 'created_at',      label: 'תאריך',         align: 'right', fmt: v => fmtDate(v) },
    { key: 'total_amount',    label: 'סכום עסקה',     align: 'left',  fmt: v => v != null ? `₪${num(v).toLocaleString('he-IL')}` : '—', color: 'var(--yellow)' },
    { key: 'received_amount', label: 'נכנס בפועל',    align: 'left',  fmt: v => v != null ? `₪${num(v).toLocaleString('he-IL')}` : '—', color: 'var(--st-good)' },
    { key: 'notes',           label: 'תיאור',         align: 'right', fmt: v => v || '—' },
    { key: 'next_rank',       label: 'הדרגה הבאה',   align: 'right', fmt: v => v || '—' },
    { key: '_delete',         label: '',              align: 'center' },
  ];

  function toggleSort(key) {
    if (sortKey === key) setSortDir(d => d * -1); else { setSortKey(key); setSortDir(-1); }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex items-center gap-2 rounded px-3 py-2 flex-1 min-w-[200px]"
          style={{ background: 'rgba(255,255,255,0.06)', border: '1px solid rgba(255,255,255,0.1)' }}>
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="rgba(255,255,255,0.35)" strokeWidth="2.5"><circle cx="11" cy="11" r="8"/><path d="m21 21-4.35-4.35"/></svg>
          <input value={search} onChange={e => setSearch(e.target.value)} placeholder="חיפוש לפי שם..."
            className="bg-transparent outline-none text-base w-full text-white placeholder:text-white/30" />
        </div>
        <span className="text-xs" style={{ color: 'rgba(255,255,255,0.3)' }}>
          {allRows.length} עסקאות · סה״כ: <span style={{ color: 'var(--yellow)', fontWeight: 700 }}>₪{totalAmount.toLocaleString('he-IL')}</span>
          {' · '}התקבל: <span style={{ color: 'var(--st-good)', fontWeight: 700 }}>₪{totalReceived.toLocaleString('he-IL')}</span>
        </span>
      </div>

      <div className="overflow-x-auto rounded" style={{ border: '1px solid rgba(255,255,255,0.07)' }}>
        {grouped.length === 0 ? (
          <div className="py-10 text-center text-base" style={{ color: 'rgba(255,255,255,0.25)' }}>אין נתונים</div>
        ) : (
          <table className="w-full text-base" style={{ borderCollapse: 'collapse', minWidth: 700 }}>
            <thead>
              <tr style={{ background: 'rgba(255,255,255,0.04)', borderBottom: '1px solid rgba(255,255,255,0.07)' }}>
                {COLS.map(col => (
                  <th key={col.key} onClick={() => toggleSort(col.key)}
                    className="px-3 py-3 cursor-pointer select-none hover:bg-white/5 transition whitespace-nowrap"
                    style={{ textAlign: col.align || 'right', color: sortKey === col.key ? 'var(--yellow)' : 'rgba(255,255,255,0.35)', fontSize: '0.75rem', fontWeight: 700, letterSpacing: '0.05em' }}>
                    {col.label}{sortKey === col.key && <span className="mr-1">{sortDir === -1 ? '↓' : '↑'}</span>}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {grouped.map(({ month, rows, monthTotal, monthReceived }) => (
                <>
                  {/* Month separator row */}
                  <tr key={`sep-${month}`} style={{ background: 'rgba(255,255,255,0.03)', borderTop: '2px solid rgba(255,255,255,0.08)', borderBottom: '1px solid rgba(255,255,255,0.06)' }}>
                    <td colSpan={COLS.length} className="px-4 py-2">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-bold uppercase tracking-widest" style={{ color: 'rgba(255,255,255,0.4)' }}>
                          {fmtMonth(month + '-01')}
                        </span>
                        <div className="flex items-center gap-4 text-xs" style={{ color: 'rgba(255,255,255,0.3)' }}>
                          <span>{rows.length} עסקאות</span>
                          <span style={{ color: 'var(--yellow)', fontWeight: 700 }}>₪{monthTotal.toLocaleString('he-IL')}</span>
                          {monthReceived > 0 && <span style={{ color: 'var(--st-good)', fontWeight: 700 }}>נכנס ₪{monthReceived.toLocaleString('he-IL')}</span>}
                        </div>
                      </div>
                    </td>
                  </tr>
                  {rows.map((r, i) => {
                    const rowId = `${r.user_id}-${r.id || r.created_at}`;
                    const isExpanded = expandedRow === rowId;
                    return (
                      <tr key={rowId}
                        style={{ borderBottom: '1px solid rgba(255,255,255,0.04)', background: i % 2 === 0 ? 'transparent' : 'rgba(255,255,255,0.015)' }}
                        className="hover:bg-white/[0.03] transition group">
                        {COLS.map(col => {
                          const val = r[col.key];

                          if (col.key === '_delete') {
                            const isPending = deletingId === r.id;
                            return (
                              <td key="_delete" className="px-3 py-2.5 whitespace-nowrap" style={{ textAlign: 'center' }}>
                                {isPending ? (
                                  <div className="flex items-center gap-1.5 justify-center">
                                    <button onClick={() => confirmDelete(r.id)} disabled={deleting}
                                      className="rounded-lg px-2 py-1 text-xs font-bold transition hover:opacity-80"
                                      style={{ background: 'rgba(239,79,64,0.2)', color: 'var(--st-bad)', border: '1px solid rgba(239,79,64,0.4)' }}>
                                      {deleting ? '...' : 'אשר'}
                                    </button>
                                    <button onClick={() => setDeletingId(null)}
                                      className="rounded-lg px-2 py-1 text-xs font-medium transition hover:bg-white/10"
                                      style={{ color: 'rgba(255,255,255,0.4)' }}>
                                      ביטול
                                    </button>
                                  </div>
                                ) : (
                                  <button onClick={() => setDeletingId(r.id)}
                                    className="p-1.5 rounded-lg transition hover:bg-red-500/10 opacity-0 group-hover:opacity-100"
                                    style={{ color: 'rgba(255,255,255,0.2)' }}
                                    title="בטל עסקה">
                                    <Trash2 size={13} />
                                  </button>
                                )}
                              </td>
                            );
                          }

                          if (col.key === 'notes') {
                            const text = val || '';
                            const isLong = text.length > 60;
                            return (
                              <td key={col.key} className="px-3 py-2.5" style={{ textAlign: 'right', color: text ? 'rgba(255,255,255,0.75)' : 'rgba(255,255,255,0.2)', fontSize: '0.875rem', maxWidth: 280 }}>
                                {!text ? '—' : isLong ? (
                                  <span>
                                    {isExpanded ? text : `${text.slice(0, 60)}...`}
                                    {' '}
                                    <button onClick={() => setExpandedRow(isExpanded ? null : rowId)}
                                      className="text-xs font-semibold hover:opacity-80 transition"
                                      style={{ color: 'var(--yellow)', background: 'none', border: 'none', cursor: 'pointer', padding: 0 }}>
                                      {isExpanded ? 'פחות' : 'עוד'}
                                    </button>
                                  </span>
                                ) : text}
                              </td>
                            );
                          }
                          const display = col.fmt ? col.fmt(val) : (val ?? '—');
                          return (
                            <td key={col.key} className="px-3 py-2.5 whitespace-nowrap"
                              style={{ textAlign: col.align || 'right', color: col.color || (val == null || val === '' ? 'rgba(255,255,255,0.25)' : 'rgba(255,255,255,0.8)'), fontSize: '0.875rem' }}>
                              {display}
                            </td>
                          );
                        })}
                      </tr>
                    );
                  })}
                </>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}

// ── Checklist View ────────────────────────────────────────────
function ChecklistView({ students, roadmap }) {
  const [search, setSearch] = useState('');
  const [expanded, setExpanded] = useState(null);

  const { phases, weeks, tasks } = roadmap;
  const totalTasks = tasks.length;

  const filtered = students.filter(s => !search || s.name?.toLowerCase().includes(search.toLowerCase()));

  function getProgress(completions) {
    if (!totalTasks) return 0;
    return Math.round((completions.length / totalTasks) * 100);
  }

  function getCurrentTask(completions) {
    const completedSet = new Set(completions);
    const sortedPhases = [...phases].sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0));
    for (const phase of sortedPhases) {
      const phaseWeeks = [...weeks].filter(w => w.phase_id === phase.id).sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0));
      for (const week of phaseWeeks) {
        const weekTasks = [...tasks].filter(t => t.week_id === week.id).sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0));
        for (const task of weekTasks) {
          if (!completedSet.has(task.id)) {
            return { phase: phase.title, week: week.title, task: task.title };
          }
        }
      }
    }
    return null;
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex items-center gap-2 rounded px-3 py-2 flex-1 min-w-[200px]"
          style={{ background: 'rgba(255,255,255,0.06)', border: '1px solid rgba(255,255,255,0.1)' }}>
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="rgba(255,255,255,0.35)" strokeWidth="2.5"><circle cx="11" cy="11" r="8"/><path d="m21 21-4.35-4.35"/></svg>
          <input value={search} onChange={e => setSearch(e.target.value)} placeholder="חיפוש לפי שם..."
            className="bg-transparent outline-none text-base w-full text-white placeholder:text-white/30" />
        </div>
        <span className="text-xs" style={{ color: 'rgba(255,255,255,0.3)' }}>{filtered.length} תלמידים · {totalTasks} משימות במפת הדרכים</span>
      </div>

      <div className="space-y-2">
        {filtered.map(s => {
          const pct     = getProgress(s.completions || []);
          const current = getCurrentTask(s.completions || []);
          const isOpen  = expanded === s.id;

          return (
            <div key={s.id} className="rounded overflow-hidden" style={{ background: 'rgb(var(--bg-surface))', border: '1px solid rgba(255,255,255,0.07)' }}>
              {/* Row */}
              <button className="w-full flex items-center gap-4 px-5 py-4 hover:bg-white/[0.02] transition text-right"
                onClick={() => setExpanded(isOpen ? null : s.id)}>
                <div className="flex-1 min-w-0">
                  <p className="font-semibold text-white text-base truncate">{s.name}</p>
                  {current ? (
                    <p className="text-xs mt-0.5 truncate" style={{ color: 'rgba(255,255,255,0.4)' }}>
                      {current.phase} · {current.week} · <span style={{ color: 'rgba(255,255,255,0.6)' }}>{current.task}</span>
                    </p>
                  ) : (
                    <p className="text-xs mt-0.5" style={{ color: 'var(--st-good)' }}>✓ השלים הכל</p>
                  )}
                </div>
                {/* Progress bar */}
                <div className="flex items-center gap-3 flex-none">
                  <div className="w-32 rounded-full overflow-hidden" style={{ height: 6, background: 'rgba(255,255,255,0.08)' }}>
                    <div style={{ width: `${pct}%`, height: '100%', background: pct === 100 ? 'var(--st-good)' : 'var(--yellow)', borderRadius: 999, transition: 'width 0.4s' }} />
                  </div>
                  <span className="text-base font-bold w-10 text-left" style={{ color: pct === 100 ? 'var(--st-good)' : 'var(--yellow)' }}>{pct}%</span>
                  <span className="text-xs" style={{ color: 'rgba(255,255,255,0.25)' }}>{(s.completions || []).length}/{totalTasks}</span>
                  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="rgba(255,255,255,0.3)" strokeWidth="2.5"
                    style={{ transition: 'transform 0.2s', transform: isOpen ? 'rotate(180deg)' : 'rotate(0deg)' }}>
                    <polyline points="6 9 12 15 18 9" />
                  </svg>
                </div>
              </button>

              {/* Expanded: per-phase breakdown */}
              {isOpen && (
                <div className="px-5 pb-4 space-y-3" style={{ borderTop: '1px solid rgba(255,255,255,0.05)' }}>
                  {[...phases].sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0)).map(phase => {
                    const phaseWeeks = [...weeks].filter(w => w.phase_id === phase.id).sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0));
                    const phaseTasks = phaseWeeks.flatMap(w => tasks.filter(t => t.week_id === w.id));
                    const phaseDone  = phaseTasks.filter(t => (s.completions || []).includes(t.id)).length;
                    const phaseTotal = phaseTasks.length;
                    const phasePct   = phaseTotal ? Math.round(phaseDone / phaseTotal * 100) : 0;
                    return (
                      <div key={phase.id} className="pt-3">
                        <div className="flex items-center justify-between mb-1.5">
                          <span className="text-[11px] font-bold uppercase tracking-wider" style={{ color: 'rgba(255,255,255,0.35)' }}>{phase.title}</span>
                          <span className="text-[11px]" style={{ color: phasePct === 100 ? 'var(--st-good)' : 'rgba(255,255,255,0.3)' }}>{phaseDone}/{phaseTotal}</span>
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {phaseWeeks.map(week => {
                            const weekTasks = [...tasks].filter(t => t.week_id === week.id);
                            const done = weekTasks.filter(t => (s.completions || []).includes(t.id)).length;
                            const all  = weekTasks.length;
                            const full = done === all && all > 0;
                            return (
                              <span key={week.id} className="rounded-lg px-2.5 py-1 text-[11px] font-medium"
                                style={{ background: full ? 'rgba(99,204,89,0.12)' : 'rgba(255,255,255,0.05)', border: `1px solid ${full ? 'rgba(99,204,89,0.3)' : 'rgba(255,255,255,0.08)'}`, color: full ? 'var(--st-good)' : 'rgba(255,255,255,0.5)' }}>
                                {full ? '✓ ' : ''}{week.title} ({done}/{all})
                              </span>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

// ── Shared admin table ────────────────────────────────────────
function AdminTable({ cols, rows, rowKey, sortKey, sortDir, onSort }) {
  return (
    <div className="overflow-x-auto rounded" style={{ border: '1px solid rgba(255,255,255,0.07)' }}>
      <table className="w-full text-base" style={{ borderCollapse: 'collapse', minWidth: 700 }}>
        <thead>
          <tr style={{ background: 'rgba(255,255,255,0.04)', borderBottom: '1px solid rgba(255,255,255,0.07)' }}>
            {cols.map(col => (
              <th key={col.key} onClick={() => onSort(col.key)}
                className="px-3 py-3 cursor-pointer select-none hover:bg-white/5 transition whitespace-nowrap"
                style={{ textAlign: col.align || 'right', color: sortKey === col.key ? 'var(--yellow)' : 'rgba(255,255,255,0.35)', fontSize: '0.75rem', fontWeight: 700, letterSpacing: '0.05em' }}>
                {col.label}{sortKey === col.key && <span className="mr-1">{sortDir === -1 ? '↓' : '↑'}</span>}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.length === 0
            ? <tr><td colSpan={cols.length} className="py-10 text-center text-base" style={{ color: 'rgba(255,255,255,0.25)' }}>אין נתונים</td></tr>
            : rows.map((r, i) => (
              <tr key={rowKey(r)} style={{ borderBottom: '1px solid rgba(255,255,255,0.04)', background: i % 2 === 0 ? 'transparent' : 'rgba(255,255,255,0.015)' }}
                className="hover:bg-white/[0.03] transition">
                {cols.map(col => {
                  const val = r[col.key];
                  const display = col.fmt ? col.fmt(val) : (val ?? '—');
                  return (
                    <td key={col.key} className="px-3 py-2.5 whitespace-nowrap"
                      style={{ textAlign: col.align || 'right', color: col.color || (val == null || val === '' ? 'rgba(255,255,255,0.25)' : 'rgba(255,255,255,0.8)'), fontSize: '0.875rem' }}>
                      {display}
                    </td>
                  );
                })}
              </tr>
            ))
          }
        </tbody>
      </table>
    </div>
  );
}

// ── Coming Soon placeholder ───────────────────────────────────
function ComingSoon({ label }) {
  return (
    <div className="flex flex-col items-center justify-center py-24 gap-3" style={{ border: '1px dashed rgba(255,255,255,0.1)', borderRadius: 8 }}>
      <p className="text-2xl font-bold text-white/20">{label}</p>
      <p className="text-base" style={{ color: 'rgba(255,255,255,0.2)' }}>בקרוב</p>
    </div>
  );
}

// ── Monthly Table ─────────────────────────────────────────────
const MT_COLS = [
  { key: 'name',                label: 'שם',              fmt: v => v,                          align: 'right' },
  { key: 'month',               label: 'חודש',            fmt: v => fmtMonth(v),                align: 'right' },
  { key: 'total_income',        label: 'הכנסה',           fmt: v => v != null ? `₪${num(v).toLocaleString('he-IL')}` : '—', align: 'left', color: 'var(--yellow)' },
  { key: 'net',                 label: 'נטו',             fmt: v => v != null ? `₪${num(v).toLocaleString('he-IL')}` : '—', align: 'left', color: 'var(--st-good)' },
  { key: 'total_new_deals',     label: 'עסקאות חדשות',   fmt: v => v != null ? `₪${num(v).toLocaleString('he-IL')}` : '—', align: 'left' },
  { key: 'retainers',          label: 'ריטיינרים',        fmt: v => v != null ? `₪${num(v).toLocaleString('he-IL')}` : '—', align: 'left' },
  { key: 'paid_ads',            label: 'ממומן',           fmt: v => v != null ? `₪${num(v).toLocaleString('he-IL')}` : '—', align: 'left' },
  { key: 'new_clients',         label: 'לקוחות חדשים',   fmt: v => v ?? '—', align: 'center' },
  { key: 'active_clients',      label: 'פעילים',          fmt: v => v ?? '—', align: 'center' },
  { key: 'leads',               label: 'לידים',           fmt: v => v ?? '—', align: 'center' },
  { key: 'sales_calls_set',     label: 'שיחות נקבעו',    fmt: v => v ?? '—', align: 'center' },
  { key: 'sales_calls_showed',  label: 'הגיעו',           fmt: v => v ?? '—', align: 'center' },
  { key: 'closings_count',      label: 'סגירות',          fmt: v => v ?? '—', align: 'center' },
  { key: 'current_rank',        label: 'דרגה',            fmt: v => v || '—', align: 'center' },
  { key: 'nps',                 label: 'NPS',             fmt: v => v ?? '—', align: 'center' },
];

function MonthlyTable({ students, onUpdateProfile }) {
  const [search,          setSearch]          = useState('');
  const [period,          setPeriod]          = useState('all');
  const [sortKey,         setSortKey]         = useState('month');
  const [sortDir,         setSortDir]         = useState(-1); // -1 = desc
  const [handled,         setHandled]         = useState(new Set()); // IDs שטופלו מקומית
  const [selectedStudent, setSelectedStudent] = useState(null);

  async function markHandled(rowId) {
    setHandled(prev => new Set([...prev, rowId]));
    await supabase.from('monthly_submissions').update({ nps_handled: true }).eq('id', rowId);
  }

  const allMonths = useMemo(() => {
    const months = new Set();
    students.forEach(s => (s.monthly || []).forEach(m => months.add(m.month?.slice(0, 7))));
    return [...months].sort().reverse();
  }, [students]);

  const rows = useMemo(() => {
    const flat = students.flatMap(s =>
      (s.monthly || []).map(m => ({
        ...m,
        name: s.name,
        net: num(m.total_income || m.amount) - num(m.software_expenses) - num(m.variable_expenses) - num(m.paid_ads),
      }))
    );

    return flat
      .filter(r => {
        if (search && !r.name?.toLowerCase().includes(search.toLowerCase())) return false;
        if (period !== 'all') {
          const rMonth = r.month?.slice(0, 7);
          if (period === 'month' && allMonths[0] && rMonth !== allMonths[0]) return false;
          if (period === '3m') {
            const cutoff = new Date(); cutoff.setMonth(cutoff.getMonth() - 3);
            if (new Date(r.month) < cutoff) return false;
          }
          if (period === '6m') {
            const cutoff = new Date(); cutoff.setMonth(cutoff.getMonth() - 6);
            if (new Date(r.month) < cutoff) return false;
          }
        }
        return true;
      })
      .sort((a, b) => {
        const av = a[sortKey] ?? '';
        const bv = b[sortKey] ?? '';
        if (typeof av === 'number' || !isNaN(Number(av))) return (Number(av) - Number(bv)) * sortDir;
        return String(av).localeCompare(String(bv), 'he') * sortDir;
      });
  }, [students, search, period, sortKey, sortDir, allMonths]);

  function toggleSort(key) {
    if (sortKey === key) setSortDir(d => d * -1);
    else { setSortKey(key); setSortDir(-1); }
  }

  const totalIncome = rows.reduce((s, r) => s + num(r.total_income || r.amount), 0);

  return (
    <div className="space-y-4">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex items-center gap-2 rounded px-3 py-2 flex-1 min-w-[180px]"
          style={{ background: 'rgba(255,255,255,0.06)', border: '1px solid rgba(255,255,255,0.1)' }}>
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="rgba(255,255,255,0.35)" strokeWidth="2.5">
            <circle cx="11" cy="11" r="8"/><path d="m21 21-4.35-4.35"/>
          </svg>
          <input value={search} onChange={e => setSearch(e.target.value)} placeholder="חיפוש לפי שם..."
            className="bg-transparent outline-none text-base w-full text-white placeholder:text-white/30" />
        </div>

        <div className="flex gap-1 p-1 rounded" style={{ background: 'rgba(255,255,255,0.05)' }}>
          {[
            { k: 'all',   l: 'כל הזמן' },
            { k: 'month', l: 'חודש אחרון' },
            { k: '3m',    l: '3 חודשים' },
            { k: '6m',    l: '6 חודשים' },
          ].map(t => (
            <button key={t.k} onClick={() => setPeriod(t.k)}
              className="rounded-lg px-3 py-1.5 text-xs font-semibold transition whitespace-nowrap"
              style={{ background: period === t.k ? 'rgba(255,255,255,0.12)' : 'transparent', color: period === t.k ? 'white' : 'rgba(255,255,255,0.35)' }}>
              {t.l}
            </button>
          ))}
        </div>

        <div className="text-xs" style={{ color: 'rgba(255,255,255,0.3)' }}>
          {rows.length} דיווחים · הכנסה כוללת: <span style={{ color: 'var(--yellow)', fontWeight: 700 }}>₪{totalIncome.toLocaleString('he-IL')}</span>
        </div>
      </div>

      {/* Modal — full MonthlyPanel for selected student */}
      {selectedStudent && (
        <div style={{ position:'fixed', inset:0, background:'rgba(0,0,0,0.72)', zIndex:1000, display:'flex', alignItems:'flex-start', justifyContent:'center', padding:'40px 16px', overflowY:'auto' }}
          onClick={() => setSelectedStudent(null)}>
          <div style={{ background:'rgb(var(--bg-surface))', borderRadius:8, width:'100%', maxWidth:860, border:'1px solid rgba(255,255,255,0.1)', boxShadow:'0 24px 80px rgba(0,0,0,0.7)', marginBottom:40 }}
            dir="rtl" onClick={e => e.stopPropagation()}>
            <div style={{ display:'flex', alignItems:'center', justifyContent:'space-between', padding:'16px 20px', borderBottom:'1px solid rgba(255,255,255,0.07)', position:'sticky', top:0, background:'rgb(var(--bg-surface))', borderRadius:'20px 20px 0 0', zIndex:1 }}>
              <div>
                <p style={{ fontWeight:800, fontSize:'1.0625rem', color:'white' }}>{selectedStudent.name}</p>
                <p style={{ fontSize:'0.6875rem', color:'rgba(255,255,255,0.35)', marginTop:2 }}>דיווח חודשי מלא</p>
              </div>
              <button onClick={() => setSelectedStudent(null)}
                style={{ background:'rgba(255,255,255,0.07)', border:'1px solid rgba(255,255,255,0.12)', borderRadius:8, width:32, height:32, cursor:'pointer', color:'rgba(255,255,255,0.5)', fontSize:'1.125rem', display:'flex', alignItems:'center', justifyContent:'center' }}>×</button>
            </div>
            <MonthlyPanel
              monthly={selectedStudent.monthly || []}
              studentId={selectedStudent.id}
              enrolled_at={selectedStudent.enrolled_at}
              total_paid={selectedStudent.total_paid}
              onUpdateProfile={onUpdateProfile || (() => {})}
            />
          </div>
        </div>
      )}

      {/* Table */}
      <div className="overflow-x-auto rounded" style={{ border: '1px solid rgba(255,255,255,0.07)' }}>
        <table className="w-full text-base" style={{ borderCollapse: 'collapse', minWidth: 900 }}>
          <thead>
            <tr style={{ background: 'rgba(255,255,255,0.04)', borderBottom: '1px solid rgba(255,255,255,0.07)' }}>
              {MT_COLS.map(col => (
                <th key={col.key} onClick={() => toggleSort(col.key)}
                  className="px-3 py-3 cursor-pointer select-none hover:bg-white/5 transition whitespace-nowrap"
                  style={{ textAlign: col.align || 'right', color: sortKey === col.key ? 'var(--yellow)' : 'rgba(255,255,255,0.35)', fontSize: '0.75rem', fontWeight: 700, letterSpacing: '0.05em', userSelect: 'none' }}>
                  {col.label}
                  {sortKey === col.key && <span className="mr-1">{sortDir === -1 ? '↓' : '↑'}</span>}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 ? (
              <tr><td colSpan={MT_COLS.length} className="py-10 text-center text-base" style={{ color: 'rgba(255,255,255,0.25)' }}>אין נתונים</td></tr>
            ) : rows.map((r, i) => (
              <tr key={`${r.user_id}-${r.month}-${i}`}
                style={{ borderBottom: '1px solid rgba(255,255,255,0.04)', background: i % 2 === 0 ? 'transparent' : 'rgba(255,255,255,0.015)' }}
                className="hover:bg-white/[0.03] transition">
                {MT_COLS.map(col => {
                  const val = r[col.key];
                  const display = col.fmt(val);
                  if (col.key === 'name') {
                    const student = students.find(s => s.id === r.user_id);
                    return (
                      <td key="name" className="px-3 py-2.5 whitespace-nowrap">
                        <button
                          onClick={() => student && setSelectedStudent(student)}
                          style={{ background:'none', border:'none', padding:0, cursor: student ? 'pointer' : 'default', color:'white', fontWeight:500, fontSize:'0.8125rem', textDecoration: student ? 'underline' : 'none', textDecorationColor:'rgba(253,211,36,0.5)', textUnderlineOffset:3 }}
                          title={student ? 'לחץ לצפייה בדיווח המלא' : ''}
                        >
                          {display}
                        </button>
                      </td>
                    );
                  }
                  return (
                    <td key={col.key} className="px-3 py-2.5 whitespace-nowrap"
                      style={{ textAlign: col.align || 'right', color: col.color || (val == null || val === '' || val === '—' ? 'rgba(255,255,255,0.25)' : 'rgba(255,255,255,0.8)'), fontSize: '0.875rem' }}>
                      {col.key === 'current_rank' && val ? (
                        <span className="rounded-md px-2 py-0.5 text-[11px] font-bold"
                          style={{ background: getRankColor(val) + '20', color: getRankColor(val), border: `1px solid ${getRankColor(val)}40` }}>
                          {val}
                        </span>
                      ) : col.key === 'nps' && val != null && val !== '' ? (
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6 }}>
                          <span className="rounded-md px-2 py-0.5 text-xs font-bold"
                            style={{
                              background: Number(val) <= 8 ? 'rgba(239,79,64,0.18)' : 'rgba(99,204,89,0.15)',
                              color:      Number(val) <= 8 ? 'var(--st-bad)'              : 'var(--st-good)',
                              border:     `1px solid ${Number(val) <= 8 ? 'rgba(239,79,64,0.4)' : 'rgba(99,204,89,0.35)'}`,
                            }}>
                            {Number(val) <= 8 && !r.nps_handled && !handled.has(r.id) && '⚠️ '}{val}
                          </span>
                          {Number(val) <= 8 && (
                            r.nps_handled || handled.has(r.id) ? (
                              <span className="text-[11px] font-semibold" style={{ color: 'var(--st-good)' }}>✓ טופל</span>
                            ) : (
                              <button
                                onClick={() => markHandled(r.id)}
                                className="rounded-md px-2 py-0.5 text-[11px] font-semibold transition hover:opacity-80"
                                style={{ background: 'rgba(99,204,89,0.12)', color: 'var(--st-good)', border: '1px solid rgba(99,204,89,0.3)' }}>
                                סמן טופל
                              </button>
                            )
                          )}
                        </div>
                      ) : display}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

// ── Main ─────────────────────────────────────────────────────
export default function AdminStudents() {
  const { user } = useUser();
  const { getToken } = useAuth();
  const [students,      setStudents]      = useState([]);
  const [loading,       setLoading]       = useState(true);
  const [error,         setError]         = useState(null);
  const [filter,        setFilter]        = useState('all');
  const [openStudentId, setOpenStudentId] = useState(null);
  const [roadmap,       setRoadmap]       = useState({ phases: [], weeks: [], tasks: [] });
  const [unpostedCount, setUnpostedCount] = useState({ wins: 0, deals: 0 });
  const location = useLocation();
  const view = location.pathname.includes('/monthly')   ? 'monthly'
             : location.pathname.includes('/wins')      ? 'wins'
             : location.pathname.includes('/deals')     ? 'deals'
             : location.pathname.includes('/checklist') ? 'checklist'
             : 'students';

  function toggleStudent(id) {
    setOpenStudentId(prev => prev === id ? null : id);
  }

  const isUnauthorized = user && user.id !== ADMIN_ID;

  async function fetchStudents() {
    setLoading(true); setError(null);
    try {
      const token = await getToken().catch(() => null);
      const r = await fetch('/api/admin/students', {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!r.ok) { const d = await r.json(); throw new Error(d.error || `HTTP ${r.status}`); }
      const { students: s, roadmap: rm } = await r.json();
      setStudents(s || []);
      if (rm) setRoadmap(rm);
    } catch (e) { setError(e.message); }
    finally { setLoading(false); }
  }

  useEffect(() => { fetchStudents(); checkUnposted(); }, []);

  async function checkUnposted() {
    try {
      const since = new Date(Date.now() - 7 * 24 * 3600000).toISOString();
      const [wRes, dRes] = await Promise.all([
        supabase.from('sunday_wins').select('id', { count: 'exact', head: true }).is('slack_posted_at', null).gte('created_at', since),
        supabase.from('deals').select('id', { count: 'exact', head: true }).is('slack_posted_at', null).gte('created_at', since),
      ]);
      setUnpostedCount({ wins: wRes.count || 0, deals: dRes.count || 0 });
    } catch (e) {
      console.error('checkUnposted error:', e);
    }
  }

  // ── Realtime: רענון פאנל כשמגיע דיווח חדש ─────────────────
  useEffect(() => {
    const channel = supabase
      .channel('admin-monthly-realtime')
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'monthly_submissions' }, () => {
        fetchStudents();
      })
      .subscribe();
    return () => { supabase.removeChannel(channel); };
  }, []);

  async function updateProfile(userId, updates) {
    setStudents(prev => prev.map(s => s.id === userId ? { ...s, ...updates } : s));
    await fetch(`/api/admin/students/${userId}/profile`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${await getToken().catch(() => null)}` },
      body: JSON.stringify(updates),
    });
  }

  const handleHealthChange = (userId, health) => updateProfile(userId, { health_status: health });

  async function handleApproveRank(request) {
    await fetch('/api/slack/rank-upgrade', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: request.first_name, current_rank: request.current_rank, proposed_rank: request.proposed_rank, avg_income: request.avg_income }),
    }).catch(() => {});
    await fetchStudents();
  }

  const active    = students.filter(s => s.is_active !== false);
  const archived  = students.filter(s => s.is_active === false);
  const alertList = active.filter(s => s.rank_request || s.has_revenue_drop || s.missing_report);
  const noData    = active.filter(s => !s.has_data);
  const displayed = filter === 'alerts' ? alertList : filter === 'no-data' ? noData : active;

  function StudentList({ list }) {
    return (
      <div className="space-y-2 w-full">
        {list.map(s => (
          <StudentCard
            key={s.id}
            student={s}
            onHealthChange={handleHealthChange}
            onApproveRank={handleApproveRank}
            onUpdateProfile={updateProfile}
          />
        ))}
      </div>
    );
  }

  if (isUnauthorized) {
    return (
      <div className="flex h-64 items-center justify-center text-base" style={{ color: 'rgba(255,255,255,0.3)' }}>
        אין גישה
      </div>
    );
  }

  return (
    <div className="w-full space-y-5" dir="rtl">

      {/* Header */}
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold text-white">
            {{ students: 'תלמידים', monthly: 'נתונים חודשיים', wins: 'נצחונות שבועיים', deals: 'עסקאות חדשות', checklist: 'צ׳קליסט' }[view]}
          </h1>
          <p className="text-base mt-0.5" style={{ color: 'rgba(255,255,255,0.35)' }}>
            {active.length} פעילים · {archived.length} בארכיון
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button onClick={fetchStudents} disabled={loading}
            className="flex items-center gap-2 rounded px-4 py-2 text-base font-semibold transition hover:opacity-80"
            style={{ background: 'rgba(255,255,255,0.07)', border: '1px solid rgba(255,255,255,0.12)', color: 'rgba(255,255,255,0.7)' }}>
            <RefreshCw size={14} className={loading ? 'animate-spin' : ''} />
            רענן
          </button>
        </div>
      </div>

      {/* KPI cards — students view only */}
      {view === 'students' && students.length > 0 && (() => {
        const withPaid     = students.filter(s => s.total_paid != null);
        const withEnrolled = students.filter(s => s.enrolled_at);
        const totalRevenue = withPaid.reduce((s, x) => s + (x.total_paid || 0), 0);
        const avgLTV       = withPaid.length ? Math.round(totalRevenue / withPaid.length) : null;
        const avgMonths    = withEnrolled.length
          ? Math.round(withEnrolled.reduce((s, x) => s + (monthsAgo(x.enrolled_at) || 0), 0) / withEnrolled.length)
          : null;
        const topStudent = withPaid.length ? [...withPaid].sort((a, b) => (b.total_paid || 0) - (a.total_paid || 0))[0] : null;
        return (
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {[
              { l: 'הכנסות מהתוכנית', v: totalRevenue > 0 ? `₪${totalRevenue.toLocaleString('he-IL')}` : '—', c: 'var(--yellow)', sub: `${withPaid.length} תלמידים` },
              { l: 'ממוצע LTV',        v: avgLTV ? `₪${avgLTV.toLocaleString('he-IL')}` : '—',               c: 'var(--st-good)', sub: 'שווי לקוח ממוצע' },
              { l: 'ממוצע שהות',       v: avgMonths != null ? `${avgMonths} חודשים` : '—',                    c: '#a78bfa', sub: `${withEnrolled.length} עם תאריך` },
              { l: 'הכי רווחי',         v: topStudent ? `₪${(topStudent.total_paid || 0).toLocaleString('he-IL')}` : '—', c: '#38bdf8', sub: topStudent?.name || '' },
            ].map(({ l, v, c, sub }) => (
              <div key={l} className="rounded p-4"
                style={{ background: 'rgb(var(--bg-surface))', border: '1px solid rgba(255,255,255,0.07)' }}>
                <p className="text-[11px] uppercase tracking-wider mb-1.5" style={{ color: 'rgba(255,255,255,0.28)' }}>{l}</p>
                <p className="text-xl font-black leading-none" style={{ color: c }}>{v}</p>
                {sub && <p className="text-[11px] mt-1 truncate" style={{ color: 'rgba(255,255,255,0.28)' }}>{sub}</p>}
              </div>
            ))}
          </div>
        );
      })()}

      {/* Slack unposted alert */}
      {(unpostedCount.wins > 0 || unpostedCount.deals > 0) && (
        <div className="flex items-center gap-3 rounded px-4 py-3" style={{ background:'rgba(239,79,64,0.08)', border:'1px solid rgba(239,79,64,0.25)' }}>
          <span style={{ color:'var(--st-bad)', fontSize:'0.8125rem', fontWeight:600 }}>
            ⚠️ לא פורסם לסלאק:
            {unpostedCount.wins > 0 && ` ${unpostedCount.wins} נצחונות`}
            {unpostedCount.wins > 0 && unpostedCount.deals > 0 && ' ·'}
            {unpostedCount.deals > 0 && ` ${unpostedCount.deals} עסקאות`}
            {' — '}הCron יפרסם ב-09:00, או פרסם ידנית מהפאנל.
          </span>
        </div>
      )}

      {/* Alert banners — students view only */}
      {view === 'students' && alertList.length > 0 && (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
          {[
            { icon: ArrowUp,      color: 'var(--yellow)', count: students.filter(s => s.rank_request).length,     label: 'שדרוג דרגה ממתין' },
            { icon: TrendingDown, color: 'var(--st-bad)', count: students.filter(s => s.has_revenue_drop).length, label: 'ירידה בהכנסות' },
            { icon: Calendar,     color: 'var(--st-warn)', count: students.filter(s => s.missing_report).length,   label: 'חסר דיווח חודשי' },
          ].filter(a => a.count > 0).map(a => (
            <div key={a.label} className="flex items-center gap-3 rounded px-4 py-3"
              style={{ background: a.color + '12', border: `1px solid ${a.color}30` }}>
              <a.icon size={16} style={{ color: a.color, flexShrink: 0 }} />
              <div>
                <p className="text-lg font-black leading-none" style={{ color: a.color }}>{a.count}</p>
                <p className="text-[11px] mt-0.5" style={{ color: 'rgba(255,255,255,0.45)' }}>{a.label}</p>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Filter — only in students view */}
      {view === 'students' && <div className="flex gap-1 p-1 rounded w-fit" style={{ background: 'rgba(255,255,255,0.05)' }}>
        {[
          { k: 'all',      l: `כולם (${active.length})` },
          { k: 'alerts',   l: `התראות (${alertList.length})` },
          { k: 'no-data',  l: `ללא נתונים (${noData.length})` },
        ].map(t => (
          <button key={t.k} onClick={() => setFilter(t.k)}
            className="rounded-lg px-3 py-1.5 text-xs font-semibold transition whitespace-nowrap"
            style={{ background: filter === t.k ? 'rgba(255,255,255,0.12)' : 'transparent', color: filter === t.k ? 'white' : 'rgba(255,255,255,0.35)' }}>
            {t.l}
          </button>
        ))}
      </div>}

      {/* Error */}
      {error && (
        <div className="rounded px-5 py-4"
          style={{ background: 'rgba(239,79,64,0.08)', border: '1px solid rgba(239,79,64,0.2)' }}>
          <p className="text-base font-semibold" style={{ color: 'var(--st-bad)' }}>שגיאה בטעינה: {error}</p>
          {error.includes('CLERK_SECRET_KEY') && (
            <p className="text-xs mt-1" style={{ color: 'rgba(252,165,165,0.6)' }}>הוסף CLERK_SECRET_KEY ל-.env</p>
          )}
        </div>
      )}

      {/* Sub-page views */}
      {view === 'monthly'   && !loading && <MonthlyTable   students={students.filter(s => s.is_active !== false)} onUpdateProfile={updateProfile} />}
      {view === 'wins'      && !loading && <WeeklyWinsTable students={students.filter(s => s.is_active !== false)} />}
      {view === 'deals'     && !loading && <>
        <DealsKPIs   students={students.filter(s => s.is_active !== false)} />
        <DealsTable  students={students.filter(s => s.is_active !== false)} onRefresh={fetchStudents} />
      </>}
      {view === 'checklist' && !loading && <ChecklistView   students={students.filter(s => s.is_active !== false)} roadmap={roadmap} />}

      {/* Student list view */}
      {view === 'students' && (loading ? (
        <div className="space-y-2">
          {[1, 2, 3, 4, 5].map(i => (
            <div key={i} className="h-16 rounded animate-pulse" style={{ background: 'rgb(var(--bg-surface))' }} />
          ))}
        </div>
      ) : displayed.length === 0 ? (
        <div className="rounded p-12 text-center" style={{ border: '1px dashed rgba(255,255,255,0.1)' }}>
          <Users size={32} style={{ color: 'rgba(255,255,255,0.1)', margin: '0 auto 12px' }} />
          <p className="text-base" style={{ color: 'rgba(255,255,255,0.3)' }}>
            {filter === 'all' ? 'אין תלמידים' : 'אין תלמידים בקטגוריה זו'}
          </p>
        </div>
      ) : (
        <StudentList list={displayed} />
      ))}

      {/* Archive */}
      {view === 'students' && !loading && archived.length > 0 && (
        <details className="group">
          <summary className="flex items-center gap-2 cursor-pointer list-none py-2 px-1 rounded-lg hover:bg-white/5 transition"
            style={{ color: 'rgba(255,255,255,0.3)' }}>
            <Archive size={13} />
            <span className="text-xs font-semibold">ארכיון ({archived.length} תלמידים)</span>
            <ChevronDown size={12} className="group-open:rotate-180 transition-transform mr-auto" />
          </summary>
          <div className="mt-2 opacity-60">
            <StudentList list={archived} />
          </div>
        </details>
      )}
    </div>
  );
}
