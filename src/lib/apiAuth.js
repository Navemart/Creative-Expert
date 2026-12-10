// Adds the signed-in user's Clerk session token to every request to our own API (/api/…).
//
// The server identifies the caller only from this verified token (server/middleware/requireAdmin.js:
// requireUser / requireAdmin). It ignores user ids sent by the browser (?userId=, x-user-id, body
// user_id). Many pages call fetch('/api/…') without a token; this adds it in one place instead of
// editing every call. It only touches same-origin /api/ URLs, never sets a token when nobody is
// signed in, and never overrides an Authorization header a call already set.
const nativeFetch = window.fetch.bind(window);

function isOwnApi(input) {
  try {
    const raw = typeof input === 'string' ? input : input instanceof URL ? input.href : input?.url;
    if (!raw) return false;
    const url = new URL(raw, window.location.origin);
    // NaveAI pages set their own Authorization headers; they are left exactly as they are (NaveAI is
    // paused and its message-saving flow relies on its current headers).
    return url.origin === window.location.origin && url.pathname.startsWith('/api/')
      && !url.pathname.startsWith('/api/nave-ai/');
  } catch {
    return false;
  }
}

window.fetch = async (input, init = {}) => {
  if (!isOwnApi(input)) return nativeFetch(input, init);
  const headers = new Headers(init.headers || (input instanceof Request ? input.headers : undefined));
  if (!headers.has('Authorization') && window.Clerk?.session) {
    const token = await window.Clerk.session.getToken().catch(() => null);
    if (token) headers.set('Authorization', `Bearer ${token}`);
  }
  return nativeFetch(input, { ...init, headers });
};
