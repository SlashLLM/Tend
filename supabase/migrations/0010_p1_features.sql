-- Tend · 0010 P1 features (PRD §7, pilot scope)
--   1. Centre settings: TRUE values lens; delete raw media right after approval (centre's choice)
--   2. Class consents set by the leader (parental media, ambient classroom audio), logged
--   3. Ambient classroom audio: only for classes with consent on file
--   4. Mentor rules: which educators a mentor may observe; mentors hand drafts to the leader
--   5. Data requests (PDPA access & correction)
--   6. Champion dashboard (onboarding progress per centre, counts only)
--   7. Development summary shared with the leader only with the educator's consent
--   8. Framework re-map records

-- ───────────── 1. centre settings ─────────────
alter table public.centre add column if not exists true_lens boolean not null default false;
alter table public.centre add column if not exists delete_media_on_approval boolean not null default false;

create or replace function public.set_centre_settings(p_centre uuid, p_true_lens boolean, p_delete_media_on_approval boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not app.is_leader(p_centre) then raise exception 'only a centre leader can change centre settings'; end if;
  update public.centre set true_lens = p_true_lens, delete_media_on_approval = p_delete_media_on_approval where id = p_centre;
  insert into public.audit_log (org_id, actor_id, action, entity, entity_id, detail)
  values (app.my_org(), auth.uid(), 'settings_change', 'centre', p_centre,
          jsonb_build_object('true_lens', p_true_lens, 'delete_media_on_approval', p_delete_media_on_approval));
end $$;

-- ───────────── 2. class consents ─────────────
create or replace function public.set_class_consent(p_class uuid, p_media boolean, p_ambient boolean)
returns void language plpgsql security definer set search_path = public as $$
declare c public.class;
begin
  select * into c from public.class where id = p_class;
  if c.id is null or not app.is_leader(c.centre_id) then raise exception 'only a centre leader can record consent'; end if;
  update public.class set parental_media_consent = p_media, ambient_audio_consent = p_ambient where id = p_class;
  insert into public.audit_log (org_id, actor_id, action, entity, entity_id, detail)
  values (c.org_id, auth.uid(), 'consent_change', 'class', p_class,
          jsonb_build_object('parental_media_consent', p_media, 'ambient_audio_consent', p_ambient));
end $$;

-- ───────────── 3. ambient classroom audio ─────────────
alter table public.capture_item drop constraint if exists capture_item_kind_check;
alter table public.capture_item add constraint capture_item_kind_check
  check (kind in ('audio_chunk','ambient_chunk','photo','note','moment','video'));

-- Ambient audio may be inserted only when the observed class has ambient-audio consent on file.
drop policy if exists capture_insert on public.capture_item;
create policy capture_insert on public.capture_item for insert to authenticated
  with check (app.can_lead_obs(observation_id)
              and exists (select 1 from public.observation o where o.id = observation_id and o.status = 'capturing')
              and (kind <> 'ambient_chunk' or exists (
                    select 1 from public.observation o join public.class c on c.id = o.class_id
                     where o.id = observation_id and c.ambient_audio_consent)));

-- ───────────── 4. mentor rules ─────────────
create table if not exists public.mentor_rule (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organisation(id) on delete cascade,
  centre_id uuid not null references public.centre(id) on delete cascade,
  mentor_id uuid not null references public.app_user(id) on delete cascade,
  educator_ids uuid[] not null default '{}',
  updated_by uuid references public.app_user(id),
  updated_at timestamptz not null default now(),
  unique (mentor_id, centre_id)
);
alter table public.mentor_rule enable row level security;
create policy mentor_rule_read on public.mentor_rule for select to authenticated
  using (mentor_id = auth.uid() or app.is_leader(centre_id));
grant select on public.mentor_rule to authenticated;

create or replace function app.mentor_may_observe(p_educator uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.mentor_rule r
    join public.membership m on m.user_id = r.mentor_id and m.centre_id = r.centre_id and m.role = 'mentor'
    where r.mentor_id = auth.uid() and r.centre_id = app.educator_centre(p_educator) and p_educator = any (r.educator_ids)
  )
$$;

create or replace function public.set_mentor_rule(p_mentor uuid, p_centre uuid, p_educators uuid[])
returns void language plpgsql security definer set search_path = public as $$
begin
  if not app.is_leader(p_centre) then raise exception 'only a centre leader can set mentor rules'; end if;
  if not exists (select 1 from public.membership where user_id = p_mentor and centre_id = p_centre and role = 'mentor') then
    raise exception 'that person is not a mentor at this centre';
  end if;
  if exists (select 1 from unnest(coalesce(p_educators, '{}')) e where app.educator_centre(e) is distinct from p_centre) then
    raise exception 'mentors can only observe educators of their own centre';
  end if;
  insert into public.mentor_rule (org_id, centre_id, mentor_id, educator_ids, updated_by, updated_at)
  values (app.my_org(), p_centre, p_mentor, coalesce(p_educators, '{}'), auth.uid(), now())
  on conflict (mentor_id, centre_id) do update set educator_ids = excluded.educator_ids, updated_by = auth.uid(), updated_at = now();
  insert into public.audit_log (org_id, actor_id, subject_user_id, action, entity, entity_id, detail)
  values (app.my_org(), auth.uid(), p_mentor, 'settings_change', 'mentor_rule', p_mentor, jsonb_build_object('educators', coalesce(array_length(p_educators, 1), 0)));
end $$;

-- Scheduling: a centre leader, or a mentor for the educators the leader allowed. Requests stay with leaders.
create or replace function public.schedule_observation(
  p_educator uuid, p_scheduled_at timestamptz, p_duration_min int default 20,
  p_class uuid default null, p_title text default null, p_request uuid default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_centre uuid; v_id uuid; v_fv uuid; r public.observation_request; v_leader boolean;
begin
  v_centre := app.educator_centre(p_educator);
  if v_centre is null then raise exception 'educator has no centre'; end if;
  v_leader := app.is_leader(v_centre);
  if not v_leader and not app.mentor_may_observe(p_educator) then
    raise exception 'only a centre leader, or a mentor the leader allowed, can schedule this observation';
  end if;
  if p_request is not null then
    if not v_leader then raise exception 'only a centre leader can answer requests'; end if;
    select * into r from public.observation_request where id = p_request for update;
    if not found or r.status <> 'open' or r.educator_id <> p_educator or r.centre_id <> v_centre then
      raise exception 'that request is no longer open';
    end if;
  end if;
  select fv.id into v_fv from public.framework_version fv join public.framework f on f.id = fv.framework_id
   where f.code = 'QTT' and fv.status = 'active' order by fv.activated_at desc nulls last limit 1;
  insert into public.observation (org_id, centre_id, educator_id, observer_id, class_id, scheduled_at,
                                  duration_min, title, framework_version_id)
  values (app.my_org(), v_centre, p_educator, auth.uid(), p_class, p_scheduled_at, p_duration_min, p_title, v_fv)
  returning id into v_id;
  if p_request is not null then
    update public.observation_request
       set status = 'scheduled', observation_id = v_id, decided_by = auth.uid(), decided_at = now()
     where id = p_request;
  end if;
  insert into public.notification (org_id, user_id, kind, payload)
  values (app.my_org(), p_educator, 'observation_scheduled', jsonb_build_object('observation_id', v_id));
  return v_id;
end $$;

-- A mentor's draft goes to the centre's leaders for approval (approve_and_share stays leader-only).
create or replace function public.hand_to_leader(p_obs uuid, p_note text default null)
returns void language plpgsql security definer set search_path = public as $$
declare o public.observation;
begin
  select * into o from public.observation where id = p_obs;
  if o.id is null or o.observer_id <> auth.uid() then raise exception 'only the observer can hand this over'; end if;
  if o.status not in ('ai_draft','in_review') then raise exception 'nothing to hand over (status %)', o.status; end if;
  update public.observation set status = 'in_review' where id = p_obs;
  insert into public.notification (org_id, user_id, kind, payload)
  select o.org_id, m.user_id, 'draft_for_approval', jsonb_build_object('observation_id', p_obs, 'from', auth.uid(), 'note', left(coalesce(p_note, ''), 300))
    from public.membership m where m.centre_id = o.centre_id and m.role = 'leader';
end $$;

-- ───────────── 5. data requests (PDPA) ─────────────
create table if not exists public.data_request (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organisation(id) on delete cascade,
  user_id uuid not null references public.app_user(id) on delete cascade,
  kind text not null check (kind in ('export','correction')),
  body text check (length(body) <= 2000),
  status text not null default 'open' check (status in ('open','done','declined')),
  response text check (length(response) <= 2000),
  created_at timestamptz not null default now(),
  resolved_at timestamptz,
  resolved_by uuid references public.app_user(id)
);
alter table public.data_request enable row level security;
create policy data_request_own_read on public.data_request for select to authenticated using (user_id = auth.uid());
create policy data_request_own_insert on public.data_request for insert to authenticated
  with check (user_id = auth.uid() and org_id = app.my_org() and resolved_at is null and resolved_by is null
              and (status = 'open' or (kind = 'export' and status = 'done')));
create policy data_request_admin on public.data_request for select to authenticated
  using (org_id = app.my_org() and app.has_org_role(array['admin']));
grant select, insert on public.data_request to authenticated;

create or replace function public.resolve_data_request(p_id uuid, p_status text, p_response text default null)
returns void language plpgsql security definer set search_path = public as $$
declare d public.data_request;
begin
  if not app.has_org_role(array['admin']) then raise exception 'only an admin can resolve data requests'; end if;
  if p_status not in ('done','declined') then raise exception 'status must be done or declined'; end if;
  select * into d from public.data_request where id = p_id and org_id = app.my_org() for update;
  if d.id is null then raise exception 'request not found'; end if;
  update public.data_request set status = p_status, response = left(p_response, 2000), resolved_at = now(), resolved_by = auth.uid() where id = p_id;
  insert into public.notification (org_id, user_id, kind, payload)
  values (d.org_id, d.user_id, 'data_request_resolved', jsonb_build_object('request_id', p_id, 'status', p_status));
  insert into public.audit_log (org_id, actor_id, subject_user_id, action, entity, entity_id, detail)
  values (d.org_id, auth.uid(), d.user_id, 'data_request_' || p_status, 'data_request', p_id, null);
end $$;

-- ───────────── 6. champion dashboard ─────────────
-- Onboarding progress per centre for HQ / admin. Counts of people only: no answers, plans or notes.
create or replace function public.champion_progress()
returns table (centre_id uuid, centre_name text, people int, onboarded int, toured int, lna_done int, plan_active int,
               observed int, active_21d int)
language sql stable security definer set search_path = public as $$
  with mine as (
    select c.id, c.name from public.centre c
     where c.org_id = app.my_org() and app.has_org_role(array['hq','admin'])
  ),
  people as (
    select distinct m.centre_id, m.user_id, m.role from public.membership m join mine on mine.id = m.centre_id
  )
  select mine.id, mine.name,
    (select count(distinct p.user_id) from people p where p.centre_id = mine.id)::int,
    (select count(distinct p.user_id) from people p join public.app_user u on u.id = p.user_id where p.centre_id = mine.id and u.onboarded_at is not null)::int,
    (select count(distinct p.user_id) from people p join public.feedback_event f on f.user_id = p.user_id and f.kind = 'tour_complete' where p.centre_id = mine.id)::int,
    (select count(distinct a.educator_id) from public.lna_attempt a join people p on p.user_id = a.educator_id and p.centre_id = mine.id where a.status = 'completed')::int,
    (select count(distinct i.educator_id) from public.idp i where i.centre_id = mine.id and i.status = 'active')::int,
    (select count(distinct o.educator_id) from public.observation o where o.centre_id = mine.id and o.status in ('shared','acknowledged','discussed'))::int,
    (select count(distinct x.uid) from (
        select r.educator_id uid from public.educator_response r join public.observation o on o.id = r.observation_id where o.centre_id = mine.id and r.created_at > now() - interval '21 days'
        union select s.educator_id from public.strategy_attempt s where s.centre_id = mine.id and s.created_at > now() - interval '21 days'
        union select rf.educator_id from public.reflection rf where rf.centre_id = mine.id and rf.created_at > now() - interval '21 days'
        union select o.observer_id from public.observation o where o.centre_id = mine.id and o.created_at > now() - interval '21 days'
      ) x)::int
  from mine order by mine.name
$$;
revoke execute on function public.champion_progress() from anon;

-- ───────────── 7. development summary share ─────────────
-- Leaders may see that an educator consented to share their development summary (and nothing else of consent).
create policy consent_leader_summary on public.consent for select to authenticated
  using (kind = 'summary_share' and revoked_at is null and app.is_leader(app.educator_centre(user_id)));

-- ───────────── 8. framework re-map records ─────────────
create table if not exists public.framework_remap (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organisation(id) on delete cascade,
  framework_code text not null,
  from_version_id uuid references public.framework_version(id),
  to_version_id uuid not null references public.framework_version(id),
  mapping jsonb not null,          -- {"old code": "new code" | null}
  impact jsonb not null,           -- counts at approval time
  approved_by uuid references public.app_user(id),
  approved_at timestamptz not null default now()
);
alter table public.framework_remap enable row level security;
create policy framework_remap_read on public.framework_remap for select to authenticated
  using (org_id = app.my_org() and app.has_org_role(array['hq','admin']));
grant select on public.framework_remap to authenticated;
