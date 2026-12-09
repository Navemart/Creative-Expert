import { useState, useEffect, useRef, useCallback } from 'react';
import { useTrackPage } from '../hooks/useTrack.js';
import { useUser, useClerk } from '@clerk/clerk-react';
import { supabase } from '../lib/supabase.js';
import {
  User, Briefcase, Users, TrendingUp, Mic2, FolderOpen,
  Globe, Instagram,
  Check, Loader2, LogOut, Plus, Trash2,
  ChevronDown, ChevronUp, Star, Upload, FileText,
  AlertCircle, Eye, EyeOff, RefreshCw,
} from 'lucide-react';

// ── Options ──────────────────────────────────────────────────────
const PROFESSIONAL_ROLES = ['מעצב מותגים', 'מעצב גרפי', 'בונה אתרים', 'מעצב UX/UI', 'מעצב דיגיטל', 'אחר'];
const MARKETING_CHANNELS = ['אינסטגרם', 'לינקדאין', 'פייסבוק', 'יוטיוב', 'אתר / SEO', 'פנייה יזומה', 'קהילות', 'אחר', 'לא משווק כרגע'];
const LEAD_SOURCES_LIST  = ['המלצות', 'תוכן אורגני', 'לקוחות חוזרים', 'פנייה יזומה', 'פרסום ממומן', 'אחר'];
const BRAND_PERSONALITY  = ['ישיר', 'מקצועי', 'קליל', 'מצחיק', 'אישי', 'נועז', 'חינוכי', 'מעורר השראה', 'אחר'];
const FILE_CATEGORIES    = ['כללי', 'עליי והעסק', 'לקוחות', 'הצעות ושירותים', 'שיווק ומכירות', 'קול ומותג'];
const ACCEPTED_TYPES     = '.pdf,.docx,.doc,.txt,.md,.csv,.rtf';

// Columns the student may read from their own student_profiles row. The database grants SELECT on
// these columns only (server/migrations/secure_student_profiles_columns.sql), so select('*') would
// fail; admin-only fields (admin_notes, total_paid, member_status, …) are never read here.
const PROFILE_FIELDS = [
  'user_id', 'updated_at', 'first_name', 'last_name', 'business_name', 'website', 'instagram', 'bio',
  'ctx_professional_roles', 'ctx_experience_years', 'ctx_business_description', 'ctx_specialization',
  'ctx_unique_strengths', 'ctx_professional_approach', 'ctx_ideal_customer', 'ctx_customer_problems',
  'ctx_desired_outcomes', 'ctx_buying_triggers', 'ctx_customer_beliefs', 'ctx_customer_objections',
  'ctx_customer_language', 'ctx_bad_fit_customers', 'ctx_offers', 'ctx_marketing_channels', 'ctx_lead_sources',
  'ctx_sales_process_desc', 'ctx_marketing_approach', 'ctx_sales_philosophy', 'ctx_common_sales_objections',
  'ctx_brand_personality', 'ctx_brand_values', 'ctx_professional_beliefs', 'ctx_contrarian_opinions',
  'ctx_personal_stories', 'ctx_writing_examples', 'ctx_voice_boundaries',
].join(', ');

// ── Tab definitions ──────────────────────────────────────────────
const TABS = [
  {
    id: 'about', icon: User, color: 'var(--st-good)', label: 'עליי והעסק',
    intro: 'בוא נתחיל מלהכיר אותך, את המומחיות שלך ואת העסק שבנית.',
    basicKeys:  ['_name_section', 'ctx_professional_roles', 'ctx_experience_years', 'ctx_business_description', 'ctx_specialization'],
    expandKeys: ['ctx_unique_strengths', 'ctx_professional_approach'],
  },
  {
    id: 'customers', icon: Users, color: '#818cf8', label: 'הלקוחות שלי',
    intro: 'ככל שנבין טוב יותר את הלקוחות שלך, נוכל ליצור מסרים שימשכו בדיוק את האנשים הנכונים.',
    basicKeys:  ['ctx_ideal_customer', 'ctx_customer_problems', 'ctx_desired_outcomes'],
    expandKeys: ['ctx_buying_triggers', 'ctx_customer_beliefs', 'ctx_customer_objections', 'ctx_customer_language', 'ctx_bad_fit_customers'],
  },
  {
    id: 'offers', icon: Briefcase, color: 'var(--st-warn)', label: 'ההצעות שלי',
    intro: 'כאן NaveAI ילמד מה אתה מוכר — ובעיקר איזה ערך אמיתי הלקוחות שלך מקבלים.',
    basicKeys: [], expandKeys: [], dynamic: true,
  },
  {
    id: 'marketing', icon: TrendingUp, color: '#38bdf8', label: 'שיווק ומכירות',
    intro: 'בוא נבין את הגישה השיווקית והמכירתית של העסק שלך.',
    basicKeys:  ['ctx_marketing_channels', 'ctx_lead_sources', 'ctx_sales_process_desc'],
    expandKeys: ['ctx_marketing_approach', 'ctx_sales_philosophy', 'ctx_common_sales_objections'],
  },
  {
    id: 'voice', icon: Mic2, color: '#e879f9', label: 'הקול שלי',
    intro: 'NaveAI צריך ללמוד לא רק מה אתה אומר, אלא גם איך אתה אומר את זה ובמה אתה מאמין.',
    basicKeys:  ['ctx_brand_personality', 'ctx_brand_values', 'ctx_professional_beliefs'],
    expandKeys: ['ctx_contrarian_opinions', 'ctx_personal_stories', 'ctx_writing_examples', 'ctx_voice_boundaries'],
  },
  {
    id: 'files', icon: FolderOpen, color: 'var(--yellow)', label: 'ספריית קבצים',
    intro: 'העלה מסמכים שמכילים מידע רלוונטי לעסק שלך — NaveAI ישתמש בהם כשיצטרך.',
    basicKeys: [], expandKeys: [], filesTab: true,
  },
];

