-- PRODUCAO v3.33.0 - PASSO 1 de 2: regras do agente. Rode tudo de uma vez no SQL Editor da producao. Idempotente.
-- Contem, em ordem: 20261220120000, 20261220130000 e 20261221100000. (20261220100000 e 20261220110000 ja foram aplicadas.)

-- ================= 20261220120000_agent_owner_persistent =================
-- v3.32.4: regras finais do agente (configuradas no funil). Idempotente. Requer 20261220110000_agent_standby_idle.sql.
-- * "Agente assumiu" e POSSE: parado, o lead continua do agente. So muda pelo F5 (prazo) ou por pessoa autorizada.
-- * Todo lead nasce com o agente ligado em Standby da equipe (inclusive na vez de um humano no rodizio), com o prazo
--   do funil. Sem interacao e com a conversa aberta, o F5 passa o lead ao agente ("lead.auto_assumed").
-- * Conversa do agente parada pelo prazo: o F5 manda o aviso UMA vez ("lead.auto_assumed", reason conversa_parada)
--   para ele decidir: continuar/follow-up ou devolver ao SDR anterior (return_to_team) e encerrar a conversa.
--   So arma de novo quando o cliente ou a equipe escreverem.
-- * Etapas do agente (agent_rules.takeover_stages): fora delas o agente nao assume, nao recebe aviso e o lead volta
--   para a equipe. Ganho/perdido nunca contam; mover para perdido continua liberado para o agente.
BEGIN;

DROP TRIGGER IF EXISTS trg_f5_agent_idle_standby ON public.agent_lead_state;

ALTER TABLE public.agent_lead_state ADD COLUMN IF NOT EXISTS idle_check_at TIMESTAMPTZ;   -- aviso de conversa parada ja enviado
ALTER TABLE public.agent_lead_state ADD COLUMN IF NOT EXISTS prev_sdr_id UUID;            -- SDR antes do F5 passar ao agente
ALTER TABLE public.agent_lead_state ADD COLUMN IF NOT EXISTS prev_starter TEXT;
ALTER TABLE public.agent_lead_state ADD COLUMN IF NOT EXISTS prev_agent_id UUID;

-- leads que voltaram para Standby so porque o agente parou de responder: sao do agente de novo
UPDATE public.agent_lead_state SET owner = 'bot', state = 'waiting', reason = 'agente_assumiu', takeover_due_at = NULL, updated_at = now()
 WHERE owner = 'human' AND state = 'standby' AND reason = 'agente_ocioso';

-- ── Etapas em que o agente age (ganho/perdido nunca; sem lista no funil, todas as outras)
CREATE OR REPLACE FUNCTION public.f5_agent_stage_allowed(p_funnel UUID, p_stage TEXT)
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT CASE
    WHEN p_stage IS NULL OR f.id IS NULL THEN true
    WHEN p_stage IN ('deal_closed', 'lost') OR EXISTS (
      SELECT 1 FROM jsonb_array_elements(CASE WHEN jsonb_typeof(f.stages) = 'array' THEN f.stages ELSE '[]'::jsonb END) s
       WHERE s ->> 'id' = p_stage AND (lower(COALESCE(s ->> 'isWon', '')) = 'true' OR lower(COALESCE(s ->> 'isLoss', '')) = 'true')) THEN false
    WHEN jsonb_typeof(f.agent_rules -> 'takeover_stages') = 'array' THEN f.agent_rules -> 'takeover_stages' ? p_stage
    ELSE true END
  FROM (SELECT 1) one LEFT JOIN commercial_funnels f ON f.id = p_funnel
