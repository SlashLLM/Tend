/**
 * Framework Registry: compare an uploaded framework version with the active one and propose a re-map
 * (PRD M8 "Upload, compare, re-map: admin screen with impact counts"; §6 "Framework update: HQ uploads
 * the new version, sees what changed and how many tags it affects, approves the re-mapping and
 * activates it"). Pure, so it is unit-tested.
 */
import { z } from 'zod';

export const FrameworkIndicator = z.object({
  code: z.string().trim().min(1).max(20),
  name: z.string().trim().min(2).max(200),
  domain_code: z.string().trim().min(1).max(20),
  domain_name: z.string().trim().min(1).max(200),
  subdomain_code: z.string().trim().min(1).max(20),
  subdomain_name: z.string().trim().min(1).max(200),
  level_descriptors: z.record(z.string(), z.string().max(1000)).optional().default({}),
  look_fors: z.array(z.string().max(300)).max(20).optional().default([]),
});
export type FrameworkIndicator = z.infer<typeof FrameworkIndicator>;

export const FrameworkUpload = z
  .object({
    framework: z.string().trim().min(1).max(20),
    version: z.string().trim().min(1).max(40),
    indicators: z.array(FrameworkIndicator).min(1).max(500),
  })
  .refine((u) => new Set(u.indicators.map((i) => i.code)).size === u.indicators.length, { message: 'Each indicator code must appear once' });
export type FrameworkUpload = z.infer<typeof FrameworkUpload>;

export type Change =
  | { kind: 'added'; code: string; name: string }
  | { kind: 'removed'; code: string; name: string }
  | { kind: 'renamed'; code: string; from: string; to: string }
  | { kind: 'moved'; code: string; from: string; to: string }
  | { kind: 'descriptors'; code: string; name: string };

export type FrameworkDiff = { changes: Change[]; unchanged: number; mapping: Record<string, string | null> };

const words = (s: string) => new Set(s.toLowerCase().replace(/[^a-z0-9 ]/g, ' ').split(/\s+/).filter((w) => w.length > 2));
/** Word-overlap similarity (Jaccard) between two indicator names. */
export function similarity(a: string, b: string): number {
  const A = words(a);
  const B = words(b);
  if (!A.size || !B.size) return 0;
  const inter = [...A].filter((w) => B.has(w)).length;
  return inter / (A.size + B.size - inter);
}

/**
 * Changes from `current` to `next`, and the suggested mapping for every current code: itself when it
 * still exists, otherwise the most similar new indicator in the same domain (or null — the HQ decides).
 */
export function diffFramework(current: FrameworkIndicator[], next: FrameworkIndicator[], threshold = 0.4): FrameworkDiff {
  const now = new Map(current.map((i) => [i.code, i]));
  const then = new Map(next.map((i) => [i.code, i]));
  const changes: Change[] = [];
  let unchanged = 0;
  for (const n of next) {
    const c = now.get(n.code);
    if (!c) {
      changes.push({ kind: 'added', code: n.code, name: n.name });
      continue;
    }
    let same = true;
    if (c.name !== n.name) { changes.push({ kind: 'renamed', code: n.code, from: c.name, to: n.name }); same = false; }
    if (c.subdomain_code !== n.subdomain_code) { changes.push({ kind: 'moved', code: n.code, from: c.subdomain_code, to: n.subdomain_code }); same = false; }
    if (JSON.stringify(c.level_descriptors ?? {}) !== JSON.stringify(n.level_descriptors ?? {}) || JSON.stringify(c.look_fors ?? []) !== JSON.stringify(n.look_fors ?? [])) {
      changes.push({ kind: 'descriptors', code: n.code, name: n.name });
      same = false;
    }
    if (same) unchanged++;
  }
  const added = next.filter((n) => !now.has(n.code));
  const mapping: Record<string, string | null> = {};
  for (const c of current) {
    if (then.has(c.code)) {
      mapping[c.code] = c.code;
      continue;
    }
    changes.push({ kind: 'removed', code: c.code, name: c.name });
    const best = added
      .filter((a) => a.domain_code === c.domain_code)
      .map((a) => ({ a, s: similarity(a.name, c.name) }))
      .sort((x, y) => y.s - x.s || x.a.code.localeCompare(y.a.code))[0];
    mapping[c.code] = best && best.s >= threshold ? best.a.code : null;
  }
  const order = { removed: 0, added: 1, renamed: 2, moved: 3, descriptors: 4 } as const;
  changes.sort((a, b) => order[a.kind] - order[b.kind] || a.code.localeCompare(b.code, undefined, { numeric: true }));
  return { changes, unchanged, mapping };
}

/** Records affected by removed or re-mapped codes (counts per current code come from the database). */
export function impactOf(mapping: Record<string, string | null>, counts: Record<string, { tags: number; goals: number; courses: number }>) {
  let tags = 0;
  let goals = 0;
  let courses = 0;
  let unmappedGoals = 0;
  for (const [code, to] of Object.entries(mapping)) {
    if (to === code) continue;
    const c = counts[code] ?? { tags: 0, goals: 0, courses: 0 };
    tags += c.tags;
    goals += c.goals;
    courses += c.courses;
    if (to === null) unmappedGoals += c.goals;
  }
  return { tags, goals, courses, unmappedGoals };
}
