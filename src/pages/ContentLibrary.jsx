import ModalPortal from '../components/ModalPortal.jsx';
import { useState, useRef, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { useIsAdmin } from '../hooks/useIsAdmin.js';
import { useDialog } from '../components/Dialog.jsx';
import { supabase } from '../lib/supabase.js';
import { useUser, useAuth } from '@clerk/clerk-react';
import { Camera, X, Move, Pencil, Check, Link, Loader, Plus, ChevronUp, ChevronDown, Trash2 } from 'lucide-react';

// ── Compress image file → JPEG Blob ───────────────────────────
function compressImageToBlob(file, maxWidth = 1400, quality = 0.82) {
  return new Promise(resolve => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      const ratio  = Math.min(maxWidth / img.width, 1);
      const canvas = document.createElement('canvas');
      canvas.width  = Math.round(img.width  * ratio);
      canvas.height = Math.round(img.height * ratio);
      canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
      URL.revokeObjectURL(url);
      canvas.toBlob(blob => resolve(blob || file), 'image/jpeg', quality);
    };
    img.onerror = () => resolve(file);
    img.src = url;
  });
}

// ── Level visual templates (for existing levels) ──────────────
const LEVELS = [
  {
    key: 'level-0', badge: '0', name: 'ברוכים הבאים', dot: '⚪',
    description: 'היכרות עם התוכנית',
    bg: '#a8b4c0', groundGrass: '#4a8a2a', groundDirt: '#7a5020', type: 'game',
    scene: [
      { e: '✈️', top: '22%', right: '50%', size: 52, flip: true },
      { e: '☁️', top: '8%',  left: '4%',   size: 28, opacity: 0.85 },
      { e: '☁️', top: '5%',  left: '28%',  size: 22, opacity: 0.65 },
      { e: '🟫', top: '35%', right: '20%', size: 30 },
      { e: '❓', top: '35%', right: '32%', size: 30 },
    ],
  },
  {
    key: 'level-1', badge: '1', name: 'החזון', dot: '🔴',
    description: 'עיצוב העתיד שלכם',
    bg: '#c44040', groundGrass: '#3a7a28', groundDirt: '#6a4018', type: 'game',
    scene: [
      { e: '✈️', top: '20%', left: '30%',  size: 56, flip: true },
      { e: '❓', top: '32%', right: '16%', size: 30 },
      { e: '🟫', top: '32%', right: '28%', size: 30 },
      { e: '❓', top: '22%', right: '12%', size: 26 },
    ],
  },
  {
    key: 'level-2', badge: '2', name: 'המודל', dot: '🟠',
    description: 'היכרות עם המודל בתוכנית',
    bg: '#c87c40', groundGrass: '#4a7a28', groundDirt: '#7a5820', type: 'game',
    scene: [
      { e: '✈️', top: '28%', left: '28%',  size: 54, flip: true },
      { e: '☁️', top: '6%',  left: '22%',  size: 26, opacity: 0.9 },
      { e: '☁️', top: '4%',  right: '10%', size: 30, opacity: 0.85 },
      { e: '❓', top: '48%', right: '28%', size: 28 },
      { e: '❓', top: '48%', right: '16%', size: 28 },
      { e: '🟫', top: '65%', right: '10%', size: 30 },
    ],
  },
  {
    key: 'level-3', badge: '3', name: 'לספק', dot: '🟡',
    description: 'ליצור תוצאות שהופכות להוכחות',
    bg: '#d4a020', groundGrass: '#3a7a28', groundDirt: '#6a4818', type: 'game',
    scene: [
      { e: '✈️', top: '18%', left: '8%',   size: 52, flip: true },
      { e: '☁️', top: '4%',  left: '30%',  size: 30, opacity: 0.9 },
      { e: '☁️', top: '8%',  right: '8%',  size: 26, opacity: 0.85 },
      { e: '❓', top: '38%', right: '22%', size: 26 },
      { e: '🟫', top: '38%', right: '10%', size: 26 },
      { e: '⭐', top: '52%', right: '18%', size: 28 },
      { e: '🍄', top: '56%', left: '32%',  size: 24 },
    ],
  },
  {
    key: 'sprint', badge: null, name: 'ספרינט 10K', dot: '💰',
    description: 'הפורמולה לכסף בחשבון',
    bg: '#d8dce0', type: 'character', character: '💰', charSize: 80,
  },
  {
    key: 'level-4', badge: '4', name: 'לבלוט', dot: '🟢',
    description: 'למשוך תשומת לב ולהשיג פניות קבועות',
    bg: '#5c9e28', groundGrass: '#4a8820', groundDirt: '#6a4818', type: 'game',
    scene: [
      { e: '✈️', top: '14%', right: '28%', size: 54, flip: false },
      { e: '☁️', top: '5%',  left: '6%',   size: 28, opacity: 0.9 },
      { e: '☁️', top: '22%', left: '34%',  size: 24, opacity: 0.85 },
      { e: '☁️', top: '6%',  right: '4%',  size: 24, opacity: 0.7 },
      { e: '🍄', top: '52%', left: '36%',  size: 26 },
      { e: '❓', top: '56%', left: '20%',  size: 26 },
      { e: '❓', top: '56%', left: '34%',  size: 26 },
    ],
  },
  {
    key: 'level-5', badge: '5', name: 'להוביל', dot: '🔵',
    description: 'לבנות סמכות ומנהיגות בתחום',
    bg: '#4a8fd4', groundGrass: '#3a7a28', groundDirt: '#6a4018', type: 'game',
    scene: [
      { e: '✈️', top: '20%', left: '12%',  size: 56, flip: true },
      { e: '☁️', top: '5%',  left: '5%',   size: 26, opacity: 0.9 },
      { e: '☁️', top: '8%',  left: '35%',  size: 30, opacity: 0.85 },
      { e: '☁️', top: '4%',  right: '6%',  size: 22, opacity: 0.75 },
      { e: '🍄', top: '46%', right: '16%', size: 28 },
      { e: '❓', top: '54%', right: '30%', size: 26 },
      { e: '🟫', top: '54%', right: '16%', size: 26 },
    ],
  },
  {
    key: 'level-6', badge: '6', name: 'לשלוט', dot: '🟣',
    description: 'לשלוט בשוק ולהפוך לאוטוריטה',
    bg: '#8848b8', groundGrass: '#3a7a28', groundDirt: '#6a4018', type: 'game',
    scene: [
      { e: '✈️', top: '42%', left: '8%',   size: 52, flip: true },
      { e: '❓', top: '18%', left: '28%',  size: 26 },
      { e: '🟫', top: '18%', left: '40%',  size: 26 },
      { e: '❓', top: '32%', left: '32%',  size: 28 },
      { e: '❓', top: '32%', left: '44%',  size: 28 },
      { e: '🏗️', top: '14%', right: '6%',  size: 52 },
    ],
  },
  {
    key: 'level-7', badge: '7', name: 'AI & Systems', dot: '🤖',
    description: 'אוטומציה ומערכות לצמיחה',
    bg: '#d8dce0', type: 'character', character: '🤖', charSize: 76,
  },
];

