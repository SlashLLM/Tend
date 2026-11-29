'use client';
import { Loader2, Lock } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { submitReflection } from '@/app/actions/feedback';
import { VoiceInput } from '@/components/voice/voice-input';
import { useBusy } from '@/lib/use-busy';

/** Reflect FIRST (PRD M4.16): the notes unlock only after the educator's own reflection. */
export function ReflectFirst({ obsId, reviewer, voice = false }: { obsId: string; reviewer: string; voice?: boolean }) {
  const [text, setText] = useState('');
  const [pending, start] = useBusy({ reloadIfStillHereMs: 2500 });
  const t = useTranslations('reflectFirst');
  const tc = useTranslations('common');
  return (
    <section className="tend-card grid gap-4 p-6" aria-labelledby="reflect-h">
      <p className="flex items-center gap-2 text-sm text-muted-foreground"><Lock className="size-4" aria-hidden /> {t('ready', { name: reviewer })}</p>
      <h2 id="reflect-h" className="text-xl font-semibold">{t('title')}</h2>
      <p className="text-muted-foreground">{t('hint')}</p>
      <Textarea aria-label={t('label')} value={text} onChange={(e) => setText(e.target.value)} placeholder={t('placeholder')} className="min-h-28" maxLength={2000} />
      {/* PRD hero journey step 6: "she records a 30-second reflection" */}
      {voice && <VoiceInput maxSeconds={30} disabled={pending} onText={(said) => setText((cur) => (cur.trim() ? `${cur.trim()} ${said}` : said).slice(0, 2000))} />}
      <Button
        className="min-h-11 justify-self-start"
        disabled={pending || text.trim().length < 3}
        onClick={() =>
          start(async () => {
            try {
              await submitReflection(obsId, text);
            } catch (e) {
              console.error(e);
              toast.error(tc('couldNotSave'));
              throw e; // not a success: no reload, the text stays in the box
            }
          })
        }
      >
        {pending && <Loader2 className="animate-spin" aria-hidden />} {t('submit')}
      </Button>
    </section>
  );
}
