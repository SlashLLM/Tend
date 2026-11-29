'use client';
import { useTranslations } from 'next-intl';

import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { turnOffMfa } from '@/app/actions/mfa';
import { useBusy } from '@/lib/use-busy';

export function TurnOffMfa() {
  const t = useTranslations('mfa');
  const [pending, start] = useBusy();
  return (
    <Button variant="outline" className="min-h-11" disabled={pending}
      onClick={() => start(async () => {
        try {
          await turnOffMfa();
          toast.success(t('turnedOff'));
        } catch {
          toast.error(t('turnOffFailed'));
        }
      })}>
      {t('turnOff')}
    </Button>
  );
}
