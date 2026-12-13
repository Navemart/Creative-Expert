// Knowledge sweep through the Vercel cron route (DEV only; one real extraction, ~$0.2).
// Mirrors Vercel: VERCEL=1 → server/index.js does not listen and starts no realtime listener; the app is
// served the way api/index.js exports it. One DEV lesson is marked changed (transcript_hash) and must be
// re-extracted by GET /api/cron/knowledge-sweep. Stop the DEV API first.
// node server/services/test_knowledge_cron.mjs
import '../lib/env.js';
import crypto from 'crypto';
import { createClient } from '@supabase/supabase-js';

process.env.VERCEL = '1';
process.env.CRON_SECRET = 'test-cron-secret-dev';
const PORT = Number(process.env.PORT);
const BASE = `http://127.0.0.1:${PORT}`;
const sb = createClient(process.env.VITE_SUPABASE_URL, process.env.SUPABASE_SERVICE_KEY);
const results = [];
const check = (kind, name, ok, detail = '') => { results.push({ ok: !!ok }); console.log(`${ok ? 'PASS' : 'FAIL'}  [${kind}] ${name}${ok ? '' : `  — ${detail}`}`); };

const { default: app } = await import('../../api/index.js');
const srv = await new Promise((res, rej) => { const s = app.listen(PORT, () => res(s)).once('error', rej); });
const md5 = (t) => crypto.createHash('md5').update(t || '').digest('hex');
let lesson = null;
try {
  // the shortest auto-extracted lesson with a transcript
  const { data } = await sb.from('training_lessons')
    .select('id, title, transcript, transcript_hash, knowledge_map_md, takeaways_md, extraction_status, takeaways_source')
    .not('transcript', 'is', null).not('knowledge_map_md', 'is', null).or('takeaways_source.is.null,takeaways_source.eq.auto');
  lesson = (data || []).sort((a, b) => a.transcript.length - b.transcript.length)[0];
  if (!lesson) throw new Error('no extracted DEV lesson to re-run');

  const noAuth = await fetch(`${BASE}/api/cron/knowledge-sweep`);
  check('integration', 'cron route without the secret → 401, nothing runs', noAuth.status === 401, `status ${noAuth.status}`);

  await sb.from('training_lessons').update({ transcript_hash: 'test-stale' }).eq('id', lesson.id);
  const t0 = Date.now();
  const r = await fetch(`${BASE}/api/cron/knowledge-sweep`, { headers: { Authorization: `Bearer ${process.env.CRON_SECRET}` } });
  const body = await r.json().catch(() => ({}));
  const secs = Math.round((Date.now() - t0) / 1000);
  const { data: after } = await sb.from('training_lessons').select('transcript_hash, extraction_status, knowledge_map_md, takeaways_md').eq('id', lesson.id).single();
  check('integration', `Vercel mode (no listener): cron sweep re-extracts a changed lesson (${secs}s, limit 2 → under 300 s)`,
    r.status === 200 && body.processed >= 1 && body.ok >= 1 && after.transcript_hash === md5(lesson.transcript)
      && after.extraction_status === 'done' && after.knowledge_map_md?.trim() && after.takeaways_md?.trim() && body.processed <= 2,
    `${r.status} ${JSON.stringify(body)} ${JSON.stringify({ ...after, knowledge_map_md: !!after?.knowledge_map_md, takeaways_md: !!after?.takeaways_md })}`);
} catch (e) {
  check('integration', 'run completed', false, e.message);
} finally {
  srv.close();
}
const p = results.filter(r => r.ok).length, f = results.length - p;
console.log(`\nסה"כ: PASS:${p} FAIL:${f}`);
process.exit(f ? 1 : 0);
