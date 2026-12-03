-- Agentes de IA em VÁRIOS funis.
-- Regras: o agente é de UMA unidade e UMA área; pode atender vários funis, todos da mesma conta, unidade e área.
-- A fila continua por ordem de chegada (agent_queue.first_message_at) e o revezamento entre agentes continua
-- por funil (agent_rotation), igual ao split de SDR. agent_funnel_id passa a espelhar o primeiro da lista.
-- Idempotente.

ALTER TABLE public.collaborators ADD COLUMN IF NOT EXISTS agent_funnel_ids uuid[] NOT NULL DEFAULT '{}';
CREATE INDEX IF NOT EXISTS collaborators_agent_funnels_idx ON public.collaborators USING gin (agent_funnel_ids) WHERE is_agent;

CREATE OR REPLACE FUNCTION public.f5_guard_ai_agents() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  v_id uuid;
  f_master uuid;
  f_post boolean;
  f_venue text;
BEGIN
  IF current_user IN ('anon', 'authenticated') THEN
    IF TG_OP = 'INSERT' AND COALESCE(NEW.is_agent, false) THEN
      RAISE EXCEPTION 'Agentes de IA so sao criados pelo servidor.';
    END IF;
    IF TG_OP = 'UPDATE' AND (COALESCE(OLD.is_agent, false) OR COALESCE(NEW.is_agent, false)) THEN
      IF NEW.is_agent IS DISTINCT FROM OLD.is_agent
         OR NEW.agent_funnel_id IS DISTINCT FROM OLD.agent_funnel_id
         OR NEW.agent_funnel_ids IS DISTINCT FROM OLD.agent_funnel_ids
         OR NEW.master_id IS DISTINCT FROM OLD.master_id
         OR NEW.role IS DISTINCT FROM OLD.role THEN
        RAISE EXCEPTION 'Funil, area e conta de um agente de IA so mudam pela tela de Agentes de IA.';
      END IF;
    END IF;
  END IF;

  IF COALESCE(NEW.is_agent, false) THEN
    IF NEW.master_id IS NULL THEN
      RAISE EXCEPTION 'Agente de IA precisa de master_id.';
    END IF;
    -- quem grava só a coluna antiga (agent_funnel_id) continua valendo
    IF TG_OP = 'INSERT' THEN
      IF COALESCE(cardinality(NEW.agent_funnel_ids), 0) = 0 AND NEW.agent_funnel_id IS NOT NULL THEN
        NEW.agent_funnel_ids := ARRAY[NEW.agent_funnel_id];
      END IF;
    ELSIF NEW.agent_funnel_ids IS NOT DISTINCT FROM OLD.agent_funnel_ids AND NEW.agent_funnel_id IS DISTINCT FROM OLD.agent_funnel_id THEN
      NEW.agent_funnel_ids := CASE WHEN NEW.agent_funnel_id IS NULL THEN '{}'::uuid[] ELSE ARRAY[NEW.agent_funnel_id] END;
    END IF;
    -- espelho e validação só quando algo do vínculo muda (editar nome/foto de um agente antigo não pode travar)
    IF TG_OP = 'UPDATE' AND NEW.agent_funnel_ids IS NOT DISTINCT FROM OLD.agent_funnel_ids
       AND NEW.role IS NOT DISTINCT FROM OLD.role AND NEW.venue_id IS NOT DISTINCT FROM OLD.venue_id
       AND NEW.master_id IS NOT DISTINCT FROM OLD.master_id THEN
      RETURN NEW;
    END IF;
    NEW.agent_funnel_id := NEW.agent_funnel_ids[1];

    FOREACH v_id IN ARRAY NEW.agent_funnel_ids LOOP
      SELECT master_id, is_post_sale, venue_id::text INTO f_master, f_post, f_venue FROM public.commercial_funnels WHERE id = v_id;
      IF f_master IS DISTINCT FROM NEW.master_id THEN
        RAISE EXCEPTION 'O funil do agente precisa ser da mesma conta (master_id).';
      END IF;
      IF (NEW.role = 'pos_venda') <> COALESCE(f_post, false) THEN
        RAISE EXCEPTION 'A area do agente precisa bater com o tipo do funil.';
      END IF;
      IF NEW.venue_id IS NOT NULL AND f_venue IS DISTINCT FROM NEW.venue_id::text THEN
        RAISE EXCEPTION 'Todos os funis do agente precisam ser da unidade dele.';
      END IF;
    END LOOP;
  END IF;
  RETURN NEW;
