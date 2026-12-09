-- v3.32.0: regras do agente de IA configuradas NO FUNIL (commercial_funnels.agent_rules). Idempotente.
-- * Standby com prazo: cliente sem resposta da equipe por X min -> o F5 passa o lead ao agente, troca o SDR pelo
--   SDR do agente (agentOwners da unidade) e poe o lead na fila (o webhook sai do servidor, kind 'auto_takeover').
-- * Lead novo: agente acionado na hora (0) ou Standby com prazo de N min.
-- * Quem pode interferir no agente (assumir, desativar, ativar, mensagens que tiram o agente): papeis/pessoas do funil.
--   Sem a chave intervener_* no funil, todos podem (comportamento anterior).
-- * Etapa 'acionado': o F5 entregou o aviso e o agente ainda nao comecou a responder.
-- * Pre-reserva da data da festa pela proposta (validade da oferta) em event_schedules; proposta vence sozinha.
-- Tudo filtrado por master_id. Requer 20261219120000_agent_assume_standby.sql.
BEGIN;

ALTER TABLE public.commercial_funnels ADD COLUMN IF NOT EXISTS agent_rules JSONB NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE public.agent_lead_state ADD COLUMN IF NOT EXISTS takeover_due_at TIMESTAMPTZ;
ALTER TABLE public.agent_queue ADD COLUMN IF NOT EXISTS requested_by UUID REFERENCES public.collaborators(id) ON DELETE SET NULL; -- quem ativou o agente
CREATE INDEX IF NOT EXISTS idx_agent_lead_state_due ON public.agent_lead_state (takeover_due_at) WHERE takeover_due_at IS NOT NULL;

ALTER TABLE public.agent_lead_state DROP CONSTRAINT IF EXISTS agent_lead_state_state_check;
ALTER TABLE public.agent_lead_state ADD CONSTRAINT agent_lead_state_state_check
  CHECK (state IN ('queued', 'acionado', 'replying', 'waiting', 'needs_human', 'human', 'standby'));

-- ── Regras do funil (leitura interna)
CREATE OR REPLACE FUNCTION public.f5_agent_rule_minutes(p_funnel UUID, p_key TEXT)
RETURNS INTEGER LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT CASE WHEN jsonb_typeof(agent_rules -> p_key) = 'number' THEN GREATEST(0, LEAST(1440, (agent_rules ->> p_key)::numeric::int)) END
    FROM commercial_funnels WHERE id = p_funnel
$$;
REVOKE ALL ON FUNCTION public.f5_agent_rule_minutes(UUID, TEXT) FROM PUBLIC, anon, authenticated;

-- Pode interferir no agente deste funil? Master/admin/diretor/dev sempre; sem regra no funil, todos do Master.
CREATE OR REPLACE FUNCTION public.f5_agent_can_intervene(p_collab UUID, p_funnel UUID)
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1 FROM collaborators c JOIN commercial_funnels f ON f.id = p_funnel AND f.master_id = COALESCE(c.master_id, c.id)
     WHERE c.id = p_collab AND COALESCE(c.active, true) AND NOT COALESCE(c.is_agent, false)
       AND (
         lower(COALESCE(c.role, '')) IN ('master', 'admin', 'diretor', 'diretoria', 'dev') OR COALESCE(c.is_dev, false)
         OR 'diretoria' = ANY (COALESCE(c.sectors, '{}'::text[]))
         OR NOT (f.agent_rules ? 'intervener_roles' OR f.agent_rules ? 'intervener_ids')
         OR (jsonb_typeof(f.agent_rules -> 'intervener_ids') = 'array' AND f.agent_rules -> 'intervener_ids' ? c.id::text)
         OR EXISTS (
           SELECT 1 FROM jsonb_array_elements_text(CASE WHEN jsonb_typeof(f.agent_rules -> 'intervener_roles') = 'array' THEN f.agent_rules -> 'intervener_roles' ELSE '[]'::jsonb END) r(v)
            WHERE (jsonb_typeof(c.permissions) = 'array' AND c.permissions ? ('jobrole:' || r.v))
               OR (r.v = 'gerencia' AND 'gerencia' = ANY (COALESCE(c.sectors, '{}'::text[])))
         )
       )
  )
