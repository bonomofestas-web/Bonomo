-- Escala de trabalho: semana padrão por pessoa (CLT ou PJ) e ajustes por dia. Fora do horário a pessoa é pulada
-- na distribuição; se ninguém da fila estiver no horário, o rodízio segue entre quem não está de folga.
-- Gerência também passa a ver a Produtividade. Fuso de São Paulo. Idempotente.

-- Períodos: [] (não trabalha), [entrada, saída] ou [entrada, saída p/ almoço, volta, saída] em "HH:MM".
create table if not exists public.work_schedules (
  collaborator_id uuid primary key references public.collaborators(id) on delete cascade,
  master_id uuid not null,
  regime text not null check (regime in ('clt', 'pj')),
  weekly jsonb not null default '{}', -- {"0".."6" (domingo = 0): períodos}
  updated_at timestamptz not null default now(),
  check (regime = 'pj' or weekly <> '{}'::jsonb) -- CLT sempre com escala
);
create index if not exists idx_work_schedules_master on public.work_schedules (master_id);
create table if not exists public.work_schedule_days (
  collaborator_id uuid not null references public.collaborators(id) on delete cascade,
  day date not null,
  master_id uuid not null,
  periods jsonb not null default '[]',
  primary key (collaborator_id, day)
);
create index if not exists idx_work_schedule_days_master on public.work_schedule_days (master_id, day);

do $$
declare t text;
begin
  foreach t in array array['work_schedules', 'work_schedule_days'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
    execute format('drop policy if exists %I on public.%I', t || '_read', t);
    execute format('create policy %I on public.%I for select to authenticated using (master_id = (select public.f5_current_master_id()))', t || '_read', t);
    execute format('drop policy if exists %I on public.%I', t || '_write', t);
    execute format($p$create policy %I on public.%I for all to authenticated
      using (master_id = (select public.f5_current_master_id()) and (select public.f5_can_manage_time_off()))
      with check (master_id = (select public.f5_current_master_id()) and (select public.f5_can_manage_time_off())
        and exists (select 1 from public.collaborators c where c.id = collaborator_id and coalesce(c.master_id, c.id) = %I.master_id))$p$, t || '_write', t, t);
  end loop;
end $$;

-- A escala só vale na distribuição quando a gerência liga (nasce desligada). A folga vale sempre.
create table if not exists public.work_schedule_settings (
  master_id uuid primary key,
  enforce boolean not null default false,
  updated_at timestamptz not null default now()
);
alter table public.work_schedule_settings enable row level security;
revoke all on public.work_schedule_settings from anon;
grant select, insert, update on public.work_schedule_settings to authenticated;
drop policy if exists work_schedule_settings_read on public.work_schedule_settings;
create policy work_schedule_settings_read on public.work_schedule_settings for select to authenticated
  using (master_id = (select public.f5_current_master_id()));
drop policy if exists work_schedule_settings_write on public.work_schedule_settings;
create policy work_schedule_settings_write on public.work_schedule_settings for all to authenticated
  using (master_id = (select public.f5_current_master_id()) and (select public.f5_can_manage_time_off()))
  with check (master_id = (select public.f5_current_master_id()) and (select public.f5_can_manage_time_off()));

-- Está no horário? Escala desligada ou sem escala = sim. Turno que vira a noite (saída menor que entrada) vale até a manhã seguinte.
create or replace function public.f5_on_duty(p_collab uuid, p_at timestamptz default now())
returns boolean language plpgsql stable security definer set search_path = public as $$
declare
  v_local timestamp := p_at at time zone 'America/Sao_Paulo';
  v_time text := to_char(p_at at time zone 'America/Sao_Paulo', 'HH24:MI');
  v_day date; v_back int; v_periods jsonb; v_weekly jsonb; i int; a text; b text; v_has boolean := false;
begin
  if not exists (select 1 from work_schedule_settings s join collaborators c on coalesce(c.master_id, c.id) = s.master_id
                  where c.id = p_collab and s.enforce) then return true; end if;
  select weekly into v_weekly from work_schedules where collaborator_id = p_collab;
  for v_back in 0..1 loop
    v_day := v_local::date - v_back;
    select periods into v_periods from work_schedule_days where collaborator_id = p_collab and day = v_day;
    if v_periods is null and coalesce(v_weekly, '{}') <> '{}'::jsonb then
      v_periods := coalesce(v_weekly -> extract(dow from v_day)::int::text, '[]');
    end if;
    if v_periods is null then
      if v_back = 0 then v_has := true; end if; -- sem escala para hoje
      continue;
    end if;
    for i in 0..(jsonb_array_length(v_periods) / 2 - 1) loop
      a := v_periods ->> (i * 2); b := v_periods ->> (i * 2 + 1);
      if v_back = 0 and v_time >= a and (b <= a or v_time < b) then return true; end if;
      if v_back = 1 and b <= a and v_time < b then return true; end if;
    end loop;
  end loop;
  return v_has;
end $$;
revoke all on function public.f5_on_duty(uuid, timestamptz) from public, anon, authenticated;

-- usado pelo servidor (webhook e agenda)
create or replace function public.f5_on_duty_ids(p_ids uuid[], p_at timestamptz default now())
returns uuid[] language sql stable security definer set search_path = public as $$
  select coalesce(array_agg(x), '{}') from unnest(p_ids) x where public.f5_on_duty(x, p_at)
$$;
revoke all on function public.f5_on_duty_ids(uuid[], timestamptz) from public, anon, authenticated;
grant execute on function public.f5_on_duty_ids(uuid[], timestamptz) to service_role;

-- Fila do funil: além da folga, pula quem está fora do horário (se sobrar alguém)
do $mig$
declare d text;
begin
  select pg_get_functiondef('public.f5_attendance_decide(uuid)'::regprocedure) into d;
  if position('f5_on_duty' in d) = 0 then
    d := replace(d, '  IF v_queue IS NULL THEN RETURN; END IF;', $r$  IF v_queue IS NULL THEN RETURN; END IF;
  v_queue := COALESCE((SELECT array_agg(q.id ORDER BY q.ord) FROM unnest(v_queue) WITH ORDINALITY q(id, ord)
                        WHERE f5_agent_serves(q.id, l.master_id, l.funnel_id) IS NOT NULL OR f5_on_duty(q.id::uuid)), v_queue);$r$);
    if position('f5_on_duty' in d) = 0 then raise exception 'f5_attendance_decide mudou: ajuste a migração'; end if;
    execute d;
  end if;
end $mig$;

create or replace function public.f5_can_see_productivity() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.collaborators me
     where me.id = public.f5_my_collaborator_id()
       and (me.id = me.master_id or me.master_id is null
            or lower(coalesce(me.role, '')) in ('master', 'diretor', 'diretoria', 'admin', 'gerencia')
            or lower(coalesce(me.department, '')) = 'diretoria'
            or 'gerencia' = any (coalesce(me.sectors, '{}'))
            or to_jsonb(me.permissions)::text like '%"sector:diretoria"%'
            or to_jsonb(me.permissions)::text like '%"jobrole:diretoria:%')
  )
$$;

notify pgrst, 'reload schema';
