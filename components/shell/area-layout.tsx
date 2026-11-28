import { setRequestLocale } from 'next-intl/server';
import { requireArea } from '@/lib/auth/session';
import { isMentorOnly, MENTOR_PAGES, primaryArea, type Area } from '@/lib/auth/roles';
import { toLocale } from '@/i18n/routing';
import { redirect } from 'next/navigation';
import { mfaRequiredFor } from '@/lib/auth/mfa';
import { createClient } from '@/lib/supabase/server';
import { withLocale } from '@/lib/auth/session';
import { parseTourState, tourAutoStep } from '@/lib/tours';
import { AppShell } from './app-shell';
import { LocaleSync } from './locale-sync';

/** Shared server layout for each role area: auth guard + shell. */
export async function AreaLayout({ area, locale, children }: { area: Area; locale: string; children: React.ReactNode }) {
  setRequestLocale(locale);
  const session = await requireArea(area, locale);
  // Two-step sign-in, checked here as well as in the middleware (a server-action redirect can render a
  // page without passing through it): with an authenticator app, the code comes first; roles that must
  // use it (MFA_REQUIRED_ROLES) set one up first.
  const { data: aal } = await (await createClient()).auth.mfa.getAuthenticatorAssuranceLevel();
  if (aal?.nextLevel === 'aal2' && aal.currentLevel !== 'aal2') redirect(withLocale(locale, '/mfa'));
  if (mfaRequiredFor(session.memberships) && aal?.nextLevel !== 'aal2') redirect(withLocale(locale, '/mfa/setup'));
  // Admins may open HQ pages (e.g. /registry); keep their own menu instead of switching to HQ's.
  const navArea: Area = area === 'hq' && primaryArea(session.memberships) === 'admin' ? 'admin' : area;
  return (
    <AppShell
      area={navArea}
      userName={session.profile.full_name}
      centreName={session.centreName}
      tourAutoStep={tourAutoStep(parseTourState(session.profile.tour_state), navArea)}
      navOnly={navArea === 'leader' && isMentorOnly(session.memberships) ? [...MENTOR_PAGES] : undefined}
    >
      <LocaleSync preferred={toLocale(session.profile.locale)} />
      {children}
    </AppShell>
  );
}
