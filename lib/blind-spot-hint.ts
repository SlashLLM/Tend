/**
 * Private blind-spot hint (PRD M2: "Kindly shows where self-view and evidence differ, after 2+
 * observations"). Shown only to the educator — never to leaders. Pure, so it is unit-tested.
 *
 * Self-view = the self-rating per area in the latest completed needs analysis.
 * Evidence  = the typical (median) level of the most recent accepted tags in that area, from growth
 *             notes already shared with the educator.
 */
export type SelfView = Record<string, number>; // subdomain → level 1–3
export type SeenTag = { subdomain: string; level: number; at: string };
export type Hint = { subdomain: string; self: number; seen: number; kind: 'underrating' | 'overrating' };

const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length % 2 ? s[(s.length - 1) / 2] : Math.round((s[s.length / 2 - 1] + s[s.length / 2]) / 2);
};

export function blindSpotHints(self: SelfView, tags: SeenTag[], sharedObservations: number, opts: { minObservations?: number; recent?: number; max?: number } = {}): Hint[] {
  if (sharedObservations < (opts.minObservations ?? 2)) return [];
  const bySd = new Map<string, SeenTag[]>();
  for (const t of tags) bySd.set(t.subdomain, [...(bySd.get(t.subdomain) ?? []), t]);
  const hints: Hint[] = [];
  for (const [sd, list] of bySd) {
    if (self[sd] == null || list.length < 2) continue; // one moment is not a pattern
    const recent = [...list].sort((a, b) => b.at.localeCompare(a.at)).slice(0, opts.recent ?? 3);
    const seen = median(recent.map((t) => t.level));
    const diff = seen - self[sd];
    if (Math.abs(diff) >= 1) hints.push({ subdomain: sd, self: self[sd], seen, kind: diff > 0 ? 'underrating' : 'overrating' });
  }
  // Encouragement first (you may be doing better than you think), then the bigger gaps.
  return hints
    .sort((a, b) => (a.kind === b.kind ? Math.abs(b.seen - b.self) - Math.abs(a.seen - a.self) || a.subdomain.localeCompare(b.subdomain) : a.kind === 'underrating' ? -1 : 1))
    .slice(0, opts.max ?? 2);
}
