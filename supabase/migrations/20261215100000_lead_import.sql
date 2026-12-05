-- v3.12.0: importacao de leads por CSV (lote; agente nao assume sozinho) e devolucao do atendimento em campanhas. Idempotente.
BEGIN;

ALTER TABLE public.leads ADD COLUMN IF NOT EXISTS import_batch_id UUID;
CREATE INDEX IF NOT EXISTS idx_leads_import_batch ON public.leads (master_id, import_batch_id) WHERE import_batch_id IS NOT NULL;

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

CREATE OR REPLACE FUNCTION public.f5_agent_on_lead() RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_role TEXT; c public.funnel_attendance_config; v_agent UUID;
BEGIN
  BEGIN
    IF TG_OP = 'INSERT' THEN
      IF NEW.import_batch_id IS NOT NULL THEN RETURN NEW; END IF; -- importado por arquivo: sem rodizio nem agente
      IF f5_has_wheel(NEW.funnel_id, NEW.venue_id) THEN PERFORM f5_attendance_decide(NEW.id);
      ELSE PERFORM f5_agent_assign(NEW.id);
      END IF;
      RETURN NEW;
    END IF;
    IF NEW.funnel_id IS DISTINCT FROM OLD.funnel_id THEN
      SELECT * INTO c FROM funnel_attendance_config WHERE funnel_id = NEW.funnel_id AND venue_id = NEW.venue_id AND master_id = NEW.master_id;
      IF c.on_move = 'agent' THEN v_agent := f5_agent_serves(c.on_move_agent::text, NEW.master_id, NEW.funnel_id); END IF;
      -- o vínculo antigo cai se o funil novo manda trocar ou se o agente não atende o funil novo
      DELETE FROM agent_lead_state s USING collaborators a
       WHERE s.lead_id = NEW.id AND a.id = s.agent_id
         AND (c.on_move = 'reroll' OR v_agent IS NOT NULL OR NOT COALESCE(NEW.funnel_id = ANY (a.agent_funnel_ids), false));
      IF FOUND THEN UPDATE agent_queue SET status = 'canceled', finished_at = now() WHERE lead_id = NEW.id AND status IN ('queued', 'active'); END IF;
      IF v_agent IS NOT NULL THEN
        INSERT INTO agent_lead_state (lead_id, master_id, agent_id, owner, state, reason)
        VALUES (NEW.id, NEW.master_id, v_agent, 'bot', 'waiting', 'movido') ON CONFLICT (lead_id) DO NOTHING;
        INSERT INTO lead_attendance (lead_id, funnel_id, master_id, starter, agent_id)
        VALUES (NEW.id, NEW.funnel_id, NEW.master_id, 'agent', v_agent) ON CONFLICT (lead_id, funnel_id) DO NOTHING;
      ELSIF c.on_move = 'reroll' THEN
        IF f5_has_wheel(NEW.funnel_id, NEW.venue_id) THEN PERFORM f5_attendance_decide(NEW.id); ELSE PERFORM f5_agent_assign(NEW.id); END IF;
      ELSIF c.funnel_id IS NULL THEN
        PERFORM f5_agent_assign(NEW.id);
      END IF;
      RETURN NEW;
    END IF;
    v_role := COALESCE(NULLIF(current_setting('request.jwt.claims', true), '')::jsonb->>'role', '');
    IF v_role = 'authenticated' AND (
         NEW.stage IS DISTINCT FROM OLD.stage OR NEW.event_type IS DISTINCT FROM OLD.event_type
      OR NEW.event_date IS DISTINCT FROM OLD.event_date OR NEW.estimated_guests IS DISTINCT FROM OLD.estimated_guests
      OR NEW.desired_period IS DISTINCT FROM OLD.desired_period OR NEW.temperature IS DISTINCT FROM OLD.temperature
      OR NEW.notes IS DISTINCT FROM OLD.notes OR NEW.closer_id IS DISTINCT FROM OLD.closer_id
      OR (NEW.name IS DISTINCT FROM OLD.name AND COALESCE(OLD.name, '') ~ '[[:alpha:]]')
    ) THEN
      PERFORM f5_agent_set_human(NEW.id, 'trabalho') FROM agent_lead_state WHERE lead_id = NEW.id AND owner = 'bot';
    END IF;
  EXCEPTION WHEN OTHERS THEN RAISE WARNING 'f5_agent_on_lead: %', SQLERRM;
  END;
  RETURN NEW;
END $$;

-- Campanha: guarda quem atendia antes de o agente assumir, para devolver se ele decidir nao enviar
ALTER TABLE public.followup_targets ADD COLUMN IF NOT EXISTS previous_state JSONB;

NOTIFY pgrst, 'reload schema';
COMMIT;
