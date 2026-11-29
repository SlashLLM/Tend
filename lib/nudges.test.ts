import { describe, expect, it } from 'vitest';
import { pickNudges, type NudgeCard } from './nudges';

const DAY = 86_400_000;
const NOW = Date.parse('2026-11-27T01:00:00Z');
const ago = (d: number) => new Date(NOW - d * DAY).toISOString();
const card = (id: string, educator: string, days: number): NudgeCard => ({ id, educator_id: educator, org_id: 'o', title: `Card ${id}`, shared_at: ago(days) });

describe('gentle nudges', () => {
  it('nudges a card shared 2–21 days ago that was not tried and not nudged before', () => {
    const cards = [card('fresh', 'a', 1), card('due', 'a', 5), card('old', 'b', 30), card('tried', 'c', 5), card('nudged', 'd', 5)];
    expect(pickNudges(cards, new Set(['tried']), [{ educator_id: 'd', card_id: 'nudged', created_at: ago(3) }], NOW)).toEqual([
      { org_id: 'o', user_id: 'a', card_id: 'due', title: 'Card due' },
    ]);
  });

  it('sends at most one per educator per run, the oldest card first', () => {
    const out = pickNudges([card('newer', 'a', 3), card('older', 'a', 9)], new Set(), [], NOW);
    expect(out.map((n) => n.card_id)).toEqual(['older']);
  });

  it('never more than 3 in any 7 days', () => {
    const past = [1, 2, 3].map((d) => ({ educator_id: 'a', card_id: `p${d}`, created_at: ago(d) }));
    expect(pickNudges([card('x', 'a', 5)], new Set(), past, NOW)).toEqual([]);
    const older = [1, 2, 8].map((d) => ({ educator_id: 'a', card_id: `p${d}`, created_at: ago(d) }));
    expect(pickNudges([card('x', 'a', 5)], new Set(), older, NOW)).toHaveLength(1);
  });
});
