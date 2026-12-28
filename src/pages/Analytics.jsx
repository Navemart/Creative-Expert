import { useState, useEffect, useMemo, useRef } from 'react';
import { useTrackPage } from '../hooks/useTrack.js';
import { useUser } from '@clerk/clerk-react';
import { useNavigate } from 'react-router-dom';
import { supabase } from '../lib/supabase.js';
import { lastYearStart } from '../lib/revenuePeriod.js';
import {
  Loader2, TrendingUp, Users, Target, FileText, DollarSign,
  BarChart3, AlertCircle, CheckCircle2, Clock, Smartphone,
  ArrowUpRight, ArrowDownRight, Minus, Pencil, Check, X,
  ChevronLeft, ChevronRight, ChevronDown, Sparkles,
} from 'lucide-react';
import {
  LineChart, Line, BarChart, Bar, ComposedChart, AreaChart, Area,
  XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid, Cell,
} from 'recharts';

// ── Helpers ─────────────────────────────────────────────────────
const MONTH_HE = ['ינואר','פברואר','מרץ','אפריל','מאי','יוני','יולי','אוגוסט','ספטמבר','אוקטובר','נובמבר','דצמבר'];
function fmtMonth(d)  { if (!d) return '—'; const dt = new Date(d); return `${MONTH_HE[dt.getUTCMonth()]} ${dt.getUTCFullYear()}`; }
function shortMonth(d){ if (!d) return ''; const dt = new Date(d); return MONTH_HE[dt.getUTCMonth()].slice(0, 3); }
function fmtILS(n)    { const v = Number(n); if (!v && v !== 0) return '—'; if (v >= 1_000_000) return `₪${(v/1_000_000).toFixed(1)}M`; if (v >= 1_000) return `₪${Math.round(v/1_000)}K`; return '₪'+Math.round(v).toLocaleString('he-IL'); }
function fmtFull(n)   { const v = Number(n); if (isNaN(v) || v === 0) return '—'; const abs = Math.abs(Math.round(v)).toLocaleString('he-IL'); return v < 0 ? `-₪${abs}` : `₪${abs}`; }
function fmtFullZero(n){ const v = Number(n); if (isNaN(v)) return '—'; const abs = Math.abs(Math.round(v)).toLocaleString('he-IL'); return v < 0 ? `-₪${abs}` : `₪${abs}`; }
function num(v)       { const n = Number(v); return isNaN(n) ? 0 : n; }
function fmtDate(d)   { if (!d) return '—'; return new Date(d).toLocaleDateString('he-IL', { day:'numeric', month:'short', year:'2-digit' }); }

function computeClientPaid(c) {
  const plan = c.installment_plan;
  if (plan?.length) return plan.filter(i => i.paid).reduce((s,i) => s + Math.round((parseFloat(i.percentage)||0)/100*(c.deal_amount||0)), 0);
  return c.paid_amount || 0;
}

// ── Metrics config (overview chart) ─────────────────────────────
const METRICS = [
  { key: 'deals',         label: 'כסף בעסקאות חדשות', color: 'var(--yellow)',  format: 'ils' },
  { key: 'income',        label: 'הכנסה בפועל',        color: 'var(--st-good)',  format: 'ils' },
  { key: 'expenses',      label: 'הוצאות',              color: 'var(--st-bad)',  format: 'ils' },
  { key: 'netProfit',     label: 'רווח נטו',            color: 'var(--st-good)',  format: 'ils' },
  { key: 'newClients',    label: 'לקוחות חדשים',        color: '#818cf8',  format: 'count' },
  { key: 'activeClients', label: 'לקוחות פעילים',       color: '#38bdf8',  format: 'count' },
];

// ── Chart shared ────────────────────────────────────────────────
const GRID = <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.04)" vertical={false} />;

// ── Stage metrics config ─────────────────────────────────────────
const STAGE_METRICS = {
  highlight: [
    { key:'חשיפה',   label:'חשיפה',           color:'#38bdf8' },
    { key:'עוקבים',  label:'עוקבים',           color:'#e1306c' },
    { key:'פוסטים',  label:'פוסטים שפורסמו',  color:'var(--yellow)' },
  ],
  lead: [
    { key:'הצעות',          label:'הצעות',          color:'var(--yellow)' },
    { key:'שיחות',          label:'שיחות שנקבעו',   color:'rgb(99,102,241)' },
    { key:'הגיעו לשיחות',  label:'הגיעו לשיחות',  color:'#a78bfa' },
    { key:'עסקאות שנסגרו', label:'עסקאות שנסגרו', color:'var(--st-good)' },
  ],
  control: [
    { key:'עסקאות חדשות', label:'עסקאות חדשות', color:'var(--yellow)', format:'ils' },
    { key:'הכנסה בפועל',  label:'הכנסה בפועל',  color:'var(--st-good)', format:'ils' },
  ],
};

// ── Tabs ────────────────────────────────────────────────────────
const TABS = [
  { k:'overview',  l:'סקירה כללית' },
  { k:'highlight', l:'לבלוט' },
  { k:'lead',      l:'להוביל' },
  { k:'control',   l:'לשלוט' },
  { k:'deliver',   l:'לספק' },
];

function TabsBar({ value, onChange }) {
  return (
    <div className="flex gap-1 overflow-x-auto" style={{ borderBottom:'1px solid rgba(255,255,255,0.08)', scrollbarWidth:'none' }}>
      {TABS.map(t => (
        <button key={t.k} onClick={() => onChange(t.k)}
          className="pb-3 px-3 sm:px-4 text-sm sm:text-base font-semibold transition-all relative flex-none"
          style={{ color: value===t.k ? 'white' : 'rgba(255,255,255,0.35)' }}>
          {t.l}
          {value===t.k && <span className="absolute bottom-0 left-0 right-0 h-0.5 rounded-full" style={{ background:'var(--yellow)' }} />}
        </button>
      ))}
    </div>
  );
}

// ── Stage header ────────────────────────────────────────────────
function StageHeader({ title, sub }) {
  return (
    <div>
      <h2 className="text-xl font-bold text-white">{title}</h2>
      {sub && <p className="text-sm mt-1 leading-relaxed" style={{ color:'rgba(255,255,255,0.38)' }}>{sub}</p>}
    </div>
  );
}

// ── Range picker ────────────────────────────────────────────────
const RANGES = [{ k:'3m', l:'3M' }, { k:'6m', l:'6M' }, { k:'12m', l:'12M' }];
function RangePicker({ value, onChange }) {
  return (
    <div className="flex gap-0.5 p-0.5" style={{ borderRadius:'var(--radius)', background:'rgba(255,255,255,0.05)', border:'1px solid rgba(255,255,255,0.08)' }}>
      {RANGES.map(r => (
        <button key={r.k} onClick={() => onChange(r.k)}
          className="px-3 py-1 text-xs font-bold transition-all"
          style={{ borderRadius:'var(--radius)', background: value===r.k ? 'rgba(255,255,255,0.12)' : 'transparent', color: value===r.k ? 'white' : 'rgba(255,255,255,0.32)' }}>
          {r.l}
        </button>
      ))}
    </div>
  );
}

// ── Section card ────────────────────────────────────────────────
function Section({ title, sub, right, children, noPad }) {
  return (
    <div style={{ borderRadius:'var(--radius)', background:'rgb(var(--bg-surface))', border:'1px solid rgba(255,255,255,0.07)' }}>
      <div className={`flex items-center justify-between ${noPad ? 'px-5 pt-5' : 'px-5 pt-5'}`}>
        <div>
          <h2 className="text-base font-bold text-white">{title}</h2>
          {sub && <p className="text-[11px] mt-0.5" style={{ color:'rgba(255,255,255,0.28)' }}>{sub}</p>}
        </div>
        {right}
      </div>
      <div className={noPad ? 'pt-4' : 'p-5 pt-4'}>{children}</div>
    </div>
  );
}

// ── Metric card (secondary KPI) ─────────────────────────────────
function MetricCard({ label, value, sub, color }) {
  return (
    <div className="p-4 text-center" style={{ borderRadius:'var(--radius)', background:'rgba(255,255,255,0.04)', border:'1px solid rgba(255,255,255,0.07)' }}>
      <p className="text-[11px] uppercase tracking-widest mb-2" style={{ color:'rgba(255,255,255,0.28)' }}>{label}</p>
      <p className="text-2xl font-black leading-none" style={{ color: color || 'white' }}>{value}</p>
      {sub && <p className="text-[11px] mt-1.5" style={{ color:'rgba(255,255,255,0.28)' }}>{sub}</p>}
    </div>
  );
}

// ── Coming soon state ────────────────────────────────────────────
function ComingSoonState({ title, message }) {
  return (
    <div className="p-16 flex flex-col items-center gap-4 text-center" style={{ borderRadius:'var(--radius)', background:'rgb(var(--bg-surface))', border:'1px solid rgba(255,255,255,0.07)' }}>
      <div className="w-14 h-14 flex items-center justify-center" style={{ borderRadius:'var(--radius)', background:'rgba(253,211,36,0.08)', border:'1px solid rgba(253,211,36,0.15)' }}>
        <Sparkles size={24} style={{ color:'rgba(253,211,36,0.6)' }} />
      </div>
      <div>
        <p className="text-base font-bold text-white mb-1.5">{title}</p>
        <p className="text-sm leading-relaxed max-w-xs" style={{ color:'rgba(255,255,255,0.35)' }}>{message}</p>
      </div>
    </div>
  );
}

