import ModalPortal from '../components/ModalPortal.jsx';
import { useState, useEffect, useRef, useCallback } from 'react';
import { useUser, useAuth } from '@clerk/clerk-react';
import {
  Send, Plus, Bot, MessageSquare, Paperclip, X as XIcon,
  Search, MoreHorizontal, Pencil, Trash2, ChevronLeft, ChevronRight,
  Copy, Check, StopCircle, ArrowDown,
} from 'lucide-react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import remarkBreaks from 'remark-breaks';

// ─── Constants ────────────────────────────────────────────────
const NAVE_AI_ID = 'c75373cc-18d4-4bab-b932-96605bacf5af';

const SUGGESTIONS = [
  { icon: '💰', title: 'תמחור הפרויקט הבא שלי', desc: 'נחשב יחד מה לגבות וכיצד להציג זאת ללקוח.' },
  { icon: '🎯', title: 'שיפור הצעת הערך שלי', desc: 'נעבוד על המסרים כדי שיתחברו ללקוחות הנכונים.' },
  { icon: '🗣️', title: 'ניתוח שיחת מכירה', desc: 'נסקור שיחה שהייתה לך ונמצא מה אפשר לשפר.' },
  { icon: '📣', title: 'יותר פניות איכותיות', desc: 'נאתר מה עוצר פניות ונבנה אסטרטגיה שעובדת.' },
];

