'use client';
import { useTranslations } from 'next-intl';
import { clearQueue, pendingTotal } from '@/lib/capture/queue';

/**
 * Sign-out, with a warning when capture items from this device have not uploaded yet. Queued items
 * belong to the person signing out: they are discarded here (and by the service worker at sign-out),
 * so they can never be sent later under the next person's session on a shared device.
 */
export function SignOutForm({ className, children }: { className?: string; children: React.ReactNode }) {
  const t = useTranslations('auth');
  return (
    <form
      action="/auth/signout"
      method="post"
      className={className}
      onSubmit={async (e) => {
        const form = e.currentTarget;
        e.preventDefault();
        const waiting = await pendingTotal().catch(() => 0);
        if (waiting > 0 && !window.confirm(t('signOutPending', { n: waiting }))) return;
        await clearQueue().catch(() => {});
        form.submit(); // a plain submit: does not run this handler again
      }}
    >
      {children}
    </form>
  );
}
