// Anthropic first-party prices, $ per 1M tokens. Cache write: 1.25× input (5-minute TTL) / 2× (1-hour TTL);
// cache read: 0.1× input. A model missing here (e.g. a server-side fallback) gives cost null — never 0.
export const PRICES = {
  'claude-sonnet-4-6': { input: 3, output: 15, cacheWrite5m: 3.75, cacheWrite1h: 6, cacheRead: 0.3 },
  // Phase 6 candidates (Anthropic price table as of 2026-11-03). Cache reads on Sonnet 5.5 / Opus 5.5 are 0.05× input.
  'claude-sonnet-5-5': { input: 2, output: 10, cacheWrite5m: 2.5, cacheWrite1h: 4, cacheRead: 0.1 },
  'claude-opus-5-5': { input: 4, output: 20, cacheWrite5m: 5, cacheWrite1h: 8, cacheRead: 0.2 },
  // Haiku 5.5: rate card for prompts up to 100K tokens (every NaveAI prompt today is under 60K).
  'claude-haiku-5-5': { input: 0.1, output: 0.5, cacheWrite5m: 0.125, cacheWrite1h: 0.2, cacheRead: 0.01 },
  // Possible server-side fallback targets
  'claude-sonnet-5': { input: 2, output: 10, cacheWrite5m: 2.5, cacheWrite1h: 4, cacheRead: 0.2 },
  'claude-opus-4-8': { input: 5, output: 25, cacheWrite5m: 6.25, cacheWrite1h: 10, cacheRead: 0.5 },
};

// e: { model, input, output, cache_read, cache_write, cache_write_5m, cache_write_1h }
export function entryCost(e) {
  const p = PRICES[e.model];
  if (!p) return null;
  const w1h = e.cache_write_1h ?? 0;
  const w5m = e.cache_write_5m ?? (e.cache_write - w1h); // no TTL breakdown → the route only sets the default 5-minute TTL
  return (e.input * p.input + e.output * p.output + w5m * p.cacheWrite5m + w1h * p.cacheWrite1h + e.cache_read * p.cacheRead) / 1e6;
}
