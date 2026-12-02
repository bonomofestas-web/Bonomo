-- Operação dos bots: posse do lead (bot x humano), vínculo fixo lead -> bot, rodízio entre bots do funil e fila por bot.
-- Regras:
--  * Cada lead de funil com bot tem UM bot vinculado (agent_lead_state). O vínculo não troca sozinho.
--  * owner = 'bot' | 'human'. Humano que interage/trabalha no lead vira dono; o bot só volta por liberação (RPC).
--  * Um bot atende uma conversa por vez (agent_queue: no máximo 1 item 'active' por bot; 1 item 'queued' por lead).
--  * Navegador só LÊ (RLS por master) e age pelas RPCs f5_agent_take / f5_agent_release. Fila e atribuição: só o servidor.

CREATE TABLE IF NOT EXISTS public.agent_lead_state (
  lead_id UUID PRIMARY KEY REFERENCES public.leads(id) ON DELETE CASCADE,
  master_id UUID NOT NULL REFERENCES public.collaborators(id) ON DELETE CASCADE,
  agent_id UUID NOT NULL REFERENCES public.collaborators(id) ON DELETE CASCADE,
  owner TEXT NOT NULL DEFAULT 'bot' CHECK (owner IN ('bot', 'human')),
  state TEXT NOT NULL DEFAULT 'waiting' CHECK (state IN ('queued', 'replying', 'waiting', 'needs_human', 'human')),
  reason TEXT,
  task_id UUID,
  cause_activity_id UUID,
  last_bot_send_at TIMESTAMPTZ,
  since TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
-- queued_at: ordem na fila (mostrada no card); taken_by: quem da equipe assumiu (para o aviso na tela de quem agiu)
ALTER TABLE public.agent_lead_state ADD COLUMN IF NOT EXISTS queued_at TIMESTAMPTZ;
ALTER TABLE public.agent_lead_state ADD COLUMN IF NOT EXISTS taken_by UUID;
CREATE INDEX IF NOT EXISTS idx_agent_lead_state_master ON public.agent_lead_state (master_id);
CREATE INDEX IF NOT EXISTS idx_agent_lead_state_agent ON public.agent_lead_state (agent_id, owner);

CREATE TABLE IF NOT EXISTS public.agent_queue (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  master_id UUID NOT NULL REFERENCES public.collaborators(id) ON DELETE CASCADE,
  agent_id UUID NOT NULL REFERENCES public.collaborators(id) ON DELETE CASCADE,
  lead_id UUID NOT NULL REFERENCES public.leads(id) ON DELETE CASCADE,
  activity_id UUID,
  status TEXT NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'active', 'done', 'handoff', 'failed', 'canceled')),
  attempts INTEGER NOT NULL DEFAULT 0,
  error TEXT,
  first_message_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  available_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  started_at TIMESTAMPTZ,
  finished_at TIMESTAMPTZ
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_agent_queue_one_active ON public.agent_queue (agent_id) WHERE status = 'active';
CREATE UNIQUE INDEX IF NOT EXISTS uq_agent_queue_one_queued_per_lead ON public.agent_queue (lead_id) WHERE status = 'queued';
CREATE INDEX IF NOT EXISTS idx_agent_queue_pending ON public.agent_queue (agent_id, first_message_at) WHERE status IN ('queued', 'active');

CREATE TABLE IF NOT EXISTS public.agent_rotation (
  funnel_id UUID PRIMARY KEY REFERENCES public.commercial_funnels(id) ON DELETE CASCADE,
  counter BIGINT NOT NULL DEFAULT 0
);

ALTER TABLE public.agent_lead_state ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.agent_queue ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.agent_rotation ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.agent_lead_state, public.agent_queue, public.agent_rotation FROM anon, authenticated;
GRANT SELECT ON public.agent_lead_state, public.agent_queue TO authenticated;
DROP POLICY IF EXISTS agent_lead_state_tenant_read ON public.agent_lead_state;
CREATE POLICY agent_lead_state_tenant_read ON public.agent_lead_state FOR SELECT TO authenticated
  USING (master_id = (SELECT public.f5_current_master_id()));
