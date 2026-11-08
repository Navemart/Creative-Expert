import { useState, useEffect } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { useUser } from '@clerk/clerk-react';
import { useIsAdmin } from '../hooks/useIsAdmin.js';
import { supabase } from '../lib/supabase.js';
import { ChevronRight, ChevronDown, CheckCircle2, Loader, Plus, Pencil, Trash2, ChevronUp, GripVertical, Copy, MoveRight } from 'lucide-react';

const SECTION_NUMS = ['1️⃣','2️⃣','3️⃣','4️⃣','5️⃣','6️⃣','7️⃣','8️⃣','9️⃣'];

function stripLeadingNumber(title) {
  return title.replace(/^\(Draft\)\s*/i, '(Draft) ').replace(/^[\d]+\.\s+/, '');
}

export default function TrainingModule() {
  const { moduleKey } = useParams();
  const navigate      = useNavigate();
  const { user }      = useUser();
  const isAdmin       = useIsAdmin();
  const [module,  setModule]  = useState(null);
  const [lessons, setLessons] = useState([]);
  const [done,    setDone]    = useState(new Set());
  const [loading, setLoading] = useState(true);
  const [editModal, setEditModal] = useState(null); // { lesson } | null
  const [addLessonSection, setAddLessonSection] = useState(null); // section title | null

  useEffect(() => {
    async function load() {
      const [{ data: mod }, { data: less }] = await Promise.all([
        supabase.from('training_modules').select('*').eq('key', moduleKey).single(),
        supabase.from('training_lessons').select('*').eq('module_key', moduleKey).order('sort_order'),
      ]);
      setModule(mod);
      const list = less || [];
      setLessons(list);

      if (user?.id && list.length) {
        const { data: comps } = await supabase
          .from('lesson_completions').select('lesson_id')
          .eq('user_id', user.id).in('lesson_id', list.map(l => l.id));
        setDone(new Set((comps || []).map(c => c.lesson_id)));
      }
      setLoading(false);
    }
    load();
  }, [moduleKey, user?.id]);

  async function toggleDone(lessonId, e) {
    e.stopPropagation();
    if (!user?.id) return;
    const wasDone = done.has(lessonId);
    setDone(prev => {
      const next = new Set(prev);
      wasDone ? next.delete(lessonId) : next.add(lessonId);
      return next;
    });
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

  async function deleteLesson(id) {
    if (!window.confirm('למחוק את השיעור לצמיתות?')) return;
    await supabase.from('training_lessons').delete().eq('id', id);
    await reloadLessons();
  }

  async function duplicateLesson(lesson) {
    const copy = {
      module_key: lesson.module_key,
      title: `(עותק) ${lesson.title}`,
      section_title: lesson.section_title,
      sort_order: lesson.sort_order + 0.5,
      loom_url: lesson.loom_url,
      content_md: lesson.content_md,
    };
    await supabase.from('training_lessons').insert(copy);
    await reloadLessons();
  }

  async function moveLesson(id, dir) {
    const list = [...lessons];
    const idx  = list.findIndex(l => l.id === id);
    const swap = idx + dir;
    if (swap < 0 || swap >= list.length) return;
    const aOrd = list[idx].sort_order;
    const bOrd = list[swap].sort_order;
    await supabase.from('training_lessons').update({ sort_order: bOrd }).eq('id', id);
    await supabase.from('training_lessons').update({ sort_order: aOrd }).eq('id', list[swap].id);
    await reloadLessons();
  }

  async function addLesson(sectionTitle) {
    const sectionLessons = lessons.filter(l => (l.section_title || null) === sectionTitle);
    const maxOrder = sectionLessons.length ? Math.max(...sectionLessons.map(l => l.sort_order)) : 0;
    const { data } = await supabase.from('training_lessons')
      .insert({ module_key: moduleKey, title: 'שיעור חדש', section_title: sectionTitle, sort_order: maxOrder + 1 })
      .select().single();
    await reloadLessons();
    if (data) setEditModal({ lesson: data });
  }

  if (loading) return (
    <div className="flex items-center justify-center py-20">
      <Loader size={28} className="animate-spin" style={{ color: 'rgba(255,255,255,0.3)' }} />
    </div>
  );

  if (!module) return (
    <div className="text-center py-20" style={{ color: 'rgba(255,255,255,0.4)' }}>מודול לא נמצא</div>
  );

  const pct = lessons.length > 0 ? Math.round((done.size / lessons.length) * 100) : 0;

  return (
    <div className="w-full" dir="rtl">

      {/* Breadcrumb */}
      <button onClick={() => navigate('/content-library')}
        className="flex items-center gap-1.5 text-sm mb-5 transition-opacity hover:opacity-70"
        style={{ color: 'rgba(255,255,255,0.35)' }}>
        <ChevronRight size={15} className="rotate-180" />
        ספריית תכנים
      </button>

      {/* Module header */}
      <div className="flex items-start justify-between gap-6 mb-3">
        <h1 className="text-[28px] font-black text-white leading-tight tracking-tight"
          style={{ textShadow: '0 0 40px rgba(var(--accent),0.35)' }}>
          {module.title}
        </h1>
        <div className="flex-none text-left pt-1" style={{ minWidth: 90 }}>
          <div className="text-3xl font-black leading-none" style={{ color: 'rgb(var(--accent))' }}>{pct}%</div>
          <div className="text-xs mt-1" style={{ color: 'rgba(255,255,255,0.35)' }}>
            {done.size} מתוך {lessons.length} הושלמו
          </div>
        </div>
      </div>

      {/* Progress bar */}
      <div className="h-1.5 rounded-full overflow-hidden mb-7" style={{ background: 'rgba(255,255,255,0.08)' }}>
        <div className="h-full rounded-full transition-all duration-500"
          style={{ width: `${pct}%`, background: 'rgb(var(--accent))' }} />
      </div>

      {/* Lesson rows — grouped by section */}
      <SectionList
        lessons={lessons} done={done} moduleKey={moduleKey} onToggle={toggleDone}
        isAdmin={isAdmin}
        onEdit={lesson => setEditModal({ lesson })}
        onDelete={deleteLesson}
        onDuplicate={duplicateLesson}
        onMove={moveLesson}
        onAddLesson={addLesson}
      />

      {/* Admin: edit lesson modal */}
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
          className="w-full rounded-lg px-3 py-2 text-sm text-white outline-none resize-none"
          style={{ background: 'rgba(255,255,255,0.07)', border: '1px solid rgba(255,255,255,0.12)' }} />
      ) : (
        <input value={draft[key]} onChange={e => setDraft(d => ({ ...d, [key]: e.target.value }))}
          placeholder={placeholder} dir={ltr ? 'ltr' : 'rtl'}
          className="w-full rounded-lg px-3 py-2 text-sm text-white outline-none"
          style={{ background: 'rgba(255,255,255,0.07)', border: '1px solid rgba(255,255,255,0.12)' }} />
      )}
    </div>
  );

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4"
      style={{ background: 'rgba(0,0,0,0.65)' }}
      onClick={e => e.target === e.currentTarget && onClose()}>
      <div className="w-full max-w-lg rounded-2xl p-6 space-y-4" dir="rtl"
        style={{ background: 'rgb(var(--bg-surface))', border: '1px solid rgba(255,255,255,0.12)', maxHeight: '90vh', overflowY: 'auto' }}>
        <div className="flex items-center justify-between mb-2">
          <h2 className="text-lg font-bold text-white">עריכת שיעור</h2>
          <button onClick={onClose} className="text-sm" style={{ color: 'rgba(255,255,255,0.4)' }}>✕</button>
        </div>
        {field('title', 'שם השיעור', 'שם השיעור')}
        <div>
          <label className="text-xs mb-1 block" style={{ color: 'rgba(255,255,255,0.4)' }}>פרק / קטגוריה</label>
          <input value={draft.section_title}
            onChange={e => setDraft(d => ({ ...d, section_title: e.target.value }))}
            list="sections-list" placeholder="שם הפרק (אופציונלי)"
            className="w-full rounded-lg px-3 py-2 text-sm text-white outline-none"
            style={{ background: 'rgba(255,255,255,0.07)', border: '1px solid rgba(255,255,255,0.12)' }} />
          <datalist id="sections-list">
            {sections.map(s => <option key={s} value={s} />)}
          </datalist>
        </div>
        {field('loom_url', 'Loom URL', 'https://www.loom.com/share/...', false, true)}
        {field('duration_text', 'משך הסרטון', '06:31', false, true)}
        {field('transcript', 'תמלול', 'הכנס תמלול כאן...', true)}
        <div className="flex gap-2 pt-2">
          <button onClick={save} disabled={saving}
            className="flex items-center gap-1.5 rounded-xl px-4 py-2 text-sm font-semibold disabled:opacity-50"
            style={{ background: 'rgb(var(--accent))', color: 'rgb(var(--accent-foreground))' }}>
            {saving ? <Loader size={13} className="animate-spin" /> : <></>} שמור שינויים
          </button>
          <button onClick={onClose} className="rounded-xl px-4 py-2 text-sm"
            style={{ color: 'rgba(255,255,255,0.4)' }}>ביטול</button>
        </div>
      </div>
    </div>
  );
}

