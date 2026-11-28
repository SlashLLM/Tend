import { ArrowLeft, Lock } from 'lucide-react';
import { getLocale, getTranslations } from 'next-intl/server';
import { notFound } from 'next/navigation';
import { z } from 'zod';
import { Link } from '@/i18n/navigation';
import { DevelopmentSummary } from '@/components/growth/development-summary';
import { PrintButton } from '@/components/metrics/print-button';
import { createClient } from '@/lib/supabase/server';
import { pageTitle } from '@/lib/i18n/meta';

export const generateMetadata = pageTitle('summary');

/** The leader sees an educator's development summary only while the educator shares it; each view is logged. */
export default async function LeaderSummaryPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!z.string().uuid().safeParse(id).success) notFound();
  const t = await getTranslations('summary');
  const locale = await getLocale();
  const supabase = await createClient();
  const { data: consent } = await supabase.from('consent').select('id').eq('user_id', id).eq('kind', 'summary_share').is('revoked_at', null).limit(1);
  const back = (
    <Link href={`/educators/${id}`} className="inline-flex min-h-11 items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
      <ArrowLeft className="size-4" aria-hidden /> {t('backLeader')}
    </Link>
  );
  if (!consent?.length) {
    return (
      <div className="mx-auto grid max-w-3xl gap-4">
        {back}
        <p className="tend-card flex items-center gap-2 p-5 text-muted-foreground"><Lock className="size-4" aria-hidden /> {t('notShared')}</p>
      </div>
    );
  }
  await supabase.rpc('log_access', { p_subject: id, p_entity: 'development_summary', p_entity_id: id, p_action: 'view' });
  return (
    <div className="mx-auto grid max-w-3xl gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3 print:hidden">{back}<PrintButton label={t('savePdf')} /></div>
      <DevelopmentSummary supabase={supabase} educatorId={id} locale={locale} />
    </div>
  );
}
