-- Follow-up em subfunil:
--  1. resposta do cliente move o lead para uma etapa do funil principal (automação "on_reply_move" na etapa);
--  2. subfunnel_rules: etapa de entrada, número do follow-up e passagem de bastão entre agentes.
BEGIN;

ALTER TABLE public.commercial_funnels ADD COLUMN IF NOT EXISTS subfunnel_rules JSONB NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE public.agent_lead_state
  ADD COLUMN IF NOT EXISTS guest_funnel_id UUID,
  ADD COLUMN IF NOT EXISTS baton_due_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS baton_count INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS baton_attempt_at TIMESTAMPTZ;
CREATE INDEX IF NOT EXISTS idx_agent_lead_state_baton ON public.agent_lead_state (baton_due_at) WHERE baton_due_at IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_agent_lead_state_guest ON public.agent_lead_state (agent_id) WHERE guest_funnel_id IS NOT NULL;

-- Trava de tenant: agente e números das regras são do mesmo Master e da mesma unidade do funil
CREATE OR REPLACE FUNCTION public.f5_subfunnel_rules_guard() RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_to TEXT := NEW.subfunnel_rules -> 'baton' ->> 'to_agent_id'; v_num TEXT;
BEGIN
  IF NEW.subfunnel_rules IS NOT DISTINCT FROM OLD.subfunnel_rules THEN RETURN NEW; END IF;
  IF COALESCE(NEW.subfunnel_rules -> 'baton' ->> 'enabled', 'false') = 'true'
     AND (v_to IS NULL OR f5_agent_serves(v_to, NEW.master_id, NEW.id) IS NULL) THEN
    RAISE EXCEPTION 'Passagem de bastão: escolha um agente ativo deste subfunil.';
  END IF;
  FOREACH v_num IN ARRAY ARRAY[NEW.subfunnel_rules ->> 'number_with_chat', NEW.subfunnel_rules ->> 'number_new'] LOOP
    CONTINUE WHEN COALESCE(v_num, '') IN ('', 'same');
    IF NOT EXISTS (SELECT 1 FROM sources s JOIN venues v ON v.id = s.venue_id
                    WHERE s.id::text = v_num AND v.master_id = NEW.master_id AND s.venue_id = NEW.venue_id) THEN
      RAISE EXCEPTION 'O número escolhido não é desta unidade.';
    END IF;
  END LOOP;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS f5_subfunnel_rules_guard ON public.commercial_funnels;
CREATE TRIGGER f5_subfunnel_rules_guard BEFORE UPDATE OF subfunnel_rules ON public.commercial_funnels
  FOR EACH ROW EXECUTE FUNCTION public.f5_subfunnel_rules_guard();

-- Ligou o bastão: os leads do subfunil em que o agente do principal já atuou voltam para ele, com o relógio correndo
CREATE OR REPLACE FUNCTION public.f5_baton_adopt() RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_min INTEGER := COALESCE((NEW.subfunnel_rules -> 'baton' ->> 'minutes')::int, 4320);
BEGIN
  IF COALESCE(NEW.subfunnel_rules -> 'baton' ->> 'enabled', 'false') <> 'true' THEN
    -- desligou: quem estava como convidado passa já para o agente do subfunil
    UPDATE agent_lead_state SET baton_due_at = NULL, guest_funnel_id = NULL,
           agent_id = COALESCE((SELECT c.id FROM collaborators c WHERE c.master_id = NEW.master_id AND c.is_agent AND COALESCE(c.active, true)
                                  AND NEW.id = ANY (c.agent_funnel_ids) ORDER BY c.created_at LIMIT 1), agent_id), updated_at = now()
     WHERE master_id = NEW.master_id AND guest_funnel_id = NEW.id;
    RETURN NEW;
  END IF;
  IF COALESCE(OLD.subfunnel_rules -> 'baton' ->> 'enabled', 'false') = 'true' OR NEW.parent_funnel_id IS NULL THEN RETURN NEW; END IF;
  UPDATE agent_lead_state s SET agent_id = x.agent_id, guest_funnel_id = NEW.id, baton_count = 0, baton_attempt_at = NULL,
         baton_due_at = CASE WHEN NEW.subfunnel_rules -> 'baton' ->> 'clock' = 'attempts' THEN NULL ELSE now() + make_interval(mins => v_min) END,
         updated_at = now()
    FROM (SELECT DISTINCT ON (l.id) l.id AS lead_id, a.author_id AS agent_id
            FROM leads l
            JOIN lead_activities a ON a.lead_id = l.id AND a.type = 'contact'
            JOIN collaborators c ON c.id = a.author_id AND c.master_id = NEW.master_id AND c.is_agent AND COALESCE(c.active, true)
                                AND NEW.parent_funnel_id = ANY (c.agent_funnel_ids)
           WHERE l.master_id = NEW.master_id AND l.funnel_id = NEW.id AND NOT COALESCE(l.is_archived, false)
           ORDER BY l.id, a.timestamp DESC) x
   WHERE s.lead_id = x.lead_id AND s.master_id = NEW.master_id AND NOT (s.owner = 'human' AND s.state = 'human');
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS f5_baton_adopt ON public.commercial_funnels;
CREATE TRIGGER f5_baton_adopt AFTER UPDATE OF subfunnel_rules ON public.commercial_funnels
  FOR EACH ROW EXECUTE FUNCTION public.f5_baton_adopt();

