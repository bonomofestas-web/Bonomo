-- Blindagem dos agentes de IA no BANCO (nao so no servidor).
-- 1) Agente so existe dentro do proprio Master: funil do agente, chaves e credenciais precisam ser do mesmo master_id.
-- 2) Usuario logado (anon/authenticated) nao cria agente nem altera is_agent / agent_funnel_id / master_id / role de agente:
--    isso so o servidor (service role, via /api/mcp?action=admin) faz.
--    (A tabela collaborators tem policy permissiva; sem esta trava qualquer sessao poderia redirecionar um agente.)

CREATE OR REPLACE FUNCTION public.f5_guard_ai_agents() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  f_master UUID;
  f_post BOOLEAN;
BEGIN
  IF current_user IN ('anon', 'authenticated') THEN
    IF TG_OP = 'INSERT' AND COALESCE(NEW.is_agent, false) THEN
      RAISE EXCEPTION 'Agentes de IA so sao criados pelo servidor.';
    END IF;
    IF TG_OP = 'UPDATE' AND (COALESCE(OLD.is_agent, false) OR COALESCE(NEW.is_agent, false)) THEN
      IF NEW.is_agent IS DISTINCT FROM OLD.is_agent
         OR NEW.agent_funnel_id IS DISTINCT FROM OLD.agent_funnel_id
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
    IF NEW.agent_funnel_id IS NOT NULL THEN
      SELECT master_id, is_post_sale INTO f_master, f_post FROM public.commercial_funnels WHERE id = NEW.agent_funnel_id;
      IF f_master IS DISTINCT FROM NEW.master_id THEN
        RAISE EXCEPTION 'O funil do agente precisa ser da mesma conta (master_id).';
      END IF;
      IF (NEW.role = 'pos_venda') <> COALESCE(f_post, false) THEN
        RAISE EXCEPTION 'A area do agente precisa bater com o tipo do funil.';
      END IF;
    END IF;
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS trg_f5_guard_ai_agents ON public.collaborators;
CREATE TRIGGER trg_f5_guard_ai_agents
  BEFORE INSERT OR UPDATE ON public.collaborators
  FOR EACH ROW EXECUTE FUNCTION public.f5_guard_ai_agents();

-- Chaves e credenciais: sempre do mesmo master do agente; dono e hash nao mudam depois de criados
CREATE OR REPLACE FUNCTION public.f5_guard_agent_secrets() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  a_master UUID;
  a_is_agent BOOLEAN;
BEGIN
  SELECT master_id, is_agent INTO a_master, a_is_agent FROM public.collaborators WHERE id = NEW.collaborator_id;
  IF NOT COALESCE(a_is_agent, false) OR a_master IS DISTINCT FROM NEW.master_id THEN
    RAISE EXCEPTION 'Chave/credencial precisa pertencer a um agente do mesmo master_id.';
  END IF;
  IF TG_OP = 'UPDATE' AND (NEW.master_id IS DISTINCT FROM OLD.master_id OR NEW.collaborator_id IS DISTINCT FROM OLD.collaborator_id) THEN
    RAISE EXCEPTION 'Dono da chave/credencial nao pode ser alterado.';
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS trg_f5_guard_agent_keys ON public.collaborator_api_keys;
CREATE TRIGGER trg_f5_guard_agent_keys
  BEFORE INSERT OR UPDATE ON public.collaborator_api_keys
  FOR EACH ROW EXECUTE FUNCTION public.f5_guard_agent_secrets();

DROP TRIGGER IF EXISTS trg_f5_guard_agent_credentials ON public.agent_ai_credentials;
CREATE TRIGGER trg_f5_guard_agent_credentials
  BEFORE INSERT OR UPDATE ON public.agent_ai_credentials
  FOR EACH ROW EXECUTE FUNCTION public.f5_guard_agent_secrets();
