import 'server-only';
import { createAdminClient } from '@/lib/supabase/admin';
import { aiMode } from './availability';
import type { AiRunRecord, Gateway } from './gateway';
import { getGateway } from './index';

/** Gateway that logs every call to ai_run, or null in offline mode. */
export function serverGateway(): Gateway | null {
  if (aiMode() === 'offline') return null;
  return getGateway(async (run: AiRunRecord) => {
    // ai_run.observation_id is a uuid; practice runs use a placeholder id and are logged without it.
    const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    const row = run.observation_id && !uuid.test(run.observation_id) ? { ...run, observation_id: null } : run;
    const { error } = await createAdminClient().from('ai_run').insert(row);
    if (error) console.warn(`ai_run: not logged (${error.message})`);
  });
}
