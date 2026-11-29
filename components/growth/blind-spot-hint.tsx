import { EyeOff } from 'lucide-react';
import { getTranslations } from 'next-intl/server';
import type { SupabaseClient } from '@supabase/supabase-js';
import { Link } from '@/i18n/navigation';
import { blindSpotHints } from '@/lib/blind-spot-hint';
import { areaName } from '@/lib/i18n/content';
import { SUBDOMAIN_NAMES } from '@/lib/lna/content';

/**
 * Private blind-spot hint (PRD M2). Only rendered on the educator's own My Growth page; the data is
 * read as the educator (RLS), and nothing here is stored or shown to anyone else.
 */
export async function BlindSpotHint({ supabase, educatorId, locale }: { supabase: SupabaseClient; educatorId: string; locale: string }) {
  const { data: attempt } = await supabase
    .from('lna_attempt').select('id').eq('educator_id', educatorId).eq('status', 'completed')
    .order('completed_at', { ascending: false }).limit(1).maybeSingle();
  if (!attempt) return null;
  const [{ data: answers }, { data: tags }, { count }] = await Promise.all([
    supabase.from('lna_answer').select('question_id, answer').eq('attempt_id', attempt.id).like('question_id', 'self-%'),
    supabase
      .from('tag')
      .select('level, indicator:indicator_id!inner(subdomain_code), observation:observation_id!inner(scheduled_at, educator_id, status)')
      .eq('state', 'accepted').eq('observation.educator_id', educatorId).in('observation.status', ['shared', 'acknowledged', 'discussed']),
    supabase.from('observation').select('id', { count: 'exact', head: true }).eq('educator_id', educatorId).in('status', ['shared', 'acknowledged', 'discussed']),
  ]);
  const self = Object.fromEntries(((answers ?? []) as { question_id: string; answer: { level?: number } }[])
    .filter((a) => a.answer?.level != null).map((a) => [a.question_id.replace(/^self-/, ''), a.answer.level as number]));
  const seen = ((tags ?? []) as unknown as { level: number; indicator: { subdomain_code: string }; observation: { scheduled_at: string } }[])
    .map((x) => ({ subdomain: x.indicator.subdomain_code, level: x.level, at: x.observation.scheduled_at }));
  const hints = blindSpotHints(self, seen, count ?? 0);
  if (!hints.length) return null;
  const t = await getTranslations('blindHint');
  const area = (sd: string) => areaName(locale, sd, SUBDOMAIN_NAMES[sd] ?? sd);
  return (
    <section className="tend-card mb-8 grid gap-3 border-dashed p-5" aria-labelledby="blind-hint">
      <h2 id="blind-hint" className="flex items-center gap-2 font-semibold"><EyeOff className="size-4 text-muted-foreground" aria-hidden /> {t('title')}</h2>
      <p className="text-xs text-muted-foreground">{t('private')}</p>
      <ul className="grid gap-2 text-sm">
        {hints.map((h) => (
          <li key={h.subdomain}>
            {t(h.kind, { area: area(h.subdomain), self: h.self, seen: h.seen })}
          </li>
        ))}
      </ul>
      <Link href="/coach" className="text-sm text-primary underline-offset-4 hover:underline">{t('askCoach')}</Link>
    </section>
  );
}
