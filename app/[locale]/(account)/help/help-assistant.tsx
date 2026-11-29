'use client';
import { ArrowRight, Compass, Loader2, Search } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { askHelp, type HelpAnswer } from '@/app/actions/help';
import { launchTour } from '@/components/shell/role-tour';
import { Link } from '@/i18n/navigation';
import { useBusy } from '@/lib/use-busy';

/** Help assistant (PRD M1): ask in plain words; answers come only from the user guide, with links. */
export function HelpAssistant({ suggestions }: { suggestions: string[] }) {
  const t = useTranslations('help');
  const locale = useLocale();
  const [q, setQ] = useState('');
  const [res, setRes] = useState<HelpAnswer | null>(null);
  const [pending, start] = useBusy();
  const ask = (question: string) =>
    start(async () => {
      setQ(question);
      try {
        setRes(await askHelp(question, locale));
      } catch {
        setRes({ answer: null, sections: [] });
      }
    });
  return (
    <div className="grid gap-5">
      <form className="flex gap-2" role="search" onSubmit={(e) => { e.preventDefault(); if (q.trim().length >= 2) ask(q); }}>
        <Input aria-label={t('askLabel')} placeholder={t('placeholder')} value={q} onChange={(e) => setQ(e.target.value)} className="min-h-12" maxLength={300} />
        <Button type="submit" className="min-h-12" disabled={pending || q.trim().length < 2}>
          {pending ? <Loader2 className="animate-spin" aria-hidden /> : <Search aria-hidden />} {t('ask')}
        </Button>
      </form>
      {!res && (
        <div className="flex flex-wrap gap-2">
          {suggestions.map((s) => (
            <button key={s} type="button" onClick={() => ask(s)} className="min-h-11 rounded-full border px-3 text-sm hover:border-primary">{s}</button>
          ))}
        </div>
      )}
      <div aria-live="polite" className="grid gap-4">
        {res && res.sections.length === 0 && <p className="tend-card p-5 text-sm text-muted-foreground">{t('notFound')}</p>}
        {res?.answer && <p className="tend-card p-5">{res.answer}</p>}
        {res && res.sections.length > 0 && (
          <section aria-label={t('fromGuide')} className="grid gap-3">
            <p className="tend-dateline">{t('fromGuide')}</p>
            {res.sections.map((s) => (
              <article key={s.id} className="tend-card grid gap-2 p-5">
                <h2 className="font-semibold">{s.title}</h2>
                <p className="text-sm">{s.body}</p>
                {s.link && (
                  <Link href={s.link} className="inline-flex min-h-11 items-center gap-1 justify-self-start text-sm text-primary underline-offset-4 hover:underline">
                    {t('go')} <ArrowRight className="size-4" aria-hidden />
                  </Link>
                )}
              </article>
            ))}
          </section>
        )}
      </div>
      <Button type="button" variant="outline" className="min-h-11 justify-self-start" onClick={launchTour}>
        <Compass aria-hidden /> {t('tour')}
      </Button>
    </div>
  );
}
