// Test preload (node --import): makes a local server behave like a Vercel instance that stops the moment a
// /chat response is over or the student leaves, unless waitUntil() still has work. Used only by
// test_chat_save_and_documents.mjs.
// TEST_CUT_STREAM=<n>: additionally break the model's answer stream after n network chunks.
import http from 'http';

let pending = 0;
let over = false;
const stopIfIdle = () => { if (over && pending === 0) { console.log('[fake-vercel] instance stopped'); process.exit(0); } };
globalThis[Symbol.for('@vercel/request-context')] = {
  get: () => ({ waitUntil: (p) => { pending++; p.finally(() => { pending--; stopIfIdle(); }); } }),
};
const emit = http.Server.prototype.emit;
http.Server.prototype.emit = function (event, req, res) {
  if (event === 'request' && req.url === '/api/nave-ai/chat') res.once('close', () => { over = true; stopIfIdle(); });
  return emit.apply(this, arguments);
};

const cut = Number(process.env.TEST_CUT_STREAM) || 0;
if (cut) {
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    const r = await realFetch(url, init);
    if (!/\/v1\/messages(\?|$)/.test(String(url?.url ?? url))) return r;
    let n = 0;
    const body = r.body.pipeThrough(new TransformStream({
      transform(chunk, c) { if (++n > cut) c.error(new Error('test: stream cut')); else c.enqueue(chunk); },
    }));
    return new Response(body, { status: r.status, headers: r.headers });
  };
}
