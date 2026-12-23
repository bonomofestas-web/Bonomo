-- Automação de etapa: "ativar avatar de IA". Quando o card entra numa etapa que tem a automação (type 'activate_avatar',
-- agentId), o avatar escolhido assume o lead e SUBSTITUI o que já estava. Vale para qualquer origem do movimento
-- (tela, avatar, importação). Idempotente. Isolamento: f5_agent_serves confere o mesmo Master e o vínculo do avatar ao funil.
-- Etapas de ganho/perdido não ativam. Pós-venda: só age quando existe lead naquele funil (não cria lead).

CREATE OR REPLACE FUNCTION public.f5_agent_activate_by_stage(p_lead uuid, p_funnel uuid, p_stage text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  l RECORD; f RECORD; v_stage JSONB; v_trig JSONB; v_agent uuid; v_agent_name text; v_state agent_lead_state;
  v_owner uuid; v_owner_name text; a RECORD; v_stage_name text;
BEGIN
  BEGIN
    SELECT id, master_id, funnel_id, venue_id, sdr_id INTO l FROM leads WHERE id = p_lead AND NOT COALESCE(is_archived, false);
    IF l.id IS NULL OR l.master_id IS NULL OR l.funnel_id IS DISTINCT FROM p_funnel THEN RETURN; END IF;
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
    v_agent := f5_agent_serves(v_trig ->> 'agentId', l.master_id, l.funnel_id);
    IF v_agent IS NULL THEN RETURN; END IF; -- avatar de outra conta, inativo ou fora do funil

    SELECT * INTO v_state FROM agent_lead_state WHERE lead_id = l.id;
    IF NOT FOUND THEN
      INSERT INTO agent_lead_state (lead_id, master_id, agent_id, owner, state, reason)
      VALUES (l.id, l.master_id, v_agent, 'human', 'standby', 'automacao_etapa') ON CONFLICT (lead_id) DO NOTHING;
      SELECT * INTO v_state FROM agent_lead_state WHERE lead_id = l.id;
    END IF;
    IF v_state.lead_id IS NULL OR v_state.master_id <> l.master_id THEN RETURN; END IF;
    SELECT name INTO v_agent_name FROM collaborators WHERE id = v_agent;

    IF v_state.owner = 'bot' AND v_state.agent_id IS NOT DISTINCT FROM v_agent THEN RETURN; END IF; -- já é ele

    IF v_state.owner = 'bot' THEN
      -- outro avatar: o da automação passa a ser a prioridade e substitui o anterior
      UPDATE agent_lead_state SET agent_id = v_agent, reason = 'automacao_etapa', updated_at = now() WHERE lead_id = l.id;
      UPDATE lead_attendance SET agent_id = v_agent WHERE lead_id = l.id AND funnel_id = l.funnel_id;
    ELSE
      SELECT starter, agent_id INTO a FROM lead_attendance WHERE lead_id = l.id AND funnel_id = l.funnel_id;
      UPDATE agent_lead_state SET agent_id = v_agent, owner = 'bot', state = 'waiting', reason = 'automacao_etapa',
             taken_by = NULL, queued_at = NULL, takeover_due_at = NULL, followup_due_at = NULL, followup_until = NULL, followup_guard_until = NULL,
             idle_check_at = now(), since = now(), updated_at = now(),
             prev_sdr_id = l.sdr_id, prev_starter = a.starter, prev_agent_id = a.agent_id
       WHERE lead_id = l.id;
      v_owner := f5_agent_owner(l.funnel_id, l.venue_id, v_agent, l.master_id);
      IF v_owner IS NOT NULL AND v_owner IS DISTINCT FROM l.sdr_id THEN
        SELECT name INTO v_owner_name FROM collaborators WHERE id = v_owner;
        UPDATE leads SET sdr_id = v_owner, sdr_name = v_owner_name, assigned_to = v_owner_name WHERE id = l.id AND master_id = l.master_id;
      END IF;
      INSERT INTO lead_attendance (lead_id, funnel_id, master_id, starter, agent_id)
      VALUES (l.id, l.funnel_id, l.master_id, 'agent', v_agent)
      ON CONFLICT (lead_id, funnel_id) DO UPDATE SET starter = 'agent', agent_id = excluded.agent_id;
    END IF;

    INSERT INTO lead_activities (id, lead_id, master_id, type, title, text, author_id, author_name, timestamp, metadata)
    VALUES (gen_random_uuid(), l.id, l.master_id, 'note', 'Avatar de IA ativado pela etapa',
            'O lead entrou na etapa "' || v_stage_name || '" e o avatar ' || COALESCE(v_agent_name, 'de IA') || ' assumiu o atendimento.',
            v_agent, COALESCE(v_agent_name, 'Agente de IA'), now(), jsonb_build_object('via', 'ai_agent', 'stage_automation', true, 'stage', p_stage));
    PERFORM f5_agent_enqueue_event(l.id, 'activated');
  EXCEPTION WHEN OTHERS THEN RAISE WARNING 'f5_agent_activate_by_stage: %', SQLERRM;
  END;
END $$;
REVOKE ALL ON FUNCTION public.f5_agent_activate_by_stage(uuid, uuid, text) FROM PUBLIC, anon, authenticated;

-- Lead que muda de etapa (comercial, e pós-venda quando o lead vive no funil de pós-venda)
CREATE OR REPLACE FUNCTION public.f5_agent_stage_trigger() RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NEW.stage IS DISTINCT FROM OLD.stage AND NEW.funnel_id IS NOT DISTINCT FROM OLD.funnel_id THEN
    PERFORM f5_agent_activate_by_stage(NEW.id, NEW.funnel_id, NEW.stage);
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_f5_agent_stage_activate ON public.leads;
CREATE TRIGGER trg_f5_agent_stage_activate AFTER UPDATE OF stage ON public.leads
  FOR EACH ROW EXECUTE FUNCTION public.f5_agent_stage_trigger();

-- Pós-venda: card do cliente (funil principal) e colocações nos subfunis. Acha o lead pelo vínculo do cliente, no mesmo Master.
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
  IF v_lead IS NOT NULL THEN PERFORM f5_agent_activate_by_stage(v_lead, v_funnel, v_stage); END IF;
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'f5_agent_client_stage_trigger: %', SQLERRM;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_f5_agent_client_stage ON public.clients;
CREATE TRIGGER trg_f5_agent_client_stage AFTER UPDATE OF stage ON public.clients
  FOR EACH ROW EXECUTE FUNCTION public.f5_agent_client_stage_trigger();
DROP TRIGGER IF EXISTS trg_f5_agent_placement_stage ON public.contract_funnel_placements;
CREATE TRIGGER trg_f5_agent_placement_stage AFTER UPDATE OF stage_id ON public.contract_funnel_placements
  FOR EACH ROW EXECUTE FUNCTION public.f5_agent_client_stage_trigger();

NOTIFY pgrst, 'reload schema';
