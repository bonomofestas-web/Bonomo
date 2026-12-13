-- Recuperacao: lead que estava ha mais de 72 horas sem mandar mensagem e voltou a conversar.
-- Cada retorno vira uma linha, com quem enviou a ultima mensagem (pessoa ou agente de IA) nas 24 horas antes da volta.
-- Escopado por master_id (do usuario logado) e, se informado, pelas unidades. Idempotente.

DROP INDEX IF EXISTS public.idx_lead_activities_lead_ts_tmp;
CREATE INDEX IF NOT EXISTS idx_lead_activities_lead_type_ts ON public.lead_activities (lead_id, type, "timestamp");

CREATE OR REPLACE FUNCTION public.f5_recoveries(p_from timestamptz, p_to timestamptz, p_venues uuid[] DEFAULT NULL, p_gap_hours integer DEFAULT 72)
RETURNS TABLE (lead_id uuid, returned_at timestamptz, gap_hours integer, by_id uuid, by_name text, moved_after boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  WITH m AS (SELECT public.f5_current_master_id() AS id),
  cand AS (
    SELECT DISTINCT a.lead_id
      FROM public.lead_activities a JOIN public.leads l ON l.id = a.lead_id, m
     WHERE l.master_id = m.id AND a.type = 'contact' AND a.title ILIKE '%recebid%'
       AND a."timestamp" >= p_from AND a."timestamp" <= p_to
       AND (p_venues IS NULL OR l.venue_id = ANY (p_venues))
  ),
  inb AS (
    SELECT a.lead_id, a."timestamp" AS ts,
           lag(a."timestamp") OVER (PARTITION BY a.lead_id ORDER BY a."timestamp") AS prev_ts
      FROM public.lead_activities a
     WHERE a.lead_id IN (SELECT lead_id FROM cand) AND a.type = 'contact' AND a.title ILIKE '%recebid%'
  ),
  ret AS (
    SELECT i.lead_id, i.ts, i.prev_ts FROM inb i
     WHERE i.prev_ts IS NOT NULL AND i.ts >= p_from AND i.ts <= p_to
       AND i.ts - i.prev_ts > make_interval(hours => p_gap_hours)
  )
  SELECT r.lead_id, r.ts, (extract(epoch FROM (r.ts - r.prev_ts)) / 3600)::int,
         o.author_id, o.author_name,
         EXISTS (SELECT 1 FROM public.lead_stage_history h WHERE h.lead_id = r.lead_id AND h.entered_at > r.ts)
    FROM ret r
    LEFT JOIN LATERAL (
      SELECT x.author_id, x.author_name FROM public.lead_activities x
       WHERE x.lead_id = r.lead_id AND x.type = 'contact' AND x.title ILIKE '%enviad%'
         AND x."timestamp" > r.prev_ts AND x."timestamp" < r.ts AND x."timestamp" >= r.ts - interval '24 hours'
       ORDER BY x."timestamp" DESC LIMIT 1
    ) o ON true;
$$;
REVOKE ALL ON FUNCTION public.f5_recoveries(timestamptz, timestamptz, uuid[], integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.f5_recoveries(timestamptz, timestamptz, uuid[], integer) TO authenticated;