DROP POLICY IF EXISTS agent_queue_tenant_read ON public.agent_queue;
CREATE POLICY agent_queue_tenant_read ON public.agent_queue FOR SELECT TO authenticated
  USING (master_id = (SELECT public.f5_current_master_id()));

-- O que conta como "um humano trabalhou no lead". Leituras, recibos de visualização e tarefas automáticas não contam.
CREATE OR REPLACE FUNCTION public.f5_is_human_activity(p_type TEXT, p_title TEXT, p_author UUID, p_meta JSONB)
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT COALESCE(p_meta->>'via', '') <> 'ai_agent'
     AND COALESCE(p_title, '') <> 'Mensagem Visualizada'
     AND (
       -- mensagem enviada direto pelo celular / WhatsApp Web
       (p_type = 'contact' AND COALESCE(p_title, '') ILIKE '%(Celular/Web)%')
       OR (
         p_author IS NOT NULL
         AND EXISTS (SELECT 1 FROM public.collaborators c WHERE c.id = p_author AND NOT COALESCE(c.is_agent, false))
         AND (
           p_type IN ('contact', 'note', 'status_change', 'deal_closed', 'validation')
           OR (p_type = 'task_created' AND COALESCE(p_title, '') NOT ILIKE '%follow-up%' AND COALESCE(p_title, '') NOT ILIKE '%confirma%')
         )
       )
     );
$$;

-- Vincula o lead a um bot do funil (rodízio equilibrado). Se já houve trabalho humano, começa com humano.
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
   WHERE master_id = v_master AND is_agent AND COALESCE(active, true) AND agent_funnel_id = v_funnel;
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

-- Na ativação de um bot: vincula os leads do funil ainda sem vínculo (até 2000 mais recentes)
CREATE OR REPLACE FUNCTION public.f5_agent_assign_funnel(p_master UUID, p_funnel UUID)
RETURNS INTEGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE r RECORD; n INTEGER := 0;
BEGIN
  FOR r IN SELECT l.id FROM leads l WHERE l.master_id = p_master AND l.funnel_id = p_funnel AND NOT COALESCE(l.is_archived, false)
             AND NOT EXISTS (SELECT 1 FROM agent_lead_state s WHERE s.lead_id = l.id)
           ORDER BY l.created_at DESC LIMIT 2000 LOOP
    PERFORM f5_agent_assign(r.id);
    n := n + 1;
  END LOOP;
  RETURN n;
