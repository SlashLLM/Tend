/**
 * Fetch for server-side Supabase calls that can never hang a page.
 *
 * Node's fetch (undici) waits up to 300 s for headers and again for the body. When a pooled
 * connection to Supabase stalls, the request that drew it waits the full five minutes — and so does
 * the page render or server action behind it (seen in production builds as an action that "never
 * finishes"). This wrapper bounds every call: reads time out after `readMs` and are retried once on
 * a fresh attempt; writes time out after `writeMs` and are NOT retried, so nothing is applied twice.
 * Slow calls are logged so a recurrence leaves a trace.
 */
type FetchLike = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;

export function boundedFetch(opts: { readMs?: number; writeMs?: number; slowMs?: number; base?: FetchLike; log?: (msg: string) => void } = {}): FetchLike {
  const base = opts.base ?? ((i, n) => fetch(i, n));
  const log = opts.log ?? ((m) => console.warn(m));
  const readMs = opts.readMs ?? 10_000;
  const writeMs = opts.writeMs ?? 30_000;
  const slowMs = opts.slowMs ?? 3_000;
  return async (input, init = {}) => {
    const method = (init.method ?? (input instanceof Request ? input.method : 'GET')).toUpperCase();
    const read = method === 'GET' || method === 'HEAD';
    const where = (() => {
      try {
        const u = new URL(input instanceof Request ? input.url : String(input));
        return `${method} ${u.pathname}`;
      } catch {
        return method;
      }
    })();
    const attempt = async () => {
      const timeout = AbortSignal.timeout(read ? readMs : writeMs);
      const signal = init.signal ? either(init.signal, timeout) : timeout;
      const started = Date.now();
      try {
        return await base(input, { ...init, signal });
      } finally {
        const took = Date.now() - started;
        if (took > slowMs) log(`supabase: slow ${where} took ${took} ms`);
      }
    };
    try {
      return await attempt();
    } catch (e) {
      // A caller's own abort is final; a stalled or dropped read gets one fresh try.
      if (!read || init.signal?.aborted) throw e;
      log(`supabase: retrying ${where} after ${e instanceof Error ? e.name : 'error'}`);
      return attempt();
    }
  };
}

/** AbortSignal.any where available (Node), a manual combination elsewhere (edge middleware). */
function either(a: AbortSignal, b: AbortSignal): AbortSignal {
  if (typeof AbortSignal.any === 'function') return AbortSignal.any([a, b]);
  const ctrl = new AbortController();
  const stop = (s: AbortSignal) => ctrl.abort(s.reason);
  if (a.aborted) stop(a);
  else if (b.aborted) stop(b);
  else {
    a.addEventListener('abort', () => stop(a), { once: true });
    b.addEventListener('abort', () => stop(b), { once: true });
  }
  return ctrl.signal;
}
