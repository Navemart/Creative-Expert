import { extractAdminId, extractUserId } from '../lib/clerkAuth.js';

export async function isAdmin(req) {
  return !!(await extractAdminId(req));
}

// Admin only: the caller is identified by the verified Clerk token (Authorization: Bearer …),
// never by a header or body field the browser can set (x-user-id, user_id, …).
export async function requireAdmin(req, res, next) {
  const adminId = await extractAdminId(req);
  if (!adminId) return res.status(403).json({ error: 'Forbidden' });
  req.adminId = adminId;
  req.userId = adminId;
  next();
}

// Any signed-in user. req.userId is the verified Clerk user id; routes must use it instead of any
// user id sent by the browser.
export async function requireUser(req, res, next) {
  const userId = await extractUserId(req);
  if (!userId) return res.status(401).json({ error: 'Unauthorized' });
  req.userId = userId;
  next();
}
