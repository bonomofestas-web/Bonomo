-- v3.26.0: agente vinculado ao funil fica CONECTADO a todo lead novo, inclusive em funil com esteira.
-- Conectado (agent_lead_state, bot/waiting) = o agente e avisado das mensagens e decide quando atuar.
-- A esteira (lead_attendance.starter) continua sendo o aval para comecar na hora; esta migracao nao mexe nela.
-- Respeita agent_auto_activate do funil, lead importado, arquivado e historico humano. Idempotente.
BEGIN;

CREATE OR REPLACE FUNCTION public.f5_agent_connect(p_lead UUID) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_master UUID; v_funnel UUID; v_agents UUID[]; v_counter BIGINT; v_agent UUID; v_human BOOLEAN;
BEGIN
  IF EXISTS (SELECT 1 FROM agent_lead_state WHERE lead_id = p_lead) THEN RETURN; END IF;
  SELECT master_id, funnel_id INTO v_master, v_funnel FROM leads
   WHERE id = p_lead AND NOT COALESCE(is_archived, false) AND import_batch_id IS NULL;
  IF v_master IS NULL OR v_funnel IS NULL THEN RETURN; END IF;
  IF NOT COALESCE((SELECT agent_auto_activate FROM commercial_funnels WHERE id = v_funnel AND master_id = v_master), true) THEN RETURN; END IF;
  SELECT array_agg(id ORDER BY created_at, id) INTO v_agents FROM collaborators
   WHERE master_id = v_master AND is_agent AND COALESCE(active, true) AND v_funnel = ANY (agent_funnel_ids);
  IF v_agents IS NULL THEN RETURN; END IF;
  INSERT INTO agent_rotation (funnel_id, counter) VALUES (v_funnel, 1)
    ON CONFLICT (funnel_id) DO UPDATE SET counter = agent_rotation.counter + 1
    RETURNING counter INTO v_counter;
  v_agent := v_agents[1 + ((v_counter - 1) % array_length(v_agents, 1))::int];
  v_human := EXISTS (SELECT 1 FROM lead_activities a WHERE a.lead_id = p_lead AND f5_is_human_activity(a.type, a.title, a.author_id, a.metadata));
  INSERT INTO agent_lead_state (lead_id, master_id, agent_id, owner, state, reason)
  VALUES (p_lead, v_master, v_agent, CASE WHEN v_human THEN 'human' ELSE 'bot' END,
          CASE WHEN v_human THEN 'human' ELSE 'waiting' END, CASE WHEN v_human THEN 'historico_humano' ELSE 'conectado' END)
  ON CONFLICT (lead_id) DO NOTHING;
END $$;
REVOKE ALL ON FUNCTION public.f5_agent_connect(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.f5_agent_connect(UUID) TO service_role;

-- Roda depois do gatilho principal (ordem alfabetica): se a esteira nao conectou ninguem, conecta o agente do funil.
CREATE OR REPLACE FUNCTION public.f5_agent_connect_on_insert() RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  BEGIN
    PERFORM f5_agent_connect(NEW.id);
  EXCEPTION WHEN OTHERS THEN RAISE WARNING 'f5_agent_connect_on_insert: %', SQLERRM;
  END;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS trg_f5_agent_on_lead_standby ON public.leads;
CREATE TRIGGER trg_f5_agent_on_lead_standby AFTER INSERT ON public.leads FOR EACH ROW EXECUTE FUNCTION public.f5_agent_connect_on_insert();

NOTIFY pgrst, 'reload schema';
COMMIT;
