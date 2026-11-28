/**
 * Living IDP version history (PRD M3 "Co-edit and confirm: both confirm. Every version is saved").
 * Pure, so the "what changed" summary is unit-tested.
 */
export type HistoryGoal = { code: string; name: string; current_level: number | null; target_level: number };

export type GoalChange =
  | { kind: 'added'; code: string; name: string; target: number }
  | { kind: 'removed'; code: string; name: string }
  | { kind: 'target'; code: string; name: string; from: number; to: number }
  | { kind: 'seen'; code: string; name: string; from: number | null; to: number | null };

/** What changed from one version to the next, goal by goal (keyed by indicator code). */
export function diffGoals(prev: HistoryGoal[], next: HistoryGoal[]): GoalChange[] {
  const before = new Map(prev.map((g) => [g.code, g]));
  const after = new Map(next.map((g) => [g.code, g]));
  const out: GoalChange[] = [];
  for (const g of next) {
    const p = before.get(g.code);
    if (!p) out.push({ kind: 'added', code: g.code, name: g.name, target: g.target_level });
    else {
      if (p.target_level !== g.target_level) out.push({ kind: 'target', code: g.code, name: g.name, from: p.target_level, to: g.target_level });
      if (p.current_level !== g.current_level) out.push({ kind: 'seen', code: g.code, name: g.name, from: p.current_level, to: g.current_level });
    }
  }
  for (const p of prev) if (!after.has(p.code)) out.push({ kind: 'removed', code: p.code, name: p.name });
  return out;
}

export type HistoryVersion = {
  id: string;
  version: number;
  status: 'draft' | 'active' | 'superseded';
  created_at: string;
  educator_confirmed_at: string | null;
  leader_confirmed_at: string | null;
  leader_name: string | null;
  goals: HistoryGoal[];
};

/** Newest first, each with its changes against the version before it (the first has none). */
export function withChanges(versions: HistoryVersion[]): (HistoryVersion & { changes: GoalChange[] | null })[] {
  const asc = [...versions].sort((a, b) => a.version - b.version);
  return asc.map((v, i) => ({ ...v, changes: i === 0 ? null : diffGoals(asc[i - 1].goals, v.goals) })).reverse();
}
