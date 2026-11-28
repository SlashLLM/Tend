'use server';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { createClient } from '@/lib/supabase/server';

/** PDPA correction request: anyone can ask for something about them to be corrected; an admin answers. */
export async function requestCorrection(body: string) {
  const text = z.string().trim().min(5).max(2000).parse(body);
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) throw new Error('Not signed in');
  const { data: me } = await supabase.from('app_user').select('org_id').eq('id', user.id).single();
  const { error } = await supabase.from('data_request').insert({ org_id: me!.org_id, user_id: user.id, kind: 'correction', body: text });
  if (error) throw new Error(error.message);
  revalidatePath('/', 'layout');
}

/** Admin closes a request (done / declined) with a short answer the person is notified about. */
export async function resolveDataRequest(id: string, status: 'done' | 'declined', response: string) {
  z.string().uuid().parse(id);
  z.enum(['done', 'declined']).parse(status);
  const text = z.string().trim().max(2000).parse(response);
  const supabase = await createClient();
  const { error } = await supabase.rpc('resolve_data_request', { p_id: id, p_status: status, p_response: text || null });
  if (error) throw new Error(error.message);
  revalidatePath('/', 'layout');
}
