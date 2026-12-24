import ModalPortal from '../components/ModalPortal.jsx';
import { useState, useEffect, useRef, useCallback } from 'react';
import { useUser, useAuth } from '@clerk/clerk-react';
import {
  Send, Plus, Bot, MessageSquare, Paperclip, X as XIcon,
  Search, MoreHorizontal, Pencil, Trash2, ChevronLeft, ChevronRight,
  Copy, Check, StopCircle, ArrowDown, Banknote, Target, Megaphone, PanelLeftClose, PanelLeftOpen,
  BookOpen, FileText, Video,
} from 'lucide-react';
import ReactMarkdown from 'react-markdown';
import { Link } from 'react-router-dom';
import remarkGfm from 'remark-gfm';
import remarkBreaks from 'remark-breaks';

// ─── Constants ────────────────────────────────────────────────
const NAVE_AI_ID = 'c75373cc-18d4-4bab-b932-96605bacf5af';

const SUGGESTIONS = [
  { Icon: Banknote, title: 'תמחור הפרויקט הבא שלי', desc: 'נחשב יחד מה לגבות וכיצד להציג זאת ללקוח.' },
  { Icon: Target, title: 'שיפור הצעת הערך שלי', desc: 'נעבוד על המסרים כדי שיתחברו ללקוחות הנכונים.' },
  { Icon: MessageSquare, title: 'ניתוח שיחת מכירה', desc: 'נסקור שיחה שהייתה לך ונמצא מה אפשר לשפר.' },
  { Icon: Megaphone, title: 'יותר פניות איכותיות', desc: 'נאתר מה עוצר פניות ונבנה אסטרטגיה שעובדת.' },
];

// Attachments. Keep the types in step with server/lib/chatAttachments.js.
const DOC_TYPES = /\.(pdf|docx|txt|md|csv)$/i;
const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/gif', 'image/webp'];
const MAX_DOCS = 5;
const MAX_ATTACH_BYTES = 3 * 1024 * 1024; // the host refuses request bodies over 4.5MB, and base64 adds a third

