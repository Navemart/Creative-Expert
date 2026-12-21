import { useState, useEffect, useRef, useCallback } from 'react';
import DOMPurify from 'dompurify';
import { useParams, useNavigate } from 'react-router-dom';
import { useUser, useAuth } from '@clerk/clerk-react';
import { useIsAdmin } from '../hooks/useIsAdmin.js';
import { supabase } from '../lib/supabase.js';
import {
  ChevronRight, ExternalLink, Pencil, Check, X, Plus,
  Loader, CheckCircle2, Play, Circle, FileText, StickyNote,
  AlignLeft, AlignCenter, AlignRight, ImagePlus, List, ListOrdered, Save,
  File, Link as LinkIcon, Clock, Globe, Paperclip, ChevronDown,
} from 'lucide-react';

function extractVideoEmbed(url) {
  if (!url) return null;
  // Loom
  const loom = url.match(/loom\.com\/(?:share|embed)\/([a-f0-9]+)/i);
  if (loom) return `https://www.loom.com/embed/${loom[1]}?hide_owner=true&hide_share=true`;
  // YouTube
  const yt1 = url.match(/(?:youtube\.com\/watch\?v=|youtu\.be\/)([A-Za-z0-9_-]{11})/);
  if (yt1) return `https://www.youtube.com/embed/${yt1[1]}`;
  // YouTube shorts
  const yt2 = url.match(/youtube\.com\/shorts\/([A-Za-z0-9_-]{11})/);
  if (yt2) return `https://www.youtube.com/embed/${yt2[1]}`;
  // Vimeo
  const vim = url.match(/vimeo\.com\/(\d+)/);
  if (vim) return `https://player.vimeo.com/video/${vim[1]}`;
  // Already an embed URL or unknown — return as-is
  if (/^https?:\/\//.test(url)) return url;
  return null;
}

function renderContent(str) {
  if (!str) return '';
  if (/^</.test(str.trim())) return DOMPurify.sanitize(str);
  return str
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    .replace(/\*(.+?)\*/g, '<em>$1</em>')
    .replace(/^## (.+)$/gm, '<h2 style="font-size:1rem;font-weight:700;color:white;margin:1rem 0 0.25rem">$1</h2>')
    .replace(/^- (.+)$/gm, '<li style="margin-right:1rem">$1</li>')
    .replace(/\n/g, '<br/>');
}

function stripNum(title) {
  return title.replace(/^[\d]+\.\s+/, '');
}

const QUICK_EMOJIS = ['✅','⭐','💡','🔥','📌','📝','🎯','💎','🚀','👉','⚡','✨','📋','🔑','💪','🎁','📚','🛠️','🧲','🙋'];

function getFileIcon(kind, size = 14) {
  if (kind === 'link') return <Globe size={size} />;
  if (kind === 'pdf')  return <FileText size={size} />;
  return <Paperclip size={size} />;
}

function getKindStyle(kind) {
  if (kind === 'link') return { bg: 'rgba(99,102,241,0.15)', color: 'var(--gray)' };   // סגול
  if (kind === 'pdf')  return { bg: 'rgba(239,79,64,0.15)',  color: 'var(--st-bad)' };   // אדום
  return                      { bg: 'rgba(99,204,89,0.12)',  color: 'var(--st-good)' };   // ירוק
}

function getKindLabel(kind) {
  if (kind === 'link') return 'קישור';
  if (kind === 'pdf')  return 'PDF';
  return 'קובץ';
}

function RichToolbar({ editorRef, activeImgWrapperRef, onSave, saving }) {
  const [emojiOpen, setEmojiOpen] = useState(false);
  const [hasImg, setHasImg]       = useState(false);
  const fileInputRef              = useRef(null);

  useEffect(() => {
    // Use MutationObserver to detect image wrapper selection changes
    const editorEl = editorRef?.current;
    if (!editorEl) return;
    const observer = new MutationObserver(() => {
      setHasImg(!!activeImgWrapperRef.current);
    });
    observer.observe(editorEl, { childList: true, subtree: true, attributes: true });
    return () => observer.disconnect();
  }, [activeImgWrapperRef, editorRef]);

  function exec(cmd, val = null) {
    editorRef.current?.focus();
    document.execCommand(cmd, false, val);
  }

  function align(cmd) {
    const justify = cmd === 'justifyRight' ? 'flex-start' : cmd === 'justifyLeft' ? 'flex-end' : 'center';
    if (activeImgWrapperRef.current) {
      activeImgWrapperRef.current.style.justifyContent = justify;
    } else {
      editorRef.current?.focus();
      document.execCommand(cmd, false, null);
    }
  }

  function resizeImg(pct) {
    const wrapper = activeImgWrapperRef.current;
    if (!wrapper) return;
    const img = wrapper.querySelector('img');
    if (!img) return;
    img.style.width    = `${pct}%`;
    img.style.maxWidth = `${pct}%`;
    img.style.maxHeight = '';
  }

  function insertEmoji(e) {
    editorRef.current?.focus();
    document.execCommand('insertText', false, e);
    setEmojiOpen(false);
  }

  function onFileChange(ev) {
    const file = ev.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      editorRef.current?.focus();
      const html = `<div style="display:flex;align-items:center;justify-content:center;" contenteditable="false">` +
        `<img src="${reader.result}" style="max-width:100%;border-radius:8px;" /></div><p><br></p>`;
      document.execCommand('insertHTML', false, html);
    };
    reader.readAsDataURL(file);
    ev.target.value = '';
  }

  const sep = <div className="w-px h-4 mx-0.5 flex-none" style={{ background: 'rgba(255,255,255,0.1)' }} />;
  const btn = (onMD, children, title) => (
    <button title={title} onMouseDown={e => { e.preventDefault(); onMD(); }}
      className="w-7 h-7 flex items-center justify-center transition-colors hover:bg-white/10 flex-none"
      style={{ borderRadius: 'var(--radius)', color: 'rgba(255,255,255,0.65)' }}>
      {children}
    </button>
  );

  return (
    <div className="flex items-center flex-wrap gap-0.5 px-2 py-1.5 flex-none"
      style={{ borderBottom: '1px solid rgba(255,255,255,0.07)', background: 'rgba(15,15,25,0.97)' }}>
      {btn(() => exec('bold'),   <span className="text-sm" style={{ fontWeight: 700 }}>B</span>,  'מודגש')}
      {btn(() => exec('italic'), <span className="italic text-sm">I</span>,     'נטוי')}
      {sep}
      {btn(() => exec('formatBlock', '<h3>'), <span className="text-xs" style={{ fontWeight: 900 }}>H3</span>, 'כותרת')}
      {btn(() => exec('formatBlock', '<p>'),  <span className="text-xs">¶</span>,              'פסקה רגילה')}
      {sep}
      {btn(() => exec('insertUnorderedList'), <List size={14} />,        'רשימה')}
      {btn(() => exec('insertOrderedList'),   <ListOrdered size={14} />, 'מספור')}
      {sep}
      {btn(() => align('justifyRight'),  <AlignRight size={13} />,  'ימין')}
      {btn(() => align('justifyCenter'), <AlignCenter size={13} />, 'מרכז')}
      {btn(() => align('justifyLeft'),   <AlignLeft size={13} />,   'שמאל')}
      {hasImg && (<>
        {sep}
        {[['S',25],['M',50],['L',75],['⬜',100]].map(([label, pct]) => (
          <button key={pct} title={`${pct}%`}
            onMouseDown={e => { e.preventDefault(); resizeImg(pct); }}
            className="h-7 px-1.5 text-xs transition-colors hover:bg-white/10 flex-none"
            style={{ borderRadius: 'var(--radius)', fontWeight: 700, color: 'rgba(255,255,255,0.65)', minWidth: 22 }}>
            {label}
          </button>
        ))}
      </>)}
      {sep}
      <input ref={fileInputRef} type="file" accept="image/*" className="hidden" onChange={onFileChange} />
      {btn(() => fileInputRef.current?.click(), <ImagePlus size={14} />, 'הוסף תמונה')}
      <div className="relative flex-none">
        <button onClick={() => setEmojiOpen(o => !o)}
          className="w-7 h-7 flex items-center justify-center text-base transition-colors hover:bg-white/10"
          style={{ borderRadius: 'var(--radius)' }}>😊</button>
        {emojiOpen && (
          <div className="absolute top-full mt-1 z-50 p-2 grid gap-1"
            style={{ borderRadius: 'var(--radius)', gridTemplateColumns: 'repeat(5,1fr)', background: 'rgba(25,25,35,0.98)', border: '1px solid rgba(255,255,255,0.12)', left: 0, minWidth: 160 }}>
            {QUICK_EMOJIS.map(e => (
              <button key={e} onMouseDown={ev => { ev.preventDefault(); insertEmoji(e); }}
                className="w-7 h-7 flex items-center justify-center text-base hover:bg-white/10 transition-colors"
              style={{ borderRadius: 'var(--radius)' }}>{e}</button>
            ))}
          </div>
        )}
      </div>
      <div className="flex-1" />
      <button onClick={onSave} disabled={saving}
        className="flex items-center gap-1.5 px-2.5 py-1 text-xs transition-opacity hover:opacity-80 disabled:opacity-50 flex-none"
        style={{ borderRadius: 'var(--radius)', fontWeight: 600, background: 'rgba(99,204,89,0.15)', border: '1px solid rgba(99,204,89,0.3)', color: 'var(--st-good)' }}>
        {saving ? <Loader size={11} className="animate-spin" /> : <Save size={11} />} שמור
      </button>
    </div>
  );
}

/* ── Personal notes with autosave ── */
function NotesPanel({ lessonId, userId }) {
  const [text, setText]     = useState('');
  const [status, setStatus] = useState(''); // '' | 'saving' | 'saved' | 'error'
  const timerRef            = useRef(null);
  const loadedRef           = useRef(false);

  useEffect(() => {
    if (!userId || !lessonId) return;
    loadedRef.current = false;
    supabase.from('lesson_notes')
      .select('body')
      .eq('user_id', userId).eq('lesson_id', lessonId)
      .maybeSingle()
      .then(({ data, error }) => {
        if (!error) setText(data?.body || '');
        loadedRef.current = true;
      });
  }, [lessonId, userId]);

  const save = useCallback(async (val) => {
    if (!userId || !lessonId) return;
    setStatus('saving');
    const { error } = await supabase.from('lesson_notes')
      .upsert({ user_id: userId, lesson_id: lessonId, body: val, updated_at: new Date().toISOString() }, { onConflict: 'user_id,lesson_id' });
    setStatus(error ? 'error' : 'saved');
    if (!error) setTimeout(() => setStatus(''), 2000);
  }, [userId, lessonId]);

  function onChange(e) {
    const val = e.target.value;
    setText(val);
    if (!loadedRef.current) return;
    clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => save(val), 1200);
  }

  return (
    <div className="p-4 flex flex-col gap-3">
      <textarea
        value={text}
        onChange={onChange}
        placeholder="מה חשוב לך לזכור מהשיעור הזה?"
        dir="rtl"
        className="w-full p-3 text-sm leading-relaxed outline-none resize-none transition-colors"
        style={{
          borderRadius: 'var(--radius)',
          minHeight: 140,
          background: 'rgba(255,255,255,0.04)',
          border: '1px solid rgba(255,255,255,0.1)',
          color: 'rgba(255,255,255,0.85)',
        }}
      />
      <div className="text-xs h-4" style={{ color: status === 'error' ? 'var(--st-bad)' : 'rgba(255,255,255,0.3)' }}>
        {status === 'saving' && 'שומר...'}
        {status === 'saved'  && '✓ נשמר'}
        {status === 'error'  && 'שגיאה בשמירה'}
      </div>
    </div>
  );
}

