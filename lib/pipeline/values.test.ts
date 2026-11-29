import { describe, expect, it } from 'vitest';
import { runPipeline } from './run';
import { valuesOffline } from './values';
import type { CaptureItem } from './types';

const unit = (idx: number, text: string) => ({ idx, text, start_ms: idx * 10_000, end_ms: idx * 10_000 + 5_000, capture_item_ids: [], starred: false });

describe('Agape TRUE values lens', () => {
  it('finds clear cues for Trust, Resilience, Unity and Empowerment', () => {
    const tags = valuesOffline([
      unit(0, 'She greets each child warmly by name as they arrive.'),
      unit(1, 'When the tower falls he says let us try again, and kept going.'),
      unit(2, 'The children take turns and help each other tidy up.'),
      unit(3, 'Children choose which story to read and decide who holds the book.'),
      unit(4, 'Snack time.'),
    ]);
    expect(tags.map((t) => `${t.unitIdx}${t.code}`).sort()).toEqual(['0T', '1R', '2U', '3E']);
  });

  it('is off unless the centre switched it on, and never mixes into QTT tags', async () => {
    const items: CaptureItem[] = [{ id: 'n1', kind: 'note', t_offset_ms: 0, text: 'Children choose their own partner and take turns together.', transcript: null }];
    let n = 0;
    const deps = { gateway: null, setStep: () => {}, newId: () => `id${n++}` };
    const base = { orgId: 'o', observationId: 'x', items, roster: [], docs: [], lastLevels: '', ctx: { focusIndicatorCodes: [], goals: [], educatorFirstName: 'Aisha', classLevel: 'K1', locale: 'en' } };
    const off = await runPipeline(base, deps);
    expect(off.valueTags).toEqual([]);
    const on = await runPipeline({ ...base, valuesLens: true }, deps);
    expect(on.valueTags.map((v) => v.code).sort()).toEqual(['E', 'U']);
    expect(on.tags.some((t) => ['T', 'R', 'U', 'E'].includes(t.indicator))).toBe(false);
  });
});
