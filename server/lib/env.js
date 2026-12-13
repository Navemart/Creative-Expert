// Single env loader for Express, vite.config.js and every Node script.
// Import it first: `import './lib/env.js'` (path relative to the importing file).
//
// Precedence: real process env > .env.dev.local > .env  (dotenv never overrides a key that is already set).
// The presence of .env.dev.local marks a DEV checkout; in that case the resolved values are
// checked below and the process refuses to start if anything points outside DEV.
import dotenv from 'dotenv';
import { existsSync } from 'fs';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '../..');
const DEV_FILE = join(ROOT, '.env.dev.local');

export const DEV_SUPABASE_REF = 'ebnoorcymdjmmgornyys';
export const PROD_SUPABASE_REF = 'cyzbblfrciwaacylwxpn';
export const IS_DEV_ENV = existsSync(DEV_FILE);

if (IS_DEV_ENV) dotenv.config({ path: DEV_FILE, quiet: true });
dotenv.config({ path: join(ROOT, '.env'), quiet: true });

if (IS_DEV_ENV) assertDevTargets();

export function devTargetProblems(env = process.env) {
  const problems = [];
  for (const key of ['VITE_SUPABASE_URL', 'SUPABASE_URL']) {
    const url = env[key] || '';
    if (!url.includes(DEV_SUPABASE_REF)) problems.push(`${key} is not the DEV Supabase project (${DEV_SUPABASE_REF})`);
    if (url.includes(PROD_SUPABASE_REF)) problems.push(`${key} points at PRODUCTION Supabase`);
  }
  if (!(env.VITE_CLERK_PUBLISHABLE_KEY || '').startsWith('pk_test_')) {
    problems.push('VITE_CLERK_PUBLISHABLE_KEY is not a Clerk development key (pk_test_…)');
  }
  if (!(env.CLERK_SECRET_KEY || '').startsWith('sk_test_')) {
    problems.push('CLERK_SECRET_KEY is not a Clerk development key (sk_test_…)');
  }
  // 3001 is the production checkout's API port; if DEV used it, the DEV Vite proxy could reach that server.
  // PORT = the port this process listens on; API_PORT = where the DEV Vite proxy sends /api.
  if (String(env.PORT || 3001) === '3001') {
    problems.push('PORT is 3001 (the production checkout\'s API port) — set a DEV port such as 3101 in .env.dev.local');
  }
  if (String(env.API_PORT || 3001) === '3001') {
    problems.push('API_PORT is unset or 3001 — the DEV Vite proxy would reach the production checkout\'s API; set API_PORT=3101 in .env.dev.local');
  }
  return problems;
}

function assertDevTargets() {
  const problems = devTargetProblems();
  if (problems.length) {
    throw new Error(`[dev-guard] .env.dev.local exists, so this is DEV — refusing to run:\n  - ${problems.join('\n  - ')}`);
  }
}