// ─── API helpers ──────────────────────────────────────────────
function authHeader(token) {
  return token ? { Authorization: `Bearer ${token}` } : {};
}
const api = {
  threads:        (tok) => fetch('/api/nave-ai/threads', { headers: authHeader(tok) }).then(r => r.json()),
  createThread:   (uid, title, tok) => fetch('/api/nave-ai/threads', { method: 'POST', headers: { 'Content-Type': 'application/json', ...authHeader(tok) }, body: JSON.stringify({ userId: uid, title }) }).then(r => r.ok ? r.json() : null),
  renameThread:   (id, title) => fetch(`/api/nave-ai/threads/${id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ title }) }).then(r => r.json()),
  deleteThread:   (id, tok) => fetch(`/api/nave-ai/threads/${id}`, { method: 'DELETE', headers: authHeader(tok) }),
  messages:       (tid, tok) => fetch(`/api/nave-ai/threads/${tid}/messages`, { headers: authHeader(tok) }).then(r => r.json()),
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
  a: ({ href, children }) => {
    const isInternal = href && (href.startsWith('/') || href.startsWith(window.location.origin));
    return <a href={href} target={isInternal ? undefined : '_blank'} rel={isInternal ? undefined : 'noopener noreferrer'} style={{ color: 'rgb(245,193,24)', textDecoration: 'underline' }}>{children}</a>;
  },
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

// ─── Parse source tags from AI response ──────────────────────
// The server (server/lib/lessonRefs.js) writes [lesson:<title>|/training/…] for a lesson and
// [source:<playbook|workshop>|<title>|<link>] for a document with a stored link. Only those become buttons;
// anything else (an ID, a placeholder, an unresolved title) is hidden, never shown as a broken button.
const SOURCE_KINDS = {
  lesson:   { label: 'שיעור',   Icon: BookOpen },
  playbook: { label: 'פלייבוק', Icon: FileText },
  workshop: { label: 'סדנה',    Icon: Video },
};
const SOURCE_TAG = /\[(lesson|source|doc):([^\]]*)\]/g;
const isInternal = (u) => /^\/(?!\/)/.test(u);
const isSourceUrl = (u) => !!u && (/^https:\/\/\S+$/.test(u) || isInternal(u));

function parseLessonTags(content) {
  const sources = [];
  const seen = new Set();
  for (const m of content.matchAll(SOURCE_TAG)) {
    const parts = m[2].split('|').map(x => x.trim());
    const src = m[1] === 'lesson'
      ? { kind: 'lesson', title: parts[0], url: parts[1] }
      : m[1] === 'source' ? { kind: parts[0], title: parts[1], url: parts[2] } : null;
    if (!src?.title || !SOURCE_KINDS[src.kind] || seen.has(src.url)) continue;
    if (src.kind === 'lesson' ? !src.url?.startsWith('/training/') : !isSourceUrl(src.url)) continue;
    seen.add(src.url);
    sources.push(src);
  }
  const cleanContent = content
    .replace(SOURCE_TAG, '')
    .replace(/\[(lesson|source|doc):[^\]]*$/, '') // a tag still streaming in
    .trim();
  return { cleanContent, lessons: sources };
}

function SourceChip({ src }) {
  const { label, Icon } = SOURCE_KINDS[src.kind];
  // A title that already starts with its type ("פלייבוק: …", "פלייבוק | …") is shown once, after the label.
  const title = src.title.replace(new RegExp(`^${label}\\s*[:|\\-–—]\\s*`), '') || src.title;
  const style = { borderRadius: 'var(--radius)', background: 'rgba(255,255,255,0.08)', color: 'rgba(255,255,255,0.75)', border: '1px solid rgba(255,255,255,0.12)', textDecoration: 'none', cursor: 'pointer' };
  const body = (
    <>
      <Icon size={14} style={{ flexShrink: 0, opacity: 0.7 }} />
      <span style={{ fontSize: 12, color: 'rgba(255,255,255,0.45)' }}>{label}:</span>
      <span>{title}</span>
    </>
  );
  const cls = 'flex items-center gap-1.5 px-3 py-1.5 text-sm transition-colors hover:bg-white/15';
  return isInternal(src.url)
    ? <Link to={src.url} className={cls} style={style}>{body}</Link>
    : <a href={src.url} target="_blank" rel="noopener noreferrer" className={cls} style={style}>{body}</a>;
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
                <button onClick={() => onRetry(msg._retryText, msg._retryFiles)} className="underline hover:no-underline" style={{ color: 'rgba(255,255,255,0.6)' }}>נסה שוב</button>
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
              {lessons.map((src) => <SourceChip key={src.url} src={src} />)}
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

  // Transparency notice before first use (Nave, 2026-12-12). Acknowledgement is kept on the Clerk user
  // (unsafeMetadata — no new table) and in localStorage as a fallback.
  const NOTICE_KEY = 'nave_ai_notice_ack';
  const [noticeAck, setNoticeAck] = useState(() => { try { return !!localStorage.getItem(NOTICE_KEY); } catch { return false; } });
  const noticeAccepted = noticeAck || !!user?.unsafeMetadata?.naveAiNoticeAt;
  async function acceptNotice() {
    const at = new Date().toISOString();
    setNoticeAck(true);
    try { localStorage.setItem(NOTICE_KEY, at); } catch {}
    try { await user?.update({ unsafeMetadata: { ...(user.unsafeMetadata || {}), naveAiNoticeAt: at } }); } catch {}
  }

  // State
  const [sessions, setSessions]               = useState([]);
  const [currentId, setCurrentId]             = useState(null);
  const [messages, setMessages]               = useState([]);
  const [input, setInput]                     = useState('');
  const [attachments, setAttachments]         = useState([]);
  const [attachError, setAttachError]         = useState('');
  const [loading, setLoading]                 = useState(false);
  const [historyOpen, setHistoryOpen]         = useState(() => window.innerWidth >= 768);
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
  const lastScrollTopRef = useRef(0);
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

  // Scroll — follow new content only while the reader is at the bottom.
  // Scrolls the message list itself (scrollIntoView also moves the page around it on
  // phones) and jumps instantly: a smooth animation re-started on every streamed token
  // kept pulling a finger swipe back down, so the chat could not be scrolled on mobile.
  useEffect(() => {
    const el = scrollAreaRef.current;
    if (!atBottom || !el) return;
    el.scrollTop = el.scrollHeight;
    lastScrollTopRef.current = el.scrollTop;
  }, [messages, atBottom]);

  function scrollToBottom() {
    const el = scrollAreaRef.current;
    if (el) el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
    setAtBottom(true);
  }

  function handleScroll() {
    const el = scrollAreaRef.current;
    if (!el) return;
    const top = el.scrollTop;
    const movedUp = top < lastScrollTopRef.current - 2;
    lastScrollTopRef.current = top;
    // Any upward move by the reader stops auto-follow (a touch swipe moves a few px
    // at a time, so a distance-only check never let it go); reaching the bottom resumes it.
    if (movedUp) setAtBottom(false);
    else if (el.scrollHeight - top - el.clientHeight < 60) setAtBottom(true);
  }

  const isMobileView = () => !window.matchMedia('(min-width: 768px)').matches;

  // History helpers
  async function createThread(title) {
    if (!userId) return null;
    const tok = await getToken().catch(() => null);
    const thread = await api.createThread(userId, title, tok).catch(() => null);
    if (thread?.id) setSessions(prev => [thread, ...prev]);
    return thread;
  }

  async function openSession(s) {
    // On mobile the history is a drawer over the chat: close it so the chat can be read and scrolled.
    const mobile = isMobileView();
    if (mobile) setHistoryOpen(false);
    setCurrentId(s.id);
    setMessages([]);
    setAtBottom(true);
    lastScrollTopRef.current = 0;
    const tok = await getToken().catch(() => null);
    const msgs = await api.messages(s.id, tok).catch(() => []);
    setMessages(Array.isArray(msgs) ? msgs : []);
    // Don't focus on mobile: it opens the keyboard over half of the conversation.
    if (!mobile) setTimeout(() => inputRef.current?.focus(), 50);
  }

  function startFresh() {
    const mobile = isMobileView();
    if (mobile) setHistoryOpen(false);
    setCurrentId(null);
    setMessages([]);
    setInput('');
    setAttachments([]);
    setAttachError('');
    if (!mobile) setTimeout(() => inputRef.current?.focus(), 50);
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

  // onFinal: the server's normalized text (lesson references resolved) replaces the streamed text.
  async function drainSSE(reader, onChunk, onFinal) {
    const decoder = new TextDecoder();
    let buf = ''; // an SSE line can be split across reads
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buf += decoder.decode(value, { stream: true });
      const lines = buf.split('\n');
      buf = lines.pop();
      for (const line of lines) {
        if (!line.startsWith('data: ')) continue;
        const raw = line.slice(6).trim();
        if (raw === '[DONE]') return;
        try {
          const p = JSON.parse(raw);
          if (p.text) onChunk(p.text);
          if (typeof p.final === 'string' && onFinal) onFinal(p.final);
          // Server error mid-answer: say so instead of leaving an empty or cut bubble.
          if (p.error) onChunk('\n\n_משהו השתבש באמצע התשובה. נסה שוב בעוד רגע._');
        } catch {}
      }
    }
  }

  // Send
  // files: read attachments ({ type: 'image' | 'document', mediaType, data, name, file }).
  async function sendMessage(text, files = []) {
    if (loading || !noticeAccepted) return;
    const pick = (type) => files.filter(a => a.type === type).map(({ file, ...a }) => a);
    const imageAttachments = pick('image');
    const documentAttachments = pick('document');
    // The history keeps the document's name only, never its content.
    const displayContent = [
      text || imageAttachments.map(a => `[תמונה: ${a.name}]`).join(' '),
      ...documentAttachments.map(a => `[מסמך: ${a.name}]`),
    ].filter(Boolean).join('\n');
    if (!displayContent) return;

    const userMsg = {
      role: 'user',
      content: displayContent,
      ...(imageAttachments.length ? { images: imageAttachments } : {}),
      ...(documentAttachments.length ? { documents: documentAttachments } : {}), // kept in this page only, for follow-up questions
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
    const applyFinal = (text) => {
      accumulated = text;
      setMessages(prev => { const u = [...prev]; u[u.length - 1] = { role: 'assistant', content: accumulated }; return u; });
    };
    // Text only: the server reads role + content, and images kept in the page would swell every request.
    // Documents attached earlier in this open chat go along (newest first, as far as the limits allow).
    const documents = documentAttachments.map(d => ({ ...d, turn: nextMessages.length - 1 }));
    let room = MAX_ATTACH_BYTES * 4 / 3 - files.reduce((sum, a) => sum + a.data.length, 0);
    for (let turn = prevMessages.length - 1; turn >= 0; turn--) {
      for (const d of prevMessages[turn].documents || []) {
        if (documents.length >= MAX_DOCS || d.data.length > room) continue;
        room -= d.data.length;
        documents.push({ ...d, turn });
      }
    }
    const body = JSON.stringify({
      messages: nextMessages.map(({ role, content }) => ({ role, content })),
      imageAttachments,
      documentAttachments: documents,
      lastUserText: text,
      agentId: NAVE_AI_ID,
      threadId,
    });
    try {
      const token = await getToken();
      const res = await fetch('/api/nave-ai/chat', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        signal: ctrl.signal,
        body,
      });

      if (res.status === 401) {
        // Try once more with a force-refreshed token
        const freshToken = await getToken({ skipCache: true }).catch(() => null);
        if (freshToken && freshToken !== token) {
          const retry = await fetch('/api/nave-ai/chat', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${freshToken}` },
            signal: ctrl.signal,
            body,
          }).catch(() => null);
          if (retry && retry.ok) {
            fetchOk = true;
            if (threadId) {
              api.saveMessages(threadId, [{ role: 'user', content: displayContent, images: imageAttachments.length ? imageAttachments : null }]).catch(() => {});
            }
            await drainSSE(retry.body.getReader(), chunk => {
              accumulated += chunk;
              setMessages(prev => { const u = [...prev]; u[u.length - 1] = { role: 'assistant', content: accumulated }; return u; });
            }, applyFinal);
            return;
          }
        }
        try { localStorage.setItem('nave_ai_pending_msg', text); } catch {}
        accumulated = 'הפגישה פגה — נכנס מחדש ותוכל להמשיך.';
        setMessages(prev => { const u = [...prev]; u[u.length - 1] = { role: 'assistant', content: accumulated }; return u; });
        return;
      }

      // Blocked before the model (kill switch / usage cap) or another server error: show the server's message.
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        // The attachment was refused: nothing was sent. Take the message back to the composer with the reason.
        if (files.length && (body.error === 'attachment' || res.status === 413)) {
          setMessages(prevMessages);
          setInput(text);
          setAttachments(files.map(a => a.file));
          setAttachError(body.message || 'הקבצים גדולים מדי. אפשר לצרף עד 3MB להודעה.');
          return;
        }
        // A constant, not `accumulated`: React runs the updater later, and `accumulated` must stay ''
        // (not a reply: nothing to save in finally).
        const notice = body.message || 'משהו השתבש. נסה שוב בעוד רגע.';
        setMessages(prev => { const u = [...prev]; u[u.length - 1] = { role: 'assistant', content: notice }; return u; });
        return;
      }

      fetchOk = true;
      // Save user message only after confirmed 2xx response
      if (threadId) {
        api.saveMessages(threadId, [{ role: 'user', content: displayContent, images: imageAttachments.length ? imageAttachments : null }]).catch(() => {});
      }

      await drainSSE(res.body.getReader(), chunk => {
        accumulated += chunk;
        setMessages(prev => { const u = [...prev]; u[u.length - 1] = { role: 'assistant', content: accumulated }; return u; });
      }, applyFinal);
    } catch (err) {
      if (err.name !== 'AbortError') {
        accumulated = '__NETWORK_ERROR__';
        setMessages(prev => { const u = [...prev]; u[u.length - 1] = { role: 'assistant', content: accumulated, _retryText: text, _retryFiles: files }; return u; });
      }
    } finally {
      setLoading(false);
      setAbortCtrl(null);
      setTimeout(() => inputRef.current?.focus(), 50);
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

    setAttachError('');

    let files;
    try {
      files = await Promise.all(pending.map(file => new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = e => resolve({
          type: DOC_TYPES.test(file.name) ? 'document' : 'image',
          mediaType: file.type, data: e.target.result.split(',')[1] || '', name: file.name, file,
        });
        reader.onerror = reject;
        reader.readAsDataURL(file);
      })));
    } catch {
      setInput(text);
      setAttachments(pending);
      setAttachError('לא הצלחתי לקרוא את הקובץ מהמכשיר. נסה לצרף אותו שוב.');
      return;
    }

    sendMessage(text, files);
  }

  function handleKeyDown(e) {
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); handleSubmit(); }
  }

  function handleFiles(files) {
    const added = Array.from(files);
    if (!added.length) return;
    const bad = added.find(f => !DOC_TYPES.test(f.name) && !IMAGE_TYPES.includes(f.type));
    if (bad) {
      setAttachError(`אי אפשר לצרף את "${bad.name}". אפשר לצרף PDF, Word (docx), TXT, MD, CSV או תמונה (JPG, PNG, GIF, WEBP).`);
      return;
    }
    if ([...attachments, ...added].filter(f => DOC_TYPES.test(f.name)).length > MAX_DOCS) {
      setAttachError(`אפשר לצרף עד ${MAX_DOCS} מסמכים להודעה.`);
      return;
    }
    if ([...attachments, ...added].reduce((sum, f) => sum + f.size, 0) > MAX_ATTACH_BYTES) {
      setAttachError('הקבצים גדולים מדי. אפשר לצרף עד 3MB להודעה.');
      return;
    }
    setAttachError('');
    setAttachments(prev => [...prev, ...added]);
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

  const inChat = !!currentId || messages.length > 0;

  // ── Render ──────────────────────────────────────────────────
  return (
    <div className="flex h-full overflow-hidden" style={{ background: 'rgb(var(--bg-base))' }}>

      {/* ── Chat history sidebar ── */}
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
          historyOpen
            ? 'fixed left-0 top-0 h-full z-30 md:static md:z-auto'
            : 'fixed left-0 top-0 h-full z-30 md:static -translate-x-full md:translate-x-0',
        ].join(' ')}
        style={{
          width: historyOpen ? 220 : 0,
          minWidth: historyOpen ? 220 : 0,
          borderLeft: historyOpen ? '1px solid rgba(255,255,255,0.07)' : 'none',
          background: 'rgb(var(--bg-chrome))',
          overflow: 'hidden',
          display: historyOpen ? 'flex' : 'none',
          direction: 'rtl',
          transition: 'width 0.2s, min-width 0.2s',
        }}
      >
        {/* Sidebar header */}
        <div
          className="flex-none flex items-center justify-between px-4"
          style={{ height: 64, borderBottom: '1px solid rgba(255,255,255,0.07)', flexShrink: 0 }}
        >
          <span style={{ fontWeight: 700, color: 'white', fontSize: 15 }}>Nave AI</span>
          <button
            onClick={() => setHistoryOpen(false)}
            className="p-1.5 transition-colors hover:bg-white/10"
            style={{ borderRadius: 'var(--radius)', color: 'rgba(255,255,255,0.4)' }}
          >
            <PanelLeftOpen size={16} />
          </button>
        </div>

        {/* Search */}
        <div className="flex-none px-3 pt-3 pb-2">
          <div className="relative">
            <Search size={13} className="absolute top-1/2 -translate-y-1/2 right-3 pointer-events-none" style={{ color: 'rgba(255,255,255,0.3)' }} />
            <input
              type="text"
              value={search}
              onChange={e => setSearch(e.target.value)}
              placeholder="חיפוש שיחות..."
              className="w-full pr-8 pl-3 py-2 text-xs outline-none"
              style={{ borderRadius: 'var(--radius)', background: 'transparent', color: 'rgba(255,255,255,0.75)', border: 'none' }}
              dir="rtl"
            />
          </div>
        </div>

        {/* New chat */}
        <div className="flex-none px-3 pb-3">
          <button
            onClick={startFresh}
            className="w-full flex items-center gap-2 px-3 py-2 text-sm transition-colors hover:bg-white/10"
            style={{ borderRadius: 'var(--radius)', fontWeight: 500, color: 'rgba(255,255,255,0.65)', border: 'none' }}
          >
            <Plus size={14} />
            שיחה חדשה
          </button>
        </div>

        {/* Session list */}
        <div
          className="flex-1 overflow-y-auto py-1 px-2"
          style={{ scrollbarWidth: 'thin', scrollbarColor: 'rgba(255,255,255,0.1) transparent', borderTop: '1px solid rgba(255,255,255,0.06)' }}
        >
          {!hasHistory && (
            <p className="text-xs text-center mt-8" style={{ color: 'rgba(255,255,255,0.2)' }}>אין שיחות עדיין</p>
          )}
          {search.trim() && filtered.length === 0 && (
            <p className="text-xs text-center mt-8" style={{ color: 'rgba(255,255,255,0.2)' }}>לא נמצאו תוצאות</p>
          )}

          {Object.entries(grouped).map(([label, items]) => {
            if (!items.length) return null;
            return (
              <div key={label} className="mb-3 mt-3">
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
                        style={{ borderRadius: 'var(--radius)', background: 'rgba(255,255,255,0.1)', color: 'white', border: '1px solid rgba(253,211,36,0.4)' }}
                        autoFocus
                        dir="rtl"
                      />
                    ) : (
                      <button
                        onClick={() => openSession(s)}
                        className="w-full text-right px-3 py-2 text-xs truncate transition-colors hover:bg-white/08 flex items-center gap-2"
                        style={{
                          borderRadius: 'var(--radius)',
                          color: s.id === currentId ? 'white' : 'rgba(255,255,255,0.55)',
                          background: s.id === currentId ? 'rgba(255,255,255,0.09)' : 'transparent',
                        }}
                      >
                        <span className="flex-1 truncate text-right">{s.title}</span>
                      </button>
                    )}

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
      </div>

      {/* ── Main chat workspace ── */}
      <div className="flex-1 flex flex-col min-w-0 overflow-hidden relative" dir="rtl">

        {/* Workspace header */}
        <div
          className="flex-none shrink-0 flex items-center gap-3 px-5 border-b"
          style={{ height: 64, borderColor: 'rgba(255,255,255,0.07)', background: 'rgb(var(--bg-chrome))' }}
        >
          {!historyOpen && (
            <button
              onClick={() => setHistoryOpen(true)}
              className="p-1.5 transition-colors hover:bg-white/10"
              style={{ borderRadius: 'var(--radius)', color: 'rgba(255,255,255,0.4)' }}
              title="פתח היסטוריה"
            >
              <PanelLeftClose size={16} />
            </button>
          )}
          {inChat && currentId && (
            <span className="text-xs truncate" style={{ color: 'rgba(255,255,255,0.4)' }}>
              {sessions.find(s => s.id === currentId)?.title}
            </span>
          )}
        </div>

        {/* Content area */}
        {!inChat ? (
          /* ── Welcome / home state ── */
          <div className="flex-1 flex flex-col min-h-0 overflow-hidden">
            {/* Scrollable center content */}
            <div className="flex-1 overflow-y-auto flex flex-col items-center px-5" style={{ paddingTop: 'clamp(20px, 4vh, 60px)', paddingBottom: 20 }}>
              <div className="mb-4 flex items-center justify-center" style={{ width: 48, height: 48, borderRadius: 'var(--radius)', background: 'rgba(253,211,36,0.12)', border: '1px solid rgba(253,211,36,0.25)' }}>
                <Bot size={24} style={{ color: 'var(--yellow)' }} />
              </div>
              <h1
                className="mb-2 text-center"
                style={{ fontWeight: 700, color: 'white', fontSize: 'clamp(22px, 2.6vw, 36px)', letterSpacing: '-0.02em' }}
              >
                {firstName ? `היי ${firstName}, על מה עובדים?` : 'על מה עובדים היום?'}
              </h1>
              <p className="mb-6 text-center" style={{ color: 'rgba(255,255,255,0.65)', fontSize: 'clamp(14px, 1.4vw, 18px)', lineHeight: 1.65, maxWidth: 460 }}>
                אני כאן כדי לעזור לך לחשוב, לקבל החלטות ולבנות עסק טוב יותר.
              </p>
              <p className="mb-6 -mt-3 text-center" style={{ color: 'rgba(255,255,255,0.4)', fontSize: 12, maxWidth: 460 }}>
                NaveAI הוא מנטור AI. נווה עשוי לעיין בשיחות לצורך תמיכה ושיפור המנטורינג.
              </p>

              {/* Suggestions — 4 horizontal rows */}
              <div className="w-full" style={{ maxWidth: 580, borderTop: '1px solid rgba(255,255,255,0.08)' }}>
                {SUGGESTIONS.map(({ Icon, title, desc }, i) => (
                  <button
                    key={i}
                    onClick={() => sendMessage(title)}
                    className="w-full flex items-center gap-3 px-4 py-3 text-right transition-colors hover:bg-white/05"
                    style={{ borderBottom: '1px solid rgba(255,255,255,0.08)' }}
                    dir="rtl"
                  >
                    <Icon size={18} style={{ flexShrink: 0, color: 'var(--yellow)' }} />
                    <span style={{ color: 'rgba(255,255,255,0.95)', fontWeight: 600, fontSize: 'clamp(13px, 1.2vw, 16px)', flexShrink: 0 }}>{title}</span>
                    <span style={{ color: 'rgba(255,255,255,0.5)', fontSize: 'clamp(12px, 1.1vw, 14px)', lineHeight: 1.4, marginRight: 8, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{desc}</span>
                  </button>
                ))}
              </div>
            </div>

            {/* Composer — anchored at bottom of workspace */}
            <div className="flex-none px-5 pb-5 pt-2">
              <div style={{ maxWidth: 620, margin: '0 auto' }}>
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
                  attachError={attachError}
                  onRemoveAttachment={i => { setAttachError(''); setAttachments(prev => prev.filter((_, idx) => idx !== i)); }}
                />
                <p className="text-center mt-2.5" style={{ fontSize: 11, color: 'rgba(255,255,255,0.22)' }}>
                  Nave AI יכול לטעות. בדקו מידע חשוב.
                </p>
              </div>
            </div>
          </div>
        ) : (
          /* ── Active chat ── */
          <>
            <div
              ref={scrollAreaRef}
              onScroll={handleScroll}
              className="flex-1 min-h-0 overflow-y-auto px-5 py-6"
              style={{ scrollbarWidth: 'thin', scrollbarColor: 'rgba(255,255,255,0.08) transparent', overscrollBehavior: 'contain', WebkitOverflowScrolling: 'touch' }}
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

            {!atBottom && (
              <button
                onClick={scrollToBottom}
                className="absolute bottom-36 left-1/2 -translate-x-1/2 flex items-center gap-1.5 px-3 py-1.5 shadow-lg transition-all hover:scale-105"
                style={{ borderRadius: 'var(--radius)', background: 'rgb(var(--bg-elevated))', color: 'rgba(255,255,255,0.6)', border: '1px solid rgba(255,255,255,0.1)', fontSize: 12 }}
              >
                <ArrowDown size={13} /> חזור למטה
              </button>
            )}

            <div className="flex-none px-5 pb-4 pt-2">
              <div style={{ maxWidth: 800, margin: '0 auto' }}>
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
                  attachError={attachError}
                  onRemoveAttachment={i => { setAttachError(''); setAttachments(prev => prev.filter((_, idx) => idx !== i)); }}
                />
                <p className="text-center mt-2" style={{ fontSize: 11, color: 'rgba(255,255,255,0.22)' }}>
                  Nave AI יכול לטעות. בדקו מידע חשוב.
                </p>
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
              <button autoFocus onClick={() => setDeleteConfirmId(null)} className="px-4 py-2 text-sm transition-colors hover:bg-white/10" style={{ borderRadius: 'var(--radius)', color: 'rgba(255,255,255,0.6)' }}>ביטול</button>
              <button onClick={() => deleteSession(deleteConfirmId)} className="px-4 py-2 text-sm" style={{ borderRadius: 'var(--radius)', fontWeight: 500, background: 'rgba(255,80,80,0.15)', color: 'rgb(255,100,100)', border: '1px solid rgba(255,80,80,0.2)' }}>מחק</button>
            </div>
          </div>
        </div>
        </ModalPortal>
      )}

      {/* Transparency notice — before first use; not dismissible without acknowledging */}
      {user && !noticeAccepted && (
        <ModalPortal>
        <div dir="rtl" className="fixed inset-0 z-50 flex items-center justify-center" style={{ background: 'rgba(0,0,0,0.6)' }}>
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="notice-dialog-title"
            className="p-6 max-w-md w-full mx-4 shadow-2xl"
            style={{ borderRadius: 'var(--radius)', background: 'rgb(var(--bg-surface))', border: '1px solid rgba(255,255,255,0.1)' }}
          >
            <h3 id="notice-dialog-title" className="mb-3" style={{ fontWeight: 700, color: 'white', fontSize: 16 }}>לפני שמתחילים 🙂</h3>
            <div className="mb-5 text-sm space-y-2" style={{ color: 'rgba(255,255,255,0.7)', lineHeight: 1.65 }}>
              <p>NaveAI הוא מנטור AI, לא נווה עצמו. התשובות נוצרות על ידי מודל בינה מלאכותית של ספק חיצוני, על בסיס השיטה של Creative Expert והנתונים שמילאת באפליקציה.</p>
              <p>נווה עשוי לעיין בשיחות שלך עם NaveAI, כדי לתמוך בך ולשפר את המנטורינג. השיחות שלך לא מוצגות לתלמידים אחרים.</p>
            </div>
            <div className="flex justify-end">
              <button autoFocus onClick={acceptNotice} className="px-4 py-2 text-sm" style={{ borderRadius: 'var(--radius)', fontWeight: 600, background: 'var(--yellow)', color: '#000' }}>הבנתי, אפשר להתחיל</button>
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
function Composer({ inputRef, fileInputRef, input, setInput, attachments, setAttachments, loading, dragging, setDragging, onSubmit, onKeyDown, onFiles, onPaste, onRemoveAttachment, attachError }) {
  const canSend = (input.trim() || attachments.length > 0) && !loading;

  return (
    <div
      onDrop={e => { e.preventDefault(); setDragging(false); onFiles(e.dataTransfer.files); }}
      onDragOver={e => { e.preventDefault(); setDragging(true); }}
      onDragLeave={() => setDragging(false)}
      style={{
        borderRadius: 14,
        border: `1px solid ${dragging ? 'var(--yellow)' : 'rgba(255,255,255,0.12)'}`,
        background: 'transparent',
        transition: 'border-color 0.15s',
      }}
    >
      {/* Attachment previews */}
      {attachments.length > 0 && (
        <div className="flex flex-wrap gap-2 px-4 pt-3">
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

      {attachError && (
        <p role="alert" className="px-4 pt-3 text-xs" dir="rtl" style={{ color: 'rgba(255,100,100,0.85)' }}>{attachError}</p>
      )}

      {/* Row 1: textarea */}
      <textarea
        ref={inputRef}
        value={input}
        onChange={e => {
          setInput(e.target.value);
          e.target.style.height = 'auto';
          e.target.style.height = Math.min(e.target.scrollHeight, 200) + 'px';
        }}
        onKeyDown={onKeyDown}
        onPaste={onPaste}
        placeholder="שאלו את Nave AI כל דבר..."
        disabled={loading}
        rows={1}
        dir="rtl"
        className="w-full outline-none"
        style={{
          color: 'rgba(255,255,255,0.9)',
          fontSize: '18px',
          lineHeight: 1.6,
          resize: 'none',
          overflow: 'hidden',
          minHeight: '26px',
          maxHeight: '200px',
          display: 'block',
          background: 'transparent',
          border: 'none',
          boxShadow: 'none',
          WebkitAppearance: 'none',
          caretColor: 'var(--yellow)',
          padding: '16px 20px 8px',
        }}
      />

      {/* Row 2: attach (right/RTL) + send (left/RTL) */}
      <div className="flex items-center justify-between" style={{ padding: '8px 12px 12px', borderTop: '1px solid rgba(255,255,255,0.08)' }}>
        {/* Attach button — right side in RTL layout */}
        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          className="flex items-center justify-center transition-colors hover:bg-white/10 focus:outline-none"
          style={{ borderRadius: 8, color: 'rgba(255,255,255,0.4)', width: 32, height: 32, background: 'rgba(255,255,255,0.07)' }}
          title="הוסף קובץ או תמונה"
        >
          <Paperclip size={15} />
        </button>
        <input
          ref={fileInputRef}
          type="file"
          multiple
          accept="image/*,.pdf,.txt,.md,.csv,.docx"
          className="hidden"
          onChange={e => { onFiles(e.target.files); e.target.value = ''; }}
        />

        {/* Send button — left side in RTL layout */}
        <button
          type="button"
          aria-label="שלח הודעה"
          onClick={onSubmit}
          disabled={!canSend}
          className="flex items-center justify-center transition-all focus:outline-none disabled:opacity-30"
          style={{
            borderRadius: 8,
            width: 36, height: 36,
            background: canSend ? 'var(--yellow)' : 'rgba(255,255,255,0.07)',
            color: canSend ? 'rgb(var(--accent-foreground))' : 'rgba(255,255,255,0.35)',
          }}
        >
          <Send size={15} />
        </button>
      </div>
    </div>
  );
}