-- Mensagem do cliente ou nossa. O nome começa com "a_" para rodar antes dos gatilhos do agente.
CREATE OR REPLACE FUNCTION public.f5_follow_up_message() RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE l RECORD; f public.commercial_funnels; p public.commercial_funnels; v_stage TEXT; v_target TEXT; v_inbound BOOLEAN; b JSONB; v_count INTEGER;
BEGIN
  BEGIN
    IF NEW.type <> 'contact' OR COALESCE((NEW.metadata ->> 'isViewAudit')::boolean, false) OR COALESCE(NEW.title, '') = 'Mensagem Visualizada' THEN RETURN NEW; END IF;
    IF NEW.timestamp < now() - interval '10 minutes' THEN RETURN NEW; END IF; -- importação de histórico
    v_inbound := NEW.author_id IS NULL AND COALESCE(NEW.title, '') ILIKE '%recebid%';
    SELECT id, master_id, funnel_id, stage INTO l FROM leads WHERE id = NEW.lead_id AND NOT COALESCE(is_archived, false);
    IF l.id IS NULL THEN RETURN NEW; END IF;
    SELECT * INTO f FROM commercial_funnels WHERE id = l.funnel_id AND master_id = l.master_id;
    IF f.id IS NULL THEN RETURN NEW; END IF;

    -- relógio da passagem de bastão (só leads com agente convidado)
    b := f.subfunnel_rules -> 'baton';
    IF COALESCE(b ->> 'enabled', 'false') = 'true' THEN
      IF v_inbound THEN
        UPDATE agent_lead_state SET baton_count = 0, baton_attempt_at = NULL,
               baton_due_at = CASE WHEN b ->> 'clock' IN ('last_message', 'attempts') THEN NULL ELSE baton_due_at END
         WHERE lead_id = l.id AND guest_funnel_id = f.id;
      ELSIF b ->> 'clock' = 'last_message' THEN
        UPDATE agent_lead_state SET baton_due_at = now() + make_interval(mins => COALESCE((b ->> 'minutes')::int, 4320))
         WHERE lead_id = l.id AND guest_funnel_id = f.id;
      ELSIF b ->> 'clock' = 'attempts' THEN
        -- mensagens seguidas (menos de 1 h) contam como uma tentativa
        UPDATE agent_lead_state SET
               baton_count = baton_count + CASE WHEN baton_attempt_at IS NULL OR baton_attempt_at < now() - interval '1 hour' THEN 1 ELSE 0 END,
               baton_attempt_at = now()
         WHERE lead_id = l.id AND guest_funnel_id = f.id RETURNING baton_count INTO v_count;
        IF v_count >= COALESCE((b ->> 'attempts')::int, 3) THEN
          UPDATE agent_lead_state SET baton_due_at = now() + make_interval(mins => COALESCE((b ->> 'minutes')::int, 1440))
           WHERE lead_id = l.id AND guest_funnel_id = f.id;
        END IF;
      END IF;
    END IF;
    IF NOT v_inbound THEN RETURN NEW; END IF;

    -- "quando o cliente responder": a automação fica na etapa do funil principal e vale para o subfunil dela inteiro
    IF f.parent_funnel_id IS NOT NULL THEN
      IF f.parent_stage_id IS NULL OR f5_stage_kind(f.stages, l.stage) <> 'open' THEN RETURN NEW; END IF;
      SELECT * INTO p FROM commercial_funnels WHERE id = f.parent_funnel_id AND master_id = l.master_id;
      v_stage := f.parent_stage_id;
    ELSE
      p := f;
      v_stage := l.stage;
    END IF;
    IF p.id IS NULL THEN RETURN NEW; END IF;
    SELECT t ->> 'targetStageId' INTO v_target
      FROM jsonb_array_elements(p.stages) s,
           jsonb_array_elements(CASE WHEN jsonb_typeof(s -> 'triggers') = 'array' THEN s -> 'triggers' ELSE '[]'::jsonb END) t
     WHERE s ->> 'id' = v_stage AND t ->> 'type' = 'on_reply_move' LIMIT 1;
    IF v_target IS NULL OR v_target = v_stage
       OR NOT EXISTS (SELECT 1 FROM jsonb_array_elements(p.stages) s WHERE s ->> 'id' = v_target) THEN RETURN NEW; END IF;
    UPDATE leads SET funnel_id = p.id, stage = v_target, updated_at = now() WHERE id = l.id AND master_id = l.master_id;
    INSERT INTO lead_activities (id, lead_id, master_id, type, title, text, author_id, author_name, timestamp, metadata)
    VALUES (gen_random_uuid(), l.id, l.master_id, 'note', 'Cliente respondeu: lead movido',
            'Movido automaticamente para ' || COALESCE((SELECT s ->> 'name' FROM jsonb_array_elements(p.stages) s WHERE s ->> 'id' = v_target), v_target) || '.',
            NULL, 'F5 System', now(), jsonb_build_object('automation', 'on_reply_move', 'from_stage', v_stage, 'to_stage', v_target));
  EXCEPTION WHEN OTHERS THEN RAISE WARNING 'f5_follow_up_message: %', SQLERRM;
  END;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS a_f5_follow_up_message ON public.lead_activities;
