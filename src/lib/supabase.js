import { createClient } from '@supabase/supabase-js';

const supabaseUrl     = import.meta.env.VITE_SUPABASE_URL;
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY;

/**
 * Token cache — exchanged once per hour via /api/auth/supabase-token.
 *
 * Flow:
 *  1. Get the Clerk session token (no JWT template required).
 *  2. POST it to our Express server.
 *  3. Server creates a Supabase-compatible HS256 JWT signed with
 *     SUPABASE_JWT_SECRET and returns it.
 *  4. supabase-js uses it (via the `accessToken` option) for REST requests
 *     AND the Realtime socket, so RLS policies can read auth.jwt()->>'sub'.
 *
 * The cached token is bound to the Clerk user it was issued for: after sign-out
 * or a switch to another user it is discarded, never reused.
 * Without a Clerk session the client falls back to the anon key (RLS denies it).
 *
 * Required env var: SUPABASE_JWT_SECRET  (Supabase → Project Settings → API → JWT Secret)
 */
let _cachedToken   = null;
let _cachedUserId  = null;      // Clerk user the cached token belongs to
let _tokenExpires  = 0;         // epoch ms
let _inflightFetch = null;      // deduplicates concurrent token requests
let _inflightUser  = null;

const currentClerkUserId = () => window.Clerk?.session?.user?.id ?? null;

function clearToken() {
  _cachedToken = null;
  _cachedUserId = null;
  _tokenExpires = 0;
}

async function getSupabaseToken() {
  // Fast path: cached token for the user who is signed in right now (refresh 5 min before expiry)
  const uidNow = currentClerkUserId();
  if (_cachedToken && uidNow && _cachedUserId === uidNow && Date.now() < _tokenExpires - 300_000) {
    return _cachedToken;
  }

  // If a token request for this same user is already in-flight, wait for it instead of firing another
  if (_inflightFetch && _inflightUser === uidNow) return _inflightFetch;

  _inflightUser = uidNow;
  const inflight = (async () => {
    try {
      // Step 1: wait for Clerk to initialise (up to 3 s), then get session token
      let clerkToken = null;
      let uid = null;
      try {
        // Poll until Clerk exposes a session object (avoids 401 on first render)
        const deadline = Date.now() + 3000;
        while (!window.Clerk?.session && Date.now() < deadline) {
          await new Promise(r => setTimeout(r, 50));
        }
        uid = currentClerkUserId();
        if (!uid) { clearToken(); return null; }     // signed out → never reuse a previous user's token
        if (_cachedToken && _cachedUserId === uid && Date.now() < _tokenExpires - 300_000) {
          return _cachedToken;
        }
        clerkToken = await window.Clerk?.session?.getToken();
      } catch {
        return null;
      }
      if (!clerkToken) { clearToken(); return null; }

      // Step 2: exchange for a Supabase JWT via our own server
      const res = await fetch('/api/auth/supabase-token', {
        method:  'POST',
        headers: { 'Authorization': `Bearer ${clerkToken}` },
      });
      if (!res.ok) return null;

      const { token } = await res.json();
      // Store only if the same user is still signed in after the round-trip
      if (token && currentClerkUserId() === uid) {
        _cachedToken  = token;
        _cachedUserId = uid;
        _tokenExpires = Date.now() + 3_600_000;   // 1 hour
        return token;
      }
    } catch {
      // server not reachable → anon fallback
    }
    return null;
  })().finally(() => {
    if (_inflightFetch === inflight) { _inflightFetch = null; _inflightUser = null; }
  });
  _inflightFetch = inflight;

  return inflight;
}

// `accessToken`: supabase-js sends this token on REST requests and also uses it for the
// Realtime socket (refreshed on each heartbeat). When it returns null, the anon key is used.
// With this option supabase.auth is disabled — the app authenticates through Clerk only.
export const supabase = createClient(supabaseUrl, supabaseAnonKey, {
  accessToken: getSupabaseToken,
});
