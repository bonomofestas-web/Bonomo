-- v3.11.0: chat individual com o agente, avisos, SDR por agente e modo treino. Idempotente.
BEGIN;

-- Parte: 20261214100000_agent_chat_sessions_and_sdr
-- Chat individual com o agente (uma pessoa por vez), avisos do agente para colaboradores e SDR vinculada por agente no rodizio.
-- Idempotente. Navegador so le; quem grava o chat e o servidor.

-- Diretoria/Master (mesma regra do servidor)
CREATE OR REPLACE FUNCTION public.f5_is_director() RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1 FROM collaborators c
     WHERE c.id = public.f5_current_collaborator_id() AND NOT COALESCE(c.is_agent, false) AND COALESCE(c.active, true)
       AND (c.role IN ('master', 'diretor', 'diretoria') OR COALESCE(c.is_dev, false)
            OR to_jsonb(c.permissions)::text LIKE '%"jobrole:diretoria:%')
  )
$$;
REVOKE ALL ON FUNCTION public.f5_is_director() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.f5_is_director() TO authenticated;

ALTER TABLE public.agent_chat_messages
  ADD COLUMN IF NOT EXISTS thread_user_id UUID REFERENCES public.collaborators(id) ON DELETE CASCADE,
  ADD COLUMN IF NOT EXISTS kind TEXT NOT NULL DEFAULT 'chat' CHECK (kind IN ('chat', 'notice')),
  ADD COLUMN IF NOT EXISTS lead_id UUID REFERENCES public.leads(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS session_id UUID,
  ADD COLUMN IF NOT EXISTS read_at TIMESTAMPTZ;
CREATE INDEX IF NOT EXISTS idx_agent_chat_thread ON public.agent_chat_messages (master_id, thread_user_id, agent_id, created_at DESC);

-- conversa antiga (compartilhada) passa para quem escreveu por ultimo com o agente
UPDATE public.agent_chat_messages m SET thread_user_id = (
  SELECT u.author_id FROM public.agent_chat_messages u
   WHERE u.agent_id = m.agent_id AND u.master_id = m.master_id AND u.author = 'user'
     AND EXISTS (SELECT 1 FROM public.collaborators c WHERE c.id = u.author_id)
   ORDER BY u.created_at DESC LIMIT 1)
 WHERE m.thread_user_id IS NULL;

CREATE OR REPLACE FUNCTION public.f5_guard_agent_chat() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM collaborators c WHERE c.id = NEW.agent_id AND c.master_id = NEW.master_id AND c.is_agent) THEN
    RAISE EXCEPTION 'O agente da conversa precisa ser da mesma conta.';
  END IF;
  IF NEW.campaign_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM followup_campaigns f WHERE f.id = NEW.campaign_id AND f.master_id = NEW.master_id AND f.agent_id = NEW.agent_id
  ) THEN
    RAISE EXCEPTION 'Campanha de outra conta ou de outro agente.';
  END IF;
  IF NEW.thread_user_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM collaborators c WHERE c.id = NEW.thread_user_id AND COALESCE(c.master_id, c.id) = NEW.master_id AND NOT COALESCE(c.is_agent, false)
  ) THEN
    RAISE EXCEPTION 'Pessoa de outra conta.';
  END IF;
  IF NEW.lead_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM leads l WHERE l.id = NEW.lead_id AND l.master_id = NEW.master_id) THEN
    RAISE EXCEPTION 'Lead de outra conta.';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_f5_guard_agent_chat ON public.agent_chat_messages;
CREATE TRIGGER trg_f5_guard_agent_chat BEFORE INSERT OR UPDATE OF master_id, agent_id, campaign_id, thread_user_id, lead_id ON public.agent_chat_messages
  FOR EACH ROW EXECUTE FUNCTION public.f5_guard_agent_chat();

