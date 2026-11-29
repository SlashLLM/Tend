import { ArrowLeft } from 'lucide-react';
import { getLocale, getTranslations } from 'next-intl/server';
import { Link } from '@/i18n/navigation';
import { DevelopmentSummary } from '@/components/growth/development-summary';
import { PrintButton } from '@/components/metrics/print-button';
import { getSession } from '@/lib/auth/session';
import { createClient } from '@/lib/supabase/server';
import { pageTitle } from '@/lib/i18n/meta';
import { ShareToggle } from './share-toggle';

export const generateMetadata = pageTitle('summary');

export default async function SummaryPage() {
  const session = (await getSession())!;
  const t = await getTranslations('summary');
  const locale = await getLocale();
  const supabase = await createClient();
  const { data: consent } = await supabase.from('consent').select('id').eq('user_id', session.userId).eq('kind', 'summary_share').is('revoked_at', null).limit(1);
  return (
    <div className="mx-auto grid max-w-3xl gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3 print:hidden">
        <Link href="/growth" className="inline-flex min-h-11 items-center gap-1 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="size-4" aria-hidden /> {t('back')}</Link>
        <PrintButton label={t('savePdf')} />
      </div>
      <div className="tend-card p-5 print:hidden"><ShareToggle shared={!!consent?.length} /></div>
      <DevelopmentSummary supabase={supabase} educatorId={session.userId} locale={locale} />
    </div>
  );
}
