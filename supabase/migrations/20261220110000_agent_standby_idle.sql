-- v3.32.1: Standby por inatividade. Com o agente em Standby e a conversa aberta, 5 (X) min sem NENHUMA interacao
-- (mensagem do cliente ou da equipe autorizada) -> o F5 passa o lead ao agente. Cada mensagem reinicia a contagem;
-- conversa encerrada (por quem for) cancela o prazo. Entrar em Standby (a equipe agiu) ja comeca a contar.
-- Agente parado = Standby ('agente_ocioso'): cliente escreveu, ele responde na hora. Marcar Standby no funil poe
-- todos os leads abertos em Standby. Idempotente.
-- Requer 20261220100000_agent_funnel_rules.sql.
BEGIN;

CREATE OR REPLACE FUNCTION public.f5_agent_set_human(p_lead UUID, p_reason TEXT, p_needs BOOLEAN DEFAULT false, p_task UUID DEFAULT NULL, p_activity UUID DEFAULT NULL)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_by UUID; v_min INTEGER;
BEGIN
  IF p_activity IS NOT NULL THEN SELECT author_id INTO v_by FROM lead_activities WHERE id = p_activity; END IF;
  IF v_by IS NULL AND NOT p_needs THEN v_by := f5_current_collaborator_id(); END IF; -- acao na tela; no servidor fica vazio
  IF NOT p_needs AND p_reason IN ('mensagem', 'trabalho', 'assumido')
     AND NOT EXISTS (SELECT 1 FROM lead_activities a WHERE a.id = p_activity
                      AND (COALESCE((a.metadata->>'isSessionEnd')::boolean, false) OR COALESCE(a.title, '') ~* 'conversa encerrada|atendimento finalizado')) THEN
    v_min := f5_agent_rule_minutes((SELECT funnel_id FROM leads WHERE id = p_lead), 'standby_minutes');
  END IF;
  UPDATE agent_lead_state SET owner = 'human',
         state = CASE WHEN p_needs THEN 'needs_human'
                      WHEN p_reason IN ('mensagem', 'trabalho', 'assumido') THEN 'standby'
                      ELSE 'human' END,
         reason = p_reason, task_id = p_task, cause_activity_id = p_activity, taken_by = v_by, queued_at = NULL,
         takeover_due_at = CASE WHEN v_min IS NOT NULL THEN now() + make_interval(mins => v_min) END, since = now(), updated_at = now()
   WHERE lead_id = p_lead;
  UPDATE agent_queue SET status = CASE WHEN p_needs THEN 'handoff' ELSE 'canceled' END, finished_at = now()
   WHERE lead_id = p_lead AND status IN ('queued', 'active');
