import { getTranslations } from 'next-intl/server';
import { PageHeader } from '@/components/tend/page-header';
import { createClient } from '@/lib/supabase/server';
import { pageTitle } from '@/lib/i18n/meta';

export const generateMetadata = pageTitle('champions');

type Row = { centre_id: string; centre_name: string; people: number; onboarded: number; toured: number; lna_done: number; plan_active: number; observed: number; active_21d: number };
const STEPS = ['onboarded', 'toured', 'lna_done', 'plan_active', 'observed', 'active_21d'] as const;

/**
 * Champion dashboard (PRD M1, §14 "a champion per centre"): how far each centre is with onboarding.
 * Counts of people only — never anyone's answers, plans or notes.
 */
export default async function OnboardingProgressPage() {
  const t = await getTranslations('champions');
  const supabase = await createClient();
  const { data } = await supabase.rpc('champion_progress');
  const rows = (data ?? []) as Row[];
  const pct = (n: number, of: number) => (of ? Math.round((n / of) * 100) : 0);
  return (
    <>
      <PageHeader dateline={t('dateline')} title={t('title')} subtitle={t('subtitle')} />
      {rows.length === 0 ? (
        <p className="tend-card p-5 text-muted-foreground">{t('none')}</p>
      ) : (
        <div className="tend-card overflow-x-auto">
          <table className="w-full min-w-[40rem] text-sm">
            <caption className="sr-only">{t('title')}</caption>
            <thead className="text-left text-muted-foreground">
              <tr className="border-b">
                <th scope="col" className="px-3 py-2 font-medium">{t('centre')}</th>
                <th scope="col" className="px-3 py-2 text-right font-medium">{t('people')}</th>
                {STEPS.map((s) => <th key={s} scope="col" className="px-3 py-2 font-medium">{t(`step.${s}`)}</th>)}
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.centre_id} className="border-b last:border-0">
                  <th scope="row" className="px-3 py-3 text-left font-medium">{r.centre_name}</th>
                  <td className="px-3 py-3 text-right tabular-nums">{r.people}</td>
                  {STEPS.map((s) => (
                    <td key={s} className="px-3 py-3">
                      <span className="flex items-center gap-2">
                        <span className="h-2 w-14 overflow-hidden rounded-full bg-muted" aria-hidden>
                          <span className="block h-full bg-primary" style={{ width: `${pct(r[s], r.people)}%` }} />
                        </span>
                        <span className="tabular-nums">{t('of', { n: r[s], total: r.people })}</span>
                      </span>
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="mt-3 text-xs text-muted-foreground">{t('howCounted')}</p>
    </>
  );
}
