-- Fim do encerramento automático por inatividade (f5_auto_close_idle, v3.77.0).
-- 1) desliga o relógio e remove a função;
-- 2) apaga os "Conversa Encerrada" gerados pelo sistema (metadata.auto = true): conversa que o sistema encerrou volta ao estado real:
--    última mensagem da equipe = sem espera; última do cliente = tempo de espera correndo e bolinha de pendentes (calculada na tela);
-- 3) o resumidor volta a ser chamado após N minutos (padrão 5) sem mensagens, além do encerramento feito por pessoa ou agente.
-- Idempotente.

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') THEN
    IF EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'f5-auto-close-idle') THEN PERFORM cron.unschedule('f5-auto-close-idle'); END IF;
  END IF;
END $$;
DROP FUNCTION IF EXISTS public.f5_auto_close_idle(INTEGER, INTEGER);

-- guarda o que será apagado (RLS ligado, sem policy)
CREATE TABLE IF NOT EXISTS bkp_20261218_auto_encerradas AS SELECT * FROM lead_activities WHERE metadata->>'auto' = 'true' AND metadata->>'isSessionEnd' = 'true';
ALTER TABLE bkp_20261218_auto_encerradas ENABLE ROW LEVEL SECURITY;

DELETE FROM lead_activities WHERE metadata->>'auto' = 'true' AND metadata->>'isSessionEnd' = 'true';

CREATE OR REPLACE FUNCTION public.f5_summary_candidates(p_master UUID, p_idle_minutes INTEGER, p_min INTEGER, p_interval_minutes INTEGER, p_limit INTEGER DEFAULT 20, p_sector TEXT DEFAULT 'comercial', p_since JSONB DEFAULT '{}'::jsonb)
RETURNS TABLE (lead_id UUID, basis_at TIMESTAMPTZ, reason TEXT, new_count INTEGER)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  WITH recent AS (
    SELECT l.id, (p_since->>(l.venue_id::text))::timestamptz AS since FROM leads l
      JOIN commercial_funnels f ON f.id = l.funnel_id AND f.master_id = p_master AND COALESCE(f.is_post_sale, false) = (p_sector = 'pos_venda') AND f.name <> 'Colaboradores e Fornecedores'
     WHERE l.master_id = p_master AND NOT COALESCE(l.is_archived, false) AND l.updated_at > now() - interval '1 day'
       AND p_since ? (l.venue_id::text)
  ), last_chat AS (
    -- última atividade de conversa (visualização não conta): ou é um encerramento ("closed") ou uma mensagem parada há p_idle_minutes ("idle")
    SELECT DISTINCT ON (a.lead_id) a.lead_id, a.timestamp AS ts, r.since,
           (COALESCE((a.metadata->>'isSessionEnd')::boolean, false) OR COALESCE(a.title, '') ~* 'conversa encerrada|atendimento finalizado|sess[aã]o encerrada') AS is_end
      FROM lead_activities a JOIN recent r ON r.id = a.lead_id
     WHERE a.type = 'contact' AND a.timestamp > now() - interval '1 day'
       AND NOT COALESCE((a.metadata->>'isViewAudit')::boolean, false) AND COALESCE(a.title, '') <> 'Mensagem Visualizada'
     ORDER BY a.lead_id, a.timestamp DESC
  )
  SELECT x.lead_id, x.ts, CASE WHEN x.is_end THEN 'closed' ELSE 'idle' END::text, n.c::int
    FROM last_chat x
    LEFT JOIN lead_summaries s ON s.lead_id = x.lead_id
    CROSS JOIN LATERAL (
      SELECT count(*) AS c FROM lead_activities m
       WHERE m.lead_id = x.lead_id AND m.type = 'contact' AND m.timestamp > COALESCE(s.read_through_at, '-infinity'::timestamptz) AND m.timestamp <= x.ts
         AND NOT COALESCE((m.metadata->>'isViewAudit')::boolean, false) AND NOT COALESCE((m.metadata->>'isSessionEnd')::boolean, false)
         AND COALESCE(m.title, '') <> 'Mensagem Visualizada' AND COALESCE(m.title, '') !~* 'conversa encerrada|atendimento finalizado|sess[aã]o encerrada'
    ) n
   WHERE x.ts >= x.since
     AND (x.is_end OR x.ts <= now() - make_interval(mins => GREATEST(p_idle_minutes, 1)))
     AND n.c >= 1
     AND (s.updated_at IS NULL OR s.updated_at < now() - make_interval(mins => p_interval_minutes))
     AND NOT EXISTS (SELECT 1 FROM summary_jobs j WHERE j.lead_id = x.lead_id AND j.basis_at >= x.ts)
   ORDER BY x.ts DESC LIMIT p_limit
$$;
REVOKE ALL ON FUNCTION public.f5_summary_candidates(UUID, INTEGER, INTEGER, INTEGER, INTEGER, TEXT, JSONB) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.f5_summary_candidates(UUID, INTEGER, INTEGER, INTEGER, INTEGER, TEXT, JSONB) TO service_role;
NOTIFY pgrst, 'reload schema';