const newOffer = () => ({
  id: crypto.randomUUID(),
  offer_name: '', offer_audience: '', offer_problem: '', offer_outcome: '',
  offer_deliverables: '', offer_process: '', offer_price: '', offer_proof: '',
  isPrimary: false,
});

// ── Helper components ────────────────────────────────────────────
function AutoSaveStatus({ saving, saved, saveError }) {
  if (!saving && !saved && !saveError) return null;
  if (saveError) return (
    <span className="flex items-center gap-1.5 text-xs" style={{ color: 'var(--st-bad)' }}>
      <AlertCircle size={12} />שגיאה בשמירה
    </span>
  );
  return (
    <span className="flex items-center gap-1.5 text-xs"
      style={{ color: saved ? 'var(--yellow)' : 'rgba(255,255,255,0.3)' }}>
      {saving ? <><Loader2 size={12} className="animate-spin" />שומר...</>
              : <><Check size={12} />נשמר</>}
    </span>
  );
}

function CompletionDot({ tab, ctx, offers }) {
  let filled = 0;
  (tab.basicKeys || []).forEach(k => {
    if (k.startsWith('_')) return; // skip pseudo-keys
    if (k === 'ctx_offers') { if (offers.length > 0 && offers[0].offer_name) filled++; }
    else if (['ctx_professional_roles', 'ctx_marketing_channels', 'ctx_brand_personality'].includes(k)) {
      if ((ctx[k] || []).length > 0) filled++;
    } else if ((ctx[k] || '').toString().trim().length > 2) filled++;
  });
  const realKeys = (tab.basicKeys || []).filter(k => !k.startsWith('_'));
  if (filled === 0) return null;
  const complete = filled >= realKeys.length;
  return <span style={{ width: 6, height: 6, borderRadius: '50%', background: complete ? 'var(--st-good)' : 'rgba(255,255,255,0.3)', display: 'inline-block', flexShrink: 0 }} />;
}

function MultiSelect({ options, value = [], onChange }) {
  const toggle = opt => onChange(value.includes(opt) ? value.filter(o => o !== opt) : [...value, opt]);
  return (
    <div className="flex flex-wrap gap-2">
      {options.map(opt => {
        const on = value.includes(opt);
        return (
          <button key={opt} type="button" onClick={() => toggle(opt)}
            className="px-3 py-1.5 text-xs font-medium transition-all"
            style={{
              borderRadius: 'var(--radius)',
              background: on ? 'rgba(253,211,36,0.15)' : 'rgb(var(--bg-elevated))',
              color: on ? 'var(--yellow)' : 'rgba(255,255,255,0.5)',
              border: `1px solid ${on ? 'rgba(253,211,36,0.35)' : 'rgba(255,255,255,0.08)'}`,
            }}>{opt}</button>
        );
      })}
    </div>
  );
}

function TA({ value, onChange, ph, rows = 3 }) {
  return (
    <textarea value={value || ''} onChange={e => onChange(e.target.value)}
      placeholder={ph} rows={rows} className="textarea-ds" style={{ resize: 'vertical', lineHeight: 1.7 }} />
  );
}

function DynList({ items = [], onChange, ph, addLabel }) {
  const add    = () => onChange([...items, { id: crypto.randomUUID(), text: '' }]);
  const remove = id => onChange(items.filter(i => i.id !== id));
  const update = (id, text) => onChange(items.map(i => i.id === id ? { ...i, text } : i));
  return (
    <div className="space-y-2">
      {items.map((item, idx) => (
        <div key={item.id} className="flex gap-2">
          <textarea value={item.text} onChange={e => update(item.id, e.target.value)}
            placeholder={`${ph} ${idx + 1}`} rows={3}
            className="textarea-ds" style={{ resize: 'vertical', lineHeight: 1.7, flex: 1 }} />
          <button type="button" onClick={() => remove(item.id)}
            className="flex-none p-2 transition hover:bg-red-500/10"
            style={{ color: 'rgba(255,255,255,0.2)', border: '1px solid rgba(255,255,255,0.07)', alignSelf: 'flex-start', marginTop: 2, borderRadius: 'var(--radius)' }}>
            <Trash2 size={13} />
          </button>
        </div>
      ))}
      <button type="button" onClick={add}
        className="flex items-center gap-1.5 text-xs font-medium px-3 py-2 transition hover:bg-white/[0.06]"
        style={{ color: 'rgba(255,255,255,0.4)', border: '1px dashed rgba(255,255,255,0.12)', borderRadius: 'var(--radius)' }}>
        <Plus size={12} /> {addLabel}
      </button>
    </div>
  );
}

function FR({ label, hint, ex, children }) {
  return (
    <div>
      <p className="text-sm font-medium mb-0.5" style={{ color: 'rgba(255,255,255,0.85)' }}>{label}</p>
      {hint && <p className="text-xs mb-1.5" style={{ color: 'rgba(255,255,255,0.35)', lineHeight: 1.5 }}>{hint}</p>}
      {ex && <p className="text-xs mb-2 italic" style={{ color: 'rgba(255,255,255,0.22)', lineHeight: 1.5 }}>למשל: {ex}</p>}
      {children}
    </div>
  );
}

function ExpandSection({ children }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="mt-2">
      <button type="button" onClick={() => setOpen(o => !o)}
        className="flex items-center gap-2 w-full text-xs font-medium py-3 transition"
        style={{ color: 'rgba(255,255,255,0.35)', borderTop: '1px solid rgba(255,255,255,0.07)' }}>
        {open ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
        רוצה ש-NaveAI יכיר אותך עוד יותר?
        <span style={{ color: 'rgba(255,255,255,0.2)' }}>שדות אופציונליים</span>
      </button>
      {open && <div className="space-y-6 pt-2">{children}</div>}
    </div>
  );
}

