// Documents attached to a NaveAI chat message → Anthropic document blocks.
// The file lives only inside this request: nothing is written to storage, the database or the log
// (the conversation history keeps only its name, inside the message text).
//
// PDF is read by the model itself (scanned pages included); .docx / .txt / .md / .csv are sent as text.
// Everything is checked BEFORE the budget reservation and the answer: a document that cannot be read
// refuses the request with a message for the student, so an answer never pretends to have seen it.
import mammoth from 'mammoth';
import { PRICES } from './pricing.js';

export const MAX_DOCUMENTS = 5;
// Total tokens of the attached documents (≈ 20–30 PDF pages). Keeps one message at a few cents.
export const MAX_DOCUMENT_TOKENS = 60_000;
const MAX_TEXT_CHARS = 400_000; // far above the token limit; avoids counting huge files

export class AttachmentError extends Error {
  constructor(message, status = 400) { super(message); this.status = status; }
}

function decodeText(buf) {
  if (buf[0] === 0xff && buf[1] === 0xfe) return new TextDecoder('utf-16le').decode(buf);
  try { return new TextDecoder('utf-8', { fatal: true }).decode(buf); } catch { /* not UTF-8 */ }
  return new TextDecoder('windows-1255').decode(buf); // Hebrew CSV/TXT saved by older Windows programs
}

async function toBlock(doc) {
  const name = typeof doc?.name === 'string' ? doc.name.slice(0, 200) : '';
  const ext = name.toLowerCase().match(/\.([a-z0-9]+)$/)?.[1];
  const unreadable = new AttachmentError(`לא הצלחתי לקרוא את הקובץ "${name}". ייתכן שהוא פגום, ריק או מוגן בסיסמה.`);
  if (!['pdf', 'docx', 'txt', 'md', 'csv'].includes(ext)) {
    throw new AttachmentError(`סוג הקובץ "${name}" לא נתמך. אפשר לצרף PDF, Word (docx), TXT, MD או CSV.`);
  }
  const buf = Buffer.from(typeof doc.data === 'string' ? doc.data : '', 'base64');
  if (!buf.length) throw unreadable;

  if (ext === 'pdf') {
    if (!buf.subarray(0, 1024).includes('%PDF')) throw unreadable;
    return { type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: buf.toString('base64') }, title: name };
  }
  let text;
  try { text = ext === 'docx' ? (await mammoth.extractRawText({ buffer: buf })).value : decodeText(buf); } catch { throw unreadable; }
  if (!text.trim() || text.includes('\0')) throw unreadable;
  if (text.length > MAX_TEXT_CHARS) throw tooLong();
  return { type: 'document', source: { type: 'text', media_type: 'text/plain', data: text }, title: name };
}

const tooLong = () => new AttachmentError('המסמך ארוך מדי לקריאה בצ\'אט (עד כ-20 עמודים). אפשר לצרף רק את החלק הרלוונטי.');

/**
 * Documents of the conversation: `turn` is the index of the message each one was attached to.
 * The new message's documents must all be readable. Earlier ones (resent while the chat is open, so
 * follow-up questions still see them) are left out when everything together is over the limits.
 * Returns { byTurn: Map(turn → blocks), tokens }.
 */
export async function conversationDocuments(docs, messages, opts) {
  if (!Array.isArray(docs)) throw new AttachmentError('הקובץ המצורף לא תקין.');
  const last = messages.length - 1;
  const turnOf = (d) => (Number.isInteger(d?.turn) && messages[d.turn]?.role === 'user' ? d.turn : last);
  const current = docs.filter(d => turnOf(d) === last);
  const earlier = docs.filter(d => turnOf(d) !== last).sort((a, b) => turnOf(a) - turnOf(b));
  let used = current;
  let result = await prepareDocuments(current, opts);
  if (earlier.length) {
    try {
      result = await prepareDocuments([...earlier, ...current], opts);
      used = [...earlier, ...current];
    } catch (e) { if (!(e instanceof AttachmentError)) throw e; }
  }
  const byTurn = new Map();
  used.forEach((d, i) => byTurn.set(turnOf(d), [...(byTurn.get(turnOf(d)) || []), result.blocks[i]]));
  return { byTurn, tokens: result.tokens };
}

// Added (for the model only) to an old message whose document is no longer sent. Without it the model
// sees a bare file name and takes back the correct answer it gave when it had the document.
const GONE_NOTE = '\n(הערת מערכת: הקובץ צורף ונקרא במלואו כשההודעה נשלחה, והתשובה שאחריה התבססה עליו. התוכן שלו כבר לא זמין כאן; אם צריך אותו שוב, יש לבקש לצרף את הקובץ מחדש.)';
export const noteMissingDocument = (text) => (/\[מסמך: [^\n]+\]\s*$/.test(text) ? text + GONE_NOTE : text);

/** Returns { blocks, tokens }. Throws AttachmentError (message is shown to the student). */
async function prepareDocuments(docs, { anthropic, model }) {
  if (!docs.length) return { blocks: [], tokens: 0 };
  if (docs.length > MAX_DOCUMENTS) throw new AttachmentError(`אפשר לצרף עד ${MAX_DOCUMENTS} מסמכים להודעה.`);

  const blocks = [];
  for (const d of docs) blocks.push(await toBlock(d));

  // Free call (not a model answer). It also opens the PDF, so a broken or locked one is refused here.
  let tokens;
  try {
    ({ input_tokens: tokens } = await anthropic.messages.countTokens({
      model, messages: [{ role: 'user', content: [...blocks, { type: 'text', text: '.' }] }],
    }));
  } catch (e) {
    console.error('[nave-ai][document] check failed', { status: e.status });
    if (e.status === 400 || e.status === 413) throw new AttachmentError('לא הצלחתי לקרוא את המסמך. ייתכן שהוא פגום, מוגן בסיסמה או ארוך מדי.');
    throw new AttachmentError('לא הצלחתי לקרוא את המסמך כרגע. נסה שוב בעוד רגע.', 503);
  }
  if (tokens > MAX_DOCUMENT_TOKENS) throw tooLong();

  // Tool rounds resend the message: cache the documents so they are paid in full only once.
  blocks[blocks.length - 1].cache_control = { type: 'ephemeral' };
  return { blocks, tokens };
}

/** Added to the budget reservation while the request runs. */
export const documentReserveUsd = (tokens, model) => (tokens * (PRICES[model]?.cacheWrite5m ?? 5)) / 1e6;