END $$;
REVOKE ALL ON FUNCTION public.f5_agent_assign_funnel(UUID, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.f5_agent_assign_funnel(UUID, UUID) TO service_role;

-- Passa o lead para humano (uso interno: gatilhos e servidor)
CREATE OR REPLACE FUNCTION public.f5_agent_set_human(p_lead UUID, p_reason TEXT, p_needs BOOLEAN DEFAULT false, p_task UUID DEFAULT NULL, p_activity UUID DEFAULT NULL)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_by UUID;
BEGIN
  IF p_activity IS NOT NULL THEN SELECT author_id INTO v_by FROM lead_activities WHERE id = p_activity; END IF;
  IF v_by IS NULL AND NOT p_needs THEN v_by := f5_current_collaborator_id(); END IF; -- ação na tela; no servidor fica vazio
  UPDATE agent_lead_state SET owner = 'human', state = CASE WHEN p_needs THEN 'needs_human' ELSE 'human' END,
         reason = p_reason, task_id = p_task, cause_activity_id = p_activity, taken_by = v_by, queued_at = NULL, since = now(), updated_at = now()
   WHERE lead_id = p_lead;
  UPDATE agent_queue SET status = CASE WHEN p_needs THEN 'handoff' ELSE 'canceled' END, finished_at = now()
   WHERE lead_id = p_lead AND status IN ('queued', 'active');
END $$;

-- ── Fila (somente servidor)
CREATE OR REPLACE FUNCTION public.f5_agent_enqueue(p_lead UUID, p_activity UUID)
RETURNS BOOLEAN LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v agent_lead_state;
BEGIN
  SELECT * INTO v FROM agent_lead_state WHERE lead_id = p_lead AND owner = 'bot';
  IF NOT FOUND THEN RETURN false; END IF;
  -- Mensagens do mesmo cliente ainda não atendido juntam na mesma posição
  INSERT INTO agent_queue (master_id, agent_id, lead_id, activity_id) VALUES (v.master_id, v.agent_id, p_lead, p_activity)
  ON CONFLICT (lead_id) WHERE status = 'queued' DO UPDATE SET activity_id = EXCLUDED.activity_id;
  UPDATE agent_lead_state SET state = CASE WHEN state = 'replying' THEN state ELSE 'queued' END,
         queued_at = CASE WHEN state IN ('replying', 'queued') THEN queued_at ELSE now() END, updated_at = now() WHERE lead_id = p_lead;
  RETURN true;
END $$;

CREATE OR REPLACE FUNCTION public.f5_agent_claim(p_agent UUID)
RETURNS SETOF public.agent_queue LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_id UUID;
BEGIN
  IF EXISTS (SELECT 1 FROM agent_queue WHERE agent_id = p_agent AND status = 'active') THEN RETURN; END IF;
  SELECT id INTO v_id FROM agent_queue
   WHERE agent_id = p_agent AND status = 'queued' AND available_at <= now()
   ORDER BY first_message_at, id LIMIT 1 FOR UPDATE SKIP LOCKED;
  IF v_id IS NULL THEN RETURN; END IF;
  BEGIN
    UPDATE agent_queue SET status = 'active', started_at = now(), attempts = attempts + 1 WHERE id = v_id;
  EXCEPTION WHEN unique_violation THEN RETURN; -- outra execução pegou a vez
  END;
  UPDATE agent_lead_state SET state = 'replying', updated_at = now()
   WHERE lead_id = (SELECT lead_id FROM agent_queue WHERE id = v_id) AND owner = 'bot';
  RETURN QUERY SELECT * FROM agent_queue WHERE id = v_id;
END $$;

-- ── Ações do usuário logado
CREATE OR REPLACE FUNCTION public.f5_agent_take(p_lead UUID)
RETURNS public.agent_lead_state LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v public.agent_lead_state;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM leads WHERE id = p_lead AND master_id = f5_current_master_id()) THEN
    RAISE EXCEPTION 'Lead nao encontrado.';
  END IF;
  PERFORM f5_agent_assign(p_lead);
  PERFORM f5_agent_set_human(p_lead, 'assumido');
  SELECT * INTO v FROM agent_lead_state WHERE lead_id = p_lead;
  RETURN v;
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
                   AND c.master_id = l.master_id AND c.agent_funnel_id = l.funnel_id) THEN
    RAISE EXCEPTION 'Agente indisponivel para este funil.';
  END IF;
  UPDATE agent_lead_state SET agent_id = COALESCE(p_agent, agent_id), owner = 'bot', state = 'waiting', reason = 'liberado',
         task_id = NULL, cause_activity_id = NULL, taken_by = NULL, queued_at = NULL, since = now(), updated_at = now()
   WHERE lead_id = p_lead;
  SELECT * INTO v FROM agent_lead_state WHERE lead_id = p_lead;
  RETURN v;
END $$;

REVOKE ALL ON FUNCTION public.f5_agent_assign(UUID), public.f5_agent_set_human(UUID, TEXT, BOOLEAN, UUID, UUID),
  public.f5_agent_enqueue(UUID, UUID), public.f5_agent_claim(UUID), public.f5_agent_take(UUID), public.f5_agent_release(UUID, UUID)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.f5_agent_assign(UUID), public.f5_agent_set_human(UUID, TEXT, BOOLEAN, UUID, UUID),
  public.f5_agent_enqueue(UUID, UUID), public.f5_agent_claim(UUID) TO service_role;
