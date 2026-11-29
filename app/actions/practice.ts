'use server';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { serverGateway } from '@/lib/ai/server';
import { getSession } from '@/lib/auth/session';
import { runPipeline } from '@/lib/pipeline/run';
import type { IndicatorDoc } from '@/lib/pipeline/types';
import { createClient } from '@/lib/supabase/server';

/** Who may practise: leaders, mentors, and HQ/admin running train-the-trainer sessions (not educators). */
const PRACTICE_ROLES = new Set(['leader', 'mentor', 'hq', 'admin']);
/** Each run calls the AI pipeline: cap runs per person (per server instance) so it cannot be used to run up costs. */
const RUNS_PER_HOUR = 20;
const recentRuns = new Map<string, number[]>();
function allowRun(userId: string, now = Date.now()): boolean {
  const kept = (recentRuns.get(userId) ?? []).filter((t) => now - t < 3_600_000);
  if (kept.length >= RUNS_PER_HOUR) return false;
  recentRuns.set(userId, [...kept, now]);
  return true;
}

const Note = z.object({ t: z.number().int().min(0).max(4 * 3600_000), text: z.string().trim().max(600).optional(), moment: z.boolean().optional() });

export type PracticeResult = {
  mode: 'ai' | 'offline';
  units: { id: string; text: string; start_ms: number; starred: boolean }[];
  tags: { unitId: string; code: string; name: string; level: number; valence: 'glow' | 'grow'; confidence: number }[];
  narrative: { glows: { text: string; evidence: number[] }[]; grows: { text: string; evidence: number[] }[]; next: { text: string; evidence: number[] } };
  cards: { title: string; tryTomorrow: string }[];
  toneFixes: number;
  redacted: number;
};

/**
 * Practice Studio (PRD M1 "Try a full observation on sample audio with no real data"; §14 train-the-
 * trainer exercises). Runs the real pipeline on a made-up session for a made-up educator and class.
 * NOTHING is written to the database: no observation, no tags, no notes.
 */
export async function runPractice(notes: z.input<typeof Note>[]): Promise<PracticeResult> {
  const items = z.array(Note).min(1).max(80).parse(notes);
  const session = await getSession();
  if (!session) throw new Error('Not signed in');
  if (!session.memberships.some((m) => PRACTICE_ROLES.has(m.role))) throw new Error('Practice Studio is for leaders and mentors');
  if (!allowRun(session.userId)) throw new Error('That is a lot of practice runs — please try again in a little while');
  const supabase = await createClient();
  const { data: docs } = await supabase
    .from('indicator')
    .select('id, code, name, subdomain_code, subdomain_name, level_descriptors, look_fors, framework_version!inner(status, framework!inner(code))')
    .eq('framework_version.status', 'active')
    .eq('framework_version.framework.code', 'QTT');

  // A made-up class roster, so practice shows names being replaced with "Child A/B" — plus the
  // leader's real class rosters (RLS: their own centres), in case a real child's name is typed in:
  // it must be replaced before anything reaches the AI model, exactly as in a real observation.
  const { data: real } = await supabase.from('class_roster').select('child_name, aliases').limit(2000);
  const roster = [{ child_name: 'Wei Ling', aliases: [] as string[] }, { child_name: 'Arjun', aliases: [] as string[] }, ...((real ?? []) as { child_name: string; aliases: string[] }[])];
  const captured = items.map((n, i) => ({ id: `p${i}`, kind: (n.moment ? 'moment' : 'note') as 'moment' | 'note', t_offset_ms: n.t, text: n.moment ? null : n.text ?? null, transcript: null }));
  const out = await runPipeline(
    {
      orgId: session.profile.org_id,
      observationId: 'practice',
      items: captured,
      roster,
      docs: (docs ?? []) as unknown as IndicatorDoc[],
      ctx: { focusIndicatorCodes: ['3.3.4'], goals: [], educatorFirstName: 'Sam', classLevel: 'K1', locale: session.profile.locale },
      lastLevels: '3.3.4: L1',
    },
    { gateway: serverGateway(), setStep: () => {}, newId: randomUUID },
  );
  const index = new Map(out.units.map((u, i) => [u.id, i + 1]));
  const ev = (ids: string[]) => ids.map((id) => index.get(id)).filter((x): x is number => !!x);
  const nameOf = new Map(((docs ?? []) as unknown as IndicatorDoc[]).map((d) => [d.code, d.name]));
  const raw = items.map((n) => n.text ?? '').join(' ');
  return {
    mode: out.mode,
    units: out.units.map((u) => ({ id: u.id, text: u.text, start_ms: u.start_ms, starred: u.starred })),
    tags: out.tags.map((t) => ({ unitId: t.unitId, code: t.indicator, name: nameOf.get(t.indicator) ?? t.indicator, level: t.level, valence: t.valence, confidence: t.confidence })),
    narrative: {
      glows: out.narrative.glows.map((s) => ({ text: s.text, evidence: ev(s.evidence_ids) })),
      grows: out.narrative.grows.map((s) => ({ text: s.text, evidence: ev(s.evidence_ids) })),
      next: { text: out.narrative.next_step.text, evidence: ev(out.narrative.next_step.evidence_ids) },
    },
    cards: out.cards.map((c) => ({ title: c.title, tryTomorrow: c.body.try_tomorrow })),
    toneFixes: out.toneFlags,
    redacted: roster.reduce((n, r) => n + (raw.match(new RegExp(`\\b${r.child_name}\\b`, 'g'))?.length ?? 0), 0),
  };
}
