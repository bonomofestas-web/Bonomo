-- Entrada de cada lead: para quem a distribuição mandou no momento em que chegou, e se foi fora do expediente.
-- Gravado no fim da transação de criação (depois da roleta e da fila) e nunca muda: assumir ou trocar o responsável não conta.
-- Idempotente.

create table if not exists public.lead_intake (
  lead_id uuid primary key references public.leads(id) on delete cascade,
  master_id uuid not null,
  venue_id uuid,
  funnel_id uuid,
  receiver_id uuid,
  is_agent boolean not null default false,
  off_hours boolean not null default false,
  estimated boolean not null default false,
  received_at timestamptz not null
);
create index if not exists idx_lead_intake_master_date on public.lead_intake (master_id, received_at);
alter table public.lead_intake enable row level security;
drop policy if exists lead_intake_read on public.lead_intake;
create policy lead_intake_read on public.lead_intake for select to authenticated using (master_id = public.f5_current_master_id());
revoke all on public.lead_intake from anon;
revoke insert, update, delete on public.lead_intake from authenticated;
grant select on public.lead_intake to authenticated;

-- só entra o que chegou por um canal em funil comercial: importado, cliente, parceiro e conversa que nós iniciamos ficam fora
create or replace function public.f5_lead_intake_save(p_lead uuid, p_backfill boolean default false)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare l public.leads; v_funnel uuid; v_receiver uuid; v_agent boolean := false; v_estimated boolean := false;
begin
  select * into l from leads where id = p_lead;
  if l.id is null or l.master_id is null or l.import_batch_id is not null or l.source_id is null or coalesce(l.is_client, false) then return; end if;
  if coalesce(l.notes, '') like 'Conversa iniciada%' or coalesce(l.code, '') like 'PAR-%' then return; end if;
  v_funnel := coalesce(l.entry_funnel_id, l.funnel_id);
  if exists (select 1 from commercial_funnels f where f.id = v_funnel and coalesce(f.is_post_sale, false)) then return; end if;

  select la.agent_id into v_receiver from lead_attendance la where la.lead_id = l.id and la.funnel_id = v_funnel and la.starter = 'agent';
  v_agent := v_receiver is not null;
  if not v_agent and not p_backfill then
    select s.agent_id into v_receiver from agent_lead_state s where s.lead_id = l.id and s.owner = 'bot';
    v_agent := v_receiver is not null;
    if not v_agent then v_receiver := l.sdr_id; end if;
  elsif not v_agent then
    -- leads antigos: o responsável de antes do avatar assumir; senão o avatar que falou logo na chegada; senão o responsável atual
    select (a.metadata ->> 'prevSdrId')::uuid into v_receiver from lead_activities a
     where a.lead_id = l.id and a.title = 'Agente de IA assumiu o atendimento' and a.metadata ? 'prevSdrId'
     order by a.timestamp limit 1;
    if v_receiver is null then
      select p.agent_id into v_receiver from agent_lead_participation p
       where p.lead_id = l.id and p.first_at <= l.created_at + interval '10 minutes' order by p.first_at limit 1;
      v_agent := v_receiver is not null;
    end if;
    if v_receiver is null then
      v_receiver := l.sdr_id;
      v_estimated := exists (select 1 from lead_activities a where a.lead_id = l.id
        and a.title in ('SDR definido', 'SDR responsável alterado', 'Responsável alterado', 'SDR removido', 'Responsável alterado (Kommo)'));
    end if;
  end if;

  insert into lead_intake (lead_id, master_id, venue_id, funnel_id, receiver_id, is_agent, off_hours, estimated, received_at)
  values (l.id, l.master_id, l.venue_id, v_funnel, v_receiver, v_agent, coalesce(f5_agent_off_hours(v_funnel, l.created_at), false), v_estimated, l.created_at)
  on conflict (lead_id) do nothing;
end $$;
revoke all on function public.f5_lead_intake_save(uuid, boolean) from public, anon, authenticated;

create or replace function public.f5_lead_intake_on_insert()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.f5_lead_intake_save(new.id);
  return null;
exception when others then
  raise warning 'f5_lead_intake: %', sqlerrm; -- a medição nunca impede o lead de entrar
  return null;
end $$;

drop trigger if exists trg_f5_lead_intake on public.leads;
create constraint trigger trg_f5_lead_intake after insert on public.leads
  deferrable initially deferred for each row execute function public.f5_lead_intake_on_insert();

select public.f5_lead_intake_save(id, true) from public.leads where created_at >= '2026-12-01 03:00+00' and import_batch_id is null;
