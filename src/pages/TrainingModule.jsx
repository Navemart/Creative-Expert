import ModalPortal from '../components/ModalPortal.jsx';
import { useState, useEffect, useRef, useCallback } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { useUser, useAuth } from '@clerk/clerk-react';
import { useIsAdmin } from '../hooks/useIsAdmin.js';
import { supabase } from '../lib/supabase.js';
import { ChevronRight, ChevronDown, CheckCircle2, Loader, Plus, Pencil, Trash2, ChevronUp, GripVertical, Copy, MoveRight, Unlink, Shield, ChevronLeft, Clock, AlertTriangle, EyeOff, Eye } from 'lucide-react';
import {
  DndContext, PointerSensor, useSensor, useSensors,
  closestCorners, useDroppable,
} from '@dnd-kit/core';
import {
  SortableContext, useSortable, verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';

const ADMIN_ID = import.meta.env.VITE_ADMIN_USER_ID;

function stripLeadingNumber(title) {
  return title.replace(/^\(Draft\)\s*/i, '(Draft) ').replace(/^[\d]+\.\s+/, '');
}

function parseDurationSeconds(str) {
  if (!str) return 0;
  const parts = str.split(':').map(Number);
  if (parts.length === 2) return parts[0] * 60 + (parts[1] || 0);
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + (parts[2] || 0);
  return 0;
}

function formatTotalTime(totalSec) {
  if (!totalSec) return null;
  const h = Math.floor(totalSec / 3600);
  const m = Math.round((totalSec % 3600) / 60);
  if (h > 0 && m > 0) return `${h}:${String(m).padStart(2,'0')} שעות`;
  if (h > 0) return `${h} שעות`;
  return `${m} דקות`;
}

export default function TrainingModule() {
  const { moduleKey } = useParams();
  const navigate      = useNavigate();
  const { user }      = useUser();
  const { getToken }  = useAuth();
  const isAdmin       = useIsAdmin();
  const [module,     setModule]     = useState(null);
  const [lessons,    setLessons]    = useState([]);
  const [done,       setDone]       = useState(new Set());
  const [loading,    setLoading]    = useState(true);
  const [nextModule, setNextModule] = useState(null);
  const [editModal,       setEditModal]       = useState(null);
  const [confirmDialog,   setConfirmDialog]   = useState(null); // { message, onConfirm }
  const [emptySections,   setEmptySections]   = useState([]); // קטגוריות ריקות (לפני שגוררים לתוכן)
  const [posiSubmission, setPosiSubmission] = useState(null);
  const [posiQuest,      setPosiQuest]      = useState(null);

  useEffect(() => {
    async function load() {
      const [{ data: mod }, { data: less }, { data: allMods }] = await Promise.all([
        supabase.from('training_modules').select('*').eq('key', moduleKey).single(),
        supabase.from('training_lessons').select('*').eq('module_key', moduleKey).order('sort_order'),
        supabase.from('training_modules').select('key, title').order('sort_order'),
      ]);
      setModule(mod);
      const list = less || [];
      setLessons(list);

      if (allMods) {
        const idx = allMods.findIndex(m => m.key === moduleKey);
        setNextModule(idx >= 0 && idx < allMods.length - 1 ? allMods[idx + 1] : null);
      }

      if (user?.id && list.length) {
        const { data: comps } = await supabase
          .from('lesson_completions').select('lesson_id')
          .eq('user_id', user.id).in('lesson_id', list.map(l => l.id));
        setDone(new Set((comps || []).map(c => c.lesson_id)));
      }
      setLoading(false);

      if (user?.id) {
        try {
          const token = await getToken().catch(() => null);
          const [qRes, subRes] = await Promise.all([
            fetch(`/api/posi/questionnaire/${moduleKey}`, { headers: { Authorization: `Bearer ${token}` } }),
            fetch(`/api/posi/my/submission/${moduleKey}`, { headers: { Authorization: `Bearer ${token}` } }),
          ]);
          if (qRes.ok) { const qData = await qRes.json(); setPosiQuest(qData.questionnaire || false); }
          else setPosiQuest(false);
          if (subRes.ok) { const subData = await subRes.json(); setPosiSubmission(subData.submission || null); }
        } catch (_) { setPosiQuest(false); }
      }
    }
    load();
  }, [moduleKey, user?.id]);

  // Broadcast module title to Header
  useEffect(() => {
    if (module?.title) {
      window.dispatchEvent(new CustomEvent('module-title-change', { detail: module.title }));
    }
    return () => { window.dispatchEvent(new CustomEvent('module-title-change', { detail: '' })); };
  }, [module?.title]);

  async function toggleDone(lessonId, e) {
    e.stopPropagation();
    if (!user?.id) return;
    const wasDone = done.has(lessonId);
    setDone(prev => { const next = new Set(prev); wasDone ? next.delete(lessonId) : next.add(lessonId); return next; });
    if (wasDone) {
      await supabase.from('lesson_completions').delete().eq('user_id', user.id).eq('lesson_id', lessonId);
    } else {
      await supabase.from('lesson_completions').insert({ user_id: user.id, lesson_id: lessonId });
    }
  }

  async function reloadLessons() {
    const { data } = await supabase.from('training_lessons').select('*').eq('module_key', moduleKey).order('sort_order');
    setLessons(data || []);
  }

  async function toggleDraft(lesson) {
    const newVal = !lesson.is_draft;
    await supabase.from('training_lessons').update({ is_draft: newVal }).eq('id', lesson.id);
    setLessons(prev => prev.map(l => l.id === lesson.id ? { ...l, is_draft: newVal } : l));
  }

  function deleteLesson(id) {
    setConfirmDialog({
      message: 'למחוק את השיעור לצמיתות?',
      onConfirm: async () => {
        await supabase.from('training_lessons').delete().eq('id', id);
        await reloadLessons();
      },
    });
  }

  async function duplicateLesson(lesson) {
    const copy = {
      module_key: lesson.module_key, title: `(עותק) ${lesson.title}`,
      section_title: lesson.section_title, sort_order: lesson.sort_order + 0.5,
      loom_url: lesson.loom_url, content_md: lesson.content_md,
    };
    await supabase.from('training_lessons').insert(copy);
    await reloadLessons();
  }

  async function moveLesson(id, dir) {
    const lesson = lessons.find(l => l.id === id);
    if (!lesson) return;
    // קבץ לפי פרק, בצע הזזה בתוך הפרק, ואז ממספר מחדש הכל גלובלית
    const groups = groupBySections(lessons);
    const groupIdx = groups.findIndex(g => g.items.some(l => l.id === id));
    if (groupIdx === -1) return;
    const items = [...groups[groupIdx].items];
    const itemIdx = items.findIndex(l => l.id === id);
    const swapIdx = itemIdx + dir;
    if (swapIdx < 0 || swapIdx >= items.length) return;
    [items[itemIdx], items[swapIdx]] = [items[swapIdx], items[itemIdx]];
    groups[groupIdx] = { ...groups[groupIdx], items };
    // ממספר מחדש את כל השיעורים לפי סדר הקבוצות
    const flat = groups.flatMap(g => g.items);
    await Promise.all(flat.map((l, i) =>
      supabase.from('training_lessons').update({ sort_order: i + 1 }).eq('id', l.id)
    ));
    await reloadLessons();
  }

  async function removeFromSection(id) {
    await supabase.from('training_lessons').update({ section_title: null }).eq('id', id);
    await reloadLessons();
  }

  // ── Drag-and-drop: optimistic update + persist ──
  const handleDragEnd = useCallback(async ({ newLessons }) => {
    setLessons(newLessons);
    // קטגוריות שהתרוקנו לאחר גרירה — שמור אותן כריקות כדי שלא ייעלמו
    setEmptySections(prev => {
      const filled = new Set(newLessons.map(l => l.section_title).filter(Boolean));
      // הסר קטגוריות ריקות שקיבלו שיעור
      const stillEmpty = prev.filter(s => !filled.has(s));
      // הוסף קטגוריות שהיו לפני ועכשיו ריקות (הסרת שיעור אחרון)
      const prevFilled = new Set(lessons.map(l => l.section_title).filter(Boolean));
      const nowEmpty   = [...prevFilled].filter(s => !filled.has(s));
      return [...new Set([...stillEmpty, ...nowEmpty])];
    });
    await Promise.all(newLessons.map((l, i) =>
      supabase.from('training_lessons')
        .update({ sort_order: i + 1, section_title: l.section_title ?? null })
        .eq('id', l.id)
    ));
  }, [lessons]);

  async function addLesson(sectionTitle) {
    // הוסף שיעור זמני בסוף, ואז ממספר מחדש לפי סדר הקבוצות
    const groups = groupBySections(lessons);
    const groupIdx = groups.findIndex(g => (g.section || null) === (sectionTitle || null));
    const globalMax = lessons.length ? Math.max(...lessons.map(l => l.sort_order)) : 0;
    const { data } = await supabase.from('training_lessons')
      .insert({ module_key: moduleKey, title: 'שיעור חדש', section_title: sectionTitle, sort_order: globalMax + 1 })
      .select().single();
    if (!data) return;
    // טען מחדש ואז ממספר כדי שהשיעור החדש יישב בסוף הפרק הנכון
    const { data: fresh } = await supabase.from('training_lessons').select('*').eq('module_key', moduleKey).order('sort_order');
    const freshLessons = fresh || [];
    const freshGroups = groupBySections(freshLessons);
    const flat = freshGroups.flatMap(g => g.items);
    // הזז את השיעור החדש לסוף הקבוצה שלו
    const newLessonIdx = flat.findIndex(l => l.id === data.id);
    const targetGroupIdx = freshGroups.findIndex(g => (g.section || null) === (sectionTitle || null));
    if (newLessonIdx !== -1 && targetGroupIdx !== -1) {
      const removed = flat.splice(newLessonIdx, 1)[0];
      const insertAt = freshGroups.slice(0, targetGroupIdx + 1).reduce((s, g) => s + g.items.length, 0) - 1;
      flat.splice(Math.max(0, insertAt), 0, removed);
    }
    await Promise.all(flat.map((l, i) =>
      supabase.from('training_lessons').update({ sort_order: i + 1 }).eq('id', l.id)
    ));
    await reloadLessons();
    setEditModal({ lesson: data });
  }

  async function renameSection(oldName, newName) {
    if (!newName || newName === oldName) return;
    await supabase.from('training_lessons')
      .update({ section_title: newName })
      .eq('module_key', moduleKey).eq('section_title', oldName);
    await reloadLessons();
  }

  async function moveSection(sectionName, dir) {
    const groups = groupBySections(lessons);
    const idx = groups.findIndex(g => g.section === sectionName);
    const swapIdx = idx + dir;
    if (swapIdx < 0 || swapIdx >= groups.length) return;
    const newGroups = [...groups];
    [newGroups[idx], newGroups[swapIdx]] = [newGroups[swapIdx], newGroups[idx]];
    const flatLessons = newGroups.flatMap(g => g.items);
    await Promise.all(flatLessons.map((l, i) =>
      supabase.from('training_lessons').update({ sort_order: i + 1 }).eq('id', l.id)
    ));
    await reloadLessons();
  }

  function deleteSection(sectionName) {
    const count = lessons.filter(l => l.section_title === sectionName).length;
    const message = `למחוק את הפרק "${sectionName}"?\n${count} שיעורים יועברו ל"ללא פרק".\nהשיעורים עצמם לא יימחקו.`;
    setConfirmDialog({
      message,
      onConfirm: async () => {
        await supabase.from('training_lessons')
          .update({ section_title: null })
          .eq('module_key', moduleKey).eq('section_title', sectionName);
        await reloadLessons();
      },
    });
  }

  function addSection(name) {
    // פותח קטגוריה ריקה — ללא שיעור. השיעורים יגיעו בגרירה
    setEmptySections(prev => prev.includes(name) ? prev : [...prev, name]);
  }

  if (loading) return (
    <div className="flex items-center justify-center py-20">
      <Loader size={28} className="animate-spin" style={{ color: 'rgba(255,255,255,0.3)' }} />
    </div>
  );

  if (!module) return (
    <div className="text-center py-20" style={{ color: 'rgba(255,255,255,0.4)' }}>מודול לא נמצא</div>
  );

  // תלמידים רואים רק שיעורים מפורסמים; אדמין רואה הכל
  const displayLessons = isAdmin ? lessons : lessons.filter(l => !l.is_draft);

  const pct      = displayLessons.length > 0 ? Math.round((done.size / displayLessons.length) * 100) : 0;
  const totalSec = displayLessons.reduce((s, l) => s + parseDurationSeconds(l.duration_text), 0);
  const totalTime = formatTotalTime(totalSec);

  const navBtnBase = {
    display: 'flex', alignItems: 'center', gap: 10,
    height: 44, padding: '0 20px', borderRadius: 10,
    border: '1px solid rgba(255,255,255,0.15)',
    fontSize: 16, fontWeight: 500, color: 'rgba(255,255,255,0.75)',
    background: 'transparent', cursor: 'pointer',
  };

  return (
    <div className="w-full" dir="rtl">
      <div className="px-4 sm:px-8 lg:px-[74px] pt-9 pb-16">

        {/* ── Navigation row ── */}
        <div className="flex items-center justify-between gap-4" style={{ marginBottom: 18 }}>
          <button
            style={navBtnBase}
            onClick={() => navigate('/content-library')}
            onMouseEnter={e => { e.currentTarget.style.background = 'rgba(255,255,255,0.06)'; }}
            onMouseLeave={e => { e.currentTarget.style.background = 'transparent'; }}>
            <ChevronRight size={18} />
            חזרה לספריית התכנים
          </button>

          {nextModule ? (
            <button
              style={navBtnBase}
              onClick={() => navigate(`/training/${nextModule.key}`)}
              onMouseEnter={e => { e.currentTarget.style.background = 'rgba(255,255,255,0.06)'; }}
              onMouseLeave={e => { e.currentTarget.style.background = 'transparent'; }}>
              המודול הבא
              <ChevronLeft size={18} />
            </button>
          ) : <div />}
        </div>

        {/* ── Divider ── */}
        <div style={{ height: 1, background: 'rgba(255,255,255,0.08)', marginBottom: 24 }} />

        {/* ── Module header ── */}
        <div className="flex items-start justify-between gap-6">
          <div>
            <h1 style={{ fontSize: 34, fontWeight: 700, lineHeight: 1.2, color: 'white', margin: 0 }}>
              {module.title}
            </h1>
            <div className="flex items-center gap-2" style={{ marginTop: 6, fontSize: 16, color: 'rgba(255,255,255,0.4)', fontWeight: 400 }}>
              <span>{displayLessons.length} שיעורים</span>
              {totalTime && <><span style={{ opacity: 0.5 }}>·</span><span>{totalTime}</span></>}
            </div>
          </div>
          <div style={{ textAlign: 'left', flexShrink: 0 }}>
            <div style={{ fontSize: 34, fontWeight: 700, lineHeight: 1.2, color: 'var(--yellow)' }}>{pct}%</div>
            <div style={{ marginTop: 6, fontSize: 16, color: 'rgba(255,255,255,0.4)', fontWeight: 400 }}>
              {done.size} מתוך {displayLessons.length} הושלמו
            </div>
          </div>
        </div>

        {/* ── Progress bar ── */}
        <div style={{ height: 9, borderRadius: 999, background: 'rgba(255,255,255,0.08)', marginTop: 28, marginBottom: 44, overflow: 'hidden' }}>
          <div style={{ height: '100%', borderRadius: 999, background: 'var(--yellow)', width: `${pct}%`, transition: 'width 0.5s ease' }} />
        </div>

        {/* ── Sections ── */}
        <SectionList
          lessons={displayLessons} done={done} moduleKey={moduleKey} onToggle={toggleDone}
          isAdmin={isAdmin}
          onEdit={lesson => setEditModal({ lesson })}
          onDelete={deleteLesson}
          onDuplicate={duplicateLesson}
          onMove={moveLesson}
          onRemove={removeFromSection}
          onToggleDraft={toggleDraft}
          onTitleSave={(id, title) => setLessons(prev => prev.map(l => l.id === id ? { ...l, title } : l))}
          onAddLesson={addLesson}
          onRenameSection={renameSection}
          onMoveSection={moveSection}
          onDeleteSection={deleteSection}
          onAddSection={addSection}
          onDragEnd={handleDragEnd}
          emptySections={emptySections}
          onRemoveEmptySection={name => setEmptySections(prev => prev.filter(s => s !== name))}
        />

        {/* ── POSI bar ── */}
        <POSIBar
          submission={posiSubmission}
          isAdmin={isAdmin}
          onClick={() => navigate(`/training/${moduleKey}/${isAdmin ? 'posi-editor' : 'posi'}`)}
        />

      </div>

      {editModal && (
        <LessonEditModal
          lesson={editModal.lesson}
          moduleKey={moduleKey}
          sections={[...new Set(lessons.map(l => l.section_title).filter(Boolean))]}
          onClose={() => setEditModal(null)}
          onSaved={async updated => {
            setLessons(prev => prev.map(l => l.id === updated.id ? { ...l, ...updated } : l));
            setEditModal(null);
          }}
        />
      )}

      {confirmDialog && (
        <ModalPortal>
          <div style={{ position: 'fixed', inset: 0, zIndex: 1000, background: 'rgba(0,0,0,0.6)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}
            onClick={() => setConfirmDialog(null)}>
            <div style={{ background: '#1a1a2e', border: '1px solid rgba(255,255,255,0.12)', borderRadius: 12, padding: '28px 32px', maxWidth: 380, width: '90%', direction: 'rtl' }}
              onClick={e => e.stopPropagation()}>
              <p style={{ color: 'white', fontSize: 15, lineHeight: 1.6, whiteSpace: 'pre-line', marginBottom: 24 }}>{confirmDialog.message}</p>
              <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end' }}>
                <button onClick={() => setConfirmDialog(null)}
                  style={{ padding: '8px 18px', borderRadius: 8, border: '1px solid rgba(255,255,255,0.15)', background: 'transparent', color: 'rgba(255,255,255,0.5)', cursor: 'pointer', fontSize: 14 }}>
                  ביטול
                </button>
                <button onClick={async () => { const fn = confirmDialog.onConfirm; setConfirmDialog(null); await fn(); }}
                  style={{ padding: '8px 18px', borderRadius: 8, border: 'none', background: '#e53e3e', color: 'white', cursor: 'pointer', fontSize: 14, fontWeight: 600 }}>
                  מחק
                </button>
              </div>
            </div>
          </div>
        </ModalPortal>
      )}
    </div>
  );
}

/* ── Lesson edit modal ── */
function LessonEditModal({ lesson, moduleKey, sections, onClose, onSaved }) {
  const [draft, setDraft] = useState({
    title:         lesson.title || '',
    section_title: lesson.section_title || '',
    loom_url:      lesson.loom_url || '',
    duration_text: lesson.duration_text || '',
    transcript:    lesson.transcript || '',
    is_draft:      lesson.is_draft ?? false,
  });
  const [saving, setSaving] = useState(false);

  async function save() {
    setSaving(true);
    const patch = {
      title:         draft.title,
      section_title: draft.section_title || null,
      loom_url:      draft.loom_url || null,
      duration_text: draft.duration_text || null,
      transcript:    draft.transcript || null,
      is_draft:      draft.is_draft,
    };
    const { error } = await supabase.from('training_lessons').update(patch).eq('id', lesson.id);
    setSaving(false);
    if (error) { alert('שגיאה: ' + error.message); return; }
    onSaved({ id: lesson.id, ...patch });
  }

  const field = (key, label, placeholder, multiline = false, ltr = false) => (
    <div key={key}>
      <label className="text-xs mb-1 block" style={{ color: 'rgba(255,255,255,0.4)' }}>{label}</label>
      {multiline ? (
        <textarea value={draft[key]} onChange={e => setDraft(d => ({ ...d, [key]: e.target.value }))}
          placeholder={placeholder} dir={ltr ? 'ltr' : 'rtl'} rows={4}
          className="w-full px-3 py-2 text-sm text-white outline-none resize-none"
          style={{ borderRadius: 'var(--radius)', background: 'rgba(255,255,255,0.07)', border: '1px solid rgba(255,255,255,0.12)' }} />
      ) : (
        <input value={draft[key]} onChange={e => setDraft(d => ({ ...d, [key]: e.target.value }))}
          placeholder={placeholder} dir={ltr ? 'ltr' : 'rtl'}
          className="w-full px-3 py-2 text-sm text-white outline-none"
          style={{ borderRadius: 'var(--radius)', background: 'rgba(255,255,255,0.07)', border: '1px solid rgba(255,255,255,0.12)' }} />
      )}
    </div>
  );

  return (
    <ModalPortal>
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 m-sheet"
      style={{ background: 'rgba(0,0,0,0.65)' }}
      onClick={e => e.target === e.currentTarget && onClose()}>
      <div className="w-full max-w-lg p-6 space-y-4 m-box" dir="rtl"
        style={{ borderRadius: 'var(--radius)', background: 'rgb(var(--bg-surface))', border: '1px solid rgba(255,255,255,0.12)', maxHeight: '90vh', overflowY: 'auto' }}>
        <div className="flex items-center justify-between mb-2 m-head">
          <h2 className="text-lg font-bold text-white">עריכת שיעור</h2>
          <button onClick={onClose} aria-label="סגירה" className="text-sm m-close" style={{ color: 'rgba(255,255,255,0.4)' }}>✕</button>
        </div>
        {field('title', 'שם השיעור', 'שם השיעור')}
        <div>
          <label className="text-xs mb-1 block" style={{ color: 'rgba(255,255,255,0.4)' }}>פרק / קטגוריה</label>
          <input value={draft.section_title}
            onChange={e => setDraft(d => ({ ...d, section_title: e.target.value }))}
            list="sections-list" placeholder="שם הפרק (אופציונלי)"
            className="w-full px-3 py-2 text-sm text-white outline-none"
            style={{ borderRadius: 'var(--radius)', background: 'rgba(255,255,255,0.07)', border: '1px solid rgba(255,255,255,0.12)' }} />
          <datalist id="sections-list">
            {sections.map(s => <option key={s} value={s} />)}
          </datalist>
        </div>
        {field('loom_url', 'Loom URL', 'https://www.loom.com/share/...', false, true)}
        {field('duration_text', 'משך הסרטון', '06:31', false, true)}
        {field('transcript', 'תמלול', 'הכנס תמלול כאן...', true)}

        {/* Draft toggle */}
        <div className="flex items-center gap-3 py-2 px-3" style={{ borderRadius: 'var(--radius)', background: draft.is_draft ? 'rgba(253,211,36,0.08)' : 'rgba(255,255,255,0.04)', border: `1px solid ${draft.is_draft ? 'rgba(253,211,36,0.25)' : 'rgba(255,255,255,0.08)'}` }}>
          <EyeOff size={15} style={{ color: draft.is_draft ? 'var(--yellow)' : 'rgba(255,255,255,0.3)', flexShrink: 0 }} />
          <div className="flex-1">
            <div className="text-sm font-medium" style={{ color: draft.is_draft ? 'var(--yellow)' : 'rgba(255,255,255,0.75)' }}>
              {draft.is_draft ? 'טיוטה — גלוי לאדמין בלבד' : 'מפורסם — גלוי לכולם'}
            </div>
          </div>
          <button
            type="button"
            onClick={() => setDraft(d => ({ ...d, is_draft: !d.is_draft }))}
            className="text-xs px-3 py-1"
            style={{ borderRadius: 'var(--radius)', fontWeight: 600, background: draft.is_draft ? 'rgba(253,211,36,0.2)' : 'rgba(255,255,255,0.1)', color: draft.is_draft ? 'var(--yellow)' : 'rgba(255,255,255,0.6)' }}>
            {draft.is_draft ? 'פרסם' : 'שמור כטיוטה'}
          </button>
        </div>

        <div className="flex gap-2 pt-2">
          <button onClick={save} disabled={saving}
            className="flex items-center gap-1.5 px-4 py-2 text-sm disabled:opacity-50 btn-primary"
            style={{ fontWeight: 600 }}>
            {saving ? <Loader size={13} className="animate-spin" /> : <></>} שמור שינויים
          </button>
          <button onClick={onClose} className="px-4 py-2 text-sm"
            style={{ borderRadius: 'var(--radius)', color: 'rgba(255,255,255,0.4)' }}>ביטול</button>
        </div>
      </div>
    </div>
    </ModalPortal>
  );
}

function groupBySections(lessons) {
  const map = new Map();
  const order = [];
  let globalIdx = 0;
  for (const lesson of lessons) {
    const sec = lesson.section_title || null;
    if (!map.has(sec)) {
      const group = { section: sec, items: [], startIndex: globalIdx };
      map.set(sec, group);
      order.push(group);
    }
    map.get(sec).items.push(lesson);
    globalIdx++;
  }
  return order;
}

function SectionList({ lessons, done, moduleKey, onToggle, isAdmin, onEdit, onDelete, onDuplicate, onMove, onRemove, onToggleDraft, onTitleSave, onAddLesson, onRenameSection, onMoveSection, onDeleteSection, onAddSection, onDragEnd, emptySections = [], onRemoveEmptySection }) {
  const [localLessons, setLocalLessons] = useState(lessons);
  useEffect(() => { setLocalLessons(lessons); }, [lessons]);

  const realGroups  = groupBySections(localLessons);
  // קטגוריות ריקות — מוצגות רק אם אין להן שיעורים אמיתיים
  const extraEmpty  = emptySections.filter(name => !realGroups.some(g => g.section === name));
  const groups      = [...realGroups, ...extraEmpty.map(name => ({ section: name, items: [], startIndex: localLessons.length }))];
  const namedGroups = groups.filter(g => g.section);

  const [open, setOpen] = useState(() => {
    const o = {};
    groups.forEach(g => { o[g.section || '__none__'] = true; });
    return o;
  });
  const [sectionMenu,      setSectionMenu]      = useState(null);
  const [renamingSection,  setRenamingSection]  = useState(null);
  const [renameDraft,      setRenameDraft]      = useState('');
  const [addingSection,    setAddingSection]    = useState(false);
  const [newSectionName,   setNewSectionName]   = useState('');
  const [activeLessonId,   setActiveLessonId]   = useState(null); // id של שיעור בגרירה
  const [savingDrag,       setSavingDrag]       = useState(false);
  const renameRef = useRef(null);
  const addRef    = useRef(null);

  useEffect(() => {
    if (renamingSection && renameRef.current) { renameRef.current.focus(); renameRef.current.select(); }
  }, [renamingSection]);
  useEffect(() => {
    if (addingSection && addRef.current) { addRef.current.focus(); }
  }, [addingSection]);

  const toggle = key => setOpen(prev => ({ ...prev, [key]: !prev[key] }));

  async function commitRename() {
    const trimmed = renameDraft.trim();
    if (trimmed && trimmed !== renamingSection) await onRenameSection(renamingSection, trimmed);
    setRenamingSection(null);
  }

  async function commitAddSection() {
    const name = newSectionName.trim();
    setAddingSection(false); setNewSectionName('');
    if (name) await onAddSection(name);
  }

  // ── DnD sensors ──
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }));

  function handleDragStart({ active }) {
    setActiveLessonId(active.id);
  }

  function handleDragOver({ active, over }) {
    if (!over || active.id === over.id) return;
    setLocalLessons(prev => {
      const activeIdx = prev.findIndex(l => l.id === active.id);
      if (activeIdx === -1) return prev;

      // over יכול להיות: שיעור אחר, או droppable של קטגוריה ריקה (id: 'dropzone::NAME')
      const isDropzone  = typeof over.id === 'string' && over.id.startsWith('dropzone::');
      const overLesson  = isDropzone ? null : prev.find(l => l.id === over.id);
      const targetSection = isDropzone
        ? (over.id.slice(10) || null)
        : overLesson
          ? overLesson.section_title
          : prev[activeIdx].section_title;

      const updated = prev.map((l, i) => i === activeIdx ? { ...l, section_title: targetSection } : l);

      if (isDropzone) return updated; // פשוט מחליף קטגוריה, ללא שינוי מיקום

      // סידור מחדש בתוך קבוצה
      const newActive = updated.findIndex(l => l.id === active.id);
      const overIdx   = updated.findIndex(l => l.id === over.id);
      if (overIdx === -1 || newActive === overIdx) return updated;

      const result = [...updated];
      const [item] = result.splice(newActive, 1);
      result.splice(overIdx, 0, item);
      return result;
    });
  }

  async function handleDragEnd({ active, over }) {
    setActiveLessonId(null);
    if (!over) { setLocalLessons(lessons); return; }
    setSavingDrag(true);
    await onDragEnd({ newLessons: localLessons });
    setSavingDrag(false);
  }

  function handleDragCancel() {
    setActiveLessonId(null);
    setLocalLessons(lessons);
  }

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={closestCorners}
      onDragStart={handleDragStart}
      onDragOver={handleDragOver}
      onDragEnd={handleDragEnd}
      onDragCancel={handleDragCancel}
    >
      {/* SortableContext אחד לכל השיעורים — מאפשר גרירה חלקה בין פרקים */}
      <SortableContext items={localLessons.map(l => l.id)} strategy={verticalListSortingStrategy}>
      <div>
        {groups.map(({ section, items, startIndex }, groupIdx) => {
          const key = section || '__none__';
          const isOpen = key in open ? open[key] : true; // קטגוריה חדשה — פתוחה כברירת מחדל
          const completedCount = items.filter(l => done.has(l.id)).length;
          const namedIdx = namedGroups.findIndex(g => g.section === section);
          const showSectionHeader = !!section;
          const topMargin = groupIdx > 0 && showSectionHeader ? 28 : 0;

          return (
            <div key={key} style={{ marginTop: topMargin }}>

              {/* ── Section header ── */}
              {showSectionHeader && (
                <div
                  className="w-full flex items-center gap-3 select-none group/sec"
                  style={{ cursor: 'pointer', position: 'relative', minHeight: 42, padding: '0 2px' }}
                  onClick={() => { if (renamingSection !== section && !sectionMenu) toggle(key); }}>

                  <ChevronDown size={16} className="flex-none transition-transform duration-200"
                    style={{ color: 'rgba(255,255,255,0.4)', transform: isOpen ? 'rotate(0deg)' : 'rotate(-90deg)', flexShrink: 0 }} />

                  <div className="flex-none" style={{ width: 4, height: 23, background: 'var(--yellow)', borderRadius: 4, flexShrink: 0 }} />

                  {renamingSection === section ? (
                    <input
                      ref={renameRef}
                      value={renameDraft}
                      onChange={e => setRenameDraft(e.target.value)}
                      onKeyDown={e => {
                        if (e.key === 'Enter') { e.preventDefault(); commitRename(); }
                        if (e.key === 'Escape') setRenamingSection(null);
                      }}
                      onBlur={commitRename}
                      onClick={e => e.stopPropagation()}
                      dir="rtl"
                      className="flex-1 bg-transparent outline-none font-semibold text-right"
                      style={{ fontSize: 18, color: 'rgba(255,255,255,0.88)', borderBottom: '1px solid var(--yellow)', paddingBottom: 1 }}
                    />
                  ) : (
                    <span className="flex-1 text-right font-semibold"
                      style={{ fontSize: 18, color: 'rgba(255,255,255,0.88)', lineHeight: 1.4 }}>
                      {section}
                    </span>
                  )}

                  <span className="flex-none" style={{ fontSize: 15, color: 'rgba(255,255,255,0.3)' }}>
                    {completedCount} מתוך {items.length} הושלמו
                  </span>

                  {isAdmin && (
                    <div className={`flex-none transition-opacity ${sectionMenu === section ? 'opacity-100' : 'opacity-0 group-hover/sec:opacity-100'}`}
                      onClick={e => e.stopPropagation()}>
                      <button
                        onClick={e => { e.stopPropagation(); setSectionMenu(sectionMenu === section ? null : section); }}
                        className="w-6 h-6 rounded flex items-center justify-center text-xs hover:bg-white/10"
                        style={{ color: 'rgba(255,255,255,0.4)' }}>
                        ⋯
                      </button>
                      {sectionMenu === section && (
                        <div className="absolute left-0 top-full z-30 shadow-xl py-1"
                          style={{ borderRadius: 'var(--radius)', background: 'rgb(var(--bg-chrome))', border: '1px solid rgba(255,255,255,0.12)', minWidth: 160 }}>
                          <AdminMenuItem icon={<Pencil size={12} />} label="שנה שם" onClick={() => { setSectionMenu(null); setRenameDraft(section); setRenamingSection(section); }} />
                          {namedIdx > 0 && (
                            <AdminMenuItem icon={<ChevronUp size={12} />} label="הזז למעלה" onClick={() => { setSectionMenu(null); onMoveSection(section, -1); }} />
                          )}
                          {namedIdx < namedGroups.length - 1 && (
                            <AdminMenuItem icon={<ChevronDown size={12} />} label="הזז למטה" onClick={() => { setSectionMenu(null); onMoveSection(section, 1); }} />
                          )}
                          <div style={{ height: 1, background: 'rgba(255,255,255,0.08)', margin: '4px 0' }} />
                          <AdminMenuItem icon={<Trash2 size={12} />} label="מחק פרק" danger onClick={() => {
                          setSectionMenu(null);
                          // קטגוריה ריקה — מוסרת מ-state מקומי בלבד
                          if (items.length === 0) { onRemoveEmptySection?.(section); }
                          else { onDeleteSection(section); }
                        }} />
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}

              {/* ── Lessons ── */}
              <div style={{ display: 'grid', gridTemplateRows: isOpen ? '1fr' : '0fr', transition: 'grid-template-rows 0.28s ease', overflow: isOpen ? 'visible' : 'hidden' }}>
                <div style={{ minHeight: 0 }}>
                  {items.map((lesson, j) => (
                    <LessonRow
                      key={lesson.id}
                      lesson={lesson}
                      index={startIndex + j}
                      moduleKey={moduleKey}
                      completed={done.has(lesson.id)}
                      onToggle={onToggle}
                      isAdmin={isAdmin}
                      isDragging={activeLessonId === lesson.id}
                      onEdit={onEdit}
                      onDelete={onDelete}
                      onDuplicate={onDuplicate}
                      onMoveUp={j > 0 ? () => onMove(lesson.id, -1) : null}
                      onMoveDown={j < items.length - 1 ? () => onMove(lesson.id, 1) : null}
                      onRemove={lesson.section_title ? () => onRemove(lesson.id) : null}
                      onToggleDraft={() => onToggleDraft(lesson)}
                      onTitleSave={onTitleSave}
                    />
                  ))}
                  {/* אזור drop לקטגוריה ריקה */}
                  {items.length === 0 && isAdmin && (
                    <EmptySectionDropZone sectionName={section} />
                  )}
                  {isAdmin && (
                    <button
                      onClick={e => { e.stopPropagation(); onAddLesson(section); }}
                      className="w-full flex items-center gap-2 py-2 text-sm transition-opacity hover:opacity-70"
                      style={{ color: 'rgba(255,255,255,0.3)', paddingRight: 38 }}>
                      <Plus size={13} /> הוסף שיעור לפרק זה
                    </button>
                  )}
                </div>
              </div>
            </div>
          );
        })}

        {/* Add section */}
        {isAdmin && (
          <div className="mt-6">
            {addingSection ? (
              <div className="flex items-center gap-3 py-2"
                style={{ borderBottom: '1px solid rgba(255,255,255,0.08)' }}>
                <div className="flex-none" style={{ width: 4, height: 23, background: 'var(--yellow)', borderRadius: 4 }} />
                <input
                  ref={addRef}
                  value={newSectionName}
                  onChange={e => setNewSectionName(e.target.value)}
                  onKeyDown={e => {
                    if (e.key === 'Enter') { e.preventDefault(); commitAddSection(); }
                    if (e.key === 'Escape') { setAddingSection(false); setNewSectionName(''); }
                  }}
                  onBlur={commitAddSection}
                  placeholder="שם הפרק החדש..."
                  dir="rtl"
                  className="flex-1 bg-transparent outline-none font-semibold text-right"
                  style={{ fontSize: 18, color: 'rgba(255,255,255,0.75)' }}
                />
                <span className="text-xs" style={{ color: 'rgba(255,255,255,0.3)' }}>Enter לשמור · Esc לביטול</span>
              </div>
            ) : (
              <button
                onClick={() => setAddingSection(true)}
                className="flex items-center gap-2 py-2 px-3 text-sm rounded-lg transition-opacity hover:opacity-70"
                style={{ color: 'rgba(255,255,255,0.3)', border: '1px dashed rgba(255,255,255,0.1)', width: '100%' }}>
                <Plus size={13} /> הוסף קטגוריה / פרק חדש
              </button>
            )}
          </div>
        )}
      </div>
      </SortableContext>

    </DndContext>
  );
}

/* אזור drop לקטגוריה ריקה */
function EmptySectionDropZone({ sectionName }) {
  const { setNodeRef, isOver } = useDroppable({ id: `dropzone::${sectionName ?? ''}` });
  return (
    <div ref={setNodeRef} style={{
      minHeight: 56, borderRadius: 8, margin: '4px 0',
      border: `1.5px dashed ${isOver ? 'rgba(255,255,255,0.35)' : 'rgba(255,255,255,0.1)'}`,
      background: isOver ? 'rgba(255,255,255,0.04)' : 'transparent',
      display: 'flex', alignItems: 'center', justifyContent: 'center',
      transition: 'all 0.15s',
    }}>
      <span style={{ fontSize: 13, color: isOver ? 'rgba(255,255,255,0.5)' : 'rgba(255,255,255,0.2)' }}>
        {isOver ? 'שחרר כאן' : 'גרור שיעורים לכאן'}
      </span>
    </div>
  );
}

function LessonRow({ lesson, index, moduleKey, completed, onToggle, isAdmin, isDragging, onEdit, onDelete, onDuplicate, onMoveUp, onMoveDown, onRemove, onToggleDraft, onTitleSave }) {
  const navigate       = useNavigate();
  const duration       = lesson.duration_text || null;
  const [menuOpen,     setMenuOpen]     = useState(false);
  const [editingTitle, setEditingTitle] = useState(false);
  const [titleDraft,   setTitleDraft]   = useState(lesson.title);
  const titleInputRef  = useRef(null);

  const { attributes, listeners, setNodeRef, transform, transition } = useSortable({ id: lesson.id, disabled: !isAdmin || editingTitle });

  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.25 : 1,
    cursor: isAdmin && !editingTitle ? (isDragging ? 'grabbing' : 'grab') : (editingTitle ? 'default' : 'pointer'),
  };

  useEffect(() => {
    if (editingTitle && titleInputRef.current) {
      titleInputRef.current.focus();
      titleInputRef.current.select();
    }
  }, [editingTitle]);

  async function saveTitle() {
    const trimmed = titleDraft.trim();
    if (trimmed && trimmed !== lesson.title) {
      const { error } = await supabase.from('training_lessons').update({ title: trimmed }).eq('id', lesson.id);
      if (!error) onTitleSave(lesson.id, trimmed);
    }
    setEditingTitle(false);
  }

  return (
    <div
      ref={setNodeRef}
      {...(isAdmin && !editingTitle ? { ...attributes, ...listeners } : {})}
      style={{ ...style, minHeight: 52, padding: '0 38px 0 18px', borderRadius: 8, gap: 14, touchAction: 'none' }}
      className="w-full flex items-center group transition-colors duration-150 hover:bg-white/[0.04]"
      onClick={e => { if (!isDragging && !editingTitle) navigate(`/training/${moduleKey}/${lesson.id}`); }}>

      {/* Completion toggle */}
      <button className="flex-none flex items-center justify-center transition-all"
        style={{ flexShrink: 0 }}
        onClick={e => { e.stopPropagation(); onToggle(lesson.id, e); }}
        aria-label={completed ? 'בטל השלמה' : 'סמן כהושלם'}>
        {completed
          ? <CheckCircle2 size={21} style={{ color: 'var(--st-good)', strokeWidth: 2 }} />
          : <div style={{ width: 21, height: 21, borderRadius: '50%', border: '2px solid rgba(255,255,255,0.25)' }} />
        }
      </button>

      {/* Grip icon — visual cue only (admin) */}
      {isAdmin && (
        <span
          className="flex-none opacity-0 group-hover:opacity-100 transition-opacity"
          style={{ color: 'rgba(255,255,255,0.3)', flexShrink: 0 }}>
          <GripVertical size={15} />
        </span>
      )}

      {/* Title */}
      {editingTitle ? (
        <input
          ref={titleInputRef}
          value={titleDraft}
          onChange={e => setTitleDraft(e.target.value)}
          onKeyDown={e => {
            if (e.key === 'Enter') { e.preventDefault(); saveTitle(); }
            if (e.key === 'Escape') { setEditingTitle(false); setTitleDraft(lesson.title); }
          }}
          onBlur={saveTitle}
          onClick={e => e.stopPropagation()}
          dir="rtl"
          className="flex-1 bg-transparent outline-none"
          style={{ fontSize: 16, fontWeight: 400, color: 'rgba(255,255,255,0.88)', borderBottom: '1px solid var(--yellow)', paddingBottom: 1 }}
        />
      ) : (
        <span className="flex-1 leading-snug flex items-center gap-2"
          style={{ fontSize: 16, fontWeight: 400, color: completed ? 'rgba(255,255,255,0.4)' : (lesson.is_draft ? 'rgba(255,255,255,0.5)' : 'rgba(255,255,255,0.88)') }}>
          {stripLeadingNumber(lesson.title)}
          {isAdmin && lesson.is_draft && (
            <span style={{ fontSize: 11, fontWeight: 700, padding: '1px 7px', borderRadius: 8, background: 'rgba(253,211,36,0.15)', color: 'var(--yellow)', border: '1px solid rgba(253,211,36,0.3)', flexShrink: 0 }}>
              טיוטה
            </span>
          )}
        </span>
      )}

      {/* Duration */}
      {duration && !editingTitle && (
        <span className="flex-none" style={{ fontSize: 14, color: 'rgba(255,255,255,0.3)', fontVariantNumeric: 'tabular-nums', flexShrink: 0 }}>
          {duration}
        </span>
      )}

      {/* Admin menu */}
      {isAdmin && (
        <div className="flex-none opacity-0 group-hover:opacity-100 transition-opacity relative" onClick={e => e.stopPropagation()}>
          <button onClick={() => setMenuOpen(o => !o)}
            className="w-6 h-6 rounded flex items-center justify-center text-xs hover:bg-white/10"
            style={{ color: 'rgba(255,255,255,0.4)' }}>
            ⋯
          </button>
          {menuOpen && (
            <div className="absolute left-0 top-full z-30 shadow-xl py-1"
              style={{ borderRadius: 'var(--radius)', background: 'rgb(var(--bg-chrome))', border: '1px solid rgba(255,255,255,0.12)', minWidth: 160 }}>
              <AdminMenuItem icon={<Pencil size={12} />} label="ערוך כותרת" onClick={() => { setMenuOpen(false); setTitleDraft(lesson.title); setEditingTitle(true); }} />
              <AdminMenuItem icon={<Pencil size={12} />} label="ערוך שיעור" onClick={() => { setMenuOpen(false); onEdit(lesson); }} />
              <AdminMenuItem icon={<Copy size={12} />} label="שכפל" onClick={() => { setMenuOpen(false); onDuplicate(lesson); }} />
              {onMoveUp   && <AdminMenuItem icon={<ChevronUp size={12} />}   label="העבר למעלה" onClick={() => { setMenuOpen(false); onMoveUp(); }} />}
              {onMoveDown && <AdminMenuItem icon={<ChevronDown size={12} />} label="העבר למטה"  onClick={() => { setMenuOpen(false); onMoveDown(); }} />}
              <div style={{ height: 1, background: 'rgba(255,255,255,0.08)', margin: '4px 0' }} />
              <AdminMenuItem
                icon={lesson.is_draft ? <Eye size={12} /> : <EyeOff size={12} />}
                label={lesson.is_draft ? 'פרסם שיעור' : 'שמור כטיוטה'}
                onClick={() => { setMenuOpen(false); onToggleDraft(); }}
              />
              {onRemove && (
                <>
                  <div style={{ height: 1, background: 'rgba(255,255,255,0.08)', margin: '4px 0' }} />
                  <AdminMenuItem icon={<Unlink size={12} />} label="הסר מהפרק" onClick={() => { setMenuOpen(false); onRemove(); }} />
                </>
              )}
              <div style={{ height: 1, background: 'rgba(255,255,255,0.08)', margin: '4px 0' }} />
              <AdminMenuItem icon={<Trash2 size={12} />} label="מחק לצמיתות" danger onClick={() => { setMenuOpen(false); onDelete(lesson.id); }} />
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function AdminMenuItem({ icon, label, danger, onClick }) {
  return (
    <button onClick={onClick}
      className="w-full flex items-center gap-2 px-3 py-1.5 text-sm text-right transition-colors hover:bg-white/5"
      style={{ color: danger ? 'var(--st-bad)' : 'rgba(255,255,255,0.75)' }}>
      <span className="flex-none">{icon}</span>
      {label}
    </button>
  );
}

/* ── POSI Bar ── */
const POSI_SUB_TEXT = 'מלאו את הטופס הזה ברגע שאתם מוכנים לעבור לשלב הבא';

const POSI_STATES = {
  null:      { icon: Shield,        color: 'var(--yellow)', bg: 'rgba(253,211,36,0.08)',   border: 'rgba(253,211,36,0.25)',   statusLabel: null },
  draft:     { icon: Shield,        color: 'var(--yellow)', bg: 'rgba(253,211,36,0.08)',   border: 'rgba(253,211,36,0.25)',   statusLabel: 'יש טיוטה שמורה' },
  submitted: { icon: Clock,         color: '#60a5fa', bg: 'rgba(96,165,250,0.08)',  border: 'rgba(96,165,250,0.25)',  statusLabel: 'ממתין לאישור' },
  approved:  { icon: CheckCircle2,  color: 'var(--st-good)', bg: 'rgba(74,222,128,0.08)',  border: 'rgba(74,222,128,0.25)',  statusLabel: 'אושר ✓' },
  rejected:  { icon: AlertTriangle, color: 'var(--st-bad)', bg: 'rgba(239,79,64,0.08)', border: 'rgba(239,79,64,0.25)', statusLabel: 'הוחזר לתיקון' },
};

function POSIBar({ submission, isAdmin, onClick }) {
  const status = submission?.status ?? null;
  const cfg    = POSI_STATES[status] ?? POSI_STATES[null];
  const Icon   = cfg.icon;

  return (
    <button onClick={onClick}
      style={{
        marginTop: 24, width: '100%', boxSizing: 'border-box',
        display: 'flex', alignItems: 'center', gap: 16,
        padding: '18px 24px', borderRadius: 8, cursor: 'pointer',
        background: cfg.bg, border: `1px solid ${cfg.border}`,
        textAlign: 'right', direction: 'rtl',
      }}>
      <Icon size={26} style={{ color: cfg.color, flexShrink: 0 }} />
      <div style={{ flex: 1, textAlign: 'right' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <span style={{ fontSize: 16, fontWeight: 800, color: 'white', lineHeight: 1.3 }}>
            הוכחות יכולות — Check Flight
          </span>
          {cfg.statusLabel && !isAdmin && (
            <span style={{ fontSize: 11, fontWeight: 700, padding: '2px 8px', borderRadius: 8, background: `${cfg.color}22`, color: cfg.color, border: `1px solid ${cfg.color}44` }}>
              {cfg.statusLabel}
            </span>
          )}
          {isAdmin && (
            <span style={{ fontSize: 11, fontWeight: 700, padding: '2px 8px', borderRadius: 8, background: 'rgba(253,211,36,0.15)', color: 'var(--yellow)', border: '1px solid rgba(253,211,36,0.3)' }}>
              ערוך שאלון
            </span>
          )}
        </div>
        <div style={{ fontSize: 13, color: 'rgba(255,255,255,0.5)', marginTop: 3 }}>{POSI_SUB_TEXT}</div>
      </div>
      <ChevronLeft size={16} style={{ color: 'rgba(255,255,255,0.3)', flexShrink: 0 }} />
    </button>
  );
}
