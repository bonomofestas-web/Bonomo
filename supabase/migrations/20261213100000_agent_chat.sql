-- Chat da gestao com cada agente de IA (uma conversa por agente, compartilhada entre Master/Gerencia/Diretoria).
-- Navegador so LE; quem grava e o servidor. Idempotente.

CREATE TABLE IF NOT EXISTS public.agent_chat_messages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  master_id UUID NOT NULL REFERENCES public.collaborators(id) ON DELETE CASCADE,
  agent_id UUID NOT NULL REFERENCES public.collaborators(id) ON DELETE CASCADE,
  author TEXT NOT NULL CHECK (author IN ('user', 'agent', 'system')),
  author_id UUID,
  author_name TEXT,
  text TEXT NOT NULL,
  options JSONB,
  campaign_id UUID REFERENCES public.followup_campaigns(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_agent_chat ON public.agent_chat_messages (master_id, agent_id, created_at DESC);

CREATE OR REPLACE FUNCTION public.f5_is_account_manager() RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1 FROM collaborators c
     WHERE c.id = public.f5_current_collaborator_id() AND NOT COALESCE(c.is_agent, false) AND COALESCE(c.active, true)
       AND (c.role IN ('master', 'diretor', 'admin', 'gerencia') OR COALESCE(c.is_dev, false)
            OR to_jsonb(c.permissions)::text LIKE '%"jobrole:diretoria:%')
  )
$$;
REVOKE ALL ON FUNCTION public.f5_is_account_manager() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.f5_is_account_manager() TO authenticated;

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
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_f5_guard_agent_chat ON public.agent_chat_messages;
CREATE TRIGGER trg_f5_guard_agent_chat BEFORE INSERT OR UPDATE OF master_id, agent_id, campaign_id ON public.agent_chat_messages
  FOR EACH ROW EXECUTE FUNCTION public.f5_guard_agent_chat();

ALTER TABLE public.agent_chat_messages ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.agent_chat_messages FROM anon, authenticated;
GRANT SELECT ON public.agent_chat_messages TO authenticated;
DROP POLICY IF EXISTS agent_chat_manager_read ON public.agent_chat_messages;
CREATE POLICY agent_chat_manager_read ON public.agent_chat_messages FOR SELECT TO authenticated
  USING (master_id = (SELECT public.f5_current_master_id()) AND (SELECT public.f5_is_account_manager()));

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_publication_tables WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'agent_chat_messages') THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.agent_chat_messages;
  END IF;
END $$;

NOTIFY pgrst, 'reload schema';
