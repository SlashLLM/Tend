'use client';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { createClient } from '@/lib/supabase/client';

/** Microsoft / Google sign-on (PRD M9), shown only when configured (NEXT_PUBLIC_SSO_PROVIDERS). */
export function SsoButtons({ providers, next }: { providers: ('azure' | 'google')[]; next: string }) {
  const t = useTranslations('auth');
  const [busy, setBusy] = useState(false);
  if (!providers.length) return null;
  const go = async (provider: 'azure' | 'google') => {
    setBusy(true);
    const redirectTo = `${window.location.origin}/auth/callback${next ? `?next=${encodeURIComponent(next)}` : ''}`;
    const { error } = await createClient().auth.signInWithOAuth({ provider, options: { redirectTo, scopes: provider === 'azure' ? 'email openid profile' : undefined } });
    if (error) setBusy(false);
  };
  return (
    <div className="grid gap-2 border-t pt-4">
      {providers.map((p) => (
        <Button key={p} type="button" variant="outline" className="min-h-11" disabled={busy} onClick={() => void go(p)}>
          {t(p === 'azure' ? 'ssoMicrosoft' : 'ssoGoogle')}
        </Button>
      ))}
    </div>
  );
}
