import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import { indicatorName } from '@/lib/i18n/content';
import { centrePdPlan, type PdActivity, type PlanItem } from '@/lib/pd-plan';

/** Learning items and goals on the centre's current plans (active or being revised), read as the leader (RLS). */
export async function loadCentrePdPlan(supabase: SupabaseClient, centreId: string, locale = 'en') {
  const [{ data: actions }, { data: goals }] = await Promise.all([
    supabase
      .from('idp_action')
      .select('status, pd:pd_activity_id(id, title, provider, tier, mode, hours, fee_sgd, fee_after_subsidy_sgd, funded, next_run), goal:idp_goal_id!inner(indicator:indicator_id(code), idp:idp_id!inner(educator_id, centre_id, status))')
      .eq('goal.idp.centre_id', centreId)
      .in('goal.idp.status', ['active', 'draft']),
    supabase
      .from('idp_goal')
      .select('indicator:indicator_id(code, name), idp:idp_id!inner(educator_id, centre_id, status)')
      .eq('idp.centre_id', centreId)
      .eq('idp.status', 'active'),
  ]);
  type A = { status: PlanItem['status']; pd: PdActivity | null; goal: { indicator: { code: string }; idp: { educator_id: string } } };
  type G = { indicator: { code: string; name: string }; idp: { educator_id: string } };
  return centrePdPlan(
    ((actions ?? []) as unknown as A[]).map((a) => ({ educator_id: a.goal.idp.educator_id, status: a.status, pd: a.pd, goal_code: a.goal.indicator.code })),
    ((goals ?? []) as unknown as G[]).map((g) => ({ educator_id: g.idp.educator_id, code: g.indicator.code, name: indicatorName(locale, g.indicator.code, g.indicator.name) })),
  );
}