$$;
REVOKE ALL ON FUNCTION public.f5_agent_can_intervene(UUID, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.f5_agent_can_intervene(UUID, UUID) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.f5_agent_assert_intervene(p_funnel UUID)
RETURNS VOID LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT f5_agent_can_intervene(f5_current_collaborator_id(), p_funnel) THEN
    RAISE EXCEPTION 'Voce nao tem permissao para interferir no agente de IA deste funil.';
  END IF;
END $$;
REVOKE ALL ON FUNCTION public.f5_agent_assert_intervene(UUID) FROM PUBLIC, anon, authenticated;

-- Estado inicial do agente num lead novo: na hora (bot) ou Standby com prazo
CREATE OR REPLACE FUNCTION public.f5_agent_initial_due(p_funnel UUID)
RETURNS TIMESTAMPTZ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT CASE WHEN m > 0 THEN now() + make_interval(mins => m) END FROM (SELECT f5_agent_rule_minutes(p_funnel, 'new_lead_minutes') m) x
$$;
REVOKE ALL ON FUNCTION public.f5_agent_initial_due(UUID) FROM PUBLIC, anon, authenticated;

-- ── Passa para humano: limpa o prazo de Standby (a equipe agiu)
CREATE OR REPLACE FUNCTION public.f5_agent_set_human(p_lead UUID, p_reason TEXT, p_needs BOOLEAN DEFAULT false, p_task UUID DEFAULT NULL, p_activity UUID DEFAULT NULL)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_by UUID;
BEGIN
  IF p_activity IS NOT NULL THEN SELECT author_id INTO v_by FROM lead_activities WHERE id = p_activity; END IF;
  IF v_by IS NULL AND NOT p_needs THEN v_by := f5_current_collaborator_id(); END IF; -- acao na tela; no servidor fica vazio
  UPDATE agent_lead_state SET owner = 'human',
         state = CASE WHEN p_needs THEN 'needs_human'
                      WHEN p_reason IN ('mensagem', 'trabalho', 'assumido') THEN 'standby'
                      ELSE 'human' END,
         reason = p_reason, task_id = p_task, cause_activity_id = p_activity, taken_by = v_by, queued_at = NULL,
         takeover_due_at = NULL, since = now(), updated_at = now()
   WHERE lead_id = p_lead;
  UPDATE agent_queue SET status = CASE WHEN p_needs THEN 'handoff' ELSE 'canceled' END, finished_at = now()
   WHERE lead_id = p_lead AND status IN ('queued', 'active');
END $$;
REVOKE ALL ON FUNCTION public.f5_agent_set_human(UUID, TEXT, BOOLEAN, UUID, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.f5_agent_set_human(UUID, TEXT, BOOLEAN, UUID, UUID) TO service_role;

-- ── Vinculo do lead novo (sem esteira)
CREATE OR REPLACE FUNCTION public.f5_agent_assign(p_lead UUID)
RETURNS public.agent_lead_state LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_row public.agent_lead_state;
  v_master UUID; v_funnel UUID; v_venue UUID;
  v_agents UUID[]; v_counter BIGINT; v_agent UUID; v_human BOOLEAN; v_due TIMESTAMPTZ;
BEGIN
  SELECT * INTO v_row FROM agent_lead_state WHERE lead_id = p_lead;
  IF FOUND THEN RETURN v_row; END IF;
  SELECT master_id, funnel_id, venue_id INTO v_master, v_funnel, v_venue FROM leads WHERE id = p_lead AND NOT COALESCE(is_archived, false) AND import_batch_id IS NULL;
  IF v_master IS NULL OR v_funnel IS NULL OR f5_has_wheel(v_funnel, v_venue) THEN RETURN NULL; END IF;
  IF NOT COALESCE((SELECT agent_auto_activate FROM commercial_funnels WHERE id = v_funnel), true) THEN RETURN NULL; END IF;
  SELECT array_agg(id ORDER BY created_at, id) INTO v_agents FROM collaborators
   WHERE master_id = v_master AND is_agent AND COALESCE(active, true) AND v_funnel = ANY (agent_funnel_ids);
  IF v_agents IS NULL THEN RETURN NULL; END IF;
  INSERT INTO agent_rotation (funnel_id, counter) VALUES (v_funnel, 1)
    ON CONFLICT (funnel_id) DO UPDATE SET counter = agent_rotation.counter + 1
    RETURNING counter INTO v_counter;
  v_agent := v_agents[1 + ((v_counter - 1) % array_length(v_agents, 1))::int];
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

CREATE OR REPLACE FUNCTION public.f5_agent_connect(p_lead UUID) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_master UUID; v_funnel UUID; v_agents UUID[]; v_counter BIGINT; v_agent UUID; v_human BOOLEAN; v_due TIMESTAMPTZ;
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
  v_due := f5_agent_initial_due(v_funnel);
  INSERT INTO agent_lead_state (lead_id, master_id, agent_id, owner, state, reason, takeover_due_at)
  VALUES (p_lead, v_master, v_agent,
          CASE WHEN v_human OR v_due IS NOT NULL THEN 'human' ELSE 'bot' END,
          CASE WHEN v_human OR v_due IS NOT NULL THEN 'standby' ELSE 'waiting' END,
          CASE WHEN v_human THEN 'historico_humano' WHEN v_due IS NOT NULL THEN 'aguardando_equipe' ELSE 'conectado' END,
          CASE WHEN v_human THEN NULL ELSE v_due END)
  ON CONFLICT (lead_id) DO NOTHING;
END $$;
REVOKE ALL ON FUNCTION public.f5_agent_connect(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.f5_agent_connect(UUID) TO service_role;

-- ── Rodizio: agente so entra na fila com o SDR proprio dele (agentOwners); sem SDR, a vez e pulada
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
END $$;
REVOKE ALL ON FUNCTION public.f5_attendance_decide(uuid) FROM PUBLIC, anon, authenticated;

-- ── Fila: 'acionado' = aviso entregue, agente ainda nao comecou
CREATE OR REPLACE FUNCTION public.f5_agent_enqueue(p_lead UUID, p_activity UUID)
RETURNS BOOLEAN LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v agent_lead_state;
BEGIN
  SELECT * INTO v FROM agent_lead_state WHERE lead_id = p_lead AND owner = 'bot';
  IF NOT FOUND THEN RETURN false; END IF;
  INSERT INTO agent_queue (master_id, agent_id, lead_id, activity_id) VALUES (v.master_id, v.agent_id, p_lead, p_activity)
  ON CONFLICT (lead_id) WHERE status = 'queued' DO UPDATE SET activity_id = EXCLUDED.activity_id;
  UPDATE agent_lead_state SET state = CASE WHEN state IN ('replying', 'acionado') THEN state ELSE 'queued' END,
         queued_at = CASE WHEN state IN ('replying', 'acionado', 'queued') THEN queued_at ELSE now() END, updated_at = now() WHERE lead_id = p_lead;
  RETURN true;
END $$;

-- Coloca o lead na fila do agente por um gatilho do F5 (ativado pela equipe ou assumido por falta de resposta)
CREATE OR REPLACE FUNCTION public.f5_agent_enqueue_event(p_lead UUID, p_kind TEXT)
RETURNS BOOLEAN LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v agent_lead_state; v_act UUID;
BEGIN
  IF p_kind NOT IN ('activated', 'auto_takeover') THEN RAISE EXCEPTION 'kind invalido'; END IF;
  SELECT * INTO v FROM agent_lead_state WHERE lead_id = p_lead AND owner = 'bot';
  IF NOT FOUND THEN RETURN false; END IF;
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

CREATE OR REPLACE FUNCTION public.f5_agent_claim(p_agent UUID)
RETURNS SETOF public.agent_queue LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_id UUID;
BEGIN
  IF EXISTS (SELECT 1 FROM agent_queue WHERE agent_id = p_agent AND status = 'active') THEN RETURN; END IF;
  SELECT id INTO v_id FROM agent_queue
   WHERE agent_id = p_agent AND status = 'queued' AND available_at <= now()
   ORDER BY (kind = 'followup'), first_message_at, id LIMIT 1 FOR UPDATE SKIP LOCKED;
  IF v_id IS NULL THEN RETURN; END IF;
  BEGIN
    UPDATE agent_queue SET status = 'active', started_at = now(), attempts = attempts + 1 WHERE id = v_id;
  EXCEPTION WHEN unique_violation THEN RETURN;
  END;
  UPDATE agent_lead_state SET state = 'acionado', updated_at = now()
   WHERE lead_id = (SELECT lead_id FROM agent_queue WHERE id = v_id) AND owner = 'bot';
  RETURN QUERY SELECT * FROM agent_queue WHERE id = v_id;
END $$;

-- ── O F5 assume o lead em Standby vencido (somente servidor, pelo tick)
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
  v_min := COALESCE(f5_agent_rule_minutes(l.funnel_id, 'standby_minutes'), f5_agent_rule_minutes(l.funnel_id, 'new_lead_minutes'));

  UPDATE agent_lead_state SET owner = 'bot', state = 'waiting', reason = 'sem_resposta_equipe', task_id = NULL, cause_activity_id = NULL,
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
          'Cliente sem resposta da equipe' || CASE WHEN v_min IS NOT NULL THEN ' por ' || v_min || ' min' ELSE '' END || '.'
            || CASE WHEN v_owner_name IS NOT NULL THEN ' SDR responsável: ' || v_owner_name || '.' ELSE '' END,
          v.agent_id, COALESCE(v_agent_name, 'Agente de IA'), now(),
          jsonb_build_object('via', 'ai_agent', 'auto_takeover', true, 'minutes', v_min));

  PERFORM f5_agent_enqueue_event(l.id, 'auto_takeover');
  RETURN v.agent_id;
END $$;
REVOKE ALL ON FUNCTION public.f5_agent_auto_takeover(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.f5_agent_auto_takeover(UUID) TO service_role;

-- O agente nao assume sozinho quando o funil tem prazo de Standby: quem decide e o F5
CREATE OR REPLACE FUNCTION public.f5_agent_take_over(p_lead UUID, p_agent UUID, p_reason TEXT DEFAULT NULL)
RETURNS public.agent_lead_state LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v public.agent_lead_state;
BEGIN
  IF f5_agent_rule_minutes((SELECT funnel_id FROM leads WHERE id = p_lead), 'standby_minutes') IS NOT NULL THEN RETURN NULL; END IF;
  UPDATE agent_lead_state SET owner = 'bot', state = 'waiting', reason = COALESCE(NULLIF(left(p_reason, 120), ''), 'assumiu_espera'),
         task_id = NULL, cause_activity_id = NULL, taken_by = NULL, queued_at = NULL, takeover_due_at = NULL, since = now(), updated_at = now()
   WHERE lead_id = p_lead AND agent_id = p_agent AND owner = 'human' AND state = 'standby'
  RETURNING * INTO v;
  RETURN v;
END $$;
REVOKE ALL ON FUNCTION public.f5_agent_take_over(UUID, UUID, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.f5_agent_take_over(UUID, UUID, TEXT) TO service_role;

-- ── Gatilho de atividades: prazo de Standby e quem pode tirar o agente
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
      IF v_inbound THEN
        -- cliente escreveu: conta o prazo a partir da primeira mensagem sem resposta
        v_min := f5_agent_rule_minutes(v_funnel, 'standby_minutes');
        IF v_min IS NOT NULL AND v.takeover_due_at IS NULL THEN
          UPDATE agent_lead_state SET takeover_due_at = NEW.timestamp + make_interval(mins => v_min), updated_at = now() WHERE lead_id = NEW.lead_id;
        END IF;
      ELSIF NEW.type = 'contact' AND COALESCE(NEW.metadata->>'via', '') <> 'ai_agent'
            AND f5_is_human_activity(NEW.type, NEW.title, NEW.author_id, NEW.metadata)
            AND (NEW.author_id IS NULL OR f5_agent_can_intervene(NEW.author_id, v_funnel)) THEN
        -- a equipe respondeu: zera o prazo
        UPDATE agent_lead_state SET takeover_due_at = NULL, updated_at = now() WHERE lead_id = NEW.lead_id AND takeover_due_at IS NOT NULL;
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

-- Edicao do lead na tela: so tira o agente se a pessoa pode interferir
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

CREATE OR REPLACE FUNCTION public.f5_agent_on_appointment() RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  BEGIN
    IF NEW.lead_id IS NOT NULL AND COALESCE(NULLIF(current_setting('request.jwt.claims', true), '')::jsonb->>'role', '') = 'authenticated'
       AND f5_agent_can_intervene(f5_current_collaborator_id(), (SELECT funnel_id FROM leads WHERE id = NEW.lead_id)) THEN
      PERFORM f5_agent_set_human(NEW.lead_id, 'trabalho') FROM agent_lead_state WHERE lead_id = NEW.lead_id AND owner = 'bot';
    END IF;
  EXCEPTION WHEN OTHERS THEN RAISE WARNING 'f5_agent_on_appointment: %', SQLERRM;
  END;
  RETURN NEW;
END $$;

-- ── Acoes da tela: exigem permissao de interferir
CREATE OR REPLACE FUNCTION public.f5_agent_take(p_lead UUID)
RETURNS public.agent_lead_state LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v public.agent_lead_state; v_funnel UUID;
BEGIN
  SELECT funnel_id INTO v_funnel FROM leads WHERE id = p_lead AND master_id = f5_current_master_id();
  IF NOT FOUND THEN RAISE EXCEPTION 'Lead nao encontrado.'; END IF;
  PERFORM f5_agent_assert_intervene(v_funnel);
  PERFORM f5_agent_assign(p_lead);
  PERFORM f5_agent_set_human(p_lead, 'assumido');
  SELECT * INTO v FROM agent_lead_state WHERE lead_id = p_lead;
  RETURN v;
END $$;

CREATE OR REPLACE FUNCTION public.f5_agent_stop(p_lead UUID)
RETURNS public.agent_lead_state LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v public.agent_lead_state; v_funnel UUID;
BEGIN
  SELECT funnel_id INTO v_funnel FROM leads WHERE id = p_lead AND master_id = f5_current_master_id();
  IF NOT FOUND THEN RAISE EXCEPTION 'Lead nao encontrado.'; END IF;
  PERFORM f5_agent_assert_intervene(v_funnel);
  PERFORM f5_agent_assign(p_lead);
  PERFORM f5_agent_set_human(p_lead, 'desativado');
  SELECT * INTO v FROM agent_lead_state WHERE lead_id = p_lead;
  RETURN v;
END $$;

CREATE OR REPLACE FUNCTION public.f5_agent_release(p_lead UUID, p_agent UUID DEFAULT NULL)
RETURNS public.agent_lead_state LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v public.agent_lead_state; l RECORD; v_pick UUID;
BEGIN
  SELECT id, master_id, funnel_id INTO l FROM leads WHERE id = p_lead AND master_id = f5_current_master_id();
  IF NOT FOUND THEN RAISE EXCEPTION 'Lead nao encontrado.'; END IF;
  PERFORM f5_agent_assert_intervene(l.funnel_id);
  PERFORM f5_agent_assign(p_lead);
  SELECT * INTO v FROM agent_lead_state WHERE lead_id = p_lead;
  v_pick := COALESCE(p_agent, v.agent_id, (SELECT id FROM collaborators WHERE master_id = l.master_id AND is_agent AND COALESCE(active, true)
                                            AND l.funnel_id = ANY (agent_funnel_ids) ORDER BY created_at, id LIMIT 1));
  IF v_pick IS NULL OR f5_agent_serves(v_pick::text, l.master_id, l.funnel_id) IS NULL THEN
    RAISE EXCEPTION 'Agente indisponivel para este funil.';
  END IF;
  INSERT INTO agent_lead_state (lead_id, master_id, agent_id, owner, state, reason)
  VALUES (p_lead, l.master_id, v_pick, 'bot', 'waiting', 'liberado')
  ON CONFLICT (lead_id) DO UPDATE SET agent_id = excluded.agent_id, owner = 'bot', state = 'waiting', reason = 'liberado',
    task_id = NULL, cause_activity_id = NULL, taken_by = NULL, queued_at = NULL, takeover_due_at = NULL, since = now(), updated_at = now();
  SELECT * INTO v FROM agent_lead_state WHERE lead_id = p_lead;
  RETURN v;
END $$;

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
    RAISE EXCEPTION 'Somente Master ou Gerencia colocam o agente em Standby.';
  END IF;
  SELECT id, master_id, funnel_id INTO l FROM leads WHERE id = p_lead AND master_id = f5_current_master_id();
  IF NOT FOUND THEN RAISE EXCEPTION 'Lead nao encontrado.'; END IF;
  PERFORM f5_agent_assert_intervene(l.funnel_id);
  SELECT * INTO v FROM agent_lead_state WHERE lead_id = p_lead;
  v_pick := COALESCE(p_agent, v.agent_id, (SELECT id FROM collaborators WHERE master_id = l.master_id AND is_agent AND COALESCE(active, true)
                                            AND l.funnel_id = ANY (agent_funnel_ids) ORDER BY created_at, id LIMIT 1));
  IF v_pick IS NULL OR f5_agent_serves(v_pick::text, l.master_id, l.funnel_id) IS NULL THEN
    RAISE EXCEPTION 'Agente indisponivel para este funil.';
  END IF;
  INSERT INTO agent_lead_state (lead_id, master_id, agent_id, owner, state, reason, taken_by)
  VALUES (p_lead, l.master_id, v_pick, 'human', 'standby', 'standby_manual', v_me)
  ON CONFLICT (lead_id) DO UPDATE SET agent_id = excluded.agent_id, owner = 'human', state = 'standby', reason = 'standby_manual',
    task_id = NULL, cause_activity_id = NULL, taken_by = v_me, queued_at = NULL, takeover_due_at = NULL, since = now(), updated_at = now();
  UPDATE agent_queue SET status = 'canceled', finished_at = now() WHERE lead_id = p_lead AND status IN ('queued', 'active');
  SELECT * INTO v FROM agent_lead_state WHERE lead_id = p_lead;
  RETURN v;
END $$;

REVOKE ALL ON FUNCTION public.f5_agent_take(UUID), public.f5_agent_stop(UUID), public.f5_agent_release(UUID, UUID), public.f5_agent_standby(UUID, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.f5_agent_take(UUID), public.f5_agent_stop(UUID), public.f5_agent_release(UUID, UUID), public.f5_agent_standby(UUID, UUID) TO authenticated, service_role;

-- ── Aplica as regras do funil nos leads abertos: agente vinculado em Standby (Master/Gerencia na tela; servidor na migracao)
CREATE OR REPLACE FUNCTION public.f5_agent_apply_funnel_core(p_master UUID, p_funnel UUID)
RETURNS INTEGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_agents UUID[]; v_won TEXT[]; n INTEGER := 0; r RECORD; v_counter BIGINT;
BEGIN
  SELECT array_agg(id ORDER BY created_at, id) INTO v_agents FROM collaborators
   WHERE master_id = p_master AND is_agent AND COALESCE(active, true) AND p_funnel = ANY (agent_funnel_ids);
  IF v_agents IS NULL THEN RETURN 0; END IF;
  -- etapas finais (ganho/perdido) ficam de fora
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
  -- leads com o agente desligado ('human' parado) voltam a ficar em Standby
  UPDATE agent_lead_state s SET state = 'standby', reason = 'regra_do_funil', updated_at = now()
    FROM leads l
   WHERE s.lead_id = l.id AND l.master_id = p_master AND l.funnel_id = p_funnel AND s.master_id = p_master
     AND s.owner = 'human' AND s.state = 'human' AND NOT COALESCE(l.is_archived, false)
     AND NOT (l.stage = ANY (COALESCE(v_won, '{}'::text[])));
  RETURN n;
END $$;
REVOKE ALL ON FUNCTION public.f5_agent_apply_funnel_core(UUID, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.f5_agent_apply_funnel_core(UUID, UUID) TO service_role;

CREATE OR REPLACE FUNCTION public.f5_agent_apply_funnel(p_funnel UUID)
RETURNS INTEGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_master UUID; v_me UUID;
BEGIN
  v_me := f5_current_collaborator_id();
  SELECT master_id INTO v_master FROM commercial_funnels WHERE id = p_funnel AND master_id = f5_current_master_id();
  IF v_master IS NULL THEN RAISE EXCEPTION 'Funil nao encontrado.'; END IF;
  IF NOT EXISTS (
    SELECT 1 FROM collaborators c WHERE c.id = v_me AND COALESCE(c.active, true) AND NOT COALESCE(c.is_agent, false)
       AND (lower(COALESCE(c.role, '')) IN ('master', 'admin', 'gerencia', 'diretor') OR COALESCE(c.is_dev, false)
            OR 'gerencia' = ANY (COALESCE(c.sectors, '{}'::text[])))
  ) THEN
    RAISE EXCEPTION 'Somente Master ou Gerencia aplicam as regras do agente.';
  END IF;
  RETURN f5_agent_apply_funnel_core(v_master, p_funnel);
END $$;
REVOKE ALL ON FUNCTION public.f5_agent_apply_funnel(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.f5_agent_apply_funnel(UUID) TO authenticated, service_role;

-- ── Cron: tambem chama quando ha Standby vencido
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM vault.decrypted_secrets WHERE name = 'cron_secret') THEN
    PERFORM cron.schedule(
      'agent-queue-tick',
      '* * * * *',
      $job$
        SELECT net.http_post(
          url := 'https://sistemaf5.com.br/api/mcp?action=tick',
          headers := jsonb_build_object(
            'Content-Type', 'application/json',
            'Authorization', 'Bearer ' || (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'cron_secret' LIMIT 1)
          ),
          body := '{}'::jsonb,
          timeout_milliseconds := 30000
        )
        WHERE EXISTS (
          SELECT 1 FROM public.agent_queue
          WHERE (status = 'queued' AND available_at <= now()) OR (status = 'active' AND started_at < now() - interval '2 minutes')
        ) OR EXISTS (
          SELECT 1 FROM public.agent_lead_state WHERE takeover_due_at <= now()
        );
      $job$
    );
  END IF;
END $$;

-- ── Pre-reserva da data da festa pela PROPOSTA: proposta ativa com data da festa e validade pre-reserva o dia/turno
--    ate o fim da validade. Expirou -> status 'expired' e a pre-reserva cai. O vendedor estende (nova validade),
--    gera nova proposta (a antiga fica no historico, replaces_proposal_id) ou cancela ('lost').
ALTER TABLE public.proposals ADD COLUMN IF NOT EXISTS valid_until DATE;
ALTER TABLE public.proposals ADD COLUMN IF NOT EXISTS event_shift TEXT NOT NULL DEFAULT 'noite';
ALTER TABLE public.proposals ADD COLUMN IF NOT EXISTS replaces_proposal_id UUID REFERENCES public.proposals(id) ON DELETE SET NULL;
ALTER TABLE public.proposals ADD COLUMN IF NOT EXISTS expired_at TIMESTAMPTZ;
ALTER TABLE public.proposals DROP CONSTRAINT IF EXISTS proposals_status_check;
ALTER TABLE public.proposals ADD CONSTRAINT proposals_status_check CHECK (status IN ('active', 'expired', 'converted', 'lost'));
ALTER TABLE public.proposals DROP CONSTRAINT IF EXISTS proposals_event_shift_check;
ALTER TABLE public.proposals ADD CONSTRAINT proposals_event_shift_check CHECK (event_shift IN ('manha', 'tarde', 'noite', 'dia_inteiro'));
CREATE INDEX IF NOT EXISTS idx_proposals_expiring ON public.proposals (valid_until) WHERE status = 'active' AND valid_until IS NOT NULL;

ALTER TABLE public.event_schedules ADD COLUMN IF NOT EXISTS lead_id UUID REFERENCES public.leads(id) ON DELETE SET NULL;
ALTER TABLE public.event_schedules ADD COLUMN IF NOT EXISTS proposal_id UUID REFERENCES public.proposals(id) ON DELETE CASCADE;
ALTER TABLE public.event_schedules ALTER COLUMN contract_id DROP NOT NULL;
ALTER TABLE public.event_schedules ALTER COLUMN contact_id DROP NOT NULL;
ALTER TABLE public.event_schedules DROP CONSTRAINT IF EXISTS event_schedules_contract_or_lead_hold;
ALTER TABLE public.event_schedules DROP CONSTRAINT IF EXISTS event_schedules_contract_or_proposal_hold;
ALTER TABLE public.event_schedules ADD CONSTRAINT event_schedules_contract_or_proposal_hold
  CHECK ((contract_id IS NOT NULL AND contact_id IS NOT NULL) OR (proposal_id IS NOT NULL AND status IN ('pre_reserva', 'cancelado')));
CREATE UNIQUE INDEX IF NOT EXISTS uq_event_schedules_proposal ON public.event_schedules (proposal_id) WHERE proposal_id IS NOT NULL;

CREATE OR REPLACE FUNCTION public.f5_today_br() RETURNS DATE LANGUAGE sql STABLE AS $$ SELECT (now() AT TIME ZONE 'America/Sao_Paulo')::date $$;

CREATE OR REPLACE FUNCTION public.f5_proposal_hold() RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_hold UUID;
BEGIN
  IF NEW.status = 'active' AND NEW.event_date IS NOT NULL AND NEW.valid_until IS NOT NULL AND NEW.valid_until >= f5_today_br() AND NEW.venue_id IS NOT NULL THEN
    INSERT INTO event_schedules (master_id, venue_id, proposal_id, lead_id, contact_id, title, event_type, event_date, shift, guest_count,
                                 status, blocks_venue_day, notes, created_by_name)
    VALUES (NEW.master_id, NEW.venue_id, NEW.id, NEW.lead_id, NEW.contact_id, left('Pré-reserva • ' || NEW.title, 200), COALESCE(NEW.event_type, '15_anos'),
            NEW.event_date, NEW.event_shift, COALESCE(NEW.guest_count, 150), 'pre_reserva', true,
            'Proposta ' || NEW.proposal_code || ' válida até ' || to_char(NEW.valid_until, 'DD/MM/YYYY') || '.', NEW.created_by_name)
    ON CONFLICT (proposal_id) WHERE proposal_id IS NOT NULL DO UPDATE SET
      venue_id = EXCLUDED.venue_id, lead_id = EXCLUDED.lead_id, contact_id = EXCLUDED.contact_id, title = EXCLUDED.title,
      event_type = EXCLUDED.event_type, event_date = EXCLUDED.event_date, shift = EXCLUDED.shift, guest_count = EXCLUDED.guest_count,
      status = 'pre_reserva', notes = EXCLUDED.notes, updated_at = now()
    RETURNING id INTO v_hold;
    -- espelho no calendario de eventos da unidade (venue_events), com o mesmo id da pre-reserva
    INSERT INTO venue_events (id, master_id, venue_id, title, event_type, event_date, start_time, end_time, guest_count, status, blocks_venue_day, notes, created_by_name, updated_at)
    VALUES (v_hold, NEW.master_id, NEW.venue_id, left('Pré-reserva • ' || NEW.title, 200), COALESCE(NEW.event_type, '15_anos'), NEW.event_date,
            CASE NEW.event_shift WHEN 'manha' THEN '09:00' WHEN 'tarde' THEN '14:00' ELSE '20:00' END, NULL, COALESCE(NEW.guest_count, 0), 'scheduled', true,
            'Pré-reserva da proposta ' || NEW.proposal_code || ' até ' || to_char(NEW.valid_until, 'DD/MM/YYYY') || '.', NEW.created_by_name, now())
    ON CONFLICT (id) DO UPDATE SET venue_id = EXCLUDED.venue_id, title = EXCLUDED.title, event_type = EXCLUDED.event_type, event_date = EXCLUDED.event_date,
      start_time = EXCLUDED.start_time, guest_count = EXCLUDED.guest_count, status = 'scheduled', notes = EXCLUDED.notes, updated_at = now();
  ELSE
    DELETE FROM venue_events WHERE master_id = NEW.master_id AND id IN (SELECT id FROM event_schedules WHERE proposal_id = NEW.id);
    UPDATE event_schedules SET status = 'cancelado', updated_at = now()
     WHERE proposal_id = NEW.id AND master_id = NEW.master_id AND status = 'pre_reserva';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.f5_proposal_hold() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS trg_f5_proposal_hold ON public.proposals;
CREATE TRIGGER trg_f5_proposal_hold AFTER INSERT OR UPDATE OF status, event_date, event_shift, valid_until, venue_id, title ON public.proposals
  FOR EACH ROW EXECUTE FUNCTION public.f5_proposal_hold();

-- Vence as propostas cuja validade passou (a pre-reserva cai pelo gatilho acima)
CREATE OR REPLACE FUNCTION public.f5_proposals_expire() RETURNS INTEGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE n INTEGER;
BEGIN
  UPDATE proposals SET status = 'expired', expired_at = now(), updated_at = now()
   WHERE status = 'active' AND valid_until IS NOT NULL AND valid_until < f5_today_br();
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN n;
END $$;
REVOKE ALL ON FUNCTION public.f5_proposals_expire() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.f5_proposals_expire() TO service_role;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') THEN
    PERFORM cron.schedule('proposals-expire', '*/15 * * * *', 'SELECT public.f5_proposals_expire()');
  END IF;
END $$;

-- Agenda de festas da unidade, sem dados de clientes: por dia e turno, ocupado / pre-reservado.
-- Fontes: agenda de eventos (event_schedules), contratos com data (fora cancelados) e o calendario legado (venue_events).
CREATE OR REPLACE FUNCTION public.f5_shift_of_time(p_time TEXT) RETURNS TEXT LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE WHEN p_time IS NULL OR p_time !~ '^\d{1,2}:' THEN 'dia_inteiro'
              WHEN split_part(p_time, ':', 1)::int < 13 THEN 'manha'
              WHEN split_part(p_time, ':', 1)::int < 18 THEN 'tarde' ELSE 'noite' END
$$;

DROP FUNCTION IF EXISTS public.f5_event_days(UUID, UUID, DATE, DATE);
CREATE OR REPLACE FUNCTION public.f5_event_days(p_master UUID, p_venue UUID, p_from DATE, p_to DATE)
RETURNS TABLE (event_date DATE, shift TEXT, status TEXT)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  WITH win AS (SELECT p_from AS d0, LEAST(p_to, p_from + 180) AS d1)
  SELECT e.event_date, e.shift, CASE WHEN e.status = 'pre_reserva' THEN 'pre_reservado' ELSE 'ocupado' END
    FROM event_schedules e, win
   WHERE e.master_id = p_master AND e.venue_id = p_venue AND e.event_date BETWEEN win.d0 AND win.d1
     AND e.status IN ('pre_reserva', 'confirmado', 'em_andamento') AND COALESCE(e.blocks_venue_day, true)
  UNION ALL
  SELECT c.event_date::date, f5_shift_of_time(c.event_time), 'ocupado'
    FROM contracts c, win
   WHERE c.master_id = p_master AND c.venue_id = p_venue AND c.event_date::date BETWEEN win.d0 AND win.d1
     AND COALESCE(c.approval_status, '') NOT IN ('canceled', 'rejected')
     AND NOT EXISTS (SELECT 1 FROM event_schedules x WHERE x.contract_id = c.id)
  UNION ALL
  SELECT v.event_date, f5_shift_of_time(v.start_time), 'ocupado'
    FROM venue_events v, win
   WHERE v.master_id = p_master AND v.venue_id = p_venue AND v.event_date BETWEEN win.d0 AND win.d1
     AND COALESCE(v.status, '') NOT IN ('cancelled', 'canceled') AND COALESCE(v.blocks_venue_day, true)
     AND NOT EXISTS (SELECT 1 FROM event_schedules x WHERE x.id = v.id)
$$;
REVOKE ALL ON FUNCTION public.f5_event_days(UUID, UUID, DATE, DATE) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.f5_event_days(UUID, UUID, DATE, DATE) TO service_role;

NOTIFY pgrst, 'reload schema';
COMMIT;

-- Leads abertos ganham o agente em Standby quando o Master/Gerencia salva as regras na tela (f5_agent_apply_funnel).
