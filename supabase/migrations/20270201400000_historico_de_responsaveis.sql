-- Histórico de passagens do lead: toda troca de SDR, closer e avatar fica registrada pelo banco.
-- É daqui que sai a participação de cada pessoa e avatar. Ninguém grava nem apaga pela aplicação. Idempotente.
-- papel 'apoio': SDR de apoio do avatar que está com o lead (está no cadastro, mas não atende): não conta como participação.

create table if not exists public.lead_handoffs (
  id uuid primary key default gen_random_uuid(),
  master_id uuid not null,
  lead_id uuid not null references public.leads(id) on delete cascade,
  venue_id uuid,
  funnel_id uuid,
  role text not null check (role in ('sdr', 'closer', 'avatar', 'apoio')),
  from_id uuid,
  to_id uuid,
  by_id uuid,
  origin text not null check (origin in ('entrada', 'troca', 'avatar_assumiu', 'avatar_passou', 'historico')),
  at timestamptz not null default now()
);
create index if not exists idx_lead_handoffs_lead on public.lead_handoffs (lead_id, at);
create index if not exists idx_lead_handoffs_person on public.lead_handoffs (master_id, to_id, at);
alter table public.lead_handoffs enable row level security;
drop policy if exists lead_handoffs_read on public.lead_handoffs;
create policy lead_handoffs_read on public.lead_handoffs for select to authenticated using (master_id = public.f5_current_master_id());
revoke all on public.lead_handoffs from anon;
revoke insert, update, delete, truncate on public.lead_handoffs from authenticated;
grant select on public.lead_handoffs to authenticated;

-- o que já existe: entrada, passagens para o avatar anotadas e os responsáveis atuais (só na primeira vez)
do $$
begin
  if exists (select 1 from lead_handoffs) then return; end if;

  insert into lead_handoffs (master_id, lead_id, venue_id, funnel_id, role, to_id, origin, at)
  select i.master_id, i.lead_id, i.venue_id, i.funnel_id, case when i.is_agent then 'avatar' else 'sdr' end, i.receiver_id, 'entrada', i.received_at
    from lead_intake i join leads l on l.id = i.lead_id and l.master_id = i.master_id
    join collaborators c on c.id = i.receiver_id and coalesce(c.master_id, c.id) = i.master_id;

  insert into lead_handoffs (master_id, lead_id, venue_id, funnel_id, role, from_id, to_id, origin, at)
  select l.master_id, l.id, l.venue_id, l.funnel_id, 'avatar', p.id, g.id, 'avatar_assumiu', a.timestamp
    from lead_activities a join leads l on l.id = a.lead_id
    join collaborators g on g.id = a.author_id and g.is_agent and g.master_id = l.master_id
    left join collaborators p on p.id::text = a.metadata ->> 'prevSdrId' and coalesce(p.master_id, p.id) = l.master_id
   where a.title = 'Agente de IA assumiu o atendimento' and l.master_id is not null;

  -- quem estava com o lead antes de o avatar assumir também participou
  insert into lead_handoffs (master_id, lead_id, venue_id, funnel_id, role, to_id, origin, at)
  select distinct on (h.lead_id, h.from_id) h.master_id, h.lead_id, h.venue_id, h.funnel_id, 'sdr', h.from_id, 'historico', l.created_at
    from lead_handoffs h join leads l on l.id = h.lead_id
   where h.origin = 'avatar_assumiu' and h.from_id is not null
     and not exists (select 1 from lead_handoffs x where x.lead_id = h.lead_id and x.to_id = h.from_id);

  insert into lead_handoffs (master_id, lead_id, venue_id, funnel_id, role, to_id, origin, at)
  select l.master_id, l.id, l.venue_id, l.funnel_id,
         case when r.role = 'sdr' and exists (select 1 from agent_lead_state s where s.lead_id = l.id and s.owner = 'bot'
                     and f5_agent_owner(l.funnel_id, l.venue_id, s.agent_id, l.master_id) = r.person) then 'apoio' else r.role end,
         r.person, 'historico', l.created_at
    from leads l cross join lateral (values ('sdr', l.sdr_id), ('closer', l.closer_id)) r(role, person)
    join collaborators c on c.id = r.person
   where l.master_id is not null and coalesce(c.master_id, c.id) = l.master_id
     and not exists (select 1 from lead_handoffs x where x.lead_id = l.id and x.to_id = r.person and (r.role = 'sdr' or x.role = 'closer'));

  insert into lead_handoffs (master_id, lead_id, venue_id, funnel_id, role, to_id, origin, at)
  select l.master_id, l.id, l.venue_id, l.funnel_id, 'avatar', s.agent_id, 'historico', l.created_at
    from agent_lead_state s join leads l on l.id = s.lead_id and l.master_id = s.master_id
   where s.owner = 'bot' and not exists (select 1 from lead_handoffs x where x.lead_id = l.id and x.to_id = s.agent_id);