END $$;

-- só vínculos coerentes; um agente com dado antigo inconsistente fica sem funil novo (já não operava) e é reeditado na tela
UPDATE public.collaborators c SET agent_funnel_ids = ARRAY[c.agent_funnel_id]
  FROM public.commercial_funnels f
 WHERE c.is_agent AND f.id = c.agent_funnel_id AND cardinality(c.agent_funnel_ids) = 0
   AND f.master_id = c.master_id
   AND (c.role = 'pos_venda') = COALESCE(f.is_post_sale, false)
   AND (c.venue_id IS NULL OR f.venue_id::text = c.venue_id::text);

-- Vincula o lead a um agente do funil (revezamento por funil). Se já houve trabalho humano, começa com humano.
CREATE OR REPLACE FUNCTION public.f5_agent_assign(p_lead UUID)
RETURNS public.agent_lead_state LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_row public.agent_lead_state;
  v_master UUID;
  v_funnel UUID;
  v_agents UUID[];
  v_counter BIGINT;
  v_agent UUID;
  v_human BOOLEAN;
BEGIN
  SELECT * INTO v_row FROM agent_lead_state WHERE lead_id = p_lead;
  IF FOUND THEN RETURN v_row; END IF;
  SELECT master_id, funnel_id INTO v_master, v_funnel FROM leads WHERE id = p_lead AND NOT COALESCE(is_archived, false);
  IF v_master IS NULL OR v_funnel IS NULL THEN RETURN NULL; END IF;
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

CREATE OR REPLACE FUNCTION public.f5_agent_release(p_lead UUID, p_agent UUID DEFAULT NULL)
RETURNS public.agent_lead_state LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v public.agent_lead_state; l RECORD;
BEGIN
  SELECT id, master_id, funnel_id INTO l FROM leads WHERE id = p_lead AND master_id = f5_current_master_id();
  IF NOT FOUND THEN RAISE EXCEPTION 'Lead nao encontrado.'; END IF;
  PERFORM f5_agent_assign(p_lead);
  SELECT * INTO v FROM agent_lead_state WHERE lead_id = p_lead;
  IF v.lead_id IS NULL THEN RAISE EXCEPTION 'Este funil nao tem agente ativo.'; END IF;
  IF NOT EXISTS (SELECT 1 FROM collaborators c WHERE c.id = COALESCE(p_agent, v.agent_id) AND c.is_agent AND COALESCE(c.active, true)
                   AND c.master_id = l.master_id AND l.funnel_id = ANY (c.agent_funnel_ids)) THEN
    RAISE EXCEPTION 'Agente indisponivel para este funil.';
  END IF;
  UPDATE agent_lead_state SET agent_id = COALESCE(p_agent, agent_id), owner = 'bot', state = 'waiting', reason = 'liberado',
         task_id = NULL, cause_activity_id = NULL, taken_by = NULL, queued_at = NULL, since = now(), updated_at = now()
   WHERE lead_id = p_lead;
  SELECT * INTO v FROM agent_lead_state WHERE lead_id = p_lead;
  RETURN v;
END $$;

-- Lead mudou de funil: o vínculo só cai se o agente não atender o funil novo
CREATE OR REPLACE FUNCTION public.f5_agent_on_lead() RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_role TEXT;
BEGIN
  BEGIN
    IF TG_OP = 'INSERT' THEN
      PERFORM f5_agent_assign(NEW.id);
      RETURN NEW;
    END IF;
    IF NEW.funnel_id IS DISTINCT FROM OLD.funnel_id THEN
      -- mudou de funil: o vínculo antigo deixa de valer
      DELETE FROM agent_lead_state s USING collaborators c
       WHERE s.lead_id = NEW.id AND c.id = s.agent_id AND NOT COALESCE(NEW.funnel_id = ANY (c.agent_funnel_ids), false);
      IF FOUND THEN UPDATE agent_queue SET status = 'canceled', finished_at = now() WHERE lead_id = NEW.id AND status IN ('queued', 'active'); END IF;
      PERFORM f5_agent_assign(NEW.id);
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
