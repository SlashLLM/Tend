import { getTranslations } from 'next-intl/server';
import { PageHeader } from '@/components/tend/page-header';
import { primaryArea } from '@/lib/auth/roles';
import { getSession } from '@/lib/auth/session';
import { pageTitle } from '@/lib/i18n/meta';
import { HelpAssistant } from './help-assistant';

export const generateMetadata = pageTitle('help');

export default async function HelpPage() {
  const s = (await getSession())!;
  const t = await getTranslations('help');
  const area = primaryArea(s.memberships) ?? 'educator';
  const suggestions = [1, 2, 3].map((n) => t(`suggest.${area}.${n}`));
  return (
    <div className="mx-auto max-w-2xl">
      <PageHeader dateline={t('dateline')} title={t('title')} subtitle={t('subtitle')} />
      <HelpAssistant suggestions={suggestions} />
    </div>
  );
}
