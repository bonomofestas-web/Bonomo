-- Visita/degustação cancelada ou "não compareceu": o agente dono do lead recebe o sinal "lead.commitment_recovery" para recuperar e remarcar.
-- Só entra se o lead for do agente (owner bot, escopo do Master do lead); não duplica aviso já na fila.
CREATE OR REPLACE FUNCTION public.f5_agent_enqueue_recovery(p_lead UUID) RETURNS BOOLEAN
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v agent_lead_state;
BEGIN
  SELECT * INTO v FROM agent_lead_state WHERE lead_id = p_lead AND owner = 'bot' AND agent_id IS NOT NULL;
  IF NOT FOUND THEN RETURN false; END IF;
  IF EXISTS (SELECT 1 FROM agent_queue WHERE lead_id = p_lead AND status IN ('queued', 'active')) THEN RETURN false; END IF;
  INSERT INTO agent_queue (master_id, agent_id, lead_id, kind) VALUES (v.master_id, v.agent_id, p_lead, 'commitment_recovery');
  UPDATE agent_lead_state SET state = CASE WHEN state IN ('replying', 'acionado') THEN state ELSE 'queued' END,
         queued_at = COALESCE(queued_at, now()), updated_at = now() WHERE lead_id = p_lead;
  RETURN true;
EXCEPTION WHEN unique_violation THEN RETURN false;
END $$;
REVOKE ALL ON FUNCTION public.f5_agent_enqueue_recovery(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.f5_agent_enqueue_recovery(UUID) TO service_role;
NOTIFY pgrst, 'reload schema';
