'use client';
import { Download, Loader2 } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { requestCorrection } from '@/app/actions/data-requests';
import { useBusy } from '@/lib/use-busy';

/** PDPA access + correction (PRD §11): download everything now; ask for a correction. */
export function YourData() {
  const t = useTranslations('yourData');
  const [text, setText] = useState('');
  const [pending, start] = useBusy();
  return (
    <div className="grid gap-4">
      <div className="grid gap-2">
        <p className="text-sm text-muted-foreground">{t('exportHint')}</p>
        <Button asChild variant="outline" className="min-h-11 justify-self-start">
          <a href="/api/me/export" download><Download aria-hidden /> {t('download')}</a>
        </Button>
      </div>
      <form
        className="grid gap-2 border-t pt-4"
        onSubmit={(e) => {
          e.preventDefault();
          start(async () => {
            try {
              await requestCorrection(text);
              setText('');
              toast.success(t('sent'));
            } catch {
              toast.error(t('failed'));
            }
          });
        }}
      >
        <label htmlFor="correction" className="font-medium">{t('correctionLabel')}</label>
        <p className="text-sm text-muted-foreground">{t('correctionHint')}</p>
        <Textarea id="correction" value={text} onChange={(e) => setText(e.target.value)} maxLength={2000} className="min-h-20" />
        <Button type="submit" className="min-h-11 justify-self-start" disabled={pending || text.trim().length < 5}>
          {pending && <Loader2 className="animate-spin" aria-hidden />} {t('send')}
        </Button>
      </form>
    </div>
  );
}
