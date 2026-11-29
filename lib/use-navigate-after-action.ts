'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from '@/i18n/navigation';

/**
 * Navigate after a server action that revalidates.
 *
 * Calling `router.push` inside the same transition as such an action races the refresh the action
 * itself triggers: Next sometimes fetches the target twice with different router states and commits
 * neither, so the page never moves and its button spins forever (seen in production builds on
 * "See my Growth Snapshot"). Instead, queue the destination with `go()` and the navigation runs once
 * the action's transition (`pending`) has fully committed.
 *
 *   const [pending, start] = useTransition();
 *   const { go, going } = useNavigateAfterAction(pending);
 *   start(async () => { await someAction(); go('/next'); });
 */
export function useNavigateAfterAction(pending: boolean) {
  const router = useRouter();
  // A fresh object per go(), so each call navigates exactly once; `going` stays true until the page changes.
  const [to, setTo] = useState<{ href: string; replace: boolean } | null>(null);
  const sent = useRef<typeof to>(null);
  useEffect(() => {
    if (!to || pending || sent.current === to) return;
    sent.current = to;
    if (to.replace) router.replace(to.href);
    else router.push(to.href);
  }, [to, pending, router]);
  const go = useCallback((href: string, opts: { replace?: boolean } = {}) => setTo({ href, replace: !!opts.replace }), []);
  return { go, going: to !== null };
}
