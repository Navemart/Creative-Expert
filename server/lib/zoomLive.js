// When has an upcoming meeting actually ended?
// Zoom reports which meetings are running right now, so a meeting stays listed until Zoom says it
// is no longer running. The scheduled duration is not enough: recurring meetings without a fixed
// time have none, and meetings often run over.
const MIN = 60 * 1000;
export const LATE_START_MS   = 30 * MIN;       // the host may open the room late: keep the link meanwhile
export const FALLBACK_MS     = 120 * MIN;      // Zoom did not answer: keep for the duration, at least 2h
export const MAX_RUNNING_MS  = 12 * 60 * MIN;  // an old row must not match a later session of the same id
const LIVE_TTL_MS = MIN;

// liveIds: Set of running meeting ids, or null when Zoom could not be asked
export function meetingIsOver(m, now, liveIds) {
  if (!m.start_time) return true;
  const elapsed = now - new Date(m.start_time);
  if (elapsed < LATE_START_MS) return false;
  if (elapsed > MAX_RUNNING_MS) return true;
  if (liveIds) return !liveIds.has(String(m.id));
  return elapsed >= Math.max((m.duration || 0) * MIN, FALLBACK_MS);
}

// Only meetings past the late-start window need Zoom's answer
export function needsLiveCheck(m, now) {
  const elapsed = now - new Date(m.start_time);
  return elapsed >= LATE_START_MS && elapsed <= MAX_RUNNING_MS;
}

let memo = { at: 0, ids: null };
export async function getLiveMeetingIds(getToken, userId) {
  if (Date.now() - memo.at < LIVE_TTL_MS) return memo.ids;
  let ids = null;
  try {
    const res = await fetch(
      `https://api.zoom.us/v2/users/${userId}/meetings?type=live&page_size=50`,
      { headers: { Authorization: `Bearer ${await getToken()}` } }
    );
    const data = await res.json();
    if (!res.ok || !Array.isArray(data.meetings)) throw new Error(data.message || `HTTP ${res.status}`);
    ids = new Set(data.meetings.map(m => String(m.id)));
  } catch (e) {
    console.warn('[zoom] live meetings check failed:', e.message);
  }
  memo = { at: Date.now(), ids };
  return ids;
}

// Fresh results replace the cache, but a meeting that is still running keeps its cached row
// (a refresh would otherwise already show next week's occurrence).
export function keepRunning(fresh, cached, now, liveIds) {
  const running = (cached || []).filter(m =>
    m.start_time && new Date(m.start_time) <= now && !meetingIsOver(m, now, liveIds));
  const ids = new Set(running.map(m => String(m.id)));
  return [
    ...running.map(({ id, topic, start_time, duration, join_url }) => ({ id, topic, start_time, duration, join_url })),
    ...fresh.filter(m => !ids.has(String(m.id))),
  ];
}
