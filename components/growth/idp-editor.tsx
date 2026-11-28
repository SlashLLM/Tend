'use client';
import { CheckCircle2, CircleDashed, Loader2, Plus, Radio, Trash2 } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from '@/i18n/navigation';
import { useCoEdit } from '@/lib/realtime/use-co-edit';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { IndicatorTag } from '@/components/tend/indicator-tag';
import { LevelStones } from '@/components/tend/level-stones';
import { addAction, addGoal, confirmIdp, removeGoal, setGoalLevels } from '@/app/actions/idp';
import { ActionItem } from './action-item';
import type { IdpView } from '@/lib/data/growth';
import type { Level } from '@/lib/levels';

type Props = {
  plan: IdpView;
  viewer: 'educator' | 'leader';
  indicatorOptions: { code: string; name: string }[];
  educatorName: string;
  /** The person editing, for live co-editing presence. */
  me?: { id: string; name: string };
};

/** IDP co-creation (PRD M3.2): educator and leader edit the same draft, then both confirm. */
export function IdpEditor({ plan: fromServer, viewer, indicatorOptions, educatorName, me }: Props) {
  const router = useRouter();
  const locale = useLocale();
  // The editor keeps its own copy of the draft and re-reads it from /api/plans/…/draft after every
  // save (its own or a co-editor's). Re-rendering the page through the router proved unreliable in
  // production — a refresh could stall and every later one queued behind it — so co-editing does
  // not depend on it. A newer copy from the server (a page render) still replaces this one.
  const [plan, setPlan] = useState(fromServer);
  const reloading = useRef(0);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => void (mounted.current = false);
  }, []);
  const reload = useCallback(async () => {
    const mine = ++reloading.current;
    try {
      const res = await fetch(`/api/plans/${fromServer.educator_id}/draft?locale=${locale}`, { cache: 'no-store' });
      if (!res.ok || mine !== reloading.current) return;
      const { draft } = (await res.json()) as { draft: IdpView | null };
      if (draft && draft.id === fromServer.id) setPlan(draft);
      else {
        // Confirmed by both (now the active plan) or replaced: the page itself changes shape.
        router.refresh();
        setTimeout(() => { if (mounted.current && mine === reloading.current) window.location.reload(); }, 4000);
      }
    } catch {
      /* offline: the next save or co-editor change re-reads it */
    }
  }, [fromServer.educator_id, fromServer.id, locale, router]);
  // A page render can arrive late (a save's response is still streaming after the co-editor's next
  // save), so it never overwrites the editor's copy directly: a different plan is taken as is, the
  // same plan is re-read to get its latest state.
  const shownId = useRef(fromServer.id);
  useEffect(() => {
    if (fromServer.id !== shownId.current) {
      shownId.current = fromServer.id;
      setPlan(fromServer);
    } else void reload();
  }, [fromServer, reload]);
  // Plain busy state, not useTransition: the save must not be entangled with the router's own
  // transition, which in production sometimes never commits the update after a server action.
  const [pending, setPending] = useState(false);
  const t = useTranslations('idp');
  const tw = useTranslations('workspace');
  const [newCode, setNewCode] = useState('');
  const [actionText, setActionText] = useState<Record<string, string>>({});
  const editable = plan.status === 'draft';
  const iConfirmed = viewer === 'educator' ? plan.educator_confirmed_at : plan.leader_confirmed_at;

  // Live co-editing (PRD M3): who else has this plan open; their screens refresh after each save.
  const self = useMemo(() => (me ? { id: me.id, name: me.name } : null), [me?.id, me?.name]); // eslint-disable-line react-hooks/exhaustive-deps
  // Someone else saved: re-read the draft.
  const { others, notify } = useCoEdit(plan.id, plan.status === 'draft' ? self : null, reload);

  const run = (fn: () => Promise<unknown>, ok?: string) =>
    void (async () => {
      setPending(true);
      try {
        await fn();
        notify();
        await reload();
        if (ok) toast.success(ok);
      } catch (e) {
        console.error(e);
        toast.error(tw('error'));
      } finally {
        setPending(false);
      }
    })();

  const used = new Set(plan.goals.map((g) => g.indicator.code));

  return (
    <div className="grid gap-4">
      {others.length > 0 && (
        <p role="status" className="flex items-center gap-2 rounded-lg bg-secondary px-3 py-2 text-sm">
          <Radio className="size-4 text-primary" aria-hidden /> {t('coEditing', { names: others.map((o) => o.name).join(', ') })}
        </p>
      )}
      <ol className="grid gap-3">
        {plan.goals.map((g, i) => (
          <li key={g.id} className="tend-card grid gap-4 p-5">
            <div className="flex items-start justify-between gap-3">
              <div className="grid gap-2">
                <p className="tend-dateline">{t('goalN', { n: i + 1 })}</p>
                <IndicatorTag code={g.indicator.code} name={g.indicator.name} className="self-start" />
                {g.tsc && <p className="text-xs text-muted-foreground">{t('skill', { title: g.tsc.title })}</p>}
              </div>
              {editable && (
                <Button variant="ghost" size="icon" className="size-11" aria-label={t('removeGoal', { code: g.indicator.code })} disabled={pending} onClick={() => run(() => removeGoal(g.id))}>
                  <Trash2 aria-hidden />
                </Button>
              )}
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="grid gap-1.5">
                <p className="text-sm font-medium">{t('now')}</p>
                {editable ? (
                  <LevelStones level={g.current_level} onSelect={(l: Level) => run(() => setGoalLevels(g.id, { current_level: l, target_level: Math.max(l, g.target_level) }))} />
                ) : (
                  <LevelStones level={g.current_level} size="sm" />
                )}
              </div>
              <div className="grid gap-1.5">
                <p className="text-sm font-medium">{t('aimFor')}</p>
                {editable ? (
                  <LevelStones level={g.target_level} onSelect={(l: Level) => run(() => setGoalLevels(g.id, { target_level: l }))} />
                ) : (
                  <LevelStones level={g.target_level} size="sm" />
                )}
              </div>
            </div>
            <div className="grid gap-2">
              <p className="text-sm font-medium">{t('actions')}</p>
              {g.actions.length === 0 && <p className="text-sm text-muted-foreground">{t('noActions')}</p>}
              <ul className="grid gap-3">
                {g.actions.map((a) => <ActionItem key={a.id} action={a} canAct={viewer === 'educator'} />)}
              </ul>
              <form
                className="flex gap-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  const text = actionText[g.id]?.trim();
                  if (!text) return;
                  run(async () => {
                    await addAction(g.id, text);
                    setActionText((s) => ({ ...s, [g.id]: '' }));
                  });
                }}
              >
                <Input aria-label={t('newAction', { code: g.indicator.code })} placeholder={t('addAction')} className="min-h-11" value={actionText[g.id] ?? ''} onChange={(e) => setActionText((s) => ({ ...s, [g.id]: e.target.value }))} />
                <Button type="submit" variant="outline" className="min-h-11" disabled={pending}>{t('add')}</Button>
              </form>
            </div>
          </li>
        ))}
      </ol>

      {editable && plan.goals.length < 3 && (
        <div className="tend-card flex flex-col gap-2 p-4 sm:flex-row sm:items-center">
          <label htmlFor="add-goal" className="text-sm font-medium">{t('addGoal')}</label>
          <select id="add-goal" value={newCode} onChange={(e) => setNewCode(e.target.value)} className="min-h-11 flex-1 rounded-md border bg-card px-3 text-sm">
            <option value="">{t('chooseIndicator')}</option>
            {indicatorOptions.filter((o) => !used.has(o.code)).map((o) => (
              <option key={o.code} value={o.code}>{o.code} {o.name}</option>
            ))}
          </select>
          <Button className="min-h-11" variant="outline" disabled={!newCode || pending} onClick={() => run(async () => { await addGoal(plan.id, newCode); setNewCode(''); })}>
            <Plus aria-hidden /> {t('add')}
          </Button>
        </div>
      )}

      {editable && (
        <div className="tend-card flex flex-col gap-3 p-5 sm:flex-row sm:items-center sm:justify-between">
          <div className="grid gap-1 text-sm">
            <ConfirmLine who={educatorName} at={plan.educator_confirmed_at} />
            <ConfirmLine who={t('centreLeader')} at={plan.leader_confirmed_at} />
          </div>
          <Button className="min-h-11" disabled={pending || !!iConfirmed || plan.goals.length === 0} onClick={() => run(() => confirmIdp(plan.id), t('confirmed'))}>
            {pending ? <Loader2 className="animate-spin" aria-hidden /> : <CheckCircle2 aria-hidden />}
            {iConfirmed ? t('youConfirmed') : t('confirm')}
          </Button>
        </div>
      )}
    </div>
  );
}

function ConfirmLine({ who, at }: { who: string; at: string | null }) {
  const t = useTranslations('idp');
  return (
    <p className="flex items-center gap-2">
      {at ? <CheckCircle2 className="size-4 text-success" aria-hidden /> : <CircleDashed className="size-4 text-muted-foreground" aria-hidden />}
      <span>{who}</span>
      <span className="text-muted-foreground">{at ? t('lineConfirmed') : t('lineNotYet')}</span>
    </p>
  );
}