GRANT EXECUTE ON FUNCTION public.f5_agent_take(UUID), public.f5_agent_release(UUID, UUID) TO authenticated, service_role;

-- ── Gatilhos (nunca bloqueiam a gravação original)
CREATE OR REPLACE FUNCTION public.f5_agent_on_activity() RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v agent_lead_state;
BEGIN
  BEGIN
    IF TG_OP = 'UPDATE' THEN
      -- eco do envio do próprio bot que o webhook gravou antes: assumido como do bot -> devolve a posse
      IF NEW.metadata->>'via' = 'ai_agent' THEN
        UPDATE agent_lead_state SET owner = 'bot', state = 'waiting', reason = NULL, cause_activity_id = NULL, updated_at = now()
         WHERE lead_id = NEW.lead_id AND cause_activity_id = NEW.id;
      END IF;
      RETURN NEW;
    END IF;
    SELECT * INTO v FROM agent_lead_state WHERE lead_id = NEW.lead_id AND owner = 'bot';
    IF NOT FOUND THEN RETURN NEW; END IF;
    IF NEW.timestamp < now() - interval '10 minutes' THEN RETURN NEW; END IF; -- importação de histórico
    IF NOT f5_is_human_activity(NEW.type, NEW.title, NEW.author_id, NEW.metadata) THEN RETURN NEW; END IF;
    IF NEW.author_id IS NULL AND v.last_bot_send_at > now() - interval '90 seconds' THEN RETURN NEW; END IF; -- eco do bot
    PERFORM f5_agent_set_human(NEW.lead_id, CASE WHEN NEW.type = 'contact' THEN 'mensagem' ELSE 'trabalho' END, false, NULL, NEW.id);
  EXCEPTION WHEN OTHERS THEN RAISE WARNING 'f5_agent_on_activity: %', SQLERRM;
  END;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_f5_agent_on_activity ON public.lead_activities;
CREATE TRIGGER trg_f5_agent_on_activity AFTER INSERT OR UPDATE OF metadata ON public.lead_activities
  FOR EACH ROW EXECUTE FUNCTION public.f5_agent_on_activity();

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
       WHERE s.lead_id = NEW.id AND c.id = s.agent_id AND c.agent_funnel_id IS DISTINCT FROM NEW.funnel_id;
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
DROP TRIGGER IF EXISTS trg_f5_agent_on_lead_insert ON public.leads;
CREATE TRIGGER trg_f5_agent_on_lead_insert AFTER INSERT ON public.leads FOR EACH ROW EXECUTE FUNCTION public.f5_agent_on_lead();
DROP TRIGGER IF EXISTS trg_f5_agent_on_lead_update ON public.leads;
CREATE TRIGGER trg_f5_agent_on_lead_update
  AFTER UPDATE OF funnel_id, stage, event_type, event_date, estimated_guests, desired_period, temperature, notes, closer_id, name ON public.leads
  FOR EACH ROW EXECUTE FUNCTION public.f5_agent_on_lead();

CREATE OR REPLACE FUNCTION public.f5_agent_on_appointment() RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  BEGIN
    IF NEW.lead_id IS NOT NULL AND COALESCE(NULLIF(current_setting('request.jwt.claims', true), '')::jsonb->>'role', '') = 'authenticated' THEN
      PERFORM f5_agent_set_human(NEW.lead_id, 'trabalho') FROM agent_lead_state WHERE lead_id = NEW.lead_id AND owner = 'bot';
    END IF;
  EXCEPTION WHEN OTHERS THEN RAISE WARNING 'f5_agent_on_appointment: %', SQLERRM;
  END;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_f5_agent_on_appointment ON public.appointments;
CREATE TRIGGER trg_f5_agent_on_appointment AFTER INSERT ON public.appointments FOR EACH ROW EXECUTE FUNCTION public.f5_agent_on_appointment();

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_publication_tables WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'agent_lead_state') THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.agent_lead_state;
  END IF;
END $$;
