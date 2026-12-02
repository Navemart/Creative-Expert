import { useAuth } from '@clerk/clerk-react';

/**
 * Returns async helpers that inject a Clerk Bearer token into fetch options.
 *
 * Usage:
 *   const { adminHeaders, userHeaders } = useClerkHeaders();
 *   const res = await fetch('/api/admin/students', { headers: await adminHeaders() });
 *   const res = await fetch('/api/posi/init', {
 *     method: 'POST',
 *     headers: await userHeaders({ 'Content-Type': 'application/json' }),
 *     body: JSON.stringify(data),
 *   });
 */
export function useClerkHeaders() {
  const { getToken } = useAuth();

  async function adminHeaders(extra = {}) {
    const token = await getToken().catch(() => null);
    return token
      ? { Authorization: `Bearer ${token}`, ...extra }
      : extra;
  }

  async function userHeaders(extra = {}) {
    const token = await getToken().catch(() => null);
    return token
      ? { Authorization: `Bearer ${token}`, ...extra }
      : extra;
  }

  return { adminHeaders, userHeaders };
}
