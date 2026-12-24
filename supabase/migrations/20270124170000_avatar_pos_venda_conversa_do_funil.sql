-- ==============================================================================
-- F5 SYSTEM • AVATAR NO PÓS-VENDA: CONVERSA DO CLIENTE NO FUNIL
-- No pós-venda cada funil tem a sua ficha de conversa do cliente (lead com o contato do contrato, no próprio funil).
-- A automação "Ativar avatar" e o Ativar da ficha procuravam só clients.commercial_lead_id (vazio em muitos clientes)
-- e não ativavam. Agora a conversa é achada nesta ordem, sempre no mesmo Master:
--   1. ficha do contato do contrato no próprio funil; 2. no funil principal (subfunil); 3. clients.commercial_lead_id;
--   4. ficha mais recente do contato em qualquer funil de pós-venda. Idempotente.
-- ==============================================================================

CREATE OR REPLACE FUNCTION public.f5_postsale_lead(p_master uuid, p_funnel uuid, p_client text, p_contract uuid DEFAULT NULL) RETURNS uuid
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE v_contact uuid; v_parent uuid; v uuid;
BEGIN
  IF p_master IS NULL THEN RETURN NULL; END IF;
  IF p_contract IS NOT NULL THEN
    SELECT contact_id INTO v_contact FROM contracts WHERE id = p_contract AND master_id = p_master;
  END IF;
  IF v_contact IS NULL AND p_client IS NOT NULL THEN
    SELECT ct.contact_id INTO v_contact FROM contracts ct
     WHERE ct.master_id = p_master AND ct.client_id::text = p_client AND ct.contact_id IS NOT NULL
     ORDER BY (ct.approval_status IN ('approved', 'completed')) DESC, ct.created_at DESC LIMIT 1;
  END IF;
  IF v_contact IS NULL AND p_client IS NOT NULL THEN
    SELECT migrated_to_contact_id INTO v_contact FROM clients WHERE id::text = p_client AND master_id = p_master;
  END IF;
  IF v_contact IS NOT NULL AND p_funnel IS NOT NULL THEN
    SELECT id INTO v FROM leads WHERE master_id = p_master AND funnel_id = p_funnel AND contact_id = v_contact AND NOT COALESCE(is_archived, false)
     ORDER BY updated_at DESC NULLS LAST LIMIT 1;
    IF v IS NOT NULL THEN RETURN v; END IF;
    SELECT parent_funnel_id INTO v_parent FROM commercial_funnels WHERE id = p_funnel AND master_id = p_master;
    IF v_parent IS NOT NULL THEN
      SELECT id INTO v FROM leads WHERE master_id = p_master AND funnel_id = v_parent AND contact_id = v_contact AND NOT COALESCE(is_archived, false)
       ORDER BY updated_at DESC NULLS LAST LIMIT 1;
      IF v IS NOT NULL THEN RETURN v; END IF;
    END IF;
  END IF;
  IF p_client IS NOT NULL THEN
    SELECT cl.commercial_lead_id INTO v FROM clients cl JOIN leads l ON l.id = cl.commercial_lead_id AND l.master_id = p_master AND NOT COALESCE(l.is_archived, false)
     WHERE cl.id::text = p_client AND cl.master_id = p_master;
    IF v IS NOT NULL THEN RETURN v; END IF;
  END IF;
  IF v_contact IS NOT NULL THEN
    SELECT l.id INTO v FROM leads l JOIN commercial_funnels f ON f.id = l.funnel_id AND f.master_id = p_master AND f.is_post_sale
     WHERE l.master_id = p_master AND l.contact_id = v_contact AND NOT COALESCE(l.is_archived, false)
     ORDER BY l.updated_at DESC NULLS LAST LIMIT 1;
  END IF;
  RETURN v;
END $$;
REVOKE ALL ON FUNCTION public.f5_postsale_lead(uuid, uuid, text, uuid) FROM PUBLIC, anon, authenticated;

