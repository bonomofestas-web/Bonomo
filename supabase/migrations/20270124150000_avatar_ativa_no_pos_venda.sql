-- ==============================================================================
-- F5 SYSTEM • AUTOMAÇÃO "ATIVAR AVATAR" NO PÓS-VENDA
-- No pós-venda o card é do cliente e a conversa fica no lead comercial dele (outro funil). A ativação por etapa
-- desistia porque o lead não está no funil de pós-venda. Agora o avatar do pós-venda assume esse lead como
-- convidado do funil (guest_funnel_id = funil do lead), sem mexer no SDR do comercial. Idempotente; mesmo Master.
-- ==============================================================================
CREATE OR REPLACE FUNCTION public.f5_agent_activate_client_by_stage(p_lead uuid, p_funnel uuid, p_stage text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  l RECORD; f RECORD; v_stage JSONB; v_trig JSONB; v_agent uuid; v_agent_name text; v_state agent_lead_state; v_stage_name text;
BEGIN
  BEGIN
    SELECT id, master_id, funnel_id FROM leads INTO l WHERE id = p_lead AND NOT COALESCE(is_archived, false);
    IF l.id IS NULL OR l.master_id IS NULL THEN RETURN; END IF;
    -- lead já no próprio funil de pós-venda: regra normal
    IF l.funnel_id IS NOT DISTINCT FROM p_funnel THEN PERFORM f5_agent_activate_by_stage(p_lead, p_funnel, p_stage); RETURN; END IF;
    SELECT id, stages, parent_funnel_id INTO f FROM commercial_funnels WHERE id = p_funnel AND master_id = l.master_id;
    IF f.id IS NULL THEN RETURN; END IF;
    SELECT s INTO v_stage FROM jsonb_array_elements(COALESCE(f.stages, '[]'::jsonb)) s WHERE s ->> 'id' = p_stage LIMIT 1;
    IF v_stage IS NULL AND f.parent_funnel_id IS NOT NULL THEN
      SELECT s INTO v_stage FROM commercial_funnels pf, jsonb_array_elements(COALESCE(pf.stages, '[]'::jsonb)) s
       WHERE pf.id = f.parent_funnel_id AND pf.master_id = l.master_id AND s ->> 'id' = p_stage LIMIT 1;
    END IF;
    IF v_stage IS NULL THEN RETURN; END IF;
    IF COALESCE((v_stage ->> 'isWon')::boolean, false) OR COALESCE((v_stage ->> 'isLoss')::boolean, false) OR p_stage IN ('lost', 'completed') THEN RETURN; END IF;
    v_stage_name := COALESCE(v_stage ->> 'name', p_stage);
    SELECT t INTO v_trig FROM jsonb_array_elements(COALESCE(v_stage -> 'triggers', '[]'::jsonb)) t WHERE t ->> 'type' = 'activate_avatar' LIMIT 1;
    IF v_trig IS NULL THEN RETURN; END IF;
    -- o avatar precisa atender o funil de pós-venda (ou o principal dele), na mesma conta
    v_agent := COALESCE(f5_agent_serves(v_trig ->> 'agentId', l.master_id, p_funnel),
                        CASE WHEN f.parent_funnel_id IS NOT NULL THEN f5_agent_serves(v_trig ->> 'agentId', l.master_id, f.parent_funnel_id) END);
    IF v_agent IS NULL THEN RETURN; END IF;

    SELECT * INTO v_state FROM agent_lead_state WHERE lead_id = l.id;
    IF NOT FOUND THEN
      INSERT INTO agent_lead_state (lead_id, master_id, agent_id, owner, state, reason)
      VALUES (l.id, l.master_id, v_agent, 'human', 'standby', 'automacao_etapa') ON CONFLICT (lead_id) DO NOTHING;
      SELECT * INTO v_state FROM agent_lead_state WHERE lead_id = l.id;
    END IF;
    IF v_state.lead_id IS NULL OR v_state.master_id <> l.master_id THEN RETURN; END IF;
    IF v_state.owner = 'bot' AND v_state.agent_id IS NOT DISTINCT FROM v_agent AND v_state.guest_funnel_id IS NOT DISTINCT FROM l.funnel_id THEN RETURN; END IF;
    SELECT name INTO v_agent_name FROM collaborators WHERE id = v_agent;

    UPDATE agent_lead_state SET agent_id = v_agent, owner = 'bot', state = 'waiting', reason = 'automacao_etapa', guest_funnel_id = l.funnel_id,
           taken_by = NULL, queued_at = NULL, takeover_due_at = NULL, followup_due_at = NULL, followup_until = NULL, followup_guard_until = NULL,
           idle_check_at = now(), since = now(), updated_at = now()
     WHERE lead_id = l.id;

    INSERT INTO lead_activities (id, lead_id, master_id, type, title, text, author_id, author_name, timestamp, metadata)
    VALUES (gen_random_uuid(), l.id, l.master_id, 'note', 'Avatar de IA ativado pela etapa do pós-venda',
            'O cliente entrou na etapa "' || v_stage_name || '" do pós-venda e o avatar ' || COALESCE(v_agent_name, 'de IA') || ' assumiu o atendimento, junto do responsável humano.',
            v_agent, COALESCE(v_agent_name, 'Agente de IA'), now(), jsonb_build_object('via', 'ai_agent', 'stage_automation', true, 'stage', p_stage, 'post_sale_funnel', p_funnel));
    PERFORM f5_agent_enqueue_event(l.id, 'activated');
  EXCEPTION WHEN OTHERS THEN RAISE WARNING 'f5_agent_activate_client_by_stage: %', SQLERRM;
  END;
END $$;
REVOKE ALL ON FUNCTION public.f5_agent_activate_client_by_stage(uuid, uuid, text) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.f5_agent_client_stage_trigger() RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_lead uuid; v_funnel uuid; v_stage text; v_client text; v_master uuid;
BEGIN
  IF TG_TABLE_NAME = 'clients' THEN
    IF NEW.stage IS NOT DISTINCT FROM OLD.stage THEN RETURN NEW; END IF;
    v_funnel := NEW.funnel_id::uuid; v_stage := NEW.stage; v_client := NEW.id::text; v_master := NEW.master_id;
  ELSE
    IF NEW.stage_id IS NOT DISTINCT FROM OLD.stage_id THEN RETURN NEW; END IF;
    v_funnel := NEW.funnel_id; v_stage := NEW.stage_id; v_master := NEW.master_id;
    SELECT ct.client_id::text INTO v_client FROM contracts ct WHERE ct.id = NEW.contract_id AND ct.master_id = NEW.master_id;
  END IF;
  IF v_funnel IS NULL OR v_client IS NULL THEN RETURN NEW; END IF;
  SELECT cl.commercial_lead_id INTO v_lead FROM clients cl WHERE cl.id::text = v_client AND cl.master_id = v_master;
  IF v_lead IS NOT NULL THEN PERFORM f5_agent_activate_client_by_stage(v_lead, v_funnel, v_stage); END IF;
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'f5_agent_client_stage_trigger: %', SQLERRM;
  RETURN NEW;
END $$;
