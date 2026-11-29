/**
 * Gentle nudges (PRD M5: "'Did you get to try…?' at most 3 a week"; §9 "Calm technology: few
 * notifications"). Pure, so the limits are unit-tested; a daily cron writes the chosen ones as
 * notifications.
 *
 * A coaching card earns a nudge when it was shared with the educator 2–21 days ago, nobody logged
 * "Tried it" for it, and it was never nudged before. Each educator gets at most one nudge a day
 * (the job runs daily) and at most `perWeek` in any 7 days.
 */
export type NudgeCard = { id: string; educator_id: string; org_id: string; title: string; shared_at: string };
export type PastNudge = { educator_id: string; card_id: string | null; created_at: string };
export type Nudge = { org_id: string; user_id: string; card_id: string; title: string };

const DAY = 86_400_000;

export function pickNudges(
  cards: NudgeCard[],
  triedCardIds: Set<string>,
  past: PastNudge[],
  now: number,
  opts: { perWeek?: number; minDays?: number; maxDays?: number } = {},
): Nudge[] {
  const perWeek = opts.perWeek ?? 3;
  const minAge = (opts.minDays ?? 2) * DAY;
  const maxAge = (opts.maxDays ?? 21) * DAY;
  const nudgedCards = new Set(past.map((p) => p.card_id).filter(Boolean) as string[]);
  const thisWeek = new Map<string, number>();
  for (const p of past) if (now - new Date(p.created_at).getTime() < 7 * DAY) thisWeek.set(p.educator_id, (thisWeek.get(p.educator_id) ?? 0) + 1);

  const out: Nudge[] = [];
  const chosen = new Set<string>();
  // Oldest eligible card first: it is the one closest to being forgotten.
  for (const c of [...cards].sort((a, b) => a.shared_at.localeCompare(b.shared_at))) {
    const age = now - new Date(c.shared_at).getTime();
    if (age < minAge || age > maxAge) continue;
    if (triedCardIds.has(c.id) || nudgedCards.has(c.id) || chosen.has(c.educator_id)) continue;
    if ((thisWeek.get(c.educator_id) ?? 0) >= perWeek) continue;
    out.push({ org_id: c.org_id, user_id: c.educator_id, card_id: c.id, title: c.title });
    chosen.add(c.educator_id);
  }
  return out;
}
