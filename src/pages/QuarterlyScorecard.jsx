import ModalPortal from '../components/ModalPortal.jsx';
import { useState, useEffect } from 'react';
import { useUser } from '@clerk/clerk-react';
import { supabase } from '../lib/supabase.js';
import { openQuarters } from '../lib/quarters.js';
import { formFromRecord, rowFromForm, changedColumns } from '../lib/scorecardForm.js';
import {
  LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer,
} from 'recharts';
import { Plus, X, ChevronLeft, ChevronRight, Check } from 'lucide-react';


// ── Constants ─────────────────────────────────────────────────
const EFFORT_METRICS = [
  { key: 'effort_short',     note_key: 'effort_short_note',     label: 'תוכן קצר',                color: 'var(--blue)' },
  { key: 'effort_relations', note_key: 'effort_relations_note', label: 'שיחות ומערכות יחסים',    color: 'var(--st-good)' },
  { key: 'effort_proposals', note_key: 'effort_proposals_note', label: 'הצעות',                   color: 'var(--yellow)' },
];

const LEVEL_OPTIONS = [
  { amount: 5000,  label: '₪5K',  color: 'var(--st-bad)' },
  { amount: 10000, label: '₪10K', color: 'var(--st-warn)' },
  { amount: 15000, label: '₪15K', color: 'var(--yellow)' },
  { amount: 20000, label: '₪20K', color: 'var(--st-good)' },
  { amount: 30000, label: '₪30K', color: 'var(--blue)' },
];

const STEPS = ['רבעון', 'נצחונות', 'כסף', 'מאמץ', 'כיף', 'סקירה'];
const STEP_COLORS = ['rgba(255,255,255,0.6)', 'var(--yellow)', 'var(--st-good)', 'var(--blue)', 'var(--st-warn)', 'var(--yellow)'];

const HE_MONTHS = ['ינואר','פברואר','מרץ','אפריל','מאי','יוני','יולי','אוגוסט','ספטמבר','אוקטובר','נובמבר','דצמבר'];

// ── Helpers ───────────────────────────────────────────────────
function quarterLabel(q) {
  if (!q) return '';
  const [year, quarter] = q.split('-');
  return `${year} · ${quarter}`;
}

function nextQuarterMonths(q) {
  // returns the 3 month names of the quarter AFTER q
  const [year, qStr] = q.split('-');
  const qNum = Number(qStr.replace('Q', ''));
  const nextQ = qNum === 4 ? 1 : qNum + 1;
  const startMonth = (nextQ - 1) * 3; // 0-indexed
  return [HE_MONTHS[startMonth], HE_MONTHS[startMonth + 1], HE_MONTHS[startMonth + 2]];
}

// Same confirmation toast as the Clients page
function showToast(message) {
  const t = document.createElement('div');
  t.textContent = message;
  t.setAttribute('role', 'status');
  t.setAttribute('dir', 'rtl');
  Object.assign(t.style, { position:'fixed', bottom:'24px', left:'50%', transform:'translateX(-50%)', background:'var(--navy-light)', color:'var(--white)', border:'1px solid var(--line-strong)', fontWeight:600, fontSize:'15px', padding:'12px 22px', borderRadius:'var(--radius)', zIndex:9999, boxShadow:'0 24px 48px -28px rgba(0,0,0,0.55)', transition:'opacity 0.3s', maxWidth:'calc(100vw - 32px)', textAlign:'center' });
  document.body.appendChild(t);
  setTimeout(() => { t.style.opacity = '0'; setTimeout(() => t.remove(), 300); }, 3000);
}

// ── Progress bar ──────────────────────────────────────────────
function StepBar({ current }) {
  return (
    <div className="flex items-center gap-0 w-full mb-6">
      {STEPS.map((label, i) => {
        const done    = i < current;
        const active  = i === current;
        const color   = STEP_COLORS[i];
        return (
          <div key={label} className="flex flex-col items-center" style={{ flex: 1 }}>
            <div className="w-full h-1 rounded-full mb-1.5" style={{
              background: done || active ? color : 'rgba(255,255,255,0.1)',
              opacity: done ? 0.7 : 1,
            }} />
            <span className="text-[11px]" style={{
              color: active ? color : done ? 'rgba(255,255,255,0.35)' : 'rgba(255,255,255,0.2)',
              fontWeight: active ? 700 : 400,
            }}>{label}</span>
          </div>
        );
      })}
    </div>
  );
}

// ── Step nav footer ───────────────────────────────────────────
function StepNav({ step, total, onBack, onNext, nextLabel, nextColor = 'var(--yellow)', disabled = false }) {
  return (
    <div className="flex items-center justify-between mt-6 pt-4" style={{ borderTop: '1px solid rgba(255,255,255,0.07)' }}>
      <button
        onClick={onBack}
        className="flex items-center gap-1.5 px-5 py-2.5 text-base btn-ghost"
      >
        <ChevronRight size={16} /> חזרה
      </button>
      <span className="text-base" style={{ color: 'rgba(255,255,255,0.3)' }}>שלב {step} מתוך {total}</span>
      <button
        onClick={onNext}
        disabled={disabled}
        className="flex items-center gap-1.5 px-6 py-2.5 text-base transition-colors"
        style={{ background: nextColor, color: 'var(--navy)', opacity: disabled ? 0.4 : 1, borderRadius: 'var(--radius)', fontWeight: 700 }}
      >
        {nextLabel} <ChevronLeft size={15} />
      </button>
    </div>
  );
}

