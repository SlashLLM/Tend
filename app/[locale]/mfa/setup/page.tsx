import { getTranslations, setRequestLocale } from 'next-intl/server';
import { redirect } from 'next/navigation';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { mfaRequiredFor } from '@/lib/auth/mfa';
import { homePathFor, safeNext } from '@/lib/auth/roles';
import { getSession, withLocale } from '@/lib/auth/session';
import { createClient } from '@/lib/supabase/server';
import { pageTitle } from '@/lib/i18n/meta';
import { MfaSetup } from '../mfa-forms';

export const dynamic = 'force-dynamic';
export const generateMetadata = pageTitle('mfaSetup');

/** Set up two-step sign-in (required for some roles via MFA_REQUIRED_ROLES; optional for everyone). */
export default async function MfaSetupPage({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: Promise<{ next?: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const session = await getSession();
  if (!session) redirect(withLocale(locale, '/login'));
  const next = safeNext((await searchParams).next, withLocale(locale, homePathFor(session.memberships)));
  const { data: aal } = await (await createClient()).auth.mfa.getAuthenticatorAssuranceLevel();
  if (aal?.nextLevel === 'aal2') redirect(next); // already set up
  const t = await getTranslations();
  const required = mfaRequiredFor(session.memberships);
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-md flex-col justify-center gap-6 px-4 py-10">
      <p className="text-center font-heading text-3xl font-semibold text-primary">{t('app.name')}</p>
      <Card>
        <CardHeader>
          <CardTitle><h1 className="text-xl">{t('mfa.setupTitle')}</h1></CardTitle>
        </CardHeader>
        <CardContent><MfaSetup next={next} required={required} /></CardContent>
      </Card>
      {!required && <a href={next} className="text-center text-sm text-primary underline">{t('mfa.notNow')}</a>}
      <form action="/auth/signout" method="post" className="text-center">
        <button className="min-h-11 text-sm text-primary underline">{t('auth.signOut')}</button>
      </form>
    </main>
  );
}
