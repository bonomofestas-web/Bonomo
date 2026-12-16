-- Resumo único por lead, feito SÓ quando a conversa é encerrada ("Conversa Encerrada" pela equipe ou por um agente).
-- Conversa apenas parada não gera resumo e não há mínimo de mensagens: basta ter algo novo desde o último resumo.
-- p_idle_minutes e p_min ficam na assinatura por compatibilidade e não são usados.
CREATE OR REPLACE FUNCTION public.f5_summary_candidates(p_master UUID, p_idle_minutes INTEGER, p_min INTEGER, p_interval_minutes INTEGER, p_limit INTEGER DEFAULT 20, p_sector TEXT DEFAULT 'comercial', p_since JSONB DEFAULT '{}'::jsonb)
RETURNS TABLE (lead_id UUID, basis_at TIMESTAMPTZ, reason TEXT, new_count INTEGER)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  WITH recent AS (
    -- encerrar atualiza o lead: olha o encerramento, não a data da última mensagem (conversa antiga encerrada hoje também entra)
    SELECT l.id, (p_since->>(l.venue_id::text))::timestamptz AS since FROM leads l
      JOIN commercial_funnels f ON f.id = l.funnel_id AND f.master_id = p_master AND COALESCE(f.is_post_sale, false) = (p_sector = 'pos_venda') AND f.name <> 'Colaboradores e Fornecedores'
     WHERE l.master_id = p_master AND NOT COALESCE(l.is_archived, false) AND l.updated_at > now() - interval '1 day'
       AND p_since ? (l.venue_id::text)
  ), closed AS (
    SELECT DISTINCT ON (a.lead_id) a.lead_id, a.timestamp AS ts, r.since
      FROM lead_activities a JOIN recent r ON r.id = a.lead_id
     WHERE a.type = 'contact' AND a.timestamp > now() - interval '1 day'
       AND (COALESCE((a.metadata->>'isSessionEnd')::boolean, false) OR COALESCE(a.title, '') ~* 'conversa encerrada|atendimento finalizado|sess[aã]o encerrada')
     ORDER BY a.lead_id, a.timestamp DESC
  )
  SELECT x.lead_id, x.ts, 'closed'::text, n.c::int
    FROM closed x
    LEFT JOIN lead_summaries s ON s.lead_id = x.lead_id
    CROSS JOIN LATERAL (
      SELECT count(*) AS c FROM lead_activities m
       WHERE m.lead_id = x.lead_id AND m.type = 'contact' AND m.timestamp > COALESCE(s.read_through_at, '-infinity'::timestamptz) AND m.timestamp <= x.ts
         AND NOT COALESCE((m.metadata->>'isViewAudit')::boolean, false) AND NOT COALESCE((m.metadata->>'isSessionEnd')::boolean, false)
         AND COALESCE(m.title, '') <> 'Mensagem Visualizada' AND COALESCE(m.title, '') !~* 'conversa encerrada|atendimento finalizado|sess[aã]o encerrada'
    ) n
   WHERE x.ts >= x.since
     AND n.c >= 1
     AND (s.updated_at IS NULL OR s.updated_at < now() - make_interval(mins => p_interval_minutes))
     AND NOT EXISTS (SELECT 1 FROM summary_jobs j WHERE j.lead_id = x.lead_id AND j.basis_at >= x.ts)
   ORDER BY x.ts DESC LIMIT p_limit
$$;
REVOKE ALL ON FUNCTION public.f5_summary_candidates(UUID, INTEGER, INTEGER, INTEGER, INTEGER, TEXT, JSONB) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.f5_summary_candidates(UUID, INTEGER, INTEGER, INTEGER, INTEGER, TEXT, JSONB) TO service_role;
NOTIFY pgrst, 'reload schema';
