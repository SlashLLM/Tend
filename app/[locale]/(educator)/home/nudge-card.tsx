'use client';
import { Sprout } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { answerNudge } from '@/app/actions/coach';
import { useBusy } from '@/lib/use-busy';

/** A gentle "Did you get to try…?" (PRD M5). One tap either way; no guilt, no streaks. */
export function NudgeCard({ id, title }: { id: string; title: string }) {
  const t = useTranslations('nudge');
  const [gone, setGone] = useState(false);
  const [pending, start] = useBusy();
  if (gone) return null;
  const answer = (tried: boolean) =>
    start(async () => {
      try {
        await answerNudge(id, tried);
        setGone(true);
        toast.success(tried ? t('logged') : t('noWorries'));
      } catch {
        toast.error(t('failed'));
      }
    });
  return (
    <section className="tend-card grid gap-3 p-5" aria-labelledby={`nudge-${id}`}>
      <p className="tend-dateline flex items-center gap-1.5"><Sprout className="size-3.5" aria-hidden /> {t('label')}</p>
      <h2 id={`nudge-${id}`} className="font-semibold">{t('question', { title })}</h2>
      <div className="flex flex-wrap gap-2">
        <Button className="min-h-11" disabled={pending} onClick={() => answer(true)}>{t('tried')}</Button>
        <Button variant="outline" className="min-h-11" disabled={pending} onClick={() => answer(false)}>{t('notYet')}</Button>
      </div>
    </section>
  );
}
