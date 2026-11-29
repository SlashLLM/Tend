import { NextResponse, type NextRequest } from 'next/server';
import { homePathFor, safeNext, type Membership } from '@/lib/auth/roles';
import { setLocaleCookie } from '@/lib/i18n/locale-cookie';
import { toLocale } from '@/i18n/routing';
import { createClient } from '@/lib/supabase/server';

/**
 * Microsoft / Google sign-on return (PRD M9 "Sign-on: Microsoft or Google"). Sign-ups are off, so
 * only people who already have a Tend account (same work email, created by an admin) get in.
 */
export async function GET(req: NextRequest) {
  const url = new URL(req.url);
  const code = url.searchParams.get('code');
  const fail = (reason: string) => NextResponse.redirect(new URL(`/login?error=${reason}`, url.origin));
  if (!code) return fail('sso_failed');
  const supabase = await createClient();
  const { data, error } = await supabase.auth.exchangeCodeForSession(code);
  if (error || !data.user) return fail('sso_failed');
  const [{ data: me }, { data: ms }] = await Promise.all([
    supabase.from('app_user').select('locale').eq('id', data.user.id).maybeSingle(),
    supabase.from('membership').select('role, centre_id').eq('user_id', data.user.id),
  ]);
  if (!me) {
    await supabase.auth.signOut();
    return fail('sso_no_account');
  }
  const l = toLocale(me.locale);
  await setLocaleCookie(l);
  const home = homePathFor((ms ?? []) as Membership[]);
  const dest = safeNext(url.searchParams.get('next'), l === 'en' ? home : `/${l}${home}`);
  return NextResponse.redirect(new URL(dest, url.origin));
}
