// Verify, revoke and remove the Meta access tokens stored in facebook_connections / instagram_connections.
// Uses the service key (bypasses RLS). NEVER prints a token value.
//
//   node scripts/revoke-meta-tokens.mjs            → counts only (default; no network, no changes)
//   node scripts/revoke-meta-tokens.mjs --dry-run  → per row: table, row id, expiry by date (no network, no changes)
//   node scripts/revoke-meta-tokens.mjs --verify   → asks Meta whether each token still works; read-only,
//                                                   no revoke, no delete
//   REVOKE_META_CONFIRM=yes node scripts/revoke-meta-tokens.mjs --execute
//                                                 → per row, by Meta's actual answer (not by date):
//                                                   invalid  (Meta error code 190) → delete the row
//                                                   valid, Facebook → DELETE /me/permissions; delete the row
//                                                                     only if Meta confirms the revoke
//                                                   valid, Instagram → keep the row (no app-side revoke
//                                                                     known), report for a decision
//                                                   unknown (network error, other answer) → keep the row
//                                                 Irreversible for deleted rows.
//
// A network failure or an unclear answer is never treated as "expired". Exit code 2 if any row stays
// unknown or valid.
// META_FB_BASE / META_IG_BASE override the Graph hosts (tests only).
//
// ⚠️  Production run only with Nave's separate explicit approval.
import '../server/lib/env.js';
import { createClient } from '@supabase/supabase-js';

const argv = process.argv;
const MODE = argv.includes('--execute') ? 'execute' : argv.includes('--verify') ? 'verify'
           : argv.includes('--dry-run') ? 'dry-run' : 'count';
if (MODE === 'execute' && process.env.REVOKE_META_CONFIRM !== 'yes') {
  console.error('Refusing to --execute without REVOKE_META_CONFIRM=yes');
  process.exit(1);
}
const FB_BASE = process.env.META_FB_BASE || 'https://graph.facebook.com/v21.0';
const IG_BASE = process.env.META_IG_BASE || 'https://graph.instagram.com';
const projectRef = (process.env.VITE_SUPABASE_URL || '').replace(/^https:\/\/([^.]+)\..*$/, '$1');
const sb = createClient(process.env.VITE_SUPABASE_URL, process.env.SUPABASE_SERVICE_KEY);
const now = Date.now();
const DAY = 86_400_000;

async function load(table, cols) {
  const { data, error } = await sb.from(table).select(cols);
  if (error) throw new Error(`${table}: ${error.message}`);
  return data || [];
}

// Facebook long-lived user tokens last ~60 days from issue; nothing in the app refreshes them.
const fb = (await load('facebook_connections', 'id, access_token, created_at, updated_at')).map(r => {
  const issued = new Date(r.updated_at || r.created_at).getTime();
  return { table: 'facebook_connections', id: r.id, token: r.access_token, hasToken: !!r.access_token,
           likelyExpired: now - issued > 60 * DAY, note: `issued ${Math.round((now - issued) / DAY)}d ago` };
});
const ig = (await load('instagram_connections', 'id, access_token, token_expires_at')).map(r => {
  const exp = r.token_expires_at ? new Date(r.token_expires_at).getTime() : null;
  return { table: 'instagram_connections', id: r.id, token: r.access_token, hasToken: !!r.access_token,
           likelyExpired: exp !== null && exp < now, note: exp === null ? 'no expiry date' : `expires in ${Math.round((exp - now) / DAY)}d` };
});
const all = [...fb, ...ig];

console.log(`Supabase project: ${projectRef} | mode: ${MODE}`);
for (const [name, rows] of [['facebook_connections', fb], ['instagram_connections', ig]]) {
  const withToken = rows.filter(r => r.hasToken);
  const expired = withToken.filter(r => r.likelyExpired).length;
  console.log(`${name}: rows=${rows.length} with_token=${withToken.length} expired_by_date=${expired} possibly_valid_by_date=${withToken.length - expired}`);
}
if (MODE === 'count') process.exit(0);

if (MODE === 'dry-run') {
  for (const r of all) console.log(`${r.table} ${r.id} ${r.likelyExpired ? 'expired-by-date' : 'possibly-valid-by-date'} (${r.note})`);
  console.log(`dry-run: --verify would ask Meta about ${all.filter(r => r.hasToken).length} tokens`);
  process.exit(0);
}

/** Ask Meta whether the token works. → { state: 'valid'|'invalid'|'unknown', detail } — never the token. */
async function check(r) {
  if (!r.hasToken) return { state: 'invalid', detail: 'no token stored' };
  const url = r.table === 'facebook_connections'
    ? `${FB_BASE}/me?fields=id&access_token=${encodeURIComponent(r.token)}`
    : `${IG_BASE}/me?fields=id&access_token=${encodeURIComponent(r.token)}`;
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(15_000) });
    const body = await res.json().catch(() => null);
    if (res.ok && body?.id) return { state: 'valid', detail: `http ${res.status}` };
    if (body?.error?.code === 190) return { state: 'invalid', detail: `http ${res.status}, Meta error 190${body.error.error_subcode ? '/' + body.error.error_subcode : ''}` };
    return { state: 'unknown', detail: `http ${res.status}${body?.error?.code ? ', Meta error ' + body.error.code : ', unrecognised answer'}` };
  } catch (e) {
    return { state: 'unknown', detail: `network: ${e.name}` };
  }
}

const tally = { valid: 0, invalid: 0, unknown: 0, fb_revoked: 0, deleted: 0, kept: 0 };
for (const r of all) {
  const c = await check(r);
  tally[c.state]++;
  let action = 'none (verify only)';
  if (MODE === 'execute') {
    let del = false;
    if (c.state === 'invalid') { del = true; action = 'deleted (Meta: invalid)'; }
    else if (c.state === 'valid' && r.table === 'facebook_connections') {
      try {
        const res = await fetch(`${FB_BASE}/me/permissions?access_token=${encodeURIComponent(r.token)}`, { method: 'DELETE', signal: AbortSignal.timeout(15_000) });
        const body = await res.json().catch(() => null);
        if (res.ok && body?.success === true) { tally.fb_revoked++; del = true; action = 'revoked at Meta, deleted'; }
        else action = `KEPT: revoke not confirmed (http ${res.status})`;
      } catch (e) { action = `KEPT: revoke network error (${e.name})`; }
    }
    else if (c.state === 'valid') action = 'KEPT: valid Instagram token, needs a decision';
    else action = 'KEPT: Meta answer unclear';
    if (del) {
      const { error } = await sb.from(r.table).delete().eq('id', r.id);
      if (error) action = `KEPT: delete failed (${error.message})`; else tally.deleted++;
    }
    if (!del || action.startsWith('KEPT')) tally.kept++;
  }
  console.log(`${r.table} ${r.id} → ${c.state} (${c.detail}) | ${action}`);
}
console.log(`${MODE} summary: ${JSON.stringify(tally)}`);
process.exit(tally.unknown || tally.valid > tally.fb_revoked ? 2 : 0);
