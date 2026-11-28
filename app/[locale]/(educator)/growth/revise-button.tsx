'use client';
import { PenLine } from 'lucide-react';
import { useTranslations } from 'next-intl';

import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { reviseIdp } from '@/app/actions/idp';
import { useBusy } from '@/lib/use-busy';

export function ReviseButton({ idpId }: { idpId: string }) {
  const [pending, start] = useBusy({ reloadIfStillHereMs: 2500 });
  const t = useTranslations('growth');
  return (
    <Button
      variant="outline"
      size="sm"
      className="min-h-11"
      disabled={pending}
      onClick={() =>
        start(async () => {
          try {
            await reviseIdp(idpId);
          } catch (e) {
            console.error(e);
            toast.error(t('reviseFailed'));
            throw e; // not a success: no reload
          }
        })
      }
    >
      <PenLine aria-hidden /> {t('revise')}
    </Button>
  );
}
