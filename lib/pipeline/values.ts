/**
 * Agape TRUE values lens (PRD M4 "Agape TRUE values lens: optional second set of tags"; §2 "TRUE
 * can be used as a second tagging lens"). Runs only when the centre switches it on. Values tags are
 * a separate lens: they never feed QTT levels, the heatmap, blind spots or tagging-accuracy metrics,
 * and the leader sees them as read-only chips.
 */
import { z } from 'zod';
import type { Gateway } from '../ai/gateway';
import type { EvidenceUnit } from './types';

export const TRUE_CODES = ['T', 'R', 'U', 'E'] as const;
export type TrueCode = (typeof TRUE_CODES)[number];
export type ValueTag = { unitIdx: number; code: TrueCode; confidence: number; reason: string };

/** Classroom cues for each value (offline mode; also a sanity check on the model's output). */
const CUES: Record<TrueCode, RegExp> = {
  T: /\b(trust|safe|warm(ly)?|comfort(s|ed|ing)?|reassur\w*|by name|calm(ly)?|kneel\w*)\b/i,
  R: /\b(try again|tried again|keep(s)? going|kept going|persever\w*|did not give up|didn'?t give up|another way|another strategy|not yet)\b/i,
  U: /\b(together|each other|team|share(s|d)?|sharing|take(s)? turns|help(s|ed)? (a|her|his|their)? ?friend|whole group|as a class)\b/i,
  E: /\b(choose|chose|choice|decid\w*|lead(s)?|leader|own idea|independen\w*|by themselves|on their own|plan(s|ned)? (it|their))\b/i,
};

export function valuesOffline(units: EvidenceUnit[]): ValueTag[] {
  const out: ValueTag[] = [];
  for (const u of units) {
    for (const code of TRUE_CODES) {
      const m = u.text.match(CUES[code]);
      if (m) out.push({ unitIdx: u.idx, code, confidence: 0.6, reason: `“…${m[0]}…”` });
    }
  }
  return out;
}

export async function valuesAi(gw: Gateway, units: EvidenceUnit[], ids: { orgId: string; observationId: string }): Promise<ValueTag[]> {
  if (!units.length) return [];
  const schema = z.object({
    units: z.array(z.object({
      idx: z.number().int(),
      values: z.array(z.object({ code: z.enum(TRUE_CODES), confidence: z.number().min(0).max(1), reason: z.string().min(3).max(160) })).max(2),
    })),
  });
  const { object } = await gw.runObject({
    task: 'tag',
    schema,
    promptVersion: 'values-v1',
    ctx: ids,
    system:
      'You tag preschool classroom evidence with Agape’s TRUE values: T Trust (warm, safe, trusting relationships), R Resilience (persevering, trying again), U Unity (togetherness, sharing, helping each other), E Empowerment (children choosing, deciding, leading). Tag 0–2 values per unit only when the evidence clearly shows it, with confidence 0–1 and a short reason quoting the evidence. Never judge the educator or name children. JSON only.',
    prompt: units.map((u) => `UNIT ${u.idx}: "${u.text}"`).join('\n'),
  });
  const known = new Set(units.map((u) => u.idx));
  return object.units.flatMap((u) => (known.has(u.idx) ? u.values.map((v) => ({ unitIdx: u.idx, code: v.code, confidence: v.confidence, reason: v.reason })) : []));
}
