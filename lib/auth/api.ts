import 'server-only';
import { NextResponse } from 'next/server';
import type { SupabaseClient, User } from '@supabase/supabase-js';
import { assurance } from './assurance';
import { mfaRequiredFor, requiredRoles } from './mfa';
import type { Membership } from './roles';

/**
 * The sign-in check for API routes. Middleware does not run on /api, so each route must refuse a
 * session that has not finished two-step sign-in (password only, authenticator code still owed) —
 * otherwise a stolen password alone could read data through the API (PRD M9).
 *
 *   const auth = await apiUser(supabase);
 *   if ('response' in auth) return auth.response;
 */
export async function apiUser(supabase: SupabaseClient): Promise<{ user: User } | { response: NextResponse }> {
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { response: NextResponse.json({ error: 'not signed in' }, { status: 401 }) };
  const level = await assurance(supabase, user);
  if (level.needsSecondStep) {
    return { response: NextResponse.json({ error: 'two-step sign-in required' }, { status: 403 }) };
  }
  // Roles that must use two-step sign-in (MFA_REQUIRED_ROLES) cannot use the API before setting it up.
  if (!level.hasFactor && (await mustSetUpTwoStep(supabase, user.id))) {
    return { response: NextResponse.json({ error: 'two-step sign-in setup required' }, { status: 403 }) };
  }
  return { user };
}

/** True when this person's role requires two-step sign-in (MFA_REQUIRED_ROLES). One query, only when that is configured. */
export async function mustSetUpTwoStep(supabase: SupabaseClient, userId: string): Promise<boolean> {
  if (requiredRoles().length === 0) return false;
  const { data } = await supabase.from('membership').select('role, centre_id').eq('user_id', userId);
  return mfaRequiredFor((data ?? []) as Membership[]);
}
