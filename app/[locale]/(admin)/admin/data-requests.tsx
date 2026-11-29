'use client';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { resolveDataRequest } from '@/app/actions/data-requests';
import { useBusy } from '@/lib/use-busy';

export type OpenRequest = { id: string; who: string; kind: string; body: string | null; created: string };

/** PDPA correction requests waiting for an answer. The person is notified when one is closed. */
export function DataRequests({ items }: { items: OpenRequest[] }) {
  const t = useTranslations('yourData');
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [pending, start] = useBusy();
  if (!items.length) return <p className="text-sm text-muted-foreground">{t('noneOpen')}</p>;
  const act = (id: string, status: 'done' | 'declined') =>
    start(async () => {
      try {
        await resolveDataRequest(id, status, answers[id] ?? '');
        toast.success(t('resolved'));
      } catch {
        toast.error(t('failed'));
      }
    });
  return (
    <ul className="grid gap-4">
      {items.map((r) => (
        <li key={r.id} className="grid gap-2 text-sm">
          <p><span className="font-medium">{r.who}</span> · <span className="text-muted-foreground">{r.created}</span></p>
          <p className="whitespace-pre-wrap">“{r.body}”</p>
          <Textarea aria-label={t('answerFor', { name: r.who })} placeholder={t('answerPlaceholder')} className="min-h-16" maxLength={2000}
            value={answers[r.id] ?? ''} onChange={(e) => setAnswers((a) => ({ ...a, [r.id]: e.target.value }))} />
          <div className="flex flex-wrap gap-2">
            <Button size="sm" className="min-h-11" disabled={pending} onClick={() => act(r.id, 'done')}>{t('markDone')}</Button>
            <Button size="sm" variant="outline" className="min-h-11" disabled={pending} onClick={() => act(r.id, 'declined')}>{t('decline')}</Button>
          </div>
        </li>
      ))}
    </ul>
  );
}
