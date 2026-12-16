import ModalPortal from '../components/ModalPortal.jsx';
import { useState, useEffect, useRef } from 'react';
import { useTrackPage } from '../hooks/useTrack.js';
import { useUser } from '@clerk/clerk-react';
import { supabase } from '../lib/supabase.js';
import { useIsAdmin } from '../hooks/useIsAdmin.js';
import { useDialog } from '../components/Dialog.jsx';
import {
  ChevronDown, ChevronRight, Plus, Trash2, Edit2,
  Check, X, ExternalLink, Settings2, Map as MapIcon, GripVertical,
} from 'lucide-react';

// ── Category colors ───────────────────────────────────────────
const CATEGORY_COLORS = {
  'Onboarding':   { bg: 'rgba(59,130,246,0.18)',  color: '#93c5fd' },
  'החזון':        { bg: 'rgba(168,85,247,0.18)',  color: '#d8b4fe' },
  'המודל':        { bg: 'rgba(6,182,212,0.18)',   color: '#67e8f9' },
  'לספק':         { bg: 'rgba(99,204,89,0.18)',   color: 'var(--st-good)' },
  '10K ספרינט':   { bg: 'rgba(245,158,11,0.18)',  color: '#fcd34d' },
  'לבלוט':        { bg: 'rgba(236,72,153,0.18)',  color: '#f9a8d4' },
  'להוביל':       { bg: 'rgba(99,102,241,0.18)',  color: 'var(--gray)' },
  'לשלוט':        { bg: 'rgba(239,79,64,0.18)',   color: 'var(--st-bad)' },
  'AI & Systems': { bg: 'rgba(20,184,166,0.18)',  color: '#5eead4' },
};
function categoryStyle(label) {
  return CATEGORY_COLORS[label] || { bg: 'rgba(253,211,36,0.15)', color: 'var(--yellow)' };
}

// ── Level colors ──────────────────────────────────────────────
const LEVEL_COLORS = {
  'Level 0 - ברוכים הבאים': { bg: 'rgba(59,130,246,0.15)',  color: '#93c5fd' },
  'Level 1 - החזון':         { bg: 'rgba(168,85,247,0.15)',  color: '#d8b4fe' },
  'Level 2 - המודל':         { bg: 'rgba(6,182,212,0.15)',   color: '#67e8f9' },
  'Level 3 - לספק':          { bg: 'rgba(99,204,89,0.15)',   color: 'var(--st-good)' },
  'ספרינט 10K':              { bg: 'rgba(245,158,11,0.15)',  color: '#fcd34d' },
  'Level 4 - לבלוט':         { bg: 'rgba(236,72,153,0.15)',  color: '#f9a8d4' },
  'Level 5 - להוביל':        { bg: 'rgba(99,102,241,0.15)',  color: 'var(--gray)' },
  'Level 6 - לשלוט':         { bg: 'rgba(239,79,64,0.15)',   color: 'var(--st-bad)' },
  'Level 7 - AI & Systems':  { bg: 'rgba(20,184,166,0.15)',  color: '#5eead4' },
};
function levelStyle(label) {
  return LEVEL_COLORS[label] || { bg: 'rgba(255,255,255,0.07)', color: 'rgba(255,255,255,0.4)' };
}

const LEVEL_OPTIONS = [
  'Level 0 - ברוכים הבאים',
  'Level 1 - החזון',
  'Level 2 - המודל',
  'Level 3 - לספק',
  'ספרינט 10K',
  'Level 4 - לבלוט',
  'Level 5 - להוביל',
  'Level 6 - לשלוט',
  'Level 7 - AI & Systems',
];

// ── Inline text editor ────────────────────────────────────────
function InlineEdit({ value, onSave, className, style, as: Tag = 'span', active }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft]     = useState('');
  const inputRef              = useRef(null);

  function start() {
    if (!active) return;
    setDraft(value);
    setEditing(true);
  }

  function save() {
    setEditing(false);
    const t = draft.trim();
    if (t && t !== value) onSave(t);
  }

  useEffect(() => { if (editing) inputRef.current?.focus(); }, [editing]);

  if (editing) {
    return (
      <input
        ref={inputRef}
        value={draft}
        onChange={e => setDraft(e.target.value)}
        onBlur={save}
        onKeyDown={e => {
          if (e.key === 'Enter')  save();
          if (e.key === 'Escape') setEditing(false);
        }}
        className={className}
        style={{
          ...style,
          background: 'transparent',
          outline: '1px solid rgba(253,211,36,0.6)',
          borderRadius: 'var(--radius)',
          padding: '1px 6px',
          minWidth: 120,
          border: 'none',
        }}
      />
    );
  }

  return (
    <Tag
      className={className}
      style={{
        ...style,
        ...(active ? { cursor: 'text', borderBottom: '1px dashed rgba(253,211,36,0.35)', paddingBottom: 1 } : {}),
      }}
      onDoubleClick={start}
      title={active ? 'לחץ פעמיים לעריכה' : undefined}
    >
      {value}
    </Tag>
  );
}

// ── Modal ─────────────────────────────────────────────────────
function Modal({ title, onClose, children }) {
  return (
    <ModalPortal>
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 m-sheet"
      style={{ background: 'rgba(0,0,0,0.75)' }}
    >
      <div
        className="w-full max-w-md p-6 m-box"
        style={{ background: 'rgb(var(--bg-surface))', border: '1px solid rgba(255,255,255,0.1)', borderRadius: 'var(--radius)' }}
      >
        <div className="mb-5 flex items-center justify-between m-head">
          <h3 className="text-base font-semibold text-white">{title}</h3>
          <button
            onClick={onClose}
            aria-label="סגירה"
            className="ibtn ibtn-sm m-close"
            style={{ color: 'rgba(255,255,255,0.5)' }}
          >
            <X size={18} />
          </button>
        </div>
        {children}
      </div>
    </div>
    </ModalPortal>
  );
}

