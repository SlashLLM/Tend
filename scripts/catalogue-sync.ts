/**
 * Sync the programmes catalogue from SkillsFuture open data (data.gov.sg) into the configured Supabase project.
 *
 *   pnpm catalogue:sync              → sync, AI-tag up to 60 new courses
 *   pnpm catalogue:sync --tag-all    → sync and tag every untagged course (first load)
 *   pnpm catalogue:sync --no-ai      → sync only
 *
 * Needs NEXT_PUBLIC_SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY (and Google Vertex AI credentials for tagging, see .env.example), read from .env.local.
 */
import { createClient } from '@supabase/supabase-js';
import { vertexConfigured, vertexLocation } from '../lib/ai/availability';
import { createVertex, PROVIDER_NAME } from '../lib/ai/provider';
import { createGateway } from '../lib/ai/gateway';
import { syncCatalogue } from '../lib/catalogue/sync';

async function main() {
  const args = new Set(process.argv.slice(2));
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error('Set NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY');
  const admin = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  const gateway =
    args.has('--no-ai') || !vertexConfigured()
      ? null
      : (() => {
          const vertex = createVertex();
          return createGateway({
            resolveModel: (id) => vertex(id),
            logRun: async (r) => void (await admin.from('ai_run').insert(r)),
            provider: PROVIDER_NAME,
            region: vertexLocation(),
          });
        })();
  if (!gateway) console.log('AI tagging off (Vertex AI not configured, or --no-ai): courses will wait for manual tagging.');
  const t = Date.now();
  const r = await syncCatalogue({ admin, gateway, trigger: 'cli', tagLimit: args.has('--tag-all') ? 10_000 : 60 });
  console.log(`Synced in ${Math.round((Date.now() - t) / 1000)}s:`, r);
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