// ── Offer card ───────────────────────────────────────────────────
function OfferCard({ offer, index, onUpdate, onDelete, onSetPrimary, isOnly }) {
  const [open, setOpen] = useState(index === 0);
  const s = key => val => onUpdate({ ...offer, [key]: val });
  return (
    <div className="overflow-hidden"
      style={{ borderRadius: 'var(--radius)', border: `1px solid ${offer.isPrimary ? 'rgba(253,211,36,0.35)' : 'rgba(255,255,255,0.08)'}`, background: 'rgb(var(--bg-elevated))' }}>
      <div className="flex items-center gap-3 px-4 py-3">
        <button type="button" onClick={() => setOpen(o => !o)} className="flex-1 flex items-center gap-2"
          style={{ color: offer.offer_name ? 'rgba(255,255,255,0.85)' : 'rgba(255,255,255,0.35)' }}>
          {open ? <ChevronUp size={13} className="flex-none" /> : <ChevronDown size={13} className="flex-none" />}
          <span className="text-sm font-medium">{offer.offer_name || `הצעה ${index + 1}`}</span>
        </button>
        {offer.isPrimary && (
          <span className="text-xs px-2 py-0.5 rounded-full"
            style={{ background: 'rgba(253,211,36,0.15)', color: 'var(--yellow)' }}>ראשית</span>
        )}
        {!offer.isPrimary && (
          <button type="button" onClick={onSetPrimary} title="הגדר כהצעה ראשית"
            className="p-1 rounded transition hover:bg-white/[0.06]" style={{ color: 'rgba(255,255,255,0.2)' }}>
            <Star size={13} />
          </button>
        )}
        {!isOnly && (
          <button type="button" onClick={onDelete}
            className="p-1 rounded transition hover:bg-red-500/10" style={{ color: 'rgba(255,255,255,0.2)' }}>
            <Trash2 size={13} />
          </button>
        )}
      </div>
      {open && (
        <div className="px-4 pb-4 space-y-4 border-t" style={{ borderColor: 'rgba(255,255,255,0.07)' }}>
          <div className="pt-3 space-y-4">
            <FR label="שם השירות / ההצעה">
              <input value={offer.offer_name} onChange={e => s('offer_name')(e.target.value)}
                placeholder='למשל: "חבילת מיתוג מלאה"' className="input-ds" />
            </FR>
            <FR label="למי ההצעה מיועדת?" hint="סוג לקוח, תחום, שלב עסקי.">
              <TA value={offer.offer_audience} onChange={s('offer_audience')} rows={2}
                ph="עצמאים בתחום הבריאות שרוצים להיות זכירים..." />
            </FR>
            <FR label="איזו בעיה מרכזית ההצעה פותרת?">
              <TA value={offer.offer_problem} onChange={s('offer_problem')} rows={2}
                ph="הלקוח לא נראה מקצועי מספיק ומאבד עסקאות בגלל המראה הוויזואלי..." />
            </FR>
            <FR label="איזו תוצאה ההצעה נועדה לייצר?" hint="מה הלקוח מרוויח בפועל.">
              <TA value={offer.offer_outcome} onChange={s('offer_outcome')} rows={2}
                ph="זהות ויזואלית שבנויה למשוך לקוחות — לא רק משהו שנראה יפה..." />
            </FR>
            <FR label="מה כלול בפועל?">
              <TA value={offer.offer_deliverables} onChange={s('offer_deliverables')} rows={3}
                ph="לוגו + מדריך מותג + 3 תבניות סושיאל + דף נחיתה..." />
            </FR>
            <FR label="מחיר או טווח מחירים">
              <input value={offer.offer_price} onChange={e => s('offer_price')(e.target.value)}
                placeholder="₪8,000–₪12,000" className="input-ds" />
            </FR>
          </div>
          <ExpandSection>
            <FR label="איך נראה תהליך העבודה?" hint="מהפנייה הראשונה ועד המסירה.">
              <TA value={offer.offer_process} onChange={s('offer_process')} rows={3}
                ph="פגישת גילוי → הצעה → קיק-אוף → 3 ספרינטים → מסירה ועריכות..." />
            </FR>
            <FR label="תוצאות, עדויות וקייס סטאדיז" hint="רק תוצאות אמיתיות שכבר קרו.">
              <TA value={offer.offer_proof} onChange={s('offer_proof')} rows={3}
                ph="דנה עברה מ-₪4,500 ל-₪18,000 לפרויקט אחרי המיתוג איתי..." />
            </FR>
          </ExpandSection>
        </div>
      )}
    </div>
  );
}