CREATE TRIGGER a_f5_follow_up_message AFTER INSERT ON public.lead_activities
  FOR EACH ROW EXECUTE FUNCTION public.f5_follow_up_message();

-- Bastão vencido: o agente do subfunil assume, aos poucos (no máximo 3 na fila dele de cada vez)
CREATE OR REPLACE FUNCTION public.f5_baton_run()
RETURNS TABLE (agent_id UUID, master_id UUID) LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
#variable_conflict use_column
DECLARE r RECORD; v_to UUID; v_name TEXT;
BEGIN
  FOR r IN SELECT s.lead_id, s.master_id, s.owner, s.state, s.guest_funnel_id, l.funnel_id, f.subfunnel_rules -> 'baton' AS b
             FROM agent_lead_state s
             JOIN leads l ON l.id = s.lead_id AND l.master_id = s.master_id
             JOIN commercial_funnels f ON f.id = s.guest_funnel_id AND f.master_id = s.master_id
            WHERE s.baton_due_at <= now()
            ORDER BY s.baton_due_at LIMIT 100 FOR UPDATE OF s SKIP LOCKED LOOP
    v_to := f5_agent_serves(r.b ->> 'to_agent_id', r.master_id, r.guest_funnel_id);
    -- pessoa assumiu, lead saiu do subfunil, bastão desligado ou agente indisponível: não passa
    IF (r.owner = 'human' AND r.state = 'human') OR r.funnel_id <> r.guest_funnel_id
       OR COALESCE(r.b ->> 'enabled', 'false') <> 'true' OR v_to IS NULL THEN
      UPDATE agent_lead_state s SET baton_due_at = NULL WHERE s.lead_id = r.lead_id;
      CONTINUE;
    END IF;
    IF (SELECT count(*) FROM agent_queue q WHERE q.agent_id = v_to AND q.status IN ('queued', 'active')) >= 3 THEN CONTINUE; END IF;
    UPDATE agent_queue q SET status = 'canceled', finished_at = now() WHERE q.lead_id = r.lead_id AND q.status IN ('queued', 'active');
    UPDATE agent_lead_state s SET agent_id = v_to, guest_funnel_id = NULL, baton_due_at = NULL, baton_count = 0, baton_attempt_at = NULL,
           owner = 'bot', state = 'waiting', reason = 'passagem_de_bastao', takeover_due_at = NULL, followup_due_at = NULL,
           followup_until = NULL, idle_check_at = NULL, since = now(), updated_at = now()
     WHERE s.lead_id = r.lead_id;
    SELECT c.name INTO v_name FROM collaborators c WHERE c.id = v_to;
    INSERT INTO lead_activities (id, lead_id, master_id, type, title, text, author_id, author_name, timestamp, metadata)
    VALUES (gen_random_uuid(), r.lead_id, r.master_id, 'note', 'Passagem de bastão no follow-up',
            COALESCE(v_name, 'O agente do subfunil') || ' assumiu o follow-up.', v_to, COALESCE(v_name, 'Agente de IA'), now(),
            jsonb_build_object('via', 'ai_agent', 'baton', true));
    PERFORM f5_agent_enqueue_event(r.lead_id, 'activated');
    agent_id := v_to; master_id := r.master_id;
    RETURN NEXT;
  END LOOP;
