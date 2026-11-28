'use server';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { createClient } from '@/lib/supabase/server';

async function myCentre() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) throw new Error('Not signed in');
  const { data: m } = await supabase.from('membership').select('centre_id').eq('user_id', user.id).eq('role', 'leader').not('centre_id', 'is', null).limit(1).maybeSingle();
  if (!m?.centre_id) throw new Error('Centre leaders only');
  return { supabase, centreId: m.centre_id as string };
}

/** Centre options: Agape TRUE values lens; delete raw media right after approval (PRD §11 "or immediately if the centre chooses"). */
export async function saveCentreSettings(input: { trueLens: boolean; deleteMediaOnApproval: boolean }) {
  const v = z.object({ trueLens: z.boolean(), deleteMediaOnApproval: z.boolean() }).parse(input);
  const { supabase, centreId } = await myCentre();
  const { error } = await supabase.rpc('set_centre_settings', { p_centre: centreId, p_true_lens: v.trueLens, p_delete_media_on_approval: v.deleteMediaOnApproval });
  if (error) throw new Error(error.message);
  revalidatePath('/', 'layout');
}

/** Parental consents on file for a class (media; ambient classroom audio). Logged in the audit log. */
export async function saveClassConsent(classId: string, media: boolean, ambient: boolean) {
  z.string().uuid().parse(classId);
  const supabase = await createClient();
  const { error } = await supabase.rpc('set_class_consent', { p_class: classId, p_media: z.boolean().parse(media), p_ambient: z.boolean().parse(ambient) });
  if (error) throw new Error(error.message);
  revalidatePath('/', 'layout');
}

/** Which educators a mentor may observe (PRD M4 "Peer and mentor observation: mentors observe under leader rules"). */
export async function saveMentorRule(mentorId: string, educatorIds: string[]) {
  z.string().uuid().parse(mentorId);
  const ids = z.array(z.string().uuid()).max(100).parse(educatorIds);
  const { supabase, centreId } = await myCentre();
  const { error } = await supabase.rpc('set_mentor_rule', { p_mentor: mentorId, p_centre: centreId, p_educators: ids });
  if (error) throw new Error(error.message);
  revalidatePath('/', 'layout');
}