// ── Files tab ────────────────────────────────────────────────────
function FilesTab({ userId }) {
  const [files, setFiles]       = useState([]);
  const [loading, setLoading]   = useState(true);
  const [uploading, setUploading] = useState(false);
  const [editId, setEditId]     = useState(null);
  const fileInputRef            = useRef(null);

  const load = useCallback(async () => {
    if (!userId) return;
    const { data } = await supabase.from('student_files').select('*')
      .eq('user_id', userId).order('uploaded_at', { ascending: false });
    setFiles(data || []);
    setLoading(false);
  }, [userId]);

  useEffect(() => { load(); }, [load]);

  async function handleUpload(e) {
    const selected = Array.from(e.target.files || []);
    if (!selected.length) return;
    setUploading(true);
    for (const file of selected) {
      try {
        const ext = file.name.split('.').pop().toLowerCase();
        const isText = ['txt', 'md', 'csv', 'rtf'].includes(ext);
        const path = `${userId}/${Date.now()}_${file.name}`;
        const { error: upErr } = await supabase.storage.from('context-files').upload(path, file);
        if (upErr) throw upErr;
        let textContent = null, status = 'pending';
        if (isText && file.size < 300_000) { textContent = await file.text(); status = 'ready'; }
        await supabase.from('student_files').insert({
          user_id: userId, file_name: file.name, file_type: ext,
          storage_path: path, text_content: textContent,
          processing_status: status, category: 'כללי',
        });
      } catch (err) { console.error('upload:', err); }
    }
    await load();
    setUploading(false);
    e.target.value = '';
  }

  async function deleteFile(file) {
    if (!confirm(`למחוק את "${file.file_name}"?`)) return;
    if (file.storage_path) await supabase.storage.from('context-files').remove([file.storage_path]);
    await supabase.from('student_files').delete().eq('id', file.id);
    setFiles(f => f.filter(x => x.id !== file.id));
  }

  async function updateFile(id, patch) {
    await supabase.from('student_files').update({ ...patch, updated_at: new Date().toISOString() }).eq('id', id);
    setFiles(f => f.map(x => x.id === id ? { ...x, ...patch } : x));
  }

  const statusMap = {
    pending:    { label: 'ממתין לעיבוד', color: '#f59e0b', bg: 'rgba(245,158,11,0.12)' },
    processing: { label: 'מעבד...',       color: '#38bdf8', bg: 'rgba(56,189,248,0.12)' },
    ready:      { label: 'מוכן',          color: 'var(--st-good)', bg: 'rgba(99,204,89,0.12)' },
    failed:     { label: 'נכשל',          color: 'var(--st-bad)', bg: 'rgba(239,79,64,0.12)' },
  };

  if (loading) return <div className="flex justify-center py-8"><Loader2 size={20} className="animate-spin" style={{ color: 'rgba(255,255,255,0.2)' }} /></div>;

  return (
    <div className="space-y-4">
      <div className="flex flex-col items-center justify-center gap-3 py-10 cursor-pointer transition hover:bg-white/[0.03]"
        style={{ borderRadius: 'var(--radius)', border: '2px dashed rgba(255,255,255,0.12)' }}
        onClick={() => fileInputRef.current?.click()}>
        {uploading
          ? <><Loader2 size={20} className="animate-spin" style={{ color: 'rgba(255,255,255,0.3)' }} /><p className="text-sm" style={{ color: 'rgba(255,255,255,0.4)' }}>מעלה...</p></>
          : <><Upload size={20} style={{ color: 'rgba(255,255,255,0.3)' }} />
              <p className="text-sm font-medium" style={{ color: 'rgba(255,255,255,0.5)' }}>גרור קבצים לכאן, או לחץ להעלאה</p>
              <p className="text-xs" style={{ color: 'rgba(255,255,255,0.25)' }}>PDF · DOCX · TXT · MD · CSV</p></>}
        <input ref={fileInputRef} type="file" multiple accept={ACCEPTED_TYPES} onChange={handleUpload} style={{ display: 'none' }} />
      </div>

      <div className="flex gap-2 px-3 py-2.5" style={{ borderRadius: 'var(--radius)', background: 'rgba(56,189,248,0.06)', border: '1px solid rgba(56,189,248,0.12)' }}>
        <AlertCircle size={13} className="flex-none mt-0.5" style={{ color: '#38bdf8' }} />
        <p className="text-xs leading-relaxed" style={{ color: 'rgba(255,255,255,0.4)' }}>
          קבצי TXT ו-MD נקראים מיידית. קבצי PDF ו-DOCX יהיו זמינים ל-NaveAI לאחר עיבוד שרת.
        </p>
      </div>

      {files.length === 0
        ? <p className="text-center py-8 text-sm" style={{ color: 'rgba(255,255,255,0.2)' }}>עוד לא הועלו קבצים</p>
        : files.map(file => {
            const s = statusMap[file.processing_status] || statusMap.pending;
            return (
              <div key={file.id} className="px-4 py-3"
                style={{ borderRadius: 'var(--radius)', background: 'rgb(var(--bg-elevated))', border: '1px solid rgba(255,255,255,0.08)' }}>
                <div className="flex items-start gap-3">
                  <FileText size={15} className="flex-none mt-0.5" style={{ color: 'rgba(255,255,255,0.3)' }} />
                  <div className="flex-1 min-w-0">
                    {editId === file.id
                      ? <input defaultValue={file.file_name} autoFocus
                          onBlur={e => { updateFile(file.id, { file_name: e.target.value }); setEditId(null); }}
                          className="input-ds" style={{ padding: '3px 8px', fontSize: '0.8rem', marginBottom: 4 }} />
                      : <p className="text-sm font-medium text-white truncate cursor-pointer hover:opacity-70"
                          onClick={() => setEditId(file.id)}>{file.file_name}</p>}
                    <div className="flex flex-wrap items-center gap-2 mt-1">
                      <span className="text-xs px-2 py-0.5 rounded-full font-medium" style={{ background: s.bg, color: s.color }}>{s.label}</span>
                      <select value={file.category || 'כללי'} onChange={e => updateFile(file.id, { category: e.target.value })}
                        className="select-ds" style={{ padding: '2px 6px', fontSize: '0.75rem' }}>
                        {FILE_CATEGORIES.map(c => <option key={c} value={c}>{c}</option>)}
                      </select>
                      <span className="text-xs" style={{ color: 'rgba(255,255,255,0.2)' }}>{new Date(file.uploaded_at).toLocaleDateString('he-IL')}</span>
                    </div>
                    {editId === `desc_${file.id}`
                      ? <input defaultValue={file.description || ''} placeholder="תיאור קצר..." autoFocus
                          onBlur={e => { updateFile(file.id, { description: e.target.value }); setEditId(null); }}
                          className="input-ds" style={{ padding: '3px 8px', fontSize: '0.75rem', marginTop: 6 }} />
                      : <p className="text-xs mt-1 cursor-pointer hover:opacity-70"
                          style={{ color: file.description ? 'rgba(255,255,255,0.35)' : 'rgba(255,255,255,0.18)' }}
                          onClick={() => setEditId(`desc_${file.id}`)}>
                          {file.description || 'הוסף תיאור...'}
                        </p>}
                  </div>
                  <div className="flex items-center gap-1 flex-none">
                    <button type="button" onClick={() => updateFile(file.id, { is_active: !file.is_active })}
                      title={file.is_active ? 'פעיל ב-NaveAI' : 'לא פעיל'} className="p-1.5 transition hover:bg-white/[0.06]" style={{ borderRadius: 'var(--radius)' }}
                      style={{ color: file.is_active ? 'var(--st-good)' : 'rgba(255,255,255,0.2)' }}>
                      {file.is_active ? <Eye size={14} /> : <EyeOff size={14} />}
                    </button>
                    {file.processing_status === 'failed' && (
                      <button type="button" onClick={() => updateFile(file.id, { processing_status: 'pending' })}
                        className="p-1.5 transition hover:bg-white/[0.06]" style={{ borderRadius: 'var(--radius)', color: 'rgba(255,255,255,0.3)' }}>
                        <RefreshCw size={14} />
                      </button>
                    )}
                    <button type="button" onClick={() => deleteFile(file)}
                      className="p-1.5 transition hover:bg-red-500/10" style={{ borderRadius: 'var(--radius)', color: 'rgba(255,255,255,0.2)' }}>
                      <Trash2 size={14} />
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
    </div>
  );
}

// ── Main ─────────────────────────────────────────────────────────
export default function Settings() {
  useTrackPage('הגדרות');
  const { user }    = useUser();
  const { signOut } = useClerk();
  const userId      = user?.id;

  const [activeTab, setActiveTab] = useState('about');

  const [form, setForm] = useState({
    first_name: '', last_name: '', business_name: '', website: '', instagram: '', bio: '',
  });

  const [ctx, setCtx] = useState({
    ctx_experience_years: '',
    ctx_business_description: '', ctx_specialization: '', ctx_unique_strengths: '', ctx_professional_approach: '',
    ctx_ideal_customer: '', ctx_customer_problems: '', ctx_desired_outcomes: '',
    ctx_buying_triggers: '', ctx_customer_beliefs: '', ctx_customer_objections: '', ctx_customer_language: '', ctx_bad_fit_customers: '',
    ctx_lead_sources: '', ctx_sales_process_desc: '', ctx_marketing_approach: '', ctx_sales_philosophy: '', ctx_common_sales_objections: '',
    ctx_brand_values: '', ctx_professional_beliefs: '', ctx_contrarian_opinions: '', ctx_voice_boundaries: '',
  });

  const [ctxProfessionalRoles, setCtxProfessionalRoles] = useState([]);
  const [ctxMarketingChannels, setCtxMarketingChannels] = useState([]);
  const [ctxBrandPersonality,  setCtxBrandPersonality]  = useState([]);
  const [offers,          setOffers]          = useState([newOffer()]);
  const [personalStories, setPersonalStories] = useState([]);
  const [writingExamples, setWritingExamples] = useState([]);

  const [loading,  setLoading]  = useState(true);
  const [dataReady, setDataReady] = useState(false); // guard: don't auto-save before load
  const [saving,    setSaving]    = useState(false);
  const [saved,     setSaved]     = useState(false);
  const [saveError, setSaveError] = useState(false);
  const debRef    = useRef(null);
  const latestRef = useRef({});

  useEffect(() => {
    latestRef.current = { form, ctx, ctxProfessionalRoles, ctxMarketingChannels, ctxBrandPersonality, offers, personalStories, writingExamples };
  });

  useEffect(() => {
    if (!user) return;
    setForm(f => ({ ...f, first_name: user.firstName || '', last_name: user.lastName || '' }));
  }, [user]);

  useEffect(() => {
    if (!userId) return;
    // Try user_id first, fall back to clerk_user_id
    const loadProfile = async () => {
      // Fetch most recently updated row for this user
      const { data: rows, error: loadErr } = await supabase
        .from('student_profiles').select(PROFILE_FIELDS)
        .eq('user_id', userId)
        .order('updated_at', { ascending: false })
        .limit(1);
      if (loadErr) console.error('[Settings] load error:', loadErr);
      let d = rows?.[0] || null;
      if (d) {
        setForm(f => ({
          ...f,
          first_name:    d.first_name    || f.first_name,
          last_name:     d.last_name     || f.last_name,
          business_name: d.business_name || '',
          website:       d.website       || '',
          instagram:     d.instagram     || '',
          bio:           d.bio           || '',
        }));
        setCtx(c => Object.fromEntries(Object.keys(c).map(k => [k, d[k] || ''])));
        setCtxProfessionalRoles(d.ctx_professional_roles || d.ctx_professional_role || []);
        setCtxMarketingChannels(d.ctx_marketing_channels || []);
        setCtxBrandPersonality(Array.isArray(d.ctx_brand_personality) ? d.ctx_brand_personality : (d.ctx_brand_voice || []));
        const so = d.ctx_offers; if (Array.isArray(so) && so.length) setOffers(so);
        const ss = d.ctx_personal_stories; if (Array.isArray(ss) && ss.length) setPersonalStories(ss);
        const se = d.ctx_writing_examples; if (Array.isArray(se) && se.length) setWritingExamples(se);
      }
      setLoading(false);
      setDataReady(true); // only now allow auto-save
    };
    loadProfile();
  }, [userId]);

  const save = useCallback(async s => {
    if (!userId) return;
    setSaving(true);
    const { error } = await supabase.from('student_profiles').upsert({
      user_id: userId,
      email:   user?.primaryEmailAddress?.emailAddress || '',
      ...s.form,
      ...s.ctx,
      ctx_professional_roles:  s.ctxProfessionalRoles,
      ctx_marketing_channels:  s.ctxMarketingChannels,
      ctx_brand_personality:   s.ctxBrandPersonality,
      ctx_offers:              s.offers,
      ctx_personal_stories:    s.personalStories,
      ctx_writing_examples:    s.writingExamples,
      updated_at: new Date().toISOString(),
    }, { onConflict: 'user_id' });
    setSaving(false);
    if (error) {
      console.error('[Settings] save error:', error);
      setSaveError(true);
      setTimeout(() => setSaveError(false), 3000);
    } else {
      setSaved(true);
      setTimeout(() => setSaved(false), 2000);
    }
  }, [userId, user]);

  const trigger = useCallback(() => {
    if (!dataReady) return; // never save before data is loaded
    clearTimeout(debRef.current);
    debRef.current = setTimeout(() => save(latestRef.current), 1200);
  }, [save, dataReady]);

  const setC = key => val => { setCtx(c => ({ ...c, [key]: val })); trigger(); };
  const setF = key => val => { setForm(f => ({ ...f, [key]: val })); trigger(); };

  if (loading) return (
    <div className="flex items-center justify-center min-h-[50vh]">
      <Loader2 size={24} className="animate-spin" style={{ color: 'rgba(255,255,255,0.2)' }} />
    </div>
  );

  const ctxForDot = { ...ctx, ctx_professional_roles: ctxProfessionalRoles, ctx_marketing_channels: ctxMarketingChannels, ctx_brand_personality: ctxBrandPersonality };

  // ── field renderer ───────────────────────────────────────────
  const renderField = key => {
    switch (key) {
      // ── pseudo: name + business basic info ──
      case '_name_section': return (
        <div key={key} className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <FR label="שם פרטי">
            <input className="input-ds" value={form.first_name} onChange={e => setF('first_name')(e.target.value)} placeholder="השם הפרטי" />
          </FR>
          <FR label="שם משפחה">
            <input className="input-ds" value={form.last_name} onChange={e => setF('last_name')(e.target.value)} placeholder="שם משפחה" />
          </FR>
          <FR label="שם העסק / מותג">
            <input className="input-ds" value={form.business_name} onChange={e => setF('business_name')(e.target.value)} placeholder="Studio Name" />
          </FR>
          <FR label="קצת עליך" hint="2–3 משפטים על מי אתה">
            <input className="input-ds" value={form.bio} onChange={e => setF('bio')(e.target.value)} placeholder="מעצב עם 5 שנות ניסיון, מתמחה ב..." />
          </FR>
          <FR label="אתר אינטרנט">
            <div style={{ position: 'relative' }}>
              <Globe size={13} style={{ position: 'absolute', top: '50%', right: 12, transform: 'translateY(-50%)', color: 'rgba(255,255,255,0.25)', pointerEvents: 'none' }} />
              <input className="input-ds" style={{ paddingRight: 36 }} value={form.website} onChange={e => setF('website')(e.target.value)} placeholder="www.yoursite.com" dir="ltr" />
            </div>
          </FR>
          <FR label="אינסטגרם">
            <div style={{ position: 'relative' }}>
              <Instagram size={13} style={{ position: 'absolute', top: '50%', right: 12, transform: 'translateY(-50%)', color: 'rgba(255,255,255,0.25)', pointerEvents: 'none' }} />
              <input className="input-ds" style={{ paddingRight: 36 }} value={form.instagram} onChange={e => setF('instagram')(e.target.value)} placeholder="@yourhandle" dir="ltr" />
            </div>
          </FR>
        </div>
      );
      // ── Tab 1 ──
      case 'ctx_professional_roles': return (
        <FR key={key} label="מה אתה עושה?" hint="אפשר לבחור יותר מאחד.">
          <MultiSelect options={PROFESSIONAL_ROLES} value={ctxProfessionalRoles} onChange={v => { setCtxProfessionalRoles(v); trigger(); }} />
        </FR>
      );
      case 'ctx_experience_years': return (
        <FR key={key} label="כמה שנים אתה בתחום?">
          <input type="number" value={ctx.ctx_experience_years} onChange={e => setC('ctx_experience_years')(e.target.value)}
            placeholder="5" className="input-ds" style={{ width: 120 }} />
        </FR>
      );
      case 'ctx_business_description': return (
        <FR key={key} label="איך היית מתאר את העסק שלך?" hint="2–4 משפטים, כאילו מסביר לחבר."
          ex='"אני בונה אתרי תדמית לעסקי שירות שרוצים להיראות מקצועיים יותר ולייצר יותר פניות."'>
          <TA value={ctx.ctx_business_description} onChange={setC('ctx_business_description')} rows={3} />
        </FR>
      );
      case 'ctx_specialization': return (
        <FR key={key} label="התמחות מקצועית" hint="באילו פרויקטים, תעשיות או סוגי פתרונות אתה מתמחה?">
          <TA value={ctx.ctx_specialization} onChange={setC('ctx_specialization')} rows={2}
            ph="מיתוג לקלינאים ומטפלים, אתרים ל-B2B, אפליקציות מובייל..." />
        </FR>
      );
      case 'ctx_unique_strengths': return (
        <FR key={key} label="חוזקות ויכולות ייחודיות" hint="במה אתה טוב במיוחד, מעבר ליכולת העיצובית?">
          <TA value={ctx.ctx_unique_strengths} onChange={setC('ctx_unique_strengths')} rows={2}
            ph="מבין את צד העסק, לא רק את הויזואל. מסביר מה אני עושה ולמה..." />
        </FR>
      );
      case 'ctx_professional_approach': return (
        <FR key={key} label="הגישה המקצועית שלי" hint="איך אתה עובד עם לקוחות? מה מייחד את שיטת העבודה שלך?">
          <TA value={ctx.ctx_professional_approach} onChange={setC('ctx_professional_approach')} rows={3}
            ph="אני מתחיל כל פרויקט ממחקר עמוק לפני שאני נוגע בפוטושופ..." />
        </FR>
      );
      // ── Tab 2 ──
      case 'ctx_ideal_customer': return (
        <FR key={key} label="מי הלקוח שאתה הכי רוצה לעבוד איתו?" hint="סוג עסק, תחום, גודל, שלב עסקי."
          ex='"בעלי עסקים בתחום הבריאות עם עסק פעיל שרוצים לשדרג את המותג שלהם."'>
          <TA value={ctx.ctx_ideal_customer} onChange={setC('ctx_ideal_customer')} rows={3} />
        </FR>
      );
      case 'ctx_customer_problems': return (
        <FR key={key} label="מהן הבעיות המרכזיות שלו?">
          <TA value={ctx.ctx_customer_problems} onChange={setC('ctx_customer_problems')} rows={3}
            ph="לא נראה מקצועי מספיק, מאבד לקוחות בגלל נוכחות ויזואלית חלשה..." />
        </FR>
      );
      case 'ctx_desired_outcomes': return (
        <FR key={key} label="מה הוא באמת רוצה להשיג?" hint="מעבר לקבלת לוגו או אתר.">
          <TA value={ctx.ctx_desired_outcomes} onChange={setC('ctx_desired_outcomes')} rows={3}
            ph="שלקוחות ייתנו לו יותר אמון, שיוכל לגבות יותר, שיתייחסו אליו כאל מומחה..." />
        </FR>
      );
      case 'ctx_buying_triggers': return (
        <FR key={key} label="מה גורם לו לחפש פתרון?">
          <TA value={ctx.ctx_buying_triggers} onChange={setC('ctx_buying_triggers')} rows={2}
            ph="פתח עסק חדש, איבד עסקה גדולה, ראה מתחרה שנראה טוב יותר..." />
        </FR>
      );
      case 'ctx_customer_beliefs': return (
        <FR key={key} label="באילו אמונות שגויות הוא מחזיק?" hint="תפיסות שמגבילות אותו — שאתה יכול לאתגר.">
          <TA value={ctx.ctx_customer_beliefs} onChange={setC('ctx_customer_beliefs')} rows={2}
            ph='"לוגו זה לא חשוב" / "האתר שלי בסדר" / "לקוחות בוחרים לפי מחיר"...' />
        </FR>
      );
      case 'ctx_customer_objections': return (
        <FR key={key} label="אילו חששות והתנגדויות יש לו לפני קנייה?">
          <TA value={ctx.ctx_customer_objections} onChange={setC('ctx_customer_objections')} rows={2}
            ph='"זה יקר לי" / "אני לא בטוח שאני צריך" / "כבר עשיתי אחד ולא עזר"...' />
        </FR>
      );
      case 'ctx_customer_language': return (
        <FR key={key} label="באילו מילים ומשפטים הוא מתאר את הבעיות שלו?" hint="ציטוטים אמיתיים בלבד.">
          <TA value={ctx.ctx_customer_language} onChange={setC('ctx_customer_language')} rows={3}
            ph='"אני לא נראה כמו שאני רוצה שיראו אותי" / "האתר שלי מביך אותי"...' />
        </FR>
      );
      case 'ctx_bad_fit_customers': return (
        <FR key={key} label="מי אינו לקוח מתאים עבורך?">
          <TA value={ctx.ctx_bad_fit_customers} onChange={setC('ctx_bad_fit_customers')} rows={2}
            ph="לקוחות שמחפשים רק לוגו זול, עסקים שלא מוכנים להשקיע..." />
        </FR>
      );
      // ── Tab 4 ──
      case 'ctx_marketing_channels': return (
        <FR key={key} label="ערוצי השיווק המרכזיים שלך" hint="בחר את כל הפלטפורמות הרלוונטיות.">
          <MultiSelect options={MARKETING_CHANNELS} value={ctxMarketingChannels} onChange={v => { setCtxMarketingChannels(v); trigger(); }} />
        </FR>
      );
      case 'ctx_lead_sources': return (
        <FR key={key} label="איך לקוחות בדרך כלל מגיעים אליך?">
          <select value={ctx.ctx_lead_sources} onChange={e => setC('ctx_lead_sources')(e.target.value)} className="select-ds">
            <option value="">בחר...</option>
            {LEAD_SOURCES_LIST.map(o => <option key={o} value={o}>{o}</option>)}
          </select>
        </FR>
      );
      case 'ctx_sales_process_desc': return (
        <FR key={key} label="איך נראה תהליך המכירה שלך?" hint="מהפנייה הראשונה ועד סגירת העסקה.">
          <TA value={ctx.ctx_sales_process_desc} onChange={setC('ctx_sales_process_desc')} rows={3}
            ph="פנייה ראשונית → שיחת גילוי 30 דק' → שליחת הצעה → מעקב → סגירה..." />
        </FR>
      );
      case 'ctx_marketing_approach': return (
        <FR key={key} label="מה הגישה שלך לשיווק וליצירת תוכן?">
          <TA value={ctx.ctx_marketing_approach} onChange={setC('ctx_marketing_approach')} rows={3}
            ph="אני מאמין בתוכן שמלמד ולא רק מוכר. כל פוסט שלי מגיע מניסיון אמיתי..." />
        </FR>
      );
      case 'ctx_sales_philosophy': return (
        <FR key={key} label="איך אתה מעדיף להציג ולמכור את השירותים שלך?">
          <TA value={ctx.ctx_sales_philosophy} onChange={setC('ctx_sales_philosophy')} rows={3}
            ph="אני לא מוכר — אני עוזר ללקוח להבין אם אנחנו מתאימים זה לזה..." />
        </FR>
      );
      case 'ctx_common_sales_objections': return (
        <FR key={key} label="אילו התנגדויות נפוצות חוזרות בשיחות מכירה?">
          <TA value={ctx.ctx_common_sales_objections} onChange={setC('ctx_common_sales_objections')} rows={2}
            ph='"זה יקר לי" / "אני צריך לחשוב על זה" / "יש לי כבר עיצוב"...' />
        </FR>
      );
      // ── Tab 5 ──
      case 'ctx_brand_personality': return (
        <FR key={key} label="האישיות וסגנון התקשורת שלך" hint="בחר הכל שמתאים לך.">
          <MultiSelect options={BRAND_PERSONALITY} value={ctxBrandPersonality} onChange={v => { setCtxBrandPersonality(v); trigger(); }} />
        </FR>
      );
      case 'ctx_brand_values': return (
        <FR key={key} label="אילו ערכים ואמונות מנחים אותך?">
          <TA value={ctx.ctx_brand_values} onChange={setC('ctx_brand_values')} rows={3}
            ph="שקיפות, עבודה מדויקת, תוצאות ולא סתם עיצוב יפה..." />
        </FR>
      );
      case 'ctx_professional_beliefs': return (
        <FR key={key} label="במה אתה מאמין מבחינה מקצועית?">
          <TA value={ctx.ctx_professional_beliefs} onChange={setC('ctx_professional_beliefs')} rows={3}
            ph="אני מאמין שמעצב טוב חייב להבין עסקים לפני שהוא מבין עיצוב..." />
        </FR>
      );
      case 'ctx_contrarian_opinions': return (
        <FR key={key} label="עם אילו גישות מקובלות בתעשייה אתה לא מסכים?">
          <TA value={ctx.ctx_contrarian_opinions} onChange={setC('ctx_contrarian_opinions')} rows={3}
            ph='"כולם אומרים שצריך פורטפוליו ענק — אני חושב שלקוח אחד טוב עדיף על 50 דוגמאות."' />
        </FR>
      );
      case 'ctx_personal_stories': return (
        <FR key={key} label="סיפורים וחוויות שעיצבו אותך" hint="אמיתיים בלבד — כל אחד בנפרד.">
          <DynList items={personalStories} onChange={v => { setPersonalStories(v); trigger(); }}
            ph="סיפור" addLabel="הוסף סיפור" />
        </FR>
      );
      case 'ctx_writing_examples': return (
        <FR key={key} label="דוגמאות לתוכן שכתבת" hint="הדבק פוסטים, כיתובים או ריילס שמייצגים את הקול שלך.">
          <DynList items={writingExamples} onChange={v => { setWritingExamples(v); trigger(); }}
            ph="דוגמת תוכן" addLabel="הוסף דוגמה" />
        </FR>
      );
      case 'ctx_voice_boundaries': return (
        <FR key={key} label="אילו סגנונות, מילים או ביטויים לא מתאימים לך?">
          <TA value={ctx.ctx_voice_boundaries} onChange={setC('ctx_voice_boundaries')} rows={2}
            ph='לא משתמש בקלישאות כמו "פתרונות הוליסטיים" או בסלנג מוגזם...' />
        </FR>
      );
      default: return null;
    }
  };

  const curTab = TABS.find(t => t.id === activeTab);

  return (
    <div className="w-full h-full flex flex-col" dir="rtl">

      {/* Header */}
      <div className="flex items-center justify-between mb-6 flex-shrink-0">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold text-white">הגדרות</h1>
          <p className="text-sm mt-1" style={{ color: 'rgba(255,255,255,0.4)' }}>פרופיל אישי וחדר קונטקסט ל-NaveAI</p>
        </div>
        <div className="flex items-center gap-3">
          <AutoSaveStatus saving={saving} saved={saved} saveError={saveError} />
          <button onClick={() => signOut({ redirectUrl: '/' })} className="btn-danger flex items-center gap-1.5">
            <LogOut size={14} /> התנתקות
          </button>
        </div>
      </div>

      {/* Tab bar — 6 tabs only */}
      <div className="flex gap-0 mb-8 flex-shrink-0 overflow-x-auto"
        style={{ borderBottom: '1px solid rgba(255,255,255,0.08)' }}>
        {TABS.map(tab => (
          <button key={tab.id} onClick={() => setActiveTab(tab.id)}
            className="flex items-center gap-2 px-5 py-3.5 text-sm font-semibold whitespace-nowrap flex-none transition-colors"
            style={{
              color: activeTab === tab.id ? 'white' : 'rgba(255,255,255,0.4)',
              borderBottom: activeTab === tab.id ? `2px solid ${tab.color}` : '2px solid transparent',
              marginBottom: -1, background: 'transparent',
            }}>
            <tab.icon size={14} style={{ color: activeTab === tab.id ? tab.color : 'currentColor', flexShrink: 0 }} />
            {tab.label}
            {!tab.filesTab && !tab.dynamic && (
              <CompletionDot tab={tab} ctx={ctxForDot} offers={offers} />
            )}
          </button>
        ))}
      </div>

      {/* Content */}
      <div className="flex-1 min-h-0 overflow-y-auto">
        {curTab && (
          <div className="max-w-3xl pb-12">
            <p className="text-sm mb-8" style={{ color: 'rgba(255,255,255,0.4)', lineHeight: 1.6 }}>{curTab.intro}</p>

            {/* Files */}
            {curTab.filesTab && <FilesTab userId={userId} />}

            {/* Offers — dynamic cards */}
            {curTab.dynamic && (
              <div className="space-y-3">
                {offers.map((offer, i) => (
                  <OfferCard key={offer.id} offer={offer} index={i}
                    isOnly={offers.length === 1}
                    onUpdate={u => { setOffers(offers.map(o => o.id === offer.id ? u : o)); trigger(); }}
                    onDelete={() => { setOffers(offers.filter(o => o.id !== offer.id)); trigger(); }}
                    onSetPrimary={() => { setOffers(offers.map(o => ({ ...o, isPrimary: o.id === offer.id }))); trigger(); }}
                  />
                ))}
                <button type="button" onClick={() => { setOffers([...offers, newOffer()]); trigger(); }}
                  className="flex items-center gap-2 w-full py-3 text-sm font-medium transition hover:bg-white/[0.04] justify-center"
                  style={{ borderRadius: 'var(--radius)', border: '1px dashed rgba(255,255,255,0.12)', color: 'rgba(255,255,255,0.4)' }}>
                  <Plus size={13} /> הוסף שירות נוסף
                </button>
              </div>
            )}

            {/* Regular tabs */}
            {!curTab.dynamic && !curTab.filesTab && (
              <div className="space-y-6">
                {curTab.basicKeys.map(renderField)}
                {curTab.expandKeys.length > 0 && (
                  <ExpandSection>{curTab.expandKeys.map(renderField)}</ExpandSection>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
