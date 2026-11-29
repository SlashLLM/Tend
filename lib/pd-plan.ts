/**
 * Centre PD plan (PRD M6 "Centre PD plan: combined demand for cohort training"). Pure, so the
 * grouping is unit-tested. Input is what a centre leader can already read under RLS: the learning
 * items on their educators' plans, and the plans' goals.
 */
export type PdActivity = {
  id: string; title: string; provider: string | null; tier: string; mode: string | null;
  hours: number | null; fee_sgd: number | null; fee_after_subsidy_sgd: number | null; funded: boolean; next_run: string | null;
};
export type PlanItem = { educator_id: string; status: 'proposed' | 'open' | 'done' | 'declined'; pd: PdActivity | null; goal_code: string };
export type PlanGoal = { educator_id: string; code: string; name: string };

export type CourseDemand = {
  pd: PdActivity;
  educators: number;   // distinct educators wanting it (not yet done)
  endorsed: number;    // of whom the leader already endorsed (status open)
  proposed: number;    // waiting for endorsement
  done: number;        // already completed
  hours: number;       // combined hours for the waiting cohort
  fee: number;         // combined fee for the waiting cohort (after subsidy when known)
  goals: string[];     // indicator codes it serves
};
export type UnmetGoal = { code: string; name: string; educators: number };

const round2 = (n: number) => Math.round(n * 100) / 100;

export function centrePdPlan(items: PlanItem[], goals: PlanGoal[]): { courses: CourseDemand[]; unmet: UnmetGoal[] } {
  const byPd = new Map<string, { pd: PdActivity; waiting: Map<string, 'open' | 'proposed'>; done: Set<string>; goals: Set<string> }>();
  for (const it of items) {
    if (!it.pd || it.status === 'declined') continue;
    const cur = byPd.get(it.pd.id) ?? { pd: it.pd, waiting: new Map(), done: new Set<string>(), goals: new Set<string>() };
    cur.goals.add(it.goal_code);
    if (it.status === 'done') cur.done.add(it.educator_id);
    else if (it.status === 'open' || cur.waiting.get(it.educator_id) !== 'open') cur.waiting.set(it.educator_id, it.status === 'open' ? 'open' : 'proposed');
    byPd.set(it.pd.id, cur);
  }
  const courses: CourseDemand[] = [...byPd.values()]
    .map(({ pd, waiting, done, goals: g }) => {
      const n = waiting.size;
      const unitFee = pd.fee_after_subsidy_sgd ?? pd.fee_sgd ?? 0;
      return {
        pd,
        educators: n,
        endorsed: [...waiting.values()].filter((s) => s === 'open').length,
        proposed: [...waiting.values()].filter((s) => s === 'proposed').length,
        done: done.size,
        hours: round2(n * (pd.hours ?? 0)),
        fee: round2(n * unitFee),
        goals: [...g].sort(),
      };
    })
    .filter((c) => c.educators > 0 || c.done > 0)
    .sort((a, b) => b.educators - a.educators || (a.pd.next_run ?? '9999').localeCompare(b.pd.next_run ?? '9999') || a.pd.title.localeCompare(b.pd.title));

  // Goals nobody has a learning activity for yet: demand a cohort course could meet.
  const covered = new Set(items.filter((i) => i.pd && i.status !== 'declined').map((i) => `${i.educator_id}:${i.goal_code}`));
  const unmetBy = new Map<string, { name: string; who: Set<string> }>();
  for (const g of goals) {
    if (covered.has(`${g.educator_id}:${g.code}`)) continue;
    const cur = unmetBy.get(g.code) ?? { name: g.name, who: new Set<string>() };
    cur.who.add(g.educator_id);
    unmetBy.set(g.code, cur);
  }
  const unmet = [...unmetBy.entries()]
    .map(([code, v]) => ({ code, name: v.name, educators: v.who.size }))
    .sort((a, b) => b.educators - a.educators || a.code.localeCompare(b.code));
  return { courses, unmet };
}

export function pdPlanCsv(courses: CourseDemand[]): string {
  const esc = (v: string | number | null) => {
    const s = v == null ? '' : String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const head = ['course', 'provider', 'tier', 'mode', 'next_run', 'educators_waiting', 'endorsed', 'proposed', 'done', 'combined_hours', 'combined_fee_sgd', 'funded', 'goals'];
  const rows = courses.map((c) => [c.pd.title, c.pd.provider, c.pd.tier, c.pd.mode, c.pd.next_run, c.educators, c.endorsed, c.proposed, c.done, c.hours, c.fee, c.pd.funded ? 'yes' : 'no', c.goals.join(' ')]);
  return [head, ...rows].map((r) => r.map(esc).join(',')).join('\n') + '\n';
}
