import { afterEach, describe, expect, it, vi } from 'vitest';
import { readDroppedNotices } from './queue';

/** A minimal Cache Storage stand-in (Node has no `caches`). */
function fakeCaches(initial?: unknown) {
  const store = new Map<string, string>();
  if (initial !== undefined) store.set('/__tend/dropped', JSON.stringify(initial));
  const cache = {
    match: async (url: string) => (store.has(url) ? new Response(store.get(url)) : undefined),
    put: async (url: string, res: Response) => void store.set(url, await res.text()),
  };
  vi.stubGlobal('caches', { open: async () => cache });
  return store;
}

afterEach(() => vi.unstubAllGlobals());

describe('dropped-item notices left by the service worker', () => {
  it('returns this observation’s notices once, and keeps other observations’ notices', async () => {
    const store = fakeCaches([
      { obsId: 'A', key: 'A:photo:3', kind: 'photo', error: 'capture has ended', at: 1 },
      { obsId: 'B', key: 'B:note:1', kind: 'note', error: 'x', at: 2 },
    ]);
    expect((await readDroppedNotices('A')).map((d) => d.kind)).toEqual(['photo']);
    expect(await readDroppedNotices('A')).toEqual([]);
    expect(JSON.parse(store.get('/__tend/dropped')!).map((d: { obsId: string }) => d.obsId)).toEqual(['B']);
  });

  it('is empty when there is nothing stored or no Cache Storage', async () => {
    fakeCaches();
    expect(await readDroppedNotices('A')).toEqual([]);
    vi.unstubAllGlobals();
    expect(await readDroppedNotices('A')).toEqual([]);
  });
});
