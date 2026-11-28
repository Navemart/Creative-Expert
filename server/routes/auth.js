/**
 * /api/auth/supabase-token
 *
 * Exchange a Clerk session token for a Supabase-compatible JWT.
 * The Clerk token is verified against Clerk's JWKS endpoint before
 * the sub claim is trusted.
 *
 * The generated JWT has the same claims Supabase RLS expects:
 *   auth.jwt()->>'sub'  ←→  the Clerk user ID
 *   role = 'authenticated'
 */

import express from 'express';
import { createHmac } from 'node:crypto';
import { createRemoteJWKSet, jwtVerify } from 'jose';

const router = express.Router();

// Derive JWKS URL from VITE_CLERK_PUBLISHABLE_KEY (format: pk_test_<base64domain>)
function clerkJwksUrl() {
  const pk = process.env.VITE_CLERK_PUBLISHABLE_KEY ?? '';
  const encoded = pk.split('_')[2];
  if (!encoded) throw new Error('VITE_CLERK_PUBLISHABLE_KEY missing or malformed');
  const domain = Buffer.from(encoded, 'base64').toString().replace(/\$$/, '');
  return new URL(`https://${domain}/.well-known/jwks.json`);
}

// Clerk JWKS — fetched once and cached by jose automatically
const CLERK_JWKS = createRemoteJWKSet(clerkJwksUrl());

// ── helpers ────────────────────────────────────────────────────

/** URL-safe base64 encode */
function b64url(str) {
  return Buffer.from(str)
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=/g, '');
}

/**
 * Verify a Clerk session JWT and return the verified payload.
 * Throws if the signature is invalid or the token is expired.
 */
async function verifyClerkToken(token) {
  const { payload } = await jwtVerify(token, CLERK_JWKS, {
    // Clerk issues tokens with aud = the frontend API url; skip audience check
    // since we only care about signature + expiry here.
    algorithms: ['RS256'],
  });
  return payload;
}

/** Create a Supabase-compatible HS256 JWT */
function createSupabaseJwt(userId) {
  const secret = process.env.SUPABASE_JWT_SECRET;
  if (!secret) throw new Error('SUPABASE_JWT_SECRET is not set in .env');

  const now     = Math.floor(Date.now() / 1000);
  const header  = b64url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const payload = b64url(JSON.stringify({
    sub:  userId,
    role: 'authenticated',
    aud:  'authenticated',
    iat:  now,
    exp:  now + 3600,        // valid 1 hour
  }));

  const sig = createHmac('sha256', secret)
    .update(`${header}.${payload}`)
    .digest('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=/g, '');

  return `${header}.${payload}.${sig}`;
}

// ── route ─────────────────────────────────────────────────────

/**
 * POST /api/auth/supabase-token
 * Headers: Authorization: Bearer <clerk-session-token>
 * Returns: { token: <supabase-jwt> }
 */
router.post('/supabase-token', async (req, res) => {
  try {
    const authHeader = req.headers.authorization ?? '';
    const clerkToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7) : null;

    if (!clerkToken) {
      return res.status(401).json({ error: 'Missing Authorization header' });
    }

    // Verify Clerk JWT signature + expiry before trusting any claims
    let payload;
    try {
      payload = await verifyClerkToken(clerkToken);
    } catch {
      return res.status(401).json({ error: 'Invalid or expired Clerk token' });
    }

    const userId = payload.sub;
    if (!userId) {
      return res.status(401).json({ error: 'Could not extract user ID from token' });
    }

    const supabaseToken = createSupabaseJwt(userId);
    console.log('[auth/supabase-token] ✅ token created for user:', userId);
    res.json({ token: supabaseToken });

  } catch (err) {
    console.error('[auth/supabase-token]', err.message);
    res.status(500).json({ error: err.message });
  }
});

export default router;
