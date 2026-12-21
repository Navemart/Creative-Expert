/**
 * knowledgeRealtime.js — Supabase Realtime listener + reconciliation sweep
 *
 * Three triggers for extraction:
 *   1. Realtime INSERT/UPDATE on training_lessons (live changes)
 *   2. Startup reconciliation sweep (catches changes missed while server was down)
 *   3. Periodic reconciliation sweep every SWEEP_INTERVAL_MS (ongoing drift detection)
 *
 * Stale detection logic (hash-based, not just status):
 *   A lesson needs extraction when:
 *     - transcript exists AND
 *     - takeaways_source != 'manual' AND
 *     - extraction_retry_count < MAX_RETRIES AND
 *     - ANY of:
 *         (a) knowledge_map_md IS NULL
 *         (b) transcript_hash != md5(transcript)   ← key: detects offline changes
 *         (c) extraction_status IN ('pending','stale','failed') with retry budget left
 *
 * Guards preserved:
 *   - takeaways_source='manual' → never touched
 *   - extraction_retry_count >= MAX_RETRIES → skip (already failed too many times)
 *   - CAS (extraction_attempt_id) → prevents duplicate concurrent runs
 */

import { createClient } from '@supabase/supabase-js';
import crypto from 'crypto';
import { extractLesson } from './knowledgeExtraction.js';

const MAX_RETRIES = 3;
// Process at most this many lessons per sweep to avoid bursting Anthropic API
const SWEEP_BATCH_SIZE = 5;
// Delay between lessons in a sweep
const INTER_LESSON_DELAY_MS = 3000;
// Periodic sweep interval (15 minutes)
const SWEEP_INTERVAL_MS = 15 * 60 * 1000;
// Delay before processing a realtime event (debounce rapid saves)
const REALTIME_DEBOUNCE_MS = 2000;
// A 'processing' claim older than this is treated as orphaned by a crash.
// Longest extraction measured in DEV: ~105s (19.9K-char transcript).
const STUCK_PROCESSING_MS = 15 * 60 * 1000;

let _channel = null;
let _sb = null;
let _sweepTimer = null;
let _sweepRunning = false;

function md5(text) {
  return crypto.createHash('md5').update(text || '').digest('hex');
}

// Releases an orphaned 'processing' claim. CAS on the exact attempt_id we inspected, so an
// extraction that is still alive (or another sweep) cannot be overwritten; manual rows are excluded.
// The crash counts as a failed attempt, so a lesson that keeps crashing stops at MAX_RETRIES.
async function releaseStuckClaim(lesson) {
  const retries = (lesson.extraction_retry_count || 0) + 1;
  let q = _sb
    .from('training_lessons')
    .update({
      extraction_status: retries >= MAX_RETRIES ? 'failed' : 'stale',
      extraction_attempt_id: null,
      extraction_started_at: null,
      extraction_retry_count: retries,
    }, { count: 'exact' })
    .eq('id', lesson.id)
    .eq('extraction_status', 'processing')
    .or('takeaways_source.is.null,takeaways_source.eq.auto');
  q = lesson.extraction_attempt_id ? q.eq('extraction_attempt_id', lesson.extraction_attempt_id) : q.is('extraction_attempt_id', null);
  const { count, error } = await q;
  if (error || count !== 1) return null;
  console.log(`[knowledge-sweep] released stuck claim: ${lesson.title} (started_at: ${lesson.extraction_started_at ?? 'unknown'}, retry ${retries}/${MAX_RETRIES})`);
  return { ...lesson, extraction_status: retries >= MAX_RETRIES ? 'failed' : 'stale', extraction_attempt_id: null, extraction_retry_count: retries };
}

// A lesson that hit MAX_RETRIES stays skipped while its transcript is unchanged (no repeated AI cost).
// Once the transcript differs from the one the last attempt used, it gets a fresh retry budget.
// CAS on the capped, failed row; manual rows are excluded.
async function resetRetriesIfTranscriptChanged(lesson) {
  if (!lesson.transcript_hash || lesson.transcript_hash === md5(lesson.transcript)) return null;
  if (lesson.extraction_status !== 'failed') return null;
  const { count, error } = await _sb
    .from('training_lessons')
    .update({ extraction_status: 'stale', extraction_retry_count: 0 }, { count: 'exact' })
    .eq('id', lesson.id)
    .eq('extraction_status', 'failed')
    .gte('extraction_retry_count', MAX_RETRIES)
    .or('takeaways_source.is.null,takeaways_source.eq.auto');
  if (error || count !== 1) return null;
  console.log(`[knowledge-sweep] transcript changed after retry cap — retries reset: ${lesson.title}`);
  return { ...lesson, extraction_status: 'stale', extraction_retry_count: 0 };
}