$$;
REVOKE ALL ON FUNCTION public.f5_agent_stage_allowed(UUID, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.f5_agent_stage_allowed(UUID, TEXT) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.f5_agent_stage_allowed_lead(p_lead UUID)
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT COALESCE((SELECT f5_agent_stage_allowed(funnel_id, stage) FROM leads WHERE id = p_lead), true)
$$;
REVOKE ALL ON FUNCTION public.f5_agent_stage_allowed_lead(UUID) FROM PUBLIC, anon, authenticated;

-- Prazo do lead novo: o do lead novo; sem ele, o do Standby (todo lead nasce em Standby da equipe)
CREATE OR REPLACE FUNCTION public.f5_agent_initial_due(p_funnel UUID)
RETURNS TIMESTAMPTZ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT CASE WHEN m > 0 THEN now() + make_interval(mins => m) END
    FROM (SELECT COALESCE(f5_agent_rule_minutes(p_funnel, 'new_lead_minutes'), f5_agent_rule_minutes(p_funnel, 'standby_minutes')) m) x
$$;
REVOKE ALL ON FUNCTION public.f5_agent_initial_due(UUID) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.f5_attendance_decide(p_lead uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  l record; v_cfg jsonb; v_slot text; v_agent uuid; v_sdr record; v_owner uuid;
  v_pos bigint; v_queue text[];
BEGIN
  SELECT id, master_id, funnel_id, venue_id, source_id INTO l FROM leads WHERE id = p_lead;
  IF NOT public.f5_has_wheel(l.funnel_id, l.venue_id) THEN RETURN; END IF;

  IF l.source_id IS NULL THEN
    INSERT INTO lead_attendance (lead_id, funnel_id, master_id, starter) VALUES (l.id, l.funnel_id, l.master_id, 'human')
    ON CONFLICT (lead_id, funnel_id) DO NOTHING;
    RETURN;
  END IF;

  SELECT venue_distribution_config -> (l.venue_id::text) INTO v_cfg FROM commercial_funnels WHERE id = l.funnel_id AND master_id = l.master_id;

  SELECT array_agg(x.id ORDER BY x.ord) INTO v_queue
    FROM jsonb_array_elements_text(v_cfg -> 'queue') WITH ORDINALITY x(id, ord)
    JOIN collaborators p ON p.id::text = x.id AND COALESCE(p.active, true) AND COALESCE(p.master_id, p.id) = l.master_id
                        AND (NOT COALESCE(p.is_agent, false)
                             OR (l.funnel_id = ANY (p.agent_funnel_ids) AND f5_agent_owner(l.funnel_id, l.venue_id, p.id, l.master_id) IS NOT NULL));
  IF v_queue IS NULL THEN RETURN; END IF;

  INSERT INTO funnel_attendance_config (funnel_id, venue_id, master_id, counter)
  VALUES (l.funnel_id, l.venue_id, l.master_id, 1)
  ON CONFLICT (funnel_id, venue_id) DO UPDATE SET counter = funnel_attendance_config.counter + 1
  RETURNING counter INTO v_pos;

  v_slot := v_queue[1 + ((v_pos - 1) % cardinality(v_queue))::int];
  v_agent := f5_agent_serves(v_slot, l.master_id, l.funnel_id);

  INSERT INTO lead_attendance (lead_id, funnel_id, master_id, starter, agent_id)
  VALUES (l.id, l.funnel_id, l.master_id, CASE WHEN v_agent IS NULL THEN 'human' ELSE 'agent' END, v_agent)
  ON CONFLICT (lead_id, funnel_id) DO UPDATE SET starter = excluded.starter, agent_id = excluded.agent_id;

  IF v_agent IS NULL THEN
    SELECT id, name INTO v_sdr FROM collaborators WHERE id::text = v_slot;
  ELSE
    INSERT INTO agent_lead_state (lead_id, master_id, agent_id, owner, state, reason)
    VALUES (l.id, l.master_id, v_agent, 'bot', 'waiting', 'esteira')
    ON CONFLICT (lead_id) DO NOTHING;
    v_owner := f5_agent_owner(l.funnel_id, l.venue_id, v_agent, l.master_id);
    SELECT id, name INTO v_sdr FROM collaborators WHERE id = v_owner;
  END IF;

  UPDATE leads SET sdr_id = v_sdr.id, sdr_name = v_sdr.name, assigned_to = v_sdr.name WHERE id = l.id;
  -- vez da equipe: o agente ja fica ligado em Standby, com o prazo da equipe correndo
  IF v_agent IS NULL AND f5_agent_initial_due(l.funnel_id) IS NOT NULL THEN
    PERFORM f5_agent_connect(l.id);
  END IF;
END $$;
REVOKE ALL ON FUNCTION public.f5_attendance_decide(uuid) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.f5_agent_enqueue(p_lead UUID, p_activity UUID)
RETURNS BOOLEAN LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v agent_lead_state;
BEGIN
  SELECT * INTO v FROM agent_lead_state WHERE lead_id = p_lead AND owner = 'bot';
  IF NOT FOUND THEN RETURN false; END IF;
  IF NOT f5_agent_stage_allowed_lead(p_lead) THEN RETURN false; END IF; -- etapa fora do agente
  INSERT INTO agent_queue (master_id, agent_id, lead_id, activity_id) VALUES (v.master_id, v.agent_id, p_lead, p_activity)
  ON CONFLICT (lead_id) WHERE status = 'queued' DO UPDATE SET activity_id = EXCLUDED.activity_id;
  UPDATE agent_lead_state SET state = CASE WHEN state IN ('replying', 'acionado') THEN state ELSE 'queued' END,
         queued_at = CASE WHEN state IN ('replying', 'acionado', 'queued') THEN queued_at ELSE now() END, updated_at = now() WHERE lead_id = p_lead;
  RETURN true;
END $$;

CREATE OR REPLACE FUNCTION public.f5_agent_enqueue_event(p_lead UUID, p_kind TEXT)
RETURNS BOOLEAN LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v agent_lead_state; v_act UUID;
BEGIN
  IF p_kind NOT IN ('activated', 'auto_takeover') THEN RAISE EXCEPTION 'kind invalido'; END IF;
  SELECT * INTO v FROM agent_lead_state WHERE lead_id = p_lead AND owner = 'bot';
  IF NOT FOUND THEN RETURN false; END IF;
  IF NOT f5_agent_stage_allowed_lead(p_lead) THEN RETURN false; END IF; -- etapa fora do agente
  SELECT id INTO v_act FROM lead_activities WHERE lead_id = p_lead AND type = 'contact' AND title ILIKE '%recebid%'
   ORDER BY timestamp DESC LIMIT 1;
  INSERT INTO agent_queue (master_id, agent_id, lead_id, activity_id, kind) VALUES (v.master_id, v.agent_id, p_lead, v_act, p_kind)
  ON CONFLICT (lead_id) WHERE status = 'queued' DO UPDATE SET kind = EXCLUDED.kind, activity_id = COALESCE(EXCLUDED.activity_id, agent_queue.activity_id);
  UPDATE agent_lead_state SET state = CASE WHEN state IN ('replying', 'acionado') THEN state ELSE 'queued' END,
         queued_at = COALESCE(queued_at, now()), updated_at = now() WHERE lead_id = p_lead;
  RETURN true;
END $$;
REVOKE ALL ON FUNCTION public.f5_agent_enqueue_event(UUID, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.f5_agent_enqueue_event(UUID, TEXT) TO service_role;

-- ── Gatilho de atividades: prazos da equipe e da conversa do agente
CREATE OR REPLACE FUNCTION public.f5_agent_on_activity() RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v agent_lead_state; v_funnel UUID; v_stage TEXT; v_min INTEGER; v_inbound BOOLEAN; v_msg BOOLEAN; v_end BOOLEAN; v_agent_msg BOOLEAN;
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
    SELECT funnel_id, stage INTO v_funnel, v_stage FROM leads WHERE id = NEW.lead_id;
    v_inbound := NEW.type = 'contact' AND NEW.author_id IS NULL AND COALESCE(NEW.title, '') ILIKE '%recebid%';
    v_msg := NEW.type = 'contact' AND NOT COALESCE((NEW.metadata->>'isViewAudit')::boolean, false) AND COALESCE(NEW.title, '') <> 'Mensagem Visualizada';
    v_end := v_msg AND (COALESCE((NEW.metadata->>'isSessionEnd')::boolean, false)
                        OR COALESCE(NEW.title, '') ~* 'conversa encerrada|atendimento finalizado|sess[aã]o encerrada');
    v_agent_msg := v_msg AND NOT v_inbound AND (COALESCE(NEW.metadata->>'via', '') = 'ai_agent' OR NEW.author_id = v.agent_id
                   OR (NEW.author_id IS NULL AND v.last_bot_send_at > now() - interval '90 seconds'));
    v_min := CASE WHEN f5_agent_stage_allowed(v_funnel, v_stage) THEN f5_agent_rule_minutes(v_funnel, 'standby_minutes') END;

    IF v.owner = 'human' AND v.state = 'standby' THEN
      IF NOT v_msg OR v_agent_msg THEN RETURN NEW; END IF;
      IF v_end THEN
        -- conversa encerrada (pela equipe ou pelo agente): sem prazo, o agente nao assume
        UPDATE agent_lead_state SET takeover_due_at = NULL, idle_check_at = NULL, updated_at = now() WHERE lead_id = NEW.lead_id;
        RETURN NEW;
      END IF;
      IF v_inbound OR NEW.author_id IS NULL OR f5_agent_can_intervene(NEW.author_id, v_funnel) THEN
        -- qualquer interacao (cliente ou equipe autorizada) reinicia o prazo da equipe
        UPDATE agent_lead_state SET
               takeover_due_at = CASE WHEN v_min IS NOT NULL THEN GREATEST(NEW.timestamp, now()) + make_interval(mins => v_min) END,
               reason = CASE WHEN reason = 'agente_ocioso' THEN 'mensagem' ELSE reason END,
               idle_check_at = NULL, updated_at = now()
         WHERE lead_id = NEW.lead_id;
      END IF;
      RETURN NEW;
    END IF;

    IF v.owner <> 'bot' THEN RETURN NEW; END IF;
    -- ── conversa do agente
    IF v_end AND (v_agent_msg OR NEW.author_id IS NULL) THEN
      UPDATE agent_lead_state SET takeover_due_at = NULL, idle_check_at = NULL, updated_at = now() WHERE lead_id = NEW.lead_id;
      RETURN NEW;
    END IF;
    IF v_inbound THEN
      -- cliente escreveu: o agente responde pela fila; se a conversa parar, o prazo avisa o agente
      UPDATE agent_lead_state SET takeover_due_at = CASE WHEN v_min IS NOT NULL THEN GREATEST(NEW.timestamp, now()) + make_interval(mins => v_min) END,
             idle_check_at = NULL, updated_at = now() WHERE lead_id = NEW.lead_id;
      RETURN NEW;
    END IF;
    IF v_agent_msg THEN
      -- mensagem do agente arma o prazo de conversa parada, mas so uma vez ate o cliente ou a equipe escreverem
      IF v.idle_check_at IS NULL AND v_min IS NOT NULL THEN
        UPDATE agent_lead_state SET takeover_due_at = GREATEST(NEW.timestamp, now()) + make_interval(mins => v_min), updated_at = now() WHERE lead_id = NEW.lead_id;
      END IF;
      RETURN NEW;
    END IF;
    IF NOT f5_is_human_activity(NEW.type, NEW.title, NEW.author_id, NEW.metadata) THEN RETURN NEW; END IF;
    IF NEW.author_id IS NOT NULL AND NOT f5_agent_can_intervene(NEW.author_id, v_funnel) THEN RETURN NEW; END IF; -- sem permissao nao tira o agente
    PERFORM f5_agent_set_human(NEW.lead_id, CASE WHEN NEW.type = 'contact' THEN 'mensagem' ELSE 'trabalho' END, false, NULL, NEW.id);
  EXCEPTION WHEN OTHERS THEN RAISE WARNING 'f5_agent_on_activity: %', SQLERRM;
  END;
  RETURN NEW;
END $$;

-- ── O F5 age no prazo vencido: Standby da equipe -> passa ao agente; conversa do agente parada -> avisa o agente
CREATE OR REPLACE FUNCTION public.f5_agent_auto_takeover(p_lead UUID)
RETURNS UUID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v agent_lead_state; l RECORD; a RECORD; v_owner UUID; v_owner_name TEXT; v_agent_name TEXT; v_min INTEGER;
BEGIN
  SELECT * INTO v FROM agent_lead_state
   WHERE lead_id = p_lead AND takeover_due_at <= now() AND ((owner = 'human' AND state = 'standby') OR owner = 'bot')
   FOR UPDATE SKIP LOCKED;
  IF NOT FOUND THEN RETURN NULL; END IF;
  SELECT id, master_id, funnel_id, venue_id, sdr_id, stage INTO l FROM leads
   WHERE id = p_lead AND master_id = v.master_id AND NOT COALESCE(is_archived, false);
  IF l.id IS NULL OR f5_agent_serves(v.agent_id::text, l.master_id, l.funnel_id) IS NULL OR NOT f5_agent_stage_allowed(l.funnel_id, l.stage) THEN
    UPDATE agent_lead_state SET takeover_due_at = NULL, updated_at = now() WHERE lead_id = p_lead;
    RETURN NULL;
  END IF;
  -- conversa encerrada (ultima atividade de conversa e o encerramento): nao age
  IF EXISTS (SELECT 1 FROM (SELECT x.metadata, x.title FROM lead_activities x
                             WHERE x.lead_id = p_lead AND x.type = 'contact' AND NOT COALESCE((x.metadata->>'isViewAudit')::boolean, false)
                               AND COALESCE(x.title, '') <> 'Mensagem Visualizada'
                             ORDER BY x.timestamp DESC LIMIT 1) z
              WHERE COALESCE((z.metadata->>'isSessionEnd')::boolean, false) OR COALESCE(z.title, '') ~* 'conversa encerrada|atendimento finalizado') THEN
    UPDATE agent_lead_state SET takeover_due_at = NULL, updated_at = now() WHERE lead_id = p_lead;
    RETURN NULL;
  END IF;
  v_min := f5_agent_rule_minutes(l.funnel_id, 'standby_minutes');

  IF v.owner = 'bot' THEN
    -- conversa do agente parada: avisa uma vez para ele decidir (follow-up ou devolver ao SDR)
    UPDATE agent_lead_state SET takeover_due_at = NULL, idle_check_at = now(), reason = 'conversa_parada', updated_at = now() WHERE lead_id = p_lead;
    IF NOT f5_agent_enqueue_event(l.id, 'auto_takeover') THEN RETURN NULL; END IF;
    RETURN v.agent_id;
  END IF;

  SELECT starter, agent_id INTO a FROM lead_attendance WHERE lead_id = l.id AND funnel_id = l.funnel_id;
  UPDATE agent_lead_state SET owner = 'bot', state = 'waiting', reason = 'sem_interacao', task_id = NULL, cause_activity_id = NULL,
         taken_by = NULL, queued_at = NULL, takeover_due_at = NULL, idle_check_at = now(), since = now(), updated_at = now(),
         prev_sdr_id = l.sdr_id, prev_starter = a.starter, prev_agent_id = a.agent_id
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

-- ── O agente devolve o lead para a equipe: SDR anterior de volta, credito desfeito, Standby da equipe (sem prazo)
CREATE OR REPLACE FUNCTION public.f5_agent_return_to_team(p_lead UUID, p_agent UUID)
RETURNS TEXT LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v agent_lead_state; l RECORD; v_sdr RECORD; v_agent_name TEXT;
BEGIN
  SELECT * INTO v FROM agent_lead_state WHERE lead_id = p_lead AND agent_id = p_agent AND owner = 'bot' FOR UPDATE;
  IF NOT FOUND THEN RETURN NULL; END IF;
  SELECT id, master_id, funnel_id INTO l FROM leads WHERE id = p_lead AND master_id = v.master_id;
  IF v.prev_sdr_id IS NOT NULL THEN
    SELECT id, name INTO v_sdr FROM collaborators WHERE id = v.prev_sdr_id AND COALESCE(master_id, id) = v.master_id AND COALESCE(active, true);
    IF v_sdr.id IS NOT NULL THEN
      UPDATE leads SET sdr_id = v_sdr.id, sdr_name = v_sdr.name, assigned_to = v_sdr.name WHERE id = p_lead AND master_id = v.master_id;
    END IF;
  END IF;
  IF v.prev_starter IS NOT NULL THEN
    UPDATE lead_attendance SET starter = v.prev_starter, agent_id = v.prev_agent_id WHERE lead_id = p_lead AND funnel_id = l.funnel_id;
  ELSIF v.reason IN ('sem_interacao', 'ajuste_ultima_msg_agente') OR v.prev_sdr_id IS NOT NULL THEN
    UPDATE lead_attendance SET starter = 'human', agent_id = NULL WHERE lead_id = p_lead AND funnel_id = l.funnel_id AND starter = 'agent';
  END IF;
  UPDATE agent_lead_state SET owner = 'human', state = 'standby', reason = 'devolvido_pelo_agente', takeover_due_at = NULL, idle_check_at = NULL,
         queued_at = NULL, taken_by = NULL, prev_sdr_id = NULL, prev_starter = NULL, prev_agent_id = NULL, since = now(), updated_at = now()
   WHERE lead_id = p_lead;
  UPDATE agent_queue SET status = 'canceled', finished_at = now() WHERE lead_id = p_lead AND status = 'queued';
  SELECT name INTO v_agent_name FROM collaborators WHERE id = p_agent;
  INSERT INTO lead_activities (id, lead_id, master_id, type, title, text, author_id, author_name, timestamp, metadata)
  VALUES (gen_random_uuid(), p_lead, v.master_id, 'note', 'Agente de IA devolveu o lead para a equipe',
          'Sem assunto em aberto para continuar.' || CASE WHEN v_sdr.name IS NOT NULL THEN ' SDR responsável: ' || v_sdr.name || '.' ELSE '' END,
          p_agent, COALESCE(v_agent_name, 'Agente de IA'), now(), jsonb_build_object('via', 'ai_agent', 'returned_to_team', true));
  RETURN COALESCE(v_sdr.name, '');
END $$;
REVOKE ALL ON FUNCTION public.f5_agent_return_to_team(UUID, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.f5_agent_return_to_team(UUID, UUID) TO service_role;

CREATE OR REPLACE FUNCTION public.f5_agent_on_lead() RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_role TEXT; c public.funnel_attendance_config; v_agent UUID;
BEGIN
  BEGIN
    IF TG_OP = 'INSERT' THEN
      IF NEW.import_batch_id IS NOT NULL THEN RETURN NEW; END IF;
      IF f5_has_wheel(NEW.funnel_id, NEW.venue_id) THEN PERFORM f5_attendance_decide(NEW.id);
      ELSE PERFORM f5_agent_assign(NEW.id);
      END IF;
      RETURN NEW;
    END IF;
    IF NEW.funnel_id IS DISTINCT FROM OLD.funnel_id THEN
      SELECT * INTO c FROM funnel_attendance_config WHERE funnel_id = NEW.funnel_id AND venue_id = NEW.venue_id AND master_id = NEW.master_id;
      IF c.on_move = 'agent' THEN v_agent := f5_agent_serves(c.on_move_agent::text, NEW.master_id, NEW.funnel_id); END IF;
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
    -- lead foi para etapa onde o agente nao age: volta para a equipe (Standby sem prazo)
    IF NEW.stage IS DISTINCT FROM OLD.stage AND NOT f5_agent_stage_allowed(NEW.funnel_id, NEW.stage) THEN
      UPDATE agent_lead_state SET owner = 'human', state = 'standby', reason = 'etapa_fora_do_agente', takeover_due_at = NULL,
             idle_check_at = NULL, queued_at = NULL, since = now(), updated_at = now()
       WHERE lead_id = NEW.id AND (owner = 'bot' OR takeover_due_at IS NOT NULL) AND state NOT IN ('acionado', 'replying');
      UPDATE agent_queue SET status = 'canceled', finished_at = now() WHERE lead_id = NEW.id AND status = 'queued';
    END IF;
    v_role := COALESCE(NULLIF(current_setting('request.jwt.claims', true), '')::jsonb->>'role', '');
    IF v_role = 'authenticated' AND f5_agent_can_intervene(f5_current_collaborator_id(), NEW.funnel_id) AND (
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

-- marcar Standby no funil nao tira lead do agente (so os parados em etapa fora do agente); sem agente, desativados
-- ou pedindo humano viram Standby da equipe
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
         reason = CASE WHEN s.owner = 'bot' THEN 'etapa_fora_do_agente' ELSE 'regra_do_funil' END,
         taken_by = NULL, queued_at = NULL, takeover_due_at = NULL, since = now(), updated_at = now()
    FROM leads l
   WHERE s.lead_id = l.id AND l.master_id = p_master AND l.funnel_id = p_funnel AND s.master_id = p_master
     AND NOT COALESCE(l.is_archived, false) AND NOT (l.stage = ANY (COALESCE(v_won, '{}'::text[])))
     AND ((s.owner = 'human' AND s.state = 'human')
          OR (v_standby AND s.owner = 'human' AND s.state = 'needs_human')
          OR (s.owner = 'bot' AND s.state = 'waiting' AND NOT f5_agent_stage_allowed(l.funnel_id, l.stage)));
  GET DIAGNOSTICS m = ROW_COUNT;
  RETURN n + m;
END $$;
REVOKE ALL ON FUNCTION public.f5_agent_apply_funnel_core(UUID, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.f5_agent_apply_funnel_core(UUID, UUID) TO service_role;

NOTIFY pgrst, 'reload schema';
COMMIT;

-- ================= 20261220130000_agent_standby_team_any =================
-- v3.32.5: no Standby, qualquer mensagem da equipe (mesmo de quem nao pode interferir no agente) reinicia o prazo.
-- Quem nao tem permissao so nao consegue tirar o lead do agente; a equipe trabalhando mantem o agente em Standby.
BEGIN;

CREATE OR REPLACE FUNCTION public.f5_agent_on_activity() RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v agent_lead_state; v_funnel UUID; v_stage TEXT; v_min INTEGER; v_inbound BOOLEAN; v_msg BOOLEAN; v_end BOOLEAN; v_agent_msg BOOLEAN;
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
    SELECT funnel_id, stage INTO v_funnel, v_stage FROM leads WHERE id = NEW.lead_id;
    v_inbound := NEW.type = 'contact' AND NEW.author_id IS NULL AND COALESCE(NEW.title, '') ILIKE '%recebid%';
    v_msg := NEW.type = 'contact' AND NOT COALESCE((NEW.metadata->>'isViewAudit')::boolean, false) AND COALESCE(NEW.title, '') <> 'Mensagem Visualizada';
    v_end := v_msg AND (COALESCE((NEW.metadata->>'isSessionEnd')::boolean, false)
                        OR COALESCE(NEW.title, '') ~* 'conversa encerrada|atendimento finalizado|sess[aã]o encerrada');
    v_agent_msg := v_msg AND NOT v_inbound AND (COALESCE(NEW.metadata->>'via', '') = 'ai_agent' OR NEW.author_id = v.agent_id
                   OR (NEW.author_id IS NULL AND v.last_bot_send_at > now() - interval '90 seconds'));
    v_min := CASE WHEN f5_agent_stage_allowed(v_funnel, v_stage) THEN f5_agent_rule_minutes(v_funnel, 'standby_minutes') END;

    IF v.owner = 'human' AND v.state = 'standby' THEN
      IF NOT v_msg OR v_agent_msg THEN RETURN NEW; END IF;
      IF v_end THEN
        -- conversa encerrada (pela equipe ou pelo agente): sem prazo, o agente nao assume
        UPDATE agent_lead_state SET takeover_due_at = NULL, idle_check_at = NULL, updated_at = now() WHERE lead_id = NEW.lead_id;
        RETURN NEW;
      END IF;
      IF true THEN
        -- qualquer interacao (cliente ou qualquer pessoa da equipe, com ou sem permissao no agente) reinicia o prazo
        UPDATE agent_lead_state SET
               takeover_due_at = CASE WHEN v_min IS NOT NULL THEN GREATEST(NEW.timestamp, now()) + make_interval(mins => v_min) END,
               reason = CASE WHEN reason = 'agente_ocioso' THEN 'mensagem' ELSE reason END,
               idle_check_at = NULL, updated_at = now()
         WHERE lead_id = NEW.lead_id;
      END IF;
      RETURN NEW;
    END IF;

    IF v.owner <> 'bot' THEN RETURN NEW; END IF;
    -- ── conversa do agente
    IF v_end AND (v_agent_msg OR NEW.author_id IS NULL) THEN
      UPDATE agent_lead_state SET takeover_due_at = NULL, idle_check_at = NULL, updated_at = now() WHERE lead_id = NEW.lead_id;
      RETURN NEW;
    END IF;
    IF v_inbound THEN
      -- cliente escreveu: o agente responde pela fila; se a conversa parar, o prazo avisa o agente
      UPDATE agent_lead_state SET takeover_due_at = CASE WHEN v_min IS NOT NULL THEN GREATEST(NEW.timestamp, now()) + make_interval(mins => v_min) END,
             idle_check_at = NULL, updated_at = now() WHERE lead_id = NEW.lead_id;
      RETURN NEW;
    END IF;
    IF v_agent_msg THEN
      -- mensagem do agente arma o prazo de conversa parada, mas so uma vez ate o cliente ou a equipe escreverem
      IF v.idle_check_at IS NULL AND v_min IS NOT NULL THEN
        UPDATE agent_lead_state SET takeover_due_at = GREATEST(NEW.timestamp, now()) + make_interval(mins => v_min), updated_at = now() WHERE lead_id = NEW.lead_id;
      END IF;
      RETURN NEW;
    END IF;
    IF NOT f5_is_human_activity(NEW.type, NEW.title, NEW.author_id, NEW.metadata) THEN RETURN NEW; END IF;
    IF NEW.author_id IS NOT NULL AND NOT f5_agent_can_intervene(NEW.author_id, v_funnel) THEN RETURN NEW; END IF; -- sem permissao nao tira o agente
    PERFORM f5_agent_set_human(NEW.lead_id, CASE WHEN NEW.type = 'contact' THEN 'mensagem' ELSE 'trabalho' END, false, NULL, NEW.id);
  EXCEPTION WHEN OTHERS THEN RAISE WARNING 'f5_agent_on_activity: %', SQLERRM;
  END;
  RETURN NEW;
END $$;

NOTIFY pgrst, 'reload schema';
COMMIT;

-- ================= 20261221100000_agent_followup_distribution =================
-- v3.33.0: follow-up do agente sem mover o lead, varios agentes por funil (distribuicao) e redistribuicao ao entrar agente.
-- Idempotente. Requer 20261220120000/20261220130000. Tudo filtrado por master_id.
-- * agent_rules.followup_minutes: tempo que a equipe tem para iniciar o follow-up (ultima mensagem foi da equipe, cliente
--   sem responder, conversa aberta). Sem follow-up da equipe, vale agent_rules.followup_mode:
--     agent_takes (o lead passa ao agente, SDR de apoio dele) | agent_follows_up (o agente faz o follow-up e o lead segue com a SDR).
--   agent_rules.followup_reply (so em agent_follows_up), se o cliente responder: sdr_then_agent (SDR tem o prazo do Standby,
--   senao passa ao agente) | sdr (volta ao SDR, sem passar ao agente).
-- * agent_rules.distribution: round_robin (padrao) | random | balanced (menos leads) entre os agentes do funil.
-- * agent_rules.rebalance_new_agent: ao entrar um agente no funil, ele pega a sua parte dos leads em Standby da equipe.
BEGIN;

ALTER TABLE public.agent_lead_state ADD COLUMN IF NOT EXISTS followup_due_at TIMESTAMPTZ;
ALTER TABLE public.agent_lead_state ADD COLUMN IF NOT EXISTS followup_until TIMESTAMPTZ;
ALTER TABLE public.agent_lead_state ADD COLUMN IF NOT EXISTS followup_by_agent_at TIMESTAMPTZ;   -- o agente ja fez o follow-up deste silencio
CREATE INDEX IF NOT EXISTS idx_agent_lead_state_followup_due ON public.agent_lead_state (followup_due_at) WHERE followup_due_at IS NOT NULL;

-- ── Qual agente recebe o lead: distribuicao configurada no funil
CREATE OR REPLACE FUNCTION public.f5_agent_pick(p_master UUID, p_funnel UUID)
RETURNS UUID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_agents UUID[]; v_mode TEXT; v_counter BIGINT; v_pick UUID;
BEGIN
  SELECT array_agg(id ORDER BY created_at, id) INTO v_agents FROM collaborators
   WHERE master_id = p_master AND is_agent AND COALESCE(active, true) AND p_funnel = ANY (agent_funnel_ids);
  IF v_agents IS NULL THEN RETURN NULL; END IF;
  IF array_length(v_agents, 1) = 1 THEN RETURN v_agents[1]; END IF;
  SELECT COALESCE(agent_rules ->> 'distribution', 'round_robin') INTO v_mode FROM commercial_funnels WHERE id = p_funnel AND master_id = p_master;
  IF v_mode = 'random' THEN
    RETURN v_agents[1 + floor(random() * array_length(v_agents, 1))::int];
  ELSIF v_mode = 'balanced' THEN
    SELECT a.id INTO v_pick FROM unnest(v_agents) WITH ORDINALITY a(id, ord)
     ORDER BY (SELECT count(*) FROM agent_lead_state s JOIN leads l ON l.id = s.lead_id
                WHERE s.agent_id = a.id AND s.master_id = p_master AND l.funnel_id = p_funnel AND NOT COALESCE(l.is_archived, false)), random() LIMIT 1;
    RETURN v_pick;
  END IF;
  INSERT INTO agent_rotation (funnel_id, counter) VALUES (p_funnel, 1)
    ON CONFLICT (funnel_id) DO UPDATE SET counter = agent_rotation.counter + 1 RETURNING counter INTO v_counter;
  RETURN v_agents[1 + ((v_counter - 1) % array_length(v_agents, 1))::int];
END $$;
REVOKE ALL ON FUNCTION public.f5_agent_pick(UUID, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.f5_agent_pick(UUID, UUID) TO service_role;

CREATE OR REPLACE FUNCTION public.f5_agent_on_activity() RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v agent_lead_state; v_funnel UUID; v_stage TEXT; v_min INTEGER; v_inbound BOOLEAN; v_msg BOOLEAN; v_end BOOLEAN; v_agent_msg BOOLEAN; v_fu INTEGER; v_reply TEXT;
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
    SELECT funnel_id, stage INTO v_funnel, v_stage FROM leads WHERE id = NEW.lead_id;
    v_inbound := NEW.type = 'contact' AND NEW.author_id IS NULL AND COALESCE(NEW.title, '') ILIKE '%recebid%';
    v_msg := NEW.type = 'contact' AND NOT COALESCE((NEW.metadata->>'isViewAudit')::boolean, false) AND COALESCE(NEW.title, '') <> 'Mensagem Visualizada';
    v_end := v_msg AND (COALESCE((NEW.metadata->>'isSessionEnd')::boolean, false)
                        OR COALESCE(NEW.title, '') ~* 'conversa encerrada|atendimento finalizado|sess[aã]o encerrada');
    v_agent_msg := v_msg AND NOT v_inbound AND (COALESCE(NEW.metadata->>'via', '') = 'ai_agent' OR NEW.author_id = v.agent_id
                   OR (NEW.author_id IS NULL AND v.last_bot_send_at > now() - interval '90 seconds'));
    v_min := CASE WHEN f5_agent_stage_allowed(v_funnel, v_stage) THEN f5_agent_rule_minutes(v_funnel, 'standby_minutes') END;

    IF v.owner = 'human' AND v.state = 'standby' THEN
      IF NOT v_msg THEN RETURN NEW; END IF;
      IF v_agent_msg THEN
        -- follow-up (ou qualquer mensagem) do proprio agente: nao reinicia prazo de ninguem, so fecha o aviso de follow-up
        UPDATE agent_lead_state SET followup_due_at = NULL, updated_at = now(),
               followup_by_agent_at = CASE WHEN followup_until IS NOT NULL THEN now() ELSE followup_by_agent_at END
         WHERE lead_id = NEW.lead_id AND (followup_due_at IS NOT NULL OR followup_until IS NOT NULL);
        RETURN NEW;
      END IF;
      IF v_end THEN
        -- conversa encerrada (pela equipe ou pelo agente): sem prazo, o agente nao assume nem faz follow-up
        UPDATE agent_lead_state SET takeover_due_at = NULL, followup_due_at = NULL, followup_until = NULL, followup_by_agent_at = NULL, idle_check_at = NULL, updated_at = now() WHERE lead_id = NEW.lead_id;
        RETURN NEW;
      END IF;
      SELECT agent_rules ->> 'followup_reply' INTO v_reply FROM commercial_funnels WHERE id = v_funnel;
      v_fu := CASE WHEN f5_agent_stage_allowed(v_funnel, v_stage) THEN f5_agent_rule_minutes(v_funnel, 'followup_minutes') END;
      IF v_inbound THEN
        -- cliente escreveu: a equipe tem o prazo do funil para responder; senao o lead passa ao agente
        -- resposta a um follow-up do agente com followup_reply = sdr: volta ao SDR sem prazo de passagem ao agente
        UPDATE agent_lead_state SET
               takeover_due_at = CASE WHEN v_min IS NOT NULL AND NOT (followup_by_agent_at IS NOT NULL AND v_reply = 'sdr')
                                      THEN GREATEST(NEW.timestamp, now()) + make_interval(mins => v_min) END,
               followup_due_at = NULL, followup_until = NULL, followup_by_agent_at = NULL,
               reason = CASE WHEN reason = 'agente_ocioso' THEN 'mensagem' ELSE reason END,
               idle_check_at = NULL, updated_at = now()
         WHERE lead_id = NEW.lead_id;
      ELSIF v_fu IS NOT NULL THEN
        -- a equipe respondeu e o cliente sumiu: passado o tempo, o agente faz follow-up SEM tirar o lead da equipe
        UPDATE agent_lead_state SET takeover_due_at = NULL, followup_until = NULL, followup_by_agent_at = NULL,
               followup_due_at = GREATEST(NEW.timestamp, now()) + make_interval(mins => v_fu),
               idle_check_at = NULL, updated_at = now()
         WHERE lead_id = NEW.lead_id;
      ELSE
        -- sem follow-up configurado: qualquer silencio da conversa aberta vence o prazo do Standby
        UPDATE agent_lead_state SET
               takeover_due_at = CASE WHEN v_min IS NOT NULL THEN GREATEST(NEW.timestamp, now()) + make_interval(mins => v_min) END,
               reason = CASE WHEN reason = 'agente_ocioso' THEN 'mensagem' ELSE reason END,
               idle_check_at = NULL, updated_at = now()
         WHERE lead_id = NEW.lead_id;
      END IF;
      RETURN NEW;
    END IF;

    IF v.owner <> 'bot' THEN RETURN NEW; END IF;
    -- ── conversa do agente
    IF v_end AND (v_agent_msg OR NEW.author_id IS NULL) THEN
      UPDATE agent_lead_state SET takeover_due_at = NULL, idle_check_at = NULL, updated_at = now() WHERE lead_id = NEW.lead_id;
      RETURN NEW;
    END IF;
    IF v_inbound THEN
      -- cliente escreveu: o agente responde pela fila; se a conversa parar, o prazo avisa o agente
      UPDATE agent_lead_state SET takeover_due_at = CASE WHEN v_min IS NOT NULL THEN GREATEST(NEW.timestamp, now()) + make_interval(mins => v_min) END,
             idle_check_at = NULL, updated_at = now() WHERE lead_id = NEW.lead_id;
      RETURN NEW;
    END IF;
    IF v_agent_msg THEN
      -- mensagem do agente arma o prazo de conversa parada, mas so uma vez ate o cliente ou a equipe escreverem
      IF v.idle_check_at IS NULL AND v_min IS NOT NULL THEN
        UPDATE agent_lead_state SET takeover_due_at = GREATEST(NEW.timestamp, now()) + make_interval(mins => v_min), updated_at = now() WHERE lead_id = NEW.lead_id;
      END IF;
      RETURN NEW;
    END IF;
    IF NOT f5_is_human_activity(NEW.type, NEW.title, NEW.author_id, NEW.metadata) THEN RETURN NEW; END IF;
    IF NEW.author_id IS NOT NULL AND NOT f5_agent_can_intervene(NEW.author_id, v_funnel) THEN RETURN NEW; END IF; -- sem permissao nao tira o agente
    PERFORM f5_agent_set_human(NEW.lead_id, CASE WHEN NEW.type = 'contact' THEN 'mensagem' ELSE 'trabalho' END, false, NULL, NEW.id);
  EXCEPTION WHEN OTHERS THEN RAISE WARNING 'f5_agent_on_activity: %', SQLERRM;
  END;
  RETURN NEW;
END $$;
CREATE OR REPLACE FUNCTION public.f5_agent_assign(p_lead uuid)
RETURNS agent_lead_state LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_row public.agent_lead_state; v_master UUID; v_funnel UUID; v_venue UUID; v_agent UUID; v_human BOOLEAN; v_due TIMESTAMPTZ;
BEGIN
  SELECT * INTO v_row FROM agent_lead_state WHERE lead_id = p_lead;
  IF FOUND THEN RETURN v_row; END IF;
  SELECT master_id, funnel_id, venue_id INTO v_master, v_funnel, v_venue FROM leads WHERE id = p_lead AND NOT COALESCE(is_archived, false) AND import_batch_id IS NULL;
  IF v_master IS NULL OR v_funnel IS NULL OR f5_has_wheel(v_funnel, v_venue) THEN RETURN NULL; END IF;
  IF NOT COALESCE((SELECT agent_auto_activate FROM commercial_funnels WHERE id = v_funnel), true) THEN RETURN NULL; END IF;
  v_agent := f5_agent_pick(v_master, v_funnel);
  IF v_agent IS NULL THEN RETURN NULL; END IF;
  v_human := EXISTS (SELECT 1 FROM lead_activities a WHERE a.lead_id = p_lead AND f5_is_human_activity(a.type, a.title, a.author_id, a.metadata));
  v_due := f5_agent_initial_due(v_funnel);
  INSERT INTO agent_lead_state (lead_id, master_id, agent_id, owner, state, reason, takeover_due_at)
  VALUES (p_lead, v_master, v_agent,
          CASE WHEN v_human OR v_due IS NOT NULL THEN 'human' ELSE 'bot' END,
          CASE WHEN v_human OR v_due IS NOT NULL THEN 'standby' ELSE 'waiting' END,
          CASE WHEN v_human THEN 'historico_humano' WHEN v_due IS NOT NULL THEN 'aguardando_equipe' ELSE NULL END,
          CASE WHEN v_human THEN NULL ELSE v_due END)
  ON CONFLICT (lead_id) DO NOTHING;
  SELECT * INTO v_row FROM agent_lead_state WHERE lead_id = p_lead;
  RETURN v_row;
END $$;

CREATE OR REPLACE FUNCTION public.f5_agent_connect(p_lead uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_master UUID; v_funnel UUID; v_agent UUID; v_human BOOLEAN; v_due TIMESTAMPTZ;
BEGIN
  IF EXISTS (SELECT 1 FROM agent_lead_state WHERE lead_id = p_lead) THEN RETURN; END IF;
  SELECT master_id, funnel_id INTO v_master, v_funnel FROM leads
   WHERE id = p_lead AND NOT COALESCE(is_archived, false) AND import_batch_id IS NULL;
  IF v_master IS NULL OR v_funnel IS NULL THEN RETURN; END IF;
  IF NOT COALESCE((SELECT agent_auto_activate FROM commercial_funnels WHERE id = v_funnel AND master_id = v_master), true) THEN RETURN; END IF;
  v_agent := f5_agent_pick(v_master, v_funnel);
  IF v_agent IS NULL THEN RETURN; END IF;
  v_human := EXISTS (SELECT 1 FROM lead_activities a WHERE a.lead_id = p_lead AND f5_is_human_activity(a.type, a.title, a.author_id, a.metadata));
  v_due := f5_agent_initial_due(v_funnel);
  INSERT INTO agent_lead_state (lead_id, master_id, agent_id, owner, state, reason, takeover_due_at)
  VALUES (p_lead, v_master, v_agent,
          CASE WHEN v_human OR v_due IS NOT NULL THEN 'human' ELSE 'bot' END,
          CASE WHEN v_human OR v_due IS NOT NULL THEN 'standby' ELSE 'waiting' END,
          CASE WHEN v_human THEN 'historico_humano' WHEN v_due IS NOT NULL THEN 'aguardando_equipe' ELSE 'conectado' END,
          CASE WHEN v_human THEN NULL ELSE v_due END)
  ON CONFLICT (lead_id) DO NOTHING;
END $$;

CREATE OR REPLACE FUNCTION public.f5_agent_apply_funnel_core(p_master UUID, p_funnel UUID)
RETURNS INTEGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_agents UUID[]; v_won TEXT[]; n INTEGER := 0; m INTEGER := 0; r RECORD; v_pick UUID; v_standby BOOLEAN;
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
    v_pick := f5_agent_pick(p_master, p_funnel);
    INSERT INTO agent_lead_state (lead_id, master_id, agent_id, owner, state, reason)
    VALUES (r.id, p_master, v_pick, 'human', 'standby', 'regra_do_funil')
    ON CONFLICT (lead_id) DO NOTHING;
    n := n + 1;
  END LOOP;
  UPDATE agent_lead_state s SET owner = 'human', state = 'standby',
         reason = CASE WHEN s.owner = 'bot' THEN 'etapa_fora_do_agente' ELSE 'regra_do_funil' END,
         taken_by = NULL, queued_at = NULL, takeover_due_at = NULL, since = now(), updated_at = now()
    FROM leads l
   WHERE s.lead_id = l.id AND l.master_id = p_master AND l.funnel_id = p_funnel AND s.master_id = p_master
     AND NOT COALESCE(l.is_archived, false) AND NOT (l.stage = ANY (COALESCE(v_won, '{}'::text[])))
     AND ((s.owner = 'human' AND s.state = 'human')
          OR (v_standby AND s.owner = 'human' AND s.state = 'needs_human')
          OR (s.owner = 'bot' AND s.state = 'waiting' AND NOT f5_agent_stage_allowed(l.funnel_id, l.stage)));
  GET DIAGNOSTICS m = ROW_COUNT;
  RETURN n + m;
END $$;
REVOKE ALL ON FUNCTION public.f5_agent_apply_funnel_core(UUID, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.f5_agent_apply_funnel_core(UUID, UUID) TO service_role;

-- ── Entrada de agente no funil: ele pega a sua parte dos leads em Standby da equipe (posse do agente nao muda)
CREATE OR REPLACE FUNCTION public.f5_agent_rebalance(p_master UUID, p_funnel UUID)
RETURNS INTEGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_agents UUID[]; v_mode TEXT; n INTEGER := 0;
BEGIN
  SELECT array_agg(id ORDER BY created_at, id) INTO v_agents FROM collaborators
   WHERE master_id = p_master AND is_agent AND COALESCE(active, true) AND p_funnel = ANY (agent_funnel_ids);
  IF v_agents IS NULL OR array_length(v_agents, 1) < 2 THEN RETURN 0; END IF;
  SELECT COALESCE(agent_rules ->> 'distribution', 'round_robin') INTO v_mode FROM commercial_funnels WHERE id = p_funnel AND master_id = p_master;
  WITH alvo AS (
    SELECT s.lead_id, row_number() OVER (ORDER BY random()) AS rn
      FROM agent_lead_state s JOIN leads l ON l.id = s.lead_id
     WHERE s.master_id = p_master AND l.master_id = p_master AND l.funnel_id = p_funnel AND NOT COALESCE(l.is_archived, false)
       AND s.owner = 'human' AND s.state = 'standby' AND NOT f5_agent_stage_won_lost(l.funnel_id, l.stage)
  ), novo AS (
    SELECT lead_id, CASE WHEN v_mode = 'random' THEN v_agents[1 + floor(random() * array_length(v_agents, 1))::int]
                         ELSE v_agents[1 + ((rn - 1) % array_length(v_agents, 1))::int] END AS agent_id FROM alvo
  )
  UPDATE agent_lead_state s SET agent_id = novo.agent_id, updated_at = now()
    FROM novo WHERE s.lead_id = novo.lead_id AND s.agent_id IS DISTINCT FROM novo.agent_id;
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN n;
END $$;
REVOKE ALL ON FUNCTION public.f5_agent_rebalance(UUID, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.f5_agent_rebalance(UUID, UUID) TO service_role;

CREATE OR REPLACE FUNCTION public.f5_agent_stage_won_lost(p_funnel UUID, p_stage TEXT)
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT p_stage IN ('deal_closed', 'lost') OR EXISTS (
    SELECT 1 FROM commercial_funnels f, jsonb_array_elements(CASE WHEN jsonb_typeof(f.stages) = 'array' THEN f.stages ELSE '[]'::jsonb END) s
     WHERE f.id = p_funnel AND s ->> 'id' = p_stage
       AND (lower(COALESCE(s ->> 'isWon', '')) = 'true' OR lower(COALESCE(s ->> 'isLoss', '')) = 'true'))
$$;
REVOKE ALL ON FUNCTION public.f5_agent_stage_won_lost(UUID, TEXT) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.f5_agent_on_agent_funnels() RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE f UUID; v_old UUID[]; v_new UUID[];
BEGIN
  BEGIN
    IF NOT COALESCE(NEW.is_agent, false) OR NEW.master_id IS NULL THEN RETURN NEW; END IF;
    v_new := CASE WHEN COALESCE(NEW.active, true) THEN COALESCE(NEW.agent_funnel_ids, '{}'::uuid[]) ELSE '{}'::uuid[] END;
    v_old := CASE WHEN TG_OP = 'UPDATE' AND COALESCE(OLD.active, true) AND COALESCE(OLD.is_agent, false) THEN COALESCE(OLD.agent_funnel_ids, '{}'::uuid[]) ELSE '{}'::uuid[] END;
    FOREACH f IN ARRAY v_new LOOP
      IF f = ANY (v_old) THEN CONTINUE; END IF;
      IF NOT COALESCE((SELECT agent_auto_activate FROM commercial_funnels WHERE id = f AND master_id = NEW.master_id), false) THEN CONTINUE; END IF;
      PERFORM f5_agent_apply_funnel_core(NEW.master_id, f);   -- todo lead aberto do funil passa a ter agente (Standby)
      IF COALESCE((SELECT agent_rules ->> 'rebalance_new_agent' FROM commercial_funnels WHERE id = f AND master_id = NEW.master_id), 'true') <> 'false' THEN
        PERFORM f5_agent_rebalance(NEW.master_id, f);          -- e o novo agente recebe a sua parte
      END IF;
    END LOOP;
  EXCEPTION WHEN OTHERS THEN RAISE WARNING 'f5_agent_on_agent_funnels: %', SQLERRM;
  END;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_f5_agent_on_agent_funnels ON public.collaborators;
CREATE TRIGGER trg_f5_agent_on_agent_funnels AFTER INSERT OR UPDATE OF agent_funnel_ids, active, is_agent ON public.collaborators
  FOR EACH ROW WHEN (NEW.is_agent) EXECUTE FUNCTION public.f5_agent_on_agent_funnels();

-- ── Follow-up da equipe: o agente age no lead da SDR por uma vez, sem assumir
CREATE OR REPLACE FUNCTION public.f5_agent_enqueue_event(p_lead UUID, p_kind TEXT)
RETURNS BOOLEAN LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v agent_lead_state; v_act UUID;
BEGIN
  IF p_kind NOT IN ('activated', 'auto_takeover', 'team_followup') THEN RAISE EXCEPTION 'kind invalido'; END IF;
  SELECT * INTO v FROM agent_lead_state WHERE lead_id = p_lead AND (owner = 'bot' OR (p_kind = 'team_followup' AND owner = 'human' AND state = 'standby'));
  IF NOT FOUND THEN RETURN false; END IF;
  IF NOT f5_agent_stage_allowed_lead(p_lead) THEN RETURN false; END IF;
  SELECT id INTO v_act FROM lead_activities WHERE lead_id = p_lead AND type = 'contact' AND title ILIKE '%recebid%'
   ORDER BY timestamp DESC LIMIT 1;
  INSERT INTO agent_queue (master_id, agent_id, lead_id, activity_id, kind) VALUES (v.master_id, v.agent_id, p_lead, v_act, p_kind)
  ON CONFLICT (lead_id) WHERE status = 'queued' DO UPDATE SET kind = EXCLUDED.kind, activity_id = COALESCE(EXCLUDED.activity_id, agent_queue.activity_id);
  IF v.owner = 'bot' THEN
    UPDATE agent_lead_state SET state = CASE WHEN state IN ('replying', 'acionado') THEN state ELSE 'queued' END,
           queued_at = COALESCE(queued_at, now()), updated_at = now() WHERE lead_id = p_lead;
  END IF;
  RETURN true;
END $$;
REVOKE ALL ON FUNCTION public.f5_agent_enqueue_event(UUID, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.f5_agent_enqueue_event(UUID, TEXT) TO service_role;

CREATE OR REPLACE FUNCTION public.f5_agent_followup(p_lead UUID)
RETURNS UUID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v agent_lead_state; l RECORD; v_taken UUID;
BEGIN
  SELECT * INTO v FROM agent_lead_state
   WHERE lead_id = p_lead AND followup_due_at <= now() AND owner = 'human' AND state = 'standby' FOR UPDATE SKIP LOCKED;
  IF NOT FOUND THEN RETURN NULL; END IF;
  SELECT id, master_id, funnel_id, stage INTO l FROM leads WHERE id = p_lead AND master_id = v.master_id AND NOT COALESCE(is_archived, false);
  IF l.id IS NULL OR f5_agent_serves(v.agent_id::text, l.master_id, l.funnel_id) IS NULL OR NOT f5_agent_stage_allowed(l.funnel_id, l.stage) THEN
    UPDATE agent_lead_state SET followup_due_at = NULL, updated_at = now() WHERE lead_id = p_lead;
    RETURN NULL;
  END IF;
  IF EXISTS (SELECT 1 FROM (SELECT x.metadata, x.title FROM lead_activities x
                             WHERE x.lead_id = p_lead AND x.type = 'contact' AND NOT COALESCE((x.metadata->>'isViewAudit')::boolean, false)
                               AND COALESCE(x.title, '') <> 'Mensagem Visualizada'
                             ORDER BY x.timestamp DESC LIMIT 1) z
              WHERE COALESCE((z.metadata->>'isSessionEnd')::boolean, false) OR COALESCE(z.title, '') ~* 'conversa encerrada|atendimento finalizado') THEN
    UPDATE agent_lead_state SET followup_due_at = NULL, updated_at = now() WHERE lead_id = p_lead;
    RETURN NULL;
  END IF;
  -- a equipe nao iniciou o follow-up no tempo: o lead passa ao agente (o lead e dele, com o SDR de apoio do agente)
  IF COALESCE((SELECT agent_rules ->> 'followup_mode' FROM commercial_funnels WHERE id = l.funnel_id), 'agent_follows_up') = 'agent_takes' THEN
    UPDATE agent_lead_state SET followup_due_at = NULL, takeover_due_at = now() - interval '1 second' WHERE lead_id = p_lead;
    v_taken := f5_agent_auto_takeover(p_lead);
    IF v_taken IS NOT NULL THEN
      UPDATE agent_lead_state SET reason = 'sem_followup' WHERE lead_id = p_lead;
      UPDATE lead_activities SET text = 'A equipe não iniciou o follow-up no tempo definido no funil.'
       WHERE id = (SELECT id FROM lead_activities WHERE lead_id = p_lead AND title = 'Agente de IA assumiu o atendimento' ORDER BY timestamp DESC LIMIT 1);
    END IF;
    RETURN v_taken;
  END IF;
  -- janela em que o agente pode escrever neste lead da equipe (so o follow-up; o lead segue com a SDR)
  UPDATE agent_lead_state SET followup_due_at = NULL, followup_until = now() + interval '20 minutes', updated_at = now() WHERE lead_id = p_lead;
  IF NOT f5_agent_enqueue_event(p_lead, 'team_followup') THEN
    UPDATE agent_lead_state SET followup_until = NULL WHERE lead_id = p_lead;
    RETURN NULL;
  END IF;
  RETURN v.agent_id;
END $$;
REVOKE ALL ON FUNCTION public.f5_agent_followup(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.f5_agent_followup(UUID) TO service_role;

NOTIFY pgrst, 'reload schema';
COMMIT;
