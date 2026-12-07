-- v3.27.0: humano respondeu ou trabalhou no lead -> o agente fica EM ESPERA (standby), nao desconectado.
-- Em espera: owner = 'human', state = 'standby'. O agente continua vinculado, le a conversa e recebe as mensagens
-- do cliente como observacao (webhook "message.observed", sem fila). Se a equipe demorar, ele assume pela tool
-- take_over (owner volta a 'bot'). "Parar agente" (f5_agent_take) continua desconectando de verdade ('human').
-- Precisa de humano (handoff) continua 'needs_human'. Idempotente.
BEGIN;

ALTER TABLE public.agent_lead_state DROP CONSTRAINT IF EXISTS agent_lead_state_state_check;
ALTER TABLE public.agent_lead_state ADD CONSTRAINT agent_lead_state_state_check
  CHECK (state IN ('queued', 'replying', 'waiting', 'needs_human', 'human', 'standby'));

CREATE OR REPLACE FUNCTION public.f5_agent_set_human(p_lead UUID, p_reason TEXT, p_needs BOOLEAN DEFAULT false, p_task UUID DEFAULT NULL, p_activity UUID DEFAULT NULL)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_by UUID;
BEGIN
  IF p_activity IS NOT NULL THEN SELECT author_id INTO v_by FROM lead_activities WHERE id = p_activity; END IF;
  IF v_by IS NULL AND NOT p_needs THEN v_by := f5_current_collaborator_id(); END IF; -- acao na tela; no servidor fica vazio
  UPDATE agent_lead_state SET owner = 'human',
         state = CASE WHEN p_needs THEN 'needs_human'
                      WHEN p_reason IN ('mensagem', 'trabalho') THEN 'standby' -- equipe atuando: agente fica de olho
                      ELSE 'human' END,
         reason = p_reason, task_id = p_task, cause_activity_id = p_activity, taken_by = v_by, queued_at = NULL, since = now(), updated_at = now()
   WHERE lead_id = p_lead;
  UPDATE agent_queue SET status = CASE WHEN p_needs THEN 'handoff' ELSE 'canceled' END, finished_at = now()
   WHERE lead_id = p_lead AND status IN ('queued', 'active');
END $$;
REVOKE ALL ON FUNCTION public.f5_agent_set_human(UUID, TEXT, BOOLEAN, UUID, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.f5_agent_set_human(UUID, TEXT, BOOLEAN, UUID, UUID) TO service_role;

-- O agente em espera assume o atendimento (somente servidor, pela tool take_over)
CREATE OR REPLACE FUNCTION public.f5_agent_take_over(p_lead UUID, p_agent UUID, p_reason TEXT DEFAULT NULL)
RETURNS public.agent_lead_state LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v public.agent_lead_state;
BEGIN
  UPDATE agent_lead_state SET owner = 'bot', state = 'waiting', reason = COALESCE(NULLIF(left(p_reason, 120), ''), 'assumiu_espera'),
         task_id = NULL, cause_activity_id = NULL, taken_by = NULL, queued_at = NULL, since = now(), updated_at = now()
   WHERE lead_id = p_lead AND agent_id = p_agent AND owner = 'human' AND state = 'standby'
  RETURNING * INTO v;
  RETURN v;
END $$;
REVOKE ALL ON FUNCTION public.f5_agent_take_over(UUID, UUID, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.f5_agent_take_over(UUID, UUID, TEXT) TO service_role;

NOTIFY pgrst, 'reload schema';
COMMIT;
