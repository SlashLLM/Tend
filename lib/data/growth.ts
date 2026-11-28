import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { ActionView } from '@/lib/peer';
import { indicatorLevels, indicatorLookFors, indicatorName, indicatorSubdomain, tscTitle } from '@/lib/i18n/content';

export type GoalView = {
  id: string;
  current_level: number | null;
  target_level: number;
  review_date: string | null;
  position: number;
  indicator: { id: string; code: string; name: string; subdomain_name: string; level_descriptors: Record<string, string>; look_fors: string[] };
  tsc: { code: string; title: string } | null;
  actions: ActionView[];
};
export type { ActionView, PeerSessionView } from '@/lib/peer';

export type IdpView = {
  id: string;
  lineage_id: string;
  version: number;
  status: 'draft' | 'active' | 'superseded';
  educator_id: string;
  centre_id: string;
  educator_confirmed_at: string | null;
  leader_confirmed_at: string | null;
  goals: GoalView[];
};

const GOAL_SELECT =
  'id, current_level, target_level, review_date, position, indicator:indicator_id(id, code, name, subdomain_name, level_descriptors, look_fors), tsc:tsc_id(code, title), actions:idp_action(id, description, status, source, endorsed_by, pd_activity_id, peer_user_id, completed_at, completion_note, cpd_minutes, created_at, peer:peer_user_id(full_name), peer_sessions:peer_observation(id, status, proposed_at, scheduled_at, peer_note, noticed, will_try, created_at))';

/** Framework text of a goal in the reader's language (the stored English stays the source). */
export function localizeGoal(g: GoalView, locale: string): GoalView {
  const i = g.indicator;
  return {
    ...g,
    indicator: {
      ...i,
      name: indicatorName(locale, i.code, i.name),
      subdomain_name: indicatorSubdomain(locale, i.code, i.subdomain_name),
      level_descriptors: indicatorLevels(locale, i.code, i.level_descriptors),
      look_fors: indicatorLookFors(locale, i.code, i.look_fors),
    },
    tsc: g.tsc ? { ...g.tsc, title: tscTitle(locale, g.tsc.code, g.tsc.title) } : null,
  };
}

/** Latest active and latest draft plan for an educator (both may exist while revising). Pass `locale` to localize framework text. */
export async function loadPlans(supabase: SupabaseClient, educatorId: string, locale = 'en') {
  const { data } = await supabase
    .from('idp')
    .select(`id, lineage_id, version, status, educator_id, centre_id, educator_confirmed_at, leader_confirmed_at, goals:idp_goal(${GOAL_SELECT})`)
    .eq('educator_id', educatorId)
    .in('status', ['draft', 'active'])
    .order('version', { ascending: false });
  const plans = ((data ?? []) as unknown as IdpView[]).map((p) => ({ ...p, goals: [...p.goals].sort((a, b) => a.position - b.position).map((g) => localizeGoal(g, locale)) }));
  return { active: plans.find((p) => p.status === 'active') ?? null, draft: plans.find((p) => p.status === 'draft') ?? null };
}

export async function loadLnaState(supabase: SupabaseClient, educatorId: string) {
  const { data } = await supabase
    .from('lna_attempt')
    .select('id, status, started_at, completed_at, result:lna_result(strengths, growth_areas, suggested_goals, summary, agreement)')
    .eq('educator_id', educatorId)
    .order('started_at', { ascending: false });
  // Prefer the latest completed analysis (it carries the snapshot); otherwise the open one.
  const rows = (data ?? []) as { status: string }[];
  const pick = rows.find((r) => r.status === 'completed') ?? rows[0] ?? null;
  return pick as null | {
    id: string; status: 'in_progress' | 'completed'; started_at: string; completed_at: string | null;
    result: null | { strengths: { subdomain: string; level: number; skill: string }[]; growth_areas: { subdomain: string; level: number; skill: string }[]; suggested_goals: unknown[]; summary: string | null; agreement: string | null };
  };
}

/**
 * Observed levels over time for one indicator (only what this user may see under RLS). Matched by the
 * indicator's CODE, so history carries over when a new framework version is activated (PRD M8: records
 * keep the version they were made with; plans move to the new one).
 */
export async function loadTrajectory(supabase: SupabaseClient, educatorId: string, indicatorId: string) {
  const { data: ind } = await supabase.from('indicator').select('code, framework_version:framework_version_id(framework_id)').eq('id', indicatorId).maybeSingle();
  const code = ind?.code;
  const frameworkId = (ind?.framework_version as unknown as { framework_id: string } | null)?.framework_id;
  if (!code || !frameworkId) return [];
  const { data } = await supabase
    .from('tag')
    .select('level, valence, indicator:indicator_id!inner(code, framework_version!inner(framework_id)), observation:observation_id!inner(id, scheduled_at, educator_id, status), evidence:evidence_unit_id(text, start_ms)')
    .eq('indicator.code', code)
    .eq('indicator.framework_version.framework_id', frameworkId)
    .eq('state', 'accepted')
    .eq('observation.educator_id', educatorId)
    .in('observation.status', ['shared', 'acknowledged', 'discussed']);
  const rows = ((data ?? []) as unknown as { level: number; valence: string; observation: { id: string; scheduled_at: string }; evidence: { text: string; start_ms: number } | null }[])
    .map((r) => ({ at: r.observation.scheduled_at, level: r.level, valence: r.valence, observationId: r.observation.id, text: r.evidence?.text ?? '', ms: r.evidence?.start_ms ?? 0 }))
    .sort((a, b) => a.at.localeCompare(b.at));
  return rows;
}

/** Every version of the educator's plan (draft, active, superseded) for the history view. RLS: the educator and their centre leader. */
export async function loadPlanHistory(supabase: SupabaseClient, educatorId: string, locale = 'en') {
  const { data } = await supabase
    .from('idp')
    .select('id, lineage_id, version, status, created_at, educator_confirmed_at, leader_confirmed_at, leader:leader_confirmed_by(full_name), goals:idp_goal(position, current_level, target_level, indicator:indicator_id(code, name))')
    .eq('educator_id', educatorId)
    .order('created_at', { ascending: false })
    .limit(40);
  type Row = {
    id: string; lineage_id: string; version: number; status: 'draft' | 'active' | 'superseded'; created_at: string; educator_confirmed_at: string | null; leader_confirmed_at: string | null;
    leader: { full_name: string } | null;
    goals: { position: number; current_level: number | null; target_level: number; indicator: { code: string; name: string } }[];
  };
  const rows = (data ?? []) as unknown as Row[];
  // One plan's story: the newest lineage only (a fresh needs analysis can start a new plan at v1).
  const lineage = rows[0]?.lineage_id;
  return rows.filter((r) => r.lineage_id === lineage).sort((a, b) => b.version - a.version).map((r) => ({
    id: r.id, version: r.version, status: r.status, created_at: r.created_at, educator_confirmed_at: r.educator_confirmed_at, leader_confirmed_at: r.leader_confirmed_at,
    leader_name: r.leader?.full_name ?? null,
    goals: [...r.goals].sort((a, b) => a.position - b.position).map((x) => ({ code: x.indicator.code, name: indicatorName(locale, x.indicator.code, x.indicator.name), current_level: x.current_level, target_level: x.target_level })),
  }));
}
