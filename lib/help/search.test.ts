import { describe, expect, it } from 'vitest';
import { GUIDE } from './guide';
import { searchGuide } from './search';

describe('help search over the user guide', () => {
  it('finds the right section for everyday questions', () => {
    expect(searchGuide('how do I save my plan as a PDF?', 'educator')[0].id).toBe('summary');
    expect(searchGuide('who can see my coach chats', 'educator')[0].id).toBe('coach');
    expect(searchGuide('keyboard shortcuts for reviewing drafts', 'leader')[0].id).toBe('review');
    expect(searchGuide('no signal while capturing', 'leader')[0].id).toBe('observe');
  });

  it('only returns sections for the reader’s role, and nothing for an empty question', () => {
    const forEducator = searchGuide('upload a new framework version registry', 'educator').map((g) => g.id);
    expect(forEducator).not.toContain('registry');
    expect(searchGuide('upload a new framework version registry', 'hq')[0].id).toBe('registry');
    expect(searchGuide('   ', 'leader')).toEqual([]);
  });

  it('every section has a unique id, and links are app paths', () => {
    expect(new Set(GUIDE.map((g) => g.id)).size).toBe(GUIDE.length);
    for (const g of GUIDE) if (g.link) expect(g.link.startsWith('/')).toBe(true);
  });
});
