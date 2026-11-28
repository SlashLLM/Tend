import type { SupabaseClient, User } from '@supabase/supabase-js';

/**
 * Authenticator assurance from AUTHORITATIVE data: `user` must come from `auth.getUser()` (the auth
 * server), not the session cookie — after some sign-in routes the cookie's copy of the user has no
 * `factors`, and supabase-js would then wrongly report that no second step is needed.
 */
export async function assurance(supabase: SupabaseClient, user: User): Promise<{ current: string | null; needsSecondStep: boolean; hasFactor: boolean }> {
  const hasFactor = (user.factors ?? []).some((f) => f.status === 'verified');
  const { data } = await supabase.auth.getSession();
  let current: string | null = null;
  const token = data.session?.access_token;
  if (token) {
    try {
      current = (JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString('utf8')) as { aal?: string }).aal ?? null;
    } catch {
      current = null;
    }
  }
  return { current, hasFactor, needsSecondStep: hasFactor && current !== 'aal2' };
}
