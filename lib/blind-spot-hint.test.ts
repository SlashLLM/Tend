import { describe, expect, it } from 'vitest';
import { blindSpotHints } from './blind-spot-hint';

const t = (subdomain: string, level: number, day: number) => ({ subdomain, level, at: `2026-10-${String(day).padStart(2, '0')}` });

describe('private blind-spot hint', () => {
  it('needs at least 2 shared observations', () => {
    expect(blindSpotHints({ '3.3': 1 }, [t('3.3', 2, 1), t('3.3', 2, 2)], 1)).toEqual([]);
  });

  it('shows encouragement first, then where self-view is ahead of the evidence', () => {
    const hints = blindSpotHints(
      { '3.3': 1, '3.4': 3, '1.1': 2 },
      [t('3.3', 2, 1), t('3.3', 2, 5), t('3.4', 1, 2), t('3.4', 2, 6), t('3.4', 1, 9), t('1.1', 2, 3), t('1.1', 2, 4)],
      3,
    );
    expect(hints).toEqual([
      { subdomain: '3.3', self: 1, seen: 2, kind: 'underrating' },
      { subdomain: '3.4', self: 3, seen: 1, kind: 'overrating' },
    ]);
  });

  it('ignores areas with a single tagged moment, no self-rating, or no gap; uses the most recent tags', () => {
    expect(blindSpotHints({ '3.3': 1 }, [t('3.3', 3, 1)], 5)).toEqual([]);
    expect(blindSpotHints({}, [t('3.3', 3, 1), t('3.3', 3, 2)], 5)).toEqual([]);
    // older Level 1 tags no longer count once there are three recent Level 2 ones
    expect(blindSpotHints({ '2.2': 1 }, [t('2.2', 1, 1), t('2.2', 1, 2), t('2.2', 2, 10), t('2.2', 2, 11), t('2.2', 2, 12)], 4)[0]).toMatchObject({ seen: 2, kind: 'underrating' });
  });
});
