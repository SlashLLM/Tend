import { ArrowLeft, Eye } from 'lucide-react';
import { notFound, redirect } from 'next/navigation';
import { getLocale, getTranslations } from 'next-intl/server';
import { indicatorLookFors } from '@/lib/i18n/content';
import { Link } from '@/i18n/navigation';
import { CaptureStudio } from '@/components/capture/capture-studio';
import { IndicatorTag } from '@/components/tend/indicator-tag';
import { aiMode } from '@/lib/ai/availability';
import { createClient } from '@/lib/supabase/server';
import { pageTitle } from '@/lib/i18n/meta';

export const generateMetadata = pageTitle('observe');

export default async function ObservePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await createClient();
  const t = await getTranslations('observe');
  const locale = await getLocale();
  const { data: o } = await supabase
    .from('observation')
    .select('id, title, status, scheduled_at, capture_started_at, focus_goal_ids, focus_note, educator_id, educator:educator_id(full_name), class:class_id(name, ambient_audio_consent)')
    .eq('id', id)
    .maybeSingle();
  if (!o) notFound();
  if (!['scheduled', 'capturing'].includes(o.status)) redirect(`/reviews/${id}`);

  // Pre-brief (PRD M4.3): focus, last levels, 3 look-fors — deterministic, no AI.
  const { data: goals } = await supabase
    .from('idp_goal')
    .select('id, current_level, target_level, indicator:indicator_id(id, code, name, look_fors), idp!inner(educator_id, status)')
    .eq('idp.educator_id', o.educator_id)
    .eq('idp.status', 'active');
  const all = (goals ?? []) as unknown as { id: string; current_level: number | null; target_level: number; indicator: { id: string; code: string; name: string; look_fors: string[] } }[];
  const focus = all.filter((g) => (o.focus_goal_ids ?? []).includes(g.id));
  const brief = focus.length ? focus : all.slice(0, 1);
  const { data: last } = await supabase
    .from('tag')
    .select('level, indicator:indicator_id!inner(code), observation:observation_id!inner(scheduled_at, educator_id, status)')
    .eq('observation.educator_id', o.educator_id)
    .in('observation.status', ['shared', 'acknowledged', 'discussed'])
    .eq('state', 'accepted')
    // by code: history survives a framework update (tags keep the version they were made with)
    .in('indicator.code', brief.map((g) => g.indicator.code));
  const lastFor = (indId: string) => {
    const code = brief.find((g) => g.indicator.id === indId)?.indicator.code;
    const rows = ((last ?? []) as unknown as { level: number; indicator: { code: string }; observation: { scheduled_at: string } }[])
      .filter((r) => r.indicator.code === code)
      .sort((a, b) => b.observation.scheduled_at.localeCompare(a.observation.scheduled_at));
    if (!rows.length) return t('notYet');
    const weeks = Math.max(1, Math.round((Date.now() - new Date(rows[0].observation.scheduled_at).getTime()) / (7 * 86_400_000)));
    return t('lastSeen', { level: rows[0].level, weeks });
  };
  const lookFors = brief.flatMap((g) => indicatorLookFors(locale, g.indicator.code, g.indicator.look_fors)).slice(0, 3);
  const educator = (o.educator as unknown as { full_name: string }).full_name;

  return (
    <div className="mx-auto max-w-2xl">
      <Link href="/today" className="mb-3 inline-flex min-h-11 items-center gap-1 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="size-4" aria-hidden /> {t('today')}</Link>
      <header className="tend-card mb-4 grid gap-3 p-4" aria-label={t('preBrief')}>
        <div>
          <p className="tend-dateline">{(o.class as unknown as { name: string } | null)?.name ?? t('class')} · {o.title}</p>
          <h1 className="text-xl font-semibold">{educator}</h1>
        </div>
        {brief.length > 0 ? (
          <ul className="grid gap-2">
            {brief.map((g) => (
              <li key={g.id} className="grid gap-1">
                <IndicatorTag code={g.indicator.code} name={g.indicator.name} className="self-start" />
                <span className="text-xs text-muted-foreground">{focus.length ? t('chosenFocus') : t('planGoal')} · {lastFor(g.indicator.id)}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted-foreground">{t('noGoals')}</p>
        )}
        {o.focus_note && <p className="rounded-md bg-muted px-3 py-2 text-sm">“{o.focus_note}”</p>}
        {lookFors.length > 0 && (
          <div>
            <p className="mb-1 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground"><Eye className="size-3.5" aria-hidden /> {t('lookFor')}</p>
            <ol className="grid list-decimal gap-0.5 pl-5 text-sm">{lookFors.map((l) => <li key={l}>{l}</li>)}</ol>
          </div>
        )}
      </header>
      <CaptureStudio
        obsId={o.id}
        initialStatus={o.status as 'scheduled' | 'capturing'}
        elapsedMs={o.capture_started_at ? Math.max(0, Date.now() - Date.parse(o.capture_started_at)) : null}
        demo={process.env.DEMO_MODE === '1'}
        liveTranscription={aiMode() === 'ai'}
        ambientAllowed={!!(o.class as unknown as { ambient_audio_consent?: boolean } | null)?.ambient_audio_consent}
      />
    </div>
  );
}
