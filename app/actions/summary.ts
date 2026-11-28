'use server';
import { revalidatePath } from 'next/cache';
import { createClient } from '@/lib/supabase/server';

/** The educator shares (or stops sharing) their development summary with their Centre Leader (consent 'summary_share'). */
export async function setSummaryShared(shared: boolean) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) throw new Error('Not signed in');
  const { data: me } = await supabase.from('app_user').select('org_id').eq('id', user.id).single();
  if (shared) {
    const { data: existing } = await supabase.from('consent').select('id').eq('user_id', user.id).eq('kind', 'summary_share').is('revoked_at', null).limit(1);
    if (!existing?.length) {
      const { error } = await supabase.from('consent').insert({ org_id: me!.org_id, user_id: user.id, kind: 'summary_share', version: 'v1' });
      if (error) throw new Error(error.message);
    }
  } else {
    const { error } = await supabase.from('consent').update({ revoked_at: new Date().toISOString() }).eq('user_id', user.id).eq('kind', 'summary_share').is('revoked_at', null);
    if (error) throw new Error(error.message);
  }
  revalidatePath('/', 'layout');
}
