import { describe, expect, it } from 'vitest';
import { diffFramework, FrameworkUpload, impactOf, similarity, type FrameworkIndicator } from './framework-diff';

const ind = (code: string, name: string, sd = code.split('.').slice(0, 2).join('.'), extra: Partial<FrameworkIndicator> = {}): FrameworkIndicator => ({
  code, name, domain_code: code.split('.')[0], domain_name: 'D', subdomain_code: sd, subdomain_name: 'S', level_descriptors: { 1: 'a' }, look_fors: [], ...extra,
});

describe('framework compare and re-map', () => {
  const current = [
    ind('3.3.4', 'Extending Thinking Through Questioning'),
    ind('3.3.7', 'Providing Problem Solving Opportunities'),
    ind('3.3.8', 'Engaging Children in Problem Solving'),
    ind('1.1.1', 'Creating a Warm, Safe and Motivating Environment'),
  ];
  const next = [
    ind('3.3.4', 'Extending Thinking Through Open Questioning'),
    ind('3.3.9', 'Engaging Children in Collaborative Problem Solving'),
    ind('1.1.1', 'Creating a Warm, Safe and Motivating Environment', '1.2'),
    ind('3.3.7', 'Providing Problem Solving Opportunities', undefined, { level_descriptors: { 1: 'b' } }),
  ];

  it('lists removed, added, renamed, moved and changed-descriptor indicators', () => {
    const d = diffFramework(current, next);
    expect(d.changes.map((c) => `${c.kind}:${c.code}`)).toEqual(['removed:3.3.8', 'added:3.3.9', 'renamed:3.3.4', 'moved:1.1.1', 'descriptors:3.3.7']);
    expect(d.unchanged).toBe(0);
  });

  it('maps kept codes to themselves and suggests the closest new indicator in the same domain for removed ones', () => {
    const d = diffFramework(current, next);
    expect(d.mapping).toEqual({ '3.3.4': '3.3.4', '3.3.7': '3.3.7', '3.3.8': '3.3.9', '1.1.1': '1.1.1' });
    expect(similarity('Engaging Children in Problem Solving', 'Engaging Children in Collaborative Problem Solving')).toBeGreaterThan(0.6);
    // nothing similar enough → left for the HQ to decide
    expect(diffFramework([ind('2.1.3', 'Celebration of Diversity')], [ind('2.1.4', 'Something Else Entirely')]).mapping['2.1.3']).toBeNull();
  });

  it('counts the records a re-map touches, and goals left without a mapping', () => {
    const impact = impactOf({ a: 'a', b: 'c', d: null }, { a: { tags: 9, goals: 9, courses: 9 }, b: { tags: 3, goals: 2, courses: 1 }, d: { tags: 4, goals: 1, courses: 0 } });
    expect(impact).toEqual({ tags: 7, goals: 3, courses: 1, unmappedGoals: 1 });
  });

  it('validates uploads: duplicate codes are refused', () => {
    expect(FrameworkUpload.safeParse({ framework: 'QTT', version: '2', indicators: [ind('1', 'Aa'), ind('1', 'Bb')] }).success).toBe(false);
    expect(FrameworkUpload.safeParse({ framework: 'QTT', version: '2', indicators: [ind('1.1.1', 'Aa')] }).success).toBe(true);
  });
});
