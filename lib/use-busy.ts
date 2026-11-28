'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from '@/i18n/navigation';

/** After a successful action, re-read the page at these delays (ms). */
const FOLLOW_UP_REFRESH = [400, 1600];

/**
 * `[pending, start]` like `useTransition`, but plain state — for buttons that await a server action.
 *
 * Awaiting a server action inside `startTransition` entangles it with the router's own transition.
 * In production builds that transition sometimes never commits after the action: the action has run,
 * but `pending` stays true (the button spins forever) and the screen keeps its old values until a
 * reload. Seen on "Save reflection and read my notes", "See my Growth Snapshot" and plan co-editing,
 * roughly one save in three. Tracking busy state ourselves keeps every save independent of that.
 *
 * The action's revalidated page can still be dropped by the router, so after a successful action
 * the page is re-read a moment later. Pass `{ refresh: false }` where the screen does not depend on
 * server data after the action.
 *
 * Rarely even that is not drawn: React keeps the old screen although the router holds the new one.
 * Where a successful action must REPLACE the calling component (the reflection form gives way to the
 * notes), pass `reloadIfStillHereMs`: if the component is still on screen that long after success,
 * the page is reloaded. When the update lands normally the component is gone and nothing happens.
 */
export function useBusy({ refresh = true, reloadIfStillHereMs }: { refresh?: boolean; reloadIfStillHereMs?: number } = {}): [boolean, (fn: () => unknown) => void] {
  const router = useRouter();
  const [count, setCount] = useState(0);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  // Timers are cleared on unmount, so the reload fallback only fires while this component is shown.
  useEffect(() => () => timers.current.forEach(clearTimeout), []);
  const start = useCallback(
    (fn: () => unknown) => {
      setCount((c) => c + 1);
      let done: Promise<unknown>;
      try {
        done = Promise.resolve(fn());
      } catch (e) {
        done = Promise.reject(e);
      }
      done
        .then(() => {
          if (!refresh) return;
          timers.current.forEach(clearTimeout);
          timers.current = FOLLOW_UP_REFRESH.map((ms) => setTimeout(() => router.refresh(), ms));
          if (reloadIfStillHereMs) timers.current.push(setTimeout(() => window.location.reload(), reloadIfStillHereMs));
        })
        .catch((e) => console.error(e))
        .finally(() => setCount((c) => c - 1));
    },
    [refresh, reloadIfStillHereMs, router],
  );
  return [count > 0, start];
}
