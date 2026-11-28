import { createServerClient } from '@supabase/ssr';
import createIntlMiddleware from 'next-intl/middleware';
import { NextResponse, type NextRequest } from 'next/server';
import { LOCALE_PREFIX_RE, routing } from './i18n/routing';
import { mustChangePassword } from './lib/auth/password';
import { MFA_PATHS, mfaRequiredFor, requiredRoles } from './lib/auth/mfa';
import type { Membership } from './lib/auth/roles';
import { assurance } from './lib/auth/assurance';
import { boundedFetch } from './lib/supabase/fetch';

const intl = createIntlMiddleware(routing);

/** Paths reachable without signing in (locale prefix stripped). */
const PUBLIC = [/^\/login(\/|$)/, /^\/no-access(\/|$)/];

function stripLocale(pathname: string) {
  return pathname.replace(LOCALE_PREFIX_RE, '') || '/';
}

export async function middleware(req: NextRequest) {
  // 1) locale routing
  const res = intl(req);
  if (res.headers.get('location')) return res; // intl redirect (e.g. /en/x → /x)

  // 2) refresh the Supabase session cookie and gate private pages
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !anon) return res; // not configured yet: pages render a setup notice

  const supabase = createServerClient(url, anon, {
    global: { fetch: boundedFetch() },
    cookies: {
      getAll: () => req.cookies.getAll(),
      setAll: (toSet) => toSet.forEach(({ name, value, options }) => res.cookies.set(name, value, options)),
    },
  });
  const {
    data: { user },
  } = await supabase.auth.getUser();

  const path = stripLocale(req.nextUrl.pathname);
  if (!user && !PUBLIC.some((r) => r.test(path))) {
    const login = req.nextUrl.clone();
    const prefix = req.nextUrl.pathname.match(LOCALE_PREFIX_RE)?.[0] ?? '';
    login.pathname = `${prefix}/login`;
    login.search = `?next=${encodeURIComponent(req.nextUrl.pathname + req.nextUrl.search)}`;
    const redirect = NextResponse.redirect(login);
    res.cookies.getAll().forEach((c) => redirect.cookies.set(c));
    return redirect;
  }
  // Signed in with a temporary password: choose your own before using the app.
  // (The two-step code comes first: the forced password change waits on the MFA pages.)
  if (user && mustChangePassword(user) && !/^\/change-password(\/|$)/.test(path) && !MFA_PATHS.test(path)) {
    const change = req.nextUrl.clone();
    change.pathname = `${req.nextUrl.pathname.match(LOCALE_PREFIX_RE)?.[0] ?? ''}/change-password`;
    change.search = '';
    const redirect = NextResponse.redirect(change);
    res.cookies.getAll().forEach((c) => redirect.cookies.set(c));
    return redirect;
  }
  // Two-step sign-in (PRD M9): someone with an authenticator app must enter a code before anything else.
  if (user && !MFA_PATHS.test(path)) {
    // `user` came from getUser() above (the auth server), so its factors are current.
    const level = await assurance(supabase, user);
    // Owes a code (has an authenticator), or must set one up first (MFA_REQUIRED_ROLES). Pages also
    // check the second case in AreaLayout; doing it here covers server actions posted to any page.
    let to: '/mfa' | '/mfa/setup' | null = level.needsSecondStep ? '/mfa' : null;
    if (!to && !level.hasFactor && requiredRoles().length) {
      const { data } = await supabase.from('membership').select('role, centre_id').eq('user_id', user.id);
      if (mfaRequiredFor((data ?? []) as Membership[])) to = '/mfa/setup';
    }
    if (to) {
      const step = req.nextUrl.clone();
      step.pathname = `${req.nextUrl.pathname.match(LOCALE_PREFIX_RE)?.[0] ?? ''}${to}`;
      step.search = `?next=${encodeURIComponent(req.nextUrl.pathname + req.nextUrl.search)}`;
      const redirect = NextResponse.redirect(step);
      res.cookies.getAll().forEach((c) => redirect.cookies.set(c));
      return redirect;
    }
  }
  return res;
}

export const config = {
  // Everything except API routes, /auth (sign-out), Next internals and static files.
  matcher: ['/((?!api|auth|_next|_vercel|.*\\..*).*)'],
};
