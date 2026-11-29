-- Agape TRUE values-lens tags are read-only context for the leader (PRD M4: "shown in review only;
-- never changes QTT levels"). approve_and_share used to accept every untouched confident suggestion,
-- which turned lens tags into accepted level-1 tags that QTT readers then counted. Only tags outside
-- the TRUE framework are now accepted or dropped on approval; lens tags stay as they were.

create or replace function app.is_values_lens_tag(p_framework_version uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.framework_version fv join public.framework f on f.id = fv.framework_id
     where fv.id = p_framework_version and f.code = 'TRUE'
  )
$$;

create or replace function public.approve_and_share(p_obs uuid, p_content jsonb, p_edit_ratio numeric,
                                                    p_review_active_ms bigint default 0)
returns void language plpgsql security definer set search_path = public as $$
declare o public.observation; v_next int;
begin
  select * into o from public.observation where id = p_obs for update;
  if o.id is null then raise exception 'observation not found'; end if;
  if not app.is_leader(o.centre_id) then raise exception 'only a centre leader can approve'; end if;
  if o.status not in ('ai_draft','in_review') then raise exception 'nothing to approve (status %)', o.status; end if;
  if p_content is null or jsonb_typeof(p_content -> 'glows') <> 'array' or jsonb_typeof(p_content -> 'grows') <> 'array'
     or p_content -> 'next_step' is null then
    raise exception 'feedback must contain glows, grows and a next_step';
  end if;
  if p_edit_ratio is null or p_edit_ratio < 0 or p_edit_ratio > 1 then raise exception 'edit_ratio must be 0–1'; end if;

  select coalesce(max(version), 0) + 1 into v_next from public.narrative where observation_id = p_obs;
  update public.narrative set is_final = false where observation_id = p_obs;
  insert into public.narrative (org_id, observation_id, version, author, content, is_final, created_by)
  values (o.org_id, p_obs, v_next, 'leader', p_content, true, auth.uid());

  -- Untouched AI suggestions: confident ones (shown ticked) are accepted, "possible" ones (<0.55) are dropped.
  -- Values-lens tags are not QTT evidence and are left alone.
  update public.tag set state = case when confidence >= 0.55 then 'accepted' else 'rejected' end
   where observation_id = p_obs and state = 'suggested' and not app.is_values_lens_tag(framework_version_id);
  update public.coaching_card set status = 'approved' where observation_id = p_obs and status = 'draft';

  update public.observation
     set status = 'shared', approved_by = auth.uid(), approved_at = now(), shared_at = now(),
         edit_ratio = p_edit_ratio, review_active_ms = review_active_ms + coalesce(p_review_active_ms, 0)
   where id = p_obs;

  insert into public.notification (org_id, user_id, kind, payload)
  values (o.org_id, o.educator_id, 'feedback_shared', jsonb_build_object('observation_id', p_obs));
  insert into public.audit_log (org_id, actor_id, subject_user_id, action, entity, entity_id, detail)
  values (o.org_id, auth.uid(), o.educator_id, 'approve_share', 'observation', p_obs,
          jsonb_build_object('edit_ratio', p_edit_ratio));
end $$;

-- Repair lens tags already accepted by the old rule.
update public.tag set state = 'suggested'
 where state = 'accepted' and source = 'ai' and app.is_values_lens_tag(framework_version_id);
