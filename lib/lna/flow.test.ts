import { describe, expect, it } from 'vitest';
import { infantQuestions, preschoolQuestions } from './content';
import { firstOpenIndex, isFlowComplete, lnaFlow } from './flow';
import { scoreLna, type Answers } from './score';

const qs = preschoolQuestions();
const sd = (code: string) => qs.filter((q) => q.subdomain === code);

describe('adaptive needs analysis', () => {
  it('asks scenario, self-rating, further scenarios, then confidence in each area', () => {
    const flow = lnaFlow(qs, {});
    expect(flow).toHaveLength(qs.length);
    const area = flow.filter((q) => q.subdomain === '3.3').map((q) => q.type);
    expect(area[0]).toBe('scenario');
    expect(area[1]).toBe('self');
    expect(area.at(-1)).toBe('confidence');
  });

  it('skips the other scenarios when self-view and the first scenario agree, and brings them back if not', () => {
    const [first] = sd('1.1').filter((q) => q.type === 'scenario');
    const agree: Answers = { [first.id]: { level: 2 }, 'self-1.1': { level: 2 } };
    expect(lnaFlow(qs, agree).filter((q) => q.subdomain === '1.1').map((q) => q.type)).toEqual(['scenario', 'self', 'confidence']);
    const disagree: Answers = { [first.id]: { level: 1 }, 'self-1.1': { level: 3 } };
    expect(lnaFlow(qs, disagree).filter((q) => q.subdomain === '1.1').length).toBe(sd('1.1').length);
  });

  it('never drops an answer already given', () => {
    const [first, second] = sd('2.2').filter((q) => q.type === 'scenario');
    const a: Answers = { [first.id]: { level: 2 }, 'self-2.2': { level: 2 }, [second.id]: { level: 1 } };
    expect(lnaFlow(qs, a).map((q) => q.id)).toContain(second.id);
  });

  it('is complete when the shortened flow is answered, and still scores', () => {
    const a: Answers = {};
    for (;;) {
      const flow = lnaFlow(qs, a);
      const q = flow.find((x) => (x.type === 'confidence' ? a[x.id]?.confidence : a[x.id]?.level) == null);
      if (!q) break;
      a[q.id] = q.type === 'confidence' ? { confidence: 2 } : { level: 2 };
    }
    expect(isFlowComplete(qs, a)).toBe(true);
    const skipped = qs.length - Object.keys(a).length;
    // every area agreed (all level 2), so each area keeps only its first scenario
    const scenarios = qs.filter((q) => q.type === 'scenario');
    expect(skipped).toBe(scenarios.length - new Set(scenarios.map((q) => q.subdomain)).size);
    expect(skipped).toBeGreaterThan(0);
    const snap = scoreLna(qs, a);
    expect(snap.growth_areas).toHaveLength(3);
    expect(snap.suggested_goals).toHaveLength(3);
  });

  it('resumes at the first unanswered question; infant rooms (no scenarios) keep their order', () => {
    const [first] = sd('1.1').filter((q) => q.type === 'scenario');
    const a: Answers = { [first.id]: { level: 1 } };
    expect(firstOpenIndex(lnaFlow(qs, a), a)).toBe(1);
    const inf = infantQuestions();
    expect(lnaFlow(inf, {}).map((q) => q.id)).toEqual(inf.map((q) => q.id));
  });
});
