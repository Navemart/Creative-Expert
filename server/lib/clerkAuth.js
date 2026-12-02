import { createRemoteJWKSet, jwtVerify } from 'jose';

function clerkJwksUrl() {
  const pk = process.env.VITE_CLERK_PUBLISHABLE_KEY ?? '';
  const encoded = pk.split('_')[2];
  if (!encoded) throw new Error('VITE_CLERK_PUBLISHABLE_KEY missing or malformed');
  const domain = Buffer.from(encoded, 'base64').toString().replace(/\$$/, '');
  return new URL(`https://${domain}/.well-known/jwks.json`);
}

const CLERK_JWKS = createRemoteJWKSet(clerkJwksUrl());

export async function verifyClerkToken(token) {
  const { payload } = await jwtVerify(token, CLERK_JWKS, { algorithms: ['RS256'] });
  return payload;
}

/** Returns the verified Clerk user ID from the Authorization header, or null. */
export async function extractUserId(req) {
  const auth = req.headers.authorization ?? '';
  if (!auth.startsWith('Bearer ')) return null;
  try {
    const payload = await verifyClerkToken(auth.slice(7));
    return payload.sub ?? null;
  } catch {
    return null;
  }
}

/** Returns the verified user ID only if it matches ADMIN_USER_ID. */
export async function extractAdminId(req) {
  const userId = await extractUserId(req);
  if (!userId) return null;
  const adminId = process.env.ADMIN_USER_ID;
  if (!adminId || userId !== adminId) return null;
  return userId;
}
