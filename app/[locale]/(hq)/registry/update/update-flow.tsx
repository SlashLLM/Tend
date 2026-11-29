'use client';
import { AlertTriangle, FileUp, Loader2 } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { activateFrameworkUpdate, previewFrameworkUpdate, sampleFrameworkUpdate, type FrameworkPreview } from '@/app/actions/framework';
import { useNavigateAfterAction } from '@/lib/use-navigate-after-action';
import { useBusy } from '@/lib/use-busy';

/** Upload → compare → re-map → activate (PRD M8, §6 "Framework update"). */
export function UpdateFlow({ frameworks }: { frameworks: { code: string; name: string }[] }) {
  const t = useTranslations('frameworkUpdate');
  const [raw, setRaw] = useState('');
  const [preview, setPreview] = useState<FrameworkPreview | null>(null);
  const [mapping, setMapping] = useState<Record<string, string | null>>({});
  const [ack, setAck] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useBusy();
  const { go } = useNavigateAfterAction(pending);

  const run = (fn: () => Promise<void>) =>
    start(async () => {
      setError(null);
      try {
        await fn();
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e));
      }
    });

  const compare = (text = raw) =>
    run(async () => {
      const p = await previewFrameworkUpdate(text);
      setPreview(p);
      setMapping(p.diff.mapping);
      setAck(false);
    });

  const removed = preview?.diff.changes.filter((c) => c.kind === 'removed') ?? [];
  const label = (k: string) => t(`kind.${k}`);

  return (
    <div className="grid gap-6">
      <section className="tend-card grid gap-3 p-5" aria-labelledby="upload-h">
        <h2 id="upload-h" className="font-semibold">{t('step1')}</h2>
        <p className="text-sm text-muted-foreground">{t('formatHint')}</p>
        <div className="flex flex-wrap items-center gap-2">
          <label className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-md border px-4 text-sm font-medium hover:border-primary">
            <FileUp className="size-4" aria-hidden /> {t('chooseFile')}
            <input type="file" accept="application/json,.json" className="sr-only" onChange={async (e) => {
              const f = e.target.files?.[0];
              if (f) setRaw(await f.text());
            }} />
          </label>
          {frameworks.map((f) => (
            <Button key={f.code} type="button" variant="ghost" className="min-h-11" disabled={pending}
              onClick={() => run(async () => { const s = await sampleFrameworkUpdate(f.code); setRaw(s); const p = await previewFrameworkUpdate(s); setPreview(p); setMapping(p.diff.mapping); setAck(false); })}>
              {t('sample', { name: f.name })}
            </Button>
          ))}
        </div>
        <Textarea aria-label={t('jsonLabel')} value={raw} onChange={(e) => setRaw(e.target.value)} className="min-h-32 font-mono text-xs" placeholder='{"framework": "QTT", "version": "2027.1", "indicators": [ … ]}' />
        <Button className="min-h-11 justify-self-start" disabled={pending || !raw.trim()} onClick={() => compare()}>
          {pending && <Loader2 className="animate-spin" aria-hidden />} {t('compare')}
        </Button>
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      </section>

      {preview && (
        <>
          <section className="tend-card grid gap-3 p-5" aria-labelledby="diff-h">
            <h2 id="diff-h" className="font-semibold">{t('step2', { name: preview.frameworkName, from: preview.fromVersion, to: preview.toVersion })}</h2>
            <p className="text-sm text-muted-foreground">{t('unchanged', { n: preview.diff.unchanged })}</p>
            {preview.diff.changes.length === 0 ? <p className="text-sm">{t('noChanges')}</p> : (
              <ul className="grid gap-1.5 text-sm">
                {preview.diff.changes.map((c, i) => (
                  <li key={i}>
                    <span className="mr-2 rounded-full bg-muted px-2 py-0.5 text-xs">{label(c.kind)}</span>
                    <span className="tabular-nums">{c.code}</span>{' '}
                    {c.kind === 'renamed' ? t('renamedLine', { from: c.from, to: c.to }) : c.kind === 'moved' ? t('movedLine', { from: c.from, to: c.to }) : c.name}
                    {(preview.counts[c.code]?.tags ?? 0) > 0 && c.kind === 'removed' && <span className="text-muted-foreground"> · {t('usedBy', { tags: preview.counts[c.code].tags, goals: preview.counts[c.code].goals })}</span>}
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="tend-card grid gap-3 p-5" aria-labelledby="map-h">
            <h2 id="map-h" className="font-semibold">{t('step3')}</h2>
            <p className="text-sm text-muted-foreground">{t('mapHint')}</p>
            {removed.length === 0 ? <p className="text-sm">{t('nothingToMap')}</p> : (
              <ul className="grid gap-2">
                {removed.map((c) => (
                  <li key={c.code} className="grid gap-1 text-sm sm:grid-cols-[1fr_auto] sm:items-center">
                    <label htmlFor={`map-${c.code}`}><span className="tabular-nums">{c.code}</span> {c.name}</label>
                    <select id={`map-${c.code}`} className="min-h-11 rounded-md border bg-card px-2" value={mapping[c.code] ?? ''}
                      onChange={(e) => setMapping((m) => ({ ...m, [c.code]: e.target.value || null }))}>
                      <option value="">{t('keepOld')}</option>
                      {preview.newCodes.map((n) => <option key={n.code} value={n.code}>{n.code} {n.name}</option>)}
                    </select>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="tend-card grid gap-3 p-5" aria-labelledby="go-h">
            <h2 id="go-h" className="font-semibold">{t('step4')}</h2>
            <p className="text-sm">{t('impact', { goals: preview.impact.goals, tags: preview.impact.tags, courses: preview.impact.courses })}</p>
            <p className="text-sm text-muted-foreground">{t('keepsVersion')}</p>
            {preview.shared && (
              <p className="flex items-start gap-2 rounded-md bg-amber/10 p-3 text-sm"><AlertTriangle className="mt-0.5 size-4 shrink-0 text-amber" aria-hidden /> {t('sharedWarning')}</p>
            )}
            <label className="flex min-h-11 items-start gap-3 text-sm">
              <input type="checkbox" className="mt-1 size-5 accent-primary" checked={ack} onChange={(e) => setAck(e.target.checked)} />
              <span>{t('ack', { to: preview.toVersion })}</span>
            </label>
            <Button className="min-h-11 justify-self-start" disabled={!ack || pending}
              onClick={() => run(async () => {
                const r = await activateFrameworkUpdate(raw, mapping);
                toast.success(t('activated', { to: preview.toVersion, goals: r.impact.goals }));
                setPreview(null);
                setRaw('');
                go('/registry');
              })}>
              {pending && <Loader2 className="animate-spin" aria-hidden />} {t('activate', { to: preview.toVersion })}
            </Button>
          </section>
        </>
      )}
    </div>
  );
}
