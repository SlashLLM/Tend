import { NextResponse, type NextRequest } from 'next/server';
import { cronAuthorised } from '@/lib/cron-auth';
import { pickNudges, type NudgeCard } from '@/lib/nudges';
import { createAdminClient } from '@/lib/supabase/admin';

export const dynamic = 'force-dynamic';

const DAY = 86_400_000;

/** Daily Vercel cron (see vercel.json): gentle "Did you get to try…?" nudges (PRD M5), at most 3 a week. */
export async function GET(req: NextRequest) {
  if (!cronAuthorised(req)) return NextResponse.json({ error: 'unauthorised' }, { status: 401 });
  const admin = createAdminClient();
  const now = Date.now();
  try {
    const { data: rows, error } = await admin
      .from('coaching_card')
      .select('id, educator_id, org_id, title, observation:observation_id!inner(shared_at)')
      .eq('status', 'approved')
      .not('educator_id', 'is', null)
      .gte('observation.shared_at', new Date(now - 22 * DAY).toISOString())
      .lte('observation.shared_at', new Date(now - 2 * DAY).toISOString());
    if (error) throw new Error(error.message);
    const cards: NudgeCard[] = ((rows ?? []) as unknown as { id: string; educator_id: string; org_id: string; title: string; observation: { shared_at: string } }[])
      .map((r) => ({ id: r.id, educator_id: r.educator_id, org_id: r.org_id, title: r.title, shared_at: r.observation.shared_at }));
    const cardIds = cards.map((c) => c.id);
    const [{ data: tried }, { data: past }] = await Promise.all([
      cardIds.length ? admin.from('strategy_attempt').select('coaching_card_id').in('coaching_card_id', cardIds) : Promise.resolve({ data: [] }),
      admin.from('notification').select('user_id, payload, created_at').eq('kind', 'nudge').gte('created_at', new Date(now - 30 * DAY).toISOString()),
    ]);
    const nudges = pickNudges(
      cards,
      new Set(((tried ?? []) as { coaching_card_id: string }[]).map((t) => t.coaching_card_id)),
      ((past ?? []) as { user_id: string; payload: { card_id?: string }; created_at: string }[]).map((p) => ({ educator_id: p.user_id, card_id: p.payload?.card_id ?? null, created_at: p.created_at })),
      now,
    );
    if (nudges.length) {
      const { error: e2 } = await admin.from('notification').insert(nudges.map((n) => ({ org_id: n.org_id, user_id: n.user_id, kind: 'nudge', payload: { card_id: n.card_id, title: n.title } })));
      if (e2) throw new Error(e2.message);
    }
    return NextResponse.json({ ok: true, eligible: cards.length, sent: nudges.length });
  } catch (e) {
    return NextResponse.json({ ok: false, error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}
