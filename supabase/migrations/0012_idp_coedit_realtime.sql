-- Tend · 0012 live IDP co-editing (PRD M3 "Co-edit and confirm": educator and leader shape the plan
-- together on one screen). Private Realtime channels named `idp:<plan id>` carry presence (who has the
-- plan open) and a "changed" signal after each save. Only people who can already see the plan (the
-- educator and their centre leader: app.can_see_idp) may join, listen or send.
do $$
begin
  if exists (select 1 from pg_namespace where nspname = 'realtime')
     and exists (select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'realtime' and c.relname = 'messages') then
    execute $p$
      create policy idp_coedit_listen on realtime.messages for select to authenticated
        using (realtime.topic() ~ '^idp:[0-9a-f-]{36}$' and app.can_see_idp(substr(realtime.topic(), 5)::uuid))
    $p$;
    execute $p$
      create policy idp_coedit_send on realtime.messages for insert to authenticated
        with check (realtime.topic() ~ '^idp:[0-9a-f-]{36}$' and app.can_see_idp(substr(realtime.topic(), 5)::uuid))
    $p$;
  end if;
end $$;