end $$;

create or replace function public.f5_handoff_add(p_lead uuid, p_role text, p_from uuid, p_to uuid, p_origin text)
returns void language plpgsql security definer set search_path = public as $$
declare l record; v_role text := p_role; v_by uuid;
begin
  select id, master_id, venue_id, funnel_id into l from leads where id = p_lead;
  if l.id is null or l.master_id is null or (p_from is null and p_to is null) then return; end if;
  if v_role = 'sdr' and exists (select 1 from agent_lead_state s where s.lead_id = l.id and s.owner = 'bot'
       and f5_agent_owner(l.funnel_id, l.venue_id, s.agent_id, l.master_id) = p_to) then v_role := 'apoio'; end if;
  begin v_by := f5_current_collaborator_id(); exception when others then v_by := null; end;
  insert into lead_handoffs (master_id, lead_id, venue_id, funnel_id, role, from_id, to_id, by_id, origin)
  values (l.master_id, l.id, l.venue_id, l.funnel_id, v_role, p_from, p_to, v_by, p_origin);
exception when others then
  raise warning 'f5_handoff: %', sqlerrm; -- o registro nunca impede o lead de entrar ou de ser trocado
end $$;
revoke all on function public.f5_handoff_add(uuid, text, uuid, uuid, text) from public, anon, authenticated;

-- lead: entrada e troca de SDR ou closer (no fim da transação, depois do rodízio e do avatar)
create or replace function public.f5_handoff_on_lead()
returns trigger language plpgsql security definer set search_path = public as $$
declare l record;
begin
  if tg_op = 'INSERT' then
    select sdr_id, closer_id, import_batch_id into l from leads where id = new.id;
    if l.import_batch_id is not null then return null; end if;
    if l.sdr_id is not null then perform f5_handoff_add(new.id, 'sdr', null, l.sdr_id, 'entrada'); end if;
    if l.closer_id is not null then perform f5_handoff_add(new.id, 'closer', null, l.closer_id, 'entrada'); end if;
  else
    -- o rodízio ajusta o responsável na própria criação: isso já está na entrada, não é passagem
    if exists (select 1 from lead_handoffs h where h.lead_id = new.id and h.origin = 'entrada' and h.at = now()
               and h.role <> 'avatar' and (h.to_id = new.sdr_id or h.to_id = new.closer_id)) then return null; end if;
    if new.sdr_id is distinct from old.sdr_id then perform f5_handoff_add(new.id, 'sdr', old.sdr_id, new.sdr_id, 'troca'); end if;
    if new.closer_id is distinct from old.closer_id then perform f5_handoff_add(new.id, 'closer', old.closer_id, new.closer_id, 'troca'); end if;
  end if;
  return null;
exception when others then
  raise warning 'f5_handoff_on_lead: %', sqlerrm;
  return null;
end $$;

drop trigger if exists trg_f5_handoff_insert on public.leads;
create constraint trigger trg_f5_handoff_insert after insert on public.leads
  deferrable initially deferred for each row execute function public.f5_handoff_on_lead();
drop trigger if exists trg_f5_handoff_update on public.leads;
create constraint trigger trg_f5_handoff_update after update of sdr_id, closer_id on public.leads
  deferrable initially deferred for each row
  when (old.sdr_id is distinct from new.sdr_id or old.closer_id is distinct from new.closer_id)
  execute function public.f5_handoff_on_lead();

-- avatar: assume (entrada ou depois) e passa para a equipe
create or replace function public.f5_handoff_on_agent()
returns trigger language plpgsql security definer set search_path = public as $$
declare l record;
begin
  select sdr_id, created_at into l from leads where id = new.lead_id;
  if new.owner = 'bot' and (tg_op = 'INSERT' or old.owner is distinct from 'bot' or old.agent_id is distinct from new.agent_id) then
    if tg_op = 'INSERT' and l.created_at > now() - interval '1 minute' then
      perform f5_handoff_add(new.lead_id, 'avatar', null, new.agent_id, 'entrada');
    else
      perform f5_handoff_add(new.lead_id, 'avatar', case when tg_op = 'UPDATE' and old.owner = 'bot' then old.agent_id else l.sdr_id end, new.agent_id, 'avatar_assumiu');
    end if;
  elsif tg_op = 'UPDATE' and old.owner = 'bot' and new.owner = 'human' then
    perform f5_handoff_add(new.lead_id, 'sdr', old.agent_id, l.sdr_id, 'avatar_passou');
  end if;
  return null;
exception when others then
  raise warning 'f5_handoff_on_agent: %', sqlerrm;
  return null;
end $$;

drop trigger if exists trg_f5_handoff_agent on public.agent_lead_state;
create trigger trg_f5_handoff_agent after insert or update of owner, agent_id on public.agent_lead_state
  for each row execute function public.f5_handoff_on_agent();
