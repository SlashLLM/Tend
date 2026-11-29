'use client';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { toast } from 'sonner';
import { Switch } from '@/components/ui/switch';
import { saveClassConsent, saveCentreSettings, saveMentorRule } from '@/app/actions/centre';
import { useBusy } from '@/lib/use-busy';

function Row({ label, hint, checked, disabled, onChange }: { label: string; hint?: string; checked: boolean; disabled?: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="flex items-start gap-3">
      <Switch checked={checked} disabled={disabled} onCheckedChange={onChange} aria-label={label} className="mt-1" />
      <span>
        <span className="font-medium">{label}</span>
        {hint && <><br /><span className="text-sm text-muted-foreground">{hint}</span></>}
      </span>
    </label>
  );
}

/** Centre options (PRD M4 TRUE lens; §11 delete media immediately if the centre chooses). */
export function CentreOptions({ trueLens, deleteMediaOnApproval }: { trueLens: boolean; deleteMediaOnApproval: boolean }) {
  const t = useTranslations('centreSettings');
  const [v, setV] = useState({ trueLens, deleteMediaOnApproval });
  const [pending, start] = useBusy();
  const save = (next: typeof v) =>
    start(async () => {
      try {
        await saveCentreSettings(next);
        setV(next);
        toast.success(t('saved'));
      } catch {
        toast.error(t('failed'));
      }
    });
  return (
    <div className="grid gap-4">
      <Row label={t('trueLens')} hint={t('trueLensHint')} checked={v.trueLens} disabled={pending} onChange={(x) => save({ ...v, trueLens: x })} />
      <Row label={t('deleteNow')} hint={t('deleteNowHint')} checked={v.deleteMediaOnApproval} disabled={pending} onChange={(x) => save({ ...v, deleteMediaOnApproval: x })} />
    </div>
  );
}

export type ClassConsent = { id: string; name: string; level: string; media: boolean; ambient: boolean };

/** Parental consent on file, per class: photos/video, and ambient classroom audio (PRD M4, §11). */
export function ClassConsents({ classes }: { classes: ClassConsent[] }) {
  const t = useTranslations('centreSettings');
  const [rows, setRows] = useState(classes);
  const [pending, start] = useBusy();
  const save = (c: ClassConsent) =>
    start(async () => {
      try {
        await saveClassConsent(c.id, c.media, c.ambient);
        setRows((rs) => rs.map((r) => (r.id === c.id ? c : r)));
        toast.success(t('saved'));
      } catch {
        toast.error(t('failed'));
      }
    });
  return (
    <div className="grid gap-1">
      <p className="mb-2 text-sm text-muted-foreground">{t('consentHint')}</p>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="text-left text-muted-foreground">
            <tr className="border-b"><th scope="col" className="py-2 pr-3 font-medium">{t('class')}</th><th scope="col" className="px-3 py-2 font-medium">{t('media')}</th><th scope="col" className="px-3 py-2 font-medium">{t('ambient')}</th></tr>
          </thead>
          <tbody>
            {rows.map((c) => (
              <tr key={c.id} className="border-b last:border-0">
                <th scope="row" className="py-2 pr-3 text-left font-medium">{c.name} <span className="font-normal text-muted-foreground">({c.level})</span></th>
                <td className="px-3 py-2"><Switch checked={c.media} disabled={pending} aria-label={t('mediaFor', { name: c.name })} onCheckedChange={(x) => save({ ...c, media: x })} /></td>
                <td className="px-3 py-2"><Switch checked={c.ambient} disabled={pending} aria-label={t('ambientFor', { name: c.name })} onCheckedChange={(x) => save({ ...c, ambient: x })} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/** Mentor rules (PRD M4): which educators each mentor may observe. Their drafts still need a leader's approval. */
export function MentorRules({ mentors, educators }: { mentors: { id: string; name: string; allowed: string[] }[]; educators: { id: string; name: string }[] }) {
  const t = useTranslations('centreSettings');
  const [state, setState] = useState(Object.fromEntries(mentors.map((m) => [m.id, new Set(m.allowed)])));
  const [pending, start] = useBusy();
  if (!mentors.length) return <p className="text-sm text-muted-foreground">{t('noMentors')}</p>;
  const toggle = (mentorId: string, educatorId: string, on: boolean) => {
    const before = state[mentorId];
    const next = new Set(before);
    if (on) next.add(educatorId);
    else next.delete(educatorId);
    setState((s) => ({ ...s, [mentorId]: next })); // shows at once; undone if saving fails
    start(async () => {
      try {
        await saveMentorRule(mentorId, [...next]);
        toast.success(t('saved'));
      } catch {
        setState((s) => ({ ...s, [mentorId]: before }));
        toast.error(t('failed'));
      }
    });
  };
  return (
    <div className="grid gap-5">
      <p className="text-sm text-muted-foreground">{t('mentorHint')}</p>
      {mentors.map((m) => (
        <fieldset key={m.id} className="grid gap-2">
          <legend className="mb-1 font-medium">{t('mentorMay', { name: m.name })}</legend>
          <div className="grid gap-1.5 sm:grid-cols-2">
            {educators.map((e) => (
              <label key={e.id} className="flex min-h-11 items-center gap-2 text-sm">
                <input type="checkbox" className="size-5 accent-primary" disabled={pending} checked={state[m.id]?.has(e.id) ?? false} onChange={(ev) => toggle(m.id, e.id, ev.target.checked)} />
                {e.name}
              </label>
            ))}
          </div>
        </fieldset>
      ))}
    </div>
  );
}
