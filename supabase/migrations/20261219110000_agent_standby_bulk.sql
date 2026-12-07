-- v3.27.0: Master/Gerencia colocam o agente EM ESPERA (standby) nos leads selecionados do funil.
-- Em espera nao gera webhook nem entra na fila: o agente fica vinculado, acompanha (message.observed na proxima
-- mensagem do cliente, list_leads/get_lead) e assume pela tool take_over. Requer 20261219100000_agent_standby.
-- Somente leads do Master de quem chama e agente que atende o funil do lead. Idempotente.
BEGIN;

CREATE OR REPLACE FUNCTION public.f5_agent_standby(p_lead UUID, p_agent UUID DEFAULT NULL)
RETURNS public.agent_lead_state LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v public.agent_lead_state; l RECORD; v_me UUID; v_pick UUID;
BEGIN
  v_me := f5_current_collaborator_id();
  IF NOT EXISTS (
    SELECT 1 FROM collaborators c
     WHERE c.id = v_me AND COALESCE(c.active, true) AND NOT COALESCE(c.is_agent, false)
       AND (lower(COALESCE(c.role, '')) IN ('master', 'admin', 'gerencia', 'diretor') OR COALESCE(c.is_dev, false)
            OR 'gerencia' = ANY (COALESCE(c.sectors, '{}'::text[])))
  ) THEN
    RAISE EXCEPTION 'Somente Master ou Gerencia colocam o agente em espera.';
  END IF;
  SELECT id, master_id, funnel_id INTO l FROM leads WHERE id = p_lead AND master_id = f5_current_master_id();
  IF NOT FOUND THEN RAISE EXCEPTION 'Lead nao encontrado.'; END IF;
  SELECT * INTO v FROM agent_lead_state WHERE lead_id = p_lead;
  v_pick := COALESCE(p_agent, v.agent_id, (SELECT id FROM collaborators WHERE master_id = l.master_id AND is_agent AND COALESCE(active, true)
                                            AND l.funnel_id = ANY (agent_funnel_ids) ORDER BY created_at, id LIMIT 1));
  IF v_pick IS NULL OR f5_agent_serves(v_pick::text, l.master_id, l.funnel_id) IS NULL THEN
    RAISE EXCEPTION 'Agente indisponivel para este funil.';
  END IF;
  INSERT INTO agent_lead_state (lead_id, master_id, agent_id, owner, state, reason, taken_by)
  VALUES (p_lead, l.master_id, v_pick, 'human', 'standby', 'standby_manual', v_me)
  ON CONFLICT (lead_id) DO UPDATE SET agent_id = excluded.agent_id, owner = 'human', state = 'standby', reason = 'standby_manual',
    task_id = NULL, cause_activity_id = NULL, taken_by = v_me, queued_at = NULL, since = now(), updated_at = now();
  UPDATE agent_queue SET status = 'canceled', finished_at = now() WHERE lead_id = p_lead AND status IN ('queued', 'active');
  SELECT * INTO v FROM agent_lead_state WHERE lead_id = p_lead;
  RETURN v;
END $$;
REVOKE ALL ON FUNCTION public.f5_agent_standby(UUID, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.f5_agent_standby(UUID, UUID) TO authenticated, service_role;

NOTIFY pgrst, 'reload schema';
COMMIT;
