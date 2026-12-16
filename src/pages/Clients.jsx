import { useState, useEffect, useRef } from 'react';
import ModalPortal from '../components/ModalPortal.jsx';
import { useTrackPage } from '../hooks/useTrack.js';
import { useUser } from '@clerk/clerk-react';
import { useLocation } from 'react-router-dom';
import { supabase } from '../lib/supabase.js';
import { useDialog } from '../components/Dialog.jsx';
import {
  instAmt, computePaid, projectPaid, projectBalance, projectBizState, inBizFilter,
  clientBalance, activeWorkCount, checkPartialPayment, checkReceivedCorrection,
  BIZ_ACTIVE, BIZ_AWAITING, BIZ_CLOSED, BIZ_INACTIVE,
} from '../lib/projectStatus.js';
import { resolveEditConflict, takeSavedFinancials, FIN_FIELDS } from '../lib/editConflict.js';
import { logProjectEvent, describePatch, checkExternalChanges } from '../lib/projectWriteLog.js';
import {
  Plus, Edit2, Trash2, X, Phone, Mail,
  TrendingUp, CheckCircle, AlertCircle, Briefcase,
  Calendar, ChevronDown, Check, FolderOpen, Clock, Archive, Eye, GripVertical,
  ExternalLink, LayoutTemplate, ChevronRight, Loader2,
} from 'lucide-react';

// ── Client status ─────────────────────────────────────────────
const STATUS = {
  green:    { label: 'בריא',           color: 'var(--st-good)', bg: 'rgba(99,204,89,0.10)',   border: 'rgba(99,204,89,0.30)'   },
  orange:   { label: 'דרוש תשומת לב', color: 'var(--st-warn)', bg: 'rgba(255,146,39,0.10)',  border: 'rgba(255,146,39,0.30)'  },
  red:      { label: 'לטפל דחוף',     color: 'var(--st-bad)', bg: 'rgba(239,79,64,0.10)',   border: 'rgba(239,79,64,0.30)'   },
  inactive: { label: 'לא פעיל',       color: '#64748b', bg: 'rgba(100,116,139,0.08)', border: 'rgba(100,116,139,0.20)' },
};
function normStatus(s) {
  if (STATUS[s]) return s;
  return { 'var(--st-good)': 'green', 'var(--st-warn)': 'orange', 'var(--st-bad)': 'red' }[s] || 'green';
}

// ── Project types ─────────────────────────────────────────────
// Type tags are labels, not status: neutral DS chips (no colour per type)
const PROJECT_TYPES = {
  website:  { label: 'אתר'    },
  branding: { label: 'מיתוג'  },
  logo:     { label: 'לוגו'   },
  ui:       { label: 'UI/UX'  },
  social:   { label: 'סושיאל' },
  other:    { label: 'אחר'    },
};

// ── Project status ────────────────────────────────────────────
// Work status. DS status colours only: gray = not started / stopped,
// yellow (--st-mid) = in progress, orange = waiting on the client, green = done, red = frozen.
const PROJECT_STATUS = {
  not_started: { label: 'לא התחיל',   color: 'var(--gray)',    bg: 'rgba(180,181,198,0.10)', border: 'rgba(180,181,198,0.25)' },
  in_progress: { label: 'בעבודה',     color: 'var(--st-mid)',  bg: 'rgba(253,211,36,0.10)',  border: 'rgba(253,211,36,0.30)'  },
  review:      { label: 'פידבק לקוח', color: 'var(--st-warn)', bg: 'rgba(255,146,39,0.10)',  border: 'rgba(255,146,39,0.30)'  },
  revisions:   { label: 'תיקונים',    color: 'var(--st-mid)',  bg: 'rgba(253,211,36,0.10)',  border: 'rgba(253,211,36,0.30)'  },
  completed:   { label: 'הושלם',      color: 'var(--st-good)', bg: 'rgba(99,204,89,0.10)',   border: 'rgba(99,204,89,0.30)'   },
  on_hold:     { label: 'מוקפא',      color: 'var(--st-bad)',  bg: 'rgba(239,79,64,0.10)',   border: 'rgba(239,79,64,0.30)'   },
  cancelled:   { label: 'בוטל',       color: 'var(--gray)',    bg: 'rgba(180,181,198,0.06)', border: 'rgba(180,181,198,0.18)' },
};
// Shown instead of "הושלם" while the work is done but a balance is open
const AWAITING_PAYMENT_STATUS = { label: 'ממתין לתשלום', color: 'var(--st-warn)', bg: 'rgba(255,146,39,0.10)', border: 'rgba(255,146,39,0.30)' };

// Projects-tab filters: a business view, derived (see lib/projectStatus.js)
const BIZ_FILTERS = [
  { key: BIZ_ACTIVE,   label: 'פעילים' },
  { key: BIZ_AWAITING, label: 'ממתינים לתשלום' },
  { key: BIZ_CLOSED,   label: 'הושלמו' },
  { key: BIZ_INACTIVE, label: 'לא פעילים' },
];

const PRIORITY_GROUPS = [
  { key: 'now',   label: 'עכשיו',  color: 'var(--st-good)', tint: 'rgba(99,204,89,0.06)',   desc: 'בטיפול פעיל' },
  { key: 'soon',  label: 'בקרוב',  color: 'var(--st-warn)', tint: 'rgba(255,146,39,0.06)',  desc: 'בתור הבא'    },
  { key: 'later', label: 'אחר כך', color: 'var(--gray)',    tint: 'rgba(180,181,198,0.06)', desc: 'מתוכנן להמשך' },
];

// ── Forms ─────────────────────────────────────────────────────
// Client: only contact info — financials live in projects
const EMPTY_FORM = {
  name: '', phone: '', email: '', status: 'green', notes: '',
};
// The edit-window form for a saved project (also used to compare drafts after a save conflict)
function formFromProject(project) {
  return {
    name:             project.name       || '',
    client_id:        project.client_id  || '',
    type:             Array.isArray(project.type) ? project.type : (project.type ? [project.type] : []),
    status:           project.status     || 'not_started',
    total_amount:     project.total_amount     != null ? String(project.total_amount)     : '',
    received_amount:  project.received_amount  != null ? String(project.received_amount)  : '',
    estimated_hours:  project.estimated_hours  != null ? String(project.estimated_hours)  : '',
    installment_plan: (project.installment_plan || []).map((inst, i) => ({
      id: i, label: inst.label || '',
      percentage: String(parseFloat(inst.percentage) || ''),
      amount:     String(parseFloat(inst.amount) || ''),
      paid: inst.paid || false, date: inst.date || '',
    })),
    stages:     (project.stages || []).map((s, i) => ({ id: s.id ?? i, label: s.label, done: s.done || false })),
    start_date: project.start_date || '',
    deadline:   project.deadline   || '',
    notes:      project.notes      || '',
  };
}

// Names of the edit-window fields, as the window shows them
const PROJECT_FIELD_LABELS = {
  name: 'שם הפרויקט', client_id: 'לקוח', type: 'סוג פרויקט', status: 'סטטוס',
  total_amount: 'תקציב כולל', received_amount: 'התקבל עד כה', installment_plan: 'חלוקת תשלומים',
  estimated_hours: 'שעות מוערכות', stages: 'שלבים', start_date: 'תאריך התחלה', deadline: 'דדליין', notes: 'הערות',
};

const EMPTY_PROJECT = {
  name: '', client_id: '', type: [], status: 'not_started',
  total_amount: '', received_amount: '', estimated_hours: '',
  installment_plan: [],
  stages: [],
  start_date: '', deadline: '', notes: '',
};

// ── Helpers ───────────────────────────────────────────────────
function fmt(n) {
  if (n == null || n === '' || isNaN(n)) return '—';
  return '₪' + Number(n).toLocaleString('he-IL');
}
function fmtDate(d) {
  if (!d) return null;
  return new Date(d).toLocaleDateString('he-IL', { day: 'numeric', month: 'short', year: 'numeric' });
}
// The toast this page already used (after saving a project), as one helper
function showToast(message) {
  const t = document.createElement('div');
  t.textContent = message;
  t.setAttribute('role', 'status');
  t.setAttribute('dir', 'rtl');
  Object.assign(t.style, { position:'fixed', bottom:'24px', left:'50%', transform:'translateX(-50%)', background:'var(--navy-light)', color:'var(--white)', border:'1px solid var(--line-strong)', fontWeight:600, fontSize:'15px', padding:'12px 22px', borderRadius:'var(--radius)', zIndex:9999, boxShadow:'0 24px 48px -28px rgba(0,0,0,0.55)', transition:'opacity 0.3s', maxWidth:'calc(100vw - 32px)', textAlign:'center' });
  document.body.appendChild(t);
  setTimeout(() => { t.style.opacity = '0'; setTimeout(() => t.remove(), 300); }, 3000);
}
const PROJECT_CLOSED_TOAST = 'הפרויקט הושלם בהצלחה והועבר לפרויקטים שהושלמו.';

// Shared look for the projects-tab controls (DS tokens, one radius)
const FOCUS_RING = 'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent';
function chipStyle(active) {
  return active
    ? { background: 'rgba(253,211,36,0.14)', color: 'var(--yellow)', border: '1px solid rgba(253,211,36,0.3)', borderRadius: 'var(--radius)' }
    : { background: 'rgba(255,255,255,0.04)', color: 'var(--gray)', border: '1px solid var(--line)', borderRadius: 'var(--radius)' };
}
const DROPDOWN_STYLE = {
  position: 'fixed', zIndex: 9999,
  background: 'var(--navy-light)',
  border: '1px solid var(--line-strong)',
  boxShadow: '0 24px 48px -28px rgba(0,0,0,0.55)',
  borderRadius: 'var(--radius)', overflow: 'hidden', padding: '4px 0',
  minWidth: 180,
};

