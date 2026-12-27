-- Recuperado: lead de antes do período, sem escrever há 7 dias ou mais, que voltou a conversar. Um por lead no período.
-- Crédito: quem mandou a última mensagem enquanto o lead estava parado; sem isso, quem respondeu primeiro na volta.
-- Só funis comerciais, sem quem já tinha fechado. Escopado pelo Master logado. Idempotente.

drop function if exists public.f5_recoveries(timestamptz, timestamptz, uuid[], integer);
create function public.f5_recoveries(p_from timestamptz, p_to timestamptz, p_venues uuid[] default null, p_gap_hours integer default 168)
returns table (lead_id uuid, returned_at timestamptz, gap_hours integer, by_id uuid, by_name text, moved_after boolean, prompted boolean)
language sql stable security definer set search_path = public as $$
  with m as (select public.f5_current_master_id() as id),
  cand as (
    select distinct a.lead_id, l.created_at
      from public.lead_activities a
      join public.leads l on l.id = a.lead_id
      join m on l.master_id = m.id
      join public.commercial_funnels f on f.id = l.funnel_id and f.master_id = m.id and not coalesce(f.is_post_sale, false)
     where a.type = 'contact' and a.title ilike '%recebid%'
       and a."timestamp" >= p_from and a."timestamp" <= p_to
       and l.created_at < p_from
       and (p_venues is null or l.venue_id = any (p_venues))
  ),
  inb as (
    select a.lead_id, a."timestamp" as ts, lag(a."timestamp") over (partition by a.lead_id order by a."timestamp") as prev_ts
      from public.lead_activities a
     where a.lead_id in (select c.lead_id from cand c) and a.type = 'contact' and a.title ilike '%recebid%'
  ),
  ret as (
    select distinct on (i.lead_id) i.lead_id, i.ts, coalesce(i.prev_ts, c.created_at) as prev_ts
      from inb i join cand c on c.lead_id = i.lead_id
     where i.ts >= p_from and i.ts <= p_to
       and i.ts - coalesce(i.prev_ts, c.created_at) >= make_interval(hours => p_gap_hours)
     order by i.lead_id, i.ts
  )
  select r.lead_id, r.ts, (extract(epoch from (r.ts - r.prev_ts)) / 3600)::int,
         coalesce(o.author_id, n.author_id), coalesce(o.author_name, n.author_name),
         exists (select 1 from public.lead_stage_history h where h.lead_id = r.lead_id and h.entered_at > r.ts),
         exists (select 1 from public.lead_activities x where x.lead_id = r.lead_id and x.type = 'contact' and x.title ilike '%enviad%'
                    and x."timestamp" > r.prev_ts and x."timestamp" < r.ts)
    from ret r
    left join lateral (
      select x.author_id, x.author_name from public.lead_activities x
       where x.lead_id = r.lead_id and x.type = 'contact' and x.title ilike '%enviad%' and x.author_id is not null
         and x."timestamp" > r.prev_ts and x."timestamp" < r.ts
       order by x."timestamp" desc limit 1
    ) o on true
    left join lateral (
      select x.author_id, x.author_name from public.lead_activities x
       where x.lead_id = r.lead_id and x.type = 'contact' and x.title ilike '%enviad%' and x.author_id is not null
         and x."timestamp" > r.ts and x."timestamp" < r.ts + interval '7 days'
       order by x."timestamp" limit 1
    ) n on true
   where not exists (select 1 from public.lead_stage_history h
                      where h.lead_id = r.lead_id and h.stage_id in ('deal_closed', 'contract_signed') and h.entered_at < r.ts)
   order by r.ts, r.lead_id;
$$;
revoke all on function public.f5_recoveries(timestamptz, timestamptz, uuid[], integer) from public, anon;
grant execute on function public.f5_recoveries(timestamptz, timestamptz, uuid[], integer) to authenticated;
notify pgrst, 'reload schema';
