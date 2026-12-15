-- Agente resumidor (conta inteira): fila de trabalhos de resumo, candidatos e trava do atendimento enquanto resume.
-- Um agente por lead: enquanto o resumo do lead está sendo feito (summarizing_until), o agente responsável espera.

CREATE TABLE IF NOT EXISTS public.summary_jobs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  master_id UUID NOT NULL REFERENCES public.collaborators(id) ON DELETE CASCADE,
  lead_id UUID NOT NULL REFERENCES public.leads(id) ON DELETE CASCADE,
  summarizer_id UUID NOT NULL REFERENCES public.collaborators(id) ON DELETE CASCADE,
  reason TEXT NOT NULL CHECK (reason IN ('closed', 'idle')),
  basis_at TIMESTAMPTZ NOT NULL,
  status TEXT NOT NULL DEFAULT 'sent' CHECK (status IN ('sent', 'done', 'failed', 'expired')),
  error TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  finished_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_summary_jobs_lead ON public.summary_jobs (lead_id, basis_at DESC);
CREATE INDEX IF NOT EXISTS idx_summary_jobs_open ON public.summary_jobs (master_id) WHERE status = 'sent';
ALTER TABLE public.summary_jobs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.summary_jobs FROM anon, authenticated;

-- Leads cuja conversa acabou de ser encerrada (ou ficou parada com a última mensagem nossa) e que merecem novo resumo.
-- Só o servidor chama. Mínimo de mensagens novas desde o último resumo e intervalo mínimo evitam um resumo por rodada.
CREATE OR REPLACE FUNCTION public.f5_summary_candidates(p_master UUID, p_idle_minutes INTEGER, p_min INTEGER, p_interval_minutes INTEGER, p_limit INTEGER DEFAULT 20)
RETURNS TABLE (lead_id UUID, basis_at TIMESTAMPTZ, reason TEXT, new_count INTEGER)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  WITH recent AS (
    SELECT l.id FROM leads l
     WHERE l.master_id = p_master AND NOT COALESCE(l.is_archived, false) AND l.last_message_at > now() - interval '1 day'
  ), last AS (
    SELECT DISTINCT ON (a.lead_id) a.lead_id, a.timestamp AS ts, a.title,
           (COALESCE((a.metadata->>'isSessionEnd')::boolean, false) OR COALESCE(a.title, '') ~* 'conversa encerrada|atendimento finalizado|sess[aã]o encerrada') AS is_end
      FROM lead_activities a JOIN recent r ON r.id = a.lead_id
     WHERE a.type = 'contact' AND NOT COALESCE((a.metadata->>'isViewAudit')::boolean, false) AND COALESCE(a.title, '') <> 'Mensagem Visualizada'
     ORDER BY a.lead_id, a.timestamp DESC
  )
  SELECT x.lead_id, x.ts, CASE WHEN x.is_end THEN 'closed' ELSE 'idle' END, n.c::int
    FROM last x
    LEFT JOIN lead_summaries s ON s.lead_id = x.lead_id
    CROSS JOIN LATERAL (
      SELECT count(*) AS c FROM lead_activities m
       WHERE m.lead_id = x.lead_id AND m.type = 'contact' AND m.timestamp > COALESCE(s.read_through_at, '-infinity'::timestamptz) AND m.timestamp <= x.ts
         AND NOT COALESCE((m.metadata->>'isViewAudit')::boolean, false) AND NOT COALESCE((m.metadata->>'isSessionEnd')::boolean, false)
         AND COALESCE(m.title, '') <> 'Mensagem Visualizada' AND COALESCE(m.title, '') !~* 'conversa encerrada|atendimento finalizado|sess[aã]o encerrada'
    ) n
   WHERE (x.is_end OR (x.ts < now() - make_interval(mins => p_idle_minutes) AND COALESCE(x.title, '') ILIKE '%enviad%'))
     AND n.c >= p_min
     AND (s.updated_at IS NULL OR s.updated_at < now() - make_interval(mins => p_interval_minutes))
     AND NOT EXISTS (SELECT 1 FROM summary_jobs j WHERE j.lead_id = x.lead_id AND j.basis_at >= x.ts)
   ORDER BY x.ts DESC LIMIT p_limit
$$;
REVOKE ALL ON FUNCTION public.f5_summary_candidates(UUID, INTEGER, INTEGER, INTEGER, INTEGER) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.f5_summary_candidates(UUID, INTEGER, INTEGER, INTEGER, INTEGER) TO service_role;

-- A vez do agente responsável espera enquanto o resumo do lead está sendo feito
CREATE OR REPLACE FUNCTION public.f5_agent_claim(p_agent UUID) RETURNS SETOF agent_queue
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_id UUID;
BEGIN
  IF EXISTS (SELECT 1 FROM agent_queue WHERE agent_id = p_agent AND status = 'active') THEN RETURN; END IF;
  SELECT q.id INTO v_id FROM agent_queue q
   WHERE q.agent_id = p_agent AND q.status = 'queued' AND q.available_at <= now()
     AND NOT EXISTS (SELECT 1 FROM agent_lead_state s WHERE s.lead_id = q.lead_id AND s.summarizing_until > now())
   ORDER BY f5_lead_waiting(q.lead_id) DESC, f5_agent_lead_priority(q.lead_id) DESC, (q.kind = 'followup'), q.first_message_at, q.id LIMIT 1 FOR UPDATE OF q SKIP LOCKED;
  IF v_id IS NULL THEN RETURN; END IF;
  BEGIN
    UPDATE agent_queue SET status = 'active', started_at = now(), attempts = attempts + 1 WHERE id = v_id;
  EXCEPTION WHEN unique_violation THEN RETURN;
  END;
  UPDATE agent_lead_state SET state = 'acionado', updated_at = now()
   WHERE lead_id = (SELECT lead_id FROM agent_queue WHERE id = v_id) AND owner = 'bot';
  RETURN QUERY SELECT * FROM agent_queue WHERE id = v_id;
END $$;
NOTIFY pgrst, 'reload schema';
