import { extractAdminId } from '../lib/clerkAuth.js';

export async function isAdmin(req) {
  return !!(await extractAdminId(req));
}

export async function requireAdmin(req, res, next) {
  const adminId = await extractAdminId(req);
  if (!adminId) return res.status(403).json({ error: 'Forbidden' });
  req.adminId = adminId;
  next();
}
