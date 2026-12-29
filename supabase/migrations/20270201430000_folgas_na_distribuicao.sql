-- Folgas da equipe: quem está de folga no dia não recebe lead nem agendamento pela distribuição automática.
-- Atribuição manual continua livre. Datas no fuso de São Paulo. Idempotente.

create table if not exists public.collaborator_time_off (
  id uuid primary key default gen_random_uuid(),
  master_id uuid not null,
  collaborator_id uuid not null references public.collaborators(id) on delete cascade,
  start_date date not null,
  end_date date not null check (end_date >= start_date),
  cover_id uuid not null references public.collaborators(id) on delete cascade,
  returned_at timestamptz,
  created_by uuid default public.f5_my_collaborator_id(),
  created_at timestamptz not null default now(),
  check (cover_id <> collaborator_id)
);
-- o que mudou de mãos por causa da folga, para devolver depois (só o servidor lê)
create table if not exists public.collaborator_time_off_moves (
  id bigint generated always as identity primary key,
  master_id uuid not null,
  time_off_id uuid not null,
  kind text not null check (kind in ('sdr', 'closer', 'task', 'task_shared', 'appointment')),
  ref_id uuid not null,
  from_id uuid not null,
  to_id uuid not null,
  created_at timestamptz not null default now(),
  returned_at timestamptz
);
create index if not exists idx_time_off_moves on public.collaborator_time_off_moves (time_off_id) where returned_at is null;
alter table public.collaborator_time_off_moves enable row level security;
revoke all on public.collaborator_time_off_moves from anon, authenticated;
create index if not exists idx_time_off_collab on public.collaborator_time_off (collaborator_id, end_date);
create index if not exists idx_time_off_master on public.collaborator_time_off (master_id, end_date);

create or replace function public.f5_can_manage_time_off()
returns boolean language sql stable security definer set search_path = public as $$
  select public.f5_is_director() or exists (
    select 1 from public.collaborators c where c.id = public.f5_my_collaborator_id()
      and (lower(coalesce(c.role, '')) in ('admin', 'gerencia') or 'gerencia' = any (coalesce(c.sectors, '{}'))))
$$;
revoke all on function public.f5_can_manage_time_off() from public, anon;
grant execute on function public.f5_can_manage_time_off() to authenticated;

alter table public.collaborator_time_off enable row level security;
revoke all on public.collaborator_time_off from anon;
drop policy if exists time_off_read on public.collaborator_time_off;
create policy time_off_read on public.collaborator_time_off for select to authenticated
  using (master_id = (select public.f5_current_master_id()));
drop policy if exists time_off_write on public.collaborator_time_off;
create policy time_off_write on public.collaborator_time_off for all to authenticated
  using (master_id = (select public.f5_current_master_id()) and (select public.f5_can_manage_time_off()))
  with check (master_id = (select public.f5_current_master_id()) and (select public.f5_can_manage_time_off())
    and exists (select 1 from public.collaborators c where c.id = collaborator_id and coalesce(c.master_id, c.id) = collaborator_time_off.master_id));
revoke update on public.collaborator_time_off from authenticated;
grant select, insert, delete on public.collaborator_time_off to authenticated;

create or replace function public.f5_on_leave(p_collab uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.collaborator_time_off t
    where t.collaborator_id = p_collab and (now() at time zone 'America/Sao_Paulo')::date between t.start_date and t.end_date)
$$;
revoke all on function public.f5_on_leave(uuid) from public, anon, authenticated;

create or replace function public.f5_cover(p_collab uuid)
returns uuid language sql stable security definer set search_path = public as $$
  select t.cover_id from public.collaborator_time_off t join public.collaborators c on c.id = t.cover_id and coalesce(c.active, true)
   where t.collaborator_id = p_collab and (now() at time zone 'America/Sao_Paulo')::date between t.start_date and t.end_date
   limit 1
$$;
revoke all on function public.f5_cover(uuid) from public, anon, authenticated;

-- SDR vinculado ao avatar: de folga, quem cobre assume o apoio
CREATE OR REPLACE FUNCTION public.f5_agent_owner(p_funnel uuid, p_venue uuid, p_agent uuid, p_master uuid)
 RETURNS uuid
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT COALESCE(public.f5_cover(p.id), p.id) FROM commercial_funnels f
    JOIN collaborators p ON p.id::text = f.venue_distribution_config -> (p_venue::text) -> 'agentOwners' ->> (p_agent::text)
   WHERE f.id = p_funnel AND f.master_id = p_master
     AND COALESCE(p.master_id, p.id) = p_master AND COALESCE(p.active, true) AND NOT COALESCE(p.is_agent, false)