// ── Roadmap ───────────────────────────────────────────────────
export default function Roadmap() {
  useTrackPage('מפת דרכים');
  const { user }  = useUser();
  const userId    = user?.id;
  const isAdmin   = useIsAdmin();
  const dialog    = useDialog();

  const [phases,          setPhases]          = useState([]);
  const [completions,     setCompletions]     = useState(new Set());
  const [expanded,        setExpanded]        = useState(new Set());
  const [expandedWeeks,   setExpandedWeeks]   = useState(new Set());
  const [editMode,        setEditMode]        = useState(false);
  const [loading,         setLoading]         = useState(true);
  const [dragging,        setDragging]        = useState(null); // { type:'week'|'task', id, phaseId, weekId? }
  const [dragOverId,      setDragOverId]      = useState(null);

  // Task modal
  const [taskModal, setTaskModal] = useState(null); // { mode: 'add'|'edit', weekId, task? }
  const [taskForm,  setTaskForm]  = useState({ title: '', level_label: '', category_label: '', tag: '', link: '' });

  // Add phase form
  const [showAddPhase, setShowAddPhase] = useState(false);
  const [phaseForm,    setPhaseForm]    = useState({ title: '', month_number: '' });

  // Add week form
  const [addWeekForPhase, setAddWeekForPhase] = useState(null);
  const [weekForm,        setWeekForm]        = useState({ title: '', week_number: '' });

  useEffect(() => { if (userId) fetchAll(); }, [userId]);

  async function fetchAll() {
    setLoading(true);
    try {
      const [{ data: pData }, { data: wData }, { data: tData }, { data: cData }] = await Promise.all([
        supabase.from('roadmap_phases').select('*').order('sort_order'),
        supabase.from('roadmap_weeks').select('*').order('sort_order'),
        supabase.from('roadmap_tasks').select('*').order('sort_order'),
        supabase.from('roadmap_completions').select('task_id').eq('user_id', userId),
      ]);

      const weekMap = {};
      (wData || []).forEach(w => { weekMap[w.id] = { ...w, tasks: [] }; });
      (tData || []).forEach(t => { if (weekMap[t.week_id]) weekMap[t.week_id].tasks.push(t); });

      const phaseList = (pData || []).map(p => ({
        ...p,
        weeks: (wData || [])
          .filter(w => w.phase_id === p.id)
          .map(w => weekMap[w.id])
          .filter(Boolean)
          .sort((a, b) => a.sort_order - b.sort_order),
      }));

      setPhases(phaseList);
      setCompletions(new Set((cData || []).map(c => c.task_id)));
      // weeks start collapsed — user opens each one manually
    } catch (err) {
      console.error('Roadmap load error:', err);
    } finally {
      setLoading(false);
    }
  }

  // ── Completion toggle ─────────────────────────────────────
  async function toggleCompletion(taskId) {
    const done = completions.has(taskId);
    const next = new Set(completions);
    if (done) {
      next.delete(taskId);
      await supabase.from('roadmap_completions').delete().eq('task_id', taskId).eq('user_id', userId);
    } else {
      next.add(taskId);
      await supabase.from('roadmap_completions').insert({ task_id: taskId, user_id: userId });
    }
    setCompletions(next);
  }

  function togglePhase(id) {
    setExpanded(prev => {
      const next = new Set(prev);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });
    // weeks start closed when phase opens — user opens each week manually
  }

  // ── Drag & Drop (admin edit mode only) ───────────────────────
  function dndStart(e, item) {
    e.stopPropagation();
    setDragging(item);
    e.dataTransfer.effectAllowed = 'move';
  }
  function dndOver(e, id) {
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    setDragOverId(id);
  }
  function dndEnd() { setDragging(null); setDragOverId(null); }

  async function dropWeekOnPhase(e, targetPhaseId) {
    e.preventDefault(); e.stopPropagation();
    if (!dragging || dragging.type !== 'week') return dndEnd();
    const { id: weekId, phaseId: srcPhaseId } = dragging;
    if (srcPhaseId === targetPhaseId) return dndEnd();
    const srcPhase  = phases.find(p => p.id === srcPhaseId);
    const week      = srcPhase?.weeks.find(w => w.id === weekId);
    if (!week) return dndEnd();
    const tgtWeekCount = phases.find(p => p.id === targetPhaseId)?.weeks.length || 0;
    setPhases(prev => prev.map(p => {
      if (p.id === srcPhaseId)  return { ...p, weeks: p.weeks.filter(w => w.id !== weekId) };
      if (p.id === targetPhaseId) return { ...p, weeks: [...p.weeks, week] };
      return p;
    }));
    await supabase.from('roadmap_weeks').update({ phase_id: targetPhaseId, sort_order: tgtWeekCount }).eq('id', weekId);
    dndEnd();
  }

  async function dropWeekOnWeek(e, targetWeekId, targetPhaseId) {
    e.preventDefault(); e.stopPropagation();
    if (!dragging || dragging.type !== 'week' || dragging.id === targetWeekId) return dndEnd();
    const { id: weekId, phaseId: srcPhaseId } = dragging;
    const srcPhase = phases.find(p => p.id === srcPhaseId);
    const week     = srcPhase?.weeks.find(w => w.id === weekId);
    if (!week) return dndEnd();
    setPhases(prev => {
      let ps = prev.map(p => p.id === srcPhaseId ? { ...p, weeks: p.weeks.filter(w => w.id !== weekId) } : p);
      return ps.map(p => {
        if (p.id !== targetPhaseId) return p;
        const idx = p.weeks.findIndex(w => w.id === targetWeekId);
        const nw  = [...p.weeks]; nw.splice(idx, 0, week);
        return { ...p, weeks: nw };
      });
    });
    const tgtPhase = phases.find(p => p.id === targetPhaseId);
    const tgtIdx   = tgtPhase?.weeks.findIndex(w => w.id === targetWeekId) ?? 0;
    await supabase.from('roadmap_weeks').update({ phase_id: targetPhaseId, sort_order: tgtIdx }).eq('id', weekId);
    dndEnd();
  }

  async function dropTaskOnWeek(e, targetWeekId) {
    e.preventDefault(); e.stopPropagation();
    if (!dragging || dragging.type !== 'task') return dndEnd();
    const { id: taskId, weekId: srcWeekId } = dragging;
    if (srcWeekId === targetWeekId) return dndEnd();
    const allWeeks  = phases.flatMap(p => p.weeks);
    const srcWeek   = allWeeks.find(w => w.id === srcWeekId);
    const task      = srcWeek?.tasks.find(t => t.id === taskId);
    if (!task) return dndEnd();
    const newOrder = allWeeks.find(w => w.id === targetWeekId)?.tasks.length || 0;
    setPhases(prev => prev.map(p => ({
      ...p, weeks: p.weeks.map(w => {
        if (w.id === srcWeekId)    return { ...w, tasks: w.tasks.filter(t => t.id !== taskId) };
        if (w.id === targetWeekId) return { ...w, tasks: [...w.tasks, task] };
        return w;
      }),
    })));
    await supabase.from('roadmap_tasks').update({ week_id: targetWeekId, sort_order: newOrder }).eq('id', taskId);
    dndEnd();
  }

  async function dropTaskOnTask(e, targetTaskId, targetWeekId) {
    e.preventDefault(); e.stopPropagation();
    if (!dragging || dragging.type !== 'task' || dragging.id === targetTaskId) return dndEnd();
    const { id: taskId, weekId: srcWeekId } = dragging;
    const allWeeks = phases.flatMap(p => p.weeks);
    const srcWeek  = allWeeks.find(w => w.id === srcWeekId);
    const task     = srcWeek?.tasks.find(t => t.id === taskId);
    if (!task) return dndEnd();
    setPhases(prev => {
      let ps = prev.map(p => ({ ...p, weeks: p.weeks.map(w =>
        w.id === srcWeekId ? { ...w, tasks: w.tasks.filter(t => t.id !== taskId) } : w
      )}));
      return ps.map(p => ({ ...p, weeks: p.weeks.map(w => {
        if (w.id !== targetWeekId) return w;
        const idx = w.tasks.findIndex(t => t.id === targetTaskId);
        const nt  = [...w.tasks]; nt.splice(idx, 0, task);
        return { ...w, tasks: nt };
      })}));
    });
    const tgtWeek = phases.flatMap(p => p.weeks).find(w => w.id === targetWeekId);
    const tgtIdx  = tgtWeek?.tasks.findIndex(t => t.id === targetTaskId) ?? 0;
    await supabase.from('roadmap_tasks').update({ week_id: targetWeekId, sort_order: tgtIdx }).eq('id', taskId);
    dndEnd();
  }

  function toggleWeek(id) {
    setExpandedWeeks(prev => {
      const next = new Set(prev);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });
  }

  // ── Admin: phases ─────────────────────────────────────────
  async function addPhase() {
    if (!phaseForm.title.trim()) return;
    const { data, error } = await supabase.from('roadmap_phases').insert({
      title:        phaseForm.title.trim(),
      month_number: parseInt(phaseForm.month_number) || phases.length + 1,
      sort_order:   phases.length,
    }).select().single();
    if (error) {
      console.error('addPhase error:', error);
      await dialog.alert(error.message || 'שגיאה בהוספת שלב', { title: 'שגיאה בהוספת שלב' });
      return;
    }
    if (data) {
      setPhases(prev => [...prev, { ...data, weeks: [] }]);
      setExpanded(prev => new Set([...prev, data.id]));
    }
    setPhaseForm({ title: '', month_number: '' });
    setShowAddPhase(false);
  }

  async function updatePhaseTitle(id, title) {
    const { error } = await supabase.from('roadmap_phases').update({ title }).eq('id', id);
    if (error) { console.error('updatePhaseTitle error:', error); return; }
    setPhases(prev => prev.map(p => p.id === id ? { ...p, title } : p));
  }

  async function updatePhaseMonth(id, raw) {
    const month_number = parseInt(raw) || 1;
    setPhases(prev => prev.map(p => p.id === id ? { ...p, month_number } : p));
    await supabase.from('roadmap_phases').update({ month_number }).eq('id', id);
  }

  async function updateWeekTitle(id, title) {
    setPhases(prev => prev.map(p => ({
      ...p, weeks: p.weeks.map(w => w.id === id ? { ...w, title } : w),
    })));
    await supabase.from('roadmap_weeks').update({ title }).eq('id', id);
  }

  async function updateWeekNumber(id, raw) {
    const week_number = parseInt(raw) || 1;
    setPhases(prev => prev.map(p => ({
      ...p, weeks: p.weeks.map(w => w.id === id ? { ...w, week_number } : w),
    })));
    await supabase.from('roadmap_weeks').update({ week_number }).eq('id', id);
  }

  async function deletePhase(id) {
    if (!await dialog.confirm('השלב וכל תוכנו ימחקו לצמיתות.', { title: 'מחיקת שלב', confirmText: 'מחיקה' })) return;
    setPhases(prev => prev.filter(p => p.id !== id));
    await supabase.from('roadmap_phases').delete().eq('id', id);
  }

  // ── Admin: weeks ──────────────────────────────────────────
  async function addWeek(phaseId) {
    if (!weekForm.title.trim()) return;
    const phase = phases.find(p => p.id === phaseId);
    const { data } = await supabase.from('roadmap_weeks').insert({
      phase_id:    phaseId,
      week_number: parseInt(weekForm.week_number) || (phase?.weeks.length || 0) + 1,
      title:       weekForm.title.trim(),
      sort_order:  phase?.weeks.length || 0,
    }).select().single();
    if (data) {
      setPhases(prev => prev.map(p =>
        p.id === phaseId ? { ...p, weeks: [...p.weeks, { ...data, tasks: [] }] } : p
      ));
    }
    setWeekForm({ title: '', week_number: '' });
    setAddWeekForPhase(null);
  }

  async function deleteWeek(phaseId, weekId) {
    if (!await dialog.confirm('השבוע ימחק לצמיתות.', { title: 'מחיקת שבוע', confirmText: 'מחיקה' })) return;
    setPhases(prev => prev.map(p =>
      p.id === phaseId ? { ...p, weeks: p.weeks.filter(w => w.id !== weekId) } : p
    ));
    await supabase.from('roadmap_weeks').delete().eq('id', weekId);
  }

  // ── Admin: tasks ──────────────────────────────────────────
  async function saveTask() {
    if (!taskForm.title.trim() || !taskModal) return;

    if (taskModal.mode === 'add') {
      const week = phases.flatMap(p => p.weeks).find(w => w.id === taskModal.weekId);
      const { data } = await supabase.from('roadmap_tasks').insert({
        week_id:        taskModal.weekId,
        title:          taskForm.title.trim(),
        level_label:    taskForm.level_label,
        category_label: taskForm.category_label,
        tag:            taskForm.tag,
        link:           taskForm.link,
        sort_order:     week?.tasks.length || 0,
      }).select().single();
      if (data) {
        setPhases(prev => prev.map(p => ({
          ...p,
          weeks: p.weeks.map(w =>
            w.id === taskModal.weekId ? { ...w, tasks: [...w.tasks, data] } : w
          ),
        })));
      }
    } else {
      const taskId = taskModal.task.id;
      const update = {
        title:          taskForm.title.trim(),
        level_label:    taskForm.level_label,
        category_label: taskForm.category_label,
        tag:            taskForm.tag,
        link:           taskForm.link,
      };
      await supabase.from('roadmap_tasks').update(update).eq('id', taskId);
      setPhases(prev => prev.map(p => ({
        ...p,
        weeks: p.weeks.map(w => ({
          ...w,
          tasks: w.tasks.map(t => t.id === taskId ? { ...t, ...update } : t),
        })),
      })));
    }

    setTaskModal(null);
    setTaskForm({ title: '', level_label: '', category_label: '', tag: '', link: '' });
  }

  async function deleteTask(weekId, taskId) {
    setPhases(prev => prev.map(p => ({
      ...p,
      weeks: p.weeks.map(w =>
        w.id === weekId ? { ...w, tasks: w.tasks.filter(t => t.id !== taskId) } : w
      ),
    })));
    await supabase.from('roadmap_tasks').delete().eq('id', taskId);
  }

  // ── Derived stats ─────────────────────────────────────────
  const allTasks       = phases.flatMap(p => p.weeks.flatMap(w => w.tasks));
  const totalTasks     = allTasks.length;
  const completedCount = allTasks.filter(t => completions.has(t.id)).length;
  const progressPct    = totalTasks > 0 ? Math.round((completedCount / totalTasks) * 100) : 0;

  const currentMilestone = allTasks.find(t => !completions.has(t.id));
  const milestonePhase   = currentMilestone
    ? phases.find(p => p.weeks.some(w => w.tasks.some(t => t.id === currentMilestone.id)))
    : null;

  // ── Loading skeleton ──────────────────────────────────────
  if (loading) {
    return (
      <div className="space-y-4">
        {[1, 2, 3].map(i => (
          <div key={i} className="h-20 animate-pulse" style={{ background: 'rgb(var(--bg-surface))', borderRadius: 'var(--radius)' }} />
        ))}
      </div>
    );
  }

  // ── Render ────────────────────────────────────────────────
  return (
    <div className="w-full space-y-4">

      {/* Header */}
      <div className="flex items-center justify-between">
        <h1 className="text-xl font-bold text-white">מפת דרכים</h1>
        {isAdmin && (
          <button
            onClick={() => setEditMode(m => !m)}
            className={`flex items-center gap-1.5 px-3 py-1.5 text-[13px] transition ${editMode ? 'btn-primary' : 'btn-secondary'}`}
            style={{ height: 32 }}
          >
            <Settings2 size={13} color={editMode ? 'var(--navy)' : undefined} />
            {editMode ? 'סיום עריכה' : 'עריכה'}
          </button>
        )}
      </div>

      {/* Overall progress — compact horizontal card */}
      {totalTasks > 0 && (
        <div
          className="px-5 py-3 flex items-center gap-6"
          style={{ background: 'rgb(var(--bg-surface))', border: '1px solid rgba(255,255,255,0.08)', borderRadius: 'var(--radius)' }}
        >
          {/* Count + pct */}
          <div className="flex items-center gap-3 flex-none">
            <span className="text-[36px] font-bold text-white leading-none tabular-nums">{completedCount}</span>
            <div>
              <div className="text-[13px] font-medium" style={{ color: 'rgba(255,255,255,0.35)' }}>/ {totalTasks} משימות</div>
              <div className="text-[18px] font-bold leading-tight" style={{ color: 'var(--yellow)' }}>{progressPct}%</div>
            </div>
          </div>

          {/* Bar */}
          <div className="flex-1 min-w-0">
            <div className="text-[10px] font-semibold uppercase tracking-widest mb-1.5" style={{ color: 'rgba(255,255,255,0.25)' }}>
              התקדמות כללית
            </div>
            <div className="h-1.5 w-full rounded-full" style={{ background: 'rgba(255,255,255,0.08)' }}>
              <div className="h-full rounded-full transition-all duration-500"
                style={{ width: `${progressPct}%`, background: 'var(--yellow)' }} />
            </div>
          </div>

          {/* Next task */}
          {currentMilestone && (
            <div className="flex-none max-w-[280px] hidden sm:block">
              <div className="text-[10px] uppercase tracking-widest mb-1" style={{ color: 'rgba(255,255,255,0.25)' }}>
                המשימה הבאה
              </div>
              <div className="flex items-center gap-2 px-3 py-1.5"
                style={{ background: 'rgb(var(--bg-elevated))', border: '1px solid rgba(255,255,255,0.07)', borderRadius: 'var(--radius)' }}>
                <div className="h-1.5 w-1.5 rounded-full flex-none" style={{ background: 'var(--yellow)' }} />
                <p className="text-[13px] font-medium text-white truncate">{currentMilestone.title}</p>
                {milestonePhase && (
                  <p className="text-[11px] flex-none mr-1" style={{ color: 'rgba(255,255,255,0.35)' }}>
                    ח׳{milestonePhase.month_number}
                  </p>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Empty state */}
      {phases.length === 0 && !editMode && (
        <div className="p-10 flex flex-col items-center justify-center text-center"
          style={{ background: 'rgb(var(--bg-surface))', border: '1px solid rgba(255,255,255,0.08)', borderRadius: 'var(--radius)' }}>
          <MapIcon size={36} style={{ color: 'rgba(255,255,255,0.12)', marginBottom: 12 }} />
          <p style={{ color: 'rgba(255,255,255,0.35)', fontSize: '0.875rem' }}>מפת הדרכים טרם הוגדרה</p>
          {isAdmin && (
            <p style={{ color: 'rgba(255,255,255,0.2)', fontSize: '0.75rem', marginTop: 4 }}>
              לחץ על "עריכה" כדי להתחיל לבנות
            </p>
          )}
        </div>
      )}

      {/* Phases */}
      <div className="space-y-1">
        {phases.map(phase => {
          const phaseTasks     = phase.weeks.flatMap(w => w.tasks);
          const phaseCompleted = phaseTasks.filter(t => completions.has(t.id)).length;
          const phaseTotal     = phaseTasks.length;
          const phasePct       = phaseTotal > 0 ? Math.round((phaseCompleted / phaseTotal) * 100) : 0;
          const isOpen         = expanded.has(phase.id);
          const circleR        = 18;
          const circumference  = 2 * Math.PI * circleR;

          return (
            <div
              key={phase.id}
              className="overflow-hidden"
              style={{
                background: 'rgb(var(--bg-surface))',
                border: `1px solid ${dragOverId === `phase-${phase.id}` && dragging?.type === 'week' ? 'rgba(253,211,36,0.5)' : 'rgba(255,255,255,0.07)'}`,
                borderRadius: 'var(--radius)',
                transition: 'border-color 0.15s',
              }}
              onDragOver={editMode ? e => dndOver(e, `phase-${phase.id}`) : undefined}
              onDragLeave={editMode ? () => setDragOverId(null) : undefined}
              onDrop={editMode ? e => dropWeekOnPhase(e, phase.id) : undefined}
            >
              {/* Phase header */}
              <div
                className="flex items-center gap-4 px-5 cursor-pointer hover:bg-white/[0.03] transition select-none"
                style={{ minHeight: 56 }}
                onClick={() => togglePhase(phase.id)}
              >
                {/* Month number + label */}
                <div className="flex-none text-right w-[46px]" onClick={e => editMode && e.stopPropagation()}>
                  <div className="text-[9px] font-bold uppercase tracking-[0.14em] leading-none mb-0.5"
                    style={{ color: 'rgba(255,255,255,0.22)' }}>MONTH</div>
                  <InlineEdit
                    value={String(phase.month_number).padStart(2, '0')}
                    onSave={v => updatePhaseMonth(phase.id, v)}
                    active={editMode}
                    className="text-[28px] font-bold leading-none"
                    style={{ color: 'white' }}
                  />
                </div>

                {/* Divider */}
                <div className="flex-none w-px self-stretch my-3" style={{ background: 'rgba(255,255,255,0.08)' }} />

                {/* Title + meta */}
                <div className="flex-1 min-w-0 py-3" onClick={e => editMode && e.stopPropagation()}>
                  <InlineEdit
                    value={phase.title}
                    onSave={t => updatePhaseTitle(phase.id, t)}
                    active={editMode}
                    className="text-[17px] font-semibold leading-snug"
                    style={{ color: 'rgba(255,255,255,0.95)' }}
                  />
                  <div className="text-[12px] mt-0.5" style={{ color: 'rgba(255,255,255,0.4)' }}>
                    {phaseCompleted} מתוך {phaseTotal} משימות · {phasePct}%
                  </div>
                </div>

                {/* Circle + delete + chevron */}
                <div className="flex items-center gap-2 flex-none">
                  <svg width="50" height="50">
                    <circle cx="25" cy="25" r={circleR} fill="none" stroke="rgba(255,255,255,0.09)" strokeWidth="3" />
                    <circle
                      cx="25" cy="25" r={circleR} fill="none"
                      stroke={phasePct === 100 ? 'var(--st-good)' : 'var(--yellow)'}
                      strokeWidth="3"
                      strokeDasharray={circumference}
                      strokeDashoffset={circumference * (1 - phasePct / 100)}
                      strokeLinecap="round"
                      transform="rotate(-90 25 25)"
                      style={{ transition: 'stroke-dashoffset 0.5s' }}
                    />
                    <text x="25" y="30" textAnchor="middle" fontSize="12"
                      fill={phasePct === 100 ? 'var(--st-good)' : 'var(--yellow)'} fontWeight="700">
                      {phasePct}%
                    </text>
                  </svg>

                  {editMode && (
                    <button
                      onClick={e => { e.stopPropagation(); deletePhase(phase.id); }}
                      className="ibtn ibtn-xs btn-danger"
                      style={{ color: 'rgba(255,255,255,0.3)' }}
                    >
                      <Trash2 size={13} />
                    </button>
                  )}

                  <ChevronDown size={15} className="transition-transform duration-200"
                    style={{ color: 'rgba(255,255,255,0.35)', transform: isOpen ? 'rotate(180deg)' : 'rotate(0deg)' }} />
                </div>
              </div>

              {/* Phase content — animated */}
              <div style={{
                display: 'grid',
                gridTemplateRows: isOpen ? '1fr' : '0fr',
                transition: 'grid-template-rows 0.25s ease',
              }}>
              <div style={{ overflow: 'hidden', borderTop: isOpen ? '1px solid rgba(255,255,255,0.06)' : 'none' }}>
                  {phase.weeks.map(week => {
                    const weekDone   = week.tasks.filter(t => completions.has(t.id)).length;
                    const weekTotal  = week.tasks.length;
                    const weekPct    = weekTotal > 0 ? Math.round(weekDone / weekTotal * 100) : 0;
                    const isWeekOpen = expandedWeeks.has(week.id);
                    const nextTaskId = week.tasks.find(t => !completions.has(t.id))?.id;

                    return (
                      <div key={week.id}
                        draggable={editMode}
                        onDragStart={editMode ? e => dndStart(e, { type: 'week', id: week.id, phaseId: phase.id }) : undefined}
                        onDragEnd={editMode ? dndEnd : undefined}
                        onDragOver={editMode ? e => dndOver(e, `week-${week.id}`) : undefined}
                        onDragLeave={editMode ? () => setDragOverId(null) : undefined}
                        onDrop={editMode ? e => dropWeekOnWeek(e, week.id, phase.id) : undefined}
                        style={{
                          borderBottom: '1px solid rgba(255,255,255,0.04)',
                          opacity: dragging?.type === 'week' && dragging?.id === week.id ? 0.4 : 1,
                          outline: dragOverId === `week-${week.id}` && dragging?.type === 'week' && dragging?.id !== week.id
                            ? '2px solid rgba(253,211,36,0.4)' : 'none',
                          transition: 'opacity 0.15s',
                        }}>

                        {/* Week header */}
                        <div
                          className="flex items-center justify-between px-5 cursor-pointer hover:bg-white/[0.04] transition select-none"
                          style={{ minHeight: 42, background: 'rgba(255,255,255,0.03)' }}
                          onClick={() => toggleWeek(week.id)}
                          onDrop={editMode ? e => dropTaskOnWeek(e, week.id) : undefined}
                          onDragOver={editMode && dragging?.type === 'task' ? e => dndOver(e, `weekhdr-${week.id}`) : undefined}
                        >
                          <div className="flex items-center gap-2 flex-1 min-w-0">
                            {editMode && (
                              <GripVertical size={12} className="flex-none cursor-grab"
                                style={{ color: 'rgba(255,255,255,0.2)' }} />
                            )}
                            {!editMode && (
                              <ChevronRight size={13} className="flex-none transition-transform duration-200"
                                style={{ color: 'rgba(255,255,255,0.35)', transform: isWeekOpen ? 'rotate(90deg)' : 'rotate(0deg)' }} />
                            )}
                            <div className="flex items-center gap-1 flex-none" onClick={e => editMode && e.stopPropagation()}>
                              <span className="text-[11px] font-bold uppercase tracking-[0.08em]"
                                style={{ color: 'rgba(255,255,255,0.35)' }}>WEEK</span>
                              <InlineEdit
                                value={String(week.week_number)}
                                onSave={v => updateWeekNumber(week.id, v)}
                                active={editMode}
                                className="text-[11px] font-bold"
                                style={{ color: 'rgba(255,255,255,0.5)' }}
                              />
                            </div>
                            <div className="h-3 w-px flex-none" style={{ background: 'rgba(255,255,255,0.1)' }} />
                            <div className="flex-1 min-w-0" onClick={e => editMode && e.stopPropagation()}>
                              <InlineEdit
                                value={week.title}
                                onSave={t => updateWeekTitle(week.id, t)}
                                active={editMode}
                                className="text-[14px] font-semibold"
                                style={{ color: 'rgba(255,255,255,0.85)' }}
                              />
                            </div>
                          </div>
                          <div className="flex items-center gap-2 flex-none">
                            <span className="text-[12px] tabular-nums"
                              style={{ color: weekPct === 100 ? 'var(--st-good)' : 'rgba(255,255,255,0.4)' }}>
                              {weekDone}/{weekTotal}
                            </span>
                            {editMode && (
                              <>
                                <button
                                  onClick={e => { e.stopPropagation(); setTaskModal({ mode: 'add', weekId: week.id }); setTaskForm({ title: '', level_label: '', category_label: '', link: '' }); }}
                                  className="ibtn ibtn-xs"
                                  style={{ color: 'rgba(255,255,255,0.4)' }} title="הוסף משימה">
                                  <Plus size={13} />
                                </button>
                                <button
                                  onClick={e => { e.stopPropagation(); deleteWeek(phase.id, week.id); }}
                                  className="ibtn ibtn-xs btn-danger"
                                  style={{ color: 'rgba(255,255,255,0.3)' }} title="מחק שבוע">
                                  <Trash2 size={12} />
                                </button>
                              </>
                            )}
                          </div>
                        </div>

                        {/* Week progress bar — subtle divider only */}
                        <div className="h-px" style={{ background: 'rgba(255,255,255,0.05)' }} />

                        {/* Tasks — animated */}
                        <div style={{
                          display: 'grid',
                          gridTemplateRows: isWeekOpen ? '1fr' : '0fr',
                          transition: 'grid-template-rows 0.22s ease',
                        }}>
                        <div style={{ overflow: 'hidden' }}>
                        {week.tasks.map(task => {
                          const done   = completions.has(task.id);
                          const isDraggingThis = dragging?.type === 'task' && dragging?.id === task.id;
                          const isDropTarget   = dragOverId === `task-${task.id}` && dragging?.type === 'task' && !isDraggingThis;
                          return (
                            <div
                              key={task.id}
                              draggable={editMode}
                              onDragStart={editMode ? e => { e.stopPropagation(); dndStart(e, { type: 'task', id: task.id, weekId: week.id, phaseId: phase.id }); } : undefined}
                              onDragEnd={editMode ? dndEnd : undefined}
                              onDragOver={editMode ? e => dndOver(e, `task-${task.id}`) : undefined}
                              onDragLeave={editMode ? () => setDragOverId(null) : undefined}
                              onDrop={editMode ? e => dropTaskOnTask(e, task.id, week.id) : undefined}
                              className="group hover:bg-white/[0.03] transition"
                              style={{
                                display: 'grid',
                                gridTemplateColumns: editMode
                                  ? '16px 44px minmax(0,2fr) minmax(140px,1.4fr) minmax(130px,1.2fr) minmax(0,1fr) 52px'
                                  : '44px minmax(0,2fr) minmax(140px,1.4fr) minmax(130px,1.2fr) minmax(0,1fr)',
                                alignItems: 'center',
                                columnGap: 12,
                                padding: '0 20px',
                                minHeight: 40,
                                borderTop: isDropTarget ? '2px solid rgba(253,211,36,0.5)' : '1px solid rgba(255,255,255,0.04)',
                                opacity: isDraggingThis ? 0.35 : 1,
                                cursor: editMode ? 'grab' : 'default',
                                direction: 'rtl',
                              }}
                            >
                              {/* Col 0: Grip (edit only) */}
                              {editMode && (
                                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                                  <GripVertical size={12} style={{ color: 'rgba(255,255,255,0.18)' }} />
                                </div>
                              )}

                              {/* Col 1: Checkbox (44px) */}
                              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                                <button
                                  onClick={() => toggleCompletion(task.id)}
                                  className="h-5 w-5 rounded-full border-2 flex items-center justify-center transition flex-none"
                                  style={{
                                    borderColor: done ? 'var(--st-good)' : 'rgba(255,255,255,0.22)',
                                    background:  done ? 'var(--st-good)' : 'transparent',
                                  }}
                                >
                                  {done && <Check size={9} strokeWidth={3} color="#fff" />}
                                </button>
                              </div>

                              {/* Col 2: Title (2fr) */}
                              <div style={{ overflow: 'hidden', minWidth: 0 }}>
                                <span style={{
                                  fontSize: '15px',
                                  lineHeight: '1.3',
                                  color: done ? 'rgba(255,255,255,0.45)' : 'rgba(255,255,255,0.9)',
                                  textDecoration: done ? 'line-through' : 'none',
                                  display: 'block', overflow: 'hidden',
                                  textOverflow: 'ellipsis', whiteSpace: 'nowrap',
                                }}>
                                  {task.title}
                                </span>
                              </div>

                              {/* Col 3: Category (1fr) */}
                              <div style={{ display: 'flex', alignItems: 'center', minWidth: 0 }}>
                                {task.category_label ? (
                                  <span style={{
                                    fontSize: '13px', padding: '3px 9px', borderRadius: 'var(--radius)', fontWeight: 600,
                                    whiteSpace: 'nowrap', maxWidth: '100%', overflow: 'hidden',
                                    textOverflow: 'ellipsis', display: 'inline-block',
                                    background: categoryStyle(task.category_label).bg,
                                    color: categoryStyle(task.category_label).color,
                                  }}>
                                    {task.category_label}
                                  </span>
                                ) : null}
                              </div>

                              {/* Col 4: Level + Tag (1fr) */}
                              <div style={{ display: 'flex', alignItems: 'center', gap: 5, minWidth: 0 }}>
                                {task.level_label ? (
                                  <span style={{
                                    fontSize: '13px', padding: '3px 9px', borderRadius: 'var(--radius)', fontWeight: 600,
                                    whiteSpace: 'nowrap', display: 'inline-block',
                                    background: levelStyle(task.level_label).bg,
                                    color: levelStyle(task.level_label).color,
                                  }}>
                                    {task.level_label}
                                  </span>
                                ) : null}
                                {task.tag ? (
                                  <span style={{
                                    fontSize: '13px', padding: '3px 8px', borderRadius: 'var(--radius)', fontWeight: 700,
                                    fontFamily: 'monospace', display: 'inline-block',
                                    background: 'rgba(253,211,36,0.12)', color: 'var(--yellow)',
                                    whiteSpace: 'nowrap',
                                  }}>
                                    {task.tag}
                                  </span>
                                ) : null}
                              </div>

                              {/* Col 5: Link (1.2fr) */}
                              <div style={{ display: 'flex', alignItems: 'center', minWidth: 0 }}>
                                {task.link ? (
                                  <a href={task.link} target="_blank" rel="noopener noreferrer"
                                    onClick={e => e.stopPropagation()}
                                    className="flex items-center gap-1.5 hover:opacity-80 transition"
                                    style={{ color: 'rgba(255,255,255,0.4)', fontSize: '12px', maxWidth: '100%', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                    <ExternalLink size={12} style={{ flexShrink: 0 }} />
                                    <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>פתח קישור</span>
                                  </a>
                                ) : null}
                              </div>

                              {/* Edit/Delete (edit mode) */}
                              {editMode && (
                                <div style={{ display: 'flex', alignItems: 'center', gap: 2 }}
                                  className="opacity-0 group-hover:opacity-100 transition">
                                  <button
                                    onClick={() => { setTaskModal({ mode: 'edit', weekId: week.id, task }); setTaskForm({ title: task.title, level_label: task.level_label || '', category_label: task.category_label || '', tag: task.tag || '', link: task.link || '' }); }}
                                    className="ibtn ibtn-xs"
                                    style={{ color: 'rgba(255,255,255,0.4)' }}>
                                    <Edit2 size={12} />
                                  </button>
                                  <button
                                    onClick={() => deleteTask(week.id, task.id)}
                                    className="ibtn ibtn-xs btn-danger"
                                    style={{ color: 'rgba(255,255,255,0.3)' }}>
                                    <Trash2 size={12} />
                                  </button>
                                </div>
                              )}
                            </div>
                          );
                        })}

                        {week.tasks.length === 0 && (
                          <div className="px-4 py-2 text-xs" style={{ color: 'rgba(255,255,255,0.2)' }}>
                            {editMode ? 'אין משימות — לחץ + להוסיף' : 'אין משימות בשבוע זה'}
                          </div>
                        )}
                        </div>
                        </div>
                      </div>
                    );
                  })}

                  {/* Add week row */}
                  {editMode && (
                    <div className="p-2.5" style={{ borderTop: '1px solid rgba(255,255,255,0.04)' }}>
                      {addWeekForPhase === phase.id ? (
                        <div className="flex gap-2">
                          <input
                            placeholder="שבוע #"
                            value={weekForm.week_number}
                            onChange={e => setWeekForm(f => ({ ...f, week_number: e.target.value }))}
                            className="w-16 px-2.5 py-1.5 text-[13px] outline-none"
                            style={{ background: 'rgb(var(--bg-elevated))', border: '1px solid rgba(255,255,255,0.1)', color: 'white', borderRadius: 'var(--radius)' }}
                          />
                          <input
                            placeholder="שם השבוע"
                            value={weekForm.title}
                            onChange={e => setWeekForm(f => ({ ...f, title: e.target.value }))}
                            onKeyDown={e => { if (e.key === 'Enter') addWeek(phase.id); if (e.key === 'Escape') setAddWeekForPhase(null); }}
                            className="flex-1 px-2.5 py-1.5 text-[13px] outline-none"
                            style={{ background: 'rgb(var(--bg-elevated))', border: '1px solid rgba(255,255,255,0.1)', color: 'white', borderRadius: 'var(--radius)' }}
                            autoFocus
                          />
                          <button onClick={() => addWeek(phase.id)} className="btn-primary text-xs" style={{ padding: '6px 12px' }}>הוסף</button>
                          <button onClick={() => setAddWeekForPhase(null)} className="btn-ghost text-xs" style={{ padding: '6px 10px' }}>ביטול</button>
                        </div>
                      ) : (
                        <button
                          onClick={() => { setAddWeekForPhase(phase.id); setWeekForm({ title: '', week_number: '' }); }}
                          className="flex items-center gap-1 text-[11px] hover:text-white/60 transition"
                          style={{ color: 'rgba(255,255,255,0.3)' }}
                        >
                          <Plus size={11} /> הוסף שבוע
                        </button>
                      )}
                    </div>
                  )}
                </div>
              </div>
            </div>
          );
        })}

        {/* Add phase */}
        {editMode && (
          <div
            className="p-3"
            style={{ background: 'rgb(var(--bg-surface))', border: '1px dashed rgba(255,255,255,0.1)', borderRadius: 'var(--radius)' }}
          >
            {showAddPhase ? (
              <div className="flex gap-2">
                <input
                  placeholder="חודש #"
                  value={phaseForm.month_number}
                  onChange={e => setPhaseForm(f => ({ ...f, month_number: e.target.value }))}
                  className="w-16 px-2.5 py-1.5 text-[13px] outline-none"
                  style={{ background: 'rgb(var(--bg-elevated))', border: '1px solid rgba(255,255,255,0.1)', color: 'white', borderRadius: 'var(--radius)' }}
                />
                <input
                  placeholder="שם השלב"
                  value={phaseForm.title}
                  onChange={e => setPhaseForm(f => ({ ...f, title: e.target.value }))}
                  onKeyDown={e => { if (e.key === 'Enter') addPhase(); if (e.key === 'Escape') setShowAddPhase(false); }}
                  className="flex-1 px-2.5 py-1.5 text-[13px] outline-none"
                  style={{ background: 'rgb(var(--bg-elevated))', border: '1px solid rgba(255,255,255,0.1)', color: 'white', borderRadius: 'var(--radius)' }}
                  autoFocus
                />
                <button onClick={addPhase} className="btn-primary text-xs" style={{ padding: '6px 12px' }}>הוסף שלב</button>
                <button onClick={() => setShowAddPhase(false)} className="btn-ghost text-xs" style={{ padding: '6px 10px' }}>ביטול</button>
              </div>
            ) : (
              <button
                onClick={() => setShowAddPhase(true)}
                className="w-full flex items-center justify-center gap-1.5 text-[13px] py-0.5 hover:text-white/60 transition"
                style={{ color: 'rgba(255,255,255,0.3)' }}
              >
                <Plus size={13} /> הוסף שלב חדש
              </button>
            )}
          </div>
        )}
      </div>

      {/* Task modal */}
      {taskModal && (
        <Modal
          title={taskModal.mode === 'add' ? 'הוסף משימה' : 'ערוך משימה'}
          onClose={() => setTaskModal(null)}
        >
          <div className="space-y-4">

            {/* שם משימה */}
            <div className="space-y-1">
              <label className="text-xs" style={{ color: 'rgba(255,255,255,0.5)' }}>שם המשימה *</label>
              <input
                value={taskForm.title}
                onChange={e => setTaskForm(f => ({ ...f, title: e.target.value }))}
                placeholder="תיאור המשימה..."
                className="w-full px-3 py-2.5 text-base outline-none"
                style={{ background: 'rgb(var(--bg-elevated))', border: '1px solid rgba(255,255,255,0.1)', color: 'white', borderRadius: 'var(--radius)' }}
              />
            </div>

            {/* רמה */}
            <div className="space-y-1">
              <label className="text-xs" style={{ color: 'rgba(255,255,255,0.5)' }}>רמה</label>
              <select
                value={taskForm.level_label}
                onChange={e => setTaskForm(f => ({ ...f, level_label: e.target.value }))}
                className="w-full px-3 py-2.5 text-base outline-none"
                style={{ background: 'rgb(var(--bg-elevated))', border: '1px solid rgba(255,255,255,0.1)', color: 'white', borderRadius: 'var(--radius)' }}
              >
                <option value="">ללא רמה</option>
                {LEVEL_OPTIONS.map(l => (
                  <option key={l} value={l}>{l}</option>
                ))}
              </select>
            </div>

            {/* קטגוריה — חופשי, עם הצעות מקטגוריות קיימות */}
            <div className="space-y-1">
              <label className="text-xs" style={{ color: 'rgba(255,255,255,0.5)' }}>קטגוריה (הכנס בעצמך)</label>
              <input
                list="category-suggestions"
                value={taskForm.category_label}
                onChange={e => setTaskForm(f => ({ ...f, category_label: e.target.value }))}
                placeholder="לדוגמה: Grow Audience, מכירות..."
                className="w-full px-3 py-2.5 text-base outline-none"
                style={{ background: 'rgb(var(--bg-elevated))', border: '1px solid rgba(255,255,255,0.1)', color: 'white', borderRadius: 'var(--radius)' }}
                dir="rtl"
              />
              <datalist id="category-suggestions">
                {[...new Set(
                  phases.flatMap(p => p.weeks.flatMap(w => w.tasks.map(t => t.category_label).filter(Boolean)))
                )].map(c => <option key={c} value={c} />)}
              </datalist>
            </div>

            {/* תג מספר (S3, F1 וכו׳) */}
            <div className="space-y-1">
              <label className="text-xs" style={{ color: 'rgba(255,255,255,0.5)' }}>תג (S3, F1, I2...)</label>
              <input
                value={taskForm.tag}
                onChange={e => setTaskForm(f => ({ ...f, tag: e.target.value }))}
                placeholder="לדוגמה: S3, F1, I2"
                className="w-full px-3 py-2.5 text-base outline-none"
                style={{ background: 'rgb(var(--bg-elevated))', border: '1px solid rgba(255,255,255,0.1)', color: 'white', fontFamily: 'monospace', borderRadius: 'var(--radius)' }}
                dir="ltr"
              />
            </div>

            {/* קישור */}
            <div className="space-y-1">
              <label className="text-xs" style={{ color: 'rgba(255,255,255,0.5)' }}>קישור</label>
              <input
                value={taskForm.link}
                onChange={e => setTaskForm(f => ({ ...f, link: e.target.value }))}
                placeholder="https://..."
                className="w-full px-3 py-2.5 text-base outline-none"
                style={{ background: 'rgb(var(--bg-elevated))', border: '1px solid rgba(255,255,255,0.1)', color: 'white', borderRadius: 'var(--radius)' }}
                onKeyDown={e => { if (e.key === 'Enter') saveTask(); }}
                dir="ltr"
              />
            </div>

            <button
              onClick={saveTask}
              disabled={!taskForm.title.trim()}
              className="w-full py-2.5 text-base transition hover:opacity-90 disabled:opacity-30 btn-primary"
              style={{ fontWeight: 600 }}
            >
              {taskModal.mode === 'add' ? 'הוסף משימה' : 'שמור שינויים'}
            </button>
          </div>
        </Modal>
      )}

    </div>
  );
}