-- Gatilho do card do cliente (clients) e dos subfunis (contract_funnel_placements): etapa, funil ou chegada
CREATE OR REPLACE FUNCTION public.f5_agent_client_stage_trigger() RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_lead uuid; v_old_lead uuid; v_funnel uuid; v_old_funnel uuid; v_stage text; v_client text; v_master uuid; v_arrived timestamptz; v_contract uuid;
BEGIN
  IF TG_TABLE_NAME = 'clients' THEN
    IF TG_OP = 'UPDATE' AND NEW.stage IS NOT DISTINCT FROM OLD.stage AND NEW.funnel_id IS NOT DISTINCT FROM OLD.funnel_id THEN RETURN NEW; END IF;
    v_funnel := NEW.funnel_id::uuid; v_stage := NEW.stage; v_client := NEW.id::text; v_master := NEW.master_id; v_contract := NEW.contract_id;
    v_old_funnel := CASE WHEN TG_OP = 'UPDATE' THEN OLD.funnel_id::uuid END;
  ELSE
    IF TG_OP = 'UPDATE' AND NEW.stage_id IS NOT DISTINCT FROM OLD.stage_id AND NEW.funnel_id IS NOT DISTINCT FROM OLD.funnel_id
       AND NEW.status IS NOT DISTINCT FROM OLD.status THEN RETURN NEW; END IF;
    v_funnel := NEW.funnel_id; v_stage := CASE WHEN NEW.status = 'completed' THEN 'completed' ELSE NEW.stage_id END; v_master := NEW.master_id;
    v_contract := NEW.contract_id;
    v_old_funnel := CASE WHEN TG_OP = 'UPDATE' THEN OLD.funnel_id END;
    SELECT ct.client_id::text INTO v_client FROM contracts ct WHERE ct.id = NEW.contract_id AND ct.master_id = NEW.master_id;
  END IF;
  IF v_master IS NULL THEN RETURN NEW; END IF;
  v_arrived := CASE WHEN TG_OP = 'INSERT' OR v_old_funnel IS DISTINCT FROM v_funnel THEN now() ELSE NEW.created_at END;
  IF v_old_funnel IS NOT NULL AND v_old_funnel IS DISTINCT FROM v_funnel THEN
    v_old_lead := f5_postsale_lead(v_master, v_old_funnel, v_client, v_contract);
    IF v_old_lead IS NOT NULL THEN PERFORM f5_postsale_leave(v_old_lead, v_old_funnel, 'O cliente saiu deste funil do pós-venda e voltou para a equipe.'); END IF;
  END IF;
  IF v_funnel IS NOT NULL THEN
    v_lead := f5_postsale_lead(v_master, v_funnel, v_client, v_contract);
    IF v_lead IS NOT NULL THEN PERFORM f5_postsale_client_moved(v_lead, v_funnel, v_stage, v_client, v_master, v_arrived); END IF;
  END IF;
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'f5_agent_client_stage_trigger: %', SQLERRM;
  RETURN NEW;
END $$;