-- cada um le so a propria conversa; quem nao e Diretoria/Master so ve os avisos que recebeu
DROP POLICY IF EXISTS agent_chat_manager_read ON public.agent_chat_messages;
DROP POLICY IF EXISTS agent_chat_own_read ON public.agent_chat_messages;
CREATE POLICY agent_chat_own_read ON public.agent_chat_messages FOR SELECT TO authenticated
  USING (master_id = (SELECT public.f5_current_master_id())
         AND thread_user_id = (SELECT public.f5_current_collaborator_id())
         AND (kind = 'notice' OR (SELECT public.f5_is_director())));

CREATE OR REPLACE FUNCTION public.f5_agent_chat_mark_read(p_agent UUID) RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  UPDATE agent_chat_messages SET read_at = now()
   WHERE agent_id = p_agent AND thread_user_id = public.f5_current_collaborator_id()
     AND master_id = public.f5_current_master_id() AND author <> 'user' AND read_at IS NULL
$$;
REVOKE ALL ON FUNCTION public.f5_agent_chat_mark_read(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.f5_agent_chat_mark_read(UUID) TO authenticated;

-- Sessao: uma pessoa por agente; libera ao encerrar ou apos 10 minutos sem atividade
CREATE TABLE IF NOT EXISTS public.agent_chat_sessions (
  agent_id UUID PRIMARY KEY REFERENCES public.collaborators(id) ON DELETE CASCADE,
  master_id UUID NOT NULL REFERENCES public.collaborators(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.collaborators(id) ON DELETE CASCADE,
  user_name TEXT NOT NULL,
  session_id UUID NOT NULL DEFAULT gen_random_uuid(),
  mode TEXT NOT NULL DEFAULT 'chat' CHECK (mode IN ('chat', 'plan')),
  last_activity_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE public.agent_chat_sessions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.agent_chat_sessions FROM anon, authenticated;
GRANT SELECT ON public.agent_chat_sessions TO authenticated;
DROP POLICY IF EXISTS agent_chat_sessions_director_read ON public.agent_chat_sessions;
CREATE POLICY agent_chat_sessions_director_read ON public.agent_chat_sessions FOR SELECT TO authenticated
  USING (master_id = (SELECT public.f5_current_master_id()) AND (SELECT public.f5_is_director()));

CREATE OR REPLACE FUNCTION public.f5_agent_chat_claim(p_master UUID, p_agent UUID, p_user UUID, p_name TEXT)
RETURNS public.agent_chat_sessions LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v public.agent_chat_sessions;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM collaborators WHERE id = p_agent AND master_id = p_master AND is_agent)
     OR NOT EXISTS (SELECT 1 FROM collaborators WHERE id = p_user AND COALESCE(master_id, id) = p_master) THEN
    RAISE EXCEPTION 'Agente ou pessoa de outra conta.';
  END IF;
  INSERT INTO agent_chat_sessions AS s (agent_id, master_id, user_id, user_name)
  VALUES (p_agent, p_master, p_user, p_name)
  ON CONFLICT (agent_id) DO UPDATE SET
    user_id = excluded.user_id, user_name = excluded.user_name, last_activity_at = now(),
    session_id = CASE WHEN s.user_id = excluded.user_id AND s.last_activity_at > now() - interval '10 minutes' THEN s.session_id ELSE gen_random_uuid() END,
    mode = CASE WHEN s.user_id = excluded.user_id AND s.last_activity_at > now() - interval '10 minutes' THEN s.mode ELSE 'chat' END
    WHERE s.master_id = p_master AND (s.user_id = excluded.user_id OR s.last_activity_at <= now() - interval '10 minutes');
  SELECT * INTO v FROM agent_chat_sessions WHERE agent_id = p_agent AND master_id = p_master;
  RETURN v;
END $$;
REVOKE ALL ON FUNCTION public.f5_agent_chat_claim(UUID, UUID, UUID, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.f5_agent_chat_claim(UUID, UUID, UUID, TEXT) TO service_role;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_publication_tables WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'agent_chat_sessions') THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.agent_chat_sessions;
  END IF;
END $$;

-- ---------------------------------------------------------------------------
-- Rodizio: venue_distribution_config -> <venue> -> agentOwners = { agente: SDR }
-- aiOwnerIds (revezamento antigo) continua valendo para agente sem SDR propria.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.f5_agent_owner(p_funnel uuid, p_venue uuid, p_agent uuid, p_master uuid) RETURNS uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT p.id FROM commercial_funnels f
    JOIN collaborators p ON p.id::text = f.venue_distribution_config -> (p_venue::text) -> 'agentOwners' ->> (p_agent::text)
   WHERE f.id = p_funnel AND f.master_id = p_master
     AND COALESCE(p.master_id, p.id) = p_master AND COALESCE(p.active, true) AND NOT COALESCE(p.is_agent, false)
$$;
REVOKE ALL ON FUNCTION public.f5_agent_owner(uuid, uuid, uuid, uuid) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.f5_attendance_decide(p_lead uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  l record; v_cfg jsonb; v_slot text; v_agent uuid; v_sdr record; v_owner uuid;
  v_pos bigint; v_owner_pos bigint; v_queue text[]; v_owners text[];
BEGIN
  SELECT id, master_id, funnel_id, venue_id, source_id INTO l FROM leads WHERE id = p_lead;
  IF NOT public.f5_has_wheel(l.funnel_id, l.venue_id) THEN RETURN; END IF;

  -- cadastro manual (sem origem): quem cadastrou conduz; nao consome a vez de ninguem
  IF l.source_id IS NULL THEN
    INSERT INTO lead_attendance (lead_id, funnel_id, master_id, starter) VALUES (l.id, l.funnel_id, l.master_id, 'human')
    ON CONFLICT (lead_id, funnel_id) DO NOTHING;
    RETURN;
  END IF;

  SELECT venue_distribution_config -> (l.venue_id::text) INTO v_cfg FROM commercial_funnels WHERE id = l.funnel_id AND master_id = l.master_id;

  SELECT array_agg(x.id ORDER BY x.ord) INTO v_queue
    FROM jsonb_array_elements_text(v_cfg -> 'queue') WITH ORDINALITY x(id, ord)
    JOIN collaborators p ON p.id::text = x.id AND COALESCE(p.active, true) AND COALESCE(p.master_id, p.id) = l.master_id
                        AND (NOT COALESCE(p.is_agent, false) OR l.funnel_id = ANY (p.agent_funnel_ids));
  IF v_queue IS NULL THEN RETURN; END IF;

  SELECT array_agg(x.id ORDER BY x.ord) INTO v_owners
    FROM jsonb_array_elements_text(CASE WHEN jsonb_typeof(v_cfg -> 'aiOwnerIds') = 'array' THEN v_cfg -> 'aiOwnerIds' ELSE '[]'::jsonb END)
         WITH ORDINALITY x(id, ord)
    JOIN collaborators p ON p.id::text = x.id AND COALESCE(p.active, true) AND NOT COALESCE(p.is_agent, false)
                        AND COALESCE(p.master_id, p.id) = l.master_id;

  -- agente nao atua sem apoio humano: sem SDR, a vez dele e pulada
  SELECT array_agg(x.id ORDER BY x.ord) INTO v_queue
    FROM unnest(v_queue) WITH ORDINALITY x(id, ord)
    JOIN collaborators p ON p.id::text = x.id
   WHERE NOT COALESCE(p.is_agent, false) OR v_owners IS NOT NULL
      OR f5_agent_owner(l.funnel_id, l.venue_id, p.id, l.master_id) IS NOT NULL;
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
    IF v_owner IS NULL THEN
      UPDATE funnel_attendance_config SET sdr_agent_counter = sdr_agent_counter + 1
       WHERE funnel_id = l.funnel_id AND venue_id = l.venue_id RETURNING sdr_agent_counter INTO v_owner_pos;
      v_owner := v_owners[1 + ((v_owner_pos - 1) % cardinality(v_owners))::int]::uuid;
    END IF;
    SELECT id, name INTO v_sdr FROM collaborators WHERE id = v_owner;
  END IF;

  UPDATE leads SET sdr_id = v_sdr.id, sdr_name = v_sdr.name, assigned_to = v_sdr.name WHERE id = l.id;
END $$;
REVOKE ALL ON FUNCTION public.f5_attendance_decide(uuid) FROM PUBLIC, anon, authenticated;

-- Lead entregue ao agente fora do rodizio (movido, devolvido): a SDR dele assume
CREATE OR REPLACE FUNCTION public.f5_agent_state_owner() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE l record; v_owner uuid;
BEGIN
  BEGIN
    IF NEW.owner <> 'bot' THEN RETURN NEW; END IF;
    SELECT id, funnel_id, venue_id, sdr_id INTO l FROM leads WHERE id = NEW.lead_id AND master_id = NEW.master_id;
    IF l.id IS NULL OR (l.sdr_id IS NOT NULL AND NEW.reason IS DISTINCT FROM 'movido') THEN RETURN NEW; END IF;
    v_owner := f5_agent_owner(l.funnel_id, l.venue_id, NEW.agent_id, NEW.master_id);
    IF v_owner IS NOT NULL THEN
      UPDATE leads SET sdr_id = c.id, sdr_name = c.name, assigned_to = c.name FROM collaborators c WHERE leads.id = l.id AND c.id = v_owner;
    END IF;
  EXCEPTION WHEN OTHERS THEN RAISE WARNING 'f5_agent_state_owner: %', SQLERRM;
  END;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_f5_agent_state_owner ON public.agent_lead_state;
CREATE TRIGGER trg_f5_agent_state_owner AFTER INSERT ON public.agent_lead_state
  FOR EACH ROW EXECUTE FUNCTION public.f5_agent_state_owner();

NOTIFY pgrst, 'reload schema';

-- Parte: 20261214110000_agent_training
-- Modo treino: memoria do agente e anexos no chat. Idempotente. Navegador so le; quem grava e o servidor.

ALTER TABLE public.agent_chat_messages ADD COLUMN IF NOT EXISTS attachments JSONB NOT NULL DEFAULT '[]'::jsonb;

ALTER TABLE public.agent_chat_sessions DROP CONSTRAINT IF EXISTS agent_chat_sessions_mode_check;
ALTER TABLE public.agent_chat_sessions ADD CONSTRAINT agent_chat_sessions_mode_check CHECK (mode IN ('chat', 'plan', 'train'));

CREATE TABLE IF NOT EXISTS public.agent_knowledge (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  master_id UUID NOT NULL REFERENCES public.collaborators(id) ON DELETE CASCADE,
  agent_id UUID NOT NULL REFERENCES public.collaborators(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  content TEXT NOT NULL,
  attachments JSONB NOT NULL DEFAULT '[]'::jsonb,
  taught_by_name TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_agent_knowledge ON public.agent_knowledge (master_id, agent_id, updated_at DESC);

CREATE OR REPLACE FUNCTION public.f5_guard_agent_knowledge() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM collaborators c WHERE c.id = NEW.agent_id AND c.master_id = NEW.master_id AND c.is_agent) THEN
    RAISE EXCEPTION 'A memoria precisa ser de um agente da mesma conta.';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_f5_guard_agent_knowledge ON public.agent_knowledge;
CREATE TRIGGER trg_f5_guard_agent_knowledge BEFORE INSERT OR UPDATE OF master_id, agent_id ON public.agent_knowledge
  FOR EACH ROW EXECUTE FUNCTION public.f5_guard_agent_knowledge();

ALTER TABLE public.agent_knowledge ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.agent_knowledge FROM anon, authenticated;
GRANT SELECT ON public.agent_knowledge TO authenticated;
DROP POLICY IF EXISTS agent_knowledge_director_read ON public.agent_knowledge;
CREATE POLICY agent_knowledge_director_read ON public.agent_knowledge FOR SELECT TO authenticated
  USING (master_id = (SELECT public.f5_current_master_id()) AND (SELECT public.f5_is_director()));

NOTIFY pgrst, 'reload schema';

COMMIT;
