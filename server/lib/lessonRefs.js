// Lesson references in NaveAI answers.
// The model may write [lesson:Title], [lesson:UUID], [lesson:Title|lesson:UUID], a placeholder
// ([lesson:...]) or a tag inside a sentence. normalizeLessonTags() turns every tag it can resolve to a
// real lesson into [lesson:<exact title>|/training/<module_key>/<lesson id>] on its own line (the route
// TrainingLesson.jsx serves), and drops what it cannot resolve, so the student never sees an internal
// ID or a broken button. No URL is ever built from model text: only from the lesson row.

const UUID_RE = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;
const TAG_RE = /\[lesson:([^\]]*)\]/g;

// Letters and digits only: ignores quotes, emoji, punctuation and spacing differences.
const norm = (s) => String(s || '').normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');

/** lessons: [{ id, title, module_key }], docs: [{ title }] */
export function buildLessonIndex(lessons = [], docs = []) {
  const byId = new Map();
  const byTitle = new Map();
  for (const l of lessons) {
    if (!l?.id || !l?.title || !l?.module_key) continue;
    const ref = { id: l.id, title: l.title.trim(), url: `/training/${encodeURIComponent(l.module_key)}/${l.id}` };
    byId.set(l.id.toLowerCase(), ref);
    const k = norm(l.title);
    if (k && !byTitle.has(k)) byTitle.set(k, ref);
  }
  const docTitles = new Map();
  for (const d of docs) if (d?.title && norm(d.title)) docTitles.set(norm(d.title), d.title.trim());
  return { byId, byTitle, docTitles };
}

function resolve(inner, index) {
  const id = inner.match(UUID_RE)?.[0];
  if (id) return { lesson: index.byId.get(id.toLowerCase()) || null };
  const title = inner.split('|')[0];
  const k = norm(title);
  if (!k) return {};
  if (index.byTitle.has(k)) return { lesson: index.byTitle.get(k) };
  if (index.docTitles.has(k)) return { doc: index.docTitles.get(k) };
  return {};
}

/** Returns { text, lessons, changed }. Pure: no I/O. */
export function normalizeLessonTags(text, index) {
  if (!text || !index || !text.includes('[lesson:')) return { text, lessons: [], changed: false };
  const found = [];
  const lines = text.split('\n').map((line) => {
    if (!line.includes('[lesson:')) return line;
    const standalone = line.replace(TAG_RE, '').trim() === '';
    const out = line.replace(TAG_RE, (_, inner) => {
      const { lesson, doc } = resolve(inner, index);
      if (lesson) found.push(lesson);
      if (standalone) return doc && !lesson ? doc : '';        // chips are appended at the end
      return lesson ? `"${lesson.title}"` : (doc || '');        // inside a sentence: plain title
    });
    return standalone ? out.trim() : out.replace(/ {2,}/g, ' ').replace(/ +([.,:;!?])/g, '$1');
  });
  const seen = new Set();
  const lessons = found.filter((l) => !seen.has(l.id) && seen.add(l.id));
  let body = lines.join('\n').replace(/\n{3,}/g, '\n\n').trimEnd();
  if (lessons.length) body += '\n\n' + lessons.map((l) => `[lesson:${l.title.replace(/[\]|]/g, ' ')}|${l.url}]`).join('\n');
  return { text: body, lessons, changed: body !== text };
}