const LEVELS_MAP = Object.fromEntries(LEVELS.map(l => [l.key, l]));

// ── Ground strip ──────────────────────────────────────────────
function GroundStrip({ grass, dirt }) {
  return (
    <div className="absolute bottom-0 left-0 right-0" style={{ height: '9.3cqw' }}>
      <div className="flex" style={{ height: '3.3cqw', background: grass, borderTop: '2px solid rgba(0,0,0,0.15)' }}>
        {Array.from({ length: 20 }).map((_, i) => (
          <div key={i} style={{ flex: 1, borderRight: '1px solid rgba(0,0,0,0.08)' }} />
        ))}
      </div>
      <div className="flex" style={{ height: '6cqw', background: dirt, borderTop: '2px solid rgba(0,0,0,0.2)' }}>
        {Array.from({ length: 10 }).map((_, i) => (
          <div key={i} style={{ flex: 1, borderRight: '2px solid rgba(0,0,0,0.12)', borderBottom: '1px solid rgba(0,0,0,0.08)' }} />
        ))}
      </div>
    </div>
  );
}

// ── LevelCard ─────────────────────────────────────────────────
function LevelCard({ level, isAdmin, data, onSaveText, onUploadImage, onRemoveImage, onSaveImagePos, lessonCount, completedCount, locked, onMoveUp, onMoveDown, onDelete, moreMenuOpen, onMoreMenu }) {
  const navigate   = useNavigate();
  const fileRef    = useRef(null);
  const imgAreaRef = useRef(null);
  const dragRef    = useRef(null);
  const moreBtnRef = useRef(null);

  const [imgPos,   setImgPos]   = useState({ x: Number(data?.image_pos_x ?? 50), y: Number(data?.image_pos_y ?? 50) });
  const posRef = useRef(imgPos);
  useEffect(() => {
    if (data?.image_pos_x != null) {
      const p = { x: Number(data.image_pos_x), y: Number(data.image_pos_y) };
      setImgPos(p); posRef.current = p;
    }
  }, [data?.image_pos_x, data?.image_pos_y]);
  useEffect(() => { posRef.current = imgPos; }, [imgPos]);

  const [repoMode,  setRepoMode]  = useState(false);
  const [dragging,  setDragging]  = useState(false);
  const [uploading, setUploading] = useState(false);
  const [editMode,  setEditMode]  = useState(false);
  const [draftName, setDraftName] = useState('');
  const [draftDesc, setDraftDesc] = useState('');
  const [draftUrl,  setDraftUrl]  = useState('');

  const displayName = data?.name        || level.name;
  const displayDesc = data?.description || level.description;
  const displayUrl  = data?.url         || '';
  const customImg   = data?.image_url   || null;

  function startEdit(e) {
    e.preventDefault(); e.stopPropagation();
    setDraftName(displayName);
    setDraftDesc(displayDesc);
    setDraftUrl(displayUrl);
    setEditMode(true);
  }

  async function saveEdit(e) {
    e.stopPropagation();
    await onSaveText(level.key, {
      name:        draftName.trim() || level.name,
      description: draftDesc.trim() || level.description,
      url:         draftUrl.trim(),
    });
    setEditMode(false);
  }

  const onMouseDown = useCallback(e => {
    if (!repoMode) return;
    e.preventDefault();
    setDragging(true);
    dragRef.current = { startX: e.clientX, startY: e.clientY, posX: posRef.current.x, posY: posRef.current.y };
  }, [repoMode]);

  const onMouseMove = useCallback(e => {
    if (!dragging || !dragRef.current || !imgAreaRef.current) return;
    const rect = imgAreaRef.current.getBoundingClientRect();
    const dx = -(e.clientX - dragRef.current.startX) / rect.width  * 100;
    const dy = -(e.clientY - dragRef.current.startY) / rect.height * 100;
    setImgPos({
      x: Math.min(100, Math.max(0, dragRef.current.posX + dx)),
      y: Math.min(100, Math.max(0, dragRef.current.posY + dy)),
    });
  }, [dragging]);

  const onMouseUp = useCallback(() => {
    if (!dragging) return;
    setDragging(false);
    onSaveImagePos(level.key, { x: posRef.current.x, y: posRef.current.y });
  }, [dragging, level.key, onSaveImagePos]);

  useEffect(() => {
    if (!repoMode) return;
    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup',   onMouseUp);
    return () => {
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup',   onMouseUp);
    };
  }, [repoMode, onMouseMove, onMouseUp]);

  async function handleFileChange(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    await onUploadImage(level.key, file);
    setUploading(false);
    e.target.value = '';
  }

  async function removeImage(e) {
    e.preventDefault(); e.stopPropagation();
    setRepoMode(false);
    await onRemoveImage(level.key);
  }

  function handleMoreBtn(e) {
    e.preventDefault(); e.stopPropagation();
    const rect = moreBtnRef.current?.getBoundingClientRect();
    onMoreMenu(level.key, rect);
  }

  const pct = lessonCount > 0 ? Math.round((completedCount / lessonCount) * 100) : 0;

  return (
    <div className="group relative overflow-hidden flex flex-col"
      onClick={() => !repoMode && !editMode && !locked && navigate(`/training/${level.key}`)}
      style={{ width: '100%', borderRadius: 'var(--radius)', boxShadow: '0 4px 24px rgba(0,0,0,0.35)', border: locked ? '1px solid rgba(255,255,255,0.05)' : '1px solid rgba(255,255,255,0.08)', cursor: locked ? 'default' : (repoMode || editMode ? 'default' : 'pointer'), opacity: locked ? 0.5 : 1 }}>

      {/* ── Illustration area ── */}
      <div ref={imgAreaRef} className="relative overflow-hidden"
        style={{ background: level.bg, cursor: repoMode ? (dragging ? 'grabbing' : 'grab') : 'pointer', aspectRatio: '16 / 9', containerType: 'inline-size', overflow: 'hidden' }}
        onMouseDown={onMouseDown}>

        {locked && (
          <div className="absolute inset-0 flex flex-col items-center justify-center z-20"
            style={{ background: 'rgba(0,0,0,0.55)', gap: 6 }}>
            <span style={{ fontSize: 28 }}>🔒</span>
            <span style={{ fontSize: 11, color: 'rgba(255,255,255,0.5)', textAlign: 'center', padding: '0 12px', lineHeight: 1.4 }}>השלם POSI של השלב הקודם לפתיחה</span>
          </div>
        )}

        {uploading && (
          <div className="absolute inset-0 flex items-center justify-center z-10"
            style={{ background: 'rgba(0,0,0,0.5)' }}>
            <Loader size={28} className="animate-spin" style={{ color: 'white' }} />
          </div>
        )}

        {customImg ? (
          <img src={customImg} alt={level.name}
            className="absolute inset-0 w-full h-full object-cover"
            style={{ objectPosition: `${imgPos.x}% ${imgPos.y}%`, userSelect: 'none', pointerEvents: 'none', transform: 'scaleX(-1) scale(1)', transition: 'transform 0.5s ease' }}
            ref={el => {
              if (!el) return;
              const card = el.closest('.group');
              if (!card) return;
              const enter = () => { el.style.transform = 'scaleX(-1) scale(1.04)'; };
              const leave = () => { el.style.transform = 'scaleX(-1) scale(1)'; };
              card.removeEventListener('mouseenter', enter);
              card.removeEventListener('mouseleave', leave);
              card.addEventListener('mouseenter', enter);
              card.addEventListener('mouseleave', leave);
            }}
            draggable={false} />
        ) : level.type === 'game' ? (
          <>
            {[{ top: '14%', left: '60%' }, { top: '22%', left: '65%' }, { top: '8%', left: '80%' }, { top: '40%', left: '12%' }]
              .map((pos, i) => (
                <span key={i} className="absolute text-white font-bold pointer-events-none select-none"
                  style={{ ...pos, fontSize: i % 2 === 0 ? '3.3cqw' : '2.3cqw', opacity: 0.55 }}>+</span>
              ))}
            {level.scene?.map((el, i) => {
              const style = {
                position: 'absolute', fontSize: `${(el.size / 300 * 100).toFixed(1)}cqw`, top: el.top,
                opacity: el.opacity ?? 1,
                ...(el.left  ? { left:  el.left  } : {}),
                ...(el.right ? { right: el.right } : {}),
                userSelect: 'none', pointerEvents: 'none', lineHeight: 1,
                filter: 'drop-shadow(0 2px 4px rgba(0,0,0,0.25))',
                ...(el.flip ? { transform: 'scaleX(-1)' } : {}),
              };
              return el.e === '✈️'
                ? <span key={i} className="absolute group-hover:translate-x-1 transition-transform duration-300" style={style}>{el.e}</span>
                : <span key={i} style={style}>{el.e}</span>;
            })}
            <GroundStrip grass={level.groundGrass} dirt={level.groundDirt} />
          </>
        ) : (
          <div className="w-full h-full flex items-center justify-center">
            <span className="select-none group-hover:scale-110 transition-transform duration-300"
              style={{ fontSize: `${((level.charSize || 64) / 300 * 100).toFixed(1)}cqw`, lineHeight: 1, filter: 'drop-shadow(0 4px 12px rgba(0,0,0,0.2))' }}>
              {level.character || '📚'}
            </span>
          </div>
        )}

        {/* badge הוסר — הכותרת בתחתית כוללת Level X */}

        {repoMode && (
          <div className="absolute inset-0 flex items-center justify-center pointer-events-none"
            style={{ background: 'rgba(0,0,0,0.18)' }}>
            <div className="flex items-center gap-1.5 px-3 py-1.5 text-xs"
              style={{ borderRadius: 'var(--radius)', fontWeight: 600, background: 'rgba(0,0,0,0.55)', backdropFilter: 'blur(8px)', color: 'white', border: '1px solid rgba(255,255,255,0.2)' }}>
              <Move size={12} /> גרור להזזה
            </div>
          </div>
        )}

        {isAdmin && (repoMode ? (
          <button onClick={e => { e.stopPropagation(); setRepoMode(false); }}
            className="absolute bottom-2 left-2 flex items-center gap-1 px-3 py-1 text-xs transition hover:opacity-90"
            style={{ borderRadius: 'var(--radius)', fontWeight: 700, background: 'var(--st-good)', backdropFilter: 'blur(6px)', color: 'white' }}>
            ✓ סיום
          </button>
        ) : (
          <div className="absolute bottom-2 left-2 flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
            <button onClick={e => { e.preventDefault(); e.stopPropagation(); fileRef.current?.click(); }}
              className="flex items-center gap-1 px-2 py-1 text-xs transition hover:opacity-90"
              style={{ borderRadius: 'var(--radius)', fontWeight: 600, background: 'rgba(0,0,0,0.55)', backdropFilter: 'blur(6px)', color: 'white', border: '1px solid rgba(255,255,255,0.2)' }}>
              <Camera size={12} />
              {customImg ? 'החלף' : 'הוסף תמונה'}
            </button>
            {customImg && (
              <>
                <button onClick={e => { e.preventDefault(); e.stopPropagation(); setRepoMode(true); }}
                  className="flex items-center gap-1 px-2 py-1 text-xs transition hover:opacity-90"
                  style={{ borderRadius: 'var(--radius)', fontWeight: 600, background: 'rgba(0,0,0,0.55)', backdropFilter: 'blur(6px)', color: 'white', border: '1px solid rgba(255,255,255,0.2)' }}>
                  <Move size={12} /> הזז
                </button>
                <button onClick={removeImage}
                  className="flex items-center justify-center p-1.5 transition hover:bg-red-500/40"
                  style={{ borderRadius: 'var(--radius)', background: 'rgba(0,0,0,0.55)', backdropFilter: 'blur(6px)', border: '1px solid rgba(255,255,255,0.15)' }}>
                  <X size={12} style={{ color: 'rgba(255,255,255,0.8)' }} />
                </button>
              </>
            )}
          </div>
        ))}

        <input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={handleFileChange} />
      </div>

      {/* ── Text area ── */}
      <div className="relative flex-none"
        style={{ background: 'rgb(var(--bg-surface))', overflowY: editMode ? 'auto' : 'hidden' }}>

        {editMode ? (
          <div className="px-3 pt-2 pb-3 space-y-1.5" onClick={e => e.stopPropagation()}>
            <input autoFocus value={draftName} onChange={e => setDraftName(e.target.value)}
              onKeyDown={e => e.key === 'Enter' && saveEdit(e)}
              placeholder="שם השלב"
              className="w-full px-3 py-1.5 text-base text-white outline-none"
              style={{ borderRadius: 'var(--radius)', fontWeight: 700, background: 'rgba(255,255,255,0.07)', border: '1px solid rgba(255,255,255,0.15)' }} dir="rtl" />
            <input value={draftDesc} onChange={e => setDraftDesc(e.target.value)}
              onKeyDown={e => e.key === 'Enter' && saveEdit(e)}
              placeholder="תת-כותרת / תיאור"
              className="w-full px-3 py-1.5 text-xs outline-none"
              style={{ borderRadius: 'var(--radius)', background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(255,255,255,0.1)', color: 'rgba(255,255,255,0.75)' }} dir="rtl" />
            <div className="flex items-center gap-1.5 px-3 py-1.5"
              style={{ borderRadius: 'var(--radius)', background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(255,255,255,0.1)' }}>
              <Link size={12} style={{ color: 'rgba(255,255,255,0.35)', flexShrink: 0 }} />
              <input value={draftUrl} onChange={e => setDraftUrl(e.target.value)}
                onKeyDown={e => e.key === 'Enter' && saveEdit(e)}
                placeholder="https://skool.com/..."
                className="flex-1 bg-transparent text-xs outline-none"
                style={{ color: 'rgba(255,255,255,0.7)', minWidth: 0 }} dir="ltr" />
            </div>
            <button onClick={saveEdit}
              className="flex items-center gap-1.5 px-3 py-1.5 text-xs transition hover:opacity-90 w-full justify-center"
              style={{ borderRadius: 'var(--radius)', fontWeight: 700, background: 'rgba(99,204,89,0.2)', border: '1px solid rgba(99,204,89,0.4)', color: 'var(--st-good)' }}>
              <Check size={13} /> שמור
            </button>
          </div>
        ) : (
          <>
            <div className="px-4 pt-3 pb-4">
              <div className="flex items-center gap-2">
                <span className="text-xl font-bold text-white leading-tight">
                  {level.badge !== null && level.badge !== undefined ? (
                    <><span style={{ fontSize: '1.1em', fontWeight: 900, letterSpacing: '0.02em' }}>LEVEL {level.badge}</span>{' — '}</>
                  ) : ''}{displayName}
                </span>
              </div>
              <p className="text-xs mt-1.5 leading-snug" style={{ color: 'rgba(255,255,255,0.4)' }}>{displayDesc}</p>

              <div className="mt-4">
                <div className="flex items-center justify-between mb-2">
                  <span className="text-xs" style={{ color: 'rgba(255,255,255,0.35)' }}>
                    {lessonCount > 0 ? `${completedCount}/${lessonCount} שיעורים` : '—'}
                  </span>
                  {lessonCount > 0 && (
                    <span className="text-xs" style={{ fontWeight: 600, color: pct > 0 ? 'var(--yellow)' : 'rgba(255,255,255,0.25)' }}>
                      {pct}%
                    </span>
                  )}
                </div>
                <div className="h-[6px] rounded-full relative" style={{ background: 'rgba(255,255,255,0.08)' }}>
                  <div className="absolute top-0 right-0 h-full rounded-full transition-all duration-500"
                    style={{ width: `${pct}%`, background: 'var(--yellow)' }} />
                </div>
              </div>
            </div>

            {isAdmin && (
              <div className="absolute bottom-3 left-3 flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity"
                onClick={e => e.stopPropagation()}>
                <button onClick={startEdit}
                  className="flex items-center gap-1 px-2 py-1 text-xs hover:opacity-90"
                  style={{ borderRadius: 'var(--radius)', fontWeight: 600, background: 'rgba(255,255,255,0.08)', border: '1px solid rgba(255,255,255,0.12)', color: 'rgba(255,255,255,0.6)' }}>
                  <Pencil size={11} /> ערוך
                </button>
                <button ref={moreBtnRef} onClick={handleMoreBtn}
                  className="flex items-center justify-center px-2 py-1 text-xs hover:opacity-90"
                  style={{ borderRadius: 'var(--radius)', fontWeight: 600, background: moreMenuOpen ? 'rgba(255,255,255,0.12)' : 'rgba(255,255,255,0.08)', border: '1px solid rgba(255,255,255,0.12)', color: 'rgba(255,255,255,0.6)' }}>
                  ⋯
                </button>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}

// ── Add level card ────────────────────────────────────────────
function AddLevelCard({ onClick }) {
  return (
    <button
      onClick={onClick}
      className="group relative flex flex-col items-center justify-center transition-all hover:border-white/20"
      style={{ width: '100%', aspectRatio: '4 / 3', borderRadius: 'var(--radius)', border: '2px dashed rgba(255,255,255,0.12)', background: 'rgba(255,255,255,0.02)', cursor: 'pointer' }}>
      <div className="flex flex-col items-center gap-3 transition-transform group-hover:scale-105">
        <div className="w-12 h-12 flex items-center justify-center"
          style={{ borderRadius: 'var(--radius)', background: 'rgba(255,255,255,0.06)', border: '1px solid rgba(255,255,255,0.12)' }}>
          <Plus size={22} style={{ color: 'rgba(255,255,255,0.4)' }} />
        </div>
        <div className="text-center">
          <div className="text-sm font-bold" style={{ color: 'rgba(255,255,255,0.5)' }}>הוסף שלב חדש</div>
          <div className="text-xs mt-0.5" style={{ color: 'rgba(255,255,255,0.3)' }}>יצירת שלב נוסף במסלול</div>
        </div>
      </div>
    </button>
  );
}

// ── Add level modal ───────────────────────────────────────────
function AddLevelModal({ onClose, onSave }) {
  const [name, setName]   = useState('');
  const [desc, setDesc]   = useState('');
  const [saving, setSaving] = useState(false);

  async function handleSave() {
    if (!name.trim()) return;
    setSaving(true);
    await onSave({ name: name.trim(), description: desc.trim() });
    setSaving(false);
    onClose();
  }

  return (
    <ModalPortal>
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 m-sheet"
      style={{ background: 'rgba(0,0,0,0.65)' }}
      onClick={e => e.target === e.currentTarget && onClose()}>
      <div className="w-full max-w-md p-6 space-y-4 m-box" dir="rtl"
        style={{ borderRadius: 'var(--radius)', background: 'rgb(var(--bg-surface))', border: '1px solid rgba(255,255,255,0.12)' }}>
        <div className="flex items-center justify-between m-head">
          <h2 className="text-lg font-bold text-white">הוסף שלב חדש</h2>
          <button onClick={onClose} aria-label="סגירה" className="m-close" style={{ color: 'rgba(255,255,255,0.4)', fontSize: 18, lineHeight: 1 }}>✕</button>
        </div>
        <div>
          <label className="text-xs block mb-1" style={{ color: 'rgba(255,255,255,0.4)' }}>שם השלב *</label>
          <input autoFocus value={name} onChange={e => setName(e.target.value)}
            onKeyDown={e => e.key === 'Enter' && handleSave()}
            placeholder="לדוגמה: השלב המתקדם"
            className="w-full px-3 py-2 text-sm text-white outline-none"
            style={{ borderRadius: 'var(--radius)', background: 'rgba(255,255,255,0.07)', border: '1px solid rgba(255,255,255,0.15)' }} dir="rtl" />
        </div>
        <div>
          <label className="text-xs block mb-1" style={{ color: 'rgba(255,255,255,0.4)' }}>תיאור קצר</label>
          <input value={desc} onChange={e => setDesc(e.target.value)}
            onKeyDown={e => e.key === 'Enter' && handleSave()}
            placeholder="תיאור קצר של השלב"
            className="w-full px-3 py-2 text-sm outline-none"
            style={{ borderRadius: 'var(--radius)', background: 'rgba(255,255,255,0.07)', border: '1px solid rgba(255,255,255,0.1)', color: 'rgba(255,255,255,0.75)' }} dir="rtl" />
        </div>
        <p className="text-xs" style={{ color: 'rgba(255,255,255,0.3)' }}>
          השלב יהיה נעול לתלמידים כברירת מחדל. תוכל להוסיף תמונה ולהגדיר POSI אחרי היצירה.
        </p>
        <div className="flex gap-2 pt-1">
          <button onClick={handleSave} disabled={!name.trim() || saving}
            className="flex items-center gap-1.5 px-4 py-2 text-sm disabled:opacity-40 btn-primary"
            style={{ fontWeight: 600 }}>
            {saving ? <Loader size={13} className="animate-spin" /> : <Plus size={13} />} צור שלב
          </button>
          <button onClick={onClose} className="px-4 py-2 text-sm"
            style={{ borderRadius: 'var(--radius)', color: 'rgba(255,255,255,0.4)' }}>ביטול</button>
        </div>
      </div>
    </div>
    </ModalPortal>
  );
}

// ── Page ──────────────────────────────────────────────────────
export default function ContentLibrary() {
  const isAdmin = useIsAdmin();
  const dialog  = useDialog();
  const { user } = useUser();
  const { getToken } = useAuth();
  const [serverData,       setServerData]       = useState({});
  const [dbModules,        setDbModules]        = useState([]);
  const [lessonCounts,     setLessonCounts]     = useState({});
  const [completionCounts, setCompletionCounts] = useState({});
  const [loading,          setLoading]          = useState(true);
  const [accessModules,    setAccessModules]    = useState(null);
  const [showAddModal,     setShowAddModal]     = useState(false);
  // { key, x, y } = fixed-position ⋯ menu
  const [moreMenu, setMoreMenu] = useState(null);

  useEffect(() => { loadData(); }, [user?.id]);

  // Close ⋯ menu on outside click
  useEffect(() => {
    if (!moreMenu) return;
    const handler = () => setMoreMenu(null);
    window.addEventListener('click', handler);
    return () => window.removeEventListener('click', handler);
  }, [moreMenu]);

  async function loadData() {
    const userId = user?.id;

    const [
      { data: clData },
      { data: modules },
      { data: lessons },
      { data: completions },
    ] = await Promise.all([
      supabase.from('content_library').select('*'),
      supabase.from('training_modules').select('key, title, sort_order').order('sort_order'),
      supabase.from('training_lessons').select('id, module_key'),
      userId
        ? supabase.from('lesson_completions').select('lesson_id').eq('user_id', userId)
        : Promise.resolve({ data: [] }),
    ]);

    if (clData) {
      const map = {};
      clData.forEach(row => { map[row.key] = row; });
      setServerData(map);
    }

    if (modules) setDbModules(modules);

    if (lessons) {
      const counts = {};
      lessons.forEach(l => { counts[l.module_key] = (counts[l.module_key] || 0) + 1; });
      setLessonCounts(counts);

      if (completions?.length) {
        const lessonModule = {};
        lessons.forEach(l => { lessonModule[l.id] = l.module_key; });
        const cc = {};
        completions.forEach(c => {
          const mk = lessonModule[c.lesson_id];
          if (mk) cc[mk] = (cc[mk] || 0) + 1;
        });
        setCompletionCounts(cc);
      }
    }

    setLoading(false);

    if (userId) {
      try {
        const token = await getToken().catch(() => null);
        const accRes = await fetch('/api/posi/my/access', { headers: { Authorization: `Bearer ${token}` } });
        if (accRes.ok) {
          const accData = await accRes.json();
          setAccessModules(accData.legacy ? null : (accData.modules || []));
        }
      } catch (_) {}
    }
  }

  // ── Admin callbacks ────────────────────────────────────────
  async function saveText(key, { name, description, url }) {
    // Name the card showed before this edit, and whether the stage already had a custom card name.
    const prevName      = serverData[key]?.name || LEVELS_MAP[key]?.name || dbModules.find(m => m.key === key)?.title;
    const hadCustomName = !!serverData[key]?.name;
    const { error } = await supabase.from('content_library').upsert(
      { key, name, description, url, updated_at: new Date().toISOString() },
      { onConflict: 'key' }
    );
    if (error) { alert('שגיאה בשמירה: ' + error.message); return; }
    setServerData(prev => ({ ...prev, [key]: { ...prev[key], key, name, description, url } }));
    // The stage page, the lesson page, NaveAI and POSI read the stage name from training_modules.title,
    // so a rename here must reach it too (content_library.name alone only changes this card).
    // Editing only the description of a card that still shows its built-in name leaves the title alone;
    // a card with a custom name brings the title in line with it on every save.
    const title = name?.trim();
    const renamed = title && (hadCustomName || title !== prevName);
    if (renamed && dbModules.some(m => m.key === key && m.title !== title)) {
      const { data: rows, error: tErr } = await supabase
        .from('training_modules').update({ title }).eq('key', key).select('key');
      if (tErr || !rows?.length) { alert('השם נשמר בכרטיס, אבל לא בעמוד השלב' + (tErr ? ': ' + tErr.message : '')); return; }
      setDbModules(prev => prev.map(m => m.key === key ? { ...m, title } : m));
    }
  }

  async function uploadImage(key, file) {
    try {
      const blob = await compressImageToBlob(file);
      const path = `${key}.jpg`;
      const { error: upErr } = await supabase.storage
        .from('content-library')
        .upload(path, blob, { upsert: true, contentType: 'image/jpeg' });
      if (upErr) {
        await dialog.alert(`שגיאה בהעלאת תמונה: ${upErr.message}`);
        return;
      }
      const { data: { publicUrl } } = supabase.storage.from('content-library').getPublicUrl(path);
      const imageUrl = `${publicUrl}?v=${Date.now()}`;
      await supabase.from('content_library').upsert(
        { key, image_url: imageUrl, image_pos_x: 50, image_pos_y: 50, updated_at: new Date().toISOString() },
        { onConflict: 'key' }
      );
      setServerData(prev => ({ ...prev, [key]: { ...prev[key], key, image_url: imageUrl, image_pos_x: 50, image_pos_y: 50 } }));
    } catch (err) {
      await dialog.alert(`שגיאה: ${err.message}`);
    }
  }

  async function removeImage(key) {
    await supabase.storage.from('content-library').remove([`${key}.jpg`]);
    await supabase.from('content_library').upsert(
      { key, image_url: null, updated_at: new Date().toISOString() },
      { onConflict: 'key' }
    );
    setServerData(prev => ({ ...prev, [key]: { ...prev[key], image_url: null } }));
  }

  async function saveImagePos(key, { x, y }) {
    await supabase.from('content_library').upsert(
      { key, image_pos_x: x, image_pos_y: y, updated_at: new Date().toISOString() },
      { onConflict: 'key' }
    );
    setServerData(prev => ({ ...prev, [key]: { ...prev[key], image_pos_x: x, image_pos_y: y } }));
  }

  async function reorderModule(key, dir) {
    const idx = dbModules.findIndex(m => m.key === key);
    const swapIdx = idx + dir;
    if (swapIdx < 0 || swapIdx >= dbModules.length) return;
    const a = dbModules[idx];
    const b = dbModules[swapIdx];
    await Promise.all([
      supabase.from('training_modules').update({ sort_order: b.sort_order }).eq('key', a.key),
      supabase.from('training_modules').update({ sort_order: a.sort_order }).eq('key', b.key),
    ]);
    await loadData();
  }

  async function deleteModule(key) {
    const { count } = await supabase
      .from('training_lessons').select('*', { count: 'exact', head: true }).eq('module_key', key);
    const name = serverData[key]?.name || LEVELS_MAP[key]?.name || key;
    const confirmed = await dialog.confirm(
      `למחוק את השלב "${name}"?\n\n${count || 0} שיעורים יימחקו לצמיתות.\n\nפעולה זו אינה הפיכה.`
    );
    if (!confirmed) return;
    await supabase.from('training_lessons').delete().eq('module_key', key);
    await supabase.from('training_modules').delete().eq('key', key);
    await supabase.from('content_library').delete().eq('key', key);
    await loadData();
  }

  async function addModule({ name, description }) {
    const maxOrder = dbModules.length > 0 ? Math.max(...dbModules.map(m => m.sort_order || 0)) : 0;
    const key = `module-${Date.now()}`;
    await supabase.from('training_modules').insert({ key, title: name, sort_order: maxOrder + 1 });
    await supabase.from('content_library').upsert({ key, name, description, updated_at: new Date().toISOString() }, { onConflict: 'key' });
    await loadData();
  }

  // Build ordered display list from DB modules, using LEVELS as visual templates
  const orderedLevels = dbModules.length > 0
    ? dbModules.map(m => LEVELS_MAP[m.key] || {
        key: m.key, badge: null,
        name: serverData[m.key]?.name || m.title || m.key,
        description: serverData[m.key]?.description || '',
        bg: '#2a3040', type: 'character', character: '📚', charSize: 64, dot: null,
      })
    : LEVELS;

  return (
    <div className="w-full space-y-6" dir="rtl">
      <div className="mb-2">
        <h1 style={{ fontSize: '2.2rem', fontWeight: 900, color: 'white', lineHeight: 1.1, letterSpacing: '-0.02em', marginBottom: 4 }}>
          ספריית תכנים
        </h1>
        <p className="text-sm" style={{ color: 'rgba(255,255,255,0.35)' }}>
          בחר שלב כדי להיכנס לשיעורים
        </p>
      </div>

      {loading ? (
        <div className="flex items-center justify-center py-20">
          <Loader size={28} className="animate-spin" style={{ color: 'rgba(255,255,255,0.3)' }} />
        </div>
      ) : (
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-4 w-full" dir="rtl">
          {orderedLevels.map((level, idx) => (
            <LevelCard
              key={level.key}
              level={level}
              isAdmin={isAdmin}
              data={serverData[level.key]}
              onSaveText={saveText}
              onUploadImage={uploadImage}
              onRemoveImage={removeImage}
              onSaveImagePos={saveImagePos}
              lessonCount={lessonCounts[level.key] || 0}
              completedCount={completionCounts[level.key] || 0}
              locked={accessModules !== null && !isAdmin && !accessModules.includes(level.key)}
              onMoveUp={isAdmin && idx > 0 ? () => reorderModule(level.key, -1) : null}
              onMoveDown={isAdmin && idx < orderedLevels.length - 1 ? () => reorderModule(level.key, 1) : null}
              onDelete={isAdmin ? () => deleteModule(level.key) : null}
              moreMenuOpen={moreMenu?.key === level.key}
              onMoreMenu={(key, rect) => setMoreMenu(rect ? { key, x: rect.left, y: rect.bottom + 4 } : null)}
            />
          ))}
          {isAdmin && <AddLevelCard onClick={() => setShowAddModal(true)} />}
        </div>
      )}

      {/* Fixed-position ⋯ dropdown — renders outside overflow-hidden cards */}
      {moreMenu && (
        <div
          className="fixed z-50 shadow-xl py-1"
          style={{ top: moreMenu.y, left: moreMenu.x, borderRadius: 'var(--radius)', background: 'rgb(var(--bg-chrome))', border: '1px solid rgba(255,255,255,0.12)', minWidth: 170 }}
          onClick={e => e.stopPropagation()}>
          {orderedLevels.findIndex(l => l.key === moreMenu.key) > 0 && (
            <MoreMenuBtn icon={<ChevronUp size={12} />} label="הזז למעלה" onClick={() => { reorderModule(moreMenu.key, -1); setMoreMenu(null); }} />
          )}
          {orderedLevels.findIndex(l => l.key === moreMenu.key) < orderedLevels.length - 1 && (
            <MoreMenuBtn icon={<ChevronDown size={12} />} label="הזז למטה" onClick={() => { reorderModule(moreMenu.key, 1); setMoreMenu(null); }} />
          )}
          <div style={{ height: 1, background: 'rgba(255,255,255,0.08)', margin: '4px 0' }} />
          <MoreMenuBtn icon={<Trash2 size={12} />} label="מחק שלב" danger onClick={() => { deleteModule(moreMenu.key); setMoreMenu(null); }} />
        </div>
      )}

      {showAddModal && (
        <AddLevelModal
          onClose={() => setShowAddModal(false)}
          onSave={addModule}
        />
      )}
    </div>
  );
}

function MoreMenuBtn({ icon, label, danger, onClick }) {
  return (
    <button onClick={onClick}
      className="w-full flex items-center gap-2 px-3 py-1.5 text-sm text-right transition-colors hover:bg-white/5"
      style={{ color: danger ? 'var(--st-bad)' : 'rgba(255,255,255,0.75)' }}>
      <span className="flex-none">{icon}</span>
      {label}
    </button>
  );
}
