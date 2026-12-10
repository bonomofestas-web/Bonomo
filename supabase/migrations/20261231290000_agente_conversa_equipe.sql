-- A Diretoria libera, por pessoa, a conversa com um agente na Central de Equipe: 'chat' (conversa) ou 'train' (conversa e treino).
-- A tabela so e gravada pelo servidor. Idempotente.

CREATE TABLE IF NOT EXISTS public.agent_chat_access (
  agent_id   uuid NOT NULL REFERENCES public.collaborators(id) ON DELETE CASCADE,
  user_id    uuid NOT NULL REFERENCES public.collaborators(id) ON DELETE CASCADE,
  master_id  uuid NOT NULL REFERENCES public.collaborators(id) ON DELETE CASCADE,
  level      text NOT NULL CHECK (level IN ('chat', 'train')),
  created_by uuid REFERENCES public.collaborators(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (agent_id, user_id)
);
CREATE INDEX IF NOT EXISTS idx_agent_chat_access_user ON public.agent_chat_access (master_id, user_id);

CREATE OR REPLACE FUNCTION public.f5_guard_agent_chat_access() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM collaborators c WHERE c.id = NEW.agent_id AND c.master_id = NEW.master_id AND c.is_agent) THEN
    RAISE EXCEPTION 'O agente precisa ser da mesma conta.';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM collaborators c WHERE c.id = NEW.user_id AND COALESCE(c.master_id, c.id) = NEW.master_id AND NOT COALESCE(c.is_agent, false)) THEN
    RAISE EXCEPTION 'Pessoa de outra conta.';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_f5_guard_agent_chat_access ON public.agent_chat_access;
CREATE TRIGGER trg_f5_guard_agent_chat_access BEFORE INSERT OR UPDATE ON public.agent_chat_access
  FOR EACH ROW EXECUTE FUNCTION public.f5_guard_agent_chat_access();

ALTER TABLE public.agent_chat_access ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.agent_chat_access FROM anon, authenticated;
GRANT SELECT ON public.agent_chat_access TO authenticated;
GRANT ALL ON public.agent_chat_access TO service_role;
DROP POLICY IF EXISTS agent_chat_access_read ON public.agent_chat_access;
CREATE POLICY agent_chat_access_read ON public.agent_chat_access FOR SELECT TO authenticated
  USING (master_id = (SELECT public.f5_current_master_id())
         AND (user_id = (SELECT public.f5_current_collaborator_id()) OR (SELECT public.f5_is_director())));

CREATE OR REPLACE FUNCTION public.f5_agent_chat_level(p_agent uuid) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT a.level FROM agent_chat_access a
   WHERE a.agent_id = p_agent AND a.user_id = public.f5_current_collaborator_id() AND a.master_id = public.f5_current_master_id()
$$;
REVOKE ALL ON FUNCTION public.f5_agent_chat_level(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.f5_agent_chat_level(uuid) TO authenticated;

-- cada um le so a propria conversa: aviso, Diretoria ou quem foi liberado para o agente
DROP POLICY IF EXISTS agent_chat_own_read ON public.agent_chat_messages;
CREATE POLICY agent_chat_own_read ON public.agent_chat_messages FOR SELECT TO authenticated
  USING (master_id = (SELECT public.f5_current_master_id())
         AND thread_user_id = (SELECT public.f5_current_collaborator_id())
         AND (kind = 'notice' OR (SELECT public.f5_is_director()) OR public.f5_agent_chat_level(agent_id) IS NOT NULL));

DROP POLICY IF EXISTS agent_chat_sessions_director_read ON public.agent_chat_sessions;
CREATE POLICY agent_chat_sessions_director_read ON public.agent_chat_sessions FOR SELECT TO authenticated
  USING (master_id = (SELECT public.f5_current_master_id())
         AND ((SELECT public.f5_is_director()) OR public.f5_agent_chat_level(agent_id) IS NOT NULL));

-- memoria do agente: Diretoria ou quem treina
DROP POLICY IF EXISTS agent_knowledge_director_read ON public.agent_knowledge;
CREATE POLICY agent_knowledge_director_read ON public.agent_knowledge FOR SELECT TO authenticated
  USING (master_id = (SELECT public.f5_current_master_id())
         AND ((SELECT public.f5_is_director()) OR public.f5_agent_chat_level(agent_id) = 'train'));

NOTIFY pgrst, 'reload schema';
