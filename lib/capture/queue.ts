/**
 * Offline-first capture queue (PRD M4.7). Every capture item is written to IndexedDB
 * BEFORE upload, then uploaded in order with retries. Nothing is lost if the signal drops
 * or the tab reloads; up to 60 minutes of audio fits comfortably.
 */
export type QueuedItem = {
  key: string; // `${obsId}:${kind}:${seq}`
  obsId: string;
  kind: 'audio_chunk' | 'ambient_chunk' | 'photo' | 'note' | 'moment' | 'video';
  seq: number;
  t: number;
  text?: string;
  blob?: Blob;
  attempts: number;
};

// Shared with the service worker (public/sw.js), which drains the same queue in the background:
// keep the name, version and stores in step with it.
const DB = 'tend-capture';
const DB_VERSION = 2;
const STORE = 'queue';
/** "End this capture once everything above is uploaded" (tapped End with no signal). */
const ENDS = 'ends';
/** Background Sync tag the service worker listens for. */
export const SYNC_TAG = 'tend-capture';

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE, { keyPath: 'key' }).createIndex('obsId', 'obsId');
      if (!db.objectStoreNames.contains(ENDS)) db.createObjectStore(ENDS, { keyPath: 'obsId' });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function tx<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>, store = STORE): Promise<T> {
  const db = await open();
  return new Promise((resolve, reject) => {
    const t = db.transaction(store, mode);
    const r = fn(t.objectStore(store));
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}

export const keyOf = (obsId: string, kind: string, seq: number) => `${obsId}:${kind}:${seq}`;

export async function enqueue(item: Omit<QueuedItem, 'key' | 'attempts'>) {
  await tx('readwrite', (s) => s.put({ ...item, key: keyOf(item.obsId, item.kind, item.seq), attempts: 0 }));
  void requestBackgroundSync();
}

/**
 * Ask the service worker to upload the queue even if this tab closes (Background Sync where the
 * browser has it), and nudge it to try right now (every browser with a service worker, incl. iOS).
 */
export async function requestBackgroundSync() {
  try {
    if (!('serviceWorker' in navigator)) return;
    const reg = await navigator.serviceWorker.getRegistration();
    if (!reg) return;
    const sync = (reg as ServiceWorkerRegistration & { sync?: { register(tag: string): Promise<void> } }).sync;
    await sync?.register(SYNC_TAG).catch(() => {});
    if (navigator.onLine) reg.active?.postMessage({ type: 'tend:drain' });
  } catch {
    /* the page's own retry loop still runs */
  }
}

/** Tapped End with no signal: the service worker ends the capture once every item is uploaded. */
export async function requestEnd(obsId: string) {
  await tx('readwrite', (s) => s.put({ obsId, at: Date.now() }), ENDS);
  void requestBackgroundSync();
}

export async function endRequested(obsId: string): Promise<boolean> {
  return !!(await tx<{ obsId: string } | undefined>('readonly', (s) => s.get(obsId), ENDS));
}

/**
 * Take the pending End for sending — atomically (read + delete in one IndexedDB transaction), so the
 * page and the service worker can never both send it (a second /end would run the pipeline twice).
 * Returns false if there was none or the other side already took it. Put it back with requestEnd on failure.
 */
export async function claimEnd(obsId: string): Promise<boolean> {
  const db = await open();
  return new Promise((resolve, reject) => {
    const t = db.transaction(ENDS, 'readwrite');
    const store = t.objectStore(ENDS);
    const get = store.get(obsId);
    let had = false;
    get.onsuccess = () => {
      had = !!get.result;
      if (had) store.delete(obsId);
    };
    t.oncomplete = () => resolve(had);
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error ?? new Error('transaction aborted')); // never leave a sync waiting forever
  });
}

export async function cancelEnd(obsId: string) {
  await tx('readwrite', (s) => s.delete(obsId), ENDS);
}

export async function pending(obsId: string): Promise<QueuedItem[]> {
  const all = await tx<QueuedItem[]>('readonly', (s) => s.index('obsId').getAll(obsId));
  return all.sort((a, b) => a.t - b.t || a.seq - b.seq);
}

export async function remove(key: string) {
  await tx('readwrite', (s) => s.delete(key));
}

async function bump(item: QueuedItem) {
  await tx('readwrite', (s) => s.put({ ...item, attempts: item.attempts + 1 }));
}

export type Uploaded = { key: string; transcript: string | null };
export type Dropped = { key: string; kind: QueuedItem['kind']; error: string };

/**
 * Upload everything pending for an observation, in order. Stops at the first network failure.
 * An item the server keeps refusing (4xx) is dropped so the queue never jams — and reported through
 * `onDropped`, so the person is told instead of seeing "All saved".
 */
export async function flush(
  obsId: string,
  onUploaded?: (u: Uploaded) => void,
  onDropped?: (d: Dropped) => void,
): Promise<{ sent: number; left: number }> {
  let sent = 0;
  const items = await pending(obsId);
  for (const it of items) {
    const fd = new FormData();
    fd.set('kind', it.kind);
    fd.set('seq', String(it.seq));
    fd.set('t_offset_ms', String(Math.round(it.t)));
    if (it.text) fd.set('text', it.text);
    if (it.blob) fd.set('file', it.blob, `${it.kind}-${it.seq}`);
    try {
      const res = await fetch(`/api/observations/${obsId}/capture`, { method: 'POST', body: fd });
      if (res.status >= 500 || res.status === 0) throw new Error(`server ${res.status}`);
      if (!res.ok) {
        // 4xx: permanent (e.g. capture already ended) — drop after a few tries so the queue never jams
        if (it.attempts >= 2) {
          const error = await res.json().then((b: { error?: string }) => b.error ?? `HTTP ${res.status}`).catch(() => `HTTP ${res.status}`);
          await remove(it.key);
          onDropped?.({ key: it.key, kind: it.kind, error });
        } else await bump(it);
        continue;
      }
      const body = (await res.json()) as { transcript?: string | null };
      await remove(it.key);
      sent++;
      onUploaded?.({ key: it.key, transcript: body.transcript ?? null });
    } catch {
      await bump(it);
      break; // offline — try again later
    }
  }
  return { sent, left: (await pending(obsId)).length };
}

/** Notices the service worker leaves for items it had to drop (public/sw.js `dropped`). */
const NOTICES = 'tend-notices';
const DROPPED_URL = '/__tend/dropped';
export type DroppedNotice = { obsId: string; key: string; kind: QueuedItem['kind']; error: string; at: number };

/** This observation's dropped-item notices, removed once read so each is shown once. */
export async function readDroppedNotices(obsId: string): Promise<DroppedNotice[]> {
  if (typeof caches === 'undefined') return [];
  try {
    const cache = await caches.open(NOTICES);
    const res = await cache.match(DROPPED_URL);
    if (!res) return [];
    const all = (await res.json()) as DroppedNotice[];
    const mine = all.filter((d) => d.obsId === obsId);
    if (mine.length) {
      const rest = all.filter((d) => d.obsId !== obsId);
      await cache.put(DROPPED_URL, new Response(JSON.stringify(rest), { headers: { 'content-type': 'application/json' } }));
    }
    return mine;
  } catch {
    return [];
  }
}

/** Everything still waiting to upload, across observations (warned about at sign-out). */
export async function pendingTotal(): Promise<number> {
  return tx<number>('readonly', (s) => s.count());
}

/**
 * Forget the whole capture queue and any pending End. Used at sign-out: queued items belong to the
 * person signing out, and must never be sent later under the next person's session on this device.
 */
export async function clearQueue(): Promise<void> {
  await tx('readwrite', (s) => s.clear());
  await tx('readwrite', (s) => s.clear(), ENDS);
}