// ── StatusDot ─────────────────────────────────────────────────
function StatusDot({ status, onChange }) {
  const [open, setOpen] = useState(false);
  const [pos,  setPos]  = useState({ top: 0, left: 0 });
  const triggerRef = useRef(null);
  const dropRef    = useRef(null);
  const key = normStatus(status);
  const st  = STATUS[key];

  function handleOpen(e) {
    e.stopPropagation();
    if (triggerRef.current) {
      const r = triggerRef.current.getBoundingClientRect();
      setPos({ top: r.bottom + 4, left: r.left });
    }
    setOpen(o => !o);
  }

  useEffect(() => {
    if (!open) return;
    const h = e => {
      if (
        dropRef.current    && !dropRef.current.contains(e.target) &&
        triggerRef.current && !triggerRef.current.contains(e.target)
      ) setOpen(false);
    };
    document.addEventListener('mousedown', h);
    return () => document.removeEventListener('mousedown', h);
  }, [open]);

  return (
    <div className="relative flex-none">
      <button ref={triggerRef} onClick={handleOpen}
        title={st.label}
        className="flex items-center gap-0.5 rounded-full px-1.5 py-1 transition-all hover:bg-white/10"
        style={{ border: '1px solid rgba(255,255,255,0.08)' }}>
        <span className="h-2.5 w-2.5 rounded-full flex-none" style={{ background: st.color, boxShadow: key === 'inactive' ? 'none' : `0 0 5px ${st.color}88` }} />
        <ChevronDown size={7} style={{ color: 'rgba(255,255,255,0.35)' }} />
      </button>
      {open && (
        <div ref={dropRef}
          style={{
            position: 'fixed', top: pos.top, left: pos.left,
            zIndex: 9999,
            background: 'rgb(var(--bg-elevated))',
            border: '1px solid rgba(255,255,255,0.12)',
            boxShadow: '0 10px 30px rgba(0,0,0,0.5)',
            borderRadius: 'var(--radius)', overflow: 'hidden', padding: '4px 0',
            minWidth: 160,
          }}>
          {Object.entries(STATUS).map(([k, s]) => (
            <button key={k} onClick={e => { e.stopPropagation(); onChange(k); setOpen(false); }}
              className="w-full flex items-center gap-2.5 px-3 py-2 text-xs transition hover:bg-white/5"
              style={{ color: 'rgba(255,255,255,0.75)' }}>
              <span className="h-2.5 w-2.5 rounded-full flex-none" style={{ background: s.color }} />
              <span className="flex-1 text-right">{s.label}</span>
              {k === key && <Check size={11} style={{ color: s.color }} />}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

// ── ProjectStatusBadge ────────────────────────────────────────
function ProjectStatusBadge({ status, awaitingPayment, onChange }) {
  const [open, setOpen] = useState(false);
  const [pos,  setPos]  = useState({ top: 0, left: 0 });
  const triggerRef = useRef(null);
  const dropRef    = useRef(null);
  // The menu changes the WORK status; the chip shows "ממתין לתשלום" while a balance is open
  const st = awaitingPayment ? AWAITING_PAYMENT_STATUS : (PROJECT_STATUS[status] || PROJECT_STATUS.not_started);

  function handleOpen(e) {
    e.stopPropagation();
    if (triggerRef.current) {
      const r = triggerRef.current.getBoundingClientRect();
      // RTL: the menu's right edge lines up with the chip, kept inside the screen
      const right = Math.max(8, window.innerWidth - r.right);
      // Open upward when the menu would run past the bottom of the screen
      const menuH = Object.keys(PROJECT_STATUS).length * 36 + 8;
      const top   = r.bottom + 4 + menuH > window.innerHeight ? Math.max(8, r.top - 4 - menuH) : r.bottom + 4;
      setPos({ top, right: Math.min(right, window.innerWidth - 188) });
    }
    setOpen(o => !o);
  }

  useEffect(() => {
    if (!open) return;
    const h = e => {
      if (
        dropRef.current    && !dropRef.current.contains(e.target) &&
        triggerRef.current && !triggerRef.current.contains(e.target)
      ) setOpen(false);
    };
    const k = e => { if (e.key === 'Escape') { setOpen(false); triggerRef.current?.focus(); } };
    const close = () => setOpen(false);
    document.addEventListener('mousedown', h);
    document.addEventListener('keydown', k);
    window.addEventListener('scroll', close, true);
    return () => {
      document.removeEventListener('mousedown', h);
      document.removeEventListener('keydown', k);
      window.removeEventListener('scroll', close, true);
    };
  }, [open]);

  return (
    <div className="relative flex-none">
      <button ref={triggerRef} onClick={handleOpen} type="button"
        aria-haspopup="listbox" aria-expanded={open}
        className={`flex items-center gap-1.5 h-9 px-3 transition-colors hover:brightness-125 ${FOCUS_RING}`}
        style={{ background: st.bg, border: `1px solid ${st.border}`, borderRadius: 'var(--radius)' }}>
        <span className="h-2 w-2 rounded-full flex-none" style={{ background: st.color }} />
        <span className="text-xs font-semibold whitespace-nowrap" style={{ color: st.color }}>{st.label}</span>
        <ChevronDown size={14} className="flex-none transition-transform"
          style={{ color: st.color, opacity: 0.8, transform: open ? 'rotate(180deg)' : 'none' }} />
      </button>
      {open && (
        <ModalPortal>
        <div ref={dropRef} role="listbox" dir="rtl" style={{ ...DROPDOWN_STYLE, top: pos.top, right: pos.right }}>
          {Object.entries(PROJECT_STATUS).map(([k, s]) => {
            const selected = k === status;
            return (
              <button key={k} type="button" role="option" aria-selected={selected}
                onClick={e => { e.stopPropagation(); setOpen(false); onChange(k); }}
                className="w-full flex items-center gap-2.5 h-9 px-3 text-xs transition-colors hover:bg-white/5 focus-visible:bg-white/5 focus-visible:outline-none"
                style={{ color: selected ? 'var(--white)' : 'var(--gray)', background: selected ? 'rgba(255,255,255,0.04)' : undefined }}>
                <span className="h-2 w-2 rounded-full flex-none" style={{ background: s.color }} />
                <span className="flex-1 text-right">{s.label}</span>
                {selected && <Check size={14} className="flex-none" style={{ color: 'var(--yellow)' }} />}
              </button>
            );
          })}
        </div>
        </ModalPortal>
      )}
    </div>
  );
}

// ── InstallmentBuilder ────────────────────────────────────────
function InstallmentBuilder({ plan, dealAmount, onChange, paidLocked = false }) {
  const deal    = parseFloat(dealAmount) || 0;
  const usedPct = plan.reduce((s, i) => s + (parseFloat(i.percentage) || 0), 0);
  const usedAmt = plan.reduce((s, i) => s + (parseFloat(i.amount)     || 0), 0);
  const isValid = plan.length === 0 || (Math.abs(usedPct - 100) < 0.5 && (deal === 0 || Math.abs(usedAmt - deal) < 1));

  function add() {
    // Use exact ₪ remainder so totals always sum perfectly (no rounding gaps)
    const remainAmt = deal > 0 ? Math.max(0, deal - usedAmt) : 0;
    const remainPct = deal > 0 && remainAmt > 0
      ? parseFloat((remainAmt / deal * 100).toFixed(1))
      : Math.max(0, parseFloat((100 - usedPct).toFixed(1)));
    onChange([...plan, { id: Date.now(), label: '', percentage: String(remainPct), amount: deal > 0 ? String(remainAmt) : '', paid: false, date: '' }]);
  }
  function remove(id) {
    const newPlan = plan.filter(i => i.id !== id);
    // After removal, redistribute so total stays at 100% — scale last item if deal is set
    if (newPlan.length > 0 && deal > 0) {
      const newUsed = newPlan.reduce((s, i) => s + (parseFloat(i.percentage) || 0), 0);
      if (Math.abs(newUsed - 100) > 0.5) {
        const last = { ...newPlan[newPlan.length - 1] };
        const otherPct = newPlan.slice(0, -1).reduce((s, i) => s + (parseFloat(i.percentage) || 0), 0);
        const fillPct  = parseFloat(Math.max(0, 100 - otherPct).toFixed(1));
        last.percentage = String(fillPct);
        last.amount     = String(Math.round(fillPct / 100 * deal));
        newPlan[newPlan.length - 1] = last;
      }
    }
    onChange(newPlan);
  }
  function updatePct(id, raw) {
    const otherPct = plan.filter(i => i.id !== id).reduce((s, i) => s + (parseFloat(i.percentage) || 0), 0);
    const otherAmt = plan.filter(i => i.id !== id).reduce((s, i) => s + (parseFloat(i.amount) || 0), 0);
    let pct = raw === '' ? '' : Math.min(Math.max(0, parseFloat(raw) || 0), 100 - otherPct);
    let amt = '';
    if (pct !== '' && deal > 0) {
      const remaining = deal - otherAmt;
      amt = String(Math.min(Math.round(pct / 100 * deal), remaining));
      pct = Math.round(parseFloat(amt) / deal * 1000) / 10;
    }
    onChange(plan.map(i => i.id === id ? { ...i, percentage: pct === '' ? '' : String(pct), amount: amt } : i));
  }
  function updateAmt(id, raw) {
    const otherAmt = plan.filter(i => i.id !== id).reduce((s, i) => s + (parseFloat(i.amount) || 0), 0);
    const amt = raw === '' ? '' : Math.min(Math.max(0, parseFloat(raw) || 0), deal > 0 ? deal - otherAmt : Infinity);
    const pct = amt !== '' && deal > 0 ? String(Math.round(amt / deal * 1000) / 10) : '';
    onChange(plan.map(i => i.id === id ? { ...i, amount: amt === '' ? '' : String(amt), percentage: pct } : i));
  }

  return (
    <div className="space-y-2">
      {plan.length > 0 && (
        <div className="flex items-center gap-1.5 mb-1 px-1">
          <div className="w-5 flex-none" />
          <div className="flex-1 text-xs font-bold uppercase tracking-widest" style={{ color: 'rgba(255,255,255,0.2)' }}>תיאור</div>
          <div className="w-16 text-center text-xs font-bold uppercase tracking-widest" style={{ color: 'rgba(255,255,255,0.2)' }}>₪</div>
          <div className="w-12 text-center text-xs font-bold uppercase tracking-widest" style={{ color: 'rgba(255,255,255,0.2)' }}>%</div>
          <div className="w-14 text-center text-xs font-bold uppercase tracking-widest" style={{ color: 'rgba(255,255,255,0.2)' }}>תאריך</div>
          <div className="w-5 flex-none" />
        </div>
      )}
      {plan.map((inst, idx) => (
        <div key={inst.id} className="flex items-center gap-1.5">
          {paidLocked ? (
            <span className="h-5 w-5 rounded-full border-2 flex items-center justify-center flex-none"
              title={inst.paid ? 'שולם' : 'טרם שולם'} aria-label={inst.paid ? 'שולם' : 'טרם שולם'}
              style={{ borderColor: inst.paid ? 'var(--st-good)' : 'rgba(255,255,255,0.2)', background: inst.paid ? 'var(--st-good)' : 'transparent' }}>
              {inst.paid && <Check size={10} strokeWidth={3} color="#fff" />}
            </span>
          ) : (
          <button type="button" onClick={() => onChange(plan.map(i => i.id === inst.id ? { ...i, paid: !i.paid } : i))}
            className="h-5 w-5 rounded-full border-2 flex items-center justify-center flex-none transition"
            style={{ borderColor: inst.paid ? 'var(--st-good)' : 'rgba(255,255,255,0.2)', background: inst.paid ? 'var(--st-good)' : 'transparent' }}>
            {inst.paid && <Check size={10} strokeWidth={3} color="#fff" />}
          </button>
          )}
          <input placeholder={idx === 0 ? 'מקדמה' : 'תיאור'} value={inst.label}
            onChange={e => onChange(plan.map(i => i.id === inst.id ? { ...i, label: e.target.value } : i))}
            className="flex-1 min-w-0 px-2 py-2 text-base outline-none"
            style={{ background: 'rgb(var(--bg-elevated))', border: '1px solid rgba(255,255,255,0.1)', color: 'white' }} />
          <div className="relative flex-none w-16">
            <input type="number" min="0" value={inst.amount} onChange={e => updateAmt(inst.id, e.target.value)}
              onKeyDown={e => { if (e.key === '-' || e.key === 'e') e.preventDefault(); }} onWheel={e => e.currentTarget.blur()}
              className="w-full py-2 text-xs text-center outline-none"
              style={{ background: 'rgb(var(--bg-elevated))', border: '1px solid rgba(255,255,255,0.1)', color: 'white', paddingLeft: 4, paddingRight: 14 }} />
            <span className="absolute left-1 top-1/2 -translate-y-1/2 text-xs pointer-events-none" style={{ color: 'rgba(255,255,255,0.3)' }}>₪</span>
          </div>
          <div className="relative flex-none w-12">
            <input type="number" min="0" max="100" value={inst.percentage} onChange={e => updatePct(inst.id, e.target.value)}
              onKeyDown={e => { if (e.key === '-' || e.key === 'e') e.preventDefault(); }} onWheel={e => e.currentTarget.blur()}
              className="w-full py-2 text-xs text-center outline-none"
              style={{ background: 'rgb(var(--bg-elevated))', border: '1px solid rgba(255,255,255,0.1)', color: 'white', paddingLeft: 4, paddingRight: 14 }} />
            <span className="absolute left-1 top-1/2 -translate-y-1/2 text-xs pointer-events-none" style={{ color: 'rgba(255,255,255,0.3)' }}>%</span>
          </div>
          <input type="date" value={inst.date || ''} onChange={e => onChange(plan.map(i => i.id === inst.id ? { ...i, date: e.target.value } : i))}
            className="flex-none w-14 py-1.5 text-xs outline-none"
            style={{ background: 'rgb(var(--bg-elevated))', border: '1px solid rgba(255,255,255,0.1)', color: inst.date ? 'rgba(255,255,255,0.75)' : 'rgba(255,255,255,0.25)', paddingLeft: 2, paddingRight: 2, fontSize: '0.75rem' }} />
          <button type="button" onClick={() => remove(inst.id)} className="p-1 hover:bg-red-500/20 transition flex-none" style={{ color: 'rgba(255,255,255,0.3)' }}>
            <X size={13} />
          </button>
        </div>
      ))}
      <div className="flex items-center justify-between pt-1">
        <button type="button" onClick={add} className="flex items-center gap-1 text-xs transition hover:opacity-70" style={{ color: 'rgba(255,255,255,0.45)' }}>
          <Plus size={12} /> הוסף תשלום
        </button>
        {plan.length > 0 && (
          <div className="flex items-center gap-3 text-xs">
            {deal > 0 && <span style={{ color: 'rgba(255,255,255,0.3)' }}>{fmt(usedAmt)} / {fmt(deal)}</span>}
            <span style={{ color: isValid ? 'var(--st-good)' : '#fcd34d', fontWeight: 600 }}>
              {isValid ? '✓ 100%' : deal > 0 && usedAmt > deal ? `חריגה של ${fmt(usedAmt - deal)}` : `${Math.round(usedPct * 10) / 10}% (חסר ${fmt(deal - usedAmt)})`}
            </span>
          </div>
        )}
      </div>
    </div>
  );
}

// ── Modal ─────────────────────────────────────────────────────
function Modal({ title, onClose, children, footer }) {
  return (
    <ModalPortal>
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 m-sheet" style={{ background: 'rgba(0,0,0,0.75)' }}>
      <div className="w-full max-w-lg  flex flex-col m-box"
        style={{ background: 'rgb(var(--bg-surface))', border: '1px solid rgba(255,255,255,0.1)', maxHeight: '90vh', borderRadius: 'var(--radius)' }}>
        {/* Sticky header */}
        <div className="flex items-center justify-between px-6 pt-5 pb-4 flex-none m-head"
          style={{ borderBottom: '1px solid rgba(255,255,255,0.07)' }}>
          <h3 className="text-base font-semibold text-white">{title}</h3>
          <button onClick={onClose} aria-label="סגירה" className="p-1 hover:bg-white/10 m-close" style={{ color: 'rgba(255,255,255,0.5)' }}><X size={18} /></button>
        </div>
        {/* Scrollable content */}
        <div className="flex-1 overflow-y-auto px-6 py-4">
          {children}
        </div>
        {/* Sticky footer */}
        {footer && (
          <div className="flex-none px-6 py-4" style={{ borderTop: '1px solid rgba(255,255,255,0.07)' }}>
            {footer}
          </div>
        )}
      </div>
    </div>
    </ModalPortal>
  );
}

const inputStyle = { background: 'rgb(var(--bg-elevated))', border: '1px solid rgba(255,255,255,0.1)', color: 'white', borderRadius: 'var(--radius)' };
const labelStyle = { color: 'rgba(255,255,255,0.5)' };
function Field({ label, children }) {
  return (
    <div className="space-y-1">
      <label className="text-xs" style={labelStyle}>{label}</label>
      {children}
    </div>
  );
}

// ── Workflow Templates (localStorage per user, up to 3) ───────
const MAX_WF = 3;
function loadWf(uid)      { try { return JSON.parse(localStorage.getItem(`wf_${uid}`) || '[]'); } catch { return []; } }
function saveWf(uid, tpl) { localStorage.setItem(`wf_${uid}`, JSON.stringify(tpl)); }

function StepListInput({ steps, onChange }) {
  const [draft, setDraft] = useState('');
  const inputRef = useRef(null);
  const inp = { background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(255,255,255,0.12)', borderRadius: 'var(--radius)', padding: '7px 11px', fontSize: '0.875rem', color: 'rgba(255,255,255,0.9)', outline: 'none', fontFamily: 'inherit', flex: 1 };
  function addStep() {
    const t = draft.trim();
    if (!t) return;
    onChange([...steps, t]);
    setDraft('');
    inputRef.current?.focus();
  }
  return (
    <div>
      {steps.map((s, i) => (
        <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 6 }}>
          <div style={{ width: 18, height: 18, borderRadius: '50%', border: '1.5px solid rgba(253,211,36,0.4)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '0.75rem', fontWeight: 700, color: '#f5c518', flexShrink: 0 }}>{i + 1}</div>
          <span style={{ flex: 1, fontSize: '0.875rem', color: 'rgba(255,255,255,0.85)' }}>{s}</span>
          <button type="button" onClick={() => onChange(steps.filter((_, j) => j !== i))} style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'rgba(252,165,165,0.5)', padding: 2, display: 'flex' }}><X size={12} /></button>
        </div>
      ))}
      <div style={{ display: 'flex', gap: 8, marginTop: steps.length ? 8 : 0 }}>
        <input
          ref={inputRef} style={inp} value={draft} onChange={e => setDraft(e.target.value)}
          onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); addStep(); } }}
          placeholder={steps.length === 0 ? 'כתוב שלב ולחץ Enter או +' : 'שלב נוסף...'}
          dir="rtl"
        />
        <button type="button" onClick={addStep} style={{ background: 'var(--yellow)', border: 'none', borderRadius: 'var(--radius)', width: 34, display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', flexShrink: 0 }}>
          <Plus size={14} color="#000" />
        </button>
      </div>
    </div>
  );
}

function WfTemplateEditor({ template, onSave, onClose }) {
  const initSteps = template?.steps ? template.steps.split('\n').filter(Boolean) : [];
  const [name,  setName]  = useState(template?.name || '');
  const [steps, setSteps] = useState(initSteps);
  const base = { background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(255,255,255,0.12)', borderRadius: 'var(--radius)', padding: '8px 12px', fontSize: '0.875rem', color: 'rgba(255,255,255,0.9)', outline: 'none', fontFamily: 'inherit', width: '100%', boxSizing: 'border-box' };
  return (
    <div onClick={e => { e.stopPropagation(); if (e.target === e.currentTarget) onClose(); }} className="m-sheet" style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.72)', zIndex: 500, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }}>
      <div className="m-box" style={{ background: 'rgb(var(--bg-surface))', border: '1px solid rgba(255,255,255,0.12)', borderRadius: 'var(--radius)', padding: 28, width: '100%', maxWidth: 440, maxHeight: '90vh', overflowY: 'auto' }}>
        <div className="m-head" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 18 }}>
          <span style={{ fontSize: '1rem', fontWeight: 700, color: 'white' }}>{template ? 'עריכת תבנית' : 'תבנית חדשה'}</span>
          <button onClick={onClose} aria-label="סגירה" className="m-close" style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'rgba(255,255,255,0.4)' }}><X size={16} /></button>
        </div>
        <div style={{ marginBottom: 14 }}>
          <div style={{ fontSize: '0.75rem', color: 'rgba(255,255,255,0.45)', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.06em', marginBottom: 5 }}>שם התבנית</div>
          <input className="input-ds" value={name} onChange={e => setName(e.target.value)} placeholder='למשל: "מיתוג" או "בניית אתר"' autoFocus />
        </div>
        <div style={{ marginBottom: 20 }}>
          <div style={{ fontSize: '0.75rem', color: 'rgba(255,255,255,0.45)', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.06em', marginBottom: 10 }}>שלבי התהליך</div>
          <StepListInput steps={steps} onChange={setSteps} />
        </div>
        <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end' }}>
          <button onClick={onClose} className="btn-ghost" style={{ padding: '9px 18px' }}>ביטול</button>
          <button onClick={() => name.trim() && steps.length && onSave({ name: name.trim(), steps: steps.join('\n') })}
            className="btn-primary" style={{ padding: '9px 18px', opacity: name.trim() && steps.length ? 1 : 0.4 }}>
            שמור תבנית
          </button>
        </div>
      </div>
    </div>
  );
}

function WfPanel({ userId, onApplyTemplate }) {
  const [templates,   setTemplates]   = useState(() => loadWf(userId));
  const [selectedId,  setSelectedId]  = useState(null);   // selected template id
  const [editorTpl,   setEditorTpl]   = useState(null);
  const [editingIdx,  setEditingIdx]  = useState(null);
  const [oneOff,      setOneOff]      = useState([]);      // one-time workflow steps

  function save({ name, steps }) {
    const updated = editingIdx !== null
      ? templates.map((t, i) => i === editingIdx ? { ...t, name, steps } : t)
      : [...templates, { id: Date.now(), name, steps }];
    saveWf(userId, updated); setTemplates(updated); setEditorTpl(null); setEditingIdx(null);
  }
  function del(idx) {
    const tpl     = templates[idx];
    const updated = templates.filter((_, i) => i !== idx);
    saveWf(userId, updated); setTemplates(updated);
    if (selectedId === tpl?.id) setSelectedId(null);
  }

  const selectedTpl = templates.find(t => t.id === selectedId);

  return (
    <div>
      {/* ── Saved templates ────────────────────────────────── */}
      {templates.map((tpl, idx) => {
        const isSel  = selectedId === tpl.id;
        const lines  = tpl.steps.split('\n').filter(Boolean);
        return (
          <div key={tpl.id} style={{ background: isSel ? 'rgba(253,211,36,0.07)' : 'rgba(255,255,255,0.04)', border: `1px solid ${isSel ? 'rgba(253,211,36,0.35)' : 'rgba(255,255,255,0.07)'}`, borderRadius: 'var(--radius)', overflow: 'hidden', marginBottom: 6, transition: 'all 0.15s' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '9px 12px' }}>
              {/* Selection toggle — also applies stages to project */}
              <button
                onClick={() => {
                  const next = isSel ? null : tpl.id;
                  setSelectedId(next);
                  if (onApplyTemplate) onApplyTemplate(next ? lines : []);
                }}
                style={{ width: 18, height: 18, borderRadius: 'var(--radius)', border: `1.5px solid ${isSel ? '#f5c518' : 'rgba(255,255,255,0.2)'}`, background: isSel ? '#f5c518' : 'transparent', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', flexShrink: 0 }}
              >
                {isSel && <Check size={11} color="#000" strokeWidth={3} />}
              </button>
              <span
                style={{ flex: 1, fontSize: '0.875rem', fontWeight: 600, color: isSel ? '#f5c518' : 'rgba(255,255,255,0.85)', cursor: 'pointer' }}
                onClick={() => {
                  const next = isSel ? null : tpl.id;
                  setSelectedId(next);
                  if (onApplyTemplate) onApplyTemplate(next ? lines : []);
                }}
              >
                {tpl.name}
              </span>
              <span style={{ fontSize: '0.75rem', color: 'rgba(255,255,255,0.35)' }}>{lines.length} שלבים</span>
              <button onClick={() => { setEditorTpl(tpl); setEditingIdx(idx); }} style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'rgba(255,255,255,0.3)', padding: 3, display: 'flex' }}><Edit2 size={11} /></button>
              <button onClick={() => del(idx)} style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'rgba(252,165,165,0.5)', padding: 3, display: 'flex' }}><Trash2 size={11} /></button>
            </div>
            {/* Expanded steps when selected */}
            {isSel && (
              <div style={{ borderTop: '1px solid rgba(253,211,36,0.15)', padding: '10px 14px 12px' }}>
                {lines.map((s, i) => (
                  <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 6 }}>
                    <div style={{ width: 18, height: 18, borderRadius: '50%', border: '1.5px solid rgba(253,211,36,0.4)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '0.75rem', fontWeight: 700, color: '#f5c518', flexShrink: 0 }}>{i + 1}</div>
                    <span style={{ fontSize: '0.875rem', color: 'rgba(255,255,255,0.78)' }}>{s}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        );
      })}

      {/* Add template button */}
      {templates.length < MAX_WF
        ? <button onClick={() => { setEditorTpl({}); setEditingIdx(null); }} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, background: 'none', border: '1px dashed rgba(253,211,36,0.35)', borderRadius: 'var(--radius)', padding: '7px 13px', color: '#f5c518', fontSize: '0.75rem', cursor: 'pointer', fontFamily: 'inherit', marginTop: templates.length ? 4 : 0 }}>
            <Plus size={12} /> {templates.length === 0 ? 'הוסף תבנית לתהליך עבודה' : `הוסף תבנית (${templates.length}/${MAX_WF})`}
          </button>
        : <div style={{ fontSize: '0.75rem', color: 'rgba(255,255,255,0.3)', marginTop: 4 }}>מקסימום 3 תבניות — מחק אחת כדי להוסיף חדשה.</div>
      }

      {/* ── One-time workflow ──────────────────────────────── */}
      <div style={{ borderTop: '1px solid rgba(255,255,255,0.06)', marginTop: 14, paddingTop: 14 }}>
        <div style={{ fontSize: '0.75rem', color: 'rgba(255,255,255,0.35)', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.06em', marginBottom: 10 }}>תהליך חד-פעמי לפרויקט זה</div>
        <StepListInput steps={oneOff} onChange={setOneOff} />
      </div>

      {editorTpl !== null && <WfTemplateEditor template={editingIdx !== null ? templates[editingIdx] : null} onSave={save} onClose={() => { setEditorTpl(null); setEditingIdx(null); }} />}
    </div>
  );
}

// ── Payments of one project: the installment rows, or the running total when there is no plan ──
// One component for both entry points (client card and project card), so both use the same
// calculations, validation, save path, double-click guards and conflict handling.
// allowFix=false hides the correction of the total received: corrections stay under the client.
function ProjectPaymentControls({ proj, onToggleProjectInstallment, onSetReceived, pendingInstallments, allowFix = true, source = 'client-card' }) {
  const setReceived = (id, value, kind) => onSetReceived(id, value, kind, source);   // source → diagnostic log only
  const plan     = proj.installment_plan || [];
  const hasPlan  = plan.length > 0;
  const balance  = projectBalance(proj);
  const fullPaid = !hasPlan && proj.total_amount > 0 && balance === 0;
  const allPaid  = hasPlan ? balance === 0 : fullPaid;
  const nextIdx  = plan.findIndex(i => !i.paid);
  const iAmt     = inst => instAmt(inst, proj.total_amount);
  return (
    <div className="space-y-1">

      {/* No plan — running total of payments (partial / rest / fix) */}
      {!hasPlan && proj.total_amount > 0 && (
        <PaymentNoPlan proj={proj} fullPaid={fullPaid} onSetReceived={setReceived} allowFix={allowFix} />
      )}

      {/* Installment plan — all rows always visible */}
      {hasPlan && plan.map((inst, idx) => {
        const isPaid = inst.paid;
        const isNext = idx === nextIdx;
        const amt    = iAmt(inst);
        const busy   = pendingInstallments?.has(`${proj.id}:${idx}`);
        return (
          <div key={idx} className="flex items-center gap-2.5  px-3 py-2"
            style={{
              background: isNext && !isPaid ? 'rgba(255,255,255,0.04)' : 'transparent',
              border: `1px solid ${isNext && !isPaid ? 'rgba(255,255,255,0.08)' : 'transparent'}`,
              borderRadius: 'var(--radius)',
            }}>
            <button onClick={() => onToggleProjectInstallment(proj.id, idx, source)}
              disabled={busy} aria-busy={busy || undefined}
              aria-label={busy ? 'שומר…' : isPaid ? 'ביטול סימון התשלום' : 'סימון התשלום כשולם'}
              className="h-[18px] w-[18px] rounded-full border-2 flex items-center justify-center flex-none transition-all inst-check-btn disabled:cursor-wait disabled:opacity-60"
              style={{
                borderColor: isPaid ? 'var(--st-good)' : isNext ? 'rgba(255,255,255,0.35)' : 'rgba(255,255,255,0.15)',
                background: isPaid ? 'var(--st-good)' : 'transparent',
                flexShrink: 0,
              }}>
              {busy ? <Loader2 size={10} strokeWidth={3} className="animate-spin" color={isPaid ? '#fff' : 'rgba(255,255,255,0.7)'} />
                : isPaid && <Check size={8} strokeWidth={3.5} color="#fff" />}
            </button>
            <span className="flex-1 text-xs truncate"
              style={{
                color: isPaid ? 'rgba(255,255,255,0.22)' : isNext ? 'rgba(255,255,255,0.9)' : 'rgba(255,255,255,0.45)',
                textDecoration: isPaid ? 'line-through' : 'none',
                fontWeight: isNext && !isPaid ? 600 : 400,
              }}>
              {inst.label || `תשלום ${idx + 1}`}
            </span>
            {inst.date && !isPaid && (
              <span className="flex-none text-[11px]" style={{ color: 'rgba(255,255,255,0.28)' }}>
                {fmtDate(inst.date)}
              </span>
            )}
            {amt > 0 && (
              <span className="flex-none text-xs font-bold tabular-nums"
                style={{ color: isPaid ? 'rgba(255,255,255,0.15)' : isNext ? '#fcd34d' : 'rgba(255,255,255,0.35)' }}>
                {fmt(amt)}
              </span>
            )}
          </div>
        );
      })}

      {/* All paid banner */}
      {hasPlan && allPaid && (
        <div className="flex items-center gap-2  px-3 py-1.5 mt-1"
          style={{ background: 'rgba(99,204,89,0.07)', border: '1px solid rgba(99,204,89,0.15)', borderRadius: 'var(--radius)' }}>
          <Check size={12} strokeWidth={2.5} style={{ color: 'var(--st-good)' }} />
          <span className="text-xs font-semibold" style={{ color: 'var(--st-good)' }}>כל התשלומים התקבלו</span>
        </div>
      )}
    </div>
  );
}

// ── ClientCard ────────────────────────────────────────────────
// ── Payments of a project with no installment plan ──
// Same row as before (circle = pay the rest), plus: add a partial payment, or fix the total received.
function PaymentNoPlan({ proj, fullPaid, onSetReceived, allowFix = true }) {
  const [mode,   setMode]   = useState('add');   // 'add' a payment | 'fix' the total received
  const [amount, setAmount] = useState('');
  const [error,  setError]  = useState('');
  const [busy,   setBusy]   = useState(false);
  const total    = Number(proj.total_amount) || 0;
  const received = Number(proj.received_amount) || 0;
  const left     = projectBalance(proj);

  async function run(newReceived, kind) {
    if (busy) return;
    setBusy(true); setError('');
    const res = await onSetReceived(proj.id, newReceived, kind);
    setBusy(false);
    if (res?.ok) { setAmount(''); setMode('add'); }
  }
  function submit() {
    const r = mode === 'fix' ? checkReceivedCorrection(proj, amount) : checkPartialPayment(proj, amount);
    if (r.error) { setError(r.error); return; }
    run(r.newReceived, mode);
  }
  const showForm = !fullPaid || mode === 'fix';

  return (
    <div className="px-3 py-2.5 space-y-2"
      style={{
        background: fullPaid ? 'rgba(99,204,89,0.07)' : 'rgba(255,255,255,0.03)',
        border: `1px solid ${fullPaid ? 'rgba(99,204,89,0.2)' : 'rgba(255,255,255,0.08)'}`,
        borderRadius: 'var(--radius)',
      }}>
      <div className="flex items-center gap-2.5">
        {fullPaid ? (
          <span className="h-[18px] w-[18px] rounded-full border-2 flex items-center justify-center flex-none inst-check-btn"
            aria-label="שולם במלואו" style={{ borderColor: 'var(--st-good)', background: 'var(--st-good)' }}>
            <Check size={8} strokeWidth={3.5} color="#fff" />
          </span>
        ) : (
          <button type="button" disabled={busy} onClick={() => run(total, 'full')}
            aria-label="סמן את היתרה כשולמה" title="סמן את היתרה כשולמה"
            className="h-[18px] w-[18px] rounded-full border-2 flex items-center justify-center flex-none transition-all inst-check-btn disabled:opacity-40"
            style={{ borderColor: 'rgba(255,255,255,0.3)', background: 'transparent' }} />
        )}
        <span className="flex-1 text-xs font-semibold"
          style={{ color: fullPaid ? 'var(--st-good)' : 'rgba(255,255,255,0.8)' }}>
          {fullPaid ? 'שולם במלואו ✓'
            : received > 0 ? <>התקבל {fmt(received)} · יתרה <span style={{ color: '#fcd34d' }}>{fmt(left)}</span></>
            : 'סמן כשולם'}
        </span>
        <span className="text-base font-bold flex-none"
          style={{ color: fullPaid ? 'var(--st-good)' : '#fcd34d' }}>
          {fmt(total)}
        </span>
      </div>

      {showForm && (
        <form noValidate className="flex items-center gap-2" onSubmit={e => { e.preventDefault(); submit(); }}>
          <input type="number" inputMode="decimal" min="0" step="0.01" value={amount}
            onChange={e => { setAmount(e.target.value); setError(''); }}
            onKeyDown={e => { if (e.key === '-' || e.key === 'e' || e.key === 'E' || e.key === '+') e.preventDefault(); }}
            onWheel={e => e.currentTarget.blur()}
            placeholder={mode === 'fix' ? 'סה״כ שהתקבל בפועל (₪)' : 'סכום שהתקבל עכשיו (₪)'}
            aria-label={mode === 'fix' ? 'סה״כ שהתקבל בפועל' : 'סכום שהתקבל עכשיו'}
            aria-invalid={!!error}
            className="flex-1 min-w-0 h-11 md:h-9 px-3 text-xs outline-none" style={inputStyle} />
          <button type="submit" disabled={busy || !amount}
            className="btn-secondary h-9 text-xs flex-none" style={{ padding: '0 12px' }}>
            {busy ? 'שומר…' : mode === 'fix' ? 'עדכון' : 'הוספת תשלום'}
          </button>
        </form>
      )}

      {(showForm || (allowFix && received > 0)) && (
        <div className="flex items-center gap-3 text-xs">
          {!fullPaid && mode === 'add' && received > 0 && (
            <button type="button" disabled={busy} onClick={() => run(total, 'full')}
              className="transition hover:text-white disabled:opacity-40" style={{ color: 'var(--gray)' }}>
              סמן יתרה כשולמה
            </button>
          )}
          {allowFix && received > 0 && (
            <button type="button" disabled={busy}
              onClick={() => { setMode(m => m === 'fix' ? 'add' : 'fix'); setAmount(''); setError(''); }}
              className="transition hover:text-white disabled:opacity-40" style={{ color: 'var(--gray)' }}>
              {mode === 'fix' ? 'ביטול תיקון' : 'תיקון סכום שהתקבל'}
            </button>
          )}
        </div>
      )}

      {error && <p role="alert" className="text-xs" style={{ color: 'var(--st-bad)' }}>{error}</p>}
    </div>
  );
}

function ClientCard({ client, linkedProjects, onEdit, onDelete, onStatusChange, onViewProjects, onToggleProjectInstallment, onSetReceived, pendingInstallments }) {
  const key = normStatus(client.status);
  const st  = STATUS[key];

  const totalValue     = linkedProjects.reduce((s, p) => s + (p.total_amount || 0), 0);
  const ltv            = linkedProjects.reduce((s, p) => s + projectPaid(p), 0);
  const totalRemaining = clientBalance(linkedProjects);   // sum of each project's own balance
  const activeWork     = activeWorkCount(linkedProjects);   // projects that still need work

  // top-level card open/close
  const [isOpen,             setIsOpen]             = useState(false);
  // accordion state: which project installment drawers are open
  const [openAccordion,      setOpenAccordion]      = useState({});
  const toggleAccordion = id => setOpenAccordion(prev => ({ ...prev, [id]: !prev[id] }));
  // confirmation before marking inactive
  const [showInactiveConfirm, setShowInactiveConfirm] = useState(false);

  // links
  const [links,      setLinks]      = useState(client.links || []);
  const [addingLink, setAddingLink] = useState(false);
  const [newLink,    setNewLink]    = useState({ label: '', url: '' });
  const [savingLink, setSavingLink] = useState(false);

  async function persistLinks(updated) {
    setLinks(updated);
    await supabase.from('clients').update({ links: updated }).eq('id', client.id);
  }
  async function addLink() {
    const rawUrl = newLink.url.trim();
    if (!rawUrl) return;
    setSavingLink(true);
    const finalUrl = rawUrl.startsWith('http') ? rawUrl : 'https://' + rawUrl;
    const label    = newLink.label.trim() || finalUrl;
    await persistLinks([...links, { label, url: finalUrl }]);
    setNewLink({ label: '', url: '' });
    setAddingLink(false);
    setSavingLink(false);
  }
  async function removeLink(idx) {
    await persistLinks(links.filter((_, i) => i !== idx));
  }

  function handleStatusChange(s) {
    if (s === 'inactive') {
      const hasUnfinished = linkedProjects.some(p => p.status !== 'completed');
      const hasUnpaid     = totalRemaining > 0;
      if (hasUnfinished || hasUnpaid) {
        setShowInactiveConfirm(true);
        return;
      }
    }
    onStatusChange(client.id, s);
  }

  const joinDate = client.created_at
    ? new Date(client.created_at).toLocaleDateString('en-US', { month: '2-digit', year: 'numeric' })
    : null;

  const isInactive = key === 'inactive';

  return (
    <div className=" overflow-hidden group w-full"
      style={{
        background: 'rgb(var(--bg-surface))',
        border: '1px solid rgba(255,255,255,0.07)',
        borderRight: `3px solid ${st.color}`,
        boxShadow: '0 2px 20px rgba(0,0,0,0.25)',
        borderRadius: 'var(--radius)',
        opacity: isInactive ? 0.5 : 1,
        transition: 'opacity 0.2s',
      }}>

      {/* ── COLLAPSED CARD (always visible) ── */}
      <div className="px-4 pt-3 pb-2 cursor-pointer" onClick={() => setIsOpen(o => !o)}>

        {/* Row 1: Name + meta  |  Status */}
        <div className="flex items-start gap-3 mb-2.5">

          {/* Right: eye + name + projects pill */}
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-1.5 mb-1 flex-wrap">
              <Eye size={12} className="flex-none" style={{ color: 'rgba(255,255,255,0.3)' }} />
              <span className="text-[14px] font-bold truncate leading-snug"
                style={{ color: isInactive ? 'rgba(255,255,255,0.5)' : 'white' }}>
                {client.name}
              </span>
              {activeWork > 0 && (
                <span className="text-[11px] font-semibold px-1.5 py-0.5 flex-none"
                  style={{ background: 'rgba(167,139,250,0.12)', color: '#a78bfa' }}>
                  {activeWork} פרויקטים פעילים
                </span>
              )}
              {isInactive && (
                <span className="flex-none flex items-center gap-1 text-[11px] font-semibold px-1.5 py-0.5"
                  style={{ background: 'rgba(100,116,139,0.15)', color: '#94a3b8', border: '1px solid rgba(100,116,139,0.2)' }}>
                  <Archive size={9} />לא פעיל
                </span>
              )}
            </div>
            <div className="flex items-center gap-3 flex-wrap">
              {client.phone && (
                <a href={`tel:${client.phone}`} onClick={e => e.stopPropagation()}
                  className="flex items-center gap-1 text-xs transition hover:opacity-70"
                  style={{ color: 'rgba(255,255,255,0.3)' }}>
                  <Phone size={10} />{client.phone}
                </a>
              )}
              {client.email && (
                <a href={`mailto:${client.email}`} onClick={e => e.stopPropagation()}
                  className="flex items-center gap-1 text-xs transition hover:opacity-70"
                  style={{ color: 'rgba(255,255,255,0.3)' }}>
                  <Mail size={10} />{client.email}
                </a>
              )}
              {!client.phone && !client.email && (
                <span className="text-xs" style={{ color: 'rgba(255,255,255,0.18)' }}>אין פרטי קשר</span>
              )}
              {joinDate && (
                <span className="flex items-center gap-1 text-xs"
                  style={{ color: 'rgba(255,255,255,0.3)' }}>
                  <Calendar size={10} />הצטרף {joinDate}
                </span>
              )}
            </div>
          </div>

          {/* Edit/Delete — appear on hover, sit to the right of status in RTL */}
          <div className="flex-none flex items-center gap-0.5 opacity-0 group-hover:opacity-100 transition"
            onClick={e => e.stopPropagation()}>
            <button onClick={e => { e.stopPropagation(); onEdit(client); }}
              className="ibtn ibtn-sm" style={{ color: 'rgba(255,255,255,0.4)' }}>
              <Edit2 size={11} />
            </button>
            <button onClick={e => { e.stopPropagation(); onDelete(client.id); }}
              className="ibtn ibtn-sm btn-danger" style={{ padding: '4px' }}>
              <Trash2 size={11} />
            </button>
          </div>

          {/* Status — leftmost in RTL */}
          <div className="flex-none" onClick={e => e.stopPropagation()}>
            {isInactive ? (
              <button
                onClick={() => onStatusChange(client.id, 'green')}
                className="btn-success flex items-center gap-1.5 text-xs">
                הפוך לפעיל
              </button>
            ) : (
              <StatusDot status={key} onChange={handleStatusChange} />
            )}
          </div>
        </div>

        {/* ── Quick-links chips ── */}
        <div className="mt-2 flex flex-wrap items-center gap-1.5" onClick={e => e.stopPropagation()}>

          {/* Existing link chips */}
          {links.map((lnk, idx) => (
            <span key={idx} className="group/chip relative inline-flex">
              <a href={lnk.url} target="_blank" rel="noopener noreferrer"
                className="flex items-center gap-1 rounded-full text-[11px] font-medium px-2.5 py-0.5 transition hover:opacity-85"
                style={{ background: 'rgba(167,139,250,0.1)', color: '#c4b5fd', border: '1px solid rgba(167,139,250,0.2)' }}>
                <ExternalLink size={9} />
                {lnk.label}
              </a>
              <button
                onClick={e => { e.stopPropagation(); removeLink(idx); }}
                className="absolute -top-1.5 -left-0.5 h-3.5 w-3.5 rounded-full hidden group-hover/chip:flex items-center justify-center"
                style={{ background: 'var(--st-bad)', color: 'white', border: '2px solid rgb(var(--bg-surface))' }}>
                <X size={7} strokeWidth={3} />
              </button>
            </span>
          ))}

          {/* + button — invisible until card hover */}
          {!addingLink && (
            <button
              onClick={() => setAddingLink(true)}
              className={`flex items-center gap-0.5 rounded-full px-2 py-0.5 text-[11px] transition hover:opacity-80 ${links.length === 0 ? 'opacity-0 group-hover:opacity-100' : ''}`}
              style={{ color: 'rgba(167,139,250,0.5)', border: '1px dashed rgba(167,139,250,0.22)' }}>
              <Plus size={9} />
              {links.length === 0 && <span>קישור</span>}
            </button>
          )}

        </div>

        {/* Row 2: Remaining + progress bar */}
        {totalValue > 0 && (
          <div className="space-y-1.5 mt-3">
            <div className="flex items-center justify-between">
              {/* Right: label + remaining amount inline */}
              <div className="flex items-center gap-1.5">
                <span className="text-xs" style={{ color: 'rgba(255,255,255,0.32)' }}>נותר לתשלום</span>
                <span className="text-xs font-bold tabular-nums"
                  style={{ color: totalRemaining > 0 ? '#fcd34d' : 'var(--st-good)' }}>
                  {totalRemaining > 0 ? fmt(totalRemaining) : '✓ שולם הכל'}
                </span>
              </div>
              {/* Left: total project value */}
              <span className="text-xs tabular-nums" style={{ color: 'rgba(255,255,255,0.28)' }}>
                {fmt(totalValue)}
              </span>
            </div>
            <div className="h-1.5 rounded-full overflow-hidden"
              style={{ background: 'rgba(255,255,255,0.07)' }}>
              <div className="h-full rounded-full transition-all duration-500"
                style={{
                  width: `${Math.min(100, totalValue > 0 ? Math.round(ltv / totalValue * 100) : 0)}%`,
                  background: totalRemaining > 0
                    ? 'linear-gradient(to left, #fcd34d, #f59e0b)'
                    : 'var(--st-good)',
                }} />
            </div>
          </div>
        )}
      </div>

      {/* Footer: expand toggle */}
      <div className="px-3 py-1.5" style={{ borderTop: '1px solid rgba(255,255,255,0.05)' }}>
        <button onClick={() => setIsOpen(o => !o)}
          className="flex items-center gap-1 text-xs transition hover:opacity-80"
          style={{ color: 'rgba(255,255,255,0.28)' }}>
          <ChevronDown size={13} className="transition-transform duration-200"
            style={{ transform: isOpen ? 'rotate(180deg)' : 'rotate(0deg)' }} />
          {isOpen ? 'סגור' : 'פרטים נוספים'}
        </button>
      </div>

      {/* ── EXPANDED BODY ── */}
      {isOpen && (
        <>
          {/* Notes */}
          {client.notes && (
            <div className="px-4 pb-3 pt-2"
              style={{ borderTop: '1px solid rgba(255,255,255,0.05)' }}>
              <span className="text-xs" style={{ color: 'rgba(255,255,255,0.35)' }}>
                {client.notes}
              </span>
            </div>
          )}

          {/* Stats strip */}
          {linkedProjects.length > 0 && (
            <div className="flex"
              style={{ borderTop: '1px solid rgba(255,255,255,0.07)', borderBottom: '1px solid rgba(255,255,255,0.07)', background: 'rgba(255,255,255,0.02)' }}>
              <div className="flex-1 px-3 py-3 text-center">
                <div className="text-xs font-bold uppercase tracking-widest mb-1" style={{ color: 'rgba(253,211,36,0.5)' }}>שווי לקוח כולל</div>
                <div className="text-base font-bold leading-none" style={{ color: ltv > 0 ? 'var(--yellow)' : 'rgba(253,211,36,0.25)' }}>
                  {ltv > 0 ? fmt(ltv) : '₪0'}
                </div>
              </div>
              <div style={{ width: 1, background: 'rgba(255,255,255,0.07)', flexShrink: 0 }} />
              <div className="flex-1 px-3 py-3 text-center">
                <div className="text-xs font-bold uppercase tracking-widest mb-1"
                  style={{ color: totalRemaining > 0 ? 'rgba(252,211,77,0.45)' : 'rgba(134,239,172,0.45)' }}>
                  {totalRemaining > 0 ? 'נותר לתשלום' : 'שולם הכל'}
                </div>
                <div className="text-base font-bold leading-none"
                  style={{ color: totalRemaining > 0 ? '#fcd34d' : 'var(--st-good)' }}>
                  {fmt(totalRemaining > 0 ? totalRemaining : ltv)}
                </div>
              </div>
              <div style={{ width: 1, background: 'rgba(255,255,255,0.07)', flexShrink: 0 }} />
              <div className="flex-1 px-3 py-3 text-center">
                <div className="text-xs font-bold uppercase tracking-widest mb-1" style={{ color: 'rgba(167,139,250,0.5)' }}>פרויקטים</div>
                <div className="text-base font-bold leading-none" style={{ color: '#a78bfa' }}>{linkedProjects.length}</div>
              </div>
            </div>
          )}

          {/* Projects + installments — always visible, no extra click needed */}
          {linkedProjects.length > 0 && (
            <div className="mx-4 mb-3 space-y-2" style={{ paddingTop: 12 }}>
              {linkedProjects.map(proj => {
                const plan      = proj.installment_plan || [];
                const hasPlan   = plan.length > 0;
                const balance   = projectBalance(proj);                       // same rule as the projects tab
                const fullPaid  = !hasPlan && proj.total_amount > 0 && balance === 0;
                const allPaid   = hasPlan ? balance === 0 : fullPaid;
                const pst       = PROJECT_STATUS[proj.status] || PROJECT_STATUS.not_started;
                const paidAmt   = projectPaid(proj);
                const paidPct   = proj.total_amount > 0 ? Math.min(Math.round(paidAmt / proj.total_amount * 100), 100) : 0;

                return (
                  <div key={proj.id} className=" overflow-hidden"
                    style={{ border: '1px solid rgba(255,255,255,0.08)', background: 'rgba(255,255,255,0.015)', borderRadius: 'var(--radius)' }}>

                    {/* ── Project header ── */}
                    <div className="flex items-center gap-2 px-3 py-2.5">
                      {/* progress bar dot */}
                      <div className="flex-none w-1.5 h-1.5 rounded-full"
                        style={{ background: allPaid ? 'var(--st-good)' : pst.color }} />
                      <span className="flex-1 text-xs font-semibold truncate"
                        style={{ color: 'rgba(255,255,255,0.85)' }}>
                        {proj.name}
                      </span>
                      <span className="flex-none text-[11px] font-semibold px-1.5 py-0.5 "
                        style={{ color: pst.color, background: pst.bg, border: `1px solid ${pst.border}`, borderRadius: 'var(--radius)' }}>
                        {pst.label}
                      </span>
                      {proj.total_amount > 0 && (
                        <span className="flex-none text-[11px] tabular-nums font-semibold"
                          style={{ color: allPaid ? 'var(--st-good)' : '#fcd34d' }}>
                          {fmt(paidAmt)}<span style={{ color: 'rgba(255,255,255,0.25)', fontWeight: 400 }}> / {fmt(proj.total_amount)}</span>
                        </span>
                      )}
                      <button onClick={e => { e.stopPropagation(); onViewProjects(client.id); }}
                        className="flex-none text-xs opacity-30 hover:opacity-70 transition-opacity"
                        style={{ color: 'white' }} title="עבור לפרויקט">←</button>
                    </div>

                    {/* ── Payment progress bar ── */}
                    {proj.total_amount > 0 && (
                      <div className="h-[2px] w-full" style={{ background: 'rgba(255,255,255,0.06)' }}>
                        <div className="h-full transition-all duration-500"
                          style={{ width: `${paidPct}%`, background: allPaid ? 'var(--st-good)' : 'linear-gradient(to left, #fcd34d, #f59e0b)' }} />
                      </div>
                    )}

                    {/* ── Payments — always visible (shared with the project card) ── */}
                    {(hasPlan || proj.total_amount > 0) && (
                      <div className="px-3 pt-2 pb-3">
                        <ProjectPaymentControls proj={proj} onToggleProjectInstallment={onToggleProjectInstallment}
                          onSetReceived={onSetReceived} pendingInstallments={pendingInstallments} />
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {/* Empty state */}
          {linkedProjects.length === 0 && (
            <div className="px-4 pb-4 pt-2 flex flex-col items-center gap-2 text-center">
              <Briefcase size={22} style={{ color: 'rgba(255,255,255,0.1)' }} />
              <span className="text-xs" style={{ color: 'rgba(255,255,255,0.25)' }}>אין פרויקטים עדיין</span>
              <button onClick={() => onViewProjects(client.id)}
                className="text-xs font-semibold hover:opacity-80 transition"
                style={{ color: 'rgba(167,139,250,0.7)' }}>
                + הוסף פרויקט ראשון
              </button>
            </div>
          )}

          {/* Footer */}
          {linkedProjects.length > 0 && (
            <div className="px-4 py-2.5 flex items-center"
              style={{ borderTop: '1px solid rgba(255,255,255,0.05)' }}>
              <button onClick={() => onViewProjects(client.id)}
                className="flex items-center gap-1.5 text-xs hover:opacity-80 transition"
                style={{ color: 'rgba(167,139,250,0.6)' }}>
                <FolderOpen size={11} /> כל הפרויקטים ←
              </button>
            </div>
          )}
        </>
      )}

      {/* ── ADD LINK MODAL ── */}
      {addingLink && (
        <Modal
          title={`הוספת קישור — ${client.name}`}
          onClose={() => { setAddingLink(false); setNewLink({ label: '', url: '' }); }}>
          <div className="space-y-4">
            <Field label="שם הקישור">
              <input
                autoFocus
                value={newLink.label}
                onChange={e => setNewLink(n => ({ ...n, label: e.target.value }))}
                placeholder="לדוגמה: אתר, דרייב, תיק לקוח..."
                className="w-full px-3 py-2.5 text-base outline-none"
                style={inputStyle} />
            </Field>
            <Field label="כתובת URL">
              <input
                value={newLink.url}
                onChange={e => setNewLink(n => ({ ...n, url: e.target.value }))}
                placeholder="https://..."
                onKeyDown={e => { if (e.key === 'Enter') addLink(); }}
                className="w-full px-3 py-2.5 text-base outline-none"
                style={inputStyle} />
            </Field>
            <button
              onClick={addLink}
              disabled={!newLink.url.trim() || savingLink}
              className="w-full py-2.5 text-base font-semibold transition hover:opacity-90 disabled:opacity-30 btn-primary">
              {savingLink ? 'שומר...' : 'הוסף קישור'}
            </button>
          </div>
        </Modal>
      )}

      {/* ── INACTIVE CONFIRMATION POPUP ── */}
      {showInactiveConfirm && (
        <ModalPortal>
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4"
          style={{ background: 'rgba(0,0,0,0.75)' }}
          onClick={() => setShowInactiveConfirm(false)}>
          <div className="w-full max-w-sm  p-6"
            style={{ background: 'rgb(var(--bg-surface))', border: '1px solid rgba(255,255,255,0.1)', boxShadow: '0 20px 60px rgba(0,0,0,0.6)', borderRadius: 'var(--radius)' }}
            onClick={e => e.stopPropagation()}>
            <div className="flex items-center gap-2 mb-4">
              <AlertCircle size={18} style={{ color: 'var(--st-warn)', flexShrink: 0 }} />
              <h3 className="text-base font-semibold text-white">להעביר ללא פעיל?</h3>
            </div>
            <div className="mb-5 space-y-2">
              {linkedProjects.some(p => p.status !== 'completed') && (
                <p className="text-xs" style={{ color: 'rgba(255,255,255,0.55)' }}>
                  ⚠️ ל<span className="font-bold text-white">{client.name}</span> יש פרויקטים שלא הסתיימו
                </p>
              )}
              {totalRemaining > 0 && (
                <p className="text-xs" style={{ color: 'rgba(255,255,255,0.55)' }}>
                  💰 נותר תשלום פתוח של <span className="font-bold" style={{ color: '#fcd34d' }}>{fmt(totalRemaining)}</span>
                </p>
              )}
              <p className="text-xs pt-1" style={{ color: 'rgba(255,255,255,0.3)' }}>
                האם אתה בטוח שברצונך להעביר לקוח זה ללא פעיל?
              </p>
            </div>
            <div className="flex gap-2">
              <button onClick={() => setShowInactiveConfirm(false)}
                className="btn-ghost flex-1 py-2 text-base font-semibold">
                ביטול
              </button>
              <button onClick={() => { setShowInactiveConfirm(false); onStatusChange(client.id, 'inactive'); }}
                className="btn-secondary flex-1 py-2 text-base font-semibold">
                הפוך ללא פעיל
              </button>
            </div>
          </div>
        </div>
        </ModalPortal>
      )}
    </div>
  );
}

// ── ProjectCard ───────────────────────────────────────────────
function ProjectCard({ project, client, onEdit, onDelete, onStatusChange, onToggleStage,
  paymentOpen, onTogglePayment, onToggleProjectInstallment, onSetReceived, pendingInstallments }) {
  const [isOpen, setIsOpen] = useState(false);
  const expanded   = isOpen || paymentOpen;   // opening the payments also opens the card
  const paymentRef = useRef(null);
  useEffect(() => {
    if (paymentOpen) paymentRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [paymentOpen]);

  const types     = (Array.isArray(project.type) ? project.type : (project.type ? [project.type] : []))
                      .filter(k => PROJECT_TYPES[k])
                      .map(k => ({ key: k, ...PROJECT_TYPES[k] }));
  const awaiting  = projectBizState(project) === BIZ_AWAITING;
  const balance   = projectBalance(project);
  // Card stripe = the status colour (same pattern as the client cards)
  const pst       = awaiting ? AWAITING_PAYMENT_STATUS : (PROJECT_STATUS[project.status] || PROJECT_STATUS.not_started);
  const paidAmt   = projectPaid(project);
  const pct       = project.total_amount > 0 ? Math.min(Math.round(paidAmt / project.total_amount * 100), 100) : 0;
  const stages    = project.stages || [];
  const doneCount = stages.filter(s => s.done).length;
  const stagePct  = stages.length > 0 ? Math.round(doneCount / stages.length * 100) : 0;
  const isOverdue = project.deadline && new Date(project.deadline) < new Date() && project.status !== 'completed';

  // Stage groups
  const withIdx   = stages.map((s, i) => ({ ...s, _idx: i }));
  const doneStages = withIdx.filter(s => s.done);
  const undone    = withIdx.filter(s => !s.done);
  const nextStage = undone[0] || null;
  const nextIdx   = nextStage ? nextStage._idx : -1;
  const upcoming  = undone.slice(1, 3);

  return (
    <div className=" overflow-hidden group"
      style={{ background: 'rgb(var(--bg-surface))', border: '1px solid var(--line)', borderRight: `3px solid ${pst.color}`, borderRadius: 'var(--radius)' }}>

      {/* ── Collapsed bar — table row layout ── */}
      <div className="transition-colors hover:bg-white/[0.03]">
        {/* Mobile: the actions sit on their own row under the name, so the name keeps the full width */}
        <div className="flex flex-wrap sm:flex-nowrap items-stretch">

          {/* Main clickable area */}
          <button onClick={() => { if (expanded) { setIsOpen(false); if (paymentOpen) onTogglePayment(project.id, false); } else setIsOpen(true); }}
            aria-expanded={expanded}
            className={`basis-full sm:basis-auto flex-1 flex items-stretch min-w-0 text-right ${FOCUS_RING}`}
            style={{ borderRadius: 'var(--radius)' }}>

            {/* Col A: name + client */}
            <div className="flex items-center gap-2 flex-1 min-w-0 px-4 py-3">
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-[15px] font-semibold truncate text-white leading-tight">{project.name}</span>
                  {isOverdue && <Clock size={14} className="flex-none" style={{ color: 'var(--st-bad)' }} aria-label="באיחור" />}
                </div>
                {client && (
                  <div className="text-xs mt-0.5 leading-tight" style={{ color: 'var(--gray)' }}>{client.name}</div>
                )}
                {awaiting && (
                  <div className="text-xs mt-1 leading-tight font-semibold tabular-nums" style={{ color: 'var(--st-warn)' }}>
                    יתרה לתשלום <span dir="ltr">{fmt(balance)}</span>
                  </div>
                )}
              </div>
            </div>

            {/* Col B: type badges */}
            {types.length > 0 && (
              <div className="hidden sm:flex items-center flex-none px-4 py-3"
                style={{ borderRight: '1px solid var(--line)' }}>
                <div className="flex flex-wrap gap-1.5">
                  {types.map(t => (
                    <span key={t.key} className="badge badge-default">{t.label}</span>
                  ))}
                </div>
              </div>
            )}

            {/* Col C: paid / total */}
            {project.total_amount > 0 && (
              <div className="hidden sm:flex flex-col justify-center items-end flex-none px-4 py-3"
                style={{ borderRight: '1px solid var(--line)' }}>
                <span className="text-xs leading-none mb-1" style={{ color: 'var(--gray)' }}>שולם / סה״כ</span>
                <span className="text-[13px] font-semibold tabular-nums leading-none">
                  <span style={{ color: balance > 0 ? 'var(--yellow)' : 'var(--st-good)' }}>{fmt(paidAmt)}</span>
                  <span style={{ color: 'var(--gray)', fontWeight: 400 }}> / {fmt(project.total_amount)}</span>
                </span>
              </div>
            )}

            {/* Col C: estimated hours — sm+ */}
            {project.estimated_hours > 0 && (
              <div className="hidden sm:flex flex-col justify-center items-center w-16 flex-none px-3 py-3"
                style={{ borderRight: '1px solid var(--line)' }}>
                <span className="text-xs leading-none mb-1" style={{ color: 'var(--gray)' }}>שעות</span>
                <span className="flex items-center gap-1 text-base font-bold leading-none text-white">
                  <Clock size={14} className="flex-none" style={{ color: 'var(--gray)' }} />{project.estimated_hours}
                </span>
              </div>
            )}

            {/* Col D: stage completion % — sm+ */}
            {stages.length > 0 && (
              <div className="hidden sm:flex flex-col justify-center items-center w-14 flex-none px-2 py-3"
                style={{ borderRight: '1px solid var(--line)' }}>
                <span className="text-xs leading-none mb-1" style={{ color: 'var(--gray)' }}>שלבים</span>
                <span className="text-base font-bold tabular-nums leading-none"
                  style={{ color: stagePct === 100 ? 'var(--st-good)' : 'var(--white)' }}>
                  {stagePct === 100 ? '✓' : `${stagePct}%`}
                </span>
              </div>
            )}

            {/* Chevron */}
            <div className="flex items-center px-2 flex-none">
              <ChevronDown size={16} className="flex-none transition-transform duration-200"
                style={{ color: 'var(--gray)', transform: expanded ? 'rotate(180deg)' : 'rotate(0deg)' }} />
            </div>
          </button>

          {/* Status badge + edit/delete */}
          <div className="w-full sm:w-auto flex items-center justify-end sm:justify-start gap-2 px-3 py-2 sm:py-0 flex-none border-t sm:border-t-0 sm:border-r border-[color:var(--line)]">
            <ProjectStatusBadge status={project.status} awaitingPayment={awaiting}
              onChange={s => onStatusChange(project.id, s)} />
            <button onClick={e => { e.stopPropagation(); onEdit(project); }} type="button"
              aria-label="עריכת פרויקט" title="עריכה"
              className={`ibtn ibtn-sm ${FOCUS_RING}`} style={{ color: 'var(--white)' }}>
              <Edit2 size={16} />
            </button>
            <button onClick={e => { e.stopPropagation(); onDelete(project.id); }} type="button"
              aria-label="מחיקת פרויקט" title="מחיקה"
              className={`ibtn ibtn-sm btn-danger ${FOCUS_RING}`} style={{ padding: 0 }}>
              <Trash2 size={16} />
            </button>
          </div>
        </div>

        {/* Full-width stage progress bar */}
        {stages.length > 0 && (
          <div className="h-1 w-full" style={{ background: 'rgba(255,255,255,0.06)' }}>
            <div className="h-full transition-all duration-700"
              style={{ width: `${stagePct}%`, background: 'var(--st-good)' }} />
          </div>
        )}
      </div>

      {/* ── Expanded body ── */}
      {expanded && (
        <div style={{ borderTop: '1px solid var(--line)' }}>

          {/* Payment line */}
          {project.total_amount > 0 && (
            <div className="px-4 pt-3 pb-2 flex items-center gap-1.5 flex-wrap">
              <span className="text-xs font-bold" dir="ltr" style={{ color: balance > 0 ? 'var(--yellow)' : 'var(--st-good)' }}>
                {fmt(paidAmt)}
              </span>
              <span className="text-xs" style={{ color: 'var(--gray)' }}>שולם מתוך</span>
              <span className="text-xs font-semibold text-white" dir="ltr">{fmt(project.total_amount)}</span>
              {balance > 0
                ? <span className="text-xs" style={{ color: 'var(--gray)' }}>({pct}%) · נותרו <span dir="ltr">{fmt(balance)}</span></span>
                : <Check size={14} style={{ color: 'var(--st-good)' }} />
              }
              <button type="button" onClick={() => onTogglePayment(project.id, !paymentOpen)}
                aria-expanded={!!paymentOpen}
                className={`ms-auto text-xs font-semibold transition hover:text-white ${FOCUS_RING}`}
                style={{ color: paymentOpen ? 'var(--gray)' : 'var(--yellow)' }}>
                {paymentOpen ? 'הסתרת התשלומים' : 'תיעוד תשלום'}
              </button>
            </div>
          )}

          {/* Payments — the same controls as in the client card (corrections stay under the client) */}
          {paymentOpen && project.total_amount > 0 && (
            <div ref={paymentRef} className="px-4 pb-3">
              <ProjectPaymentControls proj={project} allowFix={false} source="project-card"
                onToggleProjectInstallment={onToggleProjectInstallment}
                onSetReceived={onSetReceived} pendingInstallments={pendingInstallments} />
            </div>
          )}

          {/* Stages checklist */}
          {stages.length > 0 && (
            <div className="mx-4 mb-3" style={{ borderTop: '1px solid rgba(255,255,255,0.05)', paddingTop: 12 }}>

              {/* Done stages */}
              {doneStages.map(stage => (
                <div key={stage.id ?? stage._idx} className="flex items-center gap-2 mb-1.5">
                  <button onClick={() => onToggleStage(project.id, stage._idx)}
                    className="h-4 w-4 rounded-full border-2 flex items-center justify-center flex-none transition-all"
                    style={{ borderColor: 'var(--st-good)', background: 'var(--st-good)', flexShrink: 0 }} title="בטל סימון">
                    <Check size={8} strokeWidth={3.5} color="#fff" />
                  </button>
                  <span className="flex-1 text-xs truncate"
                    style={{ color: 'rgba(255,255,255,0.25)', textDecoration: 'line-through' }}>
                    {stage.label}
                  </span>
                </div>
              ))}

              {doneStages.length > 0 && undone.length > 0 && (
                <div className="mb-2" style={{ height: 1, background: 'rgba(255,255,255,0.05)' }} />
              )}

              {/* Next stage */}
              {nextStage && (
                <div className="flex items-center gap-2.5  px-3 py-2.5 mb-1.5"
                  style={{ background: 'rgba(99,204,89,0.06)', border: '1px solid rgba(99,204,89,0.2)', borderRadius: 'var(--radius)' }}>
                  <button onClick={() => onToggleStage(project.id, nextIdx)}
                    className="h-[18px] w-[18px] rounded-full border-2 flex-none"
                    style={{ borderColor: 'rgba(99,204,89,0.7)', background: 'transparent', flexShrink: 0 }}
                    title="סמן שלב כהושלם" aria-label="סמן שלב כהושלם" />
                  <span className="text-xs font-semibold flex-1 truncate" style={{ color: 'rgba(255,255,255,0.9)' }}>
                    {nextStage.label}
                  </span>
                  <span className="text-xs flex-none" style={{ color: 'var(--gray)' }}>
                    שלב {nextIdx + 1}
                  </span>
                </div>
              )}

              {/* Upcoming stages */}
              {upcoming.map(stage => (
                <div key={stage.id ?? stage._idx} className="flex items-center gap-2 mt-1 px-1">
                  <div className="h-3.5 w-3.5 rounded-full border flex-none"
                    style={{ borderColor: 'rgba(255,255,255,0.12)', flexShrink: 0 }} />
                  <span className="text-xs flex-1 truncate" style={{ color: 'rgba(255,255,255,0.28)' }}>
                    {stage.label}
                  </span>
                </div>
              ))}

              {!nextStage && (
                <div className="flex items-center gap-2  px-3 py-2.5"
                  style={{ background: 'rgba(99,204,89,0.07)', border: '1px solid rgba(99,204,89,0.2)', borderRadius: 'var(--radius)' }}>
                  <Check size={14} strokeWidth={2.5} style={{ color: 'var(--st-good)' }} />
                  <span className="text-xs font-semibold" style={{ color: 'var(--st-good)' }}>כל השלבים הושלמו</span>
                </div>
              )}
            </div>
          )}

          {/* Footer */}
          {(project.deadline || project.estimated_hours || project.notes) && (
            <div className="px-4 py-2.5 flex flex-wrap items-center gap-x-3 gap-y-0.5"
              style={{ borderTop: '1px solid rgba(255,255,255,0.05)' }}>
              {project.deadline && (
                <span className="flex items-center gap-1 text-xs"
                  style={{ color: isOverdue ? 'var(--st-bad)' : 'rgba(255,255,255,0.28)' }}>
                  <Calendar size={10} />{fmtDate(project.deadline)}
                </span>
              )}
              {project.estimated_hours > 0 && (
                <span className="flex items-center gap-1 text-xs" style={{ color: 'rgba(255,255,255,0.28)' }}>
                  <Clock size={10} />{project.estimated_hours} שעות
                </span>
              )}
              {project.notes && (
                <span className="text-xs truncate max-w-[200px]" style={{ color: 'rgba(255,255,255,0.25)' }}>
                  {project.notes}
                </span>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

// ── Main ──────────────────────────────────────────────────────
export default function Clients() {
  useTrackPage('לקוחות ופרויקטים');
  const { user } = useUser();
  const userId   = user?.id;
  const location = useLocation();
  const dialog   = useDialog();

  // Clients state
  const [clients,      setClients]      = useState([]);
  const [loading,      setLoading]      = useState(true);
  const [filterStatus, setFilterStatus] = useState('all');
  const [modal,        setModal]        = useState(null);
  const [form,         setForm]         = useState(EMPTY_FORM);
  const [saving,       setSaving]       = useState(false);

  // Projects state
  const [tab,              setTab]              = useState('clients');
  const [projects,         setProjects]         = useState([]);
  const [projModal,        setProjModal]        = useState(null);
  const [projectForm,      setProjectForm]      = useState(EMPTY_PROJECT);
  const [filterProjStatus, setFilterProjStatus] = useState(BIZ_ACTIVE); // 'active' | 'awaiting_payment' | 'closed'
  const [filterClientId,   setFilterClientId]   = useState('all');
  const [projSaving,       setProjSaving]       = useState(false);

  const [noClientWarn,     setNoClientWarn]     = useState(false); // shown when trying to add project with no clients
  const [balanceDialog,    setBalanceDialog]    = useState(null);  // { balance, resolve } — work done, payment still open
  const [pendingProjForm,  setPendingProjForm]  = useState(null);  // project form saved while user creates a new client

  // Priority groups + drag state
  const [projGroups,    setProjGroups]    = useState({ now: [], soon: [], later: [] });
  const [draggingId,    setDraggingId]    = useState(null);
  const [draggingGroup, setDraggingGroup] = useState(null);
  const [dragOverId,    setDragOverId]    = useState(null);
  const [dragOverGroup, setDragOverGroup] = useState(null);

  // ── Safe project writes ───────────────────────────────────
  // 1. Writes to the same project run one after another, so they reach the DB in the order they were made.
  // 2. Every update must change exactly that one row (by id); otherwise it throws.
  // 3. expect (optional): { column: value } this screen last saw. The check is part of the same UPDATE
  //    (… WHERE id = X AND status = … AND received_amount = …), so it is atomic in the DB — not a read first.
  //    If someone/something changed those values meanwhile, 0 rows change, nothing is overwritten,
  //    no success is shown, and the screen reloads.
  const writeChains = useRef({});
  // Latest projects, readable between two clicks that come before React re-renders
  // (a handler's own `projects` can be one click behind → lost update).
  const projectsRef = useRef(projects);
  projectsRef.current = projects;
  const latestProject = id => projectsRef.current.find(p => p.id === id);
  function patchLocal(id, patch) {
    projectsRef.current = projectsRef.current.map(p => p.id === id ? { ...p, ...patch } : p);
    setProjects(prev => prev.map(p => p.id === id ? { ...p, ...patch } : p));
  }
  function writeProject(id, patch, expect = {}, action = 'update') {
    const run = async () => {
      const entry = { kind: 'write', action, id, ...describePatch(patch), guarded: Object.keys(expect) };
      let q = supabase.from('projects').update(patch).eq('id', id);
      for (const [col, val] of Object.entries(expect)) {
        if (val == null) q = q.is(col, null);
        else q = q.eq(col, typeof val === 'object' ? JSON.stringify(val) : val);
      }
      const { data, error } = await q.select('id');
      if (error) { logProjectEvent({ ...entry, outcome: 'error' }); throw error; }
      if (!data || data.length !== 1 || data[0].id !== id) {
        logProjectEvent({ ...entry, outcome: 'stale' });
        const e = new Error('stale'); e.stale = true; throw e;
      }
      logProjectEvent({ ...entry, outcome: 'ok' });
    };
    const next = (writeChains.current[id] || Promise.resolve()).catch(() => {}).then(run);
    writeChains.current[id] = next;
    return next;
  }
  const paymentGuard = (proj, extra = {}) => ({
    ...extra,
    received_amount:  proj.received_amount  ?? null,
    installment_plan: proj.installment_plan ?? null,
  });
  async function handleWriteError(err, label) {
    console.error(`[${label}]`, err);
    await loadProjects();   // show what is really saved
    await dialog.alert(err?.stale
      ? 'הפרויקט השתנה בינתיים ממקום אחר, ולכן השינוי לא נשמר. הנתונים נטענו מחדש. אפשר לנסות שוב.'
      : 'שגיאה בשמירה: ' + (err?.message || err));
  }

  useEffect(() => { if (userId) { loadClients(); loadProjects(); } }, [userId]);

  // Load saved priority groups from localStorage
  useEffect(() => {
    if (!userId) return;
    try {
      const saved = localStorage.getItem(`proj_groups_${userId}`);
      if (saved) setProjGroups(JSON.parse(saved));
    } catch {}
  }, [userId]);

  // Auto-open new client modal when navigated from Pipeline with a closed lead
  useEffect(() => {
    if (location.state?.openNewClient) {
      const prefill = location.state.prefillName || '';
      setForm({ ...EMPTY_FORM, name: prefill });
      setModal({ mode: 'add' });
      window.history.replaceState({}, '');
    }
    // Auto-open new project modal when navigated from Dashboard after new deal
    if (location.state?.openNewProject) {
      setTab('projects');
      setProjectForm({
        ...EMPTY_PROJECT,
        total_amount:    location.state.prefillTotalAmount    || '',
        received_amount: location.state.prefillReceivedAmount || '',
      });
      setProjModal({ mode: 'add' });
      window.history.replaceState({}, '');
    }
  }, [location.state]);

  async function loadClients() {
    setLoading(true);
    const { data } = await supabase.from('clients').select('*').order('created_at', { ascending: false });
    setClients(data || []);
    setLoading(false);
  }

  async function loadProjects() {
    const { data, error } = await supabase.from('projects').select('*').order('created_at', { ascending: false });
    if (error) console.error('[loadProjects] error:', error);
    else checkExternalChanges(data || []);   // diagnostic log only (P3)
    setProjects(data || []);
  }

  // ── Client CRUD ───────────────────────────────────────────
  function openAdd() { setForm(EMPTY_FORM); setModal({ mode: 'add' }); }
  function openEdit(client) {
    setForm({
      name:   client.name   || '',
      phone:  client.phone  || '',
      email:  client.email  || '',
      status: normStatus(client.status),
      notes:  client.notes  || '',
    });
    setModal({ mode: 'edit', client });
  }
  async function saveClient() {
    if (!form.name.trim()) return;
    setSaving(true);
    try {
      const payload = {
        user_id: userId,
        name:    form.name.trim(),
        phone:   form.phone.trim(),
        email:   form.email.trim(),
        status:  form.status,
        notes:   form.notes.trim(),
      };
      if (modal.mode === 'add') {
        const { data, error } = await supabase.from('clients').insert(payload).select().single();
        if (error) throw error;
        if (data) {
          setClients(prev => [data, ...prev]);
          // If we came from the project modal — reopen it with the new client pre-selected
          if (pendingProjForm !== null) {
            const saved = pendingProjForm;
            setPendingProjForm(null);
            setModal(null);
            setTab('projects');
            setProjectForm({ ...saved, client_id: data.id });
            setProjModal({ mode: 'add' });
            return;
          }
        }
      } else {
        const { error } = await supabase.from('clients').update(payload).eq('id', modal.client.id);
        if (error) throw error;
        setClients(prev => prev.map(c => c.id === modal.client.id ? { ...c, ...payload } : c));
      }
      setModal(null);
    } catch (err) { await dialog.alert('שגיאה: ' + err.message); }
    finally { setSaving(false); }
  }
  async function removeClient(id) {
    if (!await dialog.confirm('הלקוח ימחק לצמיתות.', { title: 'מחיקת לקוח', confirmText: 'מחיקה' })) return;
    setClients(prev => prev.filter(c => c.id !== id));
    await supabase.from('clients').delete().eq('id', id);
  }
  async function quickStatusChange(clientId, s) {
    setClients(prev => prev.map(c => c.id === clientId ? { ...c, status: s } : c));
    // if client is being reactivated while the inactive filter is on, reset the filter so it appears
    if (s !== 'inactive' && filterStatus === 'inactive') setFilterStatus('all');
    await supabase.from('clients').update({ status: s }).eq('id', clientId);
  }

  // ── Project CRUD ──────────────────────────────────────────
  function openAddProject(clientId = '') {
    setProjectForm({ ...EMPTY_PROJECT, client_id: clientId });
    setProjModal({ mode: 'add' });
  }

  // Guard: can't open a project without at least one client
  function tryOpenAddProject(clientId = '') {
    if (clients.length === 0) {
      setNoClientWarn(true);
      setTab('clients');
    } else {
      setNoClientWarn(false);
      openAddProject(clientId);
    }
  }
  function openEditProject(project) {
    setProjectForm(formFromProject(project));
    setProjModal({ mode: 'edit', project });
  }
  async function saveProject() {
    if (!projectForm.name.trim()) return;
    if (projModal.conflict?.finConflict) {
      await dialog.alert('הסכומים או התשלומים השתנו במקום אחר וגם כאן. כדי לא לדרוס נתונים כספיים, יש לטעון קודם את הנתונים הכספיים השמורים (בראש החלון), לבדוק אותם ורק אז לשמור.');
      return;
    }
    const draftAtSave = projectForm;
    setProjSaving(true);
    try {
      const planToSave = projectForm.installment_plan.map(({ id, ...r }) => ({
        label: r.label, percentage: parseFloat(r.percentage) || 0,
        amount: parseFloat(r.amount) || 0, paid: r.paid, date: r.date || null,
      }));
      const prevProject = projModal.mode === 'edit' ? projModal.project : null;
      // Payments are managed in the client card. Editing a project keeps what was received as it is.
      const computedReceived = planToSave.length > 0
        ? computePaid(planToSave, parseFloat(projectForm.total_amount) || 0)
        : prevProject ? (Number(prevProject.received_amount) || 0) : parseFloat(projectForm.received_amount) || 0;
      if (prevProject && Math.round(computedReceived) !== Math.round(projectPaid(prevProject))) {
        await dialog.alert('השינוי הזה משנה את סכום התשלומים שכבר התקבלו. עדכון תשלומים מתבצע בכרטיס הלקוח, בטאב לקוחות.');
        return;
      }

      const payload = {
        user_id:         userId,
        name:            projectForm.name.trim(),
        client_id:       projectForm.client_id || null,
        type:            projectForm.type,
        status:          projectForm.status,
        total_amount:    parseFloat(projectForm.total_amount) || 0,
        received_amount: computedReceived,
        estimated_hours: parseFloat(projectForm.estimated_hours) || null,
        installment_plan: planToSave,
        stages:          (projectForm.stages || []).map(({ id, ...s }) => s),
        start_date:      projectForm.start_date || null,
        deadline:        projectForm.deadline   || null,
        notes:           projectForm.notes.trim(),
      };
      // Marking the work as done while a balance is open → ask first (cancel = nothing is saved)
      const nextProject = { ...(prevProject || {}), ...payload };
      const turnsCompleted = payload.status === 'completed' && prevProject?.status !== 'completed';
      if (turnsCompleted && projectBalance(nextProject) > 0) {
        if (!await askAwaitingPayment(projectBalance(nextProject))) return;
      }
      const wasClosed = prevProject ? projectBizState(prevProject) === BIZ_CLOSED : false;
      const nowClosed = projectBizState(nextProject) === BIZ_CLOSED;
      if (projModal.mode === 'add') {
        const { data, error } = await supabase.from('projects').insert(payload).select().single();
        logProjectEvent({ kind: 'write', action: 'addProject', id: data?.id ?? null, ...describePatch(payload), outcome: error ? 'error' : 'ok' });
        if (error) throw error;
        if (data) setProjects(prev => [data, ...prev]);
      } else {
        const editId = prevProject.id;
        await writeProject(editId, payload, paymentGuard(prevProject, { status: prevProject.status ?? null }), 'saveProject');
        setProjects(prev => prev.map(p => p.id === editId ? { ...p, ...payload } : p));
      }
      setProjModal(null);
      showToast(nowClosed && !wasClosed
        ? PROJECT_CLOSED_TOAST
        : projModal.mode === 'add' ? '✅ פרויקט נוסף בהצלחה' : '✅ הפרויקט עודכן');
    } catch (err) {
      if (err?.stale && projModal.mode === 'edit') await keepDraftAfterConflict(projModal.project, draftAtSave);
      else await handleWriteError(err, 'saveProject');
    }
    finally { setProjSaving(false); }
  }
  // Save refused because the project changed elsewhere: nothing was written. The window stays open,
  // what the user typed is kept, and the window shows what changed so the user can check and save again.
  async function keepDraftAfterConflict(base, draft) {
    const { data: fresh, error } = await supabase.from('projects').select('*').eq('id', base.id).maybeSingle();
    loadProjects();   // the page behind the window shows what is saved
    if (error) {
      await dialog.alert('הפרויקט השתנה בינתיים ממקום אחר, ולכן השינוי לא נשמר. לא ניתן היה לטעון את הנתונים העדכניים: ' + error.message + '. מה שהזנת נשאר בחלון.');
      return;
    }
    if (!fresh) {
      setProjModal(null);
      await dialog.alert('הפרויקט נמחק ממקום אחר, ולכן השינוי לא נשמר.');
      return;
    }
    const freshForm = formFromProject(fresh);
    const r = resolveEditConflict(formFromProject(base), draft, freshForm);
    logProjectEvent({ kind: 'conflict', action: 'saveProject', id: base.id, fields: r.changedElsewhere, finConflict: r.finConflict });
    setProjectForm(r.form);
    setProjModal({ mode: 'edit', project: fresh, conflict: { ...r, freshForm } });
  }
  function loadSavedFinancials() {
    const c = projModal?.conflict;
    if (!c) return;
    setProjectForm(f => takeSavedFinancials(f, c.freshForm));
    setProjModal(m => ({ ...m, conflict: { ...m.conflict, finConflict: false, finLoaded: true } }));
  }
  async function removeProject(id) {
    if (!await dialog.confirm('הפרויקט ימחק לצמיתות.', { title: 'מחיקת פרויקט', confirmText: 'מחיקה' })) return;
    setProjects(prev => prev.filter(p => p.id !== id));
    const { error } = await supabase.from('projects').delete().eq('id', id);
    logProjectEvent({ kind: 'write', action: 'removeProject', id, fields: ['deleted'], outcome: error ? 'error' : 'ok' });
  }
  // Resolves true when the user picks "סמן כממתין לתשלום", false on cancel,
  // and 'pay' for "תיעוד תשלום" (only offered where the payments can be opened: the project card)
  function askAwaitingPayment(balance, { allowPay = false } = {}) {
    return new Promise(resolve => setBalanceDialog({ balance, resolve, allowPay }));
  }
  // The project card's payment area (one open at a time)
  const [paymentOpenFor, setPaymentOpenFor] = useState(null);
  function toggleProjectPayment(id, open) {
    setPaymentOpenFor(cur => (open ? id : cur === id ? null : cur));
  }
  function closeBalanceDialog(result) {
    balanceDialog?.resolve(result);
    setBalanceDialog(null);
  }

  // Work status only. The business state (active / awaiting payment / closed) follows from it + payments.
  async function quickProjStatusChange(projId, s) {
    let proj = latestProject(projId);
    if (!proj || proj.status === s) return;
    if (s === 'completed') {
      const balance = projectBalance(proj);
      if (balance > 0) {
        const choice = await askAwaitingPayment(balance, { allowPay: true });
        if (choice === 'pay') { toggleProjectPayment(projId, true); return; }   // nothing marked, nothing saved
        if (!choice) return;                                                    // cancel → no change
      }
      proj = latestProject(projId);
      if (!proj || proj.status === s) return;
    }
    const wasClosed = projectBizState(proj) === BIZ_CLOSED;
    const nowClosed = projectBizState({ ...proj, status: s }) === BIZ_CLOSED;
    patchLocal(projId, { status: s });
    try {
      await writeProject(projId, { status: s }, { status: proj.status ?? null }, 'quickProjStatusChange');
    } catch (err) {
      await handleWriteError(err, 'quickProjStatusChange');
      return;
    }
    if (nowClosed && !wasClosed) showToast(PROJECT_CLOSED_TOAST);
  }
  async function toggleStage(projId, idx) {
    const proj = latestProject(projId);
    if (!proj) return;
    const newStages = (proj.stages || []).map((s, i) => i === idx ? { ...s, done: !s.done } : s);
    patchLocal(projId, { stages: newStages });
    try { await writeProject(projId, { stages: newStages }, {}, 'toggleStage'); }
    catch (err) { await handleWriteError(err, 'toggleStage'); }
  }
  // While one installment is being saved, more clicks on it are ignored and it shows as loading,
  // so a double click can't mark it and then unmark it. Once saved, it can be unmarked on purpose.
  const instPending = useRef(new Set());
  const [pendingInstallments, setPendingInstallments] = useState(() => new Set());
  function setInstallmentBusy(key, on) {
    if (on) instPending.current.add(key); else instPending.current.delete(key);
    setPendingInstallments(new Set(instPending.current));
  }
  async function toggleProjectInstallment(projId, idx, source = '') {
    const key = `${projId}:${idx}`;
    if (instPending.current.has(key)) return;
    const proj = latestProject(projId);
    if (!proj) return;
    const newPlan     = (proj.installment_plan || []).map((inst, i) => i === idx ? { ...inst, paid: !inst.paid } : inst);
    const newReceived = computePaid(newPlan, proj.total_amount || 0);
    setInstallmentBusy(key, true);
    patchLocal(projId, { installment_plan: newPlan, received_amount: newReceived });
    try {
      await writeProject(projId, { installment_plan: newPlan, received_amount: newReceived }, paymentGuard(proj), 'toggleProjectInstallment' + (source ? '@' + source : ''));
    } catch (err) {
      setInstallmentBusy(key, false);
      await handleWriteError(err, 'toggleProjectInstallment');
      return;
    }
    setInstallmentBusy(key, false);
    notifyIfClosed(proj, { ...proj, installment_plan: newPlan, received_amount: newReceived });
  }
  // Paying the balance of a project whose work is done closes it (scenario C)
  function notifyIfClosed(before, after) {
    if (projectBizState(before) !== BIZ_CLOSED && projectBizState(after) === BIZ_CLOSED) showToast(PROJECT_CLOSED_TOAST);
  }
  // Payments of a project WITHOUT a plan (client card): add a partial payment, pay the rest, or fix a mistake.
  // All three set the running total in received_amount (the existing field).
  // A second click while one is being saved is ignored (no double payment).
  const payPending = useRef(new Set());
  async function setProjectReceived(projId, newReceived, kind, source = '') {
    if (payPending.current.has(projId)) return { ok: false, busy: true };
    const proj = latestProject(projId);
    if (!proj) return { ok: false };
    payPending.current.add(projId);
    try {
      patchLocal(projId, { received_amount: newReceived });
      await writeProject(projId, { received_amount: newReceived }, paymentGuard(proj), 'setProjectReceived:' + kind + (source ? '@' + source : ''));
    } catch (err) {
      await handleWriteError(err, 'setProjectReceived');
      return { ok: false };
    } finally {
      payPending.current.delete(projId);
    }
    const after = { ...proj, received_amount: newReceived };
    if (projectBizState(proj) !== BIZ_CLOSED && projectBizState(after) === BIZ_CLOSED) showToast(PROJECT_CLOSED_TOAST);
    else showToast(kind === 'fix' ? '✅ הסכום שהתקבל עודכן' : '✅ התשלום נרשם');
    return { ok: true };
  }

  // ── Stats ─────────────────────────────────────────────────
  const totalProjValue    = projects.reduce((s, p) => s + (p.total_amount || 0), 0);
  const totalProjReceived = projects.reduce((s, p) => s + projectPaid(p), 0);
  const totalOpenBalance  = clientBalance(projects);   // same per-project rule as the client cards
  const inProgressCount   = projects.filter(p => p.status === 'in_progress').length;
  const activeProjCount   = projects.filter(p => inBizFilter(p, BIZ_ACTIVE)).length;
  const overdueCount      = projects.filter(p => p.deadline && new Date(p.deadline) < new Date() && projectBizState(p) === BIZ_ACTIVE).length;
  const redCount          = clients.filter(c => normStatus(c.status) === 'red').length;

  // ממוצע LTV: לכל לקוח מחשבים כמה שילם → ממוצעים את כולם
  const activeClientsForLtv = clients.filter(c => normStatus(c.status) !== 'inactive');
  const avgLTV = (() => {
    if (activeClientsForLtv.length === 0) return 0;
    const perClient = activeClientsForLtv.map(c => {
      const clientProjects = projects.filter(p => p.client_id === c.id);
      return clientProjects.reduce((s, p) => s + projectPaid(p), 0);
    });
    return Math.round(perClient.reduce((s, v) => s + v, 0) / perClient.length);
  })();

  // ── Filtered lists ────────────────────────────────────────
  const activeClients   = clients.filter(c => normStatus(c.status) !== 'inactive');
  const inactiveClients = clients.filter(c => normStatus(c.status) === 'inactive');

  // לקוחות שמאחרים בתשלום: לקוחות פעילים עם יתרה שלא שולמה
  const clientsWithUnpaid = activeClients.filter(c => {
    return clientBalance(projects.filter(p => p.client_id === c.id)) > 0;
  }).length;

  const filteredClients = (() => {
    if (filterStatus === 'inactive') return inactiveClients;
    const base = activeClients;
    if (filterStatus === 'all') return base;
    return base.filter(c => normStatus(c.status) === filterStatus);
  })();

  // Client filter first, so the counts next to each filter match what is shown
  const clientScopedProjects = projects.filter(p => filterClientId === 'all' || p.client_id === filterClientId);
  const bizCounts = Object.fromEntries(BIZ_FILTERS.map(f => [f.key, clientScopedProjects.filter(p => inBizFilter(p, f.key)).length]));
  const filteredProjects = clientScopedProjects.filter(p => inBizFilter(p, filterProjStatus));

  // ── Priority group helpers ────────────────────────────────
  // Auto-assign a project to a group based on its deadline (used when no manual group is saved)
  function getAutoGroup(project) {
    if (!project.deadline) return 'later';
    const diffDays = (new Date(project.deadline) - new Date()) / 86400000;
    if (diffDays <= 14) return 'now';   // overdue or within 2 weeks
    if (diffDays <= 42) return 'soon';  // within 6 weeks
    return 'later';
  }

  function sortByDeadline(list) {
    return [...list].sort((a, b) => {
      if (!a.deadline && !b.deadline) return 0;
      if (!a.deadline) return 1;
      if (!b.deadline) return -1;
      return new Date(a.deadline) - new Date(b.deadline);
    });
  }

  function getGroupProjects(groupKey) {
    const allAssigned = new Set([
      ...(projGroups.now   || []),
      ...(projGroups.soon  || []),
      ...(projGroups.later || []),
    ]);
    // Manually placed projects for this group (in saved order)
    const assigned = (projGroups[groupKey] || [])
      .map(id => filteredProjects.find(p => p.id === id))
      .filter(Boolean);
    // Unassigned projects that auto-belong to this group (sorted by deadline)
    const autoHere = sortByDeadline(
      filteredProjects.filter(p => !allAssigned.has(p.id) && getAutoGroup(p) === groupKey)
    );
    return [...assigned, ...autoHere];
  }

  // ── Priority group drag handlers ──────────────────────────
  function handleDragStart(id, group) {
    setDraggingId(id);
    setDraggingGroup(group);
  }
  function handleDragEnd() {
    setDraggingId(null);
    setDraggingGroup(null);
    setDragOverId(null);
    setDragOverGroup(null);
  }
  function handleDragOverItem(e, id, group) {
    e.preventDefault();
    setDragOverId(id);
    setDragOverGroup(group);
  }
  function handleDragOverGroup(e, group) {
    e.preventDefault();
    setDragOverId(null);
    setDragOverGroup(group);
  }
  function commitDrop(targetId, targetGroup) {
    if (!draggingId) return;
    const allAssigned = new Set([
      ...(projGroups.now   || []),
      ...(projGroups.soon  || []),
      ...(projGroups.later || []),
    ]);
    // Build full effective ordered id lists (includes auto-assigned unassigned projects)
    const eff = {
      now:   (projGroups.now   || []).filter(id => filteredProjects.some(p => p.id === id)),
      soon:  (projGroups.soon  || []).filter(id => filteredProjects.some(p => p.id === id)),
      later: (projGroups.later || []).filter(id => filteredProjects.some(p => p.id === id)),
    };
    // Append unassigned projects into their auto-group (sorted by deadline)
    sortByDeadline(filteredProjects.filter(p => !allAssigned.has(p.id))).forEach(p => {
      eff[getAutoGroup(p)].push(p.id);
    });
    // Remove dragging item from all groups
    Object.keys(eff).forEach(k => { eff[k] = eff[k].filter(id => id !== draggingId); });
    // Insert into target group
    if (targetId) {
      const idx = eff[targetGroup].indexOf(targetId);
      if (idx !== -1) eff[targetGroup].splice(idx, 0, draggingId);
      else            eff[targetGroup].push(draggingId);
    } else {
      eff[targetGroup].push(draggingId);
    }
    // Keep the saved place of projects the current filters hide (other clients, closed projects)
    Object.keys(eff).forEach(k => {
      const hidden = (projGroups[k] || []).filter(id => id !== draggingId && !filteredProjects.some(p => p.id === id));
      eff[k] = [...eff[k], ...hidden];
    });
    setProjGroups(eff);
    localStorage.setItem(`proj_groups_${userId}`, JSON.stringify(eff));
    setDraggingId(null);
    setDraggingGroup(null);
    setDragOverId(null);
    setDragOverGroup(null);
  }

  // ── Project form helpers ──────────────────────────────────
  const projDeal    = parseFloat(projectForm.total_amount) || 0;
  const projHasPlan = (projectForm.installment_plan || []).length > 0;
  const projPaid    = projHasPlan
    ? computePaid(projectForm.installment_plan.map(i => ({ ...i, percentage: parseFloat(i.percentage) || 0 })), projDeal)
    : parseFloat(projectForm.received_amount) || 0;
  // Same balance rule as the cards (rounding gaps ignored, real gaps kept)
  const projLeft    = projectBalance({
    total_amount: projDeal, received_amount: projPaid,
    installment_plan: (projectForm.installment_plan || []).map(i => ({ ...i, amount: parseFloat(i.amount) || 0, percentage: parseFloat(i.percentage) || 0 })),
  });

  if (loading) return (
    <div className="grid grid-cols-1 mid:grid-cols-2 wide:grid-cols-3 gap-4">
      {[1,2,3,4,5,6].map(i => <div key={i} className="h-56  animate-pulse" style={{ background: 'rgb(var(--bg-surface))', borderRadius: 'var(--radius)' }} />)}
    </div>
  );

  return (
    <div className="w-full space-y-6" dir="rtl">

      {/* Header */}
      <div className="flex items-center justify-between flex-wrap gap-3">
        <h1 className="text-2xl font-bold text-white">לקוחות ופרויקטים</h1>
        <button
          onClick={() => tab === 'clients' ? openAdd() : tryOpenAddProject()}
          className="flex items-center gap-2 px-4 py-2 text-base font-semibold transition hover:opacity-90 btn-primary">
          <Plus size={16} /> {tab === 'clients' ? 'הוסף לקוח' : 'הוסף פרויקט'}
        </button>
      </div>

      {/* Tabs */}
      <div className="flex gap-1  p-1 w-fit"
        style={{ background: 'rgba(255,255,255,0.04)', border: '1px solid rgba(255,255,255,0.07)', borderRadius: 'var(--radius)' }}>
        {[
          { key: 'clients',  label: `לקוחות (${activeClients.length})` },
          { key: 'projects', label: `פרויקטים (${activeProjCount})` },
        ].map(t => (
          <button key={t.key} onClick={() => { setTab(t.key); setNoClientWarn(false); }}
            className="px-4 py-1.5 text-base font-semibold transition"
            style={tab === t.key
              ? { background: 'rgba(255,255,255,0.1)', color: 'white', borderRadius: 'var(--radius)' }
              : { color: 'rgba(255,255,255,0.4)', borderRadius: 'var(--radius)' }
            }>
            {t.label}
          </button>
        ))}
      </div>

      {/* ═══ CLIENTS TAB ═══════════════════════════════════════ */}
      {tab === 'clients' && (
        <>
          {clients.length > 0 && (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              {[
                { label: 'לקוחות פעילים',           value: String(activeClients.length),             icon: TrendingUp,  iconColor: '#a5b4fc' },
                { label: 'נשאר לגביה',              value: fmt(totalOpenBalance),                   icon: AlertCircle, iconColor: totalOpenBalance > 0 ? '#fcd34d' : 'var(--st-good)' },
                { label: 'שווי לקוח ממוצע (LTV)',   value: avgLTV > 0 ? fmt(avgLTV) : '—',          icon: CheckCircle, iconColor: 'var(--st-good)' },
                { label: 'מאחרים בתשלום',           value: String(clientsWithUnpaid),               icon: Briefcase,   iconColor: clientsWithUnpaid > 0 ? 'var(--st-bad)' : 'var(--st-good)' },
              ].map(s => (
                <div key={s.label} className=" p-3 sm:p-5 flex items-center gap-2 sm:gap-4"
                  style={{ background: 'rgb(var(--bg-surface))', border: '1px solid rgba(255,255,255,0.08)', borderRadius: 'var(--radius)' }}>
                  <div className="flex-none h-8 w-8 sm:h-10 sm:w-10  flex items-center justify-center flex-shrink-0"
                    style={{ background: s.iconColor + '1a', color: s.iconColor, borderRadius: 'var(--radius)' }}>
                    <s.icon size={16} />
                  </div>
                  <div className="min-w-0">
                    <div className="text-[11px] sm:text-xs mb-0.5 truncate" style={{ color: 'rgba(255,255,255,0.4)' }}>{s.label}</div>
                    <div className="text-base sm:text-xl lg:text-2xl font-bold text-white leading-none truncate">{s.value}</div>
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* ── Banner: must create a client before a project ── */}
          {noClientWarn && (
            <div className="flex items-center gap-3  px-4 py-3"
              style={{ background: 'rgba(253,211,36,0.08)', border: '1px solid rgba(253,211,36,0.25)', borderRadius: 'var(--radius)' }}>
              <span className="text-base flex-1" style={{ color: 'rgba(253,211,36,0.9)' }}>
                כדי ליצור פרויקט, יש ליצור לקוח קודם — הוסף לקוח ואחר כך תוכל לפתוח פרויקט
              </span>
              <button
                onClick={() => { setNoClientWarn(false); openAdd(); }}
                className="btn-primary flex-none flex items-center gap-1.5 text-xs">
                <Plus size={12} /> הוסף לקוח
              </button>
              <button onClick={() => setNoClientWarn(false)}
                style={{ color: 'rgba(255,255,255,0.3)' }} className="hover:opacity-70">
                <X size={15} />
              </button>
            </div>
          )}

          <div className="flex gap-2 flex-wrap items-center">

            {/* Inactive toggle */}
            {inactiveClients.length > 0 && (
              <button onClick={() => setFilterStatus(filterStatus === 'inactive' ? 'all' : 'inactive')}
                className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold transition"
                style={filterStatus === 'inactive'
                  ? { background: 'rgba(100,116,139,0.2)', color: '#94a3b8', border: '1px solid rgba(100,116,139,0.35)' }
                  : { background: 'rgba(255,255,255,0.04)', color: 'rgba(255,255,255,0.3)', border: '1px solid rgba(255,255,255,0.07)' }}>
                <Archive size={11} />
                לא פעילים
                <span className="rounded-full px-1.5 py-0.5 text-xs"
                  style={{ background: 'rgba(255,255,255,0.08)', color: 'rgba(255,255,255,0.35)' }}>{inactiveClients.length}</span>
              </button>
            )}
          </div>

          {/* ── Status legend ── */}
          {clients.length > 0 && (
            <div className="flex items-center gap-4 flex-wrap">
              {[
                { key: 'green',    label: 'בריא' },
                { key: 'orange',   label: 'דרוש תשומת לב' },
                { key: 'red',      label: 'לטפל דחוף' },
                { key: 'inactive', label: 'לא פעיל' },
              ].map(({ key: k, label }) => (
                <span key={k} className="flex items-center gap-1.5 text-xs"
                  style={{ color: 'rgba(255,255,255,0.35)' }}>
                  <span className="h-2 w-2 rounded-full flex-none"
                    style={{ background: STATUS[k].color, boxShadow: `0 0 4px ${STATUS[k].color}88` }} />
                  {label}
                </span>
              ))}
            </div>
          )}

          {filteredClients.length === 0 ? (
            <div className=" p-8 sm:p-16 flex flex-col items-center text-center"
              style={{ background: 'rgb(var(--bg-surface))', border: '1px solid rgba(255,255,255,0.08)', borderRadius: 'var(--radius)' }}>
              <Briefcase size={44} style={{ color: 'rgba(255,255,255,0.12)', marginBottom: 16 }} />
              <p style={{ color: 'rgba(255,255,255,0.35)', fontSize: '1rem' }}>
                {filterStatus === 'all' ? 'טרם נוספו לקוחות' : filterStatus === 'inactive' ? 'אין לקוחות לא פעילים' : 'אין לקוחות בסטטוס זה'}
              </p>
              {filterStatus === 'all' && clients.length === 0 && (
                <button onClick={openAdd} className="mt-5 flex items-center gap-1.5 px-4 py-2 text-base font-semibold btn-primary">
                  <Plus size={14} /> הוסף לקוח ראשון
                </button>
              )}
            </div>
          ) : (
            <div className="grid grid-cols-1 mid:grid-cols-2 wide:grid-cols-3 gap-4 items-start">
              {filteredClients.map(client => (
                <ClientCard
                  key={client.id}
                  client={client}
                  linkedProjects={projects.filter(p => p.client_id === client.id)}
                  onEdit={openEdit}
                  onDelete={removeClient}
                  onStatusChange={quickStatusChange}
                  onViewProjects={id => { setFilterClientId(id); setTab('projects'); }}
                  onToggleProjectInstallment={toggleProjectInstallment}
                  pendingInstallments={pendingInstallments}
                  onSetReceived={setProjectReceived}
                />
              ))}
            </div>
          )}
        </>
      )}

      {/* ═══ PROJECTS TAB ══════════════════════════════════════ */}
      {tab === 'projects' && (
        <>
          {projects.length > 0 && (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              {[
                { label: 'פרויקטים פעילים', value: String(activeProjCount),  icon: FolderOpen,  color: 'var(--yellow)',  tint: 'rgba(253,211,36,0.10)' },
                { label: 'שווי כולל',       value: fmt(totalProjValue),       icon: Briefcase,   color: 'var(--gray)',    tint: 'rgba(180,181,198,0.10)' },
                { label: 'התקבל',           value: fmt(totalProjReceived),    icon: CheckCircle, color: 'var(--st-good)', tint: 'rgba(99,204,89,0.10)' },
                overdueCount > 0
                  ? { label: 'באיחור', value: String(overdueCount),    icon: AlertCircle, color: 'var(--st-bad)', tint: 'rgba(239,79,64,0.10)' }
                  : { label: 'בעבודה', value: String(inProgressCount), icon: AlertCircle, color: 'var(--st-mid)', tint: 'rgba(253,211,36,0.10)' },
              ].map(s => (
                <div key={s.label} className="p-3 sm:p-5 flex items-center gap-3 sm:gap-4"
                  style={{ background: 'rgb(var(--bg-surface))', border: '1px solid var(--line)', borderRadius: 'var(--radius)' }}>
                  <div className="flex-none h-9 w-9 sm:h-10 sm:w-10 flex items-center justify-center"
                    style={{ background: s.tint, color: s.color, borderRadius: 'var(--radius)' }}>
                    <s.icon size={20} strokeWidth={1.5} />
                  </div>
                  <div className="min-w-0">
                    <div className="text-xs mb-1 truncate" style={{ color: 'var(--gray)' }}>{s.label}</div>
                    <div className="text-base sm:text-xl lg:text-2xl font-bold text-white leading-none truncate tabular-nums">{s.value}</div>
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* Filters */}
          <div className="flex gap-2 flex-wrap items-center justify-between">
            <div className="flex gap-2 flex-wrap items-center" role="group" aria-label="סינון פרויקטים">
              {BIZ_FILTERS.map(f => {
                const active = filterProjStatus === f.key;
                return (
                  <button key={f.key} type="button" onClick={() => setFilterProjStatus(f.key)} aria-pressed={active}
                    className={`flex items-center gap-2 h-9 px-3 text-xs font-semibold transition-colors hover:text-white ${FOCUS_RING}`}
                    style={chipStyle(active)}>
                    {f.label}
                    <span className="inline-flex items-center justify-center h-5 min-w-[20px] px-1.5 text-xs tabular-nums"
                      style={{ background: active ? 'rgba(253,211,36,0.16)' : 'rgba(255,255,255,0.08)', color: active ? 'var(--yellow)' : 'var(--gray)', borderRadius: 'var(--radius)' }}>
                      {bizCounts[f.key]}
                    </span>
                  </button>
                );
              })}
              {clients.length > 0 && (
                <select value={filterClientId} onChange={e => setFilterClientId(e.target.value)}
                  aria-label="סינון לפי לקוח"
                  className="h-9 text-xs" style={{ paddingTop: 0, paddingBottom: 0 }}>
                  <option value="all">כל הלקוחות</option>
                  {clients.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
              )}
            </div>

            {/* Drag hint — priority groups exist only for projects that are still open */}
            {filterProjStatus === BIZ_ACTIVE && (
              <div className="flex items-center gap-1.5 text-xs flex-shrink-0" style={{ color: 'var(--gray)', opacity: 0.6 }}>
                <GripVertical size={14} />
                <span className="hidden sm:inline">גרור בין קבוצות לשינוי עדיפות</span>
              </div>
            )}
          </div>

          {filteredProjects.length === 0 ? (
            <div className="p-8 sm:p-16 flex flex-col items-center text-center"
              style={{ background: 'rgb(var(--bg-surface))', border: '1px solid var(--line)', borderRadius: 'var(--radius)' }}>
              <FolderOpen size={44} strokeWidth={1.5} style={{ color: 'var(--gray)', opacity: 0.35, marginBottom: 16 }} />
              <p style={{ color: 'var(--gray)', fontSize: '1rem' }}>
                {filterProjStatus === BIZ_AWAITING ? 'אין פרויקטים שממתינים לתשלום'
                  : filterProjStatus === BIZ_CLOSED ? 'עדיין אין פרויקטים שהושלמו'
                  : filterProjStatus === BIZ_INACTIVE ? 'אין פרויקטים מוקפאים או מבוטלים'
                  : 'אין פרויקטים פעילים'}
              </p>
              {filterProjStatus === BIZ_ACTIVE && (
                <button onClick={() => tryOpenAddProject()} className="mt-5 flex items-center gap-1.5 px-4 py-2 text-base font-semibold btn-primary">
                  <Plus size={16} /> {projects.length === 0 ? 'הוסף פרויקט ראשון' : 'הוסף פרויקט'}
                </button>
              )}
            </div>
          ) : filterProjStatus !== BIZ_ACTIVE ? (
            <div className="space-y-1.5">
              {filteredProjects.map(project => (
                <ProjectCard
                  key={project.id}
                  project={project}
                  client={clients.find(c => c.id === project.client_id)}
                  onEdit={openEditProject}
                  onDelete={removeProject}
                  onStatusChange={quickProjStatusChange}
                  onToggleStage={toggleStage}
                  paymentOpen={paymentOpenFor === project.id}
                  onTogglePayment={toggleProjectPayment}
                  onToggleProjectInstallment={toggleProjectInstallment}
                  onSetReceived={setProjectReceived}
                  pendingInstallments={pendingInstallments}
                />
              ))}
            </div>
          ) : (
            <div className="space-y-6">
              {PRIORITY_GROUPS.map(group => {
                const groupProjects = getGroupProjects(group.key);
                const isGroupOver   = dragOverGroup === group.key && !dragOverId;

                return (
                  <div key={group.key}>
                    {/* Group header — doubles as drop zone */}
                    <div
                      onDragOver={e => handleDragOverGroup(e, group.key)}
                      onDrop={e => { e.preventDefault(); commitDrop(null, group.key); }}
                      className="flex items-center gap-2 mb-2 px-2 py-1.5 transition-colors"
                      style={{ borderRadius: 'var(--radius)', background: isGroupOver ? group.tint : undefined }}>
                      <span className="h-2 w-2 rounded-full flex-none" style={{ background: group.color }} />
                      <span className="text-base font-bold" style={{ color: group.color }}>{group.label}</span>
                      <span className="text-xs" style={{ color: 'var(--gray)' }}>{group.desc}</span>
                      <span className="inline-flex items-center justify-center h-5 min-w-[20px] px-1.5 text-xs font-semibold tabular-nums ml-auto"
                        style={{ background: 'rgba(255,255,255,0.08)', color: 'var(--gray)', borderRadius: 'var(--radius)' }}>
                        {groupProjects.length}
                      </span>
                    </div>

                    {/* Cards list */}
                    {groupProjects.length === 0 ? (
                      <div
                        onDragOver={e => handleDragOverGroup(e, group.key)}
                        onDrop={e => { e.preventDefault(); commitDrop(null, group.key); }}
                        className="py-6 text-center text-xs transition-colors"
                        style={{
                          border:      `1px dashed ${isGroupOver ? 'rgba(253,211,36,0.5)' : 'var(--line-strong)'}`,
                          color:       isGroupOver ? 'var(--yellow)' : 'rgba(180,181,198,0.6)',
                          background:  isGroupOver ? 'rgba(253,211,36,0.05)' : 'transparent',
                          borderRadius: 'var(--radius)',
                        }}>
                        {isGroupOver ? 'שחררו כאן' : 'גררו פרויקט לכאן'}
                      </div>
                    ) : (
                      <div className="space-y-1.5">
                        {groupProjects.map(project => {
                          const isOver = dragOverId === project.id && draggingId !== project.id;
                          return (
                            <div
                              key={project.id}
                              draggable
                              onDragStart={e => { e.stopPropagation(); handleDragStart(project.id, group.key); }}
                              onDragOver={e => handleDragOverItem(e, project.id, group.key)}
                              onDrop={e => { e.preventDefault(); commitDrop(project.id, group.key); }}
                              onDragEnd={handleDragEnd}
                              style={{
                                opacity:      draggingId === project.id ? 0.3 : 1,
                                outline:      isOver ? '2px solid rgba(253,211,36,0.5)' : '2px solid transparent',
                                outlineOffset: isOver ? '2px' : '0px',
                                borderRadius: 'var(--radius)',
                                transition:   'opacity 0.15s, outline 0.1s',
                                cursor:       draggingId ? 'grabbing' : 'grab',
                              }}>
                              <ProjectCard
                                project={project}
                                client={clients.find(c => c.id === project.client_id)}
                                onEdit={openEditProject}
                                onDelete={removeProject}
                                onStatusChange={quickProjStatusChange}
                                onToggleStage={toggleStage}
                                paymentOpen={paymentOpenFor === project.id}
                                onTogglePayment={toggleProjectPayment}
                                onToggleProjectInstallment={toggleProjectInstallment}
                                onSetReceived={setProjectReceived}
                                pendingInstallments={pendingInstallments}
                              />
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </>
      )}

      {/* ═══ CLIENT MODAL (simplified — contact info only) ═════ */}
      {modal && (
        <Modal
          title={modal.mode === 'add' ? 'הוסף לקוח חדש' : `ערוך — ${modal.client?.name}`}
          onClose={() => setModal(null)}>
          <div className="space-y-4">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Field label="שם הלקוח *">
                <input value={form.name} onChange={e => setForm(f => ({ ...f, name: e.target.value }))}
                  placeholder="ישראל ישראלי" autoFocus
                  className="w-full px-3 py-2.5 text-base outline-none" style={inputStyle} />
              </Field>
              <Field label="טלפון">
                <input value={form.phone} onChange={e => setForm(f => ({ ...f, phone: e.target.value }))}
                  placeholder="050-0000000"
                  className="w-full px-3 py-2.5 text-base outline-none" style={inputStyle} />
              </Field>
            </div>
            <Field label="אימייל">
              <input value={form.email} onChange={e => setForm(f => ({ ...f, email: e.target.value }))}
                placeholder="email@example.com" type="email"
                className="w-full px-3 py-2.5 text-base outline-none" style={inputStyle} />
            </Field>
            <Field label="מצב לקוח">
              <select value={form.status} onChange={e => setForm(f => ({ ...f, status: e.target.value }))}
                className="w-full px-3 py-2.5 text-base outline-none" style={inputStyle}>
                <option value="green">🟢  בריא</option>
                <option value="orange">🟠  דרוש תשומת לב</option>
                <option value="red">🔴  לטפל דחוף</option>
              </select>
            </Field>
            <Field label="הערות">
              <textarea value={form.notes} onChange={e => setForm(f => ({ ...f, notes: e.target.value }))}
                placeholder="פרטים נוספים..." rows={2}
                className="w-full px-3 py-2.5 text-base outline-none resize-none" style={inputStyle} />
            </Field>
            <p className="text-xs" style={{ color: 'rgba(255,255,255,0.3)' }}>
              💡 מחיר, תשלומים ושלבים מנוהלים בכרטיסיית הפרויקט המשויך ללקוח
            </p>
            <button onClick={saveClient} disabled={!form.name.trim() || saving}
              className="w-full py-2.5 text-base font-semibold transition hover:opacity-90 disabled:opacity-30 btn-primary">
              {saving ? 'שומר...' : modal.mode === 'add' ? 'הוסף לקוח' : 'שמור שינויים'}
            </button>
          </div>
        </Modal>
      )}

      {/* ═══ PROJECT MODAL ═════════════════════════════════════ */}
      {projModal && (
        <Modal
          title={projModal.mode === 'add' ? 'פרויקט חדש' : `ערוך — ${projModal.project?.name}`}
          onClose={() => {
            if (projectForm.name.trim() && !window.confirm('הפרויקט לא נשמר — לצאת בלי לשמור?')) return;
            setProjModal(null);
          }}
          footer={
            <div className="space-y-2">
              <button onClick={saveProject} disabled={!projectForm.name.trim() || projSaving}
                className="w-full py-3 text-base font-bold transition hover:opacity-90 disabled:opacity-30 btn-primary">
                {projSaving ? 'שומר...' : projModal.mode === 'add' ? '💾 שמור פרויקט' : '💾 שמור שינויים'}
              </button>
              <p className="text-center text-[11px]" style={{ color:'rgba(255,255,255,0.25)' }}>
                יציאה בלי שמירה תמחק את הנתונים
              </p>
            </div>
          }>
          <div className="space-y-4">
            {projModal.conflict && (() => {
              const c = projModal.conflict;
              const label = f => PROJECT_FIELD_LABELS[f] || f;
              const shown = (f, v) => {
                if (f === 'status') return PROJECT_STATUS[v]?.label || v || '—';
                if (f === 'client_id') return clients.find(cl => cl.id === v)?.name || '—';
                if (f === 'type') return (v || []).join(', ') || '—';
                if (f === 'stages') return `${(v || []).filter(x => x.done).length}/${(v || []).length} הושלמו`;
                if (f === 'start_date' || f === 'deadline') return v ? fmtDate(v) : '—';
                const t = String(v ?? '').trim();
                return t ? (t.length > 60 ? t.slice(0, 60) + '…' : t) : '—';
              };
              const finChanged = c.changedElsewhere.some(f => FIN_FIELDS.includes(f));
              return (
                <div role="alert" className="px-4 py-3 space-y-2 text-xs"
                  style={{ background: 'rgba(255,146,39,0.08)', border: '1px solid rgba(255,146,39,0.30)', borderRadius: 'var(--radius)', color: 'rgba(255,255,255,0.8)' }}>
                  <p className="flex items-start gap-1.5 font-bold" style={{ color: 'var(--st-warn)' }}>
                    <AlertCircle size={14} className="flex-none mt-px" />
                    הפרויקט השתנה ממקום אחר בזמן שערכת אותו. השינויים שלך לא נשמרו, והם נשארו כאן.
                  </p>
                  {c.changedElsewhere.length > 0 && (
                    <p>השתנו במקום אחר: {c.changedElsewhere.map(label).join(', ')}.</p>
                  )}
                  {c.keptMine.map(f => (
                    <p key={f}>{label(f)}: נשאר מה שהזנת. השמור כעת: {shown(f, c.freshForm[f])}</p>
                  ))}
                  <p style={{ color: 'rgba(255,255,255,0.55)' }}>
                    שדות שלא שינית מציגים את הערכים השמורים. בדוק את הנתונים ולחץ שוב על שמירה.
                  </p>
                  {c.finConflict && (
                    <div className="space-y-2 pt-1">
                      <p style={{ color: 'var(--st-warn)' }}>
                        הסכומים או התשלומים השתנו גם במקום אחר וגם כאן. כדי לא לדרוס נתונים כספיים, אי אפשר לשמור את השינויים הכספיים שלך כמו שהם.
                      </p>
                      <button type="button" onClick={loadSavedFinancials} className="btn-secondary h-9 text-xs">
                        טען את הנתונים הכספיים השמורים
                      </button>
                    </div>
                  )}
                  {!c.finConflict && finChanged && (
                    <p style={{ color: 'rgba(255,255,255,0.55)' }}>
                      {c.finLoaded ? 'הנתונים הכספיים השמורים נטענו לחלון.' : 'הנתונים הכספיים בחלון הם הנתונים השמורים כעת.'}
                    </p>
                  )}
                </div>
              );
            })()}

            {/* Client + Name */}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Field label="לקוח">
                <select
                  value={projectForm.client_id}
                  onChange={e => {
                    if (e.target.value === '__new__') {
                      // Save current project form, close project modal, open client modal
                      setPendingProjForm({ ...projectForm });
                      setProjModal(null);
                      setForm(EMPTY_FORM);
                      setTab('clients');
                      setModal({ mode: 'add' });
                    } else {
                      setProjectForm(f => ({ ...f, client_id: e.target.value }));
                    }
                  }}
                  className="w-full px-3 py-2.5 text-base outline-none" style={inputStyle}>
                  <option value="">ללא לקוח</option>
                  {clients.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                  <option value="__new__">＋ לקוח חדש…</option>
                </select>
              </Field>
              <Field label="שם הפרויקט *">
                <input value={projectForm.name} onChange={e => setProjectForm(f => ({ ...f, name: e.target.value }))}
                  placeholder="עיצוב אתר לקוח X" autoFocus
                  className="w-full px-3 py-2.5 text-base outline-none" style={inputStyle} />
              </Field>
            </div>

            {/* Type — multi-select */}
            <Field label="סוג פרויקט">
              <div className="flex flex-wrap gap-1.5">
                {Object.entries(PROJECT_TYPES).map(([key, type]) => {
                  const selected = Array.isArray(projectForm.type) && projectForm.type.includes(key);
                  return (
                    <button key={key} type="button"
                      onClick={() => setProjectForm(f => {
                        const cur = Array.isArray(f.type) ? f.type : [];
                        return { ...f, type: cur.includes(key) ? cur.filter(t => t !== key) : [...cur, key] };
                      })}
                      aria-pressed={selected}
                      className={`h-9 px-3 text-xs font-semibold transition-colors flex items-center gap-1.5 hover:text-white ${FOCUS_RING}`}
                      style={chipStyle(selected)}>
                      {selected && <Check size={14} />}
                      {type.label}
                    </button>
                  );
                })}
              </div>
            </Field>

            {/* Status */}
            <Field label="סטטוס">
              <div className="flex flex-wrap gap-1.5">
                {Object.entries(PROJECT_STATUS).map(([key, st]) => (
                  <button key={key} type="button" onClick={() => setProjectForm(f => ({ ...f, status: key }))}
                    aria-pressed={projectForm.status === key}
                    className={`h-9 px-3 text-xs font-semibold transition-colors flex items-center gap-1.5 hover:text-white ${FOCUS_RING}`}
                    style={projectForm.status === key
                      ? { background: st.bg, color: st.color, border: `1px solid ${st.border}`, borderRadius: 'var(--radius)' }
                      : chipStyle(false)}>
                    <span className="h-2 w-2 rounded-full flex-none" style={{ background: st.color }} />
                    {st.label}
                  </button>
                ))}
              </div>
            </Field>

            {/* Pricing */}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Field label="תקציב כולל (₪)">
                <input type="number" min="0" value={projectForm.total_amount}
                  onChange={e => setProjectForm(f => ({ ...f, total_amount: e.target.value }))}
                  onKeyDown={e => { if (e.key === '-' || e.key === 'e') e.preventDefault(); }}
                  onWheel={e => e.currentTarget.blur()} placeholder="0"
                  className="w-full px-3 py-2.5 text-base outline-none" style={inputStyle} />
              </Field>
              <Field label="שעות מוערכות">
                <input type="number" min="0" value={projectForm.estimated_hours}
                  onChange={e => setProjectForm(f => ({ ...f, estimated_hours: e.target.value }))}
                  onWheel={e => e.currentTarget.blur()} placeholder="0"
                  className="w-full px-3 py-2.5 text-base outline-none" style={inputStyle} />
              </Field>
            </div>

            {/* Installments */}
            <Field label="חלוקת תשלומים">
              <div className=" p-3 overflow-x-auto" style={{ background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.07)', borderRadius: 'var(--radius)' }}>
                <div className="min-w-[280px]">
                  <InstallmentBuilder
                    paidLocked={projModal?.mode === 'edit'}
                    plan={projectForm.installment_plan}
                    dealAmount={projectForm.total_amount}
                    onChange={plan => setProjectForm(f => ({ ...f, installment_plan: plan }))} />
                </div>
              </div>
            </Field>

            {!projHasPlan && projModal?.mode !== 'edit' && (
              <Field label="התקבל עד כה (₪)">
                <input type="number" min="0" value={projectForm.received_amount}
                  onChange={e => setProjectForm(f => ({ ...f, received_amount: e.target.value }))}
                  onKeyDown={e => { if (e.key === '-' || e.key === 'e') e.preventDefault(); }}
                  onWheel={e => e.currentTarget.blur()} placeholder="0"
                  className="w-full px-3 py-2.5 text-base outline-none" style={inputStyle} />
              </Field>
            )}

            {projDeal > 0 && (
              <div className=" px-4 py-3 flex items-center justify-between text-base"
                style={{ background: 'rgba(255,255,255,0.04)', border: '1px solid rgba(255,255,255,0.07)', borderRadius: 'var(--radius)' }}>
                <span style={{ color: 'rgba(255,255,255,0.4)' }}>שולם <span className="font-bold" style={{ color: 'var(--st-good)' }}>{fmt(projPaid)}</span></span>
                <span style={{ color: 'rgba(255,255,255,0.4)' }}>נשאר <span className="font-bold" style={{ color: projLeft > 0 ? '#fcd34d' : 'var(--st-good)' }}>{fmt(projLeft)}</span></span>
              </div>
            )}
            {projModal?.mode === 'edit' && projDeal > 0 && (
              <p className="flex items-center gap-1.5 text-xs" style={{ color: 'var(--gray)' }}>
                <AlertCircle size={14} className="flex-none" />
                סימון תשלומים שהתקבלו מתבצע בכרטיס הלקוח, בטאב לקוחות.
              </p>
            )}

            {/* Dates */}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Field label="תאריך התחלה">
                <input type="date" value={projectForm.start_date}
                  onChange={e => setProjectForm(f => ({ ...f, start_date: e.target.value }))}
                  className="w-full px-3 py-2.5 text-base outline-none" style={inputStyle} />
              </Field>
              <Field label="דדליין">
                <input type="date" value={projectForm.deadline}
                  onChange={e => setProjectForm(f => ({ ...f, deadline: e.target.value }))}
                  className="w-full px-3 py-2.5 text-base outline-none" style={inputStyle} />
              </Field>
            </div>

            {/* Workflow Templates */}
            <div style={{ borderTop: '1px solid rgba(255,255,255,0.07)', paddingTop: 16, marginTop: 4 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 7, marginBottom: 12 }}>
                <LayoutTemplate size={13} style={{ color: '#f5c518' }} />
                <span style={{ fontSize: '0.75rem', fontWeight: 700, color: '#f5c518', textTransform: 'uppercase', letterSpacing: '0.07em' }}>תבניות תהליך עבודה</span>
              </div>
              <WfPanel
                userId={userId}
                onApplyTemplate={steps => setProjectForm(f => ({
                  ...f,
                  stages: steps.map((label, i) => ({ id: Date.now() + i, label, done: false })),
                }))}
              />

              {/* Show applied stages with progress */}
              {(projectForm.stages || []).length > 0 && (
                <div style={{ marginTop: 12, padding: 12, borderRadius: 'var(--radius)', background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.07)' }}>
                  <div className="flex items-center justify-between mb-2">
                    <span style={{ fontSize: '0.75rem', color: 'rgba(255,255,255,0.4)', fontWeight: 600 }}>
                      שלבי הפרויקט · {(projectForm.stages || []).filter(s=>s.done).length}/{(projectForm.stages || []).length}
                    </span>
                    <button onClick={() => setProjectForm(f => ({ ...f, stages: [] }))}
                      style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'rgba(255,255,255,0.25)', fontSize: '0.75rem' }}>
                      נקה
                    </button>
                  </div>
                  {(projectForm.stages || []).map((s, i) => (
                    <div key={s.id} className="flex items-center gap-2 mb-1.5">
                      <button
                        onClick={() => setProjectForm(f => ({
                          ...f,
                          stages: f.stages.map((st, j) => j === i ? { ...st, done: !st.done } : st),
                        }))}
                        style={{
                          width: 18, height: 18, borderRadius: '50%', flexShrink: 0, cursor: 'pointer',
                          border: `1.5px solid ${s.done ? 'var(--st-good)' : 'rgba(255,255,255,0.2)'}`,
                          background: s.done ? 'var(--st-good)' : 'transparent',
                          display: 'flex', alignItems: 'center', justifyContent: 'center',
                        }}>
                        {s.done && <Check size={10} color="#fff" strokeWidth={3} />}
                      </button>
                      <span style={{ fontSize: '0.875rem', color: s.done ? 'rgba(255,255,255,0.35)' : 'rgba(255,255,255,0.8)', textDecoration: s.done ? 'line-through' : 'none' }}>
                        {s.label}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Notes */}
            <Field label="הערות">
              <textarea value={projectForm.notes} onChange={e => setProjectForm(f => ({ ...f, notes: e.target.value }))}
                placeholder="פרטים נוספים..." rows={2}
                className="w-full px-3 py-2.5 text-base outline-none resize-none" style={inputStyle} />
            </Field>

          </div>
        </Modal>
      )}

      {/* ═══ BALANCE DIALOG — the work is done, a payment is still open ═══ */}
      {balanceDialog && (
        <PaymentBalanceDialog balance={balanceDialog.balance} allowPay={balanceDialog.allowPay} onClose={closeBalanceDialog} />
      )}

    </div>
  );
}

// Same look and behaviour as the app's confirm dialog (components/Dialog.jsx),
// with a warning icon instead of its trash icon. Local, so the shared dialog stays untouched.
function PaymentBalanceDialog({ balance, allowPay, onClose }) {
  const confirmRef = useRef(null);
  const closeRef   = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    confirmRef.current?.focus();
    const k = e => { if (e.key === 'Escape') closeRef.current(false); };
    document.addEventListener('keydown', k);
    return () => document.removeEventListener('keydown', k);
  }, []);

  return (
    <ModalPortal>
    <div className="fixed inset-0 z-[9999] flex items-center justify-center p-4"
      style={{ background: 'rgba(0,0,0,0.65)', backdropFilter: 'blur(4px)' }}>
      <div role="alertdialog" aria-modal="true" aria-labelledby="balance-dialog-title" aria-describedby="balance-dialog-text"
        className="relative w-full max-w-sm border border-white/10 p-6"
        style={{ background: 'var(--navy-light)', borderRadius: 'var(--radius)', boxShadow: '0 24px 48px -28px rgba(0,0,0,0.55)' }}
        dir="rtl" onClick={e => e.stopPropagation()}>
        <button type="button" onClick={() => onClose(false)} aria-label="סגירה"
          className="absolute top-4 left-4 text-white/30 hover:text-white/60 transition-colors">
          <X size={16} />
        </button>
        <div style={{ width: 44, height: 44, borderRadius: 'var(--radius)', display: 'flex', alignItems: 'center', justifyContent: 'center', marginBottom: 16, background: 'rgba(255,146,39,0.15)' }}>
          <AlertCircle size={20} style={{ color: 'var(--st-warn)' }} />
        </div>
        <h3 id="balance-dialog-title" className="text-white font-semibold text-base mb-1">קיימת יתרת תשלום לפרויקט</h3>
        <p id="balance-dialog-text" className="text-white/55 text-base leading-relaxed mb-6">
          העבודה על הפרויקט הסתיימה, אך עדיין קיימת יתרת תשלום של <span dir="ltr" className="font-semibold text-white">{fmt(balance)}</span>. הפרויקט יישאר פתוח עד לקבלת מלוא התשלום.
        </p>
        {allowPay ? (
          <div className="space-y-2">
            <button ref={confirmRef} type="button" onClick={() => onClose(true)} className={`w-full btn-primary ${FOCUS_RING}`}>
              סמן כממתין לתשלום
            </button>
            <div className="flex gap-2">
              <button type="button" onClick={() => onClose('pay')} className={`flex-1 btn-secondary ${FOCUS_RING}`}>
                תיעוד תשלום
              </button>
              <button type="button" onClick={() => onClose(false)} className={`flex-1 btn-ghost ${FOCUS_RING}`}>
                ביטול
              </button>
            </div>
          </div>
        ) : (
          <div className="flex gap-2 flex-row-reverse">
            <button ref={confirmRef} type="button" onClick={() => onClose(true)} className={`flex-1 btn-primary ${FOCUS_RING}`}>
              סמן כממתין לתשלום
            </button>
            <button type="button" onClick={() => onClose(false)} className={`flex-1 btn-secondary ${FOCUS_RING}`}>
              ביטול
            </button>
          </div>
        )}
      </div>
    </div>
    </ModalPortal>
  );
}
