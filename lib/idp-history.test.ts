import { describe, expect, it } from 'vitest';
import { diffGoals, withChanges, type HistoryVersion } from './idp-history';

const g = (code: string, current: number | null, target: number) => ({ code, name: `Name ${code}`, current_level: current, target_level: target });

describe('IDP version history', () => {
  it('summarises goals added, removed, target moved and newly seen level', () => {
    expect(diffGoals([g('3.3.4', 1, 2), g('2.1.3', null, 2)], [g('3.3.4', 2, 3), g('3.4.2', 1, 2)])).toEqual([
      { kind: 'target', code: '3.3.4', name: 'Name 3.3.4', from: 2, to: 3 },
      { kind: 'seen', code: '3.3.4', name: 'Name 3.3.4', from: 1, to: 2 },
      { kind: 'added', code: '3.4.2', name: 'Name 3.4.2', target: 2 },
      { kind: 'removed', code: '2.1.3', name: 'Name 2.1.3' },
    ]);
    expect(diffGoals([g('1.1.1', 1, 2)], [g('1.1.1', 1, 2)])).toEqual([]);
  });

  it('lists newest first, each compared with the one before; the first version has no changes', () => {
    const v = (version: number, goals: ReturnType<typeof g>[]): HistoryVersion => ({
      id: `v${version}`, version, status: version === 3 ? 'active' : 'superseded', created_at: '', educator_confirmed_at: null, leader_confirmed_at: null, leader_name: null, goals,
    });
    const out = withChanges([v(2, [g('3.3.4', 1, 3)]), v(1, [g('3.3.4', 1, 2)]), v(3, [g('3.3.4', 1, 3), g('3.4.2', 1, 2)])]);
    expect(out.map((x) => x.version)).toEqual([3, 2, 1]);
    expect(out[0].changes).toEqual([{ kind: 'added', code: '3.4.2', name: 'Name 3.4.2', target: 2 }]);
    expect(out[1].changes).toEqual([{ kind: 'target', code: '3.3.4', name: 'Name 3.3.4', from: 2, to: 3 }]);
    expect(out[2].changes).toBeNull();
  });
});
