import { describe, expect, it } from 'vitest';
import { centrePdPlan, pdPlanCsv, type PdActivity } from './pd-plan';

const pd = (id: string, o: Partial<PdActivity> = {}): PdActivity => ({
  id, title: `Course ${id}`, provider: 'NIEC', tier: 'course', mode: 'Face-to-face', hours: 12, fee_sgd: 380, fee_after_subsidy_sgd: 114, funded: true, next_run: '2026-12-11', ...o,
});

describe('centre PD plan', () => {
  it('combines demand per course: distinct educators, endorsed vs proposed, cohort hours and fees', () => {
    const q = pd('q');
    const { courses } = centrePdPlan(
      [
        { educator_id: 'a', status: 'open', pd: q, goal_code: '3.3.4' },
        { educator_id: 'b', status: 'proposed', pd: q, goal_code: '3.3.4' },
        { educator_id: 'b', status: 'proposed', pd: q, goal_code: '3.3.5' }, // same person, second goal: counted once
        { educator_id: 'c', status: 'done', pd: q, goal_code: '3.3.4' },
        { educator_id: 'd', status: 'declined', pd: q, goal_code: '3.3.4' },
        { educator_id: 'e', status: 'open', pd: null, goal_code: '3.4.2' },
      ],
      [],
    );
    expect(courses).toHaveLength(1);
    expect(courses[0]).toMatchObject({ educators: 2, endorsed: 1, proposed: 1, done: 1, hours: 24, fee: 228, goals: ['3.3.4', '3.3.5'] });
  });

  it('lists goals no one has a learning activity for yet, most-shared first', () => {
    const { unmet } = centrePdPlan(
      [{ educator_id: 'a', status: 'open', pd: pd('x'), goal_code: '3.3.4' }],
      [
        { educator_id: 'a', code: '3.3.4', name: 'Questioning' },
        { educator_id: 'b', code: '3.4.2', name: 'Self-regulation' },
        { educator_id: 'c', code: '3.4.2', name: 'Self-regulation' },
        { educator_id: 'b', code: '2.1.3', name: 'Diversity' },
      ],
    );
    expect(unmet).toEqual([
      { code: '3.4.2', name: 'Self-regulation', educators: 2 },
      { code: '2.1.3', name: 'Diversity', educators: 1 },
    ]);
  });

  it('exports CSV with quoting', () => {
    const { courses } = centrePdPlan([{ educator_id: 'a', status: 'open', pd: pd('q', { title: 'Play, "real" play' }), goal_code: '3.2.5' }], []);
    const csv = pdPlanCsv(courses).split('\n');
    expect(csv[0]).toBe('course,provider,tier,mode,next_run,educators_waiting,endorsed,proposed,done,combined_hours,combined_fee_sgd,funded,goals');
    expect(csv[1]).toBe('"Play, ""real"" play",NIEC,course,Face-to-face,2026-12-11,1,1,0,0,12,114,yes,3.2.5');
  });
});