// ── Empty chart state ────────────────────────────────────────────
function EmptyChartState({ message }) {
  return (
    <div className="flex items-center justify-center" style={{ height:300 }}>
      <p className="text-sm" style={{ color:'rgba(255,255,255,0.22)' }}>{message}</p>
    </div>
  );
}

// ── Funnel bar ──────────────────────────────────────────────────
function FunnelRow({ label, value, total, color, sub }) {
  const pct = total > 0 ? Math.min(100, Math.round(value/total*100)) : (value > 0 ? 100 : 0);
  return (
    <div className="mb-4">
      <div className="flex justify-between items-center mb-1.5">
        <span className="text-xs font-medium" style={{ color:'rgba(255,255,255,0.65)' }}>{label}</span>
        <div className="flex items-center gap-2">
          <span className="text-xs" style={{ color:'rgba(255,255,255,0.35)' }}>{sub}</span>
          <span className="text-base font-bold text-white">{value}</span>
        </div>
      </div>
      <div className="rounded-full h-2" style={{ background:'rgba(255,255,255,0.06)' }}>
        <div className="rounded-full h-2 transition-all duration-500" style={{ width:`${pct}%`, background:color }} />
      </div>
    </div>
  );
}

// ── Main Chart Tooltip (overview) ────────────────────────────────
function MainChartTooltip({ active, payload, label }) {
  if (!active || !payload?.length) return null;
  const d = payload[0]?.payload;
  return (
    <div className="rounded px-4 py-3 shadow-xl" style={{ background:'rgba(8,9,22,0.97)', border:'1px solid rgba(255,255,255,0.12)', minWidth:180, direction:'rtl' }}>
      <p className="text-xs font-bold mb-2" style={{ color:'rgba(255,255,255,0.55)' }}>{d?.fullMonth}</p>
      {payload.map(p => {
        const m = METRICS.find(x => x.key === p.dataKey);
        if (p.value == null) return null;
        const val = m?.format === 'ils' ? fmtFull(p.value) : p.value;
        return (
          <div key={p.dataKey} className="flex items-center justify-between gap-4 mb-1">
            <span className="text-[11px]" style={{ color:'rgba(255,255,255,0.45)' }}>{m?.label}</span>
            <span className="text-xs font-bold" style={{ color: p.color }}>{val}</span>
          </div>
        );
      })}
    </div>
  );
}

// ── Generic stage chart tooltip ──────────────────────────────────
function StageTooltip({ active, payload, ilsFormat }) {
  if (!active || !payload?.length) return null;
  const d = payload[0]?.payload;
  return (
    <div className="rounded px-4 py-3 shadow-xl" style={{ background:'rgba(8,9,22,0.97)', border:'1px solid rgba(255,255,255,0.12)', minWidth:160, direction:'rtl' }}>
      <p className="text-xs font-bold mb-2" style={{ color:'rgba(255,255,255,0.55)' }}>{d?.fullMonth}</p>
      {payload.map(p => {
        if (p.value == null) return null;
        const val = ilsFormat ? fmtFull(p.value) : (typeof p.value === 'number' ? p.value.toLocaleString('he-IL') : p.value);
        return (
          <div key={p.dataKey} className="flex items-center justify-between gap-4 mb-1">
            <span className="text-[11px]" style={{ color:'rgba(255,255,255,0.45)' }}>{p.dataKey}</span>
            <span className="text-xs font-bold" style={{ color: p.color }}>{val}</span>
          </div>
        );
      })}
    </div>
  );
}

