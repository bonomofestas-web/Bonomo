-- O agente resumidor já vem criado em toda conta (Master), não pode ser apagado e fica pronto para conectar (webhook).
-- Isolamento: um por master_id; nada cruza entre contas.

CREATE OR REPLACE FUNCTION public.f5_ensure_summarizer(p_master uuid) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_id uuid;
BEGIN
  IF p_master IS NULL THEN RETURN NULL; END IF;
  SELECT id INTO v_id FROM collaborators WHERE master_id = p_master AND is_agent AND agent_config->>'role' = 'summarizer' ORDER BY created_at LIMIT 1;
  IF v_id IS NOT NULL THEN RETURN v_id; END IF;
  v_id := gen_random_uuid();
  INSERT INTO collaborators (id, email, name, role, master_id, venue_ids, active, is_first_access, is_agent, agent_funnel_ids, agent_config, permissions, department)
  VALUES (v_id, 'agente-' || v_id || '@agentes.f5system.local', 'Agente Resumidor', 'comercial', p_master, '{}', true, false, true, '{}',
          jsonb_build_object('role', 'summarizer', 'system', true), '{}', 'comercial');
  RETURN v_id;
END $$;
REVOKE ALL ON FUNCTION public.f5_ensure_summarizer(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.f5_ensure_summarizer(uuid) TO service_role;

-- Não apaga e não deixa de ser resumidor (a exclusão da conta inteira continua funcionando)
CREATE OR REPLACE FUNCTION public.f5_guard_summarizer() RETURNS trigger
LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF COALESCE(OLD.agent_config->>'role', '') = 'summarizer'
       AND COALESCE(current_setting('f5.allow_summarizer_delete', true), '') <> 'on'
       AND EXISTS (SELECT 1 FROM collaborators m WHERE m.id = OLD.master_id AND lower(m.role) = 'master') THEN
      RAISE EXCEPTION 'O agente resumidor faz parte do sistema e não pode ser apagado.';
    END IF;
    RETURN OLD;
  END IF;
  IF COALESCE(OLD.agent_config->>'role', '') = 'summarizer' THEN
    NEW.is_agent := true;
    NEW.master_id := OLD.master_id;
    NEW.agent_config := COALESCE(NEW.agent_config, '{}'::jsonb) || jsonb_build_object('role', 'summarizer', 'system', true);
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_f5_guard_summarizer ON public.collaborators;
CREATE TRIGGER trg_f5_guard_summarizer BEFORE UPDATE OR DELETE ON public.collaborators FOR EACH ROW EXECUTE FUNCTION public.f5_guard_summarizer();

-- A exclusão de conta (LGPD) libera a trava só dentro da própria transação
DO $$
DECLARE d text;
BEGIN
  SELECT pg_get_functiondef('public.f5_account_purge(uuid)'::regprocedure) INTO d;
  IF d NOT LIKE '%f5.allow_summarizer_delete%' THEN
    d := regexp_replace(d, '\mBEGIN\M', E'BEGIN\n  PERFORM set_config(''f5.allow_summarizer_delete'', ''on'', true);', 'i');
    EXECUTE d;
  END IF;
END $$;

-- Toda conta já existente ganha o seu
DO $$
DECLARE m record;
BEGIN
  FOR m IN SELECT id FROM collaborators WHERE lower(role) = 'master' LOOP
    PERFORM public.f5_ensure_summarizer(m.id);
  END LOOP;
END $$;
NOTIFY pgrst, 'reload schema';