// ── Reconciliation sweep ──────────────────────────────────────────────────────
/**
 * Finds all lessons whose knowledge is missing or stale relative to current transcript.
 * Respects manual guard and retry cap.
 * Processes up to SWEEP_BATCH_SIZE per run to stay within Anthropic rate limits.
 */
export async function runReconciliationSweep({ reason = 'periodic', limit = SWEEP_BATCH_SIZE } = {}) {
  if (_sweepRunning) {
    console.log(`[knowledge-sweep] already running — skip (trigger: ${reason})`);
    return { skipped: true };
  }
  if (!_sb) {
    // On Vercel there is no listener (no app.listen) — the cron route calls the sweep directly.
    const url = process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL;
    const key = process.env.SUPABASE_SERVICE_KEY;
    if (!url || !key) {
      console.warn('[knowledge-sweep] no DB client — sweep aborted');
      return { skipped: true };
    }
    _sb = createClient(url, key);
  }

  _sweepRunning = true;
  const startTime = Date.now();
  console.log(`[knowledge-sweep] starting reconciliation sweep (trigger: ${reason})`);

  try {
    // Fetch all lessons with transcript — we do hash comparison in JS
    // because Supabase can't compute md5(transcript) server-side easily
    const { data: lessons, error } = await _sb
      .from('training_lessons')
      .select('id, title, transcript, transcript_hash, knowledge_map_md, extraction_status, takeaways_source, extraction_retry_count, extraction_attempt_id, extraction_started_at')
      .not('transcript', 'is', null)
      .neq('transcript', '')
      .order('sort_order');

    if (error) {
      console.error('[knowledge-sweep] fetch error:', error.message);
      return { error: error.message };
    }

    const stale = [];
    for (let lesson of (lessons || [])) {
      // Guard: manual edit protected
      if (lesson.takeaways_source === 'manual') continue;

      // Guard: retry cap — unless the transcript changed since the last attempt
      if ((lesson.extraction_retry_count || 0) >= MAX_RETRIES) {
        lesson = await resetRetriesIfTranscriptChanged(lesson);
        if (!lesson) continue;
      }

      // In-flight claims are left alone; claims older than STUCK_PROCESSING_MS (or with no
      // start time, i.e. claimed before extraction_started_at existed) are released.
      if (lesson.extraction_status === 'processing') {
        const startedAt = lesson.extraction_started_at ? Date.parse(lesson.extraction_started_at) : 0;
        if (Date.now() - startedAt < STUCK_PROCESSING_MS) continue;
        lesson = await releaseStuckClaim(lesson);
        if (!lesson || lesson.extraction_retry_count >= MAX_RETRIES) continue;
      }

      const currentHash = md5(lesson.transcript);

      // Stale conditions (hash-based — catches offline changes)
      const hashMismatch = lesson.transcript_hash && lesson.transcript_hash !== currentHash;
      const noKnowledgeMap = !lesson.knowledge_map_md;
      const statusStale = ['pending', 'stale', 'failed'].includes(lesson.extraction_status);

      if (noKnowledgeMap || hashMismatch || statusStale) {
        stale.push({ ...lesson, currentHash, reason: noKnowledgeMap ? 'no_map' : hashMismatch ? 'hash_mismatch' : 'status' });
      }
    }

    if (!stale.length) {
      console.log(`[knowledge-sweep] all lessons up-to-date (${lessons?.length || 0} checked in ${Date.now() - startTime}ms)`);
      return { checked: lessons?.length || 0, stale: 0 };
    }

    console.log(`[knowledge-sweep] found ${stale.length} stale lessons — processing up to ${limit}`);

    const batch = stale.slice(0, limit);
    const results = { processed: 0, ok: 0, skipped: 0, errors: [] };

    for (const lesson of batch) {
      console.log(`[knowledge-sweep] → ${lesson.title} (reason: ${lesson.reason}, hash_mismatch: ${lesson.reason === 'hash_mismatch'})`);

      // Mark as stale with current hash so next sweep won't re-queue if extraction fails
      await _sb
        .from('training_lessons')
        .update({ extraction_status: 'stale', transcript_hash: lesson.currentHash })
        .eq('id', lesson.id)
        .neq('takeaways_source', 'manual');

      await new Promise(r => setTimeout(r, INTER_LESSON_DELAY_MS));

      const result = await extractLesson(lesson.id);
      results.processed++;

      if (result.ok) {
        results.ok++;
        console.log(`[knowledge-sweep] ✅ ${lesson.title}`);
      } else {
        if (result.reason === 'manual_protected' || result.reason === 'concurrent_skip') {
          results.skipped++;
        } else {
          results.errors.push({ id: lesson.id, reason: result.reason });
          console.warn(`[knowledge-sweep] ⚠️ ${lesson.title} — ${result.reason}`);
        }
      }
    }

    console.log(`[knowledge-sweep] done in ${Date.now() - startTime}ms — ok:${results.ok} skipped:${results.skipped} errors:${results.errors.length} remaining:${stale.length - batch.length}`);
    return { checked: lessons?.length || 0, stale: stale.length, ...results };

  } finally {
    _sweepRunning = false;
  }
}