END $$;
REVOKE ALL ON FUNCTION public.f5_agent_set_human(UUID, TEXT, BOOLEAN, UUID, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.f5_agent_set_human(UUID, TEXT, BOOLEAN, UUID, UUID) TO service_role;

CREATE OR REPLACE FUNCTION public.f5_agent_on_activity() RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v agent_lead_state; v_funnel UUID; v_min INTEGER; v_inbound BOOLEAN;
BEGIN
  BEGIN
    IF TG_OP = 'UPDATE' THEN
      IF NEW.metadata->>'via' = 'ai_agent' THEN
        UPDATE agent_lead_state SET owner = 'bot', state = 'waiting', reason = NULL, cause_activity_id = NULL, updated_at = now()
         WHERE lead_id = NEW.lead_id AND cause_activity_id = NEW.id;
      END IF;
      RETURN NEW;
    END IF;
    SELECT * INTO v FROM agent_lead_state WHERE lead_id = NEW.lead_id;
    IF NOT FOUND THEN RETURN NEW; END IF;
    IF NEW.timestamp < now() - interval '10 minutes' THEN RETURN NEW; END IF; -- importacao de historico
    SELECT funnel_id INTO v_funnel FROM leads WHERE id = NEW.lead_id;
    v_inbound := NEW.type = 'contact' AND NEW.author_id IS NULL AND COALESCE(NEW.title, '') ILIKE '%recebid%';

    IF v.owner = 'human' AND v.state = 'standby' THEN
      IF NEW.type <> 'contact' OR COALESCE((NEW.metadata->>'isViewAudit')::boolean, false) OR COALESCE(NEW.title, '') = 'Mensagem Visualizada' THEN
        RETURN NEW;
      END IF;
      IF COALESCE((NEW.metadata->>'isSessionEnd')::boolean, false)
         OR COALESCE(NEW.title, '') ~* 'conversa encerrada|atendimento finalizado|sess[aã]o encerrada' THEN
        -- conversa encerrada (pela equipe ou pelo agente): sem prazo, o agente nao assume
        UPDATE agent_lead_state SET takeover_due_at = NULL, updated_at = now() WHERE lead_id = NEW.lead_id AND takeover_due_at IS NOT NULL;
        RETURN NEW;
      END IF;
      IF v_inbound AND v.reason = 'agente_ocioso' THEN
        -- conversa do agente parada e o cliente escreveu: o agente responde na hora
        UPDATE agent_lead_state SET owner = 'bot', state = 'waiting', reason = NULL, takeover_due_at = NULL, since = now(), updated_at = now()
         WHERE lead_id = NEW.lead_id;
        PERFORM f5_agent_enqueue(NEW.lead_id, NEW.id);
        RETURN NEW;
      END IF;
      IF NOT v_inbound AND NEW.author_id IS NULL AND v.last_bot_send_at > now() - interval '90 seconds' THEN RETURN NEW; END IF; -- eco do agente
      IF COALESCE(NEW.metadata->>'via', '') = 'ai_agent' THEN RETURN NEW; END IF;
      IF v_inbound OR NEW.author_id IS NULL OR f5_agent_can_intervene(NEW.author_id, v_funnel) THEN
        -- qualquer interacao (cliente ou equipe autorizada) reinicia a contagem; equipe falando = Standby da equipe
        v_min := f5_agent_rule_minutes(v_funnel, 'standby_minutes');
        UPDATE agent_lead_state SET
               reason = CASE WHEN NOT v_inbound AND reason = 'agente_ocioso' THEN 'mensagem' ELSE reason END,
               takeover_due_at = CASE WHEN v_min IS NOT NULL THEN GREATEST(NEW.timestamp, now()) + make_interval(mins => v_min) ELSE takeover_due_at END,
               updated_at = now()
         WHERE lead_id = NEW.lead_id;
      END IF;
      RETURN NEW;
    END IF;

    IF v.owner <> 'bot' THEN RETURN NEW; END IF;
    IF NOT f5_is_human_activity(NEW.type, NEW.title, NEW.author_id, NEW.metadata) THEN RETURN NEW; END IF;
    IF NEW.author_id IS NULL AND v.last_bot_send_at > now() - interval '90 seconds' THEN RETURN NEW; END IF; -- eco do bot
    IF NEW.author_id IS NOT NULL AND NOT f5_agent_can_intervene(NEW.author_id, v_funnel) THEN RETURN NEW; END IF; -- sem permissao nao tira o agente
    PERFORM f5_agent_set_human(NEW.lead_id, CASE WHEN NEW.type = 'contact' THEN 'mensagem' ELSE 'trabalho' END, false, NULL, NEW.id);
  EXCEPTION WHEN OTHERS THEN RAISE WARNING 'f5_agent_on_activity: %', SQLERRM;
  END;
  RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION public.f5_agent_auto_takeover(p_lead UUID)
RETURNS UUID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v agent_lead_state; l RECORD; v_owner UUID; v_owner_name TEXT; v_agent_name TEXT; v_min INTEGER;
BEGIN
  SELECT * INTO v FROM agent_lead_state
   WHERE lead_id = p_lead AND owner = 'human' AND state = 'standby' AND takeover_due_at <= now() FOR UPDATE SKIP LOCKED;
  IF NOT FOUND THEN RETURN NULL; END IF;
  SELECT id, master_id, funnel_id, venue_id, sdr_id INTO l FROM leads
   WHERE id = p_lead AND master_id = v.master_id AND NOT COALESCE(is_archived, false);
  IF l.id IS NULL OR f5_agent_serves(v.agent_id::text, l.master_id, l.funnel_id) IS NULL THEN
    UPDATE agent_lead_state SET takeover_due_at = NULL, updated_at = now() WHERE lead_id = p_lead;
    RETURN NULL;
  END IF;
  -- conversa encerrada (ultima atividade de conversa e o encerramento): nao assume
  IF EXISTS (SELECT 1 FROM (SELECT a.metadata, a.title FROM lead_activities a
                             WHERE a.lead_id = p_lead AND a.type = 'contact' AND NOT COALESCE((a.metadata->>'isViewAudit')::boolean, false)
                               AND COALESCE(a.title, '') <> 'Mensagem Visualizada'
                             ORDER BY a.timestamp DESC LIMIT 1) z
              WHERE COALESCE((z.metadata->>'isSessionEnd')::boolean, false) OR COALESCE(z.title, '') ~* 'conversa encerrada|atendimento finalizado') THEN
    UPDATE agent_lead_state SET takeover_due_at = NULL, updated_at = now() WHERE lead_id = p_lead;
    RETURN NULL;
  END IF;
  v_min := COALESCE(f5_agent_rule_minutes(l.funnel_id, 'standby_minutes'), f5_agent_rule_minutes(l.funnel_id, 'new_lead_minutes'));

  UPDATE agent_lead_state SET owner = 'bot', state = 'waiting', reason = 'sem_interacao', task_id = NULL, cause_activity_id = NULL,
         taken_by = NULL, queued_at = NULL, takeover_due_at = NULL, since = now(), updated_at = now()
   WHERE lead_id = p_lead;

  -- o agente vira a prioridade: SDR do lead passa a ser o SDR do agente
  v_owner := f5_agent_owner(l.funnel_id, l.venue_id, v.agent_id, l.master_id);
  IF v_owner IS NOT NULL AND v_owner IS DISTINCT FROM l.sdr_id THEN
    SELECT name INTO v_owner_name FROM collaborators WHERE id = v_owner;
    UPDATE leads SET sdr_id = v_owner, sdr_name = v_owner_name, assigned_to = v_owner_name WHERE id = l.id AND master_id = l.master_id;
  END IF;
  INSERT INTO lead_attendance (lead_id, funnel_id, master_id, starter, agent_id)
  VALUES (l.id, l.funnel_id, l.master_id, 'agent', v.agent_id)
  ON CONFLICT (lead_id, funnel_id) DO UPDATE SET starter = 'agent', agent_id = excluded.agent_id;

  SELECT name INTO v_agent_name FROM collaborators WHERE id = v.agent_id;
  INSERT INTO lead_activities (id, lead_id, master_id, type, title, text, author_id, author_name, timestamp, metadata)
  VALUES (gen_random_uuid(), l.id, l.master_id, 'note', 'Agente de IA assumiu o atendimento',
          'Conversa aberta sem interação' || CASE WHEN v_min IS NOT NULL THEN ' por ' || v_min || ' min' ELSE '' END || '.'
            || CASE WHEN v_owner_name IS NOT NULL THEN ' SDR responsável: ' || v_owner_name || '.' ELSE '' END,
          v.agent_id, COALESCE(v_agent_name, 'Agente de IA'), now(),
          jsonb_build_object('via', 'ai_agent', 'auto_takeover', true, 'minutes', v_min));

  PERFORM f5_agent_enqueue_event(l.id, 'auto_takeover');
  RETURN v.agent_id;
END $$;
REVOKE ALL ON FUNCTION public.f5_agent_auto_takeover(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.f5_agent_auto_takeover(UUID) TO service_role;

-- Agente terminou de atuar (acionado/escrevendo -> aguardando) em funil com Standby: volta para Standby.
-- 'agente_ocioso' = conversa do agente parada: se o cliente escrever, ele responde na hora (sem prazo).
CREATE OR REPLACE FUNCTION public.f5_agent_idle_standby() RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NEW.owner = 'bot' AND NEW.state = 'waiting' AND OLD.state IN ('acionado', 'replying')
     AND f5_agent_rule_minutes((SELECT funnel_id FROM leads WHERE id = NEW.lead_id), 'standby_minutes') IS NOT NULL THEN
    NEW.owner := 'human'; NEW.state := 'standby'; NEW.reason := 'agente_ocioso';
    NEW.takeover_due_at := NULL; NEW.taken_by := NULL; NEW.queued_at := NULL; NEW.since := now();
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.f5_agent_idle_standby() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS trg_f5_agent_idle_standby ON public.agent_lead_state;
CREATE TRIGGER trg_f5_agent_idle_standby BEFORE UPDATE OF state ON public.agent_lead_state
  FOR EACH ROW EXECUTE FUNCTION public.f5_agent_idle_standby();

-- Marcar Standby no funil: TODOS os leads abertos ficam em Standby, inclusive os que o agente tinha assumido e estao
-- parados e os que pediram humano. So fica de fora quem esta com o agente atuando agora (fila/acionado/escrevendo),
-- que volta sozinho para Standby ao terminar.
-- Sem prazo ate a proxima interacao. Funil sem Standby: mantem o comportamento anterior (so vincula).
CREATE OR REPLACE FUNCTION public.f5_agent_apply_funnel_core(p_master UUID, p_funnel UUID)
RETURNS INTEGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_agents UUID[]; v_won TEXT[]; n INTEGER := 0; m INTEGER := 0; r RECORD; v_counter BIGINT; v_standby BOOLEAN;
BEGIN
  SELECT array_agg(id ORDER BY created_at, id) INTO v_agents FROM collaborators
   WHERE master_id = p_master AND is_agent AND COALESCE(active, true) AND p_funnel = ANY (agent_funnel_ids);
  IF v_agents IS NULL THEN RETURN 0; END IF;
  v_standby := f5_agent_rule_minutes(p_funnel, 'standby_minutes') IS NOT NULL;
  SELECT array_agg(s ->> 'id') INTO v_won FROM commercial_funnels f, jsonb_array_elements(CASE WHEN jsonb_typeof(f.stages) = 'array' THEN f.stages ELSE '[]'::jsonb END) s
   WHERE f.id = p_funnel AND f.master_id = p_master
     AND ((s ->> 'id') IN ('deal_closed', 'lost') OR lower(COALESCE(s ->> 'isWon', '')) = 'true' OR lower(COALESCE(s ->> 'isLoss', '')) = 'true');
  FOR r IN SELECT l.id FROM leads l
            WHERE l.master_id = p_master AND l.funnel_id = p_funnel AND NOT COALESCE(l.is_archived, false) AND l.import_batch_id IS NULL
              AND NOT (l.stage = ANY (COALESCE(v_won, '{}'::text[])))
              AND NOT EXISTS (SELECT 1 FROM agent_lead_state s WHERE s.lead_id = l.id)
            ORDER BY l.created_at DESC LIMIT 5000 LOOP
    INSERT INTO agent_rotation (funnel_id, counter) VALUES (p_funnel, 1)
      ON CONFLICT (funnel_id) DO UPDATE SET counter = agent_rotation.counter + 1 RETURNING counter INTO v_counter;
    INSERT INTO agent_lead_state (lead_id, master_id, agent_id, owner, state, reason)
    VALUES (r.id, p_master, v_agents[1 + ((v_counter - 1) % array_length(v_agents, 1))::int], 'human', 'standby', 'regra_do_funil')
    ON CONFLICT (lead_id) DO NOTHING;
    n := n + 1;
  END LOOP;
  UPDATE agent_lead_state s SET owner = 'human', state = 'standby',
         reason = CASE WHEN s.owner = 'bot' THEN 'agente_ocioso' ELSE 'regra_do_funil' END,
         taken_by = NULL, queued_at = NULL, takeover_due_at = NULL, since = now(), updated_at = now()
    FROM leads l
   WHERE s.lead_id = l.id AND l.master_id = p_master AND l.funnel_id = p_funnel AND s.master_id = p_master
     AND NOT COALESCE(l.is_archived, false) AND NOT (l.stage = ANY (COALESCE(v_won, '{}'::text[])))
     AND ((s.owner = 'human' AND s.state = 'human')
          OR (v_standby AND s.owner = 'human' AND s.state = 'needs_human')
          OR (v_standby AND s.owner = 'bot' AND s.state = 'waiting'));
  GET DIAGNOSTICS m = ROW_COUNT;
  RETURN n + m;
END $$;
REVOKE ALL ON FUNCTION public.f5_agent_apply_funnel_core(UUID, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.f5_agent_apply_funnel_core(UUID, UUID) TO service_role;

COMMIT;
