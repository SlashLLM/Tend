import { ShieldCheck, ShieldOff } from 'lucide-react';
import { getTranslations } from 'next-intl/server';
import { Link } from '@/i18n/navigation';
import { mfaRequiredFor } from '@/lib/auth/mfa';
import type { Membership } from '@/lib/auth/roles';
import { createClient } from '@/lib/supabase/server';
import { TurnOffMfa } from './turn-off-mfa';

/** Two-step sign-in status, with set up / turn off (PRD M9). */
export async function TwoStep({ memberships, back }: { memberships: Membership[]; back: string }) {
  const t = await getTranslations('mfa');
  const { data: aal } = await (await createClient()).auth.mfa.getAuthenticatorAssuranceLevel();
  const on = aal?.nextLevel === 'aal2';
  const required = mfaRequiredFor(memberships);
  return (
    <section className="tend-card mt-6 max-w-xl p-5" aria-labelledby="two-step">
      <h2 id="two-step" className="mb-2 flex items-center gap-2 font-semibold">
        {on ? <ShieldCheck className="size-4 text-success" aria-hidden /> : <ShieldOff className="size-4 text-muted-foreground" aria-hidden />} {t('title')}
      </h2>
      <p className="mb-3 text-sm text-muted-foreground">{on ? t('isOn') : required ? t('requiredHint') : t('isOff')}</p>
      {on ? (
        !required && <TurnOffMfa />
      ) : (
        <Link href={`/mfa/setup?next=${encodeURIComponent(back)}`} className="inline-flex min-h-11 items-center rounded-md border px-4 text-sm font-medium hover:border-primary">{t('setUp')}</Link>
      )}
    </section>
  );
}
