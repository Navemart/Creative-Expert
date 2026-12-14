// NaveAI admin (Phase 7, minimal for beta): usage and costs, conversations and failures, export,
// kill switch and caps. Data: /api/admin/nave-ai/* (server/routes/adminNaveAi.js). No AI calls.
import { useState, useEffect, useCallback } from 'react';
import { useUser, useAuth } from '@clerk/clerk-react';
import { RefreshCw, Download, X, AlertTriangle } from 'lucide-react';

const ADMIN_ID = import.meta.env.VITE_ADMIN_USER_ID;
const API = '/api/admin/nave-ai';

const usd = (n) => (n == null ? '—' : `$${Number(n).toFixed(n < 1 ? 4 : 2)}`);
const num = (n) => (n == null ? '—' : Number(n).toLocaleString('he-IL'));
const pct = (n) => (n == null ? '—' : `${Math.round(n * 100)}%`);
const when = (iso) => (iso ? new Date(iso).toLocaleString('he-IL', { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' }) : '—');
const dayStr = (d) => d.toISOString().slice(0, 10);

const FAILURE_LABELS = { refusal: 'סירוב', leak_suppressed: 'דליפה נחסמה', error: 'שגיאה', no_output: 'ללא תשובה', max_tokens: 'נחתכה' };

const cell = { padding: '9px 12px', fontSize: '0.75rem', color: 'rgba(255,255,255,0.75)', borderBottom: '1px solid rgba(255,255,255,0.05)', verticalAlign: 'middle', whiteSpace: 'nowrap', textAlign: 'right' };
const th = { ...cell, color: 'rgba(255,255,255,0.35)', fontWeight: 600, background: 'rgb(var(--bg-elevated))' };
const box = { borderRadius: 8, border: '1px solid rgba(255,255,255,0.08)', overflow: 'hidden' };
const btn = (active) => ({ padding: '6px 14px', borderRadius: 8, fontSize: '0.875rem', fontWeight: 600, cursor: 'pointer', border: '1px solid rgba(255,255,255,0.12)', background: active ? 'rgba(253,211,36,0.15)' : 'transparent', color: active ? 'var(--yellow)' : 'rgba(255,255,255,0.5)' });
const input = { padding: '6px 10px', borderRadius: 8, border: '1px solid rgba(255,255,255,0.12)', background: 'rgb(var(--bg-surface))', color: 'white', fontSize: '0.75rem', outline: 'none' };

function Table({ cols, rows, onRow, empty = 'אין נתונים' }) {
  return (
    <div style={box}><div style={{ overflowX: 'auto' }}>
      <table style={{ width: '100%', borderCollapse: 'collapse' }}>
        <thead><tr>{cols.map(c => <th key={c.label} style={th}>{c.label}</th>)}</tr></thead>
        <tbody>
          {rows.length === 0 ? (
            <tr><td colSpan={cols.length} style={{ ...cell, textAlign: 'center', color: 'rgba(255,255,255,0.3)', padding: 32 }}>{empty}</td></tr>
          ) : rows.map((r, i) => (
            <tr key={r.key || r.thread_id || i} onClick={onRow ? () => onRow(r) : undefined} style={{ cursor: onRow ? 'pointer' : 'default' }} className={onRow ? 'hover:bg-white/5' : ''}>
              {cols.map(c => <td key={c.label} style={{ ...cell, ...(c.style || {}) }}>{c.render(r)}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div></div>
  );
}

function Stat({ label, value, warn }) {
  return (
    <div style={{ ...box, padding: '12px 16px', minWidth: 130 }}>
      <div style={{ fontSize: '0.75rem', color: 'rgba(255,255,255,0.4)' }}>{label}</div>
      <div style={{ fontSize: '1.25rem', fontWeight: 700, color: warn ? 'var(--st-bad)' : 'white', marginTop: 2 }}>{value}</div>
    </div>
  );
}

// Source links for documents in the knowledge library (playbooks, workshops). A document without a link
// stays plain text in the mentor's answers; new documents appear here automatically.
function SourcesTab({ call, setError }) {
  const [rows, setRows] = useState(null);
  const [kinds, setKinds] = useState({});
  const [drafts, setDrafts] = useState({});
  const [q, setQ] = useState('');
  const [onlyMissing, setOnlyMissing] = useState(false);
  const [saved, setSaved] = useState(null);

  useEffect(() => {
    call('/sources').then(r => r.json()).then(d => { setRows(d.sources || []); setKinds(d.kinds || {}); }).catch(e => setError(e.message));
  }, [call, setError]);

  const val = (r) => drafts[r.id] || { source_url: r.source_url || '', source_kind: r.source_kind || 'playbook' };
  const dirty = (r) => { const v = val(r); return v.source_url.trim() !== (r.source_url || '') || v.source_kind !== (r.source_kind || 'playbook'); };
  const edit = (r, patch) => setDrafts(d => ({ ...d, [r.id]: { ...val(r), ...patch } }));
  async function save(r) {
    setError('');
    try {
      const updated = await call(`/sources/${r.id}`, { method: 'PUT', body: JSON.stringify(val(r)) }).then(x => x.json());
      setRows(rs => rs.map(x => (x.id === r.id ? updated : x)));
      setDrafts(d => { const n = { ...d }; delete n[r.id]; return n; });
      setSaved(r.id); setTimeout(() => setSaved(s => (s === r.id ? null : s)), 2000);
    } catch (e) { setError(e.message); }
  }

  if (!rows) return null;
  const shown = rows.filter(r => (!q || r.title.includes(q)) && (!onlyMissing || !r.source_url));
  return (
    <>
      <p className="mb-3" style={{ fontSize: '0.8125rem', color: 'rgba(255,255,255,0.55)', maxWidth: 760 }}>
        קישור מקור לכל מסמך בספריית הידע. כש-NaveAI מפנה למסמך עם קישור, התלמיד מקבל כפתור עם שם המקור וסוגו; מסמך בלי קישור מוצג כטקסט.
        הזינו רק קישור שכל תלמיד יכול לפתוח: <span dir="ltr">https://…</span> או נתיב פנימי באפליקציה (למשל <span dir="ltr">/recordings</span>).
      </p>
      <div className="flex flex-wrap items-center gap-3 mb-4">
        <input value={q} onChange={e => setQ(e.target.value)} placeholder="חיפוש לפי שם" style={{ ...input, width: 220 }} aria-label="חיפוש לפי שם" />
        <label className="flex items-center gap-2" style={{ fontSize: '0.75rem', color: 'rgba(255,255,255,0.6)' }}>
          <input type="checkbox" checked={onlyMissing} onChange={e => setOnlyMissing(e.target.checked)} /> רק בלי קישור
        </label>
        <span style={{ fontSize: '0.75rem', color: 'rgba(255,255,255,0.4)' }}>{rows.filter(r => r.source_url).length} מתוך {rows.length} עם קישור</span>
      </div>
      <div style={{ ...box, overflowX: 'auto' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse' }}>
          <thead><tr>{['מסמך', 'סוג', 'קישור', ''].map(h => <th key={h} style={th}>{h}</th>)}</tr></thead>
          <tbody>
            {shown.map(r => (
              <tr key={r.id} style={{ opacity: r.is_active === false ? 0.45 : 1 }}>
                <td style={{ ...cell, whiteSpace: 'normal', minWidth: 220 }}>{r.title}{r.is_active === false && ' (לא פעיל)'}</td>
                <td style={cell}>
                  <select value={val(r).source_kind} onChange={e => edit(r, { source_kind: e.target.value })} style={{ ...input, width: 110 }} aria-label={`סוג: ${r.title}`}>
                    {Object.entries(kinds).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
                  </select>
                </td>
                <td style={{ ...cell, width: '45%' }}>
                  <input dir="ltr" value={val(r).source_url} onChange={e => edit(r, { source_url: e.target.value })} placeholder="https://…" style={{ ...input, width: '100%' }} aria-label={`קישור: ${r.title}`} />
                </td>
                <td style={cell}>
                  {saved === r.id ? <span style={{ color: 'var(--st-good)' }}>נשמר</span> : (
                    <button onClick={() => save(r)} disabled={!dirty(r)}
                      style={{ padding: '6px 14px', borderRadius: 8, background: dirty(r) ? 'var(--yellow)' : 'rgba(255,255,255,0.06)', color: dirty(r) ? 'var(--navy)' : 'rgba(255,255,255,0.3)', fontWeight: 700, fontSize: '0.75rem', border: 'none', cursor: dirty(r) ? 'pointer' : 'default' }}>שמירה</button>
                  )}
                </td>
              </tr>
            ))}
            {!shown.length && <tr><td colSpan={4} style={{ ...cell, textAlign: 'center', color: 'rgba(255,255,255,0.35)' }}>אין מסמכים</td></tr>}
          </tbody>
        </table>
      </div>
    </>
  );
}

export default function AdminNaveAI() {
  const { user } = useUser();
  const { getToken } = useAuth();
  const isAdmin = user?.id === ADMIN_ID;

  const [tab, setTab] = useState('usage');
  const [filters, setFilters] = useState(() => ({ from: dayStr(new Date(Date.now() - 29 * 864e5)), to: dayStr(new Date()), userId: '' }));
  const [usage, setUsage] = useState(null);
  const [threads, setThreads] = useState([]);
  const [failuresOnly, setFailuresOnly] = useState(false);
  const [open, setOpen] = useState(null);       // conversation being read
  const [settings, setSettings] = useState(null);
  const [draft, setDraft] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const call = useCallback(async (path, init = {}) => {
    const token = await getToken().catch(() => null);
    const res = await fetch(`${API}${path}`, { ...init, headers: { Authorization: `Bearer ${token}`, ...(init.body ? { 'Content-Type': 'application/json' } : {}) } });
    if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || `HTTP ${res.status}`);
    return res;
  }, [getToken]);

  const qs = (extra = {}) => {
    const p = new URLSearchParams({ from: filters.from, to: filters.to, ...extra });
    if (filters.userId) p.set('userId', filters.userId);
    return p.toString();
  };

  const load = useCallback(async () => {
    setLoading(true); setError('');
    try {
      const [u, t, s] = await Promise.all([
        call(`/usage?${qs()}`).then(r => r.json()),
        call(`/threads?${qs(failuresOnly ? { failures: '1' } : {})}`).then(r => r.json()),
        call('/settings').then(r => r.json()),
      ]);
      setUsage(u); setThreads(t.threads || []); setSettings(s);
      setDraft({ enabled: s.enabled, monthlyBudget: s.monthlyBudget });
    } catch (e) { setError(e.message); }
    setLoading(false);
  }, [call, filters, failuresOnly]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { if (isAdmin) load(); }, [isAdmin, failuresOnly]); // eslint-disable-line react-hooks/exhaustive-deps

  async function openThread(id) {
    setTab('threads'); setOpen({ loading: true });
    try { setOpen(await call(`/threads/${id}`).then(r => r.json())); } catch (e) { setOpen(null); setError(e.message); }
  }

  async function download(format) {
    try {
      const blob = await call(`/export?${qs({ format })}`).then(r => r.blob());
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `nave-ai-usage_${filters.from}_${filters.to}.${format}`;
      a.click(); URL.revokeObjectURL(a.href);
    } catch (e) { setError(e.message); }
  }

  function exportThread() {
    const t = open.thread;
    const md = [`# ${t.title}`, `תלמיד/ה: ${t.student || t.user_id} · נוצרה ${when(t.created_at)}`, '',
      ...open.messages.map(m => `**${m.role === 'user' ? 'תלמיד/ה' : 'NaveAI'}** · ${when(m.created_at)}${m.failed ? ` · ⚠️ ${FAILURE_LABELS[m.stop_reason] || 'כשל'}` : ''}\n\n${m.content || '(אין תוכן)'}\n`)].join('\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([md], { type: 'text/markdown;charset=utf-8' }));
    a.download = `nave-ai-conversation_${t.id.slice(0, 8)}.md`;
    a.click(); URL.revokeObjectURL(a.href);
  }

  async function toggleLibrary(open) {
    if (!window.confirm(open ? 'לפתוח את ספריית התכנים לכל התלמידים? כל תלמיד יראה רק את השלבים שפתוחים לו.' : 'לנעול את ספריית התכנים לכל התלמידים?')) return;
    setError('');
    try {
      const r = await call('/library', { method: 'PUT', body: JSON.stringify({ open }) }).then(x => x.json());
      setSettings(prev => ({ ...prev, libraryOpen: r.libraryOpen }));
    } catch (e) { setError(e.message); }
  }

  async function saveSettings(patch) {
    setError('');
    try {
      const s = await call('/settings', { method: 'PUT', body: JSON.stringify(patch) }).then(r => r.json());
      setSettings(prev => ({ ...prev, ...s })); setDraft(d => ({ ...d, ...s }));
    } catch (e) { setError(e.message); }
  }

  if (!isAdmin) return <div style={{ color: 'rgba(255,255,255,0.4)', padding: 40, textAlign: 'center' }}>גישה מוגבלת</div>;

  const T = usage?.totals;
  const students = usage?.byStudent || [];

  return (
    <div dir="rtl" style={{ maxWidth: 1400, margin: '0 auto' }}>
      <div className="flex items-center justify-between mb-5 flex-wrap gap-3">
        <div>
          <h1 style={{ fontSize: '1.5rem', fontWeight: 700, color: 'white' }}>NaveAI — ניהול</h1>
          <p style={{ fontSize: '0.875rem', color: 'rgba(255,255,255,0.4)', marginTop: 2 }}>
            {settings && (settings.enabled && !settings.envDisabled
              ? <span style={{ color: 'var(--st-good)' }}>פעיל לתלמידים</span>
              : <span style={{ color: 'var(--st-bad)' }}>מושבת לתלמידים</span>)}
            {settings && <> · החודש {usd(settings.spend.month)} מתוך {usd(settings.monthlyBudget)}</>}
          </p>
        </div>
        <div className="flex items-center gap-2">
          {[['usage', 'שימוש ועלויות'], ['threads', 'שיחות וכשלים'], ['sources', 'מקורות וקישורים'], ['settings', 'השבתה ותקציב']].map(([k, l]) => (
            <button key={k} onClick={() => setTab(k)} style={btn(tab === k)}>{l}</button>
          ))}
          <button onClick={load} aria-label="רענון" style={{ ...btn(false), padding: '6px 10px', display: 'flex', alignItems: 'center' }}>
            <RefreshCw size={14} className={loading ? 'animate-spin' : ''} />
          </button>
        </div>
      </div>

      {error && <div className="mb-4 flex items-center gap-2" style={{ color: 'var(--st-bad)', fontSize: '0.875rem' }}><AlertTriangle size={14} /> {error}</div>}

      {tab === 'sources' && <SourcesTab call={call} setError={setError} />}

      {tab !== 'settings' && tab !== 'sources' && (
        <div className="flex flex-wrap items-center gap-2 mb-4">
          <input type="date" value={filters.from} onChange={e => setFilters(f => ({ ...f, from: e.target.value }))} style={{ ...input, width: 150 }} aria-label="מתאריך" />
          <input type="date" value={filters.to} onChange={e => setFilters(f => ({ ...f, to: e.target.value }))} style={{ ...input, width: 150 }} aria-label="עד תאריך" />
          <select value={filters.userId} onChange={e => setFilters(f => ({ ...f, userId: e.target.value }))} style={{ ...input, width: 200 }} aria-label="תלמיד/ה">
            <option value="">כל התלמידים</option>
            {students.map(s => <option key={s.key} value={s.key}>{s.label}</option>)}
          </select>
          <button onClick={load} style={{ padding: '6px 14px', borderRadius: 8, background: 'var(--yellow)', color: 'var(--navy)', fontWeight: 700, fontSize: '0.75rem', border: 'none', cursor: 'pointer' }}>הצג</button>
          {filters.userId && <button onClick={() => setFilters(f => ({ ...f, userId: '' }))} style={{ ...btn(false), fontSize: '0.75rem', display: 'flex', alignItems: 'center', gap: 4 }}><X size={12} /> כל התלמידים</button>}
          <div className="flex-1" />
          <button onClick={() => download('csv')} style={{ ...btn(false), fontSize: '0.75rem', display: 'flex', alignItems: 'center', gap: 6 }}><Download size={13} /> CSV</button>
          <button onClick={() => download('json')} style={{ ...btn(false), fontSize: '0.75rem', display: 'flex', alignItems: 'center', gap: 6 }}><Download size={13} /> JSON</button>
        </div>
      )}

      {tab === 'usage' && usage && (
        <>
          <div className="flex flex-wrap gap-3 mb-5">
            <Stat label="עלות" value={usd(T.cost_usd)} />
            <Stat label="תשובות" value={num(T.replies)} />
            <Stat label="שיחות" value={num(T.threads)} />
            <Stat label="תלמידים פעילים" value={num(T.students)} />
            <Stat label="ממוצע לתשובה" value={T.replies ? usd(T.cost_usd / Math.max(1, T.replies - (T.unpriced || 0))) : '—'} />
            <Stat label="קריאה מהמטמון" value={pct(T.cache_hit)} />
            <Stat label="כשלים" value={num(T.failures)} warn={T.failures > 0} />
            {T.unpriced > 0 && <Stat label="תשובות בלי נתוני עלות" value={num(T.unpriced)} />}
          </div>

          <h3 className="mb-2" style={{ fontSize: '0.875rem', fontWeight: 700, color: 'white' }}>לפי תלמיד/ה</h3>
          <Table rows={usage.byStudent} onRow={r => setFilters(f => ({ ...f, userId: r.key }))} cols={[
            { label: 'תלמיד/ה', render: r => r.label },
            { label: 'עלות', render: r => usd(r.cost_usd) },
            { label: 'תשובות', render: r => num(r.replies) },
            { label: 'שיחות', render: r => num(r.threads) },
            { label: 'מטמון', render: r => pct(r.cache_hit) },
            { label: 'כשלים', render: r => r.failures ? <span style={{ color: 'var(--st-bad)' }}>{r.failures}</span> : 0 },
            { label: 'פעילות אחרונה', render: r => when(r.last_at) },
          ]} />

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 mt-5">
            <div>
              <h3 className="mb-2" style={{ fontSize: '0.875rem', fontWeight: 700, color: 'white' }}>לפי יום (UTC)</h3>
              <Table rows={usage.byDay} cols={[
                { label: 'יום', render: r => r.key },
                { label: 'עלות', render: r => usd(r.cost_usd) },
                { label: 'תשובות', render: r => num(r.replies) },
                { label: 'שיחות', render: r => num(r.threads) },
                { label: 'כשלים', render: r => r.failures || 0 },
              ]} />
            </div>
            <div>
              <h3 className="mb-2" style={{ fontSize: '0.875rem', fontWeight: 700, color: 'white' }}>לפי שיחה (היקרות ביותר)</h3>
              <Table rows={usage.byThread.slice(0, 50)} onRow={r => openThread(r.key)} cols={[
                { label: 'שיחה', render: r => r.label, style: { maxWidth: 220, overflow: 'hidden', textOverflow: 'ellipsis' } },
                { label: 'תלמיד/ה', render: r => r.student || '—' },
                { label: 'עלות', render: r => usd(r.cost_usd) },
                { label: 'תשובות', render: r => num(r.replies) },
              ]} />
            </div>
          </div>
        </>
      )}

      {tab === 'threads' && (
        <div className="grid grid-cols-1 lg:grid-cols-5 gap-4">
          <div className="lg:col-span-2">
            <label className="flex items-center gap-2 mb-2" style={{ fontSize: '0.75rem', color: 'rgba(255,255,255,0.6)', cursor: 'pointer' }}>
              <input type="checkbox" checked={failuresOnly} onChange={e => setFailuresOnly(e.target.checked)} /> רק שיחות עם כשל
            </label>
            <Table rows={threads} onRow={r => openThread(r.thread_id)} empty="אין שיחות בתקופה" cols={[
              { label: 'שיחה', render: r => r.title, style: { maxWidth: 200, overflow: 'hidden', textOverflow: 'ellipsis' } },
              { label: 'תלמיד/ה', render: r => r.student || '—' },
              { label: 'תשובות', render: r => r.replies },
              { label: 'כשלים', render: r => r.failures ? <span style={{ color: 'var(--st-bad)' }}>{r.failures}</span> : 0 },
              { label: 'עלות', render: r => usd(r.cost_usd) },
              { label: 'אחרונה', render: r => when(r.last_at) },
            ]} />
          </div>
          <div className="lg:col-span-3" style={{ ...box, padding: 16, minHeight: 300 }}>
            {!open ? (
              <div style={{ color: 'rgba(255,255,255,0.3)', textAlign: 'center', paddingTop: 80, fontSize: '0.875rem' }}>בחר/י שיחה מהרשימה</div>
            ) : open.loading ? (
              <div style={{ color: 'rgba(255,255,255,0.3)', textAlign: 'center', paddingTop: 80 }}>טוען...</div>
            ) : (
              <>
                <div className="flex items-start justify-between mb-4 gap-3">
                  <div>
                    <div style={{ fontWeight: 700, color: 'white' }}>{open.thread.title}</div>
                    <div style={{ fontSize: '0.75rem', color: 'rgba(255,255,255,0.4)' }}>{open.thread.student || open.thread.user_id} · {when(open.thread.created_at)}</div>
                  </div>
                  <div className="flex gap-2">
                    <button onClick={exportThread} style={{ ...btn(false), fontSize: '0.75rem', display: 'flex', alignItems: 'center', gap: 6 }}><Download size={13} /> Markdown</button>
                    <button onClick={() => setOpen(null)} aria-label="סגירה" style={{ ...btn(false), padding: '6px 8px' }}><X size={13} /></button>
                  </div>
                </div>
                <div className="space-y-3" style={{ maxHeight: '70vh', overflowY: 'auto' }}>
                  {open.messages.map(m => (
                    <div key={m.id} style={{ borderRadius: 8, padding: '10px 12px', background: m.role === 'user' ? 'rgba(255,255,255,0.04)' : 'rgba(253,211,36,0.05)', border: `1px solid ${m.failed ? 'rgba(239,79,64,0.4)' : 'rgba(255,255,255,0.06)'}` }}>
                      <div className="flex items-center gap-2 mb-1 flex-wrap" style={{ fontSize: '0.6875rem', color: 'rgba(255,255,255,0.4)' }}>
                        <b style={{ color: m.role === 'user' ? 'rgba(255,255,255,0.7)' : 'var(--yellow)' }}>{m.role === 'user' ? 'תלמיד/ה' : 'NaveAI'}</b>
                        <span>{when(m.created_at)}</span>
                        {m.failed && <span style={{ color: 'var(--st-bad)' }}>⚠️ {FAILURE_LABELS[m.stop_reason] || 'כשל'}</span>}
                        {m.tools.length > 0 && <span>כלים: {m.tools.join(', ')}</span>}
                        {m.images > 0 && <span>{m.images} תמונות</span>}
                        {m.cost_usd != null && <span>{usd(m.cost_usd)}</span>}
                      </div>
                      <div style={{ whiteSpace: 'pre-wrap', fontSize: '0.8125rem', color: 'rgba(255,255,255,0.8)', lineHeight: 1.6 }}>{m.content || <i style={{ color: 'rgba(255,255,255,0.3)' }}>(אין תוכן)</i>}</div>
                    </div>
                  ))}
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {tab === 'settings' && settings && draft && (
        <div style={{ maxWidth: 560 }} className="space-y-4">
          <div style={{ ...box, padding: 16 }}>
            <div className="flex items-center justify-between gap-3">
              <div>
                <div style={{ fontWeight: 700, color: 'white' }}>ספריית התכנים — {settings.libraryOpen
                  ? <span style={{ color: 'var(--st-good)' }}>פתוחה לתלמידים</span>
                  : <span style={{ color: 'var(--st-bad)' }}>נעולה לתלמידים</span>}</div>
                <div style={{ fontSize: '0.75rem', color: 'rgba(255,255,255,0.45)', marginTop: 2 }}>נפרד מ-NaveAI. פתוחה: כל תלמיד נכנס ורואה רק את השלבים שפתוחים לו. לך תמיד יש גישה מלאה. לא משנה הרשאות או התקדמות.</div>
              </div>
              <button onClick={() => toggleLibrary(!settings.libraryOpen)}
                style={{ padding: '6px 14px', borderRadius: 8, background: settings.libraryOpen ? 'transparent' : 'var(--yellow)', color: settings.libraryOpen ? 'var(--st-bad)' : 'var(--navy)', border: settings.libraryOpen ? '1px solid var(--st-bad)' : 'none', fontWeight: 700, fontSize: '0.75rem', cursor: 'pointer', whiteSpace: 'nowrap' }}>
                {settings.libraryOpen ? 'נעל ספרייה לכולם' : 'פתח ספרייה לכולם'}
              </button>
            </div>
          </div>
          <div style={{ ...box, padding: 16 }}>
            <div className="flex items-center justify-between gap-3">
              <div>
                <div style={{ fontWeight: 700, color: 'white' }}>מתג השבתה</div>
                <div style={{ fontSize: '0.75rem', color: 'rgba(255,255,255,0.45)', marginTop: 2 }}>מושבת: תלמידים מקבלים הודעה ש-NaveAI לא זמין, בלי קריאה למודל. מנהל ממשיך לעבוד לבדיקות.</div>
                {settings.envDisabled && <div style={{ fontSize: '0.75rem', color: 'var(--st-bad)', marginTop: 4 }}>מושבת גם במשתני הסביבה (NAVE_AI_ENABLED=false) — גובר על המתג כאן.</div>}
              </div>
              <button onClick={() => saveSettings({ enabled: !settings.enabled })}
                style={{ padding: '8px 16px', borderRadius: 8, fontWeight: 700, fontSize: '0.875rem', cursor: 'pointer', border: 'none', background: settings.enabled ? 'rgba(239,79,64,0.15)' : 'var(--yellow)', color: settings.enabled ? 'var(--st-bad)' : 'var(--navy)' }}>
                {settings.enabled ? 'השבת לתלמידים' : 'הפעל לתלמידים'}
              </button>
            </div>
          </div>

          <div style={{ ...box, padding: 16 }}>
            <div style={{ fontWeight: 700, color: 'white', marginBottom: 4 }}>תקציב חודשי (USD)</div>
            <div style={{ fontSize: '0.75rem', color: 'rgba(255,255,255,0.45)', marginBottom: 12 }}>תקציב אחד לכל השימוש ב-NaveAI: כל התלמידים יחד וגם המנהל. בהגעה לתקציב אין קריאות למודל עד תחילת החודש הבא (UTC) או עד שהתקציב יוגדל כאן.</div>
            {(() => {
              const used = settings.spend.month, budget = settings.monthlyBudget;
              const pct = used != null && budget > 0 ? Math.min(100, (used / budget) * 100) : null;
              return (
                <div className="mb-3">
                  <div style={{ fontSize: '0.8125rem', color: 'rgba(255,255,255,0.75)', marginBottom: 6 }}>
                    נוצל החודש: {usd(used)} מתוך {usd(budget)}{pct != null && ` (${pct.toFixed(0)}%)`}
                  </div>
                  <div style={{ height: 6, borderRadius: 3, background: 'rgba(255,255,255,0.08)', overflow: 'hidden' }}>
                    <div style={{ width: `${pct ?? 0}%`, height: '100%', background: pct >= 100 ? 'var(--st-bad)' : 'var(--yellow)' }} />
                  </div>
                </div>
              );
            })()}
            <div className="flex items-center justify-between gap-3">
              <label className="flex items-center gap-3" style={{ fontSize: '0.8125rem', color: 'rgba(255,255,255,0.75)' }}>
                תקציב לחודש
                <input type="number" min="0" step="1" value={draft.monthlyBudget} onChange={e => setDraft(d => ({ ...d, monthlyBudget: e.target.value }))} style={{ ...input, width: 110 }} />
              </label>
              <button onClick={() => saveSettings({ monthlyBudget: Number(draft.monthlyBudget) })}
                style={{ padding: '6px 14px', borderRadius: 8, background: 'var(--yellow)', color: 'var(--navy)', fontWeight: 700, fontSize: '0.75rem', border: 'none', cursor: 'pointer' }}>שמירה</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
