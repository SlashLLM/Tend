import { ArrowLeft } from 'lucide-react';
import { getTranslations } from 'next-intl/server';
import { Link } from '@/i18n/navigation';
import { PageHeader } from '@/components/tend/page-header';
import { getSession } from '@/lib/auth/session';
import { createClient } from '@/lib/supabase/server';
import { pageTitle } from '@/lib/i18n/meta';
import { UpdateFlow } from './update-flow';

export const generateMetadata = pageTitle('frameworkUpdate');

/** Upload, compare and re-map a new framework version (PRD M8). Shared frameworks: admins only. */
export default async function FrameworkUpdatePage() {
  const t = await getTranslations('frameworkUpdate');
  const session = (await getSession())!;
  const isAdmin = session.memberships.some((m) => m.role === 'admin');
  const supabase = await createClient();
  const { data } = await supabase.from('framework').select('code, name, org_id').order('code');
  // HQ may update their organisation's own frameworks; a shared one (QTT) needs an admin.
  const frameworks = (data ?? []).filter((f) => isAdmin || f.org_id !== null).map((f) => ({ code: f.code as string, name: f.name as string }));
  return (
    <>
      <Link href="/registry" className="mb-3 inline-flex min-h-11 items-center gap-1 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="size-4" aria-hidden /> {t('back')}</Link>
      <PageHeader dateline={t('dateline')} title={t('title')} subtitle={t('subtitle')} />
      <UpdateFlow frameworks={frameworks.filter((f) => ['QTT', 'TRUE'].includes(f.code))} />
    </>
  );
}
