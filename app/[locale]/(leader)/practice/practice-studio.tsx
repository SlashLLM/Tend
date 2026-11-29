'use client';
import { Info, Loader2, Play, RotateCcw, Star } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { runPractice, type PracticeResult } from '@/app/actions/practice';
import { DEMO_DICTATION } from '@/lib/pipeline/demo-script';
import { formatMs } from '@/lib/levels';
import { cn } from '@/lib/utils';
import { useBusy } from '@/lib/use-busy';

type Note = { t: number; text?: string; moment?: boolean };

/**
 * Practice Studio (PRD M1): the whole observation loop on a made-up story time — capture, AI draft,
 * evidence and tags, Tone Guard — with tips along the way. Nothing is saved.
 */
export function PracticeStudio() {
  const t = useTranslations('practice');
  const [notes, setNotes] = useState<Note[]>([]);
  const [text, setText] = useState('');
  const [result, setResult] = useState<PracticeResult | null>(null);
  const [error, setError] = useState(false);
  const [pending, start] = useBusy();
  const clock = () => (notes.at(-1)?.t ?? 0) + 15_000;

  const playSample = () => setNotes(DEMO_DICTATION.flatMap((d) => [{ t: d.t, text: d.text }, ...(d.moment ? [{ t: d.t + 1_500, moment: true }] : [])]));
  const end = () =>
    start(async () => {
      setError(false);
      try {
        setResult(await runPractice(notes));
      } catch {
        setError(true);
      }
    });

  if (result) {
    return (
      <div className="grid gap-6">
        <p className="flex items-start gap-2 rounded-lg bg-secondary p-4 text-sm"><Info className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden /> {t('reviewTip', { n: result.redacted })}</p>
        <div className="grid gap-6 lg:grid-cols-2">
          <section aria-labelledby="pr-ev" className="grid content-start gap-3">
            <h2 id="pr-ev" className="font-semibold">{t('evidence', { n: result.units.length })}</h2>
            <ol className="grid gap-3">
              {result.units.map((u, i) => (
                <li key={u.id} className="tend-card grid gap-2 p-4 text-sm">
                  <span className="text-xs tabular-nums text-muted-foreground">#{i + 1} · {formatMs(u.start_ms)}{u.starred ? ' · ★' : ''}</span>
                  <p>{u.text}</p>
                  <ul className="flex flex-wrap gap-1.5">
                    {result.tags.filter((x) => x.unitId === u.id).map((x, k) => (
                      <li key={k} className={cn('rounded-full border px-2 py-0.5 text-xs', x.confidence < 0.55 && 'border-dashed text-muted-foreground')}>
                        {x.code} {x.name} · L{x.level} · {x.valence === 'glow' ? t('glow') : t('grow')} · {Math.round(x.confidence * 100)}%
                      </li>
                    ))}
                  </ul>
                </li>
              ))}
            </ol>
            <p className="text-xs text-muted-foreground">{t('tagTip')}</p>
          </section>
          <section aria-labelledby="pr-draft" className="grid content-start gap-3">
            <h2 id="pr-draft" className="font-semibold">{t('draft')}</h2>
            {(['glows', 'grows'] as const).map((k) => (
              <div key={k} className="tend-card grid gap-2 p-4 text-sm">
                <p className="font-medium">{t(k)}</p>
                {result.narrative[k].map((s, i) => <p key={i}>{s.text} <span className="text-xs text-muted-foreground">{s.evidence.map((n) => `#${n}`).join(' ')}</span></p>)}
              </div>
            ))}
            <div className="tend-card grid gap-2 p-4 text-sm">
              <p className="font-medium">{t('next')}</p>
              <p>{result.narrative.next.text} <span className="text-xs text-muted-foreground">{result.narrative.next.evidence.map((n) => `#${n}`).join(' ')}</span></p>
            </div>
            {result.cards.length > 0 && (
              <div className="tend-card grid gap-1 p-4 text-sm">
                <p className="font-medium">{t('cards')}</p>
                {result.cards.map((c) => <p key={c.title}><span className="font-medium">{c.title}:</span> {c.tryTomorrow}</p>)}
              </div>
            )}
            <p className="text-xs text-muted-foreground">{t('citeTip')} {result.toneFixes > 0 ? t('toneTip', { n: result.toneFixes }) : ''} {result.mode === 'offline' ? t('offline') : ''}</p>
            <p className="rounded-lg border border-dashed p-4 text-sm">{t('approveTip')}</p>
          </section>
        </div>
        <Button variant="outline" className="min-h-11 justify-self-start" onClick={() => { setResult(null); setNotes([]); }}><RotateCcw aria-hidden /> {t('again')}</Button>
      </div>
    );
  }

  return (
    <div className="grid gap-5">
      <p className="flex items-start gap-2 rounded-lg bg-secondary p-4 text-sm"><Info className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden /> {t('captureTip')}</p>
      <div className="flex flex-wrap gap-2">
        <Button className="min-h-11" onClick={playSample} disabled={pending}><Play aria-hidden /> {t('playSample')}</Button>
        <Button variant="outline" className="min-h-11" disabled={pending || !notes.length} onClick={() => setNotes((n) => [...n, { t: clock(), moment: true }])}><Star aria-hidden /> {t('moment')}</Button>
      </div>
      <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); if (text.trim()) { setNotes((n) => [...n, { t: clock(), text: text.trim() }]); setText(''); } }}>
        <Input aria-label={t('noteLabel')} placeholder={t('notePlaceholder')} value={text} onChange={(e) => setText(e.target.value)} className="min-h-12" maxLength={600} />
        <Button type="submit" variant="outline" className="min-h-12">{t('add')}</Button>
      </form>
      <section aria-label={t('transcript')} className="tend-card min-h-40 p-4">
        {notes.length === 0 ? <p className="text-sm text-muted-foreground">{t('empty')}</p> : (
          <ol aria-live="polite" className="grid gap-2 text-sm">
            {notes.map((n, i) => (
              <li key={i} className={cn('flex gap-3', n.moment && 'font-medium text-amber')}>
                <span className="w-12 shrink-0 font-mono text-xs tabular-nums text-muted-foreground">{formatMs(n.t)}</span>
                <span>{n.moment ? t('momentLine') : n.text}</span>
              </li>
            ))}
          </ol>
        )}
      </section>
      {error && <p role="alert" className="text-sm text-destructive">{t('failed')}</p>}
      <Button className="min-h-12 justify-self-start" disabled={pending || !notes.some((n) => n.text)} onClick={end}>
        {pending && <Loader2 className="animate-spin" aria-hidden />} {t('end')}
      </Button>
    </div>
  );
}