/* ── Resources tab ── */
function ResourcesPanel({ lesson, resources, isAdmin, lessonId, onResourcesChange }) {
  const { getToken } = useAuth();
  const ADMIN_ID = import.meta.env.VITE_ADMIN_USER_ID;

  const [items, setItems]           = useState([]);
  const [linkDraft, setLinkDraft]   = useState({ label: '', url: '' });
  const [addingLink, setAddingLink] = useState(false);
  const [showLinkForm, setShowLinkForm] = useState(false);
  const [uploading, setUploading]   = useState(false);
  const [dragOver, setDragOver]     = useState(false);
  const [showAdd, setShowAdd]       = useState(false);
  const [editingId, setEditingId]   = useState(null);
  const [editLabel, setEditLabel]   = useState('');
  const fileInputRef                = useRef(null);

  useEffect(() => {
    const legacy = lesson.resource_url ? [{
      id: '_legacy', label: lesson.resource_label || lesson.resource_url,
      file_url: lesson.resource_url, kind: 'file',
    }] : [];
    setItems([...(resources || []), ...legacy]);
  }, [resources, lesson.resource_url, lesson.resource_label]);

  async function uploadFile(file) {
    if (!file) return;
    setUploading(true);
    // Optimistic placeholder
    const tempId = '_tmp_' + Date.now();
    setItems(prev => [...prev, { id: tempId, label: file.name, file_url: '', kind: file.type === 'application/pdf' ? 'pdf' : 'file', uploading: true }]);
    const form = new FormData();
    form.append('file', file);
    const res = await fetch('/api/lesson-resources/upload', {
      method: 'POST', headers: { Authorization: `Bearer ${await getToken().catch(() => null)}` }, body: form,
    });
    if (!res.ok) {
      setItems(prev => prev.filter(r => r.id !== tempId));
      alert('שגיאה בהעלאת קובץ');
      setUploading(false);
      return;
    }
    const { url, name } = await res.json();
    const kind = file.type === 'application/pdf' ? 'pdf' : 'file';
    const saveRes = await fetch(`/api/lesson-resources/${lessonId}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${await getToken().catch(() => null)}` },
      body: JSON.stringify({ label: file.name, file_url: url, kind }),
    });
    if (saveRes.ok) {
      const created = await saveRes.json();
      setItems(prev => prev.map(r => r.id === tempId ? created : r));
      onResourcesChange?.(prev => [...(prev || []).filter(r => r.id !== tempId), created]);
    } else {
      setItems(prev => prev.filter(r => r.id !== tempId));
    }
    setUploading(false);
  }

  async function addLink() {
    if (!linkDraft.label || !linkDraft.url) return;
    setAddingLink(true);
    const res = await fetch(`/api/lesson-resources/${lessonId}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${await getToken().catch(() => null)}` },
      body: JSON.stringify({ label: linkDraft.label, file_url: linkDraft.url, kind: 'link' }),
    });
    if (res.ok) {
      const created = await res.json();
      setItems(prev => [...prev, created]);
      onResourcesChange?.(prev => [...(prev || []), created]);
      setLinkDraft({ label: '', url: '' });
      setShowLinkForm(false);
    }
    setAddingLink(false);
  }

  async function deleteItem(id) {
    if (id === '_legacy') return;
    await fetch(`/api/lesson-resources/${id}`, { method: 'DELETE', headers: { Authorization: `Bearer ${await getToken().catch(() => null)}` } });
    setItems(prev => prev.filter(r => r.id !== id));
    onResourcesChange?.(prev => (prev || []).filter(r => r.id !== id));
  }

  async function saveLabel(id) {
    if (!editLabel.trim()) { setEditingId(null); return; }
    await fetch(`/api/lesson-resources/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${await getToken().catch(() => null)}` },
      body: JSON.stringify({ label: editLabel.trim() }),
    });
    setItems(prev => prev.map(r => r.id === id ? { ...r, label: editLabel.trim() } : r));
    onResourcesChange?.(prev => (prev || []).map(r => r.id === id ? { ...r, label: editLabel.trim() } : r));
    setEditingId(null);
  }

  const visibleItems = items.filter(r => r.file_url || r.uploading);

  return (
    <div className="p-4 flex flex-col gap-3">

      {/* Resource list */}
      {visibleItems.length === 0 && !isAdmin ? (
        <p className="text-sm py-3 text-center" style={{ color: 'rgba(255,255,255,0.22)' }}>אין משאבים מצורפים</p>
      ) : visibleItems.map(r => {
        const ks = getKindStyle(r.kind);
        const isEditing = editingId === r.id;
        return (
          <div key={r.id} className="group flex items-center gap-3 p-3 transition-all cursor-pointer"
            style={{ borderRadius: 'var(--radius)', background: 'rgb(var(--bg-elevated))', border: `1px solid ${isEditing ? 'rgba(255,255,255,0.2)' : 'rgba(255,255,255,0.08)'}` }}
            onClick={e => { if (!isEditing && !r.uploading && r.file_url) { e.stopPropagation(); window.open(r.file_url, '_blank', 'noopener,noreferrer'); } }}>
            <div className="w-8 h-8 flex items-center justify-center flex-none"
              style={{ borderRadius: 'var(--radius)', background: ks.bg, color: ks.color }}>
              {r.uploading ? <Loader size={14} className="animate-spin" style={{ color: ks.color }} /> : getFileIcon(r.kind, 14)}
            </div>
            <div className="flex-1 min-w-0">
              {isEditing ? (
                <input
                  value={editLabel}
                  onChange={e => setEditLabel(e.target.value)}
                  onKeyDown={e => { if (e.key === 'Enter') saveLabel(r.id); if (e.key === 'Escape') setEditingId(null); }}
                  onBlur={() => saveLabel(r.id)}
                  autoFocus
                  dir="rtl"
                  className="w-full text-sm text-white bg-transparent outline-none border-b"
                  style={{ borderColor: 'rgba(255,255,255,0.3)', paddingBottom: 1 }}
                />
              ) : (
                <p className="text-sm text-white truncate leading-snug">{r.label}</p>
              )}
              {r.uploading && (
                <div className="mt-1 h-1 rounded-full overflow-hidden" style={{ background: 'rgba(255,255,255,0.1)' }}>
                  <div className="h-full rounded-full animate-pulse" style={{ width: '60%', background: ks.color }} />
                </div>
              )}
            </div>
            {!r.uploading && (
              <>
                {isAdmin && r.id !== '_legacy' && !isEditing && (
                  <button onClick={e => { e.stopPropagation(); setEditingId(r.id); setEditLabel(r.label); }}
                    className="opacity-100 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity"
                    style={{ color: 'rgba(255,255,255,0.3)' }}>
                    <Pencil size={13} />
                  </button>
                )}
                {isAdmin && r.id !== '_legacy' && !isEditing && (
                  <button onClick={e => { e.stopPropagation(); deleteItem(r.id); }}
                    className="opacity-100 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity text-red-400 hover:text-red-300">
                    <X size={14} />
                  </button>
                )}
              </>
            )}
          </div>
        );
      })}

      {/* Admin toggle button */}
      {isAdmin && (
        <button onClick={() => { setShowAdd(v => !v); setShowLinkForm(false); }}
          className="flex items-center gap-2 self-start px-3 py-1.5 text-xs transition-all hover:opacity-80"
          style={{ borderRadius: 'var(--radius)', background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(255,255,255,0.1)', color: 'rgba(255,255,255,0.4)' }}>
          <Plus size={12} style={{ transform: showAdd ? 'rotate(45deg)' : 'none', transition: 'transform 0.15s' }} />
          {showAdd ? 'סגור' : 'הוסף משאב'}
        </button>
      )}

      {/* Admin add controls — collapsible */}
      {isAdmin && showAdd && (
        <div className="flex flex-col gap-2 p-3" style={{ borderRadius: 'var(--radius)', background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.08)' }}>

          {/* Drop zone */}
          <div
            onDragOver={e => { e.preventDefault(); setDragOver(true); }}
            onDragLeave={() => setDragOver(false)}
            onDrop={e => { e.preventDefault(); setDragOver(false); const f = e.dataTransfer.files[0]; if (f) uploadFile(f); }}
            onClick={() => fileInputRef.current?.click()}
            className="flex flex-col items-center justify-center gap-2 cursor-pointer transition-all py-5"
            style={{
              borderRadius: 'var(--radius)',
              border: `2px dashed ${dragOver ? 'var(--yellow)' : 'rgba(255,255,255,0.12)'}`,
              background: dragOver ? 'rgba(253,211,36,0.06)' : 'transparent',
              color: dragOver ? 'var(--yellow)' : 'rgba(255,255,255,0.3)',
            }}>
            {uploading
              ? <><Loader size={18} className="animate-spin" /><span className="text-xs">מעלה...</span></>
              : <><Plus size={18} /><span className="text-xs">גרור קובץ PDF או קובץ אחר</span></>
            }
            <input ref={fileInputRef} type="file" className="hidden" disabled={uploading}
              onChange={e => { if (e.target.files?.[0]) uploadFile(e.target.files[0]); e.target.value = ''; }} />
          </div>

          {/* Add link */}
          {showLinkForm ? (
            <div className="flex flex-col gap-2">
              <input value={linkDraft.label} onChange={e => setLinkDraft(d => ({ ...d, label: e.target.value }))}
                placeholder="שם הקישור" dir="rtl" autoFocus
                className="px-3 py-2 text-sm text-white outline-none"
                style={{ borderRadius: 'var(--radius)', background: 'rgba(255,255,255,0.07)', border: '1px solid rgba(255,255,255,0.12)' }} />
              <input value={linkDraft.url} onChange={e => setLinkDraft(d => ({ ...d, url: e.target.value }))}
                placeholder="https://..." dir="ltr"
                onKeyDown={e => e.key === 'Enter' && addLink()}
                className="px-3 py-2 text-sm text-white outline-none"
                style={{ borderRadius: 'var(--radius)', background: 'rgba(255,255,255,0.07)', border: '1px solid rgba(255,255,255,0.12)' }} />
              <div className="flex gap-2">
                <button onClick={addLink} disabled={addingLink || !linkDraft.label || !linkDraft.url}
                  className="flex items-center gap-1.5 px-3 py-1.5 text-sm disabled:opacity-40"
                  style={{ borderRadius: 'var(--radius)', fontWeight: 600, background: 'rgba(44,46,67,0.6)', border: '1px solid rgba(99,102,241,0.4)', color: 'var(--gray)' }}>
                  {addingLink ? <Loader size={12} className="animate-spin" /> : <Check size={12} />} הוסף
                </button>
                <button onClick={() => setShowLinkForm(false)} className="px-3 py-1.5 text-sm"
                  style={{ borderRadius: 'var(--radius)', color: 'rgba(255,255,255,0.35)' }}>ביטול</button>
              </div>
            </div>
          ) : (
            <button onClick={() => setShowLinkForm(true)}
              className="flex items-center gap-2 px-3 py-2.5 text-sm transition-all hover:opacity-80"
              style={{ borderRadius: 'var(--radius)', background: 'rgba(44,46,67,0.4)', border: '1px solid rgba(99,102,241,0.2)', color: 'var(--gray)' }}>
              <Globe size={14} /> הוסף קישור
            </button>
          )}
        </div>
      )}
    </div>
  );
}

/* ── Transcript tab ── */
// Students read the transcript; the admin can add or edit it by hand (saved to training_lessons.transcript,
// allowed for the admin only by the "admin update" RLS policy).
function TranscriptPanel({ transcript, isAdmin, lessonId, onSaved }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft]     = useState('');
  const [saving, setSaving]   = useState(false);

  function startEdit() { setDraft(transcript || ''); setEditing(true); }

  async function save() {
    setSaving(true);
    const value = draft.trim() ? draft : null;
    const { data, error } = await supabase
      .from('training_lessons').update({ transcript: value }).eq('id', lessonId).select('id');
    setSaving(false);
    if (error || !data?.length) { alert('שגיאה בשמירת התמלול' + (error ? ': ' + error.message : '')); return; }
    onSaved(value);
    setEditing(false);
  }

  if (isAdmin && editing) return (
    <div className="flex flex-col gap-2 p-4">
      <textarea value={draft} onChange={e => setDraft(e.target.value)} dir="rtl" autoFocus
        placeholder="הדבק או כתוב כאן את תמלול השיעור..."
        className="w-full px-3 py-2 text-sm leading-relaxed text-white outline-none resize-y"
        style={{ minHeight: 240, borderRadius: 'var(--radius)', background: 'rgba(255,255,255,0.07)', border: '1px solid rgba(255,255,255,0.12)' }} />
      <div className="flex items-center gap-2">
        <button onClick={save} disabled={saving}
          className="flex items-center gap-1.5 px-3 py-1.5 text-xs transition-opacity hover:opacity-80 disabled:opacity-50"
          style={{ borderRadius: 'var(--radius)', fontWeight: 600, background: 'var(--yellow)', color: '#000' }}>
          {saving ? <Loader size={12} className="animate-spin" /> : <Check size={12} />} שמור תמלול
        </button>
        <button onClick={() => setEditing(false)} disabled={saving}
          className="flex items-center gap-1.5 px-3 py-1.5 text-xs transition-opacity hover:opacity-70"
          style={{ borderRadius: 'var(--radius)', color: 'rgba(255,255,255,0.45)' }}>
          <X size={12} /> ביטול
        </button>
      </div>
    </div>
  );

  const adminBar = isAdmin && (
    <div className="flex items-center justify-between px-4 py-2"
      style={{ borderBottom: '1px solid rgba(255,255,255,0.05)', background: 'rgba(255,255,255,0.02)' }}>
      <span className="text-xs" style={{ color: 'rgba(255,255,255,0.2)' }}>
        {transcript ? 'תמלול השיעור' : 'אין תמלול עדיין'}
      </span>
      <button onClick={startEdit}
        className="flex items-center gap-1.5 text-xs px-2 py-1 transition-opacity hover:opacity-70"
        style={{ borderRadius: 'var(--radius)', color: 'rgba(255,255,255,0.3)' }}>
        {transcript ? <><Pencil size={11} /> ערוך תמלול</> : <><Plus size={11} /> הוסף תמלול</>}
      </button>
    </div>
  );

  if (!transcript) return (
    <>
      {adminBar}
      <p className="text-sm p-4 text-center" style={{ color: 'rgba(255,255,255,0.22)' }}>
        אין תמלול זמין לשיעור הזה
      </p>
    </>
  );
  return (
    <>
      {adminBar}
      <div className="p-4 text-sm leading-relaxed select-text overflow-y-auto"
        style={{ color: 'rgba(255,255,255,0.75)', maxHeight: 320, whiteSpace: 'pre-wrap' }}>
        {transcript}
      </div>
    </>
  );
}

export default function TrainingLesson() {
  const { moduleKey, lessonId } = useParams();
  const navigate = useNavigate();
  const { user } = useUser();
  const { getToken } = useAuth();
  const isAdmin  = useIsAdmin();

  const [lesson,     setLesson]     = useState(null);
  const [allLessons, setAllLessons] = useState([]);
  const [doneSet,    setDoneSet]    = useState(new Set());
  const [module,     setModule]     = useState(null);
  const [completed,  setCompleted]  = useState(false);
  const [toggling,   setToggling]   = useState(false);
  const [loading,    setLoading]    = useState(true);
  const [resources,  setResources]  = useState([]);

  const [resEditing,   setResEditing]   = useState(false);
  const [resDraft,     setResDraft]     = useState({ loom_url: '', resource_url: '', resource_label: '', duration_text: '' });
  const [ytFetching,   setYtFetching]   = useState(false);
  const [resSaving,  setResSaving]  = useState(false);
  const [newRes,       setNewRes]     = useState({ label: '', file_url: '', kind: 'link' });
  const [addingRes,    setAddingRes]  = useState(false);
  const [uploadingRes, setUploadingRes] = useState(false);

  const [contentEditing, setContentEditing] = useState(false);
  const [contentSaving,  setContentSaving]  = useState(false);
  const editorRef = useRef(null);
  const activeImgWrapperRef = useRef(null);

  const [titleEditing, setTitleEditing] = useState(false);
  const [titleDraft,   setTitleDraft]   = useState('');
  const titleInputRef = useRef(null);

  useEffect(() => {
    if (contentEditing && editorRef.current && lesson) {
      editorRef.current.innerHTML = lesson.content_md || '';
    }
  }, [contentEditing]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (titleEditing && titleInputRef.current) {
      titleInputRef.current.focus();
      titleInputRef.current.select();
    }
  }, [titleEditing]);

  async function fetchYtDuration(url) {
    if (!url) return;
    const isYt = /youtube\.com|youtu\.be/.test(url);
    if (!isYt) return;
    setYtFetching(true);
    try {
      const r = await fetch(`/api/lesson-resources/yt-duration?url=${encodeURIComponent(url)}`, {
        headers: { Authorization: `Bearer ${await getToken().catch(() => null)}` },
      });
      if (r.ok) {
        const { duration } = await r.json();
        if (duration) setResDraft(d => ({ ...d, duration_text: duration }));
      }
    } catch (_) { /* שגיאת רשת — נתעלם */ }
    finally { setYtFetching(false); }
  }

  const [tab, setTab] = useState('resources');

  useEffect(() => {
    async function load() {
      const [{ data: les }, { data: all }, { data: mod }, { data: res }] = await Promise.all([
        supabase.from('training_lessons').select('*').eq('id', lessonId).single(),
        supabase.from('training_lessons')
          .select('id,title,sort_order,loom_url,content_md,section_title')
          .eq('module_key', moduleKey).order('sort_order'),
        supabase.from('training_modules').select('title,emoji').eq('key', moduleKey).single(),
        supabase.from('lesson_resources').select('*').eq('lesson_id', lessonId).order('created_at'),
      ]);
      // חסום גישה ישירה לשיעור דראפט עבור משתמשים רגילים
      if (les?.is_draft && !isAdmin) {
        navigate(`/training/${moduleKey}`, { replace: true });
        return;
      }
      setLesson(les);
      setAllLessons((all || []).filter(l => isAdmin || !l.is_draft));
      setModule(mod);
      setResources(res || []);

      if (user?.id) {
        const allIds = (all || []).map(l => l.id);
        const [{ data: comp }, { data: comps }] = await Promise.all([
          supabase.from('lesson_completions').select('id').eq('user_id', user.id).eq('lesson_id', les?.id).maybeSingle(),
          allIds.length ? supabase.from('lesson_completions').select('lesson_id').eq('user_id', user.id).in('lesson_id', allIds) : { data: [] },
        ]);
        setCompleted(!!comp);
        setDoneSet(new Set((comps || []).map(c => c.lesson_id)));
      }
      setLoading(false);
    }
    load();
  }, [lessonId, moduleKey, user?.id]);

  async function saveLessonTitle() {
    const trimmed = titleDraft.trim();
    if (trimmed && trimmed !== lesson.title) {
      const { error } = await supabase.from('training_lessons').update({ title: trimmed }).eq('id', lessonId);
      if (!error) {
        setLesson(prev => ({ ...prev, title: trimmed }));
        setAllLessons(prev => prev.map(l => l.id === lessonId ? { ...l, title: trimmed } : l));
      }
    }
    setTitleEditing(false);
  }

  async function toggleComplete() {
    if (!user?.id || toggling) return;
    setToggling(true);
    if (completed) {
      await supabase.from('lesson_completions').delete().eq('user_id', user.id).eq('lesson_id', lessonId);
      setCompleted(false);
      setDoneSet(prev => { const n = new Set(prev); n.delete(lessonId); return n; });
    } else {
      await supabase.from('lesson_completions').insert({ user_id: user.id, lesson_id: lessonId });
      setCompleted(true);
      setDoneSet(prev => new Set([...prev, lessonId]));
    }
    setToggling(false);
  }

  async function toggleOtherLesson(lid, e) {
    e.stopPropagation();
    if (!user?.id) return;
    const wasDone = doneSet.has(lid);
    setDoneSet(prev => {
      const n = new Set(prev);
      wasDone ? n.delete(lid) : n.add(lid);
      return n;
    });
    if (lid === lessonId) setCompleted(!wasDone);
    if (wasDone) {
      await supabase.from('lesson_completions').delete().eq('user_id', user.id).eq('lesson_id', lid);
    } else {
      await supabase.from('lesson_completions').insert({ user_id: user.id, lesson_id: lid });
    }
  }

  async function saveResEdit() {
    setResSaving(true);
    const patch = {
      loom_url:       resDraft.loom_url       || null,
      resource_url:   resDraft.resource_url   || null,
      resource_label: resDraft.resource_label || null,
      duration_text:  resDraft.duration_text  || null,
    };
    const { data, error } = await supabase
      .from('training_lessons').update(patch).eq('id', lessonId).select('id');
    if (!error) {
      setLesson(prev => ({ ...prev, ...patch }));
      setResEditing(false);
    } else {
      alert('שגיאה בשמירה: ' + error.message);
    }
    setResSaving(false);
  }

  async function uploadResourceFile(file) {
    setUploadingRes(true);
    const form = new FormData();
    form.append('file', file);
    const res = await fetch('/api/lesson-resources/upload', {
      method: 'POST',
      headers: { Authorization: `Bearer ${await getToken().catch(() => null)}` },
      body: form,
    });
    setUploadingRes(false);
    if (!res.ok) { alert('שגיאה בהעלאת קובץ'); return; }
    const { url, name } = await res.json();
    // שמור אוטומטית כמשאב מיד אחרי העלאה
    const label = newRes.label || name;
    const kind  = newRes.kind || 'file';
    setAddingRes(true);
    const saveRes = await fetch(`/api/lesson-resources/${lessonId}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${await getToken().catch(() => null)}` },
      body: JSON.stringify({ label, file_url: url, kind }),
    });
    setAddingRes(false);
    if (saveRes.ok) {
      const created = await saveRes.json();
      setResources(prev => [...prev, created]);
      setNewRes({ label: '', file_url: '', kind: newRes.kind });
    } else {
      alert('שגיאה בשמירת המשאב');
    }
  }

  async function addResource() {
    if (!newRes.label || !newRes.file_url) return;
    setAddingRes(true);
    const res = await fetch(`/api/lesson-resources/${lessonId}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${await getToken().catch(() => null)}` },
      body: JSON.stringify(newRes),
    });
    if (res.ok) {
      const created = await res.json();
      setResources(prev => [...prev, created]);
      setNewRes({ label: '', file_url: '', kind: 'link' });
    } else {
      alert('שגיאה בהוספת משאב');
    }
    setAddingRes(false);
  }

  async function deleteResource(id) {
    const res = await fetch(`/api/lesson-resources/${id}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${await getToken().catch(() => null)}` },
    });
    if (res.ok) setResources(prev => prev.filter(r => r.id !== id));
  }

  async function saveContent() {
    if (!editorRef.current) return;
    const html = editorRef.current.innerHTML;
    setContentSaving(true);
    const { error } = await supabase
      .from('training_lessons').update({ content_md: html }).eq('id', lessonId).select('id');
    if (!error) {
      setLesson(prev => ({ ...prev, content_md: html }));
      setContentEditing(false);
    } else {
      alert('שגיאה בשמירה: ' + error.message);
    }
    setContentSaving(false);
  }

  if (loading) return (
    <div className="flex items-center justify-center py-20">
      <Loader size={28} className="animate-spin" style={{ color: 'rgba(255,255,255,0.3)' }} />
    </div>
  );
  if (!lesson) return (
    <div className="text-center py-20" style={{ color: 'rgba(255,255,255,0.4)' }}>שיעור לא נמצא</div>
  );

  const videoEmbed  = extractVideoEmbed(lesson.loom_url);
  const currentIdx  = allLessons.findIndex(l => l.id === lessonId);

  return (
    <div className="w-full px-4 sm:px-8 lg:px-[74px] pt-5 sm:pt-9 pb-16" dir="rtl">

      {/* ── Header ── (mobile: title on top, buttons in their own row below) */}
      <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3 sm:gap-4 mb-4">
        <div className="flex-1 min-w-0">

          {/* Title with optional inline edit */}
          {titleEditing ? (
            <input
              ref={titleInputRef}
              value={titleDraft}
              onChange={e => setTitleDraft(e.target.value)}
              onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); saveLessonTitle(); } if (e.key === 'Escape') setTitleEditing(false); }}
              onBlur={saveLessonTitle}
              dir="rtl"
              className="w-full text-[19px] sm:text-[22px] leading-snug bg-transparent outline-none mb-1"
              style={{ fontWeight: 700, color: 'white', borderBottom: '1px solid var(--yellow)', paddingBottom: 1 }}
            />
          ) : (
            <div className="flex items-start gap-2 group mb-1">
              <h1 className="text-[19px] sm:text-[22px] leading-snug min-w-0 break-words" style={{ fontWeight: 700, color: 'white' }}>
                {stripNum(lesson.title)}
              </h1>
              {isAdmin && (
                <button
                  onClick={() => { setTitleDraft(lesson.title); setTitleEditing(true); }}
                  aria-label="ערוך כותרת"
                  className="mt-1.5 opacity-100 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity flex-none"
                  style={{ color: 'rgba(255,255,255,0.3)' }}>
                  <Pencil size={14} />
                </button>
              )}
            </div>
          )}

          {/* Info row */}
          <div className="flex items-center gap-1.5 text-sm flex-wrap" style={{ color: 'rgba(255,255,255,0.4)' }}>
            {lesson.section_title && (
              <><span>{lesson.section_title}</span><span style={{ color: 'rgba(255,255,255,0.18)' }}>·</span></>
            )}
            {allLessons.length > 0 && (
              <span>שיעור {currentIdx + 1} מתוך {allLessons.length}</span>
            )}
            {lesson.duration_text && (
              <><span style={{ color: 'rgba(255,255,255,0.18)' }}>·</span><Clock size={11} /><span>{lesson.duration_text}</span></>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2 w-full sm:w-auto sm:flex-none">
          {isAdmin && (
            <button onClick={() => { setResDraft({ loom_url: lesson.loom_url || '', resource_url: '', resource_label: '', duration_text: lesson.duration_text || '' }); setResEditing(v => !v); }}
              className="flex items-center justify-center gap-1.5 px-3 py-2.5 text-sm whitespace-nowrap flex-none transition-all hover:opacity-80"
              style={{ borderRadius: 'var(--radius)', background: 'rgba(255,255,255,0.06)', border: '1px solid rgba(255,255,255,0.1)', color: 'rgba(255,255,255,0.45)' }}>
              <Pencil size={13} /> <span className="hidden sm:inline">ערוך סרטון</span><span className="sm:hidden">סרטון</span>
            </button>
          )}
          {/* Complete button — fills the row on mobile */}
          <button onClick={toggleComplete} disabled={toggling}
            className="flex-1 sm:flex-none flex items-center justify-center gap-2 px-4 py-2.5 text-sm whitespace-nowrap transition-all disabled:opacity-50"
            style={{ borderRadius: 'var(--radius)', fontWeight: 600, ...(completed
              ? { background: 'rgba(22,163,74,0.18)', border: '1px solid rgba(99,204,89,0.45)', color: 'var(--st-good)' }
              : { background: 'rgba(255,255,255,0.08)', border: '1px solid rgba(255,255,255,0.15)', color: 'rgba(255,255,255,0.75)' }) }}>
            {toggling ? <Loader size={14} className="animate-spin" /> : completed ? <CheckCircle2 size={14} /> : <Circle size={14} />}
            {completed ? 'הושלם' : 'סמן כהושלם'}
          </button>
          {/* Back */}
          <button onClick={() => navigate(`/training/${moduleKey}`)}
            className="flex items-center justify-center gap-2 px-3 sm:px-4 py-2.5 text-sm whitespace-nowrap flex-none transition-all hover:opacity-80"
            style={{ borderRadius: 'var(--radius)', fontWeight: 500, background: 'rgba(255,255,255,0.06)', border: '1px solid rgba(255,255,255,0.1)', color: 'rgba(255,255,255,0.65)' }}>
            <ChevronRight size={15} className="rotate-180 flex-none" />
            חזרה
          </button>
        </div>
      </div>

      {/* ── Resource/Loom edit panel ── */}
      {resEditing && (
        <div className="p-4 mb-3 space-y-3"
          style={{ borderRadius: 'var(--radius)', background: 'rgba(255,255,255,0.04)', border: '1px solid rgba(255,255,255,0.1)' }}>
          <p className="text-xs" style={{ fontWeight: 600, color: 'rgba(255,255,255,0.35)' }}>סרטון</p>
          <div>
            <label className="text-xs mb-1 block" style={{ color: 'rgba(255,255,255,0.4)' }}>קישור סרטון</label>
            <input value={resDraft.loom_url}
              onChange={e => setResDraft(d => ({ ...d, loom_url: e.target.value }))}
              onBlur={e => fetchYtDuration(e.target.value)}
              placeholder="YouTube / Loom / Vimeo..." dir="ltr"
              className="w-full px-3 py-2 text-sm text-white outline-none"
              style={{ borderRadius: 'var(--radius)', background: 'rgba(255,255,255,0.07)', border: '1px solid rgba(255,255,255,0.12)' }} />
          </div>
          <div>
            <label className="text-xs mb-1 flex items-center gap-1.5" style={{ color: 'rgba(255,255,255,0.4)' }}>
              משך הסרטון
              {ytFetching && <Loader size={11} className="animate-spin" style={{ color: 'var(--gray)' }} />}
            </label>
            <input value={resDraft.duration_text}
              onChange={e => setResDraft(d => ({ ...d, duration_text: e.target.value }))}
              placeholder="06:31" dir="ltr"
              className="w-full px-3 py-2 text-sm text-white outline-none"
              style={{ borderRadius: 'var(--radius)', background: 'rgba(255,255,255,0.07)', border: '1px solid rgba(255,255,255,0.12)' }} />
          </div>
          <div className="flex gap-2 pt-1">
            <button onClick={saveResEdit} disabled={resSaving}
              className="flex items-center gap-1.5 px-4 py-2 text-sm disabled:opacity-50"
              style={{ borderRadius: 'var(--radius)', fontWeight: 600, background: 'rgba(99,204,89,0.2)', border: '1px solid rgba(99,204,89,0.4)', color: 'var(--st-good)' }}>
              {resSaving ? <Loader size={13} className="animate-spin" /> : <Check size={13} />} שמור
            </button>
            <button onClick={() => setResEditing(false)} className="px-3 py-2 text-sm"
              style={{ borderRadius: 'var(--radius)', color: 'rgba(255,255,255,0.4)' }}>סגור</button>
          </div>
        </div>
      )}

      {/* ── Two-column body ── */}
      <div style={{
        display: 'grid',
        gridTemplateColumns: 'minmax(0,1fr)',
        gap: '1rem',
        alignItems: 'start',
      }} className="lg:![grid-template-columns:minmax(0,58fr)_minmax(0,42fr)]">

        {/* ── Video column ── */}
        <div className="min-w-0"
          style={{ borderRadius: 'var(--radius)', border: '1px solid rgba(255,255,255,0.09)', background: 'rgb(var(--bg-surface))' }}>

          {/* 16:9 video */}
          <div className="relative w-full rounded-t-xl overflow-hidden" style={{ paddingBottom: '56.25%' }}>
            {videoEmbed ? (
              <iframe
                src={videoEmbed}
                className="absolute inset-0 w-full h-full"
                frameBorder="0" allowFullScreen title={lesson.title}
              />
            ) : (
              <div className="absolute inset-0 flex items-center justify-center"
                style={{ background: 'rgba(0,0,0,0.3)' }}>
                <p className="text-sm" style={{ color: 'rgba(255,255,255,0.25)' }}>
                  {isAdmin ? 'לחץ על "ערוך" להוספת סרטון' : 'וידאו בהכנה'}
                </p>
              </div>
            )}
          </div>

          {/* Description */}
          <div style={{ borderTop: '1px solid rgba(255,255,255,0.07)' }}>
            {isAdmin && (
              contentEditing ? (
                <div style={{ position: 'sticky', top: 64, zIndex: 20 }}>
                  <RichToolbar editorRef={editorRef} activeImgWrapperRef={activeImgWrapperRef} onSave={saveContent} saving={contentSaving} />
                </div>
              ) : (
                <div className="flex items-center justify-between px-4 py-2"
                  style={{ borderBottom: '1px solid rgba(255,255,255,0.05)', background: 'rgba(255,255,255,0.02)' }}>
                  <span className="text-xs" style={{ color: 'rgba(255,255,255,0.2)' }}>
                    {lesson.content_md ? 'תוכן השיעור' : 'אין תוכן עדיין'}
                  </span>
                  <button onClick={() => setContentEditing(true)}
                    className="flex items-center gap-1.5 text-xs px-2 py-1 transition-opacity hover:opacity-70"
                    style={{ borderRadius: 'var(--radius)', color: 'rgba(255,255,255,0.3)' }}>
                    <Pencil size={11} /> ערוך תוכן
                  </button>
                </div>
              )
            )}
            <div className="p-4 sm:p-5">
              {contentEditing ? (
                <div ref={editorRef} contentEditable suppressContentEditableWarning dir="rtl"
                  className="outline-none min-h-24 text-sm leading-relaxed"
                  style={{ color: 'rgba(255,255,255,0.8)' }}
                  onClick={e => {
                    const wrapper = e.target.closest('div[style*="display: flex"]');
                    if (wrapper) {
                      editorRef.current?.querySelectorAll('div[style*="display: flex"]').forEach(w => w.style.outline = '');
                      wrapper.style.outline = '2px solid rgba(253,211,36,0.6)';
                      activeImgWrapperRef.current = wrapper;
                    } else {
                      editorRef.current?.querySelectorAll('div[style*="display: flex"]').forEach(w => w.style.outline = '');
                      activeImgWrapperRef.current = null;
                    }
                  }} />
              ) : lesson.content_md ? (
                <div className="text-sm leading-relaxed prose prose-invert max-w-none"
                  style={{ color: 'rgba(255,255,255,0.75)' }}
                  dangerouslySetInnerHTML={{ __html: renderContent(lesson.content_md) }} />
              ) : isAdmin ? (
                <button onClick={() => setContentEditing(true)}
                  className="flex items-center gap-2 text-sm transition-opacity hover:opacity-70"
                  style={{ color: 'rgba(255,255,255,0.2)' }}>
                  <Pencil size={14} /> לחץ להוספת תוכן לשיעור
                </button>
              ) : null}
            </div>
          </div>
        </div>

        {/* ── Info column (42%) ── */}
        <div className="flex flex-col min-w-0" style={{ gap: 12 }}>

          {/* Card 1: Tabs + content */}
          <div className="overflow-hidden"
            style={{ borderRadius: 'var(--radius)', border: '1px solid rgba(255,255,255,0.09)', background: 'rgb(var(--bg-surface))' }}>

            {/* Tab bar */}
            <div className="flex" style={{ borderBottom: '1px solid rgba(255,255,255,0.07)' }}>
              {[
                { id: 'resources', label: 'משאבים' },
                { id: 'notes',     label: 'הערות שלי' },
                { id: 'transcript',label: 'תמלול' },
              ].map(({ id, label }) => (
                <button key={id} onClick={() => setTab(id)}
                  className="flex-1 py-3 text-sm font-medium transition-colors"
                  style={{
                    fontSize: 14,
                    height: 46,
                    color: tab === id ? 'white' : 'rgba(255,255,255,0.35)',
                    borderBottom: tab === id ? '2px solid var(--yellow)' : '2px solid transparent',
                    marginBottom: -1,
                  }}>
                  {label}
                </button>
              ))}
            </div>

            {/* Tab content */}
            {tab === 'resources' && (
              <ResourcesPanel
                lesson={lesson}
                resources={resources}
                isAdmin={isAdmin}
                lessonId={lessonId}
                onResourcesChange={setResources}
              />
            )}
            {tab === 'notes' && (
              <NotesPanel lessonId={lessonId} userId={user?.id} />
            )}
            {tab === 'transcript' && (
              <TranscriptPanel
                transcript={lesson.transcript}
                isAdmin={isAdmin}
                lessonId={lessonId}
                onSaved={transcript => setLesson(prev => ({ ...prev, transcript }))}
              />
            )}
          </div>

          {/* Card 2: Playlist */}
          <div className="overflow-hidden"
            style={{ borderRadius: 'var(--radius)', border: '1px solid rgba(255,255,255,0.09)', background: 'rgb(var(--bg-surface))' }}>
            <div className="flex items-center justify-between px-4 py-3"
              style={{ borderBottom: '1px solid rgba(255,255,255,0.07)' }}>
              <span className="text-sm" style={{ fontWeight: 600, color: 'rgba(255,255,255,0.65)' }}>
                השיעורים בפרק
              </span>
              <button onClick={() => navigate(`/training/${moduleKey}`)}
                className="text-xs transition-opacity hover:opacity-70"
                style={{ color: 'rgba(255,255,255,0.3)' }}>
                כל השיעורים
              </button>
            </div>
            <div className="overflow-y-auto" style={{ maxHeight: '52vh' }}>
              {allLessons.map((l, idx) => {
                const isCurrent  = l.id === lessonId;
                const isDone     = doneSet.has(l.id);
                const hasContent = l.loom_url || l.content_md;
                return (
                  <div key={l.id}
                    className="w-full flex items-center gap-3 px-3 text-right transition-colors"
                    style={{
                      background: isCurrent ? 'rgb(var(--bg-elevated))' : 'transparent',
                      borderBottom: '1px solid rgba(255,255,255,0.05)',
                      borderRight: isCurrent ? '3px solid var(--yellow)' : '3px solid transparent',
                      minHeight: 42,
                      cursor: 'pointer',
                    }}
                    onClick={() => navigate(`/training/${moduleKey}/${l.id}`)}>

                    {/* Completion toggle in playlist */}
                    <button
                      className="flex-none w-5 h-5 flex items-center justify-center"
                      style={{ flexShrink: 0 }}
                      onClick={e => toggleOtherLesson(l.id, e)}
                      aria-label={isDone ? 'בטל השלמה' : 'סמן כהושלם'}>
                      {isDone
                        ? <CheckCircle2 size={15} style={{ color: 'var(--st-good)' }} />
                        : <div className="w-3.5 h-3.5 rounded-full border" style={{ borderColor: 'rgba(255,255,255,0.18)' }} />
                      }
                    </button>

                    <span className="flex-none text-[10px] font-mono w-5 text-center"
                      style={{ color: 'rgba(255,255,255,0.2)', flexShrink: 0 }}>
                      {String(idx + 1).padStart(2, '0')}
                    </span>

                    <p className="flex-1 min-w-0 text-sm leading-snug"
                      style={{
                        color: isCurrent ? 'white' : hasContent ? 'rgba(255,255,255,0.65)' : 'rgba(255,255,255,0.25)',
                        fontWeight: isCurrent ? 600 : 400,
                        overflow: 'hidden',
                        display: '-webkit-box',
                        WebkitLineClamp: 2,
                        WebkitBoxOrient: 'vertical',
                      }}>
                      {stripNum(l.title)}
                    </p>

                    {l.duration_text && (
                      <span className="flex-none text-[11px] mr-1"
                        style={{ color: 'rgba(255,255,255,0.22)', flexShrink: 0 }}>
                        {l.duration_text}
                      </span>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

        </div>
      </div>
    </div>
  );
}
