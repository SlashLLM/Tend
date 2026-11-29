import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';

/**
 * Everything Tend holds about the signed-in person (PDPA access obligation, PRD §11: "Educators see all
 * their data … export within 30 days" — here it is immediate). Read AS the person, so RLS decides:
 * unapproved AI drafts are not theirs to read yet and are left out; their private reflections are in.
 */
export async function collectPersonalData(supabase: SupabaseClient, userId: string) {
  const one = async (table: string, column: string, select = '*') => {
    const { data, error } = await supabase.from(table).select(select).eq(column, userId);
    return error ? { error: error.message } : (data ?? []);
  };
  const ids = (rows: unknown, key = 'id') => (Array.isArray(rows) ? (rows as Record<string, string>[]).map((r) => r[key]) : []);
  const within = async (table: string, column: string, values: string[], select = '*') => {
    if (!values.length) return [];
    const { data, error } = await supabase.from(table).select(select).in(column, values);
    return error ? { error: error.message } : (data ?? []);
  };

  const [profile, memberships, educatorProfile, consents, notifications, dataRequests, lnaAttempts, idps, observations, responses, reflections, attempts, threads, digests, accessLog] =
    await Promise.all([
      one('app_user', 'id', 'id, full_name, email, locale, text_scale, onboarded_at, created_at'),
      one('membership', 'user_id', 'role, centre_id, created_at'),
      one('educator_profile', 'user_id'),
      one('consent', 'user_id'),
      one('notification', 'user_id'),
      one('data_request', 'user_id'),
      one('lna_attempt', 'educator_id'),
      one('idp', 'educator_id'),
      one('observation', 'educator_id', 'id, title, status, scheduled_at, focus_goal_ids, focus_note, approved_at, shared_at'),
      one('educator_response', 'educator_id'),
      one('reflection', 'educator_id'),
      one('strategy_attempt', 'educator_id'),
      one('coach_thread', 'educator_id'),
      one('coach_digest', 'educator_id'),
      one('audit_log', 'subject_user_id', 'action, entity, entity_id, created_at'),
    ]);
  const obsIds = ids(observations);
  const [lnaAnswers, lnaResults, goals, narratives, evidence, tags, cards, debriefs, messages] = await Promise.all([
    within('lna_answer', 'attempt_id', ids(lnaAttempts)),
    within('lna_result', 'attempt_id', ids(lnaAttempts)),
    within('idp_goal', 'idp_id', ids(idps), '*, actions:idp_action(*)'),
    within('narrative', 'observation_id', obsIds, 'observation_id, version, content, is_final, created_at'),
    within('evidence_unit', 'observation_id', obsIds, 'observation_id, idx, text, start_ms, end_ms'),
    within('tag', 'observation_id', obsIds, 'observation_id, level, valence, confidence, state, indicator:indicator_id(code, name)'),
    within('coaching_card', 'observation_id', obsIds, 'observation_id, title, body, status'),
    within('debrief', 'observation_id', obsIds),
    within('coach_message', 'thread_id', ids(threads), 'thread_id, role, content, created_at'),
  ]);

  return {
    exported_at: new Date().toISOString(),
    notes: [
      'This is the information Tend holds about you that you are allowed to see.',
      'Growth notes appear here once your Centre Leader has shared them. Raw audio and photos are not included: they are deleted on a schedule and never shown to you.',
    ],
    profile, memberships, educator_profile: educatorProfile, consents, notifications, data_requests: dataRequests,
    needs_analysis: { attempts: lnaAttempts, answers: lnaAnswers, results: lnaResults },
    development_plans: { versions: idps, goals },
    observations: { observations, growth_notes: narratives, evidence, tags, coaching_cards: cards, your_responses: responses, debriefs },
    reflections, tried_it: attempts, coach: { threads, messages, weekly_digests: digests },
    who_accessed_your_records: accessLog,
  };
}
