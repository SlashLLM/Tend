/**
 * Restricted-media retention (PRD §11 "Data classes and retention": raw audio, photos and video,
 * which may show children, are deleted 14 days after approval — "Automatic deletion on schedule,
 * with a deletion record").
 *
 * When media becomes due:
 *   - approved, centre chose immediate  → approved_at (the next daily run)
 *   - approved (shared)                 → approved_at + `days`
 *   - set aside or cancelled            → capture end (or creation) + `days`
 *   - anything else (never approved)    → capture end (or creation) + `capDays`, as a backstop, so a
 *                                          draft nobody finishes can't keep children's media forever
 *
 * The files are removed from storage FIRST; only paths whose removal succeeded are cleared in the
 * database, so a failed run leaves nothing orphaned and simply retries next time. Each observation
 * gets one audit entry (the educator sees it under "Who accessed your records").
 * Storage is injected, so the whole run is unit-tested.
 */
export const RETENTION_DAYS = 14;
export const BACKSTOP_DAYS = 90;
const DAY = 86_400_000;

export type MediaObservation = {
  id: string;
  org_id: string;
  educator_id: string;
  status: string;
  approved_at: string | null;
  capture_ended_at: string | null;
  created_at: string;
  /** The centre chose to delete raw media as soon as growth notes are approved (PRD §11). */
  centre?: { delete_media_on_approval: boolean } | null;
};
export type MediaItem = { id: string; storage_path: string; observation: MediaObservation };

export function dueAt(o: MediaObservation, days = RETENTION_DAYS, capDays = BACKSTOP_DAYS): number {
  const ended = new Date(o.capture_ended_at ?? o.created_at).getTime();
  if (o.approved_at) return new Date(o.approved_at).getTime() + (o.centre?.delete_media_on_approval ? 0 : days * DAY);
  if (o.status === 'rejected' || o.status === 'cancelled') return ended + days * DAY;
  return ended + capDays * DAY;
}

export function reasonFor(o: MediaObservation): 'approved' | 'set_aside' | 'never_approved' {
  return o.approved_at ? 'approved' : o.status === 'rejected' || o.status === 'cancelled' ? 'set_aside' : 'never_approved';
}

export type RetentionDeps = {
  /** Capture items that still have a stored file, with their observation (service role). */
  listWithMedia: () => Promise<MediaItem[]>;
  /** Delete files; returns the paths that are now gone — including ones already missing (or throws). */
  removeFiles: (paths: string[]) => Promise<string[]>;
  clearPaths: (itemIds: string[]) => Promise<void>;
  audit: (rows: { org_id: string; subject_user_id: string; entity_id: string; detail: { files: number; reason: string; retention_days: number } }[]) => Promise<void>;
};

export type RetentionResult = { checked: number; due: number; deleted: number; failed: number; observations: number };

export async function purgeExpiredMedia(deps: RetentionDeps, opts: { now?: number; days?: number; capDays?: number; chunk?: number } = {}): Promise<RetentionResult> {
  const now = opts.now ?? Date.now();
  const days = opts.days ?? RETENTION_DAYS;
  const items = await deps.listWithMedia();
  const due = items.filter((i) => dueAt(i.observation, days, opts.capDays) <= now);
  const chunk = Math.max(1, opts.chunk ?? 100);
  const removed = new Set<string>();
  for (let i = 0; i < due.length; i += chunk) {
    const paths = due.slice(i, i + chunk).map((d) => d.storage_path);
    try {
      for (const p of await deps.removeFiles(paths)) removed.add(p);
    } catch {
      /* this chunk stays as it was and is retried on the next run */
    }
  }
  const done = due.filter((d) => removed.has(d.storage_path));
  if (done.length) await deps.clearPaths(done.map((d) => d.id));

  const byObs = new Map<string, { o: MediaObservation; files: number }>();
  for (const d of done) {
    const cur = byObs.get(d.observation.id);
    if (cur) cur.files++;
    else byObs.set(d.observation.id, { o: d.observation, files: 1 });
  }
  if (byObs.size) {
    await deps.audit(
      [...byObs.values()].map(({ o, files }) => ({ org_id: o.org_id, subject_user_id: o.educator_id, entity_id: o.id, detail: { files, reason: reasonFor(o), retention_days: days } })),
    );
  }
  return { checked: items.length, due: due.length, deleted: done.length, failed: due.length - done.length, observations: byObs.size };
}
