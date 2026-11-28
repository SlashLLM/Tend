'use client';
import { Loader2, ShieldCheck } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { createClient } from '@/lib/supabase/client';

const cleanCode = (s: string) => s.replace(/\D/g, '').slice(0, 6);

/** Step-up after sign-in: the 6-digit code from the authenticator app (PRD M9 MFA). */
export function MfaVerify({ next }: { next: string }) {
  const t = useTranslations('mfa');
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const supabase = createClient();
    const { data: factors } = await supabase.auth.mfa.listFactors();
    const factor = factors?.totp.find((f) => f.status === 'verified');
    if (!factor) {
      setBusy(false);
      setError(t('noFactor'));
      return;
    }
    const { error: err } = await supabase.auth.mfa.challengeAndVerify({ factorId: factor.id, code });
    if (err) {
      setBusy(false);
      setCode('');
      setError(t('wrongCode'));
      return;
    }
    window.location.assign(next);
  }
  return (
    <form onSubmit={submit} className="grid gap-4">
      <label htmlFor="mfa-code" className="font-medium">{t('codeLabel')}</label>
      <Input id="mfa-code" inputMode="numeric" autoComplete="one-time-code" autoFocus value={code} onChange={(e) => setCode(cleanCode(e.target.value))} className="min-h-12 text-center font-mono text-2xl tracking-[0.4em]" aria-describedby={error ? 'mfa-err' : undefined} />
      {error && <p id="mfa-err" role="alert" className="text-sm text-destructive">{error}</p>}
      <Button type="submit" className="min-h-11" disabled={busy || code.length !== 6}>{busy && <Loader2 className="animate-spin" aria-hidden />} {t('verify')}</Button>
    </form>
  );
}

/** Set up an authenticator app: scan the QR code (or type the key), then confirm with a code. */
export function MfaSetup({ next, required }: { next: string; required: boolean }) {
  const t = useTranslations('mfa');
  const [enrol, setEnrol] = useState<{ id: string; qr: string; secret: string } | null>(null);
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const started = useRef(false);

  useEffect(() => {
    // Enrol exactly once (React may run effects twice in development).
    if (started.current) return;
    started.current = true;
    (async () => {
      const supabase = createClient();
      // Clear any half-finished enrolment first, so retries don't pile up unverified factors.
      const { data: existing } = await supabase.auth.mfa.listFactors();
      for (const f of existing?.all ?? []) if (f.status !== 'verified') await supabase.auth.mfa.unenroll({ factorId: f.id });
      // Names must be unique per user: include the time.
      const { data, error: err } = await supabase.auth.mfa.enroll({ factorType: 'totp', friendlyName: `Tend ${new Date().toISOString()}` });
      if (err || !data) setError(t('enrolFailed'));
      else setEnrol({ id: data.id, qr: data.totp.qr_code, secret: data.totp.secret });
    })();
  }, [t]);

  async function confirm(e: React.FormEvent) {
    e.preventDefault();
    if (!enrol) return;
    setBusy(true);
    setError(null);
    const { error: err } = await createClient().auth.mfa.challengeAndVerify({ factorId: enrol.id, code });
    if (err) {
      setBusy(false);
      setCode('');
      setError(t('wrongCode'));
      return;
    }
    window.location.assign(next);
  }

  return (
    <div className="grid gap-4">
      <p className="text-sm text-muted-foreground">{required ? t('requiredHint') : t('setupHint')}</p>
      {!enrol && !error && <p className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="size-4 animate-spin" aria-hidden /> {t('preparing')}</p>}
      {enrol && (
        <>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={enrol.qr} alt={t('qrAlt')} width={192} height={192} className="justify-self-center rounded-lg bg-white p-2" />
          <p className="text-sm">{t('orType')}</p>
          <code aria-label={t('secretLabel')} className="select-all break-all rounded bg-muted px-3 py-2 text-center font-mono text-sm">{enrol.secret}</code>
          <form onSubmit={confirm} className="grid gap-3">
            <label htmlFor="mfa-code" className="font-medium">{t('codeLabel')}</label>
            <Input id="mfa-code" inputMode="numeric" autoComplete="one-time-code" value={code} onChange={(e) => setCode(cleanCode(e.target.value))} className="min-h-12 text-center font-mono text-2xl tracking-[0.4em]" />
            <Button type="submit" className="min-h-11" disabled={busy || code.length !== 6}>{busy ? <Loader2 className="animate-spin" aria-hidden /> : <ShieldCheck aria-hidden />} {t('turnOn')}</Button>
          </form>
        </>
      )}
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    </div>
  );
}
