import { History } from 'lucide-react';
import { getFormatter, getTranslations } from 'next-intl/server';
import type { SupabaseClient } from '@supabase/supabase-js';
import { SectionTitle } from '@/components/tend/page-header';
import { loadPlanHistory } from '@/lib/data/growth';
import { withChanges, type GoalChange } from '@/lib/idp-history';

/**
 * Plan history (PRD M3 "Every version is saved"): each version, who confirmed it and when, what
 * changed from the one before, and its goals. Shown to the educator and to their centre leader.
 */
export async function PlanHistory({ supabase, educatorId, locale, viewer }: { supabase: SupabaseClient; educatorId: string; locale: string; viewer: 'educator' | 'leader' }) {
  const versions = withChanges(await loadPlanHistory(supabase, educatorId, locale));
  if (versions.length < 2) return null; // one version has no history to show yet
  const t = await getTranslations('history');
  const format = await getFormatter();
  const day = (iso: string) => format.dateTime(new Date(iso), { day: 'numeric', month: 'short', year: 'numeric' });
  const change = (c: GoalChange) =>
    c.kind === 'added' ? t('added', { code: c.code, name: c.name, level: c.target })
      : c.kind === 'removed' ? t('removed', { code: c.code, name: c.name })
        : c.kind === 'target' ? t('target', { code: c.code, from: c.from, to: c.to })
          : c.to === null ? t('seenCleared', { code: c.code }) : t('seen', { code: c.code, level: c.to });

  return (
    <section aria-labelledby="plan-history">
      <SectionTitle id="plan-history" count={versions.length}><History className="mr-1.5 inline size-4" aria-hidden />{t('title')}</SectionTitle>
      <ol className="tend-card divide-y">
        {versions.map((v) => (
          <li key={v.id}>
            <details className="group p-4">
              <summary className="flex min-h-11 cursor-pointer list-none flex-wrap items-baseline justify-between gap-x-3 gap-y-1 [&::-webkit-details-marker]:hidden">
                <span className="font-medium">
                  {t('version', { v: v.version })}
                  <span className="ml-2 rounded-full bg-muted px-2 py-0.5 text-xs font-normal text-muted-foreground">{t(`status.${v.status}`)}</span>
                </span>
                <span className="text-xs text-muted-foreground">{t('created', { date: day(v.created_at) })}</span>
              </summary>
              <div className="mt-3 grid gap-3 text-sm">
                <p className="text-muted-foreground">
                  {v.educator_confirmed_at ? t(viewer === 'educator' ? 'youConfirmed' : 'educatorConfirmed', { date: day(v.educator_confirmed_at) }) : t(viewer === 'educator' ? 'youNotYet' : 'educatorNotYet')}
                  {' · '}
                  {v.leader_confirmed_at ? t('leaderConfirmed', { name: v.leader_name ?? t('leader'), date: day(v.leader_confirmed_at) }) : t('leaderNotYet')}
                </p>
                {v.changes && (
                  <div>
                    <p className="font-medium">{t('changes')}</p>
                    {v.changes.length === 0 ? (
                      <p className="text-muted-foreground">{t('noChanges')}</p>
                    ) : (
                      <ul className="list-disc pl-5">{v.changes.map((c, i) => <li key={i}>{change(c)}</li>)}</ul>
                    )}
                  </div>
                )}
                <div>
                  <p className="font-medium">{t('goals')}</p>
                  <ul className="grid gap-1">
                    {v.goals.map((g) => (
                      <li key={g.code}>
                        <span className="tabular-nums text-muted-foreground">{g.code}</span> {g.name}
                        <span className="text-muted-foreground"> · {g.current_level ? t('goalLine', { seen: g.current_level, target: g.target_level }) : t('goalLineNew', { target: g.target_level })}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
            </details>
          </li>
        ))}
      </ol>
    </section>
  );
}
