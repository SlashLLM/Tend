import { ArrowLeft } from 'lucide-react';
import { getTranslations } from 'next-intl/server';
import { Link } from '@/i18n/navigation';
import { PageHeader } from '@/components/tend/page-header';
import { pageTitle } from '@/lib/i18n/meta';
import { PracticeStudio } from './practice-studio';

export const generateMetadata = pageTitle('practice');

/** Practice Studio (PRD M1): a full observation on a made-up session. Nothing is saved. */
export default async function PracticePage() {
  const t = await getTranslations('practice');
  return (
    <>
      <Link href="/observe" className="mb-3 inline-flex min-h-11 items-center gap-1 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="size-4" aria-hidden /> {t('back')}</Link>
      <PageHeader dateline={t('dateline')} title={t('title')} subtitle={t('subtitle')} />
      <PracticeStudio />
    </>
  );
}