$function$;

-- Fila do funil: pessoa de folga é pulada; o avatar segue atendendo, com o substituto de apoio
CREATE OR REPLACE FUNCTION public.f5_attendance_decide(p_lead uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  l record; v_cfg jsonb; v_slot text; v_agent uuid; v_sdr record; v_owner uuid;
  v_pos bigint; v_queue text[];
BEGIN
  SELECT id, master_id, funnel_id, venue_id, source_id INTO l FROM leads WHERE id = p_lead;
  IF NOT public.f5_has_wheel(l.funnel_id, l.venue_id) THEN RETURN; END IF;

  IF l.source_id IS NULL THEN
    INSERT INTO lead_attendance (lead_id, funnel_id, master_id, starter) VALUES (l.id, l.funnel_id, l.master_id, 'human')
    ON CONFLICT (lead_id, funnel_id) DO NOTHING;
    RETURN;
  END IF;

  SELECT venue_distribution_config -> (l.venue_id::text) INTO v_cfg FROM commercial_funnels WHERE id = l.funnel_id AND master_id = l.master_id;

  SELECT array_agg(x.id ORDER BY x.ord) INTO v_queue
    FROM jsonb_array_elements_text(v_cfg -> 'queue') WITH ORDINALITY x(id, ord)
    JOIN collaborators p ON p.id::text = x.id AND COALESCE(p.active, true) AND COALESCE(p.master_id, p.id) = l.master_id
                        AND (CASE WHEN COALESCE(p.is_agent, false)
                             THEN l.funnel_id = ANY (p.agent_funnel_ids) AND f5_agent_owner(l.funnel_id, l.venue_id, p.id, l.master_id) IS NOT NULL
                             ELSE NOT public.f5_on_leave(p.id) END);
  IF v_queue IS NULL THEN RETURN; END IF;
  IF f5_agent_off_hours(l.funnel_id) THEN
    v_queue := COALESCE((SELECT array_agg(q.id ORDER BY q.ord) FROM unnest(v_queue) WITH ORDINALITY q(id, ord)
                          WHERE f5_agent_serves(q.id, l.master_id, l.funnel_id) IS NOT NULL), v_queue);
  END IF;

  INSERT INTO funnel_attendance_config (funnel_id, venue_id, master_id, counter)
  VALUES (l.funnel_id, l.venue_id, l.master_id, 1)
  ON CONFLICT (funnel_id, venue_id) DO UPDATE SET counter = funnel_attendance_config.counter + 1
  RETURNING counter INTO v_pos;

  v_slot := v_queue[1 + ((v_pos - 1) % cardinality(v_queue))::int];
  v_agent := f5_agent_serves(v_slot, l.master_id, l.funnel_id);

  INSERT INTO lead_attendance (lead_id, funnel_id, master_id, starter, agent_id)
  VALUES (l.id, l.funnel_id, l.master_id, CASE WHEN v_agent IS NULL THEN 'human' ELSE 'agent' END, v_agent)
  ON CONFLICT (lead_id, funnel_id) DO UPDATE SET starter = excluded.starter, agent_id = excluded.agent_id;

  IF v_agent IS NULL THEN
    SELECT id, name INTO v_sdr FROM collaborators WHERE id::text = v_slot;
  ELSE
    INSERT INTO agent_lead_state (lead_id, master_id, agent_id, owner, state, reason)
    VALUES (l.id, l.master_id, v_agent, 'bot', 'waiting', 'esteira')
    ON CONFLICT (lead_id) DO NOTHING;
    v_owner := f5_agent_owner(l.funnel_id, l.venue_id, v_agent, l.master_id);
    SELECT id, name INTO v_sdr FROM collaborators WHERE id = v_owner;
  END IF;

  UPDATE leads SET sdr_id = v_sdr.id, sdr_name = v_sdr.name, assigned_to = v_sdr.name WHERE id = l.id;
  -- vez da equipe: o agente ja fica ligado em Standby, com o prazo da equipe correndo
  IF v_agent IS NULL AND f5_agent_initial_due(l.funnel_id) IS NOT NULL THEN
    PERFORM f5_agent_connect(l.id);
  END IF;
END $function$;

-- ── Cobertura ──────────────────────────────────────────────────────────────

create or replace function public.f5_time_off_check()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from collaborators c where c.id = new.cover_id and coalesce(c.master_id, c.id) = new.master_id
                 and coalesce(c.active, true) and not coalesce(c.is_agent, false)) then
    raise exception 'Escolha como substituto alguém ativo da sua equipe.';
  end if;
  if exists (select 1 from collaborator_time_off t where t.collaborator_id = new.collaborator_id and t.start_date <= new.end_date and t.end_date >= new.start_date) then
    raise exception 'Essa pessoa já tem folga marcada nesse período.';
  end if;
  if exists (select 1 from collaborator_time_off t where t.collaborator_id = new.cover_id and t.start_date <= new.end_date and t.end_date >= new.start_date) then
    raise exception 'O substituto está de folga nesse período.';
  end if;
  if exists (select 1 from collaborator_time_off t where t.cover_id = new.collaborator_id and t.start_date <= new.end_date and t.end_date >= new.start_date) then
    raise exception 'Essa pessoa é substituta de outra folga nesse período.';
  end if;
  return new;