// ── Effort number buttons ─────────────────────────────────────
function NumberPad({ value, onChange, color }) {
  return (
    <div className="flex gap-1 flex-wrap">
      {Array.from({ length: 11 }, (_, i) => {
        const filled = i <= value;
        return (
          <button
            key={i}
            onClick={() => onChange(i)}
            className="h-8 w-8 text-base transition-all"
            style={{
              background: filled ? color : 'rgba(255,255,255,0.07)',
              color: filled ? 'var(--navy)' : 'rgba(255,255,255,0.35)',
              fontWeight: 600,
              borderRadius: 'var(--radius)',
              border: filled ? 'none' : '1px solid rgba(255,255,255,0.1)',
              opacity: filled ? (i === value ? 1 : 0.55) : 1,
            }}
          >
            {i}
          </button>
        );
      })}
    </div>
  );
}

// ── Wizard modal ──────────────────────────────────────────────
function WizardModal({ onClose, onSaved, userId, records, drafts, setDrafts }) {
  const [step, setStep] = useState(0);
  // Computed when the wizard opens, so a tab left open across an opening date shows the new quarter.
  const [quarterOptions] = useState(() => openQuarters());
  const [quarter, setQuarter] = useState(quarterOptions[0]);
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState(null);

  const existing = records.find(r => r.quarter === quarter) ?? null;
  // Each quarter has its own draft. The record id is part of the key, so answers typed for an unsaved
  // quarter are never laid over a scorecard that was saved for it elsewhere in the meantime.
  const draftKey = `${quarter}:${existing?.id ?? 'new'}`;
  const form     = { ...formFromRecord(existing), ...drafts[draftKey] };

  const set = (key, val) => setDrafts(d => ({ ...d, [draftKey]: { ...d[draftKey], [key]: val } }));
  const months = nextQuarterMonths(quarter);

  async function submit() {
    setSaving(true);
    setErr(null);
    const failure = existing ? await updateExisting() : await insertNew();
    setSaving(false);
    if (failure) { setErr(failure); return; }
    setDrafts(({ [draftKey]: _saved, ...rest }) => rest);
    onSaved();
    onClose();
  }

  // Never an upsert: if a scorecard for this quarter was saved elsewhere meanwhile, the unique key
  // (user_id, quarter) refuses the insert instead of overwriting it.
  async function insertNew() {
    const { error } = await supabase
      .from('quarterly_scorecards')
      .insert({ user_id: userId, quarter, ...rowFromForm(form) });
    if (error?.code === '23505') return 'כבר קיימת סקירה לרבעון הזה, והיא לא שונתה. סגור ופתח מחדש את האבחון כדי לערוך אותה.';
    return error?.message ?? null;
  }

  async function updateExisting() {
    const changes = changedColumns(form, existing);
    if (Object.keys(changes).length === 0) { showToast('לא היו שינויים לשמירה'); return null; }
    const { data, error } = await supabase
      .from('quarterly_scorecards')
      .update(changes)
      .eq('id', existing.id)
      .eq('user_id', userId)
      .select('id');
    if (error) return error.message;
    if (!data?.length) return 'הסקירה לא נמצאה ולא עודכנה. סגור ופתח מחדש את האבחון.';
    showToast(`✅ הסקירה של ${quarterLabel(quarter)} עודכנה בהצלחה`);
    return null;
  }

  // ── Step renders ────────────────────────────────────────────
  const steps = [

    // 0 — Quarter
    <div key="quarter">
      <div className="mb-5">
        <p className="text-xs font-bold uppercase tracking-widest mb-1" style={{ color: STEP_COLORS[0] }}>01 / 06</p>
        <h2 className="text-2xl font-bold text-white">איזה רבעון?</h2>
        <p className="text-base mt-1.5" style={{ color: 'rgba(255,255,255,0.45)' }}>בחר את הרבעון שעליו אתה מדווח.</p>
      </div>
      <div className="grid grid-cols-3 gap-2">
        {quarterOptions.map(q => {
          const isSelected = quarter === q;
          const isLatest   = q === quarterOptions[0];
          const isFilled   = records.some(r => r.quarter === q);
          return (
            <button
              key={q}
              onClick={() => { setQuarter(q); setErr(null); }}
              className="px-3 py-2.5 text-base text-right transition-all relative"
              style={{
                background: isSelected ? 'rgba(253,211,36,0.15)' : 'rgba(255,255,255,0.05)',
                border: `1px solid ${isSelected ? 'var(--yellow)' : 'rgba(255,255,255,0.1)'}`,
                color: isSelected ? 'var(--yellow)' : 'rgba(255,255,255,0.7)',
                fontWeight: 600,
                borderRadius: 'var(--radius)',
              }}
            >
              {quarterLabel(q)}
              {isFilled && (
                <Check size={12} role="img" aria-label="מולא" className="absolute" style={{ top: 4, right: 4, color: 'var(--st-good)' }} />
              )}
              {isLatest && (
                <span className="badge badge-yellow absolute" style={{ top: '50%', left: 6, transform: 'translateY(-50%)' }}>
                  אחרון
                </span>
              )}
            </button>
          );
        })}
      </div>
      {existing && (
        <p className="text-base mt-3" style={{ color: 'rgba(255,255,255,0.45)' }}>כבר מילאת את הרבעון הזה. התשובות שלך נטענו ואפשר לעדכן אותן.</p>
      )}
      <StepNav step={1} total={6} onBack={onClose} onNext={() => setStep(1)} nextLabel="הבא — נצחונות" nextColor="var(--yellow)" />
    </div>,

    // 1 — Wins
    <div key="wins">
      <div className="mb-5">
        <p className="text-xs font-bold uppercase tracking-widest mb-1" style={{ color: STEP_COLORS[1] }}>02 / 06</p>
        <h2 className="text-2xl font-bold text-white">נצחונות</h2>
        <p className="text-base mt-1.5" style={{ color: 'rgba(255,255,255,0.45)' }}>תתחילו קודם בחיובי — אנחנו מסתכלים אחורה, לפני שאנחנו מסתכלים קדימה.</p>
      </div>
      <div className="space-y-5">
        <div>
          <label className="block text-base font-semibold mb-2 text-white">כיף + חופש</label>
          <p className="text-xs mb-2" style={{ color: 'rgba(255,255,255,0.4)' }}>אילו זכרונות מגניבים יצרתם בשלושת החודשים האחרונים?</p>
          <textarea rows={3} value={form.fun_freedom} onChange={e => set('fun_freedom', e.target.value)}
            className="w-full px-4 py-3 text-base resize-none outline-none"
            style={{ background: 'rgb(var(--bg-elevated))', border: '1px solid rgba(255,255,255,0.1)', color: 'rgba(255,255,255,0.9)', borderRadius: 'var(--radius)' }}
            placeholder="שתף..." />
        </div>
        <div>
          <label className="block text-base font-semibold mb-2 text-white">ההשפעה שלך</label>
          <p className="text-xs mb-2" style={{ color: 'rgba(255,255,255,0.4)' }}>שלושת הנצחונות הגדולים ביותר שלך ושל העסק.</p>
          {['impact_win_1','impact_win_2','impact_win_3'].map((k, i) => (
            <input key={k} type="text" value={form[k]} onChange={e => set(k, e.target.value)}
              className="w-full px-4 py-3 text-base mb-2 outline-none"
              style={{ background: 'rgb(var(--bg-elevated))', border: '1px solid rgba(255,255,255,0.1)', color: 'rgba(255,255,255,0.9)', borderRadius: 'var(--radius)' }}
              placeholder={`נצחון ${i + 1}...`} />
          ))}
        </div>
        <div>
          <label className="block text-base font-semibold mb-2 text-white">החזון שלך</label>
          <p className="text-xs mb-2" style={{ color: 'rgba(255,255,255,0.4)' }}>מה הדבר שאתם מתרגשים לקראתו בשלושת החודשים הבאים?</p>
          <textarea rows={3} value={form.vision_next} onChange={e => set('vision_next', e.target.value)}
            className="w-full px-4 py-3 text-base resize-none outline-none"
            style={{ background: 'rgb(var(--bg-elevated))', border: '1px solid rgba(255,255,255,0.1)', color: 'rgba(255,255,255,0.9)', borderRadius: 'var(--radius)' }}
            placeholder="החזון שלי..." />
        </div>
      </div>
      <StepNav step={2} total={6} onBack={() => setStep(0)} onNext={() => setStep(2)} nextLabel="הבא — כסף" nextColor="var(--st-good)" />
    </div>,

    // 2 — Money
    <div key="money">
      <div className="mb-5">
        <p className="text-xs font-bold uppercase tracking-widest mb-1" style={{ color: STEP_COLORS[2] }}>03 / 06</p>
        <h2 className="text-2xl font-bold text-white">כסף</h2>
        <p className="text-base mt-1.5" style={{ color: 'rgba(255,255,255,0.45)' }}>איפה אתם עכשיו ומהו ציון הדרך הבא שלכם?</p>
      </div>
      <div className="space-y-5">
        <div className="grid grid-cols-2 gap-3 m-col">
          <div>
            <label className="block text-xs mb-1.5" style={{ color: 'rgba(255,255,255,0.6)', fontWeight: 600 }}>החודש עם ההכנסה הגבוהה ביותר ברבעון האחרון</label>
            <div className="flex items-center gap-1 px-3 py-2.5" style={{ background: 'rgb(var(--bg-elevated))', border: '1px solid rgba(255,255,255,0.1)', borderRadius: 'var(--radius)' }}>
              <span className="text-base" style={{ color: 'rgba(255,255,255,0.4)' }}>₪</span>
              <input type="number" value={form.highest_cash_month} onChange={e => set('highest_cash_month', e.target.value)}
                className="flex-1 bg-transparent text-base text-white outline-none" placeholder="10000" />
            </div>
          </div>
          <div>
            <label className="block text-xs mb-1.5" style={{ color: 'rgba(255,255,255,0.6)', fontWeight: 600 }}>היעד להכנסה בחודש אחד ברבעון הקרוב</label>
            <div className="flex items-center gap-1 px-3 py-2.5" style={{ background: 'rgb(var(--bg-elevated))', border: '1px solid rgba(255,255,255,0.1)', borderRadius: 'var(--radius)' }}>
              <span className="text-base" style={{ color: 'rgba(255,255,255,0.4)' }}>₪</span>
              <input type="number" value={form.goal_cash_month} onChange={e => set('goal_cash_month', e.target.value)}
                className="flex-1 bg-transparent text-base text-white outline-none" placeholder="20000" />
            </div>
          </div>
        </div>
        <div>
          <label className="block text-xs mb-2" style={{ color: 'rgba(255,255,255,0.6)', fontWeight: 600 }}>מהי הדרגה הנוכחית שלך / הדרגה שבה זכית לאחרונה?</label>
          <div className="flex gap-2 flex-wrap">
            {LEVEL_OPTIONS.map(l => (
              <button
                key={l.amount}
                onClick={() => set('current_level', l.amount)}
                className="flex items-center gap-1.5 px-3 py-1.5 text-base transition-all"
                style={{
                  background: form.current_level === l.amount ? l.color + '30' : 'rgba(255,255,255,0.06)',
                  border: `1.5px solid ${form.current_level === l.amount ? l.color : 'rgba(255,255,255,0.12)'}`,
                  color: form.current_level === l.amount ? l.color : 'rgba(255,255,255,0.65)',
                  fontWeight: 700,
                  borderRadius: 'var(--radius)',
                }}
              >
                <span className="h-2 w-2 rounded-full" style={{ background: l.color }} />
                {l.label}
              </button>
            ))}
          </div>
        </div>
        <div className="grid grid-cols-2 gap-3 items-end m-col">
          <div>
            <label className="block text-xs mb-1.5" style={{ color: 'rgba(255,255,255,0.6)', fontWeight: 600 }}>כמה לקוחות חדשים תצטרך כדי להגיע ליעד שהגדרת?</label>
            <input type="number" value={form.clients_to_sign} onChange={e => set('clients_to_sign', e.target.value)}
              className="w-full px-3 py-2.5 text-base"
              style={{ background: 'rgb(var(--bg-elevated))', border: '1px solid rgba(255,255,255,0.1)', color: 'rgba(255,255,255,0.92)', borderRadius: 'var(--radius)' }}
              placeholder="6" />
          </div>
          <div>
            <label className="block text-xs mb-1.5" style={{ color: 'rgba(255,255,255,0.6)', fontWeight: 600 }}>מהו הפרס שתתן לעצמך כשתגיע ליעד?</label>
            <input type="text" value={form.reward} onChange={e => set('reward', e.target.value)}
              className="w-full px-3 py-2.5 text-base"
              style={{ background: 'rgb(var(--bg-elevated))', border: '1px solid rgba(255,255,255,0.1)', color: 'rgba(255,255,255,0.92)', borderRadius: 'var(--radius)' }}
              placeholder="חופשה, מתנה..." />
          </div>
        </div>
      </div>
      <StepNav step={3} total={6} onBack={() => setStep(1)} onNext={() => setStep(3)} nextLabel="הבא — מאמץ" nextColor="var(--blue)" />
    </div>,

    // 3 — Effort
    <div key="effort">
      <div className="mb-4">
        <p className="text-xs font-bold uppercase tracking-widest mb-1" style={{ color: STEP_COLORS[3] }}>04 / 06</p>
        <h2 className="text-2xl font-bold text-white">מאמץ</h2>
        <p className="text-base mt-1.5" style={{ color: 'rgba(255,255,255,0.45)' }}>כמה רציני אתם ״משחקים את המשחק״ כרגע?</p>
        <p className="text-xs mt-1" style={{ color: 'rgba(255,255,255,0.3)' }}>1 — לא בכיוון בכלל · 10 — אין טוב יותר מזה</p>
      </div>
      <div className="space-y-5">
        {EFFORT_METRICS.map(m => (
          <div key={m.key} className="p-4 space-y-3" style={{ background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.07)', borderRadius: 'var(--radius)' }}>
            <div className="flex items-center justify-between">
              <span className="text-base font-bold text-white">{m.label}</span>
              <span className="text-base font-bold" style={{ color: m.color }}>{form[m.key]}/10</span>
            </div>
            <NumberPad value={form[m.key]} onChange={v => set(m.key, v)} color={m.color} />
            {form[m.key] < 8 && (
              <textarea
                rows={2}
                value={form[m.note_key]}
                onChange={e => set(m.note_key, e.target.value)}
                className="w-full px-3 py-2 text-base resize-none outline-none"
                style={{ background: 'rgb(var(--bg-elevated))', border: '1px solid rgba(255,255,255,0.1)', color: 'rgba(255,255,255,0.9)', borderRadius: 'var(--radius)' }}
                placeholder="מה מונע ממך להיות לפחות 8?"
              />
            )}
          </div>
        ))}
      </div>
      <StepNav step={4} total={6} onBack={() => setStep(2)} onNext={() => setStep(4)} nextLabel="הבא — כיף" nextColor="var(--st-warn)" />
    </div>,

    // 4 — Fun
    <div key="fun">
      <div className="mb-5">
        <p className="text-xs font-bold uppercase tracking-widest mb-1" style={{ color: STEP_COLORS[4] }}>05 / 06</p>
        <h2 className="text-2xl font-bold text-white">כיף</h2>
        <p className="text-base mt-1.5" style={{ color: 'rgba(255,255,255,0.45)' }}>אילו פעילויות כיפיות או דברים מהנים יש לך ביומן לרבעון הבא?</p>
      </div>
      <div className="space-y-3">
        {['fun_month_1','fun_month_2','fun_month_3'].map((k, i) => (
          <div key={k} className="p-4" style={{ background: 'rgba(255,255,255,0.04)', border: '1px solid rgba(255,255,255,0.08)', borderRadius: 'var(--radius)' }}>
            <p className="text-base font-bold text-white mb-2">{months[i]}</p>
            <input
              type="text"
              value={form[k]}
              onChange={e => set(k, e.target.value)}
              className="w-full px-3 py-2 text-base outline-none"
              style={{ background: 'rgb(var(--bg-elevated))', border: '1px solid rgba(255,255,255,0.1)', color: 'rgba(255,255,255,0.9)', borderRadius: 'var(--radius)' }}
              placeholder="+ הוסף פעילות..."
            />
          </div>
        ))}
      </div>
      <StepNav step={5} total={6} onBack={() => setStep(3)} onNext={() => setStep(5)} nextLabel="הבא — סקירה" nextColor="var(--yellow)" />
    </div>,

    // 5 — Review
    <div key="review">
      <div className="mb-5">
        <p className="text-xs font-bold uppercase tracking-widest mb-1" style={{ color: STEP_COLORS[5] }}>06 / 06</p>
        <h2 className="text-2xl font-bold text-white">סקירה</h2>
        <p className="text-base mt-1" style={{ color: 'rgba(255,255,255,0.45)' }}>בדוק הכל לפני השמירה. אפשר לחזור ולעדכן גם אחר כך.</p>
      </div>
      <div className="space-y-4 text-base overflow-y-auto" style={{ maxHeight: '50vh' }}>
        {/* Quarter */}
        <ReviewRow label="רבעון" value={quarterLabel(quarter)} />

        {/* Wins */}
        <div className="p-4 space-y-2" style={{ background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.07)', borderRadius: 'var(--radius)' }}>
          <p className="text-xs font-bold uppercase tracking-widest mb-3" style={{ color: 'var(--yellow)' }}>נצחונות</p>
          {form.fun_freedom && <ReviewRow label="כיף + חופש" value={form.fun_freedom} />}
          {[form.impact_win_1, form.impact_win_2, form.impact_win_3].filter(Boolean).map((w, i) => (
            <ReviewRow key={i} label={`נצחון ${i + 1}`} value={w} />
          ))}
          {form.vision_next && <ReviewRow label="חזון לרבעון הבא" value={form.vision_next} />}
        </div>

        {/* Money */}
        <div className="p-4 space-y-2" style={{ background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.07)', borderRadius: 'var(--radius)' }}>
          <p className="text-xs font-bold uppercase tracking-widest mb-3" style={{ color: 'var(--st-good)' }}>כסף</p>
          {form.highest_cash_month && <ReviewRow label="חודש גבוה ברבעון שעבר" value={`₪${Number(form.highest_cash_month).toLocaleString()}`} />}
          {form.goal_cash_month    && <ReviewRow label="יעד חודש כסף"          value={`₪${Number(form.goal_cash_month).toLocaleString()}`} />}
          {form.current_level      && <ReviewRow label="דרגה נוכחית"           value={LEVEL_OPTIONS.find(l => l.amount === form.current_level)?.label} color={LEVEL_OPTIONS.find(l => l.amount === form.current_level)?.color} />}
          {form.clients_to_sign    && <ReviewRow label="לקוחות לסגירה"         value={form.clients_to_sign} />}
          {form.reward             && <ReviewRow label="פרס"                   value={form.reward} />}
        </div>

        {/* Effort */}
        <div className="p-4 space-y-2" style={{ background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.07)', borderRadius: 'var(--radius)' }}>
          <p className="text-xs font-bold uppercase tracking-widest mb-3" style={{ color: 'var(--blue)' }}>מאמץ</p>
          {EFFORT_METRICS.map(m => (
            <ReviewRow key={m.key} label={m.label} value={`${form[m.key]}/10`} color={m.color} />
          ))}
        </div>

        {/* Fun */}
        {(form.fun_month_1 || form.fun_month_2 || form.fun_month_3) && (
          <div className="p-4 space-y-2" style={{ background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.07)', borderRadius: 'var(--radius)' }}>
            <p className="text-xs font-bold uppercase tracking-widest mb-3" style={{ color: 'var(--st-warn)' }}>כיף</p>
            {[['fun_month_1', months[0]], ['fun_month_2', months[1]], ['fun_month_3', months[2]]].map(([k, mo]) =>
              form[k] ? <ReviewRow key={k} label={mo} value={form[k]} /> : null
            )}
          </div>
        )}
      </div>

      {err && <p className="text-base mt-3" style={{ color: 'var(--st-bad)' }}>{err}</p>}

      <div className="flex items-center justify-between mt-6 pt-4" style={{ borderTop: '1px solid rgba(255,255,255,0.07)' }}>
        <button onClick={() => setStep(4)} className="flex items-center gap-1.5 px-4 py-2 text-base btn-ghost">
          <ChevronRight size={15} /> חזרה
        </button>
        <span className="text-[11px]" style={{ color: 'rgba(255,255,255,0.3)' }}>שלב 6 מתוך 6</span>
        <button
          onClick={submit}
          disabled={saving}
          className="flex items-center gap-2 px-5 py-2 text-base"
          style={{ background: 'var(--yellow)', color: 'var(--navy)', opacity: saving ? 0.5 : 1, borderRadius: 'var(--radius)', fontWeight: 700 }}
        >
          <Check size={15} />
          {saving ? 'שומר...' : existing ? 'עדכן את האבחון הרבעוני' : 'שלח את האבחון הרבעוני'}
        </button>
      </div>
    </div>,
  ];

  return (
    <ModalPortal>
    <div className="fixed inset-0 z-50 flex items-start justify-center p-4 overflow-y-auto m-sheet" style={{ background: 'rgba(0,0,0,0.65)', backdropFilter: 'blur(6px)' }}>
      <div className="w-full max-w-2xl my-8 p-5 sm:p-8 m-box" style={{ background: 'rgb(var(--bg-surface))', border: '1px solid rgba(255,255,255,0.1)', borderRadius: 'var(--radius)' }} dir="rtl">
        {/* Modal header */}
        <div className="flex items-center justify-between mb-6 m-head">
          <h3 className="text-lg font-bold text-white">
            כרטיסיית אבחון רבעוני
            <span className="mr-2 text-base font-normal" style={{ color: 'rgba(255,255,255,0.4)' }}>· {quarterLabel(quarter)}</span>
          </h3>
          <button onClick={onClose} aria-label="סגירה" className="ibtn ibtn-sm m-close" style={{ color: 'rgba(255,255,255,0.45)' }}><X size={20} /></button>
        </div>
        <StepBar current={step} />
        {steps[step]}
      </div>
    </div>
    </ModalPortal>
  );
}

// ── Review row helper ─────────────────────────────────────────
function ReviewRow({ label, value, color }) {
  return (
    <div className="flex gap-3 text-base">
      <span className="flex-none w-36 text-right" style={{ color: 'rgba(255,255,255,0.45)' }}>{label}</span>
      <span className="flex-1" style={{ color: color || 'rgba(255,255,255,0.85)' }}>{value}</span>
    </div>
  );
}

// ── Chart tooltip ─────────────────────────────────────────────
function ChartTooltip({ active, payload, label }) {
  if (!active || !payload?.length) return null;
  return (
    <div className="p-3 text-base space-y-1.5" style={{ background: 'rgb(var(--bg-elevated))', border: '1px solid rgba(255,255,255,0.1)', direction: 'rtl', borderRadius: 'var(--radius)' }}>
      <p className="font-bold text-white mb-2">{quarterLabel(label)}</p>
      {payload.map(p => (
        <div key={p.dataKey} className="flex items-center gap-2">
          <span className="h-2 w-2 rounded-full flex-none" style={{ background: p.color }} />
          <span style={{ color: 'rgba(255,255,255,0.6)' }}>{p.name}:</span>
          <span className="font-semibold text-white">{p.value}/10</span>
        </div>
      ))}
    </div>
  );
}

// ── Submission detail modal ───────────────────────────────────
function SubmissionDetail({ record, onClose }) {
  const r   = record;
  const lvl = LEVEL_OPTIONS.find(l => l.amount === r.current_level);
  const months = nextQuarterMonths(r.quarter);

  const Row = ({ label, value, color }) => value ? (
    <div className="flex gap-4 py-2.5" style={{ borderBottom: '1px solid rgba(255,255,255,0.05)' }}>
      <span className="w-44 flex-none text-base" style={{ color: 'rgba(255,255,255,0.4)' }}>{label}</span>
      <span className="flex-1 text-base leading-relaxed" style={{ color: color || 'rgba(255,255,255,0.85)' }}>{value}</span>
    </div>
  ) : null;

  return (
    <ModalPortal>
    <div className="fixed inset-0 z-50 flex items-start justify-center p-4 overflow-y-auto" style={{ background: 'rgba(0,0,0,0.65)', backdropFilter: 'blur(6px)' }}>
      <div className="w-full max-w-2xl my-8 overflow-hidden" style={{ background: 'rgb(var(--bg-surface))', border: '1px solid rgba(255,255,255,0.1)', borderRadius: 'var(--radius)' }} dir="rtl">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4" style={{ borderBottom: '1px solid rgba(255,255,255,0.08)' }}>
          <div>
            <h2 className="text-base font-bold text-white">כרטיסיית {quarterLabel(r.quarter)}</h2>
            <p className="text-xs mt-0.5" style={{ color: 'rgba(255,255,255,0.35)' }}>
              {new Date(r.created_at).toLocaleDateString('he-IL')}
            </p>
          </div>
          <button onClick={onClose} className="ibtn ibtn-sm" style={{ color: 'rgba(255,255,255,0.45)' }}><X size={18} /></button>
        </div>

        <div className="px-6 py-4 space-y-1">
          {/* Wins */}
          {(r.fun_freedom || r.impact_win_1 || r.vision_next) && (
            <div className="mb-2">
              <p className="text-xs font-bold uppercase tracking-widest py-2 mb-1" style={{ color: 'var(--yellow)' }}>נצחונות</p>
              <Row label="כיף + חופש"          value={r.fun_freedom} />
              <Row label="נצחון 1"              value={r.impact_win_1} />
              <Row label="נצחון 2"              value={r.impact_win_2} />
              <Row label="נצחון 3"              value={r.impact_win_3} />
              <Row label="חזון לרבעון הבא"     value={r.vision_next} />
            </div>
          )}

          {/* Money */}
          {(r.highest_cash_month || r.goal_cash_month || r.current_level) && (
            <div className="mb-2">
              <p className="text-xs font-bold uppercase tracking-widest py-2 mb-1" style={{ color: 'var(--st-good)' }}>כסף</p>
              <Row label="חודש גבוה ברבעון שעבר" value={r.highest_cash_month ? `₪${Number(r.highest_cash_month).toLocaleString()}` : null} />
              <Row label="יעד חודש כסף"           value={r.goal_cash_month    ? `₪${Number(r.goal_cash_month).toLocaleString()}`    : null} />
              <Row label="דרגה נוכחית"            value={lvl?.label} color={lvl?.color} />
              <Row label="לקוחות לסגירה"          value={r.clients_to_sign} />
              <Row label="פרס"                    value={r.reward} />
            </div>
          )}

          {/* Effort */}
          <div className="mb-2">
            <p className="text-xs font-bold uppercase tracking-widest py-2 mb-1" style={{ color: 'var(--blue)' }}>מאמץ</p>
            {EFFORT_METRICS.map(m => (
              <div key={m.key}>
                <Row label={m.label} value={`${r[m.key]}/10`} color={m.color} />
                {r[m.note_key] && <Row label="" value={r[m.note_key]} />}
              </div>
            ))}
          </div>

          {/* Fun */}
          {(r.fun_month_1 || r.fun_month_2 || r.fun_month_3) && (
            <div className="mb-2">
              <p className="text-xs font-bold uppercase tracking-widest py-2 mb-1" style={{ color: 'var(--st-warn)' }}>כיף</p>
              <Row label={months[0]} value={r.fun_month_1} />
              <Row label={months[1]} value={r.fun_month_2} />
              <Row label={months[2]} value={r.fun_month_3} />
            </div>
          )}
        </div>
      </div>
    </div>
    </ModalPortal>
  );
}

// ── Main page ─────────────────────────────────────────────────
export default function QuarterlyScorecard() {
  const { user } = useUser();
  const userId   = user?.id;

  const [records,    setRecords]    = useState([]);
  const [loading,    setLoading]    = useState(true);
  const [showModal,  setShowModal]  = useState(false);
  const [detailRec,  setDetailRec]  = useState(null);
  const [opening,    setOpening]    = useState(false);
  const [loadErr,    setLoadErr]    = useState(false);
  // Unsaved answers per quarter, only the edited fields. Kept here so closing the wizard does not lose them.
  const [drafts,     setDrafts]     = useState({});

  async function load() {
    if (!userId) return false;
    const { data, error } = await supabase
      .from('quarterly_scorecards')
      .select('*')
      .eq('user_id', userId)
      .order('quarter', { ascending: true });
    setLoading(false);
    setLoadErr(!!error);
    if (error) return false;
    setRecords(data || []);
    return true;
  }

  // Re-read first: the wizard must know what is already saved, including from another tab or device.
  async function openWizard() {
    setOpening(true);
    const ok = await load();
    setOpening(false);
    if (ok) setShowModal(true);
  }

  useEffect(() => { load(); }, [userId]);

  const chartData = records.map(r => ({
    quarter:              r.quarter,
    'תוכן קצר':          r.effort_short,
    'שיחות ומערכות יחסים': r.effort_relations,
    'הצעות':             r.effort_proposals,
  }));

  const isEmpty = !loading && !loadErr && records.length === 0;

  return (
    <div className="p-8 space-y-8" dir="rtl">

      {/* Header */}
      <div className="flex items-start justify-between gap-4 flex-wrap">
        <div>
          <h1 className="text-3xl font-bold text-white">כרטיסיית אבחון רבעוני</h1>
          <p className="text-base mt-2" style={{ color: 'rgba(255,255,255,0.45)', maxWidth: 480 }}>
            האבחון העסקי הרבעוני שלך — נצחונות, כסף, מאמץ וכיף. עקוב אחרי ההתקדמות שלך רבעון אחר רבעון ופתח אבחונים קודמים לסקירה.
          </p>
        </div>
        <button
          onClick={openWizard}
          disabled={opening}
          className="flex items-center gap-2 px-5 py-2.5 text-base flex-none btn-primary"
          style={{ fontWeight: 700 }}
        >
          <Plus size={16} /> אבחון חדש
        </button>
      </div>

      {loadErr && <p className="text-base" style={{ color: 'var(--st-bad)' }}>טעינת הסקירות נכשלה. נסה שוב בעוד רגע.</p>}

      {/* Chart */}
      <div className="p-6 space-y-5" style={{ background: 'rgb(var(--bg-surface))', border: '1px solid rgba(255,255,255,0.07)', borderRadius: 'var(--radius)' }}>
        <div>
          <h2 className="text-lg font-bold text-white">מאמץ לאורך זמן</h2>
          <p className="text-base mt-1" style={{ color: 'rgba(255,255,255,0.4)' }}>ציון עצמי 0–10 כל רבעון.</p>
        </div>

        {isEmpty ? (
          <div className="flex flex-col items-center justify-center py-24 gap-4">
            <p className="text-base" style={{ color: 'rgba(255,255,255,0.4)' }}>עדיין לא ביצעת אבחון רבעוני.</p>
            <button
              onClick={openWizard}
          disabled={opening}
              className="flex items-center gap-2 px-5 py-2.5 text-base btn-primary"
              style={{ fontWeight: 700 }}
            >
              <Plus size={15} /> התחל את האבחון הראשון שלך
            </button>
          </div>
        ) : (
          <ResponsiveContainer width="100%" height={320}>
            <LineChart data={chartData} margin={{ top: 10, right: 16, bottom: 0, left: -16 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.06)" />
              <XAxis dataKey="quarter" tickFormatter={quarterLabel} tick={{ fill: 'rgba(255,255,255,0.4)', fontSize: '0.75rem' }} axisLine={{ stroke: 'rgba(255,255,255,0.1)' }} tickLine={false} />
              <YAxis domain={[0, 10]} ticks={[0, 3, 6, 10]} tick={{ fill: 'rgba(255,255,255,0.4)', fontSize: '0.75rem' }} axisLine={false} tickLine={false} />
              <Tooltip content={<ChartTooltip />} />
              <Legend wrapperStyle={{ paddingTop: 20, direction: 'rtl', fontSize: '0.875rem' }} formatter={v => <span style={{ color: 'rgba(255,255,255,0.6)' }}>{v}</span>} />
              {EFFORT_METRICS.map(m => (
                <Line key={m.key} type="monotone" dataKey={m.label} stroke={m.color} strokeWidth={2.5} dot={{ r: 6, fill: m.color, strokeWidth: 0 }} activeDot={{ r: 8 }} />
              ))}
            </LineChart>
          </ResponsiveContainer>
        )}
      </div>

      {/* Past submissions */}
      {records.length > 0 && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {[...records].reverse().map(r => {
            const lvl = LEVEL_OPTIONS.find(l => l.amount === r.current_level);
            return (
              <div
                key={r.id}
                onClick={() => setDetailRec(r)}
                className="p-5 cursor-pointer transition-all flex flex-col gap-3"
                style={{ background: 'rgb(var(--bg-surface))', border: '1px solid rgba(255,255,255,0.07)', borderRadius: 'var(--radius)' }}
                onMouseEnter={e => { e.currentTarget.style.background = 'rgb(var(--bg-elevated))'; e.currentTarget.style.borderColor = 'rgba(255,255,255,0.18)'; }}
                onMouseLeave={e => { e.currentTarget.style.background = 'rgb(var(--bg-surface))';  e.currentTarget.style.borderColor = 'rgba(255,255,255,0.07)'; }}
              >
                {/* Quarter label */}
                <div className="flex items-center gap-2">
                  <span className="h-2.5 w-2.5 rounded-full flex-none" style={{ background: lvl?.color || 'var(--gray)' }} />
                  <span className="text-base font-bold text-white">{quarterLabel(r.quarter)}</span>
                </div>

                {/* Data rows */}
                <div className="space-y-1.5 flex-1">
                  {r.goal_cash_month && (
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="text-xs" style={{ color: 'rgba(255,255,255,0.4)' }}>יעד חודש כסף</span>
                      <span className="text-base font-semibold text-white">₪{Number(r.goal_cash_month).toLocaleString()}</span>
                    </div>
                  )}
                  {r.clients_to_sign && (
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="text-xs" style={{ color: 'rgba(255,255,255,0.4)' }}>לקוחות לסגירה</span>
                      <span className="text-base font-semibold text-white">{r.clients_to_sign}</span>
                    </div>
                  )}
                  {lvl && (
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="text-xs" style={{ color: 'rgba(255,255,255,0.4)' }}>דרגה נוכחית</span>
                      <span className="text-base font-semibold" style={{ color: lvl.color }}>{lvl.label}</span>
                    </div>
                  )}
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="text-xs" style={{ color: 'rgba(255,255,255,0.4)' }}>מאמץ — קצר / שיחות / הצעות</span>
                    <span className="text-base font-semibold text-white">{r.effort_short} / {r.effort_relations} / {r.effort_proposals}</span>
                  </div>
                </div>

                {/* Footer link */}
                <div className="text-xs font-medium pt-1" style={{ color: 'rgba(255,255,255,0.3)', borderTop: '1px solid rgba(255,255,255,0.06)' }}>
                  פתח הגשה ←
                </div>
              </div>
            );
          })}
        </div>
      )}

      {detailRec && <SubmissionDetail record={detailRec} onClose={() => setDetailRec(null)} />}

      {showModal && (
        <WizardModal
          userId={userId}
          records={records}
          drafts={drafts}
          setDrafts={setDrafts}
          onClose={() => setShowModal(false)}
          onSaved={load}
        />
      )}
    </div>
  );
}
