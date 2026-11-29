import { ClipboardList } from 'lucide-react';
import { getFormatter, getLocale, getTranslations } from 'next-intl/server';
import type { SupabaseClient } from '@supabase/supabase-js';
import { SectionTitle } from '@/components/tend/page-header';
import { loadCentrePdPlan } from '@/lib/data/pd-plan';

/** Centre PD plan (PRD M6): combined demand for cohort training, from the centre's plans. */
export async function CentrePdPlan({ supabase, centreId }: { supabase: SupabaseClient; centreId: string }) {
  const t = await getTranslations('pdPlan');
  const locale = await getLocale();
  const format = await getFormatter();
  const { courses, unmet } = await loadCentrePdPlan(supabase, centreId, locale);
  const money = (n: number) => format.number(n, { style: 'currency', currency: 'SGD', maximumFractionDigits: 0 });
  const totals = courses.reduce((s, c) => ({ hours: s.hours + c.hours, fee: s.fee + c.fee }), { hours: 0, fee: 0 });
  return (
    <section className="mt-10" aria-labelledby="pd-plan">
      <SectionTitle id="pd-plan" count={courses.length} action={<a href="/api/insights/pd-plan" download className="text-sm text-primary hover:underline">{t('exportCsv')}</a>}>
        <ClipboardList className="mr-1.5 inline size-4" aria-hidden />{t('title')}
      </SectionTitle>
      <p className="mb-3 text-sm text-muted-foreground">{t('subtitle')}</p>
      {courses.length === 0 ? (
        <p className="tend-card p-5 text-sm text-muted-foreground">{t('none')}</p>
      ) : (
        <div className="tend-card overflow-x-auto">
          <table className="w-full min-w-[38rem] text-sm">
            <caption className="sr-only">{t('title')}</caption>
            <thead className="text-left text-muted-foreground">
              <tr className="border-b">
                <th scope="col" className="px-3 py-2 font-medium">{t('course')}</th>
                <th scope="col" className="px-3 py-2 text-right font-medium">{t('educators')}</th>
                <th scope="col" className="px-3 py-2 font-medium">{t('status')}</th>
                <th scope="col" className="px-3 py-2 text-right font-medium">{t('hours')}</th>
                <th scope="col" className="px-3 py-2 text-right font-medium">{t('fee')}</th>
                <th scope="col" className="px-3 py-2 font-medium">{t('nextRun')}</th>
              </tr>
            </thead>
            <tbody>
              {courses.map((c) => (
                <tr key={c.pd.id} className="border-b last:border-0">
                  <th scope="row" className="px-3 py-2.5 text-left font-medium">
                    {c.pd.title}
                    <span className="block text-xs font-normal text-muted-foreground">{[c.pd.provider, c.pd.mode, c.goals.join(', ')].filter(Boolean).join(' · ')}</span>
                  </th>
                  <td className="px-3 py-2.5 text-right tabular-nums">{c.educators}</td>
                  <td className="px-3 py-2.5 text-xs">{t('statusLine', { endorsed: c.endorsed, proposed: c.proposed, done: c.done })}</td>
                  <td className="px-3 py-2.5 text-right tabular-nums">{c.hours}</td>
                  <td className="px-3 py-2.5 text-right tabular-nums">{c.fee ? money(c.fee) : t('free')}{c.pd.funded && c.fee ? ` ${t('funded')}` : ''}</td>
                  <td className="px-3 py-2.5">{c.pd.next_run ? format.dateTime(new Date(c.pd.next_run), { day: 'numeric', month: 'short' }) : '—'}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="border-t font-medium">
                <th scope="row" className="px-3 py-2 text-left">{t('total')}</th>
                <td />
                <td />
                <td className="px-3 py-2 text-right tabular-nums">{Math.round(totals.hours * 10) / 10}</td>
                <td className="px-3 py-2 text-right tabular-nums">{money(totals.fee)}</td>
                <td />
              </tr>
            </tfoot>
          </table>
        </div>
      )}
      {unmet.length > 0 && (
        <div className="mt-4 grid gap-1.5 text-sm">
          <p className="text-muted-foreground">{t('unmet')}</p>
          <ul className="flex flex-wrap gap-1.5">
            {unmet.slice(0, 8).map((u) => (
              <li key={u.code} className="rounded-full border border-dashed px-2.5 py-1 text-xs">{u.code} {u.name} · {t('people', { n: u.educators })}</li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
