'use server';
import { revalidatePath } from 'next/cache';
import { mfaRequiredFor } from '@/lib/auth/mfa';
import { getSession } from '@/lib/auth/session';
import { createClient } from '@/lib/supabase/server';

/** Turn off two-step sign-in (not allowed for roles that require it). Needs the second step first (AAL2). */
export async function turnOffMfa() {
  const session = await getSession();
  if (!session) throw new Error('Not signed in');
  if (mfaRequiredFor(session.memberships)) throw new Error('Two-step sign-in is required for your role');
  const supabase = await createClient();
  const { data } = await supabase.auth.mfa.listFactors();
  for (const f of data?.all ?? []) {
    const { error } = await supabase.auth.mfa.unenroll({ factorId: f.id });
    if (error) throw new Error(error.message);
  }
  await supabase.rpc('log_access', { p_subject: session.userId, p_entity: 'app_user', p_entity_id: session.userId, p_action: 'mfa_off' });
  revalidatePath('/', 'layout');
}
