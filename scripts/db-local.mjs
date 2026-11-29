// Reset + seed the LOCAL Docker Supabase (pnpm db:start) — never the hosted one, whatever .env.local says.
// Usage: pnpm db:local:reset
import { execSync } from 'node:child_process';

const st = JSON.parse(execSync('pnpm exec supabase status -o json', { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] }));
const env = {
  ...process.env,
  NEXT_PUBLIC_SUPABASE_URL: st.API_URL,
  NEXT_PUBLIC_SUPABASE_ANON_KEY: st.ANON_KEY,
  SUPABASE_SERVICE_ROLE_KEY: st.SERVICE_ROLE_KEY,
  SUPABASE_DB_URL: st.DB_URL,
  ALLOW_REMOTE_SEED: '',
};
for (const k of ['NEXT_PUBLIC_SUPABASE_URL', 'SUPABASE_DB_URL']) {
  if (!/(127\.0\.0\.1|localhost)[:/]/.test(env[k] ?? '')) {
    console.error(`db-local: ${k} is not local — refusing.`);
    process.exit(1);
  }
}
execSync('pnpm -s db:reset', { env, stdio: 'inherit' });
