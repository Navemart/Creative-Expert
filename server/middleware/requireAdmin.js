/**
 * requireAdmin — Express middleware that checks whether the caller is the admin.
 *
 * Reads ADMIN_USER_ID (server-only, no VITE_ prefix) from env.
 * The caller must pass the Clerk user ID in the x-admin-id header.
 *
 * NOTE: This is a lightweight guard based on a shared secret user ID.
 * For stronger auth, replace with a verified Clerk JWT check (see auth.js).
 */

export function isAdmin(req) {
  const adminId = process.env.ADMIN_USER_ID;
  if (!adminId) return false;
  return req.headers['x-admin-id'] === adminId;
}

export function requireAdmin(req, res, next) {
  if (!isAdmin(req)) return res.status(403).json({ error: 'Forbidden' });
  next();
}