-- Clientes do funil (card direto ou subfunil), com a etapa atual e a conversa deste funil
CREATE OR REPLACE FUNCTION public.f5_postsale_clients(p_master uuid, p_funnel uuid)
RETURNS TABLE (lead_id uuid, client_id text, stage_id text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT x.lead_id, x.client_id, x.stage_id FROM (
    SELECT f5_postsale_lead(p_master, p_funnel, cl.id::text, cl.contract_id) AS lead_id, cl.id::text AS client_id, cl.stage AS stage_id
      FROM clients cl WHERE cl.master_id = p_master AND cl.funnel_id = p_funnel
    UNION
    SELECT f5_postsale_lead(p_master, p_funnel, ct.client_id::text, ct.id), ct.client_id::text, CASE WHEN p.status = 'completed' THEN 'completed' ELSE p.stage_id END
      FROM contract_funnel_placements p JOIN contracts ct ON ct.id = p.contract_id AND ct.master_id = p_master
     WHERE p.master_id = p_master AND p.funnel_id = p_funnel AND ct.client_id IS NOT NULL
  ) x WHERE x.lead_id IS NOT NULL
$$;
REVOKE ALL ON FUNCTION public.f5_postsale_clients(uuid, uuid) FROM PUBLIC, anon, authenticated;

-- Ativar ou tirar o avatar de um cliente na mão (ficha do cliente). Mesmo master; respeita quem pode interferir no funil.
CREATE OR REPLACE FUNCTION public.f5_postsale_manual(p_client text, p_funnel uuid, p_agent uuid DEFAULT NULL, p_on boolean DEFAULT true)
RETURNS public.agent_lead_state LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_master uuid; v_lead uuid; v_agent uuid; v_me text; v_stage text; v public.agent_lead_state;
BEGIN
  v_master := f5_current_master_id();
  SELECT c.lead_id, c.stage_id INTO v_lead, v_stage FROM f5_postsale_clients(v_master, p_funnel) c WHERE c.client_id = p_client LIMIT 1;
  IF v_lead IS NULL THEN
    IF NOT EXISTS (SELECT 1 FROM clients WHERE id::text = p_client AND master_id = v_master) THEN RAISE EXCEPTION 'Cliente nao encontrado.'; END IF;
    RAISE EXCEPTION 'O cliente nao esta neste funil ou nao tem conversa vinculada.';
  END IF;
  PERFORM f5_agent_assert_intervene(p_funnel);
  SELECT name INTO v_me FROM collaborators WHERE id = f5_current_collaborator_id();
  IF p_on THEN
    IF NOT f5_postsale_stage_ok((SELECT COALESCE(agent_rules, '{}'::jsonb) FROM commercial_funnels WHERE id = p_funnel AND master_id = v_master),
                                f5_postsale_stage(v_master, p_funnel, v_stage), v_stage) THEN
      RAISE EXCEPTION 'O avatar nao atua na etapa atual deste cliente. Veja as etapas do avatar na configuracao do funil.';
    END IF;
    IF lower(COALESCE((SELECT agent_rules ->> 'client_contract_only' FROM commercial_funnels WHERE id = p_funnel AND master_id = v_master), '')) = 'true'
       AND NOT f5_postsale_has_contract(v_master, p_client) THEN
      RAISE EXCEPTION 'Neste funil o avatar atende so clientes com contrato aprovado, e este cliente nao tem.';
    END IF;
    v_agent := f5_postsale_agent(v_master, p_funnel, p_agent::text);
    IF v_agent IS NULL OR (p_agent IS NOT NULL AND v_agent <> p_agent) THEN RAISE EXCEPTION 'Nenhum avatar ativo atende este funil.'; END IF;
    PERFORM f5_postsale_enter(v_lead, p_funnel, p_client, v_agent, 'now', 'pos_venda_manual', 'Ativado na ficha do cliente por ' || COALESCE(v_me, 'alguém da equipe') || '.');
  ELSE
    PERFORM f5_postsale_leave(v_lead, p_funnel, 'Desativado na ficha do cliente por ' || COALESCE(v_me, 'alguém da equipe') || '.');
  END IF;
  SELECT * INTO v FROM agent_lead_state WHERE lead_id = v_lead AND master_id = v_master;
  RETURN v;
END $$;
REVOKE ALL ON FUNCTION public.f5_postsale_manual(text, uuid, uuid, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.f5_postsale_manual(text, uuid, uuid, boolean) TO authenticated, service_role;

-- A ativação antiga (por etapa, chamada com a ficha de conversa) continua valendo
CREATE OR REPLACE FUNCTION public.f5_agent_activate_client_by_stage(p_lead uuid, p_funnel uuid, p_stage text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_master uuid; v_client text;
BEGIN
  SELECT master_id INTO v_master FROM leads WHERE id = p_lead;
  IF v_master IS NULL THEN RETURN; END IF;
  SELECT id::text INTO v_client FROM clients WHERE commercial_lead_id = p_lead AND master_id = v_master ORDER BY (funnel_id = p_funnel) DESC NULLS LAST LIMIT 1;
  PERFORM f5_postsale_client_moved(p_lead, p_funnel, p_stage, v_client, v_master, NULL);
END $$;
REVOKE ALL ON FUNCTION public.f5_agent_activate_client_by_stage(uuid, uuid, text) FROM PUBLIC, anon, authenticated;
