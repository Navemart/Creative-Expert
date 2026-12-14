// Lesson references in NaveAI answers.
// The model may write [lesson:Title], [lesson:UUID], [lesson:Title|lesson:UUID], a placeholder
// ([lesson:...]) or a tag inside a sentence. normalizeLessonTags() turns every tag it can resolve to a
// real lesson into [lesson:<exact title>|/training/<module_key>/<lesson id>] on its own line (the route
// TrainingLesson.jsx serves), and drops what it cannot resolve, so the student never sees an internal
// ID or a broken button. No URL is ever built from model text: only from the lesson row.
// Documents (playbooks, workshops) use the same path: [lesson:|doc:|source:<title or id>] resolves to
// [source:<kind>|<exact title>|<source_url>] when the document row has a link, and to its plain title
// when it has none. A lesson the student cannot open (canOpen) is also left as plain title.

const UUID_RE = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;
const TAG_RE = /\[(?:lesson|doc|source):([^\]]*)\]/g;
const HAS_TAG = /\[(?:lesson|doc|source):/;
export const DOC_KINDS = { playbook: 'פלייבוק', workshop: 'סדנה' };
// https:// links, or an in-app path (not //host). The same rule is a CHECK constraint on ai_documents.source_url.
export const isSafeSourceUrl = (u) => typeof u === 'string' && /^(https:\/\/[^\s\]|]+|\/(?!\/)[^\s\]|]*)$/.test(u);

// Letters and digits only: ignores quotes, emoji, punctuation and spacing differences.
const norm = (s) => String(s || '').normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');

/** lessons: [{ id, title, module_key }], docs: [{ id, title, source_url, source_kind }] */
export function buildLessonIndex(lessons = [], docs = []) {
  const byId = new Map();
  const byTitle = new Map();
  for (const l of lessons) {
    if (!l?.id || !l?.title || !l?.module_key) continue;
    const ref = { id: l.id, kind: 'lesson', module_key: l.module_key, title: l.title.trim(), url: `/training/${encodeURIComponent(l.module_key)}/${l.id}` };
    byId.set(l.id.toLowerCase(), ref);
    const k = norm(l.title);
    if (k && !byTitle.has(k)) byTitle.set(k, ref);
  }
  const docTitles = new Map();
  for (const d of docs) {
    if (!d?.title || !norm(d.title)) continue;
    const linked = isSafeSourceUrl(d.source_url) && DOC_KINDS[d.source_kind];
    const ref = { id: d.id, kind: linked ? d.source_kind : null, title: d.title.trim(), url: linked ? d.source_url : null };
    if (!docTitles.has(norm(d.title))) docTitles.set(norm(d.title), ref);
    if (d.id) byId.set(String(d.id).toLowerCase(), { doc: ref });
  }
  return { byId, byTitle, docTitles };
}

function resolve(inner, index) {
  // Already normalized: <kind>|<title>|<link> — resolve by title (the link may itself contain an ID).
  const parts = inner.split('|');
  if (parts.length >= 3 && DOC_KINDS[parts[0].trim()]) return resolveTitle(parts[1], index);
  const id = inner.match(UUID_RE)?.[0];
  if (id) { const r = index.byId.get(id.toLowerCase()); return r?.doc ? { doc: r.doc } : { lesson: r || null }; }
  return resolveTitle(parts[0], index);
}

function resolveTitle(title, index) {
  const k = norm(title);
  if (!k) return {};
  if (index.byTitle.has(k)) return { lesson: index.byTitle.get(k) };
  if (index.docTitles.has(k)) return { doc: index.docTitles.get(k) };
  return {};
}

const clean = (t) => t.replace(/[\]|]/g, ' ');
const chip = (r) => r.kind === 'lesson' ? `[lesson:${clean(r.title)}|${r.url}]` : `[source:${r.kind}|${clean(r.title)}|${r.url}]`;

/**
 * Returns { text, lessons, sources, changed }. Pure: no I/O.
 * opts.canOpen(lessonRef) → false leaves a lesson the student cannot open as its plain title (no button).
 * Buttons are appended once each, in the order the answer cites them.
 */
export function normalizeLessonTags(text, index, opts = {}) {
  if (!text || !index || !HAS_TAG.test(text)) return { text, lessons: [], sources: [], changed: false };
  const canOpen = opts.canOpen || (() => true);
  const found = [];
  const lines = text.split('\n').map((line) => {
    if (!HAS_TAG.test(line)) return line;
    const standalone = line.replace(TAG_RE, '').trim() === '';
    const out = line.replace(TAG_RE, (_, inner) => {
      const { lesson, doc } = resolve(inner, index);
      const ref = lesson ? (canOpen(lesson) ? lesson : null) : (doc?.url ? doc : null);
      const plain = (lesson || doc)?.title || '';
      if (ref) found.push(ref);
      if (standalone) return ref ? '' : plain;                 // buttons are appended at the end
      return ref ? `"${ref.title}"` : plain;                    // inside a sentence: plain title
    });
    return standalone ? out.trim() : out.replace(/ {2,}/g, ' ').replace(/ +([.,:;!?])/g, '$1');
  });
  const seen = new Set();
  const sources = found.filter((r) => !seen.has(r.url) && seen.add(r.url));
  let body = lines.join('\n').replace(/\n{3,}/g, '\n\n').trimEnd();
  if (sources.length) body += '\n\n' + sources.map(chip).join('\n');
  return { text: body, lessons: sources.filter((r) => r.kind === 'lesson'), sources, changed: body !== text };
}