END $$;
REVOKE ALL ON FUNCTION public.f5_baton_run() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.f5_baton_run() TO service_role;


-- Funções já existentes, com as alterações desta entrega
CREATE OR REPLACE FUNCTION public.f5_route_subfunnel()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
DECLARE
    own public.commercial_funnels%ROWTYPE;
    sub public.commercial_funnels%ROWTYPE;
    par public.commercial_funnels%ROWTYPE;
    kind text;
BEGIN
    IF NEW.stage IS NOT DISTINCT FROM OLD.stage AND NEW.funnel_id IS NOT DISTINCT FROM OLD.funnel_id THEN
        RETURN NEW;
    END IF;
    SELECT * INTO own FROM commercial_funnels WHERE id = NEW.funnel_id;
    IF own.id IS NULL THEN
        RETURN NEW;
    END IF;
    IF own.parent_funnel_id IS NULL THEN
        SELECT * INTO sub FROM commercial_funnels
         WHERE parent_funnel_id = own.id AND parent_stage_id = NEW.stage LIMIT 1;
        IF sub.id IS NOT NULL THEN
            NEW.funnel_id := sub.id;
            NEW.stage := COALESCE(
                (SELECT s ->> 'id' FROM jsonb_array_elements(sub.stages) s WHERE s ->> 'id' = sub.subfunnel_rules ->> 'entry_stage'),
                (SELECT s ->> 'id' FROM jsonb_array_elements(sub.stages) s WHERE s ->> 'id' = sub.parent_stage_id),
                (SELECT s ->> 'id' FROM jsonb_array_elements(sub.stages) WITH ORDINALITY x(s, n)
                  WHERE COALESCE(s ->> 'isWon', 'false') <> 'true' AND COALESCE(s ->> 'isLoss', 'false') <> 'true'
                    AND s ->> 'id' NOT IN ('new_lead', 'onboarding') ORDER BY n LIMIT 1),
                'new_lead');
        END IF;
    ELSIF own.parent_stage_id IS NOT NULL THEN
        SELECT * INTO par FROM commercial_funnels WHERE id = own.parent_funnel_id;
        IF NOT EXISTS (SELECT 1 FROM jsonb_array_elements(own.stages) s WHERE s ->> 'id' = NEW.stage) THEN
            IF EXISTS (SELECT 1 FROM jsonb_array_elements(par.stages) s WHERE s ->> 'id' = NEW.stage) THEN
                NEW.funnel_id := par.id;
            END IF;
        ELSE
            kind := f5_stage_kind(own.stages, NEW.stage);
            IF (kind = 'won' AND COALESCE((own.duplicate_rule_config ->> '_linkWon')::boolean, true))
               OR (kind = 'lost' AND COALESCE((own.duplicate_rule_config ->> '_linkLost')::boolean, true)) THEN
                NEW.funnel_id := par.id;
                NEW.stage := CASE kind WHEN 'won' THEN 'deal_closed' ELSE 'lost' END;
            END IF;
        END IF;
    END IF;
    RETURN NEW;
