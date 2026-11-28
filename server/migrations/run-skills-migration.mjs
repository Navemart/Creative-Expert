import 'dotenv/config';
import { createClient } from '@supabase/supabase-js';
import { readFileSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';

const __dirname = dirname(fileURLToPath(import.meta.url));

const db = createClient(
  process.env.VITE_SUPABASE_URL,
  process.env.SUPABASE_SERVICE_KEY || process.env.VITE_SUPABASE_ANON_KEY,
);

const sql = readFileSync(join(__dirname, 'agent_skills.sql'), 'utf8');

const { error } = await db.rpc('exec_sql', { sql }).catch(() => ({ error: 'rpc not available' }));

if (error) {
  console.log('⚠️  הרץ את הSQL הבא ישירות ב-Supabase SQL Editor:');
  console.log('─'.repeat(60));
  console.log(sql);
  console.log('─'.repeat(60));
} else {
  console.log('✅ Migration הושלם בהצלחה');
}
