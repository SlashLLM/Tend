import { getFormatter, getTranslations } from 'next-intl/server';
import type { SupabaseClient } from '@supabase/supabase-js';
import { loadLnaState, loadPlans, loadTrajectory } from '@/lib/data/growth';
import { areaName } from '@/lib/i18n/content';
import { SUBDOMAIN_NAMES } from '@/lib/lna/content';
import { cpdHours } from '@/lib/peer';
import { collapseByObservation, latestMove } from '@/lib/trajectory';

type Profile = { years_experience: number | null; centre: { name: string } | null; title: { name: string } | null };

/**
 * Development summary (PRD M3 "Development summary export: PDF the educator consents to share").
 * One printable page: plan, levels seen over time, actions, CPD hours, needs-analysis areas.
 * Levels are words ("Seen at Level 2"), never scores. Saving as PDF uses the browser's print dialog.
 */
export async function DevelopmentSummary({ supabase, educatorId, locale }: { supabase: SupabaseClient; educatorId: string; locale: string }) {
  const t = await getTranslations('summary');
  const format = await getFormatter();
  const [{ data: person }, plans, lna, { data: done }, { count: shared }] = await Promise.all([
    supabase.from('app_user').select('full_name, profile:educator_profile(years_experience, centre:centre_id(name), title:occupational_title_id(name))').eq('id', educatorId).maybeSingle(),
    loadPlans(supabase, educatorId, locale),
    loadLnaState(supabase, educatorId),
    supabase.from('idp_action').select('status, cpd_minutes, pd:pd_activity_id(hours), goal:idp_goal_id!inner(idp:idp_id!inner(educator_id))').eq('goal.idp.educator_id', educatorId).eq('status', 'done'),
    supabase.from('observation').select('id', { count: 'exact', head: true }).eq('educator_id', educatorId).in('status', ['shared', 'acknowledged', 'discussed']),
  ]);
  const raw = (person?.profile ?? null) as unknown as Profile | Profile[] | null;
  const prof = Array.isArray(raw) ? raw[0] : raw;
  const goals = plans.active?.goals ?? [];
  const trajectories = await Promise.all(goals.map(async (g) => ({ g, pts: collapseByObservation(await loadTrajectory(supabase, educatorId, g.indicator.id)) })));
  const area = (sd: string) => areaName(locale, sd, SUBDOMAIN_NAMES[sd] ?? sd);
  const cpd = cpdHours((done ?? []) as unknown as Parameters<typeof cpdHours>[0]);

  return (
    <article className="tend-card grid gap-6 p-6 print:border-0 print:p-0 print:shadow-none" aria-labelledby="summary-title">
      <header className="grid gap-1 border-b pb-4">
        <p className="tend-dateline">{t('dateline', { date: format.dateTime(new Date(), { day: 'numeric', month: 'long', year: 'numeric' }) })}</p>
        <h1 id="summary-title" className="font-heading text-2xl font-semibold">{t('title', { name: person?.full_name ?? '' })}</h1>
        <p className="text-sm text-muted-foreground">{[prof?.title?.name, prof?.centre?.name, prof?.years_experience != null ? t('years', { n: prof.years_experience }) : null].filter(Boolean).join(' · ')}</p>
      </header>

      <section aria-labelledby="sum-goals" className="grid gap-3">
        <h2 id="sum-goals" className="font-semibold">{t('goals')}</h2>
        {goals.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t('noPlan')}</p>
        ) : (
          <ol className="grid gap-4">
            {trajectories.map(({ g, pts }) => {
              const mv = latestMove(pts);
              const now = pts.at(-1)?.level ?? g.current_level;
              return (
                <li key={g.id} className="grid gap-1 break-inside-avoid">
                  <p className="font-medium"><span className="tabular-nums text-muted-foreground">{g.indicator.code}</span> {g.indicator.name}</p>
                  <p className="text-sm">
                    {now ? t('seenAt', { level: now }) : t('notYet')} · {t('aiming', { level: g.target_level })}
                    {mv ? ` · ${t('moved', { from: mv.from, to: mv.to, weeks: mv.weeks })}` : ''} · {t('moments', { n: pts.length })}
                  </p>
                  {g.tsc && <p className="text-xs text-muted-foreground">{t('skill', { skill: g.tsc.title })}</p>}
                  {g.actions.length > 0 && (
                    <ul className="ml-5 list-disc text-sm">
                      {g.actions.map((a) => <li key={a.id}>{a.description}{a.status === 'done' ? ` · ${t('done')}` : ''}</li>)}
                    </ul>
                  )}
                </li>
              );
            })}
          </ol>
        )}
      </section>

      <section aria-labelledby="sum-facts" className="grid gap-1 text-sm">
        <h2 id="sum-facts" className="font-semibold">{t('facts')}</h2>
        <p>{t('sharedNotes', { n: shared ?? 0 })}</p>
        <p>{t('cpd', { n: cpd })}</p>
        {plans.active && <p>{t('planVersion', { v: plans.active.version })}</p>}
      </section>

      {lna?.result && (
        <section aria-labelledby="sum-lna" className="grid gap-1 text-sm">
          <h2 id="sum-lna" className="font-semibold">{t('lna')}</h2>
          <p><span className="font-medium">{t('strengths')}</span> {lna.result.strengths.map((s) => area(s.subdomain)).join(', ')}</p>
          <p><span className="font-medium">{t('growing')}</span> {lna.result.growth_areas.map((s) => area(s.subdomain)).join(', ')}</p>
        </section>
      )}

      <footer className="border-t pt-3 text-xs text-muted-foreground">{t('footer')}</footer>
    </article>
  );
}