// ── Stage metrics dropdown ───────────────────────────────────
function StageMetricsDropdown({ stageKey, active, setActive, open, setOpen, refProp }) {
  const metrics = STAGE_METRICS[stageKey] || [];
  function toggle(key) {
    setActive(prev => prev.includes(key) ? (prev.length > 1 ? prev.filter(k => k !== key) : prev) : [...prev, key]);
  }
  return (
    <div className="relative" ref={refProp}>
      <button
        onClick={() => setOpen(v => !v)}
        className="flex items-center gap-1.5 px-3.5 py-2 text-sm font-semibold transition-all"
        style={{ borderRadius:'var(--radius)', background:'rgba(255,255,255,0.07)', border:'1px solid rgba(255,255,255,0.12)', color:'white' }}
      >
        מדדים {active.length}
        <ChevronDown size={13} style={{ color:'rgba(255,255,255,0.4)', transform: open ? 'rotate(180deg)' : 'none', transition:'transform 0.15s' }} />
      </button>
      {open && (
        <div className="absolute top-full right-0 mt-1.5 shadow-2xl z-50 py-1.5 min-w-[200px]"
          style={{ borderRadius:'var(--radius)', background:'rgba(10,12,26,0.98)', border:'1px solid rgba(255,255,255,0.12)', direction:'rtl' }}>
          {metrics.map(m => {
            const isActive = active.includes(m.key);
            return (
              <button key={m.key} onClick={() => toggle(m.key)}
                className="flex items-center gap-2.5 w-full px-4 py-2.5 text-sm text-right transition-all hover:bg-white/5"
                style={{ color: isActive ? 'white' : 'rgba(255,255,255,0.45)' }}>
                <div className="w-3.5 h-3.5 rounded flex items-center justify-center flex-none"
                  style={{ background: isActive ? m.color : 'transparent', border: `1.5px solid ${isActive ? m.color : 'rgba(255,255,255,0.2)'}` }}>
                  {isActive && <Check size={9} strokeWidth={3.5} style={{ color:'var(--navy)' }} />}
                </div>
                <div className="w-2 h-2 rounded-full flex-none" style={{ background: m.color }} />
                {m.label}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

// ══════════════════════════════════════════════════════════════
// MAIN
// ══════════════════════════════════════════════════════════════
export default function Analytics() {
  useTrackPage('נתונים עסקיים');
  const { user }   = useUser();
  const userId     = user?.id;
  const navigate   = useNavigate();

  const [months,        setMonths]        = useState([]);
  const [clients,       setClients]       = useState([]);
  const [projects,      setProjects]      = useState([]);
  const [pipelineLeads, setPipelineLeads] = useState([]);
  const [loading,       setLoading]       = useState(true);

  // Overview state
  const [selectedHeaderMonth, setSelectedHeaderMonth] = useState('');
  const [chartStartMonth,     setChartStartMonth]     = useState('');
  const [chartEndMonth,       setChartEndMonth]       = useState('');
  const [chartPeriod,         setChartPeriod]         = useState('all'); // 'all' | '1y' | 'YYYY' | 'custom'
  const [activeMetrics,       setActiveMetrics]       = useState(['income', 'deals']);
  const [chartType,           setChartType]           = useState('line');
  const [metricsOpen,         setMetricsOpen]         = useState(false);
  const metricsRef = useRef(null);

  // Stage metrics selection
  const [activeHighlight, setActiveHighlight] = useState(['חשיפה','עוקבים']);
  const [activeLead,      setActiveLead]      = useState(['הצעות','שיחות']);
  const [activeControl,   setActiveControl]   = useState(['עסקאות חדשות','הכנסה בפועל']);
  const [highlightOpen,   setHighlightOpen]   = useState(false);
  const [leadOpen,        setLeadOpen]        = useState(false);
  const [controlOpen,     setControlOpen]     = useState(false);
  const highlightRef = useRef(null);
  const leadRef      = useRef(null);
  const controlRef   = useRef(null);

  // Shared range picker (all non-overview tabs)
  const [range, setRange] = useState('6m');
  const [tab,   setTab]   = useState('overview');

  // Desired salary (localStorage)
  const salaryKey = userId ? `desired_salary_${userId}` : null;
  const [desiredSalary,  setDesiredSalary]  = useState(0);
  const [editingSalary,  setEditingSalary]  = useState(false);
  const [salaryDraft,    setSalaryDraft]    = useState('');
  const salaryRef = useRef(null);

  useEffect(() => {
    if (!salaryKey) return;
    const saved = localStorage.getItem(salaryKey);
    if (saved) setDesiredSalary(parseInt(saved, 10) || 0);
  }, [salaryKey]);

  function saveSalary() {
    const v = parseInt(salaryDraft.replace(/[^0-9]/g, ''), 10) || 0;
    setDesiredSalary(v);
    if (salaryKey) localStorage.setItem(salaryKey, String(v));
    setEditingSalary(false);
  }

  useEffect(() => {
    if (!userId) return;
    setLoading(true);
    Promise.all([
      supabase.from('monthly_submissions').select('*').eq('user_id', userId).order('month'),
      supabase.from('clients').select('*').eq('user_id', userId),
      supabase.from('projects').select('*').eq('user_id', userId),
      supabase.from('leads').select('call_status, created_at, call_date').eq('user_id', userId),
    ]).then(([{ data:m }, { data:c }, { data:p }, { data:l }]) => {
      setMonths(m || []);
      setClients(c || []);
      setProjects(p || []);
      setPipelineLeads(l || []);
    }).finally(() => setLoading(false));
  }, [userId]);

  // Sorted submissions
  const sorted = useMemo(() => [...months].sort((a,b) => new Date(a.month)-new Date(b.month)), [months]);

  // Available header month options (newest first)
  const availableMonthOptions = useMemo(() => {
    const now = new Date();
    const earliest = sorted[0]?.month?.slice(0, 7);
    if (!earliest) return [`${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`];
    const opts = [];
    let y = now.getFullYear(), m = now.getMonth() + 1;
    const [sy, sm] = earliest.split('-').map(Number);
    while (y > sy || (y === sy && m >= sm)) {
      opts.push(`${y}-${String(m).padStart(2, '0')}`);
      m--; if (m === 0) { m = 12; y--; }
      if (opts.length > 60) break;
    }
    return opts;
  }, [sorted]);

  // Init: header month + chart range
  useEffect(() => {
    if (!months.length) return;
    const earliest = sorted[0]?.month?.slice(0, 7);
    const latest   = sorted[sorted.length - 1]?.month?.slice(0, 7);
    if (latest)   setSelectedHeaderMonth(latest);
    if (earliest) setChartStartMonth(earliest);
    if (latest)   setChartEndMonth(latest);
    setChartPeriod('all');
  }, [months.length]);

  // Close metrics dropdown on outside click
  useEffect(() => {
    if (!metricsOpen) return;
    function handler(e) {
      if (metricsRef.current && !metricsRef.current.contains(e.target)) setMetricsOpen(false);
    }
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, [metricsOpen]);

  useEffect(() => {
    if (!highlightOpen) return;
    function handler(e) { if (highlightRef.current && !highlightRef.current.contains(e.target)) setHighlightOpen(false); }
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, [highlightOpen]);

  useEffect(() => {
    if (!leadOpen) return;
    function handler(e) { if (leadRef.current && !leadRef.current.contains(e.target)) setLeadOpen(false); }
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, [leadOpen]);

  useEffect(() => {
    if (!controlOpen) return;
    function handler(e) { if (controlRef.current && !controlRef.current.contains(e.target)) setControlOpen(false); }
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, [controlOpen]);

  // Fast lookup: "YYYY-MM" → submission
  const subMap = useMemo(() => {
    const map = {};
    sorted.forEach(s => { if (s.month) map[s.month.slice(0, 7)] = s; });
    return map;
  }, [sorted]);

  // Reporting range keys (for overview chart)
  const reportingRangeKeys = useMemo(() => {
    if (!sorted.length) return [];
    const firstKey = sorted[0].month?.slice(0, 7);
    const lastKey  = sorted[sorted.length - 1].month?.slice(0, 7);
    if (!firstKey || !lastKey) return [];
    const keys = [];
    let [y, m] = firstKey.split('-').map(Number);
    const [ey, em] = lastKey.split('-').map(Number);
    while (y < ey || (y === ey && m <= em)) {
      keys.push(`${y}-${String(m).padStart(2, '0')}`);
      m++; if (m > 12) { m = 1; y++; }
      if (keys.length > 120) break;
    }
    return keys;
  }, [sorted]);

  // Overview main chart data
  const mainChartData = useMemo(() => reportingRangeKeys.map(key => {
    const [ky, km] = key.split('-').map(Number);
    const sub = subMap[key] ?? null;
    const base = { month: MONTH_HE[km - 1].slice(0, 3), fullMonth: `${MONTH_HE[km - 1]} ${ky}`, monthKey: key, hasData: sub !== null };
    if (sub === null) return base;
    const income   = num(sub.total_income || sub.amount);
    const expenses = num(sub.software_expenses) + num(sub.variable_expenses) + num(sub.paid_ads);
    return { ...base, deals: num(sub.total_new_deals), income, expenses, netProfit: income - expenses, newClients: num(sub.new_clients), activeClients: num(sub.active_clients), _sub: sub };
  }), [reportingRangeKeys, subMap]);

  const chartDisplayData = useMemo(() =>
    chartStartMonth && chartEndMonth
      ? mainChartData.filter(r => r.monthKey >= chartStartMonth && r.monthKey <= chartEndMonth)
      : mainChartData,
  [mainChartData, chartStartMonth, chartEndMonth]);

  // Period tabs (overview): הכל / שנה אחרונה / לפי שנה
  const reportYears = useMemo(() => [...new Set(reportingRangeKeys.map(k => k.slice(0, 4)))].reverse(), [reportingRangeKeys]);
  function selectPeriod(p) {
    const first = reportingRangeKeys[0];
    const last  = reportingRangeKeys[reportingRangeKeys.length - 1];
    if (!first) return;
    const yearKeys = reportingRangeKeys.filter(k => k.startsWith(p));
    const start1y  = lastYearStart(last);
    setChartPeriod(p);
    setChartStartMonth(p === 'all' ? first : p === '1y' ? (start1y > first ? start1y : first) : yearKeys[0]);
    setChartEndMonth(p === 'all' || p === '1y' ? last : yearKeys[yearKeys.length - 1]);
  }
  const periodIncome = chartDisplayData.reduce((s, r) => s + (r.income || 0), 0);
  const periodLabel  = chartPeriod === 'all' ? 'כל הזמן' : chartPeriod === '1y' ? 'שנה אחרונה' : chartPeriod === 'custom' ? 'טווח נבחר' : chartPeriod;

  // Table rows (overview)
  const tableRows = useMemo(() => {
    if (!sorted.length) return [];
    const firstKey = sorted[0].month?.slice(0, 7);
    const lastKey  = sorted[sorted.length - 1].month?.slice(0, 7);
    if (!firstKey || !lastKey) return [];
    const rows = [];
    let [y, m] = lastKey.split('-').map(Number);
    const [sy, sm] = firstKey.split('-').map(Number);
    while (y > sy || (y === sy && m >= sm)) {
      const key = `${y}-${String(m).padStart(2, '0')}`;
      rows.push({ monthKey: key, sub: subMap[key] ?? null, hasData: !!subMap[key] });
      m--; if (m === 0) { m = 12; y--; }
    }
    return rows;
  }, [sorted, subMap]);

  const nowDate  = new Date();
  const curKey   = `${nowDate.getFullYear()}-${String(nowDate.getMonth() + 1).padStart(2, '0')}`;
  const latest   = sorted[sorted.length - 1] ?? null;
  const curIncome  = num(latest?.total_income || latest?.amount);
  const curExp     = num(latest?.software_expenses) + num(latest?.variable_expenses) + num(latest?.paid_ads);
  const curNet     = curIncome - curExp;

  // Outstanding payments
  const outstandingItems = useMemo(() => {
    const items = [];
    clients.forEach(c => {
      const plan = c.installment_plan;
      if (plan?.length) {
        plan.filter(i => !i.paid && (i.amount||i.percentage)).forEach(inst => {
          const amt = inst.amount
            ? parseFloat(inst.amount)
            : Math.round((parseFloat(inst.percentage)||0)/100*(c.deal_amount||0));
          if (amt > 0) items.push({ clientName: c.name||'לקוח', amount: amt, date: inst.date||null, label: inst.label||'תשלום' });
        });
      } else {
        const outstanding = Math.max(0, (c.deal_amount||0) - computeClientPaid(c));
        if (outstanding > 0) items.push({ clientName: c.name||'לקוח', amount: outstanding, date: null, label: 'יתרה' });
      }
    });
    projects.forEach(p => {
      const plan = p.installment_plan;
      if (!plan?.length) return;
      const clientName = clients.find(c => c.id === p.client_id)?.name || p.name || 'פרויקט';
      plan.filter(i => !i.paid && (i.amount || i.percentage)).forEach(inst => {
        const amt = inst.amount
          ? parseFloat(inst.amount)
          : Math.round((parseFloat(inst.percentage)||0)/100*(p.total_amount||0));
        if (amt > 0) items.push({ clientName, amount: amt, date: inst.date||null, label: inst.label || p.name || 'תשלום' });
      });
    });
    return items.sort((a,b) => {
      if (a.date && b.date) return new Date(a.date)-new Date(b.date);
      if (a.date) return -1; if (b.date) return 1; return 0;
    });
  }, [clients, projects]);
  const totalOutstanding = outstandingItems.reduce((s,i)=>s+i.amount,0);

  // ── Shared slice (range picker) ──────────────────────────────
  const rangeN = range==='3m' ? 3 : range==='6m' ? 6 : 12;
  const slice  = useMemo(() => [...sorted].slice(-rangeN).reverse(), [sorted, rangeN]);

  const currentYear = new Date().getFullYear();
  const ytdSubs     = sorted.filter(m => new Date(m.month).getUTCFullYear() === currentYear);
  const ytdIncome   = ytdSubs.reduce((s,m) => s + num(m.total_income||m.amount), 0);
  const ytdExp      = ytdSubs.reduce((s,m) => s + num(m.software_expenses) + num(m.variable_expenses) + num(m.paid_ads), 0);
  const ytdNet      = ytdIncome - ytdExp;

  // ── לבלוט (highlight) data — כל ההיסטוריה, ישן→חדש ──────────
  const highlightData = useMemo(() => sorted.map(m => ({
    month:    shortMonth(m.month),
    fullMonth: fmtMonth(m.month),
    חשיפה:   num(m.reach),
    עוקבים:  num(m.followers),
    פוסטים:  num(m.posts_count),
  })), [sorted]);

  const postsInRange = useMemo(() => sorted.reduce((s,m)=>s+num(m.posts_count),0), [sorted]);
  const postsAvg     = useMemo(() => sorted.length>0 ? Math.round(postsInRange/sorted.length) : 0, [postsInRange, sorted]);
  const postsData    = useMemo(() => sorted.map(m => ({ month: shortMonth(m.month), fullMonth: fmtMonth(m.month), פוסטים: num(m.posts_count) })), [sorted]);
  const hasReachData = useMemo(() => sorted.some(m => num(m.reach) > 0), [sorted]);

  // ── להוביל (lead) data — כל ההיסטוריה ──────────────────────
  const leadData = useMemo(() => sorted.map(m => ({
    month:           shortMonth(m.month),
    fullMonth:       fmtMonth(m.month),
    הצעות:          num(m.proposals),
    שיחות:          num(m.sales_calls_set),
    'הגיעו לשיחות':  num(m.sales_calls_showed),
    'עסקאות שנסגרו': num(m.closings_count),
  })), [sorted]);

  const leadTotals = useMemo(() => ({
    proposals:    sorted.reduce((s,m)=>s+num(m.proposals),0),
    calls_set:    sorted.reduce((s,m)=>s+num(m.sales_calls_set),0),
    calls_showed: sorted.reduce((s,m)=>s+num(m.sales_calls_showed),0),
  }), [sorted]);

  const { closingRate, newClientsTotal } = useMemo(() => {
    const hasMonthlyData = sorted.some(m => m.closings_count != null);
    const totalClosings = hasMonthlyData
      ? sorted.reduce((s,m) => s + num(m.closings_count), 0)
      : pipelineLeads.filter(l => l.call_status === 'נסגר').length;
    const totalCalls = sorted.reduce((s,m) => s + num(m.sales_calls_showed), 0);
    const rate = totalCalls > 0 ? Math.min(100, Math.round(totalClosings / totalCalls * 100)) : null;
    return { closingRate: rate, newClientsTotal: totalClosings };
  }, [sorted, pipelineLeads]);

  // ── לשלוט (control) data — כל ההיסטוריה ────────────────────
  const controlData = useMemo(() => sorted.map(m => ({
    month:          shortMonth(m.month),
    fullMonth:      fmtMonth(m.month),
    'עסקאות חדשות': num(m.total_new_deals),
    'הכנסה בפועל':  num(m.total_income || m.amount),
  })), [sorted]);

  // ── Clients tab (preserved) ──────────────────────────────────
  const funnelTotals = useMemo(() => ({
    leads:           slice.reduce((s,m)=>s+num(m.leads),0),
    calls_set:       slice.reduce((s,m)=>s+num(m.sales_calls_set),0),
    calls_showed:    slice.reduce((s,m)=>s+num(m.sales_calls_showed),0),
    proposals:       slice.reduce((s,m)=>s+num(m.proposals),0),
    quotes_sent:     slice.reduce((s,m)=>s+num(m.price_quotes_sent),0),
    quotes_approved: slice.reduce((s,m)=>s+num(m.price_quotes_approved),0),
  }), [slice]);

  const activeClients = latest ? num(latest.active_clients) : null;

  const ltv = useMemo(() => {
    if (!clients.length) return null;
    const totalRevenue = clients.reduce((s,c) => s + num(c.deal_amount || c.total_amount), 0);
    if (!totalRevenue) return null;
    return Math.round(totalRevenue / clients.length);
  }, [clients]);

  const avgProjectValue = useMemo(() => {
    const p = projects.filter(p => num(p.total_amount) > 0);
    if (!p.length) return null;
    return Math.round(p.reduce((s,p) => s + num(p.total_amount), 0) / p.length);
  }, [projects]);

  // Metric toggle (overview)
  function toggleMetric(key) {
    setActiveMetrics(prev =>
      prev.includes(key)
        ? prev.length > 1 ? prev.filter(k => k !== key) : prev
        : [...prev, key]
    );
  }

  // ── Loading / empty ───────────────────────────────────────────
  if (loading) return <div className="flex items-center justify-center min-h-[50vh]"><Loader2 size={26} className="animate-spin" style={{ color:'rgba(255,255,255,0.18)' }} /></div>;
  if (!months.length) return (
    <div className="w-full space-y-6">
      <h1 className="text-3xl font-bold text-white">נתונים עסקיים</h1>
      <div className="p-16 flex flex-col items-center gap-4" style={{ borderRadius:'var(--radius)', background:'rgb(var(--bg-surface))', border:'1px solid rgba(255,255,255,0.08)' }}>
        <BarChart3 size={40} style={{ color:'rgba(255,255,255,0.1)' }} />
        <p className="text-base font-semibold text-white">אין עדיין נתונים</p>
        <p className="text-xs text-center leading-relaxed" style={{ color:'rgba(255,255,255,0.32)' }}>מלא דוח חודשי בדשבורד כדי לראות את הנתונים שלך כאן</p>
        <button onClick={() => navigate('/?openMonthly=1')} className="btn-yellow rounded px-5 py-2.5 text-sm font-bold transition-all hover:opacity-90" style={{ background:'var(--yellow)', color:'var(--navy)' }}>עדכן נתוני החודש</button>
      </div>
    </div>
  );

  const border = '1px solid rgba(255,255,255,0.07)';
  const TIP = {
    contentStyle: { background:'rgba(8,9,22,0.97)', border:'1px solid rgba(255,255,255,0.12)', borderRadius:'var(--radius)', color:'white', fontSize:'0.75rem', direction:'rtl' },
    cursor: { stroke:'rgba(255,255,255,0.07)', strokeWidth:1 },
  };
  const XAXIS_PROPS = { dataKey:'month', tick:{ fill:'rgba(255,255,255,0.28)', fontSize:'0.6875rem' }, axisLine:false, tickLine:false };
  const YILS_PROPS  = { tick:{ fill:'rgba(255,255,255,0.22)', fontSize:'0.75rem' }, axisLine:false, tickLine:false, tickFormatter:v=>v===0?'₪0':`₪${Math.round(v/1000)}K`, width:44 };
  const YCNT_PROPS  = { tick:{ fill:'rgba(255,255,255,0.22)', fontSize:'0.75rem' }, axisLine:false, tickLine:false, allowDecimals:false, width:24 };

  // ═══════════════════════════════════════════════════════
  // RENDER
  // ═══════════════════════════════════════════════════════
  return (
    <div className="w-full space-y-5" dir="rtl">

      {/* ── Page header ─────────────────────────────────── */}
      <div className="flex items-center justify-between gap-4 flex-wrap">
        <h1 className="text-2xl sm:text-3xl font-bold text-white">נתונים עסקיים</h1>
        <div className="flex items-center gap-2 flex-none flex-wrap justify-end">

          {/* Month selector — overview only */}
          {tab === 'overview' && (
            <div className="relative">
              <select
                value={selectedHeaderMonth}
                onChange={e => setSelectedHeaderMonth(e.target.value)}
                className="appearance-none px-4 py-2.5 text-sm font-semibold text-white outline-none cursor-pointer"
                style={{ borderRadius:'var(--radius)', background:'rgba(255,255,255,0.06)', border:'1px solid rgba(255,255,255,0.1)', direction:'rtl', minWidth:140, paddingLeft:28 }}
              >
                {availableMonthOptions.map(key => {
                  const [y, m] = key.split('-').map(Number);
                  return <option key={key} value={key}>{MONTH_HE[m-1]} {y}</option>;
                })}
              </select>
              <ChevronDown size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" style={{ color:'rgba(255,255,255,0.3)' }} />
            </div>
          )}

          {/* Submit button — always */}
          <button
            onClick={() => navigate('/?openMonthly=1')}
            className="btn-yellow rounded px-4 py-2.5 text-sm font-bold transition-all hover:opacity-90 whitespace-nowrap"
            style={{ background:'var(--yellow)', color:'var(--navy)' }}
          >
            הגשת נתוני חודש
          </button>
        </div>
      </div>

      {/* ── Tabs ───────────────────────────────────────── */}
      <TabsBar value={tab} onChange={setTab} />

      {/* ══════════════ TAB: OVERVIEW ══════════════════ */}
      {tab === 'overview' && (
        <div className="space-y-4">

          {/* ① MAIN CHART CARD */}
          <div className="overflow-hidden" style={{ borderRadius:'var(--radius)', background:'rgb(var(--bg-surface))', border }}>

            {/* Toolbar */}
            <div className="flex items-center justify-between px-5 gap-3 flex-wrap sm:flex-nowrap" style={{ borderBottom:'1px solid rgba(255,255,255,0.08)', minHeight:60 }}>

              <div className="flex items-center gap-2 flex-wrap py-3 sm:py-0">

                {/* Metrics multi-select */}
                <div className="relative" ref={metricsRef}>
                  <button
                    onClick={() => setMetricsOpen(v => !v)}
                    className="flex items-center gap-1.5 rounded px-3.5 py-2 text-sm font-semibold transition-all"
                    style={{ background:'rgba(255,255,255,0.07)', border:'1px solid rgba(255,255,255,0.12)', color:'white' }}
                  >
                    מדדים {activeMetrics.length}
                    <ChevronDown size={13} style={{ color:'rgba(255,255,255,0.4)', transform: metricsOpen ? 'rotate(180deg)' : 'none', transition:'transform 0.15s' }} />
                  </button>
                  {metricsOpen && (
                    <div className="absolute top-full right-0 mt-1.5 shadow-2xl z-50 py-1.5 min-w-[210px]"
                      style={{ borderRadius:'var(--radius)', background:'rgba(10,12,26,0.98)', border:'1px solid rgba(255,255,255,0.12)', direction:'rtl' }}>
                      {METRICS.map(m => {
                        const active = activeMetrics.includes(m.key);
                        return (
                          <button key={m.key} onClick={() => toggleMetric(m.key)}
                            className="flex items-center gap-2.5 w-full px-4 py-2.5 text-sm text-right transition-all hover:bg-white/5"
                            style={{ color: active ? 'white' : 'rgba(255,255,255,0.45)' }}>
                            <div className="w-3.5 h-3.5 rounded flex items-center justify-center flex-none"
                              style={{ background: active ? m.color : 'transparent', border: `1.5px solid ${active ? m.color : 'rgba(255,255,255,0.2)'}` }}>
                              {active && <Check size={9} strokeWidth={3.5} style={{ color:'var(--navy)' }} />}
                            </div>
                            <div className="w-2 h-2 rounded-full flex-none" style={{ background: m.color }} />
                            {m.label}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* Date range */}
                <div className="flex items-center gap-1.5">
                  <select value={chartStartMonth} onChange={e => { setChartStartMonth(e.target.value); setChartPeriod('custom'); }}
                    className="appearance-none px-2.5 py-2 text-xs font-semibold text-white outline-none cursor-pointer"
                    style={{ borderRadius:'var(--radius)', background:'rgba(255,255,255,0.06)', border:'1px solid rgba(255,255,255,0.1)', direction:'rtl' }}>
                    {reportingRangeKeys.map(k => {
                      const [ky, km] = k.split('-').map(Number);
                      return <option key={k} value={k}>{MONTH_HE[km - 1]} {ky}</option>;
                    })}
                  </select>
                  <span className="text-xs" style={{ color:'rgba(255,255,255,0.28)' }}>עד</span>
                  <select value={chartEndMonth} onChange={e => { setChartEndMonth(e.target.value); setChartPeriod('custom'); }}
                    className="appearance-none px-2.5 py-2 text-xs font-semibold text-white outline-none cursor-pointer"
                    style={{ borderRadius:'var(--radius)', background:'rgba(255,255,255,0.06)', border:'1px solid rgba(255,255,255,0.1)', direction:'rtl' }}>
                    {reportingRangeKeys.map(k => {
                      const [ky, km] = k.split('-').map(Number);
                      return <option key={k} value={k}>{MONTH_HE[km - 1]} {ky}</option>;
                    })}
                  </select>
                </div>
              </div>

              {/* Line / Bar toggle */}
              <div className="flex overflow-hidden flex-none" style={{ borderRadius:'var(--radius)', border:'1px solid rgba(255,255,255,0.1)' }}>
                {[{ k:'line', l:'קו' }, { k:'bar', l:'עמודות' }].map((t, ti) => (
                  <button key={t.k} onClick={() => setChartType(t.k)}
                    className="px-5 py-2 text-sm font-bold transition-all"
                    style={{
                      background: chartType === t.k ? 'rgba(255,255,255,0.14)' : 'transparent',
                      color: chartType === t.k ? 'white' : 'rgba(255,255,255,0.32)',
                      borderRight: ti === 0 ? '1px solid rgba(255,255,255,0.1)' : 'none',
                    }}>
                    {t.l}
                  </button>
                ))}
              </div>
            </div>

            {/* Period: total income + הכל / שנה אחרונה / שנים */}
            <div className="flex flex-wrap items-end justify-between gap-3 px-5 pt-5">
              <div>
                <div className="eyebrow">סה״כ הכנסות · {periodLabel}</div>
                <div className="mt-2" style={{ fontSize:'var(--t-data)', fontWeight:900, color:'white', lineHeight:1 }}>₪{periodIncome.toLocaleString()}</div>
              </div>
              <div className="tabs-ds max-w-full">
                {[{ k:'all', l:'הכל' }, { k:'1y', l:'שנה אחרונה' }, ...reportYears.map(y => ({ k:y, l:y }))].map(({ k, l }) => (
                  <button key={k} type="button" onClick={() => selectPeriod(k)} className={`tab-item flex-none whitespace-nowrap${chartPeriod === k ? ' active' : ''}`}>{l}</button>
                ))}
              </div>
            </div>

            {/* Chart */}
            <div className="px-4 pt-6 pb-2" dir="ltr">
              <ResponsiveContainer width="100%" height={390}>
                {chartType === 'line' ? (
                  <LineChart data={chartDisplayData} margin={{ top:8, right:12, left:0, bottom:0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.04)" vertical={false} />
                    <XAxis {...XAXIS_PROPS} />
                    <YAxis
                      tick={{ fill:'rgba(255,255,255,0.18)', fontSize:'0.75rem' }}
                      axisLine={false} tickLine={false} width={52}
                      tickFormatter={v => {
                        const hasIls = activeMetrics.some(k => METRICS.find(m=>m.key===k)?.format==='ils');
                        if (!hasIls) return v;
                        return v===0 ? '0' : `₪${Math.round(v/1000)}K`;
                      }}
                    />
                    <Tooltip content={<MainChartTooltip />} />
                    {activeMetrics.map(key => {
                      const m = METRICS.find(x => x.key === key);
                      return (
                        <Line key={key} dataKey={key} stroke={m.color} strokeWidth={2.5}
                          connectNulls={false} type="monotone"
                          dot={{ r:4, fill:m.color, stroke:'rgb(var(--bg-surface))', strokeWidth:2 }}
                          activeDot={{ r:5.5 }} />
                      );
                    })}
                  </LineChart>
                ) : (
                  <BarChart data={chartDisplayData} barGap={2} barCategoryGap="22%" margin={{ top:8, right:12, left:0, bottom:0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.04)" vertical={false} />
                    <XAxis {...XAXIS_PROPS} />
                    <YAxis
                      tick={{ fill:'rgba(255,255,255,0.18)', fontSize:'0.75rem' }}
                      axisLine={false} tickLine={false} width={52}
                      tickFormatter={v => {
                        const hasIls = activeMetrics.some(k => METRICS.find(m=>m.key===k)?.format==='ils');
                        if (!hasIls) return v;
                        return v===0 ? '0' : `₪${Math.round(v/1000)}K`;
                      }}
                    />
                    <Tooltip content={<MainChartTooltip />} cursor={{ fill:'rgba(255,255,255,0.04)' }} />
                    {activeMetrics.map(key => {
                      const m = METRICS.find(x => x.key === key);
                      return <Bar key={key} dataKey={key} fill={m.color} radius={[4,4,0,0]} />;
                    })}
                  </BarChart>
                )}
              </ResponsiveContainer>
            </div>

            {/* Legend */}
            <div className="flex justify-center gap-6 px-5 pb-5 pt-1 flex-wrap" dir="rtl">
              {activeMetrics.map(key => {
                const m = METRICS.find(x => x.key === key);
                return (
                  <div key={key} className="flex items-center gap-2">
                    <div className="h-0.5 w-5 rounded-full" style={{ background: m.color }} />
                    <span className="text-xs" style={{ color:'rgba(255,255,255,0.45)' }}>{m.label}</span>
                  </div>
                );
              })}
            </div>
          </div>

          {/* ② MONTHLY HISTORY TABLE */}
          <div className="overflow-hidden" style={{ borderRadius:'var(--radius)', background:'rgb(var(--bg-surface))', border }}>
            <div className="flex items-center justify-between px-5 py-4" style={{ borderBottom:'1px solid rgba(255,255,255,0.06)' }}>
              <div>
                <h2 className="text-base font-bold text-white">היסטוריית דיווחים</h2>
                <p className="text-[11px] mt-0.5" style={{ color:'rgba(255,255,255,0.28)' }}>מהדיווח האחרון עד הראשון — לחץ על שורה לעריכה</p>
              </div>
              <span className="text-xs font-bold rounded-full px-3 py-1" style={{ background:'rgba(253,211,36,0.12)', color:'var(--yellow)', border:'1px solid rgba(253,211,36,0.25)' }}>
                {sorted.length}/{tableRows.length} הוגשו
              </span>
            </div>
            <div style={{ overflowX:'auto' }}>
              <table style={{ width:'100%', borderCollapse:'collapse', minWidth:640 }}>
                <thead>
                  <tr style={{ borderBottom:'1px solid rgba(255,255,255,0.06)' }}>
                    {['חודש','כסף בעסקאות חדשות','הכנסה בפועל','הוצאות','רווח נטו','לקוחות חדשים','לקוחות פעילים'].map(h => (
                      <th key={h} style={{ padding:'8px 16px', textAlign:'right', fontSize:'0.6875rem', fontWeight:700, textTransform:'uppercase', letterSpacing:'0.06em', color:'rgba(255,255,255,0.25)', whiteSpace:'nowrap' }}>{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {tableRows.map(row => {
                    const [ry, rm]  = row.monthKey.split('-').map(Number);
                    const sub        = row.sub;
                    const isMissing  = !row.hasData;
                    const isLatest   = row.monthKey === tableRows[0]?.monthKey;
                    const isCurMonth = row.monthKey === curKey;
                    const income     = sub !== null ? num(sub.total_income || sub.amount) : null;
                    const expenses   = sub !== null ? num(sub.software_expenses) + num(sub.variable_expenses) + num(sub.paid_ads) : null;
                    const netProfit  = (income !== null && expenses !== null) ? income - expenses : null;
                    const rowBg = isCurMonth ? 'rgba(253,211,36,0.04)' : isLatest ? 'rgba(255,255,255,0.02)' : 'transparent';
                    return (
                      <tr key={row.monthKey}
                        onClick={() => navigate(`/?openMonthly=${row.monthKey}`)}
                        style={{ borderBottom:'1px solid rgba(255,255,255,0.04)', background: rowBg, cursor:'pointer', transition:'background 0.12s', opacity: isMissing ? 0.5 : 1 }}
                        onMouseEnter={e => { e.currentTarget.style.background = 'rgba(255,255,255,0.04)'; }}
                        onMouseLeave={e => { e.currentTarget.style.background = rowBg; }}
                      >
                        <td style={{ padding:'12px 16px', whiteSpace:'nowrap' }}>
                          <div className="flex items-center gap-2">
                            {isCurMonth && <span style={{ width:6, height:6, borderRadius:'50%', background:'var(--yellow)', display:'inline-block', flexShrink:0 }} />}
                            <span style={{ fontWeight:600, fontSize:'0.875rem', color: isCurMonth ? 'var(--yellow)' : isMissing ? 'rgba(255,255,255,0.45)' : 'white' }}>{MONTH_HE[rm - 1]} {ry}</span>
                            {isMissing && <span className="rounded-full px-1.5 py-0.5 text-[10px] font-medium" style={{ background:'rgba(255,255,255,0.06)', color:'rgba(255,255,255,0.3)' }}>לא הוגש</span>}
                          </div>
                        </td>
                        <td style={{ padding:'12px 16px', textAlign:'right' }}><span style={{ fontSize:'0.875rem', fontWeight:600, color: sub ? 'var(--yellow)' : 'rgba(255,255,255,0.15)' }}>{sub !== null ? fmtFullZero(num(sub.total_new_deals)) : '—'}</span></td>
                        <td style={{ padding:'12px 16px', textAlign:'right' }}><span style={{ fontSize:'0.875rem', fontWeight:600, color: sub ? 'var(--st-good)' : 'rgba(255,255,255,0.15)' }}>{sub !== null ? fmtFullZero(income) : '—'}</span></td>
                        <td style={{ padding:'12px 16px', textAlign:'right' }}><span style={{ fontSize:'0.875rem', color: sub && expenses > 0 ? 'var(--st-bad)' : sub ? 'rgba(255,255,255,0.35)' : 'rgba(255,255,255,0.15)' }}>{sub !== null ? fmtFullZero(expenses) : '—'}</span></td>
                        <td style={{ padding:'12px 16px', textAlign:'right' }}>{sub !== null ? (<span style={{ fontSize:'0.875rem', fontWeight:700, color: netProfit > 0 ? 'var(--st-good)' : netProfit < 0 ? 'var(--st-bad)' : 'rgba(255,255,255,0.35)' }}>{fmtFullZero(netProfit)}</span>) : <span style={{ color:'rgba(255,255,255,0.15)' }}>—</span>}</td>
                        <td style={{ padding:'12px 16px', textAlign:'right' }}><span style={{ fontSize:'0.875rem', color: sub && num(sub.new_clients) > 0 ? '#818cf8' : sub ? 'rgba(255,255,255,0.35)' : 'rgba(255,255,255,0.15)' }}>{sub !== null ? num(sub.new_clients) : '—'}</span></td>
                        <td style={{ padding:'12px 16px', textAlign:'right' }}><span style={{ fontSize:'0.875rem', color: sub && num(sub.active_clients) > 0 ? '#38bdf8' : sub ? 'rgba(255,255,255,0.35)' : 'rgba(255,255,255,0.15)' }}>{sub !== null ? num(sub.active_clients) : '—'}</span></td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* ③ FINANCIAL HEALTH + OUTSTANDING */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">

            {/* Financial health */}
            {(() => {
              const businessProfit = curNet - desiredSalary;
              return (
                <div className="p-5 flex flex-col gap-4" style={{ borderRadius:'var(--radius)', background:'rgb(var(--bg-surface))', border }}>
                  <div>
                    <h2 className="text-base font-bold text-white">בריאות פיננסית</h2>
                    <p className="text-[11px] mt-0.5" style={{ color:'rgba(255,255,255,0.25)' }}>נתוני <span style={{ color:'rgba(255,255,255,0.45)', fontWeight:600 }}>{fmtMonth(latest?.month)}</span> — החודש האחרון במערכת</p>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    {[
                      { l:'הכנסה',    v:fmtFull(curIncome), c:'var(--yellow)' },
                      { l:'הוצאות',   v:fmtILS(curExp),     c:'rgba(255,255,255,0.55)' },
                      { l:'רווח נטו', v:fmtFull(curNet),    c: curNet>=0?'var(--st-good)':'var(--st-bad)' },
                    ].map(({ l, v, c }) => (
                      <div key={l} className="px-3 py-2.5 text-center" style={{ borderRadius:'var(--radius)', background:'rgba(255,255,255,0.04)', border:'1px solid rgba(255,255,255,0.06)' }}>
                        <p className="text-[11px] mb-1" style={{ color:'rgba(255,255,255,0.3)' }}>{l}</p>
                        <p className="text-base font-black leading-none" style={{ color:c }}>{v}</p>
                      </div>
                    ))}
                  </div>
                  {curIncome > 0 && (
                    <div className="rounded-full h-3 overflow-hidden flex gap-px" style={{ background:'rgba(255,255,255,0.06)' }}>
                      <div style={{ width:`${Math.min(100,Math.round(curExp/curIncome*100))}%`, background:'var(--st-bad)' }} />
                      {desiredSalary > 0 && <div style={{ width:`${Math.min(100-Math.round(curExp/curIncome*100), Math.round(desiredSalary/curIncome*100))}%`, background:'var(--yellow)' }} />}
                      <div style={{ flex:1, background:'var(--st-good)' }} />
                    </div>
                  )}
                  <div className="flex items-center justify-between gap-3 pt-1" style={{ borderTop:'1px solid rgba(255,255,255,0.06)' }}>
                    <div className="flex items-center gap-2 flex-none">
                      <span className="text-xs" style={{ color:'rgba(255,255,255,0.38)' }}>משכורת חודשית לבית</span>
                      <div className="relative group">
                        <span className="flex items-center justify-center w-4 h-4 rounded-full text-[11px] font-bold cursor-help" style={{ background:'rgba(255,255,255,0.1)', color:'rgba(255,255,255,0.4)' }}>?</span>
                        <div className="absolute bottom-full right-0 mb-2 w-56 rounded px-3 py-2.5 text-[11px] leading-relaxed z-50 pointer-events-none opacity-0 group-hover:opacity-100 transition-opacity" style={{ background:'rgba(8,9,22,0.97)', border:'1px solid rgba(255,255,255,0.12)', color:'rgba(255,255,255,0.7)' }} dir="rtl">
                          הסכום שאתה רוצה לקחת הביתה מהעסק כל חודש — כמה אתה צריך כדי לכסות את ההוצאות האישיות שלך.
                        </div>
                      </div>
                      {editingSalary ? (
                        <div className="flex items-center gap-1">
                          <input ref={salaryRef} type="number" min="0" value={salaryDraft}
                            onChange={e => setSalaryDraft(e.target.value)}
                            onKeyDown={e => { if(e.key==='Enter') saveSalary(); if(e.key==='Escape') setEditingSalary(false); }}
                            className="px-2 py-1 text-xs font-bold text-white outline-none w-20"
                            style={{ borderRadius:'var(--radius)', background:'rgba(255,255,255,0.07)', border:'1px solid rgba(253,211,36,0.4)' }} />
                          <button onClick={saveSalary}><Check size={12} style={{ color:'var(--yellow)' }} /></button>
                          <button onClick={() => setEditingSalary(false)}><X size={12} style={{ color:'rgba(255,255,255,0.3)' }} /></button>
                        </div>
                      ) : (
                        <button onClick={() => { setSalaryDraft(desiredSalary>0?String(desiredSalary):''); setEditingSalary(true); setTimeout(()=>salaryRef.current?.select(),50); }}
                          className="flex items-center gap-1 text-xs px-2 py-0.5 transition hover:bg-white/[0.08]"
                          style={{ borderRadius:'var(--radius)' }}
                          style={{ border:'1px solid rgba(255,255,255,0.1)', color: desiredSalary>0?'var(--yellow)':'rgba(255,255,255,0.35)' }}>
                          <Pencil size={9} />
                          {desiredSalary > 0 ? fmtILS(desiredSalary) : 'הגדר'}
                        </button>
                      )}
                    </div>
                    {desiredSalary > 0 && (
                      <div className="flex items-center gap-1.5">
                        <span className="text-[11px]" style={{ color:'rgba(255,255,255,0.35)' }}>נשאר לעסק</span>
                        <span className="text-base font-black" style={{ color: businessProfit>=0?'var(--st-good)':'var(--st-bad)' }}>{fmtFull(businessProfit)}</span>
                      </div>
                    )}
                  </div>
                </div>
              );
            })()}

            {/* Outstanding payments */}
            <div className="overflow-hidden" style={{
              borderRadius:'var(--radius)',
              background: totalOutstanding > 0 ? 'rgba(239,79,64,0.04)' : 'rgb(var(--bg-surface))',
              border: `1px solid ${totalOutstanding > 0 ? 'rgba(239,79,64,0.15)' : 'rgba(255,255,255,0.07)'}`,
            }}>
              <div className="px-5 pt-5 pb-3">
                <h2 className="text-base font-bold text-white">תשלומים ממתינים</h2>
                <p className="text-[11px] mt-0.5" style={{ color:'rgba(255,255,255,0.28)' }}>
                  {totalOutstanding > 0 ? `סה״כ ${fmtFull(totalOutstanding)} · ${outstandingItems.length} תשלומים` : 'אין תשלומים פתוחים'}
                </p>
              </div>
              {outstandingItems.length === 0 ? (
                <div className="px-5 pb-5 flex items-center gap-2">
                  <CheckCircle2 size={16} style={{ color:'var(--st-good)' }} />
                  <span className="text-base" style={{ color:'rgba(255,255,255,0.4)' }}>כל התשלומים הושלמו ✓</span>
                </div>
              ) : (
                <>
                  <div className="grid px-5 pb-2" style={{ gridTemplateColumns:'1fr minmax(60px,80px) minmax(70px,88px)' }}>
                    {['לקוח','סכום','תאריך'].map(h => (
                      <span key={h} className="text-[11px] font-bold uppercase tracking-widest" style={{ color:'rgba(255,255,255,0.18)' }}>{h}</span>
                    ))}
                  </div>
                  {outstandingItems.map((item, i) => {
                    const overdue = item.date && new Date(item.date) < new Date();
                    return (
                      <div key={i} className="grid px-5 py-2.5 items-center" style={{ gridTemplateColumns:'1fr 80px 88px', borderTop:'1px solid rgba(255,255,255,0.04)', background: overdue ? 'rgba(239,79,64,0.05)' : 'transparent' }}>
                        <div className="min-w-0">
                          <p className="text-base font-semibold text-white truncate">{item.clientName}</p>
                          <p className="text-[11px]" style={{ color:'rgba(255,255,255,0.28)' }}>{item.label}</p>
                        </div>
                        <p className="text-base font-bold" style={{ color:'#fcd34d' }}>{fmtFull(item.amount)}</p>
                        <div className="flex items-center gap-1">
                          {overdue ? <AlertCircle size={10} style={{ color:'var(--st-bad)' }} /> : <Clock size={10} style={{ color:'rgba(255,255,255,0.2)' }} />}
                          <span className="text-[11px]" style={{ color: overdue ? 'var(--st-bad)' : 'rgba(255,255,255,0.38)' }}>{item.date ? fmtDate(item.date) : '—'}</span>
                        </div>
                      </div>
                    );
                  })}
                  <div className="flex justify-between px-5 py-2.5" style={{ borderTop:'1px solid rgba(255,255,255,0.06)', background:'rgba(255,255,255,0.02)' }}>
                    <span className="text-xs" style={{ color:'rgba(255,255,255,0.3)' }}>סה״כ</span>
                    <span className="text-base font-black" style={{ color:'#fcd34d' }}>{fmtFull(totalOutstanding)}</span>
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ══════════════ TAB: לבלוט ══════════════════════ */}
      {tab === 'highlight' && (
        <div className="space-y-4">
          <StageHeader
            title="לבלוט"
            sub="להגדיל את החשיפה ולהפוך את התוכן למנוע שמביא יותר אנשים לעסק."
          />

          {/* Main chart: חשיפה + עוקבים */}
          <div className="overflow-hidden" style={{ borderRadius:'var(--radius)', background:'rgb(var(--bg-surface))', border }}>
            <div className="flex items-center gap-3 px-5 py-4" style={{ borderBottom:'1px solid rgba(255,255,255,0.06)' }}>
              <div className="flex-1">
                <div className="flex items-center gap-3">
                  <h2 className="text-base font-bold text-white">חשיפה ועוקבים לאורך זמן</h2>
                  <StageMetricsDropdown stageKey="highlight" active={activeHighlight} setActive={setActiveHighlight}
                    open={highlightOpen} setOpen={setHighlightOpen} refProp={highlightRef} />
                </div>
                <p className="text-[11px] mt-0.5" style={{ color:'rgba(255,255,255,0.28)' }}>מספרים מוחלטים לפי חודש</p>
              </div>
            </div>
            <div className="p-5 pt-4" dir="ltr">
              {highlightData.length === 0 ? (
                <EmptyChartState message="אין נתונים עדיין" />
              ) : (
                <>
                  {(() => {
                    // dual Y-axis only when חשיפה is selected together with another metric (חשיפה scale ~50K vs others ~3K)
                    const hasReach = activeHighlight.includes('חשיפה');
                    const useDual  = hasReach && activeHighlight.length > 1;
                    const getAxisId = key => (!useDual || key === 'חשיפה') ? 'left' : 'right';
                    return (
                      <ResponsiveContainer width="100%" height={300}>
                        <LineChart data={highlightData} margin={{ top:8, right: useDual ? 44 : 12, left:0, bottom:0 }}>
                          <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.04)" vertical={false} />
                          <XAxis {...XAXIS_PROPS} />
                          <YAxis yAxisId="left"
                            tick={{ fill:'rgba(255,255,255,0.22)', fontSize:'0.75rem' }}
                            axisLine={false} tickLine={false} width={44}
                            tickFormatter={v => v >= 1000 ? `${Math.round(v/1000)}K` : v}
                          />
                          {useDual && (
                            <YAxis yAxisId="right" orientation="right"
                              tick={{ fill:'rgba(255,255,255,0.22)', fontSize:'0.75rem' }}
                              axisLine={false} tickLine={false} width={44}
                              tickFormatter={v => v >= 1000 ? `${Math.round(v/1000)}K` : v}
                            />
                          )}
                          <Tooltip content={<StageTooltip ilsFormat={false} />} />
                          {activeHighlight.map(key => {
                            const m = STAGE_METRICS.highlight.find(x => x.key === key);
                            if (!m) return null;
                            return (
                              <Line key={key} yAxisId={getAxisId(key)} dataKey={key} stroke={m.color} strokeWidth={2.5}
                                type="monotone" connectNulls={false}
                                dot={{ r:4, fill:m.color, stroke:'rgb(var(--bg-surface))', strokeWidth:2 }} activeDot={{ r:5.5 }} />
                            );
                          })}
                        </LineChart>
                      </ResponsiveContainer>
                    );
                  })()}
                  <div className="flex gap-6 mt-3 flex-wrap" dir="rtl">
                    {activeHighlight.map(key => {
                      const m = STAGE_METRICS.highlight.find(x => x.key === key);
                      return m ? (
                        <div key={key} className="flex items-center gap-1.5">
                          <div className="h-0.5 w-5 rounded-full" style={{ background:m.color }} />
                          <span className="text-xs" style={{ color:'rgba(255,255,255,0.45)' }}>{m.label}</span>
                        </div>
                      ) : null;
                    })}
                  </div>
                  {!hasReachData && (
                    <p className="text-xs mt-3 text-center" style={{ color:'rgba(255,255,255,0.22)' }}>
                      שדה החשיפה לא מולא עדיין — מלא בדוח החודשי
                    </p>
                  )}
                </>
              )}
            </div>
          </div>

          {/* Secondary: פוסטים שפורסמו */}
          <div className="overflow-hidden" style={{ borderRadius:'var(--radius)', background:'rgb(var(--bg-surface))', border }}>
            <div className="px-5 py-4" style={{ borderBottom:'1px solid rgba(255,255,255,0.06)' }}>
              <h2 className="text-base font-bold text-white">פוסטים שפורסמו</h2>
              <p className="text-[11px] mt-0.5" style={{ color:'rgba(255,255,255,0.28)' }}>כמה תוכן יצרת — הקשר להגדלת החשיפה</p>
            </div>
            <div className="p-5 pt-4">
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 mb-5">
                <MetricCard label="פוסטים בתקופה" value={postsInRange || '—'} color="var(--yellow)" sub={`${rangeN} חודשים`} />
                <MetricCard label="ממוצע חודשי" value={postsAvg || '—'} color="#a78bfa" sub="פוסטים לחודש" />
                <MetricCard label="עוקבים נוכחיים" value={latest?.followers ? num(latest.followers).toLocaleString('he-IL') : '—'} color="#e1306c" sub={fmtMonth(latest?.month)} />
              </div>
              {postsData.length > 0 && (
                <div dir="ltr">
                  <ResponsiveContainer width="100%" height={140}>
                    <BarChart data={postsData} barSize={18} margin={{ top:4, right:4, left:0, bottom:0 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.04)" vertical={false} />
                      <XAxis {...XAXIS_PROPS} />
                      <YAxis {...YCNT_PROPS} />
                      <Tooltip {...TIP} formatter={v=>[v,'פוסטים']} cursor={{ fill:'rgba(255,255,255,0.04)' }} />
                      <Bar dataKey="פוסטים" fill="rgba(253,211,36,0.55)" radius={[4,4,0,0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
              {postsInRange === 0 && (
                <p className="text-xs text-center mt-2" style={{ color:'rgba(255,255,255,0.22)' }}>אין נתוני פוסטים לתקופה — מלא בדוח החודשי</p>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ══════════════ TAB: להוביל ══════════════════════ */}
      {tab === 'lead' && (
        <div className="space-y-4">
          <StageHeader
            title="להוביל"
            sub="להפוך עניין ופניות לשיחות ולהזדמנויות אמיתיות."
          />

          {/* Main chart: מדדי מכירות לאורך זמן */}
          <div className="overflow-hidden" style={{ borderRadius:'var(--radius)', background:'rgb(var(--bg-surface))', border }}>
            <div className="flex items-center gap-3 px-5 py-4" style={{ borderBottom:'1px solid rgba(255,255,255,0.06)' }}>
              <div className="flex-1">
                <div className="flex items-center gap-3">
                  <h2 className="text-base font-bold text-white">מדדי מכירות לאורך זמן</h2>
                  <StageMetricsDropdown stageKey="lead" active={activeLead} setActive={setActiveLead}
                    open={leadOpen} setOpen={setLeadOpen} refProp={leadRef} />
                </div>
                <p className="text-[11px] mt-0.5" style={{ color:'rgba(255,255,255,0.28)' }}>ככל שמציעים יותר — מגיעים ליותר שיחות</p>
              </div>
            </div>
            <div className="p-5 pt-4" dir="ltr">
              {leadData.length === 0 ? (
                <EmptyChartState message="אין נתונים עדיין" />
              ) : (
                <>
                  <ResponsiveContainer width="100%" height={300}>
                    <LineChart data={leadData} margin={{ top:8, right:12, left:0, bottom:0 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.04)" vertical={false} />
                      <XAxis {...XAXIS_PROPS} />
                      <YAxis {...YCNT_PROPS} />
                      <Tooltip content={<StageTooltip ilsFormat={false} />} />
                      {activeLead.map(key => {
                        const m = STAGE_METRICS.lead.find(x => x.key === key);
                        if (!m) return null;
                        return (
                          <Line key={key} dataKey={key} stroke={m.color} strokeWidth={2.5}
                            type="monotone" connectNulls={false}
                            dot={{ r:4, fill:m.color, stroke:'rgb(var(--bg-surface))', strokeWidth:2 }} activeDot={{ r:5.5 }} />
                        );
                      })}
                    </LineChart>
                  </ResponsiveContainer>
                  <div className="flex gap-6 mt-3 flex-wrap" dir="rtl">
                    {activeLead.map(key => {
                      const m = STAGE_METRICS.lead.find(x => x.key === key);
                      return m ? (
                        <div key={key} className="flex items-center gap-1.5">
                          <div className="h-0.5 w-5 rounded-full" style={{ background:m.color }} />
                          <span className="text-xs" style={{ color:'rgba(255,255,255,0.45)' }}>{m.label}</span>
                        </div>
                      ) : null;
                    })}
                  </div>
                </>
              )}
            </div>
          </div>

          {/* Secondary metrics */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <MetricCard
              label="הגיעו לשיחות"
              value={leadTotals.calls_showed || '—'}
              color="#818cf8"
              sub={`${rangeN} חודשים`}
            />
            <MetricCard
              label="עסקאות שנסגרו"
              value={newClientsTotal || '—'}
              color="var(--st-good)"
              sub={`${rangeN} חודשים`}
            />
            <MetricCard
              label="אחוז סגירה"
              value={closingRate != null ? `${closingRate}%` : '—'}
              color={closingRate != null && closingRate >= 30 ? 'var(--st-good)' : closingRate != null ? '#fcd34d' : 'rgba(255,255,255,0.4)'}
              sub="סגירות ÷ הגיעו לשיחה"
            />
            <MetricCard
              label="הצעות שהוצעו"
              value={leadTotals.proposals || '—'}
              color="var(--yellow)"
              sub={`${rangeN} חודשים`}
            />
          </div>
        </div>
      )}

      {/* ══════════════ TAB: לשלוט ══════════════════════ */}
      {tab === 'control' && (
        <div className="space-y-4">
          <StageHeader
            title="לשלוט"
            sub="לראות מה העסק מוכר, מה באמת נכנס ומה עדיין נשאר פתוח."
          />

          {/* Main chart: עסקאות חדשות vs הכנסה בפועל */}
          <div className="overflow-hidden" style={{ borderRadius:'var(--radius)', background:'rgb(var(--bg-surface))', border }}>
            <div className="flex items-center gap-3 px-5 py-4" style={{ borderBottom:'1px solid rgba(255,255,255,0.06)' }}>
              <div className="flex-1">
                <div className="flex items-center gap-3">
                  <h2 className="text-base font-bold text-white">עסקאות שנסגרו מול הכנסה בפועל</h2>
                  <StageMetricsDropdown stageKey="control" active={activeControl} setActive={setActiveControl}
                    open={controlOpen} setOpen={setControlOpen} refProp={controlRef} />
                </div>
                <p className="text-[11px] mt-0.5" style={{ color:'rgba(255,255,255,0.28)' }}>הפרש בין מה שנמכר לבין מה שנכנס לחשבון</p>
              </div>
            </div>
            <div className="p-5 pt-4" dir="ltr">
              {controlData.length === 0 ? (
                <EmptyChartState message="אין נתונים לתקופה שנבחרה" />
              ) : (
                <>
                  <ResponsiveContainer width="100%" height={300}>
                    <LineChart data={controlData} margin={{ top:8, right:12, left:0, bottom:0 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.04)" vertical={false} />
                      <XAxis {...XAXIS_PROPS} />
                      <YAxis
                        tick={{ fill:'rgba(255,255,255,0.22)', fontSize:'0.75rem' }}
                        axisLine={false} tickLine={false} width={52}
                        tickFormatter={v => v === 0 ? '₪0' : `₪${Math.round(v/1000)}K`}
                      />
                      <Tooltip content={<StageTooltip ilsFormat={true} />} />
                      {activeControl.map(key => {
                        const m = STAGE_METRICS.control.find(x => x.key === key);
                        if (!m) return null;
                        return (
                          <Line key={key} dataKey={key} stroke={m.color} strokeWidth={2.5}
                            type="monotone" connectNulls={false}
                            dot={{ r:4, fill:m.color, stroke:'rgb(var(--bg-surface))', strokeWidth:2 }} activeDot={{ r:5.5 }} />
                        );
                      })}
                    </LineChart>
                  </ResponsiveContainer>
                  <div className="flex gap-6 mt-3 flex-wrap" dir="rtl">
                    {activeControl.map(key => {
                      const m = STAGE_METRICS.control.find(x => x.key === key);
                      return m ? (
                        <div key={key} className="flex items-center gap-1.5">
                          <div className="h-0.5 w-5 rounded-full" style={{ background:m.color }} />
                          <span className="text-xs" style={{ color:'rgba(255,255,255,0.45)' }}>{m.label}</span>
                        </div>
                      ) : null;
                    })}
                  </div>
                </>
              )}
            </div>
          </div>

          {/* Secondary: תשלומים פתוחים */}
          <div className="overflow-hidden" style={{
            background: totalOutstanding > 0 ? 'rgba(239,79,64,0.04)' : 'rgb(var(--bg-surface))',
            border: `1px solid ${totalOutstanding > 0 ? 'rgba(239,79,64,0.15)' : 'rgba(255,255,255,0.07)'}`,
          }}>
            <div className="px-5 py-4" style={{ borderBottom:'1px solid rgba(255,255,255,0.06)' }}>
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="text-base font-bold text-white">תשלומים פתוחים</h2>
                  <p className="text-[11px] mt-0.5" style={{ color:'rgba(255,255,255,0.28)' }}>
                    {totalOutstanding > 0
                      ? `${fmtFull(totalOutstanding)} · ${outstandingItems.length} תשלומים ממתינים`
                      : 'אין תשלומים פתוחים'}
                  </p>
                </div>
                {totalOutstanding > 0 && (
                  <span className="text-xl font-black" style={{ color:'#fcd34d' }}>{fmtFull(totalOutstanding)}</span>
                )}
              </div>
            </div>

            {outstandingItems.length === 0 ? (
              <div className="px-5 py-5 flex items-center gap-3">
                <CheckCircle2 size={18} style={{ color:'var(--st-good)' }} />
                <span className="text-base" style={{ color:'rgba(255,255,255,0.45)' }}>כל התשלומים הושלמו ✓</span>
              </div>
            ) : (
              <>
                <div className="grid px-5 py-2 mt-1" style={{ gridTemplateColumns:'1fr minmax(60px,80px) minmax(70px,88px)' }}>
                  {['לקוח','סכום','תאריך'].map(h => (
                    <span key={h} className="text-[11px] font-bold uppercase tracking-widest" style={{ color:'rgba(255,255,255,0.18)' }}>{h}</span>
                  ))}
                </div>
                {outstandingItems.map((item, i) => {
                  const overdue = item.date && new Date(item.date) < new Date();
                  return (
                    <div key={i} className="grid px-5 py-2.5 items-center" style={{ gridTemplateColumns:'1fr 80px 88px', borderTop:'1px solid rgba(255,255,255,0.04)', background: overdue ? 'rgba(239,79,64,0.05)' : 'transparent' }}>
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-white truncate">{item.clientName}</p>
                        <p className="text-[11px]" style={{ color:'rgba(255,255,255,0.28)' }}>{item.label}</p>
                      </div>
                      <p className="text-sm font-bold" style={{ color:'#fcd34d' }}>{fmtFull(item.amount)}</p>
                      <div className="flex items-center gap-1">
                        {overdue ? <AlertCircle size={10} style={{ color:'var(--st-bad)' }} /> : <Clock size={10} style={{ color:'rgba(255,255,255,0.2)' }} />}
                        <span className="text-[11px]" style={{ color: overdue ? 'var(--st-bad)' : 'rgba(255,255,255,0.38)' }}>{item.date ? fmtDate(item.date) : '—'}</span>
                      </div>
                    </div>
                  );
                })}
                <div className="flex justify-between px-5 py-3" style={{ borderTop:'1px solid rgba(255,255,255,0.06)', background:'rgba(255,255,255,0.02)' }}>
                  <span className="text-xs font-semibold" style={{ color:'rgba(255,255,255,0.3)' }}>סה״כ</span>
                  <span className="text-base font-black" style={{ color:'#fcd34d' }}>{fmtFull(totalOutstanding)}</span>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* ══════════════ TAB: לספק ══════════════════════ */}
      {tab === 'deliver' && (
        <div className="space-y-4">
          <StageHeader title="לספק" sub="" />
          <ComingSoonState
            title="בקרוב"
            message="אנחנו בונים דרך טובה יותר למדוד את איכות התוצאות וה-delivery ללקוחות."
          />
        </div>
      )}

    </div>
  );
}
