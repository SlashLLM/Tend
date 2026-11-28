'use client';
import { ArrowLeft, ArrowRight, Check, Loader2 } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { areaName, scenarioOption, scenarioPrompt } from '@/lib/i18n/content';
import { useMemo, useState } from 'react';
import { useNavigateAfterAction } from '@/lib/use-navigate-after-action';
import { Button } from '@/components/ui/button';
import { LevelStones } from '@/components/tend/level-stones';
import { cn } from '@/lib/utils';
import { completeLna, saveLnaAnswer } from '@/app/actions/lna';
import { CONFIDENCE, SUBDOMAIN_NAMES, type Question } from '@/lib/lna/content';
import type { Answers } from '@/lib/lna/score';
import { firstOpenIndex, lnaFlow } from '@/lib/lna/flow';
import { useBusy } from '@/lib/use-busy';

type Props = { attemptId: string; questions: Question[]; initial: Answers; locale: string };

export function LnaStepper({ attemptId, questions, initial, locale }: Props) {
  const t = useTranslations('lna');
  const area = (code: string) => areaName(locale, code, SUBDOMAIN_NAMES[code] ?? code);
  const tc = useTranslations('common');
  const [answers, setAnswers] = useState<Answers>(initial);
  // Adaptive order: areas where self-view and the first scenario agree skip their other scenarios (lib/lna/flow.ts).
  const flow = useMemo(() => lnaFlow(questions, answers), [questions, answers]);
  const firstOpen = useMemo(() => firstOpenIndex(lnaFlow(questions, initial), initial), [questions, initial]);
  const [index, setIndex] = useState(firstOpen);
  const [saving, startSaving] = useBusy();
  const [finishingAction, startFinishing] = useBusy();
  const { go, going } = useNavigateAfterAction(finishingAction);
  const finishing = finishingAction || going;
  const [error, setError] = useState<string | null>(null);

  const q = flow[Math.min(index, flow.length - 1)];
  const value = q.type === 'confidence' ? answers[q.id]?.confidence : answers[q.id]?.level;
  const answered = flow.filter((x) => (x.type === 'confidence' ? answers[x.id]?.confidence : answers[x.id]?.level) != null).length;
  const isLast = index >= flow.length - 1;

  function choose(v: number) {
    const answer = q.type === 'confidence' ? { confidence: v } : { level: v };
    setAnswers((a) => ({ ...a, [q.id]: answer }));
    setError(null);
    startSaving(async () => {
      try {
        await saveLnaAnswer({ attemptId, questionId: q.id, answer });
        // Move to the question after this one in the flow as it stands with the new answer.
        const next = lnaFlow(questions, { ...answers, [q.id]: answer });
        const at = next.findIndex((x) => x.id === q.id);
        if (at < next.length - 1) setIndex(at + 1);
      } catch {
        setError(t('saveFailed'));
      }
    });
  }

  function finish() {
    startFinishing(async () => {
      try {
        await completeLna(attemptId, locale);
        go('/growth/snapshot');
      } catch (e) {
        console.error(e);
        setError(tc('error'));
      }
    });
  }

  return (
    <div className="mx-auto grid max-w-2xl gap-5">
      <div className="flex items-center justify-between text-sm text-muted-foreground">
        <span className="tend-dateline">{area(q.subdomain)}</span>
        <span aria-live="polite" className="tabular-nums">
          {index + 1} / {flow.length}
          {saving && <Loader2 aria-label={t('saving')} className="ml-2 inline size-3.5 animate-spin" />}
        </span>
      </div>
      {/* step dots, not a progress bar */}
      <ol aria-hidden className="flex flex-wrap gap-1">
        {flow.map((x, i) => {
          const done = (x.type === 'confidence' ? answers[x.id]?.confidence : answers[x.id]?.level) != null;
          return <li key={x.id} className={cn('size-1.5 rounded-full', i === index ? 'bg-primary' : done ? 'bg-primary/40' : 'bg-border')} />;
        })}
      </ol>

      <section className="tend-card grid gap-5 p-5 md:p-7" aria-labelledby="q-prompt">
        <h2 id="q-prompt" className="text-lg font-semibold leading-snug md:text-xl">{q.type === 'scenario' ? scenarioPrompt(locale, q.indicator, q.prompt) : t(q.type === 'self' ? 'selfPrompt' : 'confPrompt', { name: area(q.subdomain) })}</h2>

        {q.type === 'scenario' && (
          <div role="radiogroup" aria-labelledby="q-prompt" className="grid gap-2">
            {q.options.map((o) => (
              <button
                key={o.id}
                type="button"
                role="radio"
                aria-checked={value === o.level}
                onClick={() => choose(o.level)}
                className={cn(
                  'flex min-h-14 items-start gap-3 rounded-xl border px-4 py-3 text-left transition-colors duration-150',
                  value === o.level ? 'border-primary bg-primary/5' : 'hover:border-primary/60 hover:bg-muted/50',
                )}
              >
                <span className={cn('mt-0.5 grid size-5 shrink-0 place-items-center rounded-full border-2', value === o.level ? 'border-primary bg-primary text-primary-foreground' : 'border-border')}>
                  {value === o.level && <Check className="size-3" aria-hidden />}
                </span>
                <span>{scenarioOption(locale, q.indicator, o.level, o.text)}</span>
              </button>
            ))}
          </div>
        )}

        {q.type === 'self' && (
          <div className="grid gap-3">
            <LevelStones level={value ?? null} onSelect={choose} />
            <p className="text-sm text-muted-foreground">{t('levelsHint')}</p>
          </div>
        )}

        {q.type === 'confidence' && (
          <div role="radiogroup" aria-labelledby="q-prompt" className="grid gap-2 sm:grid-cols-3">
            {CONFIDENCE.map((c) => (
              <button
                key={c.value}
                type="button"
                role="radio"
                aria-checked={value === c.value}
                onClick={() => choose(c.value)}
                className={cn('min-h-14 rounded-xl border px-4 py-3 text-left font-medium', value === c.value ? 'border-primary bg-primary/5' : 'hover:border-primary/60')}
              >
                {t(`conf${c.value}`)}
              </button>
            ))}
          </div>
        )}
      </section>

      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}

      <div className="flex items-center justify-between gap-3">
        <Button variant="ghost" className="min-h-11" disabled={index === 0} onClick={() => setIndex((i) => i - 1)}>
          <ArrowLeft aria-hidden /> {t('back')}
        </Button>
        {isLast || answered === flow.length ? (
          <Button className="min-h-11" disabled={answered < flow.length || finishing} onClick={finish}>
            {finishing ? <Loader2 className="animate-spin" aria-hidden /> : <Check aria-hidden />} {t('seeSnapshot')}
          </Button>
        ) : (
          <Button variant="outline" className="min-h-11" disabled={value == null} onClick={() => setIndex((i) => i + 1)}>
            {t('next')} <ArrowRight aria-hidden />
          </Button>
        )}
      </div>
      <p className="text-center text-xs text-muted-foreground">{t('savesAsYouGo')}</p>
    </div>
  );
}
