-- v3.28.0: "Assumir atendimento" deixa o agente EM ESPERA (standby), nao desligado: ele acompanha e assume
-- (take_over) se a equipe nao conseguir recuperar o cliente. Desligar de verdade passa a ser "Desativar agente"
-- (f5_agent_stop). Requer 20261219100000_agent_standby. Idempotente.
BEGIN;

CREATE OR REPLACE FUNCTION public.f5_agent_set_human(p_lead UUID, p_reason TEXT, p_needs BOOLEAN DEFAULT false, p_task UUID DEFAULT NULL, p_activity UUID DEFAULT NULL)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_by UUID;
BEGIN
  IF p_activity IS NOT NULL THEN SELECT author_id INTO v_by FROM lead_activities WHERE id = p_activity; END IF;
  IF v_by IS NULL AND NOT p_needs THEN v_by := f5_current_collaborator_id(); END IF; -- acao na tela; no servidor fica vazio
  UPDATE agent_lead_state SET owner = 'human',
         state = CASE WHEN p_needs THEN 'needs_human'
                      WHEN p_reason IN ('mensagem', 'trabalho', 'assumido') THEN 'standby' -- humano no comando: agente de olho
                      ELSE 'human' END,
         reason = p_reason, task_id = p_task, cause_activity_id = p_activity, taken_by = v_by, queued_at = NULL, since = now(), updated_at = now()
   WHERE lead_id = p_lead;
  UPDATE agent_queue SET status = CASE WHEN p_needs THEN 'handoff' ELSE 'canceled' END, finished_at = now()
   WHERE lead_id = p_lead AND status IN ('queued', 'active');
END $$;
REVOKE ALL ON FUNCTION public.f5_agent_set_human(UUID, TEXT, BOOLEAN, UUID, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.f5_agent_set_human(UUID, TEXT, BOOLEAN, UUID, UUID) TO service_role;

-- "Desativar agente": tira o agente do lead de vez (so volta com Ativar/Reativar)
CREATE OR REPLACE FUNCTION public.f5_agent_stop(p_lead UUID)
RETURNS public.agent_lead_state LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v public.agent_lead_state;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM leads WHERE id = p_lead AND master_id = f5_current_master_id()) THEN
    RAISE EXCEPTION 'Lead nao encontrado.';
  END IF;
  PERFORM f5_agent_assign(p_lead);
  PERFORM f5_agent_set_human(p_lead, 'desativado');
  SELECT * INTO v FROM agent_lead_state WHERE lead_id = p_lead;
  RETURN v;
END $$;
REVOKE ALL ON FUNCTION public.f5_agent_stop(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.f5_agent_stop(UUID) TO authenticated, service_role;

NOTIFY pgrst, 'reload schema';
COMMIT;
