-- Fila de execucao do agente com prioridade por etapa do funil.
-- O peso (0 a 100) de cada etapa fica em commercial_funnels.agent_rules -> stage_priority { "<id da etapa>": 0..100 }; etapa sem peso vale 50.
-- A fila de execucao so tem o que o agente VAI FAZER (responder, lead assumido, follow-up). Leads vinculados em Standby nao entram nela.
-- O proximo a ser atendido e o de maior peso (hoje, na etapa em que o lead esta agora); empate: follow-up por ultimo, depois o mais antigo.

CREATE OR REPLACE FUNCTION public.f5_agent_lead_priority(p_lead UUID) RETURNS INTEGER
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT COALESCE((
    SELECT CASE WHEN f.agent_rules -> 'stage_priority' ->> l.stage ~ '^\d+(\.\d+)?$'
                THEN least(100, greatest(0, round((f.agent_rules -> 'stage_priority' ->> l.stage)::numeric)))::int END
      FROM leads l JOIN commercial_funnels f ON f.id = l.funnel_id WHERE l.id = p_lead
  ), 50)
$$;
REVOKE ALL ON FUNCTION public.f5_agent_lead_priority(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.f5_agent_lead_priority(UUID) TO service_role;

CREATE OR REPLACE FUNCTION public.f5_agent_claim(p_agent UUID) RETURNS SETOF agent_queue
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_id UUID;
BEGIN
  IF EXISTS (SELECT 1 FROM agent_queue WHERE agent_id = p_agent AND status = 'active') THEN RETURN; END IF;
  SELECT id INTO v_id FROM agent_queue
   WHERE agent_id = p_agent AND status = 'queued' AND available_at <= now()
   ORDER BY f5_agent_lead_priority(lead_id) DESC, (kind = 'followup'), first_message_at, id LIMIT 1 FOR UPDATE SKIP LOCKED;
  IF v_id IS NULL THEN RETURN; END IF;
  BEGIN
    UPDATE agent_queue SET status = 'active', started_at = now(), attempts = attempts + 1 WHERE id = v_id;
  EXCEPTION WHEN unique_violation THEN RETURN;
  END;
  UPDATE agent_lead_state SET state = 'acionado', updated_at = now()
   WHERE lead_id = (SELECT lead_id FROM agent_queue WHERE id = v_id) AND owner = 'bot';
  RETURN QUERY SELECT * FROM agent_queue WHERE id = v_id;
END $$;
REVOKE ALL ON FUNCTION public.f5_agent_claim(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.f5_agent_claim(UUID) TO service_role;

-- Proximo da fila (sem reservar): usado para avisar o agente, no meio de um atendimento, quando o proximo muda.
CREATE OR REPLACE FUNCTION public.f5_agent_queue_head(p_agent UUID) RETURNS TABLE (id UUID, lead_id UUID, kind TEXT, priority INTEGER, first_message_at TIMESTAMPTZ, waiting INTEGER)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT q.id, q.lead_id, q.kind, f5_agent_lead_priority(q.lead_id), q.first_message_at,
         (SELECT count(*)::int FROM agent_queue w WHERE w.agent_id = p_agent AND w.status = 'queued' AND w.available_at <= now())
    FROM agent_queue q
   WHERE q.agent_id = p_agent AND q.status = 'queued' AND q.available_at <= now()
   ORDER BY f5_agent_lead_priority(q.lead_id) DESC, (q.kind = 'followup'), q.first_message_at, q.id LIMIT 1
$$;
REVOKE ALL ON FUNCTION public.f5_agent_queue_head(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.f5_agent_queue_head(UUID) TO service_role;

-- Ultimo "proximo" avisado a cada agente (para so avisar quando mudar)
CREATE TABLE IF NOT EXISTS public.agent_queue_marker (
  agent_id UUID PRIMARY KEY,
  master_id UUID NOT NULL,
  head_id UUID,
  announced_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE public.agent_queue_marker ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.agent_queue_marker FROM anon, authenticated;
GRANT ALL ON public.agent_queue_marker TO service_role;
