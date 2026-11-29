'use client';
import { HandHelping, Loader2 } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useNavigateAfterAction } from '@/lib/use-navigate-after-action';
import { resolveObservationRequest, scheduleObservation } from '@/app/actions/observation';
import { useBusy } from '@/lib/use-busy';

/** Local datetime-input value → ISO with the Singapore offset. */
export function sgtToIso(local: string) {
  return new Date(`${local}:00+08:00`).toISOString();
}

export type OpenRequest = { id: string; educatorId: string; educatorName: string; note: string | null };

export function ScheduleForm({ educators, classes, request }: { educators: { id: string; name: string }[]; classes: { id: string; name: string }[]; request?: OpenRequest | null }) {
  const t = useTranslations('schedule');
  const [pending, start] = useBusy();
  const { go } = useNavigateAfterAction(pending);
  const [educatorId, setEducatorId] = useState(request?.educatorId ?? '');
  const [classId, setClassId] = useState('');
  const [when, setWhen] = useState('');
  const [title, setTitle] = useState(() => t('defaultTitle'));
  const [duration, setDuration] = useState(20);

  return (
    <form
      className="tend-card grid gap-4 p-5"
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          try {
            await scheduleObservation({ educatorId, when: sgtToIso(when), durationMin: duration, title, classId: classId || null, requestId: request?.id ?? null });
            toast.success(request ? t('scheduledFor', { name: request.educatorName }) : t('scheduled'));
            setEducatorId('');
            setWhen('');
            if (request) go('/observe', { replace: true });
          } catch (err) {
            console.error(err);
            toast.error(t('failed'));
          }
        });
      }}
    >
      {request && (
        <div role="note" className="grid gap-2 rounded-lg border border-amber/40 bg-amber/10 p-3 text-sm">
          <p className="flex items-center gap-1.5 font-medium"><HandHelping className="size-4 text-amber" aria-hidden /> {t('askedToBeObserved', { name: request.educatorName })}</p>
          {request.note && <p className="text-muted-foreground">“{request.note}”</p>}
          <div>
            <Button
              type="button" variant="ghost" size="sm" className="min-h-11" disabled={pending}
              onClick={() => start(async () => {
                try {
                  await resolveObservationRequest(request.id, 'decline');
                  toast.success(t('declined', { name: request.educatorName }));
                  go('/observe', { replace: true });
                } catch (err) {
                  console.error(err);
                  toast.error(t('declineFailed'));
                }
              })}
            >
              {t('decline')}
            </Button>
          </div>
        </div>
      )}
      <div className="grid gap-1.5">
        <Label htmlFor="educator">{t('educator')}</Label>
        <select id="educator" required value={educatorId} disabled={!!request} onChange={(e) => setEducatorId(e.target.value)} className="min-h-11 rounded-md border bg-card px-3 disabled:opacity-70">
          <option value="">{t('choose')}</option>
          {educators.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor="class">{t('class')}</Label>
        <select id="class" value={classId} onChange={(e) => setClassId(e.target.value)} className="min-h-11 rounded-md border bg-card px-3">
          <option value="">—</option>
          {classes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor="title">{t('activity')}</Label>
        <Input id="title" required value={title} onChange={(e) => setTitle(e.target.value)} className="min-h-11" />
      </div>
      <div className="grid grid-cols-[1fr_auto] gap-3">
        <div className="grid gap-1.5">
          <Label htmlFor="when">{t('when')}</Label>
          <Input id="when" type="datetime-local" required value={when} onChange={(e) => setWhen(e.target.value)} className="min-h-11" />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="duration">{t('minutes')}</Label>
          <Input id="duration" type="number" min={5} max={90} value={duration} onChange={(e) => setDuration(Number(e.target.value))} className="min-h-11 w-24" />
        </div>
      </div>
      <Button type="submit" className="min-h-11" disabled={pending || !educatorId || !when}>
        {pending && <Loader2 className="animate-spin" aria-hidden />} {t('submit')}
      </Button>
    </form>
  );
}
