import { createClient } from '@supabase/supabase-js';

// Module-level singletons — created once, reused across all requests.
let _service = null;
let _anon    = null;

/** Service-role client: bypasses RLS. Use for admin/server-side operations. */
export function sbService() {
  if (!_service) {
    const url = process.env.VITE_SUPABASE_URL;
    const key = process.env.SUPABASE_SERVICE_KEY || process.env.VITE_SUPABASE_ANON_KEY;
    if (!url || !key) throw new Error('Supabase env vars not set (VITE_SUPABASE_URL, SUPABASE_SERVICE_KEY)');
    _service = createClient(url, key);
  }
  return _service;
}

/** Anon-role client: subject to RLS. Use for public/user-facing reads. */
export function sbAnon() {
  if (!_anon) {
    const url = process.env.VITE_SUPABASE_URL;
    const key = process.env.VITE_SUPABASE_ANON_KEY;
    if (!url || !key) return null;
    _anon = createClient(url, key);
  }
  return _anon;
}