// ─── API helpers ──────────────────────────────────────────────
function authHeader(token) {
  return token ? { Authorization: `Bearer ${token}` } : {};
}
const api = {
  threads:        (tok) => fetch('/api/nave-ai/threads', { headers: authHeader(tok) }).then(r => r.json()),
  createThread:   (uid, title, tok) => fetch('/api/nave-ai/threads', { method: 'POST', headers: { 'Content-Type': 'application/json', ...authHeader(tok) }, body: JSON.stringify({ userId: uid, title }) }).then(r => r.json()),
  renameThread:   (id, title) => fetch(`/api/nave-ai/threads/${id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ title }) }).then(r => r.json()),
  deleteThread:   (id, tok) => fetch(`/api/nave-ai/threads/${id}`, { method: 'DELETE', headers: authHeader(tok) }),
  messages:       (tid) => fetch(`/api/nave-ai/threads/${tid}/messages`).then(r => r.json()),
  saveMessages:   (tid, msgs) => fetch(`/api/nave-ai/threads/${tid}/messages`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ messages: msgs }) }),
};

// ─── Helpers ──────────────────────────────────────────────────
function groupByDate(sessions) {
  const now   = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const groups = { 'היום': [], 'אתמול': [], '7 ימים אחרונים': [], '30 ימים אחרונים': [], 'ישנות יותר': [] };
  sessions.forEach(s => {
    const d = s.updated_at || s.created_at || s.createdAt || 0;
    const diff = today - new Date(new Date(d).toDateString()).getTime();
    if (diff <= 0)             groups['היום'].push(s);
    else if (diff <= 86400000) groups['אתמול'].push(s);
    else if (diff <= 6 * 86400000) groups['7 ימים אחרונים'].push(s);
    else if (diff <= 29 * 86400000) groups['30 ימים אחרונים'].push(s);
    else                        groups['ישנות יותר'].push(s);
  });
  return groups;
}

// ─── Markdown components ──────────────────────────────────────
function CopyButton({ text }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      onClick={() => { navigator.clipboard.writeText(text).catch(() => {}); setCopied(true); setTimeout(() => setCopied(false), 1800); }}
      className="flex items-center gap-1 px-2 py-0.5 transition-colors hover:bg-white/10"
      style={{ borderRadius: 'var(--radius)', color: 'rgba(255,255,255,0.4)', fontSize: 11 }}
    >
      {copied ? <Check size={11} /> : <Copy size={11} />}
      {copied ? 'הועתק' : 'העתק'}
    </button>
  );
}

const md = {
  h1: ({ children }) => <h1 style={{ fontSize: '1.2rem', fontWeight: 800, margin: '1.5rem 0 0.5rem', color: 'white' }}>{children}</h1>,
  h2: ({ children }) => <h2 style={{ fontSize: '1.05rem', fontWeight: 700, margin: '1.5rem 0 0.5rem', color: 'white', paddingBottom: '0.3rem', borderBottom: '1px solid rgba(255,255,255,0.08)' }}>{children}</h2>,
  h3: ({ children }) => <h3 style={{ fontSize: '0.97rem', fontWeight: 700, margin: '1.2rem 0 0.4rem', color: 'rgba(255,255,255,0.95)' }}>{children}</h3>,
  p:  ({ children }) => <p  style={{ marginBottom: '0.85rem', lineHeight: 1.78, fontSize: '15px' }}>{children}</p>,
  strong: ({ children }) => <strong style={{ fontWeight: 700, color: 'white' }}>{children}</strong>,
  em:     ({ children }) => <em     style={{ fontStyle: 'italic', color: 'rgba(255,255,255,0.72)' }}>{children}</em>,
  ul: ({ children }) => <ul style={{ paddingRight: '1.4rem', marginBottom: '0.85rem', listStyleType: 'disc' }}>{children}</ul>,
  ol: ({ children }) => <ol style={{ paddingRight: '1.4rem', marginBottom: '0.85rem', listStyleType: 'decimal' }}>{children}</ol>,
  li: ({ children }) => <li style={{ marginBottom: '0.4rem', lineHeight: 1.75, fontSize: '15px' }}>{children}</li>,
  hr: () => <hr style={{ border: 'none', borderTop: '1px solid rgba(255,255,255,0.1)', margin: '1.4rem 0' }} />,
  blockquote: ({ children }) => <blockquote style={{ borderRight: '3px solid rgba(253,211,36,0.5)', paddingRight: '1rem', margin: '1rem 0', color: 'rgba(255,255,255,0.65)', fontStyle: 'italic' }}>{children}</blockquote>,
  a: ({ href, children }) => <a href={href} target="_blank" rel="noopener noreferrer" style={{ color: 'rgb(245,193,24)', textDecoration: 'underline' }}>{children}</a>,
  table: ({ children }) => (
    <div style={{ overflowX: 'auto', marginBottom: '1.2rem', borderRadius: 10, border: '1px solid rgba(255,255,255,0.1)' }}>
      <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.93rem', direction: 'rtl' }}>{children}</table>
    </div>
  ),
  thead: ({ children }) => <thead style={{ background: 'rgba(255,255,255,0.08)' }}>{children}</thead>,
  th: ({ children }) => <th style={{ padding: '10px 14px', textAlign: 'right', fontWeight: 700, fontSize: '0.88rem', color: 'white', borderBottom: '1px solid rgba(255,255,255,0.12)' }}>{children}</th>,
  td: ({ children }) => <td style={{ padding: '9px 14px', textAlign: 'right', borderBottom: '1px solid rgba(255,255,255,0.06)', verticalAlign: 'top', lineHeight: 1.65 }}>{children}</td>,
  code: ({ inline, className, children }) => {
    const lang = /language-(\w+)/.exec(className || '')?.[1];
    const text = String(children).replace(/\n$/, '');
    if (inline) return <code style={{ background: 'rgba(255,255,255,0.1)', padding: '2px 6px', borderRadius: 4, fontSize: '0.87em', fontFamily: 'monospace' }}>{children}</code>;
    return (
      <div style={{ position: 'relative', marginBottom: '1rem' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '6px 12px', background: 'rgba(255,255,255,0.06)', borderRadius: '8px 8px 0 0', borderBottom: '1px solid rgba(255,255,255,0.08)' }}>
          <span style={{ fontSize: 11, color: 'rgba(255,255,255,0.35)' }}>{lang || 'code'}</span>
          <CopyButton text={text} />
        </div>
        <pre style={{ background: 'rgba(0,0,0,0.3)', padding: '12px 14px', borderRadius: '0 0 8px 8px', overflowX: 'auto', fontSize: '0.87em', lineHeight: 1.65, margin: 0 }}>
          <code style={{ fontFamily: 'monospace' }}>{text}</code>
        </pre>
      </div>
    );
  },
};

// ─── Parse lesson tags from AI response ──────────────────────
function parseLessonTags(content) {
  const lessonRegex = /\[lesson:([^\]]+)\]/g;
  const lessons = [];
  let match;
  while ((match = lessonRegex.exec(content)) !== null) {
    lessons.push(match[1].trim());
  }
  const cleanContent = content.replace(/\[lesson:[^\]]+\]/g, '').trim();
  return { cleanContent, lessons };
}

// ─── ChatMessage ──────────────────────────────────────────────
function ChatMessage({ msg, onCopy, onRetry }) {
  const isUser = msg.role === 'user';
  const isNetworkError = !isUser && msg.content === '__NETWORK_ERROR__';
  const { cleanContent, lessons } = isUser
    ? { cleanContent: msg.content, lessons: [] }
    : isNetworkError
      ? { cleanContent: '', lessons: [] }
      : parseLessonTags(msg.content || '');

  return (
    <div className={`flex mb-1 ${isUser ? 'justify-end' : 'justify-start'}`} dir="rtl">
      {!isUser && (
        <div className="flex flex-col items-start gap-1 w-full">
          {isNetworkError ? (
            <div className="flex items-center gap-3 text-sm" style={{ color: 'rgba(255,100,100,0.8)' }}>
              <span>שגיאת רשת.</span>
              {onRetry && msg._retryText && (
                <button onClick={() => onRetry(msg._retryText, msg._retryImages)} className="underline hover:no-underline" style={{ color: 'rgba(255,255,255,0.6)' }}>נסה שוב</button>
              )}
            </div>
          ) : (
          <div
            style={{
              color: 'rgba(255,255,255,0.88)',
              lineHeight: 1.75,
              fontSize: '15px',
              maxWidth: '100%',
            }}
          >
            <ReactMarkdown remarkPlugins={[remarkGfm, remarkBreaks]} components={md}>
              {cleanContent}
            </ReactMarkdown>
          </div>
          )}
          {lessons.length > 0 && (
            <div className="flex flex-wrap gap-2 mt-1 mb-1" dir="rtl">
              {lessons.map((title, i) => (
                <a
                  key={i}
                  href={`/training?search=${encodeURIComponent(title)}`}
                  className="flex items-center gap-1.5 px-3 py-1.5 text-sm transition-colors hover:bg-white/15"
                  style={{ borderRadius: 'var(--radius)' }}
                  style={{ background: 'rgba(255,255,255,0.08)', color: 'rgba(255,255,255,0.75)', border: '1px solid rgba(255,255,255,0.12)', textDecoration: 'none' }}
                >
                  📚 {title}
                </a>
              ))}
            </div>
          )}
          {msg.content && !isNetworkError && (
            <button
              onClick={() => onCopy(cleanContent)}
              className="flex items-center gap-1 px-2 py-0.5 transition-colors hover:bg-white/10 mb-3"
              style={{ borderRadius: 'var(--radius)' }}
              style={{ color: 'rgba(255,255,255,0.3)', fontSize: 12 }}
            >
              <Copy size={12} /> העתק
            </button>
          )}
        </div>
      )}
      {isUser && (
        <div
          className="max-w-[80%] px-5 py-3.5"
          style={{ background: 'rgba(255,255,255,0.1)', color: 'rgba(255,255,255,0.9)', borderRadius: '4px 18px 18px 18px', fontSize: '15px', lineHeight: 1.75 }}
        >
          {msg.content}
          {msg.images && msg.images.map((img, i) => (
            <img key={i} src={`data:${img.mediaType};base64,${img.data}`} alt="" className="mt-2 max-h-48 object-contain" style={{ borderRadius: 'var(--radius)' }} />
          ))}
        </div>
      )}
    </div>
  );
}

// ─── Main Component ───────────────────────────────────────────
export default function NaveAI() {
  const { user } = useUser();
  const { getToken } = useAuth();
  const firstName = user?.firstName || '';

  // State
  const [sessions, setSessions]               = useState([]);
  const [currentId, setCurrentId]             = useState(null);
  const [messages, setMessages]               = useState([]);
  const [input, setInput]                     = useState('');
  const [attachments, setAttachments]         = useState([]);
  const [loading, setLoading]                 = useState(false);
  const [historyOpen, setHistoryOpen]         = useState(true);
  const [search, setSearch]                   = useState('');
  const [menuId, setMenuId]                   = useState(null);
  const [renamingId, setRenamingId]           = useState(null);
  const [renameValue, setRenameValue]         = useState('');
  const [deleteConfirmId, setDeleteConfirmId] = useState(null);
  const [dragging, setDragging]               = useState(false);
  const [copiedMsg, setCopiedMsg]             = useState(null);
  const [atBottom, setAtBottom]               = useState(true);
  const [abortCtrl, setAbortCtrl]             = useState(null);

  const messagesEndRef  = useRef(null);
  const inputRef        = useRef(null);
  const fileInputRef    = useRef(null);
  const scrollAreaRef   = useRef(null);
  const renameInputRef  = useRef(null);

  const userId = user?.id ?? null;

  // Load threads list from Supabase
  useEffect(() => {
    if (!userId) return;
    getToken().then(tok => api.threads(tok)).then(data => {
      if (Array.isArray(data)) setSessions(data);
    }).catch(() => {});
    // Restore pending message after session expiry
    try {
      const pending = localStorage.getItem('nave_ai_pending_msg');
      if (pending) {
        setInput(pending);
        localStorage.removeItem('nave_ai_pending_msg');
      }
    } catch {}
  }, [userId]);

  // Scroll
  useEffect(() => {
    if (atBottom) messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, atBottom]);

  function handleScroll() {
    const el = scrollAreaRef.current;
    if (!el) return;
    setAtBottom(el.scrollHeight - el.scrollTop - el.clientHeight < 60);
  }

  // History helpers
  async function createThread(title) {
    if (!userId) return null;
    const tok = await getToken().catch(() => null);
    const thread = await api.createThread(userId, title, tok).catch(() => null);
    if (thread?.id) setSessions(prev => [thread, ...prev]);
    return thread;
  }

  async function openSession(s) {
    setCurrentId(s.id);
    setMessages([]);
    setAtBottom(true);
    const msgs = await api.messages(s.id).catch(() => []);
    setMessages(Array.isArray(msgs) ? msgs : []);
    setTimeout(() => inputRef.current?.focus(), 50);
  }

  function startFresh() {
    setCurrentId(null);
    setMessages([]);
    setInput('');
    setAttachments([]);
    setTimeout(() => inputRef.current?.focus(), 50);
  }

  async function deleteSession(id) {
    setSessions(prev => prev.filter(s => s.id !== id));
    if (currentId === id) startFresh();
    setDeleteConfirmId(null);
    setMenuId(null);
    const tok = await getToken().catch(() => null);
    await api.deleteThread(id, tok).catch(() => {});
  }

  async function renameSession(id, name) {
    if (!name.trim()) return;
    setSessions(prev => prev.map(s => s.id === id ? { ...s, title: name.trim() } : s));
    setRenamingId(null);
    await api.renameThread(id, name.trim()).catch(() => {});
  }

  // Send
  async function sendMessage(text, imageAttachments = []) {
    if (loading) return;
    const displayContent = text || imageAttachments.map(a => `[תמונה: ${a.name}]`).join(' ');
    if (!displayContent) return;

    const userMsg = {
      role: 'user',
      content: displayContent,
      ...(imageAttachments.length ? { images: imageAttachments } : {}),
    };

    let threadId = currentId;
    let prevMessages = messages;

    if (!threadId) {
      const thread = await createThread(displayContent.slice(0, 60));
      if (thread?.id) {
        threadId = thread.id;
        setCurrentId(thread.id);
        // Update sessions list timestamp (already added by createThread)
      }
      prevMessages = [];
    }

    const nextMessages = [...prevMessages, userMsg];
    const withPlaceholder = [...nextMessages, { role: 'assistant', content: '' }];
    setMessages(withPlaceholder);
    setLoading(true);
    setAtBottom(true);

    const ctrl = new AbortController();
    setAbortCtrl(ctrl);

    let accumulated = '';
    let fetchOk = false;
    try {
      const token = await getToken();
      const res = await fetch('/api/nave-ai/chat', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        signal: ctrl.signal,
        body: JSON.stringify({
          messages: nextMessages,
          imageAttachments,
          lastUserText: text,
          agentId: NAVE_AI_ID,
        }),
      });

      if (res.status === 401) {
        // Try once more with a force-refreshed token
        const freshToken = await getToken({ skipCache: true }).catch(() => null);
        if (freshToken && freshToken !== token) {
          const retry = await fetch('/api/nave-ai/chat', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${freshToken}` },
            signal: ctrl.signal,
            body: JSON.stringify({ messages: nextMessages, imageAttachments, lastUserText: text, agentId: NAVE_AI_ID }),
          }).catch(() => null);
          if (retry && retry.ok) {
            fetchOk = true;
            if (threadId) {
              api.saveMessages(threadId, [{ role: 'user', content: displayContent, images: imageAttachments.length ? imageAttachments : null }]).catch(() => {});
            }
            const reader2 = retry.body.getReader();
            const decoder2 = new TextDecoder();
            while (true) {
              const { done, value } = await reader2.read();
              if (done) break;
              for (const line of decoder2.decode(value, { stream: true }).split('\n')) {
                if (!line.startsWith('data: ')) continue;
                const raw = line.slice(6).trim();
                if (raw === '[DONE]') break;
                try {
                  const parsed = JSON.parse(raw);
                  if (parsed.text) {
                    accumulated += parsed.text;
                    setMessages(prev => { const u = [...prev]; u[u.length - 1] = { role: 'assistant', content: accumulated }; return u; });
                  }
                } catch {}
              }
            }
            return;
          }
        }
        try { localStorage.setItem('nave_ai_pending_msg', text); } catch {}
        accumulated = 'הפגישה פגה — נכנס מחדש ותוכל להמשיך.';
        setMessages(prev => { const u = [...prev]; u[u.length - 1] = { role: 'assistant', content: accumulated }; return u; });
        return;
      }

      fetchOk = true;
      // Save user message only after confirmed 2xx response
      if (threadId) {
        api.saveMessages(threadId, [{ role: 'user', content: displayContent, images: imageAttachments.length ? imageAttachments : null }]).catch(() => {});
      }

      const reader  = res.body.getReader();
      const decoder = new TextDecoder();

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        for (const line of decoder.decode(value, { stream: true }).split('\n')) {
          if (!line.startsWith('data: ')) continue;
          const raw = line.slice(6).trim();
          if (raw === '[DONE]') break;
          try {
            const parsed = JSON.parse(raw);
            if (parsed.text) {
              accumulated += parsed.text;
              setMessages(prev => {
                const u = [...prev];
                u[u.length - 1] = { role: 'assistant', content: accumulated };
                return u;
              });
            }
          } catch {}
        }
      }
    } catch (err) {
      if (err.name !== 'AbortError') {
        accumulated = '__NETWORK_ERROR__';
        setMessages(prev => { const u = [...prev]; u[u.length - 1] = { role: 'assistant', content: accumulated, _retryText: text, _retryImages: imageAttachments }; return u; });
      }
    } finally {
      setLoading(false);
      setAbortCtrl(null);
      // Save assistant message only if fetch succeeded and stream produced content
      if (fetchOk && threadId && accumulated && accumulated !== '__NETWORK_ERROR__') {
        api.saveMessages(threadId, [{ role: 'assistant', content: accumulated }]).catch(() => {});
        // Update thread's updated_at in local state
        setSessions(prev => prev.map(s => s.id === threadId ? { ...s, updated_at: new Date().toISOString() } : s));
      }
    }
  }

  async function handleSubmit() {
    if ((!input.trim() && !attachments.length) || loading) return;
    const text = input.trim();
    const pending = [...attachments];
    setInput('');
    setAttachments([]);
    if (inputRef.current) { inputRef.current.style.height = 'auto'; }

    const imageAttachments = [];
    for (const file of pending) {
      if (file.type.startsWith('image/')) {
        const data = await new Promise((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = e => resolve(e.target.result.split(',')[1]);
          reader.onerror = reject;
          reader.readAsDataURL(file);
        });
        imageAttachments.push({ type: 'image', mediaType: file.type, data, name: file.name });
      }
    }

    sendMessage(text, imageAttachments);
  }

  function handleKeyDown(e) {
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); handleSubmit(); }
  }

  function handleFiles(files) {
    setAttachments(prev => [...prev, ...Array.from(files)]);
  }

  function handlePaste(e) {
    const items = e.clipboardData?.items;
    if (!items) return;
    for (const item of items) {
      if (item.type.startsWith('image/')) {
        const file = item.getAsFile();
        if (file) handleFiles([file]);
      }
    }
  }

  function copyMessage(text) {
    navigator.clipboard.writeText(text).catch(() => {});
    setCopiedMsg(text);
    setTimeout(() => setCopiedMsg(null), 1800);
  }

  // Search filter
  const filtered = search.trim()
    ? sessions.filter(s =>
        s.title?.toLowerCase().includes(search.toLowerCase()) ||
        s.messages?.some(m => m.content?.toLowerCase().includes(search.toLowerCase()))
      )
    : sessions;

  const grouped = groupByDate(filtered);
  const hasHistory = sessions.length > 0;

  const inChat = !!currentId;

  // ── Render ──────────────────────────────────────────────────
  return (
    <div className="flex h-full overflow-hidden" style={{ background: 'rgb(var(--bg-base))' }}>

      {/* ── History sidebar — desktop: inline panel (LEFT); mobile: overlay ── */}
      {historyOpen && (
        <div
          className="fixed inset-0 z-20 bg-black/50 md:hidden"
          onClick={() => setHistoryOpen(false)}
          aria-hidden="true"
        />
      )}
      <div
        className={[
          'flex flex-col flex-none transition-all duration-200',
          'md:relative md:translate-x-0',
          historyOpen
            ? 'fixed left-0 top-0 h-full z-30 md:static md:z-auto translate-x-0'
            : 'fixed left-0 top-0 h-full z-30 md:static -translate-x-full md:translate-x-0',
        ].join(' ')}
        style={{
          width: 272,
          minWidth: 272,
          borderRight: '1px solid rgba(255,255,255,0.07)',
          background: 'rgb(var(--bg-chrome))',
          overflow: 'hidden',
          display: historyOpen ? 'flex' : 'none',
          direction: 'rtl',
        }}
      >
        <>
            {/* Top: new chat */}
            <div className="flex-none p-3 border-b" style={{ borderColor: 'rgba(255,255,255,0.07)' }}>
              <button
                onClick={startFresh}
                className="w-full flex items-center gap-2 px-3 py-2.5 text-sm transition-colors hover:bg-white/10"
                style={{ borderRadius: 'var(--radius)', fontWeight: 500, color: 'rgba(255,255,255,0.75)', border: '1px solid rgba(255,255,255,0.12)' }}
              >
                <Plus size={14} />
                שיחה חדשה
              </button>

              {/* Search */}
              <div className="relative mt-2.5">
                <Search size={13} className="absolute top-1/2 -translate-y-1/2 right-3 pointer-events-none" style={{ color: 'rgba(255,255,255,0.3)' }} />
                <input
                  type="text"
                  value={search}
                  onChange={e => setSearch(e.target.value)}
                  placeholder="חיפוש שיחות..."
                  className="w-full pr-8 pl-3 py-2 text-xs outline-none"
                  style={{ borderRadius: 'var(--radius)' }}
                  style={{ background: 'rgba(255,255,255,0.05)', color: 'rgba(255,255,255,0.75)', border: '1px solid rgba(255,255,255,0.08)' }}
                  dir="rtl"
                />
              </div>
            </div>

            {/* Session list */}
            <div className="flex-1 overflow-y-auto py-2 px-2" style={{ scrollbarWidth: 'thin', scrollbarColor: 'rgba(255,255,255,0.1) transparent' }}>
              {!hasHistory && (
                <p className="text-xs text-center mt-8" style={{ color: 'rgba(255,255,255,0.2)' }}>אין שיחות עדיין</p>
              )}
              {search.trim() && filtered.length === 0 && (
                <p className="text-xs text-center mt-8" style={{ color: 'rgba(255,255,255,0.2)' }}>לא נמצאו תוצאות</p>
              )}

              {Object.entries(grouped).map(([label, items]) => {
                if (!items.length) return null;
                return (
                  <div key={label} className="mb-3">
                    <p className="px-2 mb-1" style={{ fontSize: 11, color: 'rgba(255,255,255,0.25)', fontWeight: 600, letterSpacing: '0.03em' }}>{label}</p>
                    {items.map(s => (
                      <div key={s.id} className="relative group">
                        {renamingId === s.id ? (
                          <input
                            ref={renameInputRef}
                            value={renameValue}
                            onChange={e => setRenameValue(e.target.value)}
                            onBlur={() => renameSession(s.id, renameValue)}
                            onKeyDown={e => { if (e.key === 'Enter') renameSession(s.id, renameValue); if (e.key === 'Escape') setRenamingId(null); }}
                            className="w-full px-3 py-2 text-xs outline-none"
                            style={{ borderRadius: 'var(--radius)' }}
                            style={{ background: 'rgba(255,255,255,0.1)', color: 'white', border: '1px solid rgba(253,211,36,0.4)' }}
                            autoFocus
                            dir="rtl"
                          />
                        ) : (
                          <button
                            onClick={() => openSession(s)}
                            className="w-full text-right px-3 py-2 text-xs truncate transition-colors hover:bg-white/08 flex items-center gap-2"
                            style={{ borderRadius: 'var(--radius)' }}
                            style={{
                              color: s.id === currentId ? 'white' : 'rgba(255,255,255,0.55)',
                              background: s.id === currentId ? 'rgba(255,255,255,0.09)' : 'transparent',
                            }}
                          >
                            <span className="flex-1 truncate text-right">{s.title}</span>
                          </button>
                        )}

                        {/* 3-dot menu */}
                        {renamingId !== s.id && (
                          <button
                            onClick={e => { e.stopPropagation(); setMenuId(menuId === s.id ? null : s.id); }}
                            className="absolute left-1 top-1/2 -translate-y-1/2 opacity-100 md:opacity-0 md:group-hover:opacity-100 focus:opacity-100 transition-opacity p-1 hover:bg-white/10"
                            style={{ borderRadius: 'var(--radius)', color: 'rgba(255,255,255,0.4)' }}
                          >
                            <MoreHorizontal size={13} />
                          </button>
                        )}

                        {menuId === s.id && (
                          <div
                            className="absolute left-0 top-full z-50 py-1 shadow-xl"
                            style={{ borderRadius: 'var(--radius)', background: 'rgb(30,34,64)', border: '1px solid rgba(255,255,255,0.1)', minWidth: 140 }}
                            onClick={e => e.stopPropagation()}
                          >
                            <button
                              onClick={() => { setRenamingId(s.id); setRenameValue(s.title); setMenuId(null); }}
                              className="w-full flex items-center gap-2 px-3 py-2 text-xs hover:bg-white/10 transition-colors"
                              style={{ color: 'rgba(255,255,255,0.75)' }}
                            >
                              <Pencil size={12} /> שינוי שם
                            </button>
                            <button
                              onClick={() => { setDeleteConfirmId(s.id); setMenuId(null); }}
                              className="w-full flex items-center gap-2 px-3 py-2 text-xs hover:bg-red-500/10 transition-colors"
                              style={{ color: 'rgba(255,100,100,0.85)' }}
                            >
                              <Trash2 size={12} /> מחיקה
                            </button>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                );
              })}
            </div>
        </>
      </div>

      {/* ── Main chat area ── */}
      <div className="flex-1 flex flex-col min-w-0 overflow-hidden relative" dir="rtl">

        {/* Header */}
        <div
          className="flex-none shrink-0 flex items-center justify-between px-5 border-b"
          style={{ height: 56, borderColor: 'rgba(255,255,255,0.07)', background: 'rgb(var(--bg-chrome))' }}
        >
          {/* Right: toggle + title */}
          <div className="flex items-center gap-3">
            <button
              onClick={() => setHistoryOpen(v => !v)}
              className="p-1.5 transition-colors hover:bg-white/10"
              style={{ borderRadius: 'var(--radius)', color: 'rgba(255,255,255,0.45)' }}
              title={historyOpen ? 'סגור היסטוריה' : 'פתח היסטוריה'}
            >
              {historyOpen ? <ChevronLeft size={16} /> : <ChevronRight size={16} />}
            </button>

            <div className="flex items-center gap-2">
              <div className="w-7 h-7 flex items-center justify-center" style={{ borderRadius: 'var(--radius)', background: 'var(--yellow)' }}>
                <Bot size={14} style={{ color: 'var(--navy)' }} />
              </div>
              <span className="text-sm" style={{ fontWeight: 600, color: 'white' }}>Nave AI</span>
              {inChat && currentId && (
                <span className="text-xs truncate max-w-[180px]" style={{ color: 'rgba(255,255,255,0.3)' }}>
                  {sessions.find(s => s.id === currentId)?.title}
                </span>
              )}
            </div>
          </div>

          {/* Left: new chat */}
          <button
            onClick={startFresh}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs transition-colors hover:bg-white/10"
            style={{ borderRadius: 'var(--radius)', color: 'rgba(255,255,255,0.45)', border: '1px solid rgba(255,255,255,0.1)' }}
          >
            <Plus size={13} />
            שיחה חדשה
          </button>
        </div>

        {/* Messages or empty state */}
        {!inChat ? (
          /* ── Empty / home state ── */
          <div className="flex-1 min-h-0 overflow-y-auto">
          <div className="min-h-full flex flex-col items-center justify-center px-6 py-10">
            <div className="w-12 h-12 flex items-center justify-center mb-5" style={{ borderRadius: 'var(--radius)', background: 'var(--yellow)' }}>
              <Bot size={22} style={{ color: 'var(--navy)' }} />
            </div>
            <h1
              className="mb-2 text-center"
              style={{ fontWeight: 700, color: 'white', fontSize: 'clamp(22px, 3vw, 28px)' }}
            >
              {firstName ? `היי ${firstName}, על מה עובדים?` : 'על מה עובדים היום?'}
            </h1>
            <p className="mb-8 text-center max-w-sm" style={{ color: 'rgba(255,255,255,0.4)', fontSize: 14, lineHeight: 1.6 }}>
              אני כאן כדי לעזור לך לחשוב, לקבל החלטות ולבנות עסק טוב יותר.
            </p>

            {/* Suggestions */}
            <div className="w-full max-w-3xl grid grid-cols-1 sm:grid-cols-2 gap-3 mb-8">
              {SUGGESTIONS.map((s, i) => (
                <button
                  key={i}
                  onClick={() => sendMessage(s.title)}
                  className="flex items-center gap-4 px-5 py-5 text-right transition-colors hover:bg-white/06"
                  style={{ borderRadius: 'var(--radius)', background: 'rgba(255,255,255,0.04)', border: '1px solid rgba(255,255,255,0.09)' }}
                  dir="rtl"
                >
                  <div
                    className="flex items-center justify-center flex-none"
                    style={{ width: 38, height: 38, borderRadius: 'var(--radius)', background: 'rgba(255,255,255,0.07)', fontSize: 18 }}
                  >
                    {s.icon}
                  </div>
                  <div className="flex flex-col text-right min-w-0 gap-0.5">
                    <span style={{ color: 'rgba(255,255,255,0.9)', fontWeight: 600, fontSize: 14 }}>{s.title}</span>
                    <span style={{ color: 'rgba(255,255,255,0.38)', fontSize: 12, lineHeight: 1.55 }}>{s.desc}</span>
                  </div>
                </button>
              ))}
            </div>

            {/* Composer on home */}
            <div className="w-full max-w-2xl">
              <Composer
                inputRef={inputRef}
                fileInputRef={fileInputRef}
                input={input}
                setInput={setInput}
                attachments={attachments}
                setAttachments={setAttachments}
                loading={loading}
                dragging={dragging}
                setDragging={setDragging}
                onSubmit={handleSubmit}
                onKeyDown={handleKeyDown}
                onFiles={handleFiles}
                onPaste={handlePaste}
                onRemoveAttachment={i => setAttachments(prev => prev.filter((_, idx) => idx !== i))}
              />
            </div>
          </div>
          </div>
        ) : (
          /* ── Active chat ── */
          <>
            <div
              ref={scrollAreaRef}
              onScroll={handleScroll}
              className="flex-1 overflow-y-auto px-5 py-6"
              style={{ scrollbarWidth: 'thin', scrollbarColor: 'rgba(255,255,255,0.08) transparent' }}
            >
              <div className="max-w-[800px] mx-auto w-full">
                {messages.map((m, i) => (
                  <ChatMessage key={i} msg={m} onCopy={copyMessage} onRetry={sendMessage} />
                ))}
                {loading && messages[messages.length - 1]?.content === '' && (
                  <div className="flex justify-end mb-4" dir="rtl">
                    <div className="flex gap-1 items-center py-3">
                      {[0, 1, 2].map(i => (
                        <div key={i} className="w-1.5 h-1.5" style={{ borderRadius: '50%', background: 'rgba(255,255,255,0.3)', animation: `pulse 1.2s ease-in-out ${i * 0.2}s infinite` }} />
                      ))}
                    </div>
                  </div>
                )}
                <div ref={messagesEndRef} />
              </div>
            </div>

            {/* Scroll to bottom button */}
            {!atBottom && (
              <button
                onClick={() => { messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' }); setAtBottom(true); }}
                className="absolute bottom-36 left-1/2 -translate-x-1/2 flex items-center gap-1.5 px-3 py-1.5 shadow-lg transition-all hover:scale-105"
                style={{ borderRadius: 'var(--radius)', background: 'rgb(var(--bg-elevated))', color: 'rgba(255,255,255,0.6)', border: '1px solid rgba(255,255,255,0.1)', fontSize: 12 }}
              >
                <ArrowDown size={13} /> חזור למטה
              </button>
            )}

            {/* Composer */}
            <div className="flex-none px-5 pb-5 pt-2">
              <div className="max-w-[800px] mx-auto">
                {loading && (
                  <div className="flex justify-end mb-2">
                    <button
                      onClick={() => { abortCtrl?.abort(); setLoading(false); }}
                      className="flex items-center gap-1.5 px-3 py-1.5 text-xs transition-colors hover:bg-white/10"
                      style={{ borderRadius: 'var(--radius)', color: 'rgba(255,255,255,0.4)', border: '1px solid rgba(255,255,255,0.1)' }}
                    >
                      <StopCircle size={12} /> עצור
                    </button>
                  </div>
                )}
                <Composer
                  inputRef={inputRef}
                  fileInputRef={fileInputRef}
                  input={input}
                  setInput={setInput}
                  attachments={attachments}
                  setAttachments={setAttachments}
                  loading={loading}
                  dragging={dragging}
                  setDragging={setDragging}
                  onSubmit={handleSubmit}
                  onKeyDown={handleKeyDown}
                  onFiles={handleFiles}
                  onPaste={handlePaste}
                  onRemoveAttachment={i => setAttachments(prev => prev.filter((_, idx) => idx !== i))}
                />
              </div>
            </div>
          </>
        )}
      </div>

      {/* ── Delete confirm modal ── */}
      {deleteConfirmId && (
        <ModalPortal>
        <div dir="rtl" className="fixed inset-0 z-50 flex items-center justify-center" style={{ background: 'rgba(0,0,0,0.6)' }} onClick={() => setDeleteConfirmId(null)}>
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="delete-dialog-title"
            className="p-6 max-w-sm w-full mx-4 shadow-2xl"
            style={{ borderRadius: 'var(--radius)', background: 'rgb(var(--bg-surface))', border: '1px solid rgba(255,255,255,0.1)' }}
            onClick={e => e.stopPropagation()}
          >
            <h3 id="delete-dialog-title" className="mb-2" style={{ fontWeight: 700, color: 'white', fontSize: 16 }}>מחיקת שיחה</h3>
            <p className="mb-5 text-sm" style={{ color: 'rgba(255,255,255,0.5)' }}>האם למחוק את השיחה? לא ניתן לשחזר.</p>
            <div className="flex gap-3 justify-end">
              {/* eslint-disable-next-line jsx-a11y/no-autofocus */}
              <button autoFocus onClick={() => setDeleteConfirmId(null)} className="px-4 py-2 text-sm transition-colors hover:bg-white/10" style={{ borderRadius: 'var(--radius)', color: 'rgba(255,255,255,0.6)' }}>ביטול</button>
              <button onClick={() => deleteSession(deleteConfirmId)} className="px-4 py-2 text-sm" style={{ borderRadius: 'var(--radius)', fontWeight: 500, background: 'rgba(255,80,80,0.15)', color: 'rgb(255,100,100)', border: '1px solid rgba(255,80,80,0.2)' }}>מחק</button>
            </div>
          </div>
        </div>
        </ModalPortal>
      )}

      {/* Close menu on outside click */}
      {menuId && <div className="fixed inset-0 z-40" onClick={() => setMenuId(null)} />}
    </div>
  );
}

// ─── Composer component ───────────────────────────────────────
function Composer({ inputRef, fileInputRef, input, setInput, attachments, setAttachments, loading, dragging, setDragging, onSubmit, onKeyDown, onFiles, onPaste, onRemoveAttachment }) {
  const canSend = (input.trim() || attachments.length > 0) && !loading;

  return (
    <div
      onDrop={e => { e.preventDefault(); setDragging(false); onFiles(e.dataTransfer.files); }}
      onDragOver={e => { e.preventDefault(); setDragging(true); }}
      onDragLeave={() => setDragging(false)}
      style={{
        borderRadius: 8,
        border: `1px solid ${dragging ? 'var(--yellow)' : 'rgba(255,255,255,0.12)'}`,
        background: 'rgba(255,255,255,0.05)',
        padding: '14px 16px 12px',
        transition: 'border-color 0.15s',
      }}
    >
      {/* Attachment previews */}
      {attachments.length > 0 && (
        <div className="flex flex-wrap gap-2 mb-3">
          {attachments.map((file, i) => (
            <div key={i} className="relative group flex items-center gap-1.5 px-2.5 py-1.5 text-xs"
              style={{ borderRadius: 'var(--radius)', background: 'rgba(255,255,255,0.08)', color: 'rgba(255,255,255,0.65)', border: '1px solid rgba(255,255,255,0.1)' }}>
              {file.type.startsWith('image/') ? (
                <img src={URL.createObjectURL(file)} alt="" className="w-8 h-8 object-cover" style={{ borderRadius: 'var(--radius)' }} />
              ) : (
                <Paperclip size={11} className="flex-none" />
              )}
              <span className="max-w-[120px] truncate">{file.name}</span>
              <button onClick={() => onRemoveAttachment(i)} className="flex-none opacity-50 hover:opacity-100 transition-opacity">
                <XIcon size={11} />
              </button>
            </div>
          ))}
        </div>
      )}

      {/* Textarea */}
      <textarea
        ref={inputRef}
        value={input}
        onChange={e => {
          setInput(e.target.value);
          e.target.style.height = 'auto';
          e.target.style.height = Math.min(e.target.scrollHeight, 220) + 'px';
        }}
        onKeyDown={onKeyDown}
        onPaste={onPaste}
        placeholder="שאלו את Nave AI כל דבר..."
        disabled={loading}
        rows={2}
        dir="rtl"
        className="w-full outline-none"
        style={{
          color: 'white',
          fontSize: '15px',
          lineHeight: 1.7,
          resize: 'none',
          overflow: 'hidden',
          minHeight: '60px',
          maxHeight: '220px',
          display: 'block',
          background: 'transparent',
          border: 'none',
          boxShadow: 'none',
          WebkitAppearance: 'none',
          caretColor: 'var(--yellow)',
        }}
      />

      {/* Bottom action row */}
      <div className="flex items-center justify-between mt-2">
        {/* Attach — right */}
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="flex items-center justify-center transition-colors hover:bg-white/10 focus:outline-none"
            style={{ borderRadius: 'var(--radius)', color: 'rgba(255,255,255,0.35)', width: 34, height: 34 }}
            title="הוסף קובץ או תמונה"
          >
            <Paperclip size={17} />
          </button>
          <input
            ref={fileInputRef}
            type="file"
            multiple
            accept="image/*,.pdf,.txt,.md,.csv,.docx"
            className="hidden"
            onChange={e => { onFiles(e.target.files); e.target.value = ''; }}
          />
        </div>

        {/* Send — left */}
        <button
          type="button"
          aria-label="שלח הודעה"
          onClick={onSubmit}
          disabled={!canSend}
          className="flex items-center justify-center transition-all focus:outline-none disabled:opacity-30"
          style={{
            borderRadius: 'var(--radius)',
            width: 42, height: 42,
            background: canSend ? 'var(--yellow)' : 'rgba(255,255,255,0.08)',
            color: canSend ? 'rgb(var(--accent-foreground))' : 'rgba(255,255,255,0.4)',
          }}
        >
          <Send size={17} />
        </button>
      </div>
    </div>
  );
}
