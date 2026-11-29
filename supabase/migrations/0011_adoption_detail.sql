-- Tend · 0011 adoption KPI detail (PRD §3: "Adoption — time to first action per role, tour completion,
-- week-3 use"). The headline value is unchanged (active in the last 21 days); the detail is added.

create or replace function public.sandbox_metrics(p_centre uuid default null, p_baseline_minutes numeric default 90)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_scope uuid[]; v_lna numeric; v_wer numeric; v_doc numeric; v_tag numeric; v_interp numeric; v_strat numeric; v_adopt numeric;
  v_tour numeric; v_first_edu numeric; v_first_lead numeric; v_week3 numeric; v_people int;
  v_n_lna int; v_n_obs int; v_n_tag int; v_hours numeric;
begin
  if p_centre is not null then
    if not (app.is_leader(p_centre) or app.has_org_role(array['hq','admin'])) then raise exception 'not allowed'; end if;
    v_scope := array[p_centre];
  else
    if not app.has_org_role(array['hq','admin']) then raise exception 'not allowed'; end if;
    select array_agg(id) into v_scope from public.centre where org_id = app.my_org();
  end if;

  select avg((agreement = 'yes')::int), count(*) into v_lna, v_n_lna from public.lna_result where centre_id = any (v_scope) and agreement is not null;
  select avg(transcript_wer) into v_wer from public.observation where centre_id = any (v_scope) and transcript_wer is not null;
  select percentile_cont(0.5) within group (order by review_active_ms / 60000.0), count(*) into v_doc, v_n_obs
    from public.observation where centre_id = any (v_scope) and approved_at is not null and review_active_ms > 0;
  select avg((e.action = 'accept')::int), count(*) into v_tag, v_n_tag
    from public.tag_event e join public.tag t on t.id = e.tag_id join public.observation o on o.id = t.observation_id
    where o.centre_id = any (v_scope) and t.source = 'ai';
  select avg((edit_ratio < 0.15)::int) into v_interp from public.observation where centre_id = any (v_scope) and edit_ratio is not null;
  select count(distinct s.educator_id)::numeric / nullif(count(distinct o.educator_id), 0) into v_strat
    from public.observation o left join public.strategy_attempt s on s.educator_id = o.educator_id
    where o.centre_id = any (v_scope) and o.status in ('shared','acknowledged','discussed');
  select count(distinct u)::numeric / nullif((select count(*) from public.educator_profile where centre_id = any (v_scope)), 0) into v_adopt
    from (
      select r.educator_id u from public.educator_response r join public.observation o on o.id = r.observation_id
        where o.centre_id = any (v_scope) and r.created_at > now() - interval '21 days'
      union select educator_id from public.strategy_attempt where centre_id = any (v_scope) and created_at > now() - interval '21 days'
      union select educator_id from public.reflection where centre_id = any (v_scope) and created_at > now() - interval '21 days'
    ) x;
  -- Adoption detail (PRD §3 "Adoption: time to first action per role, tour completion, week-3 use").
  with people as (
    select distinct m.user_id, m.role, u.onboarded_at
      from public.membership m join public.app_user u on u.id = m.user_id
     where m.centre_id = any (v_scope) and m.role in ('educator','leader','mentor')
  ),
  acts as (   -- an educator's own actions, and a leader's/mentor's observations
    select r.educator_id uid, r.created_at at from public.educator_response r
    union all select educator_id, created_at from public.strategy_attempt
    union all select educator_id, created_at from public.reflection
    union all select educator_id, started_at from public.lna_attempt
    union all select observer_id, created_at from public.observation
  ),
  firsts as (
    select p.user_id, p.role, p.onboarded_at, min(a.at) filter (where a.at >= p.onboarded_at) first_at
      from people p left join acts a on a.uid = p.user_id group by p.user_id, p.role, p.onboarded_at
  )
  select
    null::numeric, -- tour completion is computed just below
    percentile_cont(0.5) within group (order by extract(epoch from (first_at - onboarded_at)) / 86400) filter (where role = 'educator' and first_at is not null),
    percentile_cont(0.5) within group (order by extract(epoch from (first_at - onboarded_at)) / 86400) filter (where role in ('leader','mentor') and first_at is not null),
    count(*)::int
  into v_tour, v_first_edu, v_first_lead, v_people
  from firsts;
  select count(distinct f.user_id)::numeric / nullif(count(distinct p.user_id), 0) into v_tour
    from (select distinct user_id from public.membership where centre_id = any (v_scope) and role in ('educator','leader','mentor')) p
    left join public.feedback_event f on f.user_id = p.user_id and f.kind = 'tour_complete';
  -- week-3 use: of people onboarded at least 21 days ago, the share active in days 14–21
  with w as (
    select distinct m.user_id, u.onboarded_at from public.membership m join public.app_user u on u.id = m.user_id
     where m.centre_id = any (v_scope) and m.role in ('educator','leader','mentor') and u.onboarded_at < now() - interval '21 days'
  ), acts as (
    select r.educator_id uid, r.created_at at from public.educator_response r
    union all select educator_id, created_at from public.strategy_attempt
    union all select educator_id, created_at from public.reflection
    union all select observer_id, created_at from public.observation
  )
  select count(distinct w.user_id) filter (where exists (
           select 1 from acts a where a.uid = w.user_id and a.at >= w.onboarded_at + interval '14 days' and a.at < w.onboarded_at + interval '21 days'))::numeric
         / nullif(count(distinct w.user_id), 0)
    into v_week3 from w;
  select coalesce(sum(greatest(0, p_baseline_minutes - review_active_ms / 60000.0)) / 60, 0) into v_hours
    from public.observation where centre_id = any (v_scope) and approved_at is not null and approved_at > date_trunc('quarter', now());

  return jsonb_build_object(
    'lna_agreement',            jsonb_build_object('value', round(v_lna, 3), 'target', 0.85, 'n', v_n_lna),
    'transcription_accuracy',   jsonb_build_object('value', round(1 - v_wer, 3), 'target', 0.95),
    'documentation_minutes',    jsonb_build_object('value', round(v_doc, 1), 'baseline', p_baseline_minutes,
                                                   'reduction', round(1 - v_doc / p_baseline_minutes, 3), 'target', 0.70, 'n', v_n_obs),
    'tagging_accuracy',         jsonb_build_object('value', round(v_tag, 3), 'target', 0.70, 'n', v_n_tag),
    'interpretation_acceptance',jsonb_build_object('value', round(v_interp, 3), 'target', 0.70),
    'strategy_application',     jsonb_build_object('value', round(v_strat, 3), 'target', 0.70),
    'adoption',                 jsonb_build_object('value', round(v_adopt, 3), 'target', 0.80,
                                                   'tour_completion', round(v_tour, 3),
                                                   'first_action_days', jsonb_build_object('educator', round(v_first_edu::numeric, 1), 'leader', round(v_first_lead::numeric, 1)),
                                                   'week3_active', round(v_week3, 3)),
    'hours_saved_this_term',    round(v_hours, 1)
  );
end $$;
