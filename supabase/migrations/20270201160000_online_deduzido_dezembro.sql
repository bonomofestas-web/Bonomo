-- Dezembro (01 a 27): o tempo online passa a sair dos horários registrados (mensagens, ações, ligações, entrada e saída).
-- Intervalo de até 15 min sem nada = online não produtivo; acima disso = offline. Mesma regra de productivity/model.ts.
-- A partir de 20/12 o contador original (mesmo corte de 15 min, sobre mouse e teclado) entra como piso no passo de publicação.
-- O produtivo já medido é mantido; dia sem linha ganha uma. Exige a 20270201150000 (sem a trava de entrada à saída).

with pts as (
  select author_id::text cid, master_id::text m, timestamp - interval '30 seconds' s, timestamp + interval '30 seconds' e, true work
    from public.lead_activities
   where timestamp >= '2026-12-01 03:00+00' and timestamp < '2026-12-28 03:00+00' and author_id is not null
     and not (type = 'contact' and title = 'Mensagem Visualizada')
  union all
  select collaborator_id::text, master_id::text, started_at, started_at + make_interval(secs => coalesce(duration_seconds, 0)), true
    from public.lead_calls where started_at >= '2026-12-01 03:00+00' and started_at < '2026-12-28 03:00+00' and collaborator_id is not null
  union all
  select collaborator_id::text, master_id::text, started_at, ended_at, productive
    from public.collaborator_activity_segments where started_at >= '2026-12-01 03:00+00' and started_at < '2026-12-28 03:00+00'
  union all
  select collaborator_id::text, master_id::text, m.at, m.at + interval '1 millisecond', false
    from public.collaborator_usage_daily u cross join lateral (values (u.first_seen_at), (u.last_seen_at)) m(at)
   where u.day between '2026-12-01' and '2026-12-27' and m.at is not null
),
d as (
  select p.*, c.id collaborator_id, coalesce(c.master_id, c.id) master_id, (p.s at time zone 'America/Sao_Paulo')::date dia
    from pts p join public.collaborators c on c.id::text = p.cid and coalesce(c.master_id, c.id)::text = p.m and not coalesce(c.is_agent, false)
),
-- ilhas de presença: horários separados por até 15 min são o mesmo período online
o as (select *, max(e) over (partition by collaborator_id, dia order by s, e rows between unbounded preceding and 1 preceding) prev from d),
i as (select *, sum(case when prev is null or s - prev > interval '15 minutes' then 1 else 0 end) over (partition by collaborator_id, dia order by s, e) ilha from o),
online as (
  select collaborator_id, master_id, dia, round(sum(secs))::int secs, min(ini) ini, max(fim) fim
    from (select collaborator_id, master_id, dia, ilha, extract(epoch from max(e) - min(s)) secs, min(s) ini, max(e) fim from i group by 1, 2, 3, 4) x
   group by 1, 2, 3
),
-- produtivo dos dias sem medição: só o que há de ação, ligação e intervalo produtivo, sem contar duas vezes
w as (select *, max(e) over (partition by collaborator_id, dia order by s, e rows between unbounded preceding and 1 preceding) prev from d where work),
work as (select collaborator_id, dia, round(sum(greatest(0, extract(epoch from e - greatest(s, coalesce(prev, s))))))::int secs from w group by 1, 2),
calc as (
  select o.collaborator_id, o.master_id, o.dia, o.ini, o.fim, o.secs online, coalesce(k.secs, 0) produtivo
    from online o left join work k on k.collaborator_id = o.collaborator_id and k.dia = o.dia
)
insert into public.collaborator_usage_daily as u (collaborator_id, master_id, day, online_seconds, productive_seconds, by_view, first_seen_at, last_seen_at)
select collaborator_id, master_id, dia, least(86400, greatest(online, produtivo)), least(86400, produtivo), '{}'::jsonb, ini, fim
  from calc where dia between '2026-12-01' and '2026-12-27'
on conflict (collaborator_id, day) do update
  set online_seconds = least(86400, greatest(excluded.online_seconds, u.productive_seconds));
