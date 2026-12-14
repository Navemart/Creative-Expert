// Content library switch (Nave, 2026-12-14). One app_settings row, independent of the NaveAI switch:
//   content_library_open = 'true'  → every signed-in student may enter the library, and opens only the
//                                    modules their own module_access allows (no rows = full access, as posi.js).
//   anything else / missing        → students cannot enter. The admin always has full access.
// The same rule is enforced in the database (server/migrations/content_library_switch.sql: RLS on the
// library tables), on the server routes below, and in the UI (LibraryGate). Knowledge extraction reads
// with the service role, so it keeps working while the library is closed.
import { sbService } from './supabase.js';
import { extractAdminId, extractUserId } from './clerkAuth.js';

export const LIBRARY_KEY = 'content_library_open';

export async function isLibraryOpen(db = sbService()) {
  const { data, error } = await db.from('app_settings').select('value').eq('key', LIBRARY_KEY).maybeSingle();
  if (error) throw new Error(`app_settings: ${error.message}`);
  return data?.value === 'true';
}

export async function setLibraryOpen(open, db = sbService()) {
  const { error } = await db.from('app_settings').upsert({ key: LIBRARY_KEY, value: String(!!open) }, { onConflict: 'key' });
  if (error) throw new Error(`app_settings: ${error.message}`);
}

// Can this student open moduleKey right now? (not for the admin: callers check the admin first)
export async function studentCanOpenModule(userId, moduleKey, db = sbService()) {
  if (!(await isLibraryOpen(db))) return false;
  const { data, error } = await db.from('module_access').select('module_key').eq('user_id', userId);
  if (error) throw new Error(`module_access: ${error.message}`);
  return !data?.length || data.some(r => r.module_key === moduleKey);
}

// Express guard for library data routes. moduleKeyOf(req) → the module the request is about.
export function requireLibraryAccess(moduleKeyOf) {
  return async (req, res, next) => {
    try {
      if (await extractAdminId(req)) return next();
      const userId = await extractUserId(req);
      if (!userId) return res.status(401).json({ error: 'Unauthorized' });
      const moduleKey = await moduleKeyOf(req);
      if (!moduleKey || !(await studentCanOpenModule(userId, moduleKey))) return res.status(403).json({ error: 'library_closed' });
      req.userId = userId;
      next();
    } catch (e) {
      console.error('[library] access check', e.message);
      res.status(503).json({ error: 'library_unavailable' }); // fail closed
    }
  };
}