// ── Realtime listener ─────────────────────────────────────────────────────────

export async function startKnowledgeRealtimeListener() {
  if (_channel) return;

  const url = process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_KEY;

  if (!url || !key) {
    console.warn('[knowledge-realtime] Missing SUPABASE_URL or SUPABASE_SERVICE_KEY — listener not started');
    return;
  }

  _sb = createClient(url, key, {
    realtime: { params: { eventsPerSecond: 2 } },
  });

  // 1. Startup reconciliation — catch everything missed while server was down
  await runReconciliationSweep({ reason: 'startup', limit: SWEEP_BATCH_SIZE });

  // 2. Subscribe to live changes
  _channel = _sb
    .channel('knowledge-extraction-trigger')
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'training_lessons' },
      async (payload) => {
        try {
          const newRow = payload.new;
          const oldRow = payload.old;

          if (!newRow?.id) return;
          if (!newRow.transcript?.trim()) return;
          if (newRow.takeaways_source === 'manual') return;

          const newHash = md5(newRow.transcript);
          const storedHash = newRow.transcript_hash;
          const oldHash = oldRow?.transcript ? md5(oldRow.transcript) : null;

          // Needs extraction if: transcript changed, or hash mismatch with stored, or no knowledge_map
          const transcriptChanged = !oldHash || newHash !== oldHash;
          const hashDrift = storedHash && storedHash !== newHash;
          const noMap = !newRow.knowledge_map_md;
          const isNew = payload.eventType === 'INSERT';

          if (!transcriptChanged && !hashDrift && !noMap && !isNew) return;

          console.log(`[knowledge-realtime] change: ${newRow.id} (${payload.eventType}, hash_drift:${hashDrift}) — queuing`);

          await _sb
            .from('training_lessons')
            .update({ extraction_status: 'stale', transcript_hash: newHash })
            .eq('id', newRow.id)
            .neq('takeaways_source', 'manual');

          await new Promise(r => setTimeout(r, REALTIME_DEBOUNCE_MS));

          const result = await extractLesson(newRow.id);
          if (result.ok) {
            console.log(`[knowledge-realtime] ✅ extracted: ${newRow.id}`);
          } else {
            console.warn(`[knowledge-realtime] extraction result: ${newRow.id} — ${result.reason}`);
          }
        } catch (e) {
          console.error('[knowledge-realtime] handler error:', e.message);
        }
      }
    )
    .subscribe((status) => {
      if (status === 'SUBSCRIBED') {
        console.log('  🔄  Knowledge Realtime listener active');

        // 3. Periodic sweep — catches any drift the Realtime missed
        _sweepTimer = setInterval(async () => {
          await runReconciliationSweep({ reason: 'periodic' });
        }, SWEEP_INTERVAL_MS);

      } else if (status === 'CHANNEL_ERROR') {
        console.error('[knowledge-realtime] channel error — will reconnect via SDK');
        _channel = null;
        // On reconnect, Supabase SDK auto-resubscribes; we also re-run sweep
        setTimeout(async () => {
          await runReconciliationSweep({ reason: 'reconnect' });
        }, 5000);

      } else if (status === 'TIMED_OUT') {
        console.warn('[knowledge-realtime] connection timed out — SDK will retry');
      }
    });
}

export function stopKnowledgeRealtimeListener() {
  if (_sweepTimer) { clearInterval(_sweepTimer); _sweepTimer = null; }
  if (_channel) { _channel.unsubscribe(); _channel = null; }
}
