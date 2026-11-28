import { describe, expect, it } from 'vitest';
import { dueAt, purgeExpiredMedia, type MediaItem, type MediaObservation } from './retention';

const DAY = 86_400_000;
const NOW = Date.parse('2026-11-27T00:00:00Z');
const ago = (d: number) => new Date(NOW - d * DAY).toISOString();
const obs = (id: string, o: Partial<MediaObservation>): MediaObservation => ({
  id, org_id: 'org', educator_id: `edu-${id}`, status: 'shared', approved_at: null, capture_ended_at: ago(30), created_at: ago(31), ...o,
});
const item = (id: string, o: MediaObservation): MediaItem => ({ id, storage_path: `org/${o.id}/${id}.webm`, observation: o });

describe('restricted media retention', () => {
  it('is due 14 days after approval; set-aside after capture; never-approved after the 90-day backstop', () => {
    expect(dueAt(obs('a', { approved_at: ago(15) }))).toBeLessThanOrEqual(NOW);
    expect(dueAt(obs('b', { approved_at: ago(13) }))).toBeGreaterThan(NOW);
    expect(dueAt(obs('c', { status: 'rejected', capture_ended_at: ago(15) }))).toBeLessThanOrEqual(NOW);
    expect(dueAt(obs('d', { status: 'ai_draft', capture_ended_at: ago(30) }))).toBeGreaterThan(NOW); // still being reviewed
    expect(dueAt(obs('e', { status: 'ai_draft', capture_ended_at: ago(91) }))).toBeLessThanOrEqual(NOW);
    expect(dueAt(obs('f', { status: 'cancelled', capture_ended_at: null, created_at: ago(20) }))).toBeLessThanOrEqual(NOW);
    // the centre chose immediate deletion: due as soon as it is approved
    expect(dueAt(obs('g', { approved_at: ago(0.5), centre: { delete_media_on_approval: true } }))).toBeLessThanOrEqual(NOW);
    expect(dueAt(obs('h', { approved_at: ago(0.5), centre: { delete_media_on_approval: false } }))).toBeGreaterThan(NOW);
  });

  it('deletes files first, clears only what was deleted, and writes one audit entry per observation', async () => {
    const old = obs('old', { approved_at: ago(20) });
    const fresh = obs('fresh', { approved_at: ago(2) });
    const broken = obs('broken', { approved_at: ago(40) });
    const items = [item('i1', old), item('i2', old), item('i3', fresh), item('i4', broken)];
    const removedCalls: string[][] = [];
    const cleared: string[] = [];
    const audits: unknown[] = [];
    const res = await purgeExpiredMedia(
      {
        listWithMedia: async () => items,
        removeFiles: async (paths) => {
          removedCalls.push(paths);
          if (paths.some((p) => p.includes('broken'))) throw new Error('storage down');
          return paths;
        },
        clearPaths: async (ids) => void cleared.push(...ids),
        audit: async (rows) => void audits.push(...rows),
      },
      { now: NOW, chunk: 2 },
    );
    expect(removedCalls).toEqual([['org/old/i1.webm', 'org/old/i2.webm'], ['org/broken/i4.webm']]); // fresh never touched
    expect(cleared).toEqual(['i1', 'i2']); // the failed chunk stays for the next run
    expect(audits).toEqual([{ org_id: 'org', subject_user_id: 'edu-old', entity_id: 'old', detail: { files: 2, reason: 'approved', retention_days: 14 } }]);
    expect(res).toEqual({ checked: 4, due: 3, deleted: 2, failed: 1, observations: 1 });
  });

  it('does nothing (and writes nothing) when nothing is due', async () => {
    let wrote = false;
    const res = await purgeExpiredMedia(
      { listWithMedia: async () => [item('x', obs('n', { approved_at: ago(1) }))], removeFiles: async (p) => p, clearPaths: async () => void (wrote = true), audit: async () => void (wrote = true) },
      { now: NOW },
    );
    expect(wrote).toBe(false);
    expect(res.due).toBe(0);
  });
});