function groupBySections(lessons) {
  const groups = [];
  let current = null;
  let globalIdx = 0;

  for (const lesson of lessons) {
    const sec = lesson.section_title || null;
    if (!current || current.section !== sec) {
      current = { section: sec, items: [], startIndex: globalIdx };
      groups.push(current);
    }
    current.items.push(lesson);
    globalIdx++;
  }
  return groups;
}

function SectionList({ lessons, done, moduleKey, onToggle, isAdmin, onEdit, onDelete, onDuplicate, onMove, onAddLesson }) {
  const groups = groupBySections(lessons);
  let sectionCounter = 0;
  const groupsWithNum = groups.map(g => ({
    ...g,
    sectionNum: g.section ? SECTION_NUMS[sectionCounter++] : null,
  }));

  const [open, setOpen] = useState(() => {
    const o = {};
    groupsWithNum.forEach(g => { o[g.section || '__none__'] = true; });
    return o;
  });

  const toggle = key => setOpen(prev => ({ ...prev, [key]: !prev[key] }));

  return (
    <div>
      {groupsWithNum.map(({ section, items, startIndex, sectionNum }) => {
        const key = section || '__none__';
        const isOpen = open[key];
        const completedCount = items.filter(l => done.has(l.id)).length;

        return (
          <div key={key} className="mb-1">
            {section ? (
              <div
                onClick={() => toggle(key)}
                className="w-full flex items-center gap-3 px-3 py-3 rounded-lg mt-4 select-none"
                style={{ background: 'rgba(255,255,255,0.05)', cursor: 'pointer' }}>
                {/* Yellow vertical bar */}
                <div className="flex-none rounded-full"
                  style={{ width: 3, height: 20, background: 'rgb(var(--accent))', borderRadius: 2 }} />
                {/* Emoji number */}
                <span className="flex-none text-base leading-none">{sectionNum}</span>
                {/* Title */}
                <span className="flex-1 text-right font-bold"
                  style={{ fontSize: 17, color: 'rgba(255,255,255,0.88)', lineHeight: 1.4 }}>
                  {section}
                </span>
                {/* Completion count */}
                <span className="flex-none text-xs" style={{ color: 'rgba(255,255,255,0.3)' }}>
                  {completedCount} מתוך {items.length} הושלמו
                </span>
                {/* Chevron */}
                <ChevronDown size={15} className="flex-none transition-transform duration-200"
                  style={{ color: 'rgba(255,255,255,0.4)', transform: isOpen ? 'rotate(0deg)' : 'rotate(-90deg)' }} />
              </div>
            ) : null}

            <div style={{ display: 'grid', gridTemplateRows: isOpen ? '1fr' : '0fr', transition: 'grid-template-rows 0.28s ease' }}>
              <div style={{ overflow: 'hidden' }}>
                {items.map((lesson, j) => (
                  <LessonRow
                    key={lesson.id}
                    lesson={lesson}
                    index={startIndex + j}
                    moduleKey={moduleKey}
                    completed={done.has(lesson.id)}
                    onToggle={onToggle}
                    isAdmin={isAdmin}
                    onEdit={onEdit}
                    onDelete={onDelete}
                    onDuplicate={onDuplicate}
                    onMoveUp={j > 0 ? () => onMove(lesson.id, -1) : null}
                    onMoveDown={j < items.length - 1 ? () => onMove(lesson.id, 1) : null}
                  />
                ))}
                {isAdmin && (
                  <button
                    onClick={e => { e.stopPropagation(); onAddLesson(section); }}
                    className="w-full flex items-center gap-2 py-2 px-4 text-sm transition-opacity hover:opacity-70"
                    style={{ color: 'rgba(255,255,255,0.3)' }}>
                    <Plus size={13} /> הוסף שיעור לפרק זה
                  </button>
                )}
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}

function LessonRow({ lesson, index, moduleKey, completed, onToggle, isAdmin, onEdit, onDelete, onDuplicate, onMoveUp, onMoveDown }) {
  const navigate = useNavigate();
  const duration = lesson.duration_text || null;
  const [menuOpen, setMenuOpen] = useState(false);

  return (
    <div
      className="w-full flex items-center gap-3 text-right group transition-colors relative"
      style={{ borderBottom: '1px solid rgba(255,255,255,0.05)', minHeight: 44, padding: '0 12px', cursor: 'pointer' }}
      onClick={() => navigate(`/training/${moduleKey}/${lesson.id}`)}>

      {/* Completion toggle */}
      <button className="flex-none w-5 h-5 flex items-center justify-center transition-all" style={{ flexShrink: 0 }}
        onClick={e => onToggle(lesson.id, e)}
        aria-label={completed ? 'בטל השלמה' : 'סמן כהושלם'}>
        {completed
          ? <CheckCircle2 size={18} style={{ color: '#4ade80' }} />
          : <div className="w-4 h-4 rounded-full border" style={{ borderColor: 'rgba(255,255,255,0.2)' }} />
        }
      </button>

      {/* Number */}
      <span className="flex-none text-xs font-mono w-5 text-center"
        style={{ color: 'rgba(255,255,255,0.18)', flexShrink: 0 }}>
        {String(index + 1).padStart(2, '0')}
      </span>

      {/* Title */}
      <span className="flex-1 font-medium leading-snug group-hover:opacity-70 transition-opacity"
        style={{ fontSize: 14, color: completed ? 'rgba(255,255,255,0.4)' : 'rgba(255,255,255,0.88)' }}>
        {stripLeadingNumber(lesson.title)}
      </span>

      {/* Duration */}
      {duration && (
        <span className="flex-none text-xs"
          style={{ color: 'rgba(255,255,255,0.28)', fontVariantNumeric: 'tabular-nums', flexShrink: 0 }}>
          {duration}
        </span>
      )}

      {/* Admin actions menu */}
      {isAdmin && (
        <div className="flex-none opacity-0 group-hover:opacity-100 transition-opacity" onClick={e => e.stopPropagation()}>
          <button onClick={() => setMenuOpen(o => !o)}
            className="w-6 h-6 rounded flex items-center justify-center text-xs hover:bg-white/10"
            style={{ color: 'rgba(255,255,255,0.4)' }}>
            ⋯
          </button>
          {menuOpen && (
            <div className="absolute left-0 top-full z-30 rounded-xl shadow-xl py-1"
              style={{ background: 'rgb(var(--bg-chrome))', border: '1px solid rgba(255,255,255,0.12)', minWidth: 150 }}>
              <AdminMenuItem icon={<Pencil size={12} />} label="ערוך שיעור" onClick={() => { setMenuOpen(false); onEdit(lesson); }} />
              <AdminMenuItem icon={<Copy size={12} />} label="שכפל" onClick={() => { setMenuOpen(false); onDuplicate(lesson); }} />
              {onMoveUp && <AdminMenuItem icon={<ChevronUp size={12} />} label="העבר למעלה" onClick={() => { setMenuOpen(false); onMoveUp(); }} />}
              {onMoveDown && <AdminMenuItem icon={<ChevronDown size={12} />} label="העבר למטה" onClick={() => { setMenuOpen(false); onMoveDown(); }} />}
              <div style={{ height: 1, background: 'rgba(255,255,255,0.08)', margin: '4px 0' }} />
              <AdminMenuItem icon={<Trash2 size={12} />} label="מחק שיעור" danger onClick={() => { setMenuOpen(false); onDelete(lesson.id); }} />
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
      style={{ color: danger ? '#f87171' : 'rgba(255,255,255,0.75)' }}>
      <span className="flex-none">{icon}</span>
      {label}
    </button>
  );
}
