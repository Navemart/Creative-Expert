// Revoke and remove the Meta access tokens stored in facebook_connections / instagram_connections.
// Uses the service key (bypasses RLS). NEVER prints a token value.
//
//   node scripts/revoke-meta-tokens.mjs            → counts only (default, no network, no changes)
//   node scripts/revoke-meta-tokens.mjs --dry-run  → per row: table, row id, expiry status (no tokens, no network)
//   REVOKE_META_CONFIRM=yes node scripts/revoke-meta-tokens.mjs --execute
//                                                 → for each row: revoke at Meta where an API exists,
//                                                   then delete the row. Irreversible.
//
// Facebook Login tokens (facebook_connections): DELETE graph.facebook.com/v21.0/me/permissions
//   removes the app's permissions for that user and invalidates the token.
// Instagram Login tokens (instagram_connections): this script knows no app-side revoke endpoint,
//   so it only records whether the token still works (GET graph.instagram.com/me?fields=id) and then
//   deletes the stored copy; a still-valid token stops working at its token_expires_at (≤ 60 days).
//
// ⚠️  Production run only with Nave's separate explicit approval.
import '../server/lib/env.js';
import { createClient } from '@supabase/supabase-js';

const MODE = process.argv.includes('--execute') ? 'execute' : process.argv.includes('--dry-run') ? 'dry-run' : 'count';
if (MODE === 'execute' && process.env.REVOKE_META_CONFIRM !== 'yes') {
  console.error('Refusing to --execute without REVOKE_META_CONFIRM=yes');
  process.exit(1);
}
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
const fb = (await load('facebook_connections', 'id, user_id, access_token, created_at, updated_at')).map(r => {
  const issued = new Date(r.updated_at || r.created_at).getTime();
  return { table: 'facebook_connections', id: r.id, token: r.access_token, hasToken: !!r.access_token,
           likelyExpired: now - issued > 60 * DAY, issuedDaysAgo: Math.round((now - issued) / DAY) };
});
const ig = (await load('instagram_connections', 'id, user_id, access_token, token_expires_at')).map(r => {
  const exp = r.token_expires_at ? new Date(r.token_expires_at).getTime() : null;
  return { table: 'instagram_connections', id: r.id, token: r.access_token, hasToken: !!r.access_token,
           likelyExpired: exp !== null && exp < now, expiresInDays: exp === null ? null : Math.round((exp - now) / DAY) };
});

console.log(`Supabase project: ${projectRef} | mode: ${MODE}`);
for (const [name, rows] of [['facebook_connections', fb], ['instagram_connections', ig]]) {
  const withToken = rows.filter(r => r.hasToken);
  const expired = withToken.filter(r => r.likelyExpired).length;
  console.log(`${name}: rows=${rows.length} with_token=${withToken.length} expired_by_date=${expired} possibly_valid=${withToken.length - expired}`);
}
if (MODE === 'count') process.exit(0);

const all = [...fb, ...ig];
if (MODE === 'dry-run') {
  for (const r of all) {
    console.log(`${r.table} ${r.id} ${r.likelyExpired ? 'expired-by-date' : 'possibly-valid'}`
      + (r.issuedDaysAgo != null ? ` issued ${r.issuedDaysAgo}d ago` : '')
      + (r.expiresInDays != null ? ` expires in ${r.expiresInDays}d` : ''));
  }
  console.log(`dry-run: would contact Meta for ${all.filter(r => r.hasToken).length} tokens and delete ${all.length} rows`);
  process.exit(0);
}

// ── execute ─────────────────────────────────────────────────────────────
const summary = { fb_revoked: 0, fb_invalid: 0, fb_error: 0, ig_still_valid: 0, ig_invalid: 0, ig_error: 0, deleted: 0 };
for (const r of all) {
  if (r.hasToken) {
    try {
      if (r.table === 'facebook_connections') {
        const res = await fetch(`https://graph.facebook.com/v21.0/me/permissions?access_token=${encodeURIComponent(r.token)}`, { method: 'DELETE' });
        const body = await res.json().catch(() => ({}));
        if (res.ok && body.success) summary.fb_revoked++;
        else if (body.error?.code === 190) summary.fb_invalid++;          // invalid / expired token
        else summary.fb_error++;
      } else {
        const res = await fetch(`https://graph.instagram.com/me?fields=id&access_token=${encodeURIComponent(r.token)}`);
        if (res.ok) summary.ig_still_valid++;
        else if (res.status === 400 || res.status === 401) summary.ig_invalid++;   // invalid / expired token
        else summary.ig_error++;
      }
    } catch { r.table === 'facebook_connections' ? summary.fb_error++ : summary.ig_error++; }
  }
  const { error } = await sb.from(r.table).delete().eq('id', r.id);
  if (!error) summary.deleted++;
}
console.log('execute summary:', JSON.stringify(summary));
