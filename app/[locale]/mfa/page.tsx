import { getTranslations, setRequestLocale } from 'next-intl/server';
import { redirect } from 'next/navigation';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { safeNext } from '@/lib/auth/roles';
import { createClient } from '@/lib/supabase/server';
import { pageTitle } from '@/lib/i18n/meta';
import { MfaVerify } from './mfa-forms';

export const dynamic = 'force-dynamic';
export const generateMetadata = pageTitle('mfa');

/** Second sign-in step for people with an authenticator app (PRD M9). */
export default async function MfaPage({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: Promise<{ next?: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const home = locale === 'en' ? '/' : `/${locale}`;
  const next = safeNext((await searchParams).next, home);
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect(`${home === '/' ? '' : home}/login`);
  const { data: aal } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
  if (aal?.nextLevel !== 'aal2' || aal.currentLevel === 'aal2') redirect(next);
  const t = await getTranslations();
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-md flex-col justify-center gap-6 px-4 py-10">
      <p className="text-center font-heading text-3xl font-semibold text-primary">{t('app.name')}</p>
      <Card>
        <CardHeader>
          <CardTitle><h1 className="text-xl">{t('mfa.verifyTitle')}</h1></CardTitle>
          <p className="text-sm text-muted-foreground">{t('mfa.verifyHint')}</p>
        </CardHeader>
        <CardContent><MfaVerify next={next} /></CardContent>
      </Card>
      <form action="/auth/signout" method="post" className="text-center">
        <button className="min-h-11 text-sm text-primary underline">{t('auth.signOut')}</button>
      </form>
    </main>
  );
}
