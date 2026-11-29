import { describe, expect, it } from 'vitest';
import { boundedFetch } from './fetch';

/** A fake fetch whose responses can stall until aborted. */
function fake(script: ('ok' | 'stall' | 'drop')[]) {
  const calls: string[] = [];
  const base = (input: RequestInfo | URL, init?: RequestInit) => {
    const step = script[calls.length] ?? 'ok';
    calls.push(`${init?.method ?? 'GET'} ${String(input)}`);
    if (step === 'ok') return Promise.resolve(new Response('{}', { status: 200 }));
    if (step === 'drop') return Promise.reject(new TypeError('fetch failed'));
    return new Promise<Response>((_, reject) => init?.signal?.addEventListener('abort', () => reject(new DOMException('timed out', 'TimeoutError'))));
  };
  return { base, calls };
}

describe('bounded fetch for server-side Supabase calls', () => {
  it('a stalled read times out and is retried once, instead of hanging', async () => {
    const f = fake(['stall', 'ok']);
    const logs: string[] = [];
    const res = await boundedFetch({ base: f.base, readMs: 30, log: (m) => logs.push(m) })('http://db/rest/v1/idp?select=*');
    expect(res.status).toBe(200);
    expect(f.calls).toHaveLength(2);
    expect(logs.some((l) => l.includes('retrying GET /rest/v1/idp'))).toBe(true);
  });

  it('a dropped read is retried; a second failure surfaces as an error', async () => {
    expect((await boundedFetch({ base: fake(['drop', 'ok']).base, log: () => {} })('http://db/x')).status).toBe(200);
    await expect(boundedFetch({ base: fake(['drop', 'drop']).base, log: () => {} })('http://db/x')).rejects.toThrow();
  });

  it('writes are bounded but never retried (nothing is applied twice)', async () => {
    const f = fake(['stall', 'ok']);
    await expect(boundedFetch({ base: f.base, writeMs: 30, log: () => {} })('http://db/rest/v1/idp', { method: 'POST', body: '{}' })).rejects.toThrow();
    expect(f.calls).toHaveLength(1);
  });

  it('respects the caller’s own abort without retrying', async () => {
    const f = fake(['stall']);
    const ctrl = new AbortController();
    const p = boundedFetch({ base: f.base, readMs: 5_000, log: () => {} })('http://db/x', { signal: ctrl.signal });
    ctrl.abort();
    await expect(p).rejects.toThrow();
    expect(f.calls).toHaveLength(1);
  });
});