end $$;

-- tarefas e visitas/degustações do período passam para o substituto já na marcação
create or replace function public.f5_time_off_apply()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_from date := greatest(new.start_date, (now() at time zone 'America/Sao_Paulo')::date);
begin
  -- o gatilho das tarefas faz a troca e registra
  update admin_tasks set assigned_to_ids = assigned_to_ids
   where master_id = new.master_id and new.collaborator_id = any (assigned_to_ids)
     and status not in ('completed', 'cancelled') and due_date between v_from and new.end_date;

  with alvo as (
    select id from appointments where responsible_collaborator_id = new.collaborator_id
       and status in ('scheduled', 'confirmed', 'rescheduled') and date between v_from and new.end_date
  ), log as (
    insert into collaborator_time_off_moves (master_id, time_off_id, kind, ref_id, from_id, to_id)
    select new.master_id, new.id, 'appointment', id, new.collaborator_id, new.cover_id from alvo
  )
  update appointments a set responsible_collaborator_id = c.id, responsible_name = c.name, responsible_phone = c.phone
    from alvo, collaborators c where a.id = alvo.id and c.id = new.cover_id;
  return null;
end $$;

create or replace function public.f5_time_off_task()
returns trigger language plpgsql security definer set search_path = public as $$
declare t record; v_shared boolean;
begin
  if new.status in ('completed', 'cancelled') then return new; end if;
  for t in select o.* from collaborator_time_off o
            where o.collaborator_id = any (new.assigned_to_ids) and o.master_id = new.master_id
              and o.end_date >= (now() at time zone 'America/Sao_Paulo')::date
              and coalesce(new.due_date, (now() at time zone 'America/Sao_Paulo')::date) between o.start_date and o.end_date
  loop
    v_shared := t.cover_id = any (new.assigned_to_ids);
    new.assigned_to_ids := case when v_shared then array_remove(new.assigned_to_ids, t.collaborator_id)
                                else array_replace(new.assigned_to_ids, t.collaborator_id, t.cover_id) end;
    insert into collaborator_time_off_moves (master_id, time_off_id, kind, ref_id, from_id, to_id)
    values (t.master_id, t.id, case when v_shared then 'task_shared' else 'task' end, new.id, t.collaborator_id, t.cover_id);
  end loop;
  return new;
end $$;

-- cliente chamou durante a folga: o substituto passa a atender o lead
create or replace function public.f5_time_off_message()
returns trigger language plpgsql security definer set search_path = public as $$
declare l record; t record; c record;
begin
  begin
    if new.type <> 'contact' or new.author_id is not null or coalesce(new.title, '') not ilike '%recebid%' then return new; end if;
    if new.timestamp < now() - interval '10 minutes' then return new; end if; -- importação de histórico
    select id, master_id, sdr_id, closer_id into l from leads where id = new.lead_id;
    for t in select o.* from collaborator_time_off o
              where o.master_id = l.master_id and o.collaborator_id in (l.sdr_id, l.closer_id)
                and (now() at time zone 'America/Sao_Paulo')::date between o.start_date and o.end_date
    loop
      select id, name, role into c from collaborators where id = t.cover_id and coalesce(active, true);
      continue when c.id is null;
      if l.sdr_id = t.collaborator_id then
        update leads set sdr_id = c.id, sdr_name = c.name, assigned_to = c.name where id = l.id;
        insert into collaborator_time_off_moves (master_id, time_off_id, kind, ref_id, from_id, to_id) values (t.master_id, t.id, 'sdr', l.id, t.collaborator_id, c.id);
      end if;
      if l.closer_id = t.collaborator_id then
        update leads set closer_id = c.id, closer_name = c.name where id = l.id;
        insert into collaborator_time_off_moves (master_id, time_off_id, kind, ref_id, from_id, to_id) values (t.master_id, t.id, 'closer', l.id, t.collaborator_id, c.id);
      end if;
      insert into lead_participants (id, lead_id, collaborator_id, collaborator_name, collaborator_role, action, timestamp)
      values (gen_random_uuid(), l.id, c.id, c.name, coalesce(c.role, 'sdr'), 'Cobertura de folga', now());
      insert into lead_activities (id, lead_id, master_id, type, title, text, author_name, timestamp)
      values (gen_random_uuid(), l.id, l.master_id, 'note', 'Cobertura de folga',
              c.name || ' passa a atender enquanto ' || coalesce((select name from collaborators where id = t.collaborator_id), 'o responsável') || ' está de folga.', 'F5', now());
    end loop;
  exception when others then raise warning 'f5_time_off_message: %', sqlerrm;
  end;
  return new;
