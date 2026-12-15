// Diagnostic log of project writes — to find the cause if an unexplained change (the "P3" event) happens again.
// No DB change: it lives in this browser's localStorage, which all tabs of the same browser share,
// so a write made from another window of this browser is recorded here too.
// It holds no names, notes or amounts: only project ids, field names, status values,
// paid flags as a pattern (✓/·), and short fingerprints of the other fields.
// Read it from the browser console:  ceProjectLog()
const LOG_KEY  = 'ce_project_write_log_v1';
const SNAP_KEY = 'ce_project_snapshot_v1';
const MAX = 300;

export const TAB_ID = Math.random().toString(36).slice(2, 8);   // one per page load (tab)

const store = typeof localStorage !== 'undefined' ? localStorage : null;
function readJSON(key, fallback) { try { return JSON.parse(store?.getItem(key)) ?? fallback; } catch { return fallback; } }
function writeJSON(key, value) { try { store?.setItem(key, JSON.stringify(value)); } catch { /* storage full or blocked */ } }

export const paidPattern = plan => Array.isArray(plan) ? plan.map(i => (i?.paid ? '✓' : '·')).join('') : null;

// The fields compared when looking for changes nobody here made
export const WATCHED_FIELDS = [
  'status', 'received_amount', 'installment_plan', 'total_amount', 'stages', 'name', 'notes',
  'client_id', 'type', 'estimated_hours', 'start_date', 'deadline',
];

// Short, non-reversible fingerprint of a value (so the snapshot keeps no amounts or text)
function fingerprint(value) {
  const s = JSON.stringify(value ?? null);
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h * 33) ^ s.charCodeAt(i)) >>> 0;
  return h.toString(36);
}
function rowPrint(p) {
  const r = {};
  for (const f of WATCHED_FIELDS) r[f] = fingerprint(p[f]);
  r.s = p.status ?? null;                       // shown in the log as is
  r.p = paidPattern(p.installment_plan);        // shown in the log as is
  return r;
}

// What a write sends, without sensitive values
export function describePatch(patch = {}) {
  const d = { fields: Object.keys(patch).filter(f => f !== 'user_id').sort() };
  if ('status' in patch) d.status = patch.status;
  if ('installment_plan' in patch) d.paid = paidPattern(patch.installment_plan);
  return d;
}

export function readProjectLog() { return readJSON(LOG_KEY, []); }

export function logProjectEvent(entry) {
  const list = readProjectLog();
  list.push({
    t: new Date().toISOString(),
    tab: TAB_ID,
    build: import.meta.env?.MODE ?? null,                 // 'development' = hot reload, 'production' = built
    path: typeof location !== 'undefined' ? location.pathname : null,
    visible: typeof document !== 'undefined' ? document.visibilityState === 'visible' : null,
    focused: typeof document !== 'undefined' && document.hasFocus ? document.hasFocus() : null,
    ...entry,
  });
  writeJSON(LOG_KEY, list.slice(-MAX));
}

// After each load: compare with the previous load (also across page reloads). A field that changed,
// that no write logged by any tab of this browser since then explains, changed from outside
// (another browser or device, a direct DB change, a script). It is logged as kind 'external'.
export function checkExternalChanges(projects) {
  const now  = new Date().toISOString();
  const snap = readJSON(SNAP_KEY, null);
  const found = [];
  if (snap?.rows && snap.t) {
    const writes = readProjectLog().filter(e => e.kind === 'write' && e.outcome === 'ok' && e.t >= snap.t);
    for (const p of projects) {
      const old = snap.rows[p.id];
      if (!old) continue;
      const cur = rowPrint(p);
      const changed = WATCHED_FIELDS.filter(f => old[f] !== cur[f]);
      if (!changed.length) continue;
      const explained = new Set(writes.filter(e => e.id === p.id).flatMap(e => e.fields || []));
      const unexplained = changed.filter(f => !explained.has(f));
      if (!unexplained.length) continue;
      const entry = { kind: 'external', id: p.id, fields: unexplained, since: snap.t };
      if (old.s !== cur.s) entry.status = [old.s, cur.s];
      if (old.p !== cur.p) entry.paid = [old.p, cur.p];
      found.push(entry);
    }
  }
  for (const e of found) logProjectEvent(e);
  if (found.length) console.warn('[project-log] שינוי בפרויקט שלא נעשה מחלון של הדפדפן הזה', found);
  const rows = {};
  for (const p of projects) rows[p.id] = rowPrint(p);
  writeJSON(SNAP_KEY, { t: now, rows });
  return found;
}

if (typeof window !== 'undefined') window.ceProjectLog = readProjectLog;