END $function$;

CREATE OR REPLACE FUNCTION public.f5_agent_on_lead()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE v_role TEXT; c public.funnel_attendance_config; v_agent UUID; sf public.commercial_funnels; v_min INTEGER;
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
      -- passagem de bastão: ao entrar no subfunil, o agente do funil principal segue como convidado só neste lead
      SELECT * INTO sf FROM commercial_funnels WHERE id = NEW.funnel_id AND master_id = NEW.master_id;
      IF sf.parent_funnel_id = OLD.funnel_id AND sf.parent_stage_id IS NOT NULL
         AND COALESCE(sf.subfunnel_rules -> 'baton' ->> 'enabled', 'false') = 'true' THEN
        v_min := COALESCE((sf.subfunnel_rules -> 'baton' ->> 'minutes')::int, 4320);
        UPDATE agent_lead_state s SET guest_funnel_id = sf.id, baton_count = 0, baton_attempt_at = NULL,
               baton_due_at = CASE WHEN sf.subfunnel_rules -> 'baton' ->> 'clock' = 'attempts' THEN NULL ELSE now() + make_interval(mins => v_min) END,
               updated_at = now()
         WHERE s.lead_id = NEW.id AND s.master_id = NEW.master_id
           AND f5_agent_serves(s.agent_id::text, NEW.master_id, OLD.funnel_id) IS NOT NULL;
        IF FOUND THEN RETURN NEW; END IF;
      END IF;
      UPDATE agent_lead_state SET guest_funnel_id = NULL, baton_due_at = NULL, baton_count = 0, baton_attempt_at = NULL
       WHERE lead_id = NEW.id AND guest_funnel_id IS NOT NULL;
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
    IF v_role = 'authenticated' AND (f5_agent_can_intervene(f5_current_collaborator_id(), NEW.funnel_id) OR NEW.closer_id::text = f5_current_collaborator_id()::text OR f5_agent_can_intervene_lead(f5_current_collaborator_id(), NEW.id)) AND (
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
END $function$;

CREATE OR REPLACE FUNCTION public.f5_agent_auto_takeover(p_lead uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE v agent_lead_state; l RECORD; a RECORD; v_owner UUID; v_owner_name TEXT; v_agent_name TEXT; v_min INTEGER; v_off BOOLEAN := false;
BEGIN
  SELECT * INTO v FROM agent_lead_state
   WHERE lead_id = p_lead AND takeover_due_at <= now() AND ((owner = 'human' AND state = 'standby') OR owner = 'bot')
   FOR UPDATE SKIP LOCKED;
  IF NOT FOUND THEN RETURN NULL; END IF;
  SELECT id, master_id, funnel_id, venue_id, sdr_id, stage, created_at INTO l FROM leads
   WHERE id = p_lead AND master_id = v.master_id AND NOT COALESCE(is_archived, false);
  IF l.id IS NULL OR (f5_agent_serves(v.agent_id::text, l.master_id, l.funnel_id) IS NULL AND v.guest_funnel_id IS DISTINCT FROM l.funnel_id) OR (NOT f5_agent_stage_allowed(l.funnel_id, l.stage) AND NOT (f5_agent_off_hours(l.funnel_id) AND f5_lead_waiting(l.id))) THEN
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
  -- fora do expediente do SDR (regra do funil): o agente atende em colaboracao, sem tirar o SDR
  v_off := v.owner = 'human' AND f5_agent_off_hours(l.funnel_id);

  -- Trava temporaria (agent_takeover_guard): so lead recente de Conectado em diante; follow-up e leads antigos ficam como estao.
  -- (lead que o agente ja assumiu segue pelo ramo abaixo, sem mudanca)
  IF v.owner = 'human' AND NOT v_off AND NOT f5_agent_takeover_window(l.funnel_id, l.stage, l.created_at) THEN
    UPDATE agent_lead_state SET takeover_due_at = NULL, updated_at = now() WHERE lead_id = p_lead;
    RETURN NULL;
  END IF;

  IF v.owner = 'bot' THEN
    -- conversa do agente parada: avisa uma vez para ele decidir (follow-up ou devolver ao SDR)
    UPDATE agent_lead_state SET takeover_due_at = NULL, idle_check_at = now(), reason = 'conversa_parada', updated_at = now() WHERE lead_id = p_lead;
    IF NOT f5_agent_enqueue_event(l.id, 'auto_takeover') THEN RETURN NULL; END IF;
    RETURN v.agent_id;
  END IF;

  SELECT starter, agent_id INTO a FROM lead_attendance WHERE lead_id = l.id AND funnel_id = l.funnel_id;
  UPDATE agent_lead_state SET owner = 'bot', state = 'waiting', reason = CASE WHEN v_off THEN 'fora_do_expediente' ELSE 'sem_interacao' END, off_hours = v_off, task_id = NULL, cause_activity_id = NULL,
         taken_by = NULL, queued_at = NULL, takeover_due_at = NULL, idle_check_at = now(), since = now(), updated_at = now(),
         prev_sdr_id = l.sdr_id, prev_starter = a.starter, prev_agent_id = a.agent_id
   WHERE lead_id = p_lead;

  IF v_off THEN
    -- SDR continua responsavel; o agente entra como participante (o resultado conta para os dois)
    SELECT name INTO v_agent_name FROM collaborators WHERE id = v.agent_id;
    SELECT name INTO v_owner_name FROM collaborators WHERE id = l.sdr_id;
    IF NOT EXISTS (SELECT 1 FROM lead_participants p WHERE p.lead_id = l.id AND p.collaborator_id = v.agent_id AND p.action = 'Atendeu fora do expediente (agente de IA)') THEN
      INSERT INTO lead_participants (id, lead_id, collaborator_id, collaborator_name, collaborator_role, action, timestamp)
      VALUES (gen_random_uuid(), l.id, v.agent_id, COALESCE(v_agent_name, 'Agente de IA'), 'sdr', 'Atendeu fora do expediente (agente de IA)', now());
    END IF;
  ELSE
  -- o agente vira a prioridade: SDR do lead passa a ser o SDR do agente
  v_owner := f5_agent_owner(l.funnel_id, l.venue_id, v.agent_id, l.master_id);
  IF v_owner IS NOT NULL AND v_owner IS DISTINCT FROM l.sdr_id THEN
    SELECT name INTO v_owner_name FROM collaborators WHERE id = v_owner;
    UPDATE leads SET sdr_id = v_owner, sdr_name = v_owner_name, assigned_to = v_owner_name WHERE id = l.id AND master_id = l.master_id;
  END IF;
  INSERT INTO lead_attendance (lead_id, funnel_id, master_id, starter, agent_id)
  VALUES (l.id, l.funnel_id, l.master_id, 'agent', v.agent_id)
  ON CONFLICT (lead_id, funnel_id) DO UPDATE SET starter = 'agent', agent_id = excluded.agent_id;
  END IF;

  IF NOT v_off THEN SELECT name INTO v_agent_name FROM collaborators WHERE id = v.agent_id; END IF;
  INSERT INTO lead_activities (id, lead_id, master_id, type, title, text, author_id, author_name, timestamp, metadata)
  VALUES (gen_random_uuid(), l.id, l.master_id, 'note', CASE WHEN v_off THEN 'Agente de IA atendeu fora do expediente' ELSE 'Agente de IA assumiu o atendimento' END,
          CASE WHEN v_off THEN 'Fora do expediente da equipe: o agente atende em colaboração e o SDR continua responsável' || CASE WHEN v_owner_name IS NOT NULL THEN ' (' || v_owner_name || ')' ELSE '' END || '.' ELSE 'Conversa aberta sem interação' || CASE WHEN v_min IS NOT NULL THEN ' por ' || v_min || ' min' ELSE '' END || '.'
            || CASE WHEN v_owner_name IS NOT NULL THEN ' SDR responsável: ' || v_owner_name || '.' ELSE '' END END,
          v.agent_id, COALESCE(v_agent_name, 'Agente de IA'), now(),
          jsonb_build_object('via', 'ai_agent', 'auto_takeover', true, 'minutes', v_min, 'off_hours', v_off));

  PERFORM f5_agent_enqueue_event(l.id, 'auto_takeover');
  RETURN v.agent_id;
END $function$;

CREATE OR REPLACE FUNCTION public.f5_agent_followup(p_lead uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE v agent_lead_state; l RECORD; v_taken UUID;
BEGIN
  SELECT * INTO v FROM agent_lead_state
   WHERE lead_id = p_lead AND followup_due_at <= now() AND owner = 'human' AND state = 'standby' FOR UPDATE SKIP LOCKED;
  IF NOT FOUND THEN RETURN NULL; END IF;
  SELECT id, master_id, funnel_id, stage INTO l FROM leads WHERE id = p_lead AND master_id = v.master_id AND NOT COALESCE(is_archived, false);
  IF l.id IS NULL OR (f5_agent_serves(v.agent_id::text, l.master_id, l.funnel_id) IS NULL AND v.guest_funnel_id IS DISTINCT FROM l.funnel_id) OR NOT f5_agent_stage_allowed(l.funnel_id, l.stage) THEN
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
END $function$;

CREATE OR REPLACE FUNCTION public.f5_agent_rebalance(p_master uuid, p_funnel uuid)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
       AND s.guest_funnel_id IS NULL AND s.owner = 'human' AND s.state = 'standby' AND NOT f5_agent_stage_won_lost(l.funnel_id, l.stage)
  ), novo AS (
    SELECT lead_id, CASE WHEN v_mode = 'random' THEN v_agents[1 + floor(random() * array_length(v_agents, 1))::int]
                         ELSE v_agents[1 + ((rn - 1) % array_length(v_agents, 1))::int] END AS agent_id FROM alvo
  )
  UPDATE agent_lead_state s SET agent_id = novo.agent_id, updated_at = now()
    FROM novo WHERE s.lead_id = novo.lead_id AND s.agent_id IS DISTINCT FROM novo.agent_id;
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN n;
END $function$;

-- o relógio de um minuto também acorda por passagem de bastão vencida (mantém ligado/desligado como está)
DO $mig$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') THEN
    PERFORM cron.alter_job(jobid, command := $job$
      SELECT net.http_post(
        url := 'https://sistemaf5.com.br/api/mcp?action=tick',
        headers := jsonb_build_object('Content-Type', 'application/json',
          'Authorization', 'Bearer ' || (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'cron_secret' LIMIT 1)),
        body := '{}'::jsonb, timeout_milliseconds := 30000)
      WHERE EXISTS (SELECT 1 FROM public.agent_queue WHERE (status = 'queued' AND available_at <= now()) OR (status = 'active' AND started_at < now() - interval '2 minutes'))
         OR EXISTS (SELECT 1 FROM public.agent_lead_state WHERE takeover_due_at <= now() OR followup_due_at <= now() OR baton_due_at <= now() OR (off_hours AND owner = 'bot'))
         OR EXISTS (SELECT 1 FROM public.commercial_funnels WHERE COALESCE((agent_rules -> 'off_hours' ->> 'enabled')::boolean, false) AND public.f5_agent_off_hours(id))
         OR EXISTS (SELECT 1 FROM public.commercial_funnels WHERE agent_shift_open AND NOT public.f5_agent_off_hours(id))
         OR EXISTS (SELECT 1 FROM public.agent_webhooks WHERE NOT enabled AND consecutive_failures >= 5 AND last_delivery_at < now() - interval '10 minutes');$job$) FROM cron.job WHERE jobname = 'agent-queue-tick';
  END IF;
END $mig$;

NOTIFY pgrst, 'reload schema';
COMMIT;