end $$;

-- fim (ou cancelamento) da folga: devolve o que continua com o substituto
create or replace function public.f5_time_off_return(p_time_off uuid)
returns void language plpgsql security definer set search_path = public as $$
declare m record; c record;
begin
  for m in select * from collaborator_time_off_moves where time_off_id = p_time_off and returned_at is null order by id desc loop
    select id, name, phone into c from collaborators where id = m.from_id and coalesce(active, true);
    if c.id is not null then
      if m.kind = 'sdr' then
        update leads set sdr_id = c.id, sdr_name = c.name, assigned_to = c.name where id = m.ref_id and master_id = m.master_id and sdr_id = m.to_id;
      elsif m.kind = 'closer' then
        update leads set closer_id = c.id, closer_name = c.name where id = m.ref_id and master_id = m.master_id and closer_id = m.to_id;
      elsif m.kind = 'task' then
        update admin_tasks set assigned_to_ids = array_replace(assigned_to_ids, m.to_id, m.from_id)
         where id = m.ref_id and master_id = m.master_id and status not in ('completed', 'cancelled') and m.to_id = any (assigned_to_ids);
      elsif m.kind = 'task_shared' then
        update admin_tasks set assigned_to_ids = array_append(assigned_to_ids, m.from_id)
         where id = m.ref_id and master_id = m.master_id and status not in ('completed', 'cancelled') and not (m.from_id = any (assigned_to_ids));
      elsif m.kind = 'appointment' then
        update appointments set responsible_collaborator_id = c.id, responsible_name = c.name, responsible_phone = c.phone
         where id = m.ref_id and responsible_collaborator_id = m.to_id and status in ('scheduled', 'confirmed', 'rescheduled');
      end if;
    end if;
    update collaborator_time_off_moves set returned_at = now() where id = m.id;
  end loop;
end $$;

create or replace function public.f5_time_off_removed()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  perform public.f5_time_off_return(old.id);
  return null;
end $$;

create or replace function public.f5_time_off_tick()
returns void language plpgsql security definer set search_path = public as $$
declare t record;
begin
  for t in select id from collaborator_time_off where returned_at is null and end_date < (now() at time zone 'America/Sao_Paulo')::date loop
    update collaborator_time_off set returned_at = now() where id = t.id;
    perform public.f5_time_off_return(t.id);
  end loop;
end $$;

revoke all on function public.f5_time_off_check(), public.f5_time_off_apply(), public.f5_time_off_task(), public.f5_time_off_message(),
  public.f5_time_off_return(uuid), public.f5_time_off_removed(), public.f5_time_off_tick() from public, anon, authenticated;

drop trigger if exists trg_time_off_check on public.collaborator_time_off;
create trigger trg_time_off_check before insert on public.collaborator_time_off for each row execute function public.f5_time_off_check();
drop trigger if exists trg_time_off_apply on public.collaborator_time_off;
create trigger trg_time_off_apply after insert on public.collaborator_time_off for each row execute function public.f5_time_off_apply();
drop trigger if exists trg_time_off_removed on public.collaborator_time_off;
create trigger trg_time_off_removed after delete on public.collaborator_time_off for each row execute function public.f5_time_off_removed();
drop trigger if exists trg_time_off_task on public.admin_tasks;
create trigger trg_time_off_task before insert or update of assigned_to_ids, due_date on public.admin_tasks for each row execute function public.f5_time_off_task();
-- "a_" roda antes dos gatilhos do avatar, que já enxergam o substituto
drop trigger if exists a_f5_time_off_message on public.lead_activities;
create trigger a_f5_time_off_message after insert on public.lead_activities for each row execute function public.f5_time_off_message();

-- 00:05 em São Paulo
do $$ begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('time-off-return', '5 3 * * *', 'select public.f5_time_off_tick()');
  end if;
end $$;

notify pgrst, 'reload schema';
