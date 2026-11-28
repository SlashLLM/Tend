'use client';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { toast } from 'sonner';
import { Switch } from '@/components/ui/switch';
import { setSummaryShared } from '@/app/actions/summary';
import { useBusy } from '@/lib/use-busy';

export function ShareToggle({ shared }: { shared: boolean }) {
  const t = useTranslations('summary');
  const [on, setOn] = useState(shared);
  const [pending, start] = useBusy();
  return (
    <label className="flex items-start gap-3">
      <Switch
        checked={on}
        disabled={pending}
        aria-label={t('shareLabel')}
        className="mt-1"
        onCheckedChange={(v) =>
          start(async () => {
            try {
              await setSummaryShared(v);
              setOn(v);
              toast.success(v ? t('nowShared') : t('nowPrivate'));
            } catch {
              toast.error(t('shareFailed'));
            }
          })
        }
      />
      <span>
        <span className="font-medium">{t('shareLabel')}</span>
        <br />
        <span className="text-sm text-muted-foreground">{t('shareHint')}</span>
      </span>
    </label>
  );
}
