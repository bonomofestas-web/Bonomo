-- v3.24.0: o funil decide se o agente de IA fica ativo automaticamente nos leads que entram. Idempotente.
-- Padrao TRUE = comportamento de hoje (agente vinculado ao funil assume a prontidao em todo lead novo).
-- FALSE = o agente so entra no lead quando uma pessoa ativa (Reativar/Ativar); a fila do rodizio continua valendo
-- (agente na fila e prioridade de atendimento, independente desta chave).
BEGIN;

ALTER TABLE public.commercial_funnels ADD COLUMN IF NOT EXISTS agent_auto_activate BOOLEAN NOT NULL DEFAULT true;

CREATE OR REPLACE FUNCTION public.f5_agent_assign(p_lead UUID)
RETURNS public.agent_lead_state LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_row public.agent_lead_state;
  v_master UUID; v_funnel UUID; v_venue UUID;
  v_agents UUID[]; v_counter BIGINT; v_agent UUID; v_human BOOLEAN;
BEGIN
  SELECT * INTO v_row FROM agent_lead_state WHERE lead_id = p_lead;
  IF FOUND THEN RETURN v_row; END IF;
  SELECT master_id, funnel_id, venue_id INTO v_master, v_funnel, v_venue FROM leads WHERE id = p_lead AND NOT COALESCE(is_archived, false) AND import_batch_id IS NULL;
  IF v_master IS NULL OR v_funnel IS NULL OR f5_has_wheel(v_funnel, v_venue) THEN RETURN NULL; END IF;
  -- funil com ativacao automatica desligada: o agente so entra quando uma pessoa ativar
  IF NOT COALESCE((SELECT agent_auto_activate FROM commercial_funnels WHERE id = v_funnel), true) THEN RETURN NULL; END IF;
  SELECT array_agg(id ORDER BY created_at, id) INTO v_agents FROM collaborators
   WHERE master_id = v_master AND is_agent AND COALESCE(active, true) AND v_funnel = ANY (agent_funnel_ids);
  IF v_agents IS NULL THEN RETURN NULL; END IF;
  INSERT INTO agent_rotation (funnel_id, counter) VALUES (v_funnel, 1)
    ON CONFLICT (funnel_id) DO UPDATE SET counter = agent_rotation.counter + 1
    RETURNING counter INTO v_counter;
  v_agent := v_agents[1 + ((v_counter - 1) % array_length(v_agents, 1))::int];
  v_human := EXISTS (SELECT 1 FROM lead_activities a WHERE a.lead_id = p_lead AND f5_is_human_activity(a.type, a.title, a.author_id, a.metadata));
  INSERT INTO agent_lead_state (lead_id, master_id, agent_id, owner, state, reason)
  VALUES (p_lead, v_master, v_agent, CASE WHEN v_human THEN 'human' ELSE 'bot' END,
          CASE WHEN v_human THEN 'human' ELSE 'waiting' END, CASE WHEN v_human THEN 'historico_humano' ELSE NULL END)
  ON CONFLICT (lead_id) DO NOTHING;
  SELECT * INTO v_row FROM agent_lead_state WHERE lead_id = p_lead;
  RETURN v_row;
END $$;

NOTIFY pgrst, 'reload schema';
COMMIT;
