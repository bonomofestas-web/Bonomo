-- ==============================================================================
-- F5 SYSTEM • REGRAS DO AVATAR NO FUNIL DE PÓS-VENDA
-- No pós-venda o card é do cliente e a conversa fica no lead dele (clients.commercial_lead_id).
-- Vincular o avatar ao funil NÃO o coloca em cliente nenhum: o funil diz como ele trabalha (commercial_funnels.agent_rules):
--   client_scope    'manual' (padrão: só quando alguém ativa no cliente ou pela automação "Ativar avatar" da etapa)
--                   | 'new' (clientes que chegarem ao funil depois de client_since) | 'all' (todos os clientes do funil)
--   takeover_stages etapas em que o avatar atua (sem a lista: todas as abertas). Fora delas o cliente volta para a equipe.
--   client_entry    'now' (assume na hora, padrão) | 'standby' (de prontidão; assume se a conversa parar)
--   client_agent_id avatar escolhido (padrão: o primeiro do funil)
--   client_contract_only true = só clientes com contrato aprovado (sem contrato o avatar não entra, nem na mão)
--   standby_minutes cliente escreveu e a equipe não respondeu em N min: o avatar assume
--   handoff_targets/handoff_default/handoff_person_id ajuda humana (client_owner = responsável do cliente, person)
--   proactive_send_from/until horário de mensagem por iniciativa própria
-- agent_lead_state.postsale_funnel_id marca que o avatar atua no cliente por este funil: o motor usa as regras dele.
-- O vínculo automático do comercial (Standby em toda conversa aberta) deixa de valer para funis de pós-venda.
-- Tudo escopado pelo master do lead/funil. Idempotente.
-- ==============================================================================

ALTER TABLE public.agent_lead_state
  ADD COLUMN IF NOT EXISTS postsale_funnel_id UUID,
  ADD COLUMN IF NOT EXISTS postsale_client_id TEXT;
CREATE INDEX IF NOT EXISTS idx_agent_lead_state_postsale ON public.agent_lead_state (postsale_funnel_id) WHERE postsale_funnel_id IS NOT NULL;

-- Avatar que atende o funil de pós-venda: o escolhido nas regras ou o primeiro do funil (ou do funil principal, no subfunil)
CREATE OR REPLACE FUNCTION public.f5_postsale_agent(p_master uuid, p_funnel uuid, p_pick text DEFAULT NULL) RETURNS uuid
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE f RECORD; v uuid;
BEGIN
  SELECT id, parent_funnel_id, agent_rules INTO f FROM commercial_funnels WHERE id = p_funnel AND master_id = p_master;
  IF f.id IS NULL THEN RETURN NULL; END IF;
  p_pick := COALESCE(NULLIF(p_pick, ''), f.agent_rules ->> 'client_agent_id');
  IF p_pick IS NOT NULL THEN
    v := COALESCE(f5_agent_serves(p_pick, p_master, p_funnel), CASE WHEN f.parent_funnel_id IS NOT NULL THEN f5_agent_serves(p_pick, p_master, f.parent_funnel_id) END);
    IF v IS NOT NULL THEN RETURN v; END IF;
  END IF;
  SELECT id INTO v FROM collaborators WHERE master_id = p_master AND is_agent AND COALESCE(active, true) AND p_funnel = ANY (agent_funnel_ids) ORDER BY created_at, id LIMIT 1;
  IF v IS NULL AND f.parent_funnel_id IS NOT NULL THEN
    SELECT id INTO v FROM collaborators WHERE master_id = p_master AND is_agent AND COALESCE(active, true) AND f.parent_funnel_id = ANY (agent_funnel_ids) ORDER BY created_at, id LIMIT 1;
  END IF;
  RETURN v;
END $$;
REVOKE ALL ON FUNCTION public.f5_postsale_agent(uuid, uuid, text) FROM PUBLIC, anon, authenticated;

-- Etapa (do funil ou do principal, no subfunil)
CREATE OR REPLACE FUNCTION public.f5_postsale_stage(p_master uuid, p_funnel uuid, p_stage text) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT COALESCE(
    (SELECT s FROM commercial_funnels f, jsonb_array_elements(CASE WHEN jsonb_typeof(f.stages) = 'array' THEN f.stages ELSE '[]'::jsonb END) s
      WHERE f.id = p_funnel AND f.master_id = p_master AND s ->> 'id' = p_stage LIMIT 1),
    (SELECT s FROM commercial_funnels f JOIN commercial_funnels pf ON pf.id = f.parent_funnel_id AND pf.master_id = p_master,
            jsonb_array_elements(CASE WHEN jsonb_typeof(pf.stages) = 'array' THEN pf.stages ELSE '[]'::jsonb END) s
      WHERE f.id = p_funnel AND f.master_id = p_master AND s ->> 'id' = p_stage LIMIT 1))
$$;
REVOKE ALL ON FUNCTION public.f5_postsale_stage(uuid, uuid, text) FROM PUBLIC, anon, authenticated;

-- Cliente com contrato aprovado (regra "só clientes com contrato" do funil)
CREATE OR REPLACE FUNCTION public.f5_postsale_has_contract(p_master uuid, p_client text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM contracts ct WHERE ct.master_id = p_master AND ct.client_id::text = p_client
                    AND ct.approval_status IN ('approved', 'completed'))
$$;
REVOKE ALL ON FUNCTION public.f5_postsale_has_contract(uuid, text) FROM PUBLIC, anon, authenticated;

-- Avatar entra no cliente. p_mode: 'now' assume | 'standby' de prontidão. p_notify: grava histórico e avisa o avatar.
CREATE OR REPLACE FUNCTION public.f5_postsale_enter(p_lead uuid, p_funnel uuid, p_client text, p_agent uuid, p_mode text, p_reason text, p_text text, p_notify boolean DEFAULT true)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE l RECORD; v agent_lead_state; v_name text; v_bot boolean := COALESCE(p_mode, 'now') <> 'standby';
BEGIN
  SELECT id, master_id, funnel_id INTO l FROM leads WHERE id = p_lead AND NOT COALESCE(is_archived, false);
  IF l.id IS NULL OR l.master_id IS NULL OR p_agent IS NULL THEN RETURN false; END IF;
  IF NOT EXISTS (SELECT 1 FROM collaborators WHERE id = p_agent AND master_id = l.master_id AND is_agent) THEN RETURN false; END IF;
  IF NOT EXISTS (SELECT 1 FROM commercial_funnels WHERE id = p_funnel AND master_id = l.master_id) THEN RETURN false; END IF;
  -- funil que atende só clientes com contrato: cliente sem contrato aprovado fica com a equipe
  IF lower(COALESCE((SELECT agent_rules ->> 'client_contract_only' FROM commercial_funnels WHERE id = p_funnel AND master_id = l.master_id), '')) = 'true'
     AND (p_client IS NULL OR NOT f5_postsale_has_contract(l.master_id, p_client)) THEN RETURN false; END IF;
  SELECT * INTO v FROM agent_lead_state WHERE lead_id = l.id;
  IF NOT FOUND THEN
    INSERT INTO agent_lead_state (lead_id, master_id, agent_id, owner, state, reason)
    VALUES (l.id, l.master_id, p_agent, 'human', 'standby', p_reason) ON CONFLICT (lead_id) DO NOTHING;
    SELECT * INTO v FROM agent_lead_state WHERE lead_id = l.id;
  END IF;
  IF v.lead_id IS NULL OR v.master_id <> l.master_id THEN RETURN false; END IF;
  -- já está assim neste funil: nada a fazer
  IF v.postsale_funnel_id IS NOT DISTINCT FROM p_funnel AND v.agent_id IS NOT DISTINCT FROM p_agent
     AND ((v_bot AND v.owner = 'bot') OR (NOT v_bot AND v.owner = 'human' AND v.state = 'standby')) THEN RETURN false; END IF;

  UPDATE agent_lead_state SET agent_id = p_agent, guest_funnel_id = CASE WHEN f5_agent_serves(p_agent::text, l.master_id, l.funnel_id) IS NULL THEN l.funnel_id END, postsale_funnel_id = p_funnel, postsale_client_id = p_client,
         owner = CASE WHEN v_bot THEN 'bot' ELSE 'human' END, state = CASE WHEN v_bot THEN 'waiting' ELSE 'standby' END, reason = p_reason,
         taken_by = NULL, queued_at = NULL, takeover_due_at = NULL, followup_due_at = NULL, followup_until = NULL, followup_guard_until = NULL,
         baton_due_at = NULL, idle_check_at = now(), since = now(), updated_at = now()
   WHERE lead_id = l.id;

  IF p_notify THEN
    SELECT name INTO v_name FROM collaborators WHERE id = p_agent;
    INSERT INTO lead_activities (id, lead_id, master_id, type, title, text, author_id, author_name, timestamp, metadata)
    VALUES (gen_random_uuid(), l.id, l.master_id, 'note',
            CASE WHEN v_bot THEN 'Avatar de IA ativado no pós-venda' ELSE 'Avatar de IA de prontidão no pós-venda' END,
            COALESCE(p_text, '') || CASE WHEN v_bot THEN ' O avatar ' || COALESCE(v_name, 'de IA') || ' assumiu o atendimento, junto do responsável humano.'
                                         ELSE ' O avatar ' || COALESCE(v_name, 'de IA') || ' fica de prontidão e assume se a conversa parar sem resposta da equipe.' END,
            p_agent, COALESCE(v_name, 'Agente de IA'), now(),
            jsonb_build_object('via', 'ai_agent', 'post_sale_funnel', p_funnel, 'client_id', p_client, 'mode', CASE WHEN v_bot THEN 'now' ELSE 'standby' END));
    IF v_bot THEN PERFORM f5_agent_enqueue_event(l.id, 'activated'); END IF;
  END IF;
  RETURN true;
EXCEPTION WHEN OTHERS THEN RAISE WARNING 'f5_postsale_enter: %', SQLERRM; RETURN false;
END $$;
REVOKE ALL ON FUNCTION public.f5_postsale_enter(uuid, uuid, text, uuid, text, text, text, boolean) FROM PUBLIC, anon, authenticated;

-- Avatar sai do cliente (só se estava por este funil): volta para a equipe
CREATE OR REPLACE FUNCTION public.f5_postsale_leave(p_lead uuid, p_funnel uuid, p_text text, p_notify boolean DEFAULT true)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v agent_lead_state; v_name text;
BEGIN
  SELECT * INTO v FROM agent_lead_state WHERE lead_id = p_lead;
  IF v.lead_id IS NULL OR v.postsale_funnel_id IS DISTINCT FROM p_funnel THEN RETURN false; END IF;
  UPDATE agent_lead_state SET owner = 'human', state = 'human', reason = 'pos_venda_saiu', guest_funnel_id = NULL, postsale_funnel_id = NULL, postsale_client_id = NULL,
         takeover_due_at = NULL, queued_at = NULL, followup_due_at = NULL, updated_at = now()
   WHERE lead_id = p_lead;
  UPDATE agent_queue SET status = 'canceled', finished_at = now() WHERE lead_id = p_lead AND master_id = v.master_id AND status = 'queued';
  IF p_notify THEN
    SELECT name INTO v_name FROM collaborators WHERE id = v.agent_id;
    INSERT INTO lead_activities (id, lead_id, master_id, type, title, text, author_id, author_name, timestamp, metadata)
    VALUES (gen_random_uuid(), p_lead, v.master_id, 'note', 'Avatar de IA saiu do atendimento do pós-venda', p_text,
            v.agent_id, COALESCE(v_name, 'Agente de IA'), now(), jsonb_build_object('via', 'ai_agent', 'post_sale_funnel', p_funnel));
  END IF;
  RETURN true;
EXCEPTION WHEN OTHERS THEN RAISE WARNING 'f5_postsale_leave: %', SQLERRM; RETURN false;
END $$;
REVOKE ALL ON FUNCTION public.f5_postsale_leave(uuid, uuid, text, boolean) FROM PUBLIC, anon, authenticated;

-- Etapa em que o avatar atua no funil (aberta e, com a lista, marcada)
CREATE OR REPLACE FUNCTION public.f5_postsale_stage_ok(p_rules jsonb, p_stage_def jsonb, p_stage text) RETURNS boolean
LANGUAGE sql IMMUTABLE AS $$
  SELECT p_stage_def IS NOT NULL
     AND NOT (COALESCE((p_stage_def ->> 'isWon')::boolean, false) OR COALESCE((p_stage_def ->> 'isLoss')::boolean, false) OR p_stage IN ('lost', 'completed'))
     AND (jsonb_typeof(p_rules -> 'takeover_stages') IS DISTINCT FROM 'array' OR (p_rules -> 'takeover_stages') ? p_stage)
$$;

CREATE OR REPLACE FUNCTION public.f5_postsale_scope(p_rules jsonb) RETURNS text
LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE COALESCE(p_rules ->> 'client_scope', '') WHEN 'all' THEN 'all' WHEN 'stages' THEN 'all' WHEN 'new' THEN 'new' ELSE 'manual' END
$$;

DROP FUNCTION IF EXISTS public.f5_postsale_client_moved(uuid, uuid, text, text, uuid);

-- Cliente entrou numa etapa (ou chegou ao funil): automação da etapa e regras do funil. p_arrived: quando chegou ao funil.
CREATE OR REPLACE FUNCTION public.f5_postsale_client_moved(p_lead uuid, p_funnel uuid, p_stage text, p_client text, p_master uuid, p_arrived timestamptz DEFAULT NULL)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  l RECORD; f RECORD; v_stage jsonb; v_trig jsonb; v_agent uuid; v_name text; v_scope text; v_closed boolean; v_ok boolean; v_has boolean; v_since timestamptz;
BEGIN
  SELECT id, master_id, funnel_id INTO l FROM leads WHERE id = p_lead AND master_id = p_master AND NOT COALESCE(is_archived, false);
  IF l.id IS NULL THEN RETURN; END IF;
  SELECT id, COALESCE(agent_rules, '{}'::jsonb) AS rules INTO f FROM commercial_funnels WHERE id = p_funnel AND master_id = p_master;
  IF f.id IS NULL THEN RETURN; END IF;
  v_stage := f5_postsale_stage(p_master, p_funnel, p_stage);
  v_name := COALESCE(v_stage ->> 'name', p_stage);
  v_closed := v_stage IS NULL OR COALESCE((v_stage ->> 'isWon')::boolean, false) OR COALESCE((v_stage ->> 'isLoss')::boolean, false) OR p_stage IN ('lost', 'completed');
  v_scope := f5_postsale_scope(f.rules);
  v_has := EXISTS (SELECT 1 FROM agent_lead_state WHERE lead_id = p_lead AND postsale_funnel_id = p_funnel);

  IF v_closed THEN
    PERFORM f5_postsale_leave(p_lead, p_funnel, 'O cliente foi para a etapa "' || v_name || '" e voltou para a equipe.');
    RETURN;
  END IF;

  -- automação "Ativar avatar" da etapa: configurada de propósito, assume na hora
  SELECT t INTO v_trig FROM jsonb_array_elements(COALESCE(v_stage -> 'triggers', '[]'::jsonb)) t WHERE t ->> 'type' = 'activate_avatar' LIMIT 1;
  IF v_trig IS NOT NULL THEN
    v_agent := f5_postsale_agent(p_master, p_funnel, v_trig ->> 'agentId');
    IF v_agent IS NOT NULL AND (v_trig ->> 'agentId' IS NULL OR v_agent::text = v_trig ->> 'agentId') THEN
      PERFORM f5_postsale_enter(p_lead, p_funnel, p_client, v_agent, 'now', 'automacao_etapa', 'O cliente entrou na etapa "' || v_name || '" do pós-venda.');
      RETURN;
    END IF;
  END IF;

  v_ok := f5_postsale_stage_ok(f.rules, v_stage, p_stage);
  IF NOT v_ok THEN
    PERFORM f5_postsale_leave(p_lead, p_funnel, 'O cliente foi para a etapa "' || v_name || '", em que o avatar não atua, e voltou para a equipe.');
    RETURN;
  END IF;
  IF v_has OR v_scope = 'manual' THEN RETURN; END IF;
  IF v_scope = 'new' THEN
    v_since := NULLIF(f.rules ->> 'client_since', '')::timestamptz;
    IF v_since IS NULL OR p_arrived IS NULL OR p_arrived < v_since THEN RETURN; END IF;
  END IF;
  v_agent := f5_postsale_agent(p_master, p_funnel);
  IF v_agent IS NOT NULL THEN
    PERFORM f5_postsale_enter(p_lead, p_funnel, p_client, v_agent, COALESCE(f.rules ->> 'client_entry', 'now'), 'pos_venda_regra',
                              'O cliente entrou na etapa "' || v_name || '" do pós-venda.');
  END IF;
EXCEPTION WHEN OTHERS THEN RAISE WARNING 'f5_postsale_client_moved: %', SQLERRM;
END $$;
REVOKE ALL ON FUNCTION public.f5_postsale_client_moved(uuid, uuid, text, text, uuid, timestamptz) FROM PUBLIC, anon, authenticated;

-- A ativação antiga (por etapa) passa a usar o mesmo caminho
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

-- Gatilho do card do cliente (clients) e dos subfunis (contract_funnel_placements): etapa, funil ou chegada
CREATE OR REPLACE FUNCTION public.f5_agent_client_stage_trigger() RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_lead uuid; v_funnel uuid; v_old_funnel uuid; v_stage text; v_client text; v_master uuid; v_arrived timestamptz;
BEGIN
  IF TG_TABLE_NAME = 'clients' THEN
    IF TG_OP = 'UPDATE' AND NEW.stage IS NOT DISTINCT FROM OLD.stage AND NEW.funnel_id IS NOT DISTINCT FROM OLD.funnel_id THEN RETURN NEW; END IF;
    v_funnel := NEW.funnel_id::uuid; v_stage := NEW.stage; v_client := NEW.id::text; v_master := NEW.master_id;
    v_old_funnel := CASE WHEN TG_OP = 'UPDATE' THEN OLD.funnel_id::uuid END;
    v_arrived := CASE WHEN TG_OP = 'INSERT' OR v_old_funnel IS DISTINCT FROM v_funnel THEN now() ELSE NEW.created_at END;
    v_lead := NEW.commercial_lead_id;
  ELSE
    IF TG_OP = 'UPDATE' AND NEW.stage_id IS NOT DISTINCT FROM OLD.stage_id AND NEW.funnel_id IS NOT DISTINCT FROM OLD.funnel_id
       AND NEW.status IS NOT DISTINCT FROM OLD.status THEN RETURN NEW; END IF;
    v_funnel := NEW.funnel_id; v_stage := CASE WHEN NEW.status = 'completed' THEN 'completed' ELSE NEW.stage_id END; v_master := NEW.master_id;
    v_old_funnel := CASE WHEN TG_OP = 'UPDATE' THEN OLD.funnel_id END;
    v_arrived := CASE WHEN TG_OP = 'INSERT' OR v_old_funnel IS DISTINCT FROM v_funnel THEN now() ELSE NEW.created_at END;
    SELECT ct.client_id::text INTO v_client FROM contracts ct WHERE ct.id = NEW.contract_id AND ct.master_id = NEW.master_id;
    SELECT cl.commercial_lead_id INTO v_lead FROM clients cl WHERE cl.id::text = v_client AND cl.master_id = v_master;
  END IF;
  IF v_lead IS NULL OR v_master IS NULL THEN RETURN NEW; END IF;
  IF v_old_funnel IS NOT NULL AND v_old_funnel IS DISTINCT FROM v_funnel THEN
    PERFORM f5_postsale_leave(v_lead, v_old_funnel, 'O cliente saiu deste funil do pós-venda e voltou para a equipe.');
  END IF;
  IF v_funnel IS NOT NULL THEN PERFORM f5_postsale_client_moved(v_lead, v_funnel, v_stage, v_client, v_master, v_arrived); END IF;
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'f5_agent_client_stage_trigger: %', SQLERRM;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_f5_agent_client_stage ON public.clients;
CREATE TRIGGER trg_f5_agent_client_stage AFTER INSERT OR UPDATE OF stage, funnel_id ON public.clients
  FOR EACH ROW EXECUTE FUNCTION public.f5_agent_client_stage_trigger();
DROP TRIGGER IF EXISTS trg_f5_agent_placement_stage ON public.contract_funnel_placements;
CREATE TRIGGER trg_f5_agent_placement_stage AFTER INSERT OR UPDATE OF stage_id, funnel_id, status ON public.contract_funnel_placements
  FOR EACH ROW EXECUTE FUNCTION public.f5_agent_client_stage_trigger();

-- Clientes do funil (card direto ou subfunil), com a etapa atual
CREATE OR REPLACE FUNCTION public.f5_postsale_clients(p_master uuid, p_funnel uuid)
RETURNS TABLE (lead_id uuid, client_id text, stage_id text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT cl.commercial_lead_id, cl.id::text, cl.stage
    FROM clients cl WHERE cl.master_id = p_master AND cl.funnel_id = p_funnel AND cl.commercial_lead_id IS NOT NULL
  UNION
  SELECT cl.commercial_lead_id, cl.id::text, CASE WHEN p.status = 'completed' THEN 'completed' ELSE p.stage_id END
    FROM contract_funnel_placements p JOIN contracts ct ON ct.id = p.contract_id AND ct.master_id = p_master
    JOIN clients cl ON cl.id::text = ct.client_id::text AND cl.master_id = p_master
   WHERE p.master_id = p_master AND p.funnel_id = p_funnel AND cl.commercial_lead_id IS NOT NULL
$$;
REVOKE ALL ON FUNCTION public.f5_postsale_clients(uuid, uuid) FROM PUBLIC, anon, authenticated;

-- Salvar as regras do funil: aplica nos clientes que já estão nele (sem avisar o avatar um a um; ele age quando o cliente escrever)
CREATE OR REPLACE FUNCTION public.f5_postsale_apply(p_funnel uuid) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_master uuid; v_me uuid; f RECORD; v_scope text; v_agent uuid; r RECORD; n integer := 0; v_ok boolean;
BEGIN
  v_me := f5_current_collaborator_id();
  SELECT id, master_id, COALESCE(agent_rules, '{}'::jsonb) AS rules INTO f FROM commercial_funnels WHERE id = p_funnel AND master_id = f5_current_master_id();
  IF f.id IS NULL THEN RAISE EXCEPTION 'Funil nao encontrado.'; END IF;
  v_master := f.master_id;
  IF NOT EXISTS (
    SELECT 1 FROM collaborators c WHERE c.id = v_me AND COALESCE(c.active, true) AND NOT COALESCE(c.is_agent, false)
       AND (lower(COALESCE(c.role, '')) IN ('master', 'admin', 'gerencia', 'diretor') OR COALESCE(c.is_dev, false)
            OR 'gerencia' = ANY (COALESCE(c.sectors, '{}'::text[])))
  ) THEN RAISE EXCEPTION 'Apenas Master ou Gerencia aplicam as regras do avatar.'; END IF;
  v_scope := f5_postsale_scope(f.rules);
  v_agent := f5_postsale_agent(v_master, p_funnel);

  FOR r IN SELECT * FROM f5_postsale_clients(v_master, p_funnel) LOOP
    v_ok := f5_postsale_stage_ok(f.rules, f5_postsale_stage(v_master, p_funnel, r.stage_id), r.stage_id);
    IF NOT v_ok THEN
      PERFORM f5_postsale_leave(r.lead_id, p_funnel, 'As etapas do avatar no funil mudaram e o cliente voltou para a equipe.');
    ELSIF v_scope = 'all' AND v_agent IS NOT NULL THEN
      -- quem a equipe já tirou do avatar neste funil continua com a equipe
      CONTINUE WHEN EXISTS (SELECT 1 FROM agent_lead_state s WHERE s.lead_id = r.lead_id AND s.master_id = v_master
                             AND ((s.postsale_funnel_id = p_funnel AND s.owner = 'human' AND s.state = 'human') OR s.postsale_funnel_id = p_funnel));
      IF f5_postsale_enter(r.lead_id, p_funnel, r.client_id, v_agent, COALESCE(f.rules ->> 'client_entry', 'now'), 'pos_venda_regra', NULL, false) THEN n := n + 1; END IF;
    ELSIF v_scope = 'manual' AND EXISTS (SELECT 1 FROM agent_lead_state s WHERE s.lead_id = r.lead_id AND s.postsale_funnel_id = p_funnel AND s.reason IN ('pos_venda_regra', 'pos_venda_conversa_parada')) THEN
      PERFORM f5_postsale_leave(r.lead_id, p_funnel, 'O avatar passou a ser ativado só manualmente neste funil e o cliente voltou para a equipe.');
    END IF;
  END LOOP;
  -- avatar trocado nas regras: quem está com outro avatar por este funil (pelas regras) passa ao escolhido
  IF v_agent IS NOT NULL THEN
    UPDATE agent_lead_state SET agent_id = v_agent, updated_at = now()
     WHERE master_id = v_master AND postsale_funnel_id = p_funnel AND reason IN ('pos_venda_regra', 'pos_venda_conversa_parada') AND agent_id IS DISTINCT FROM v_agent;
  END IF;
  RETURN n;
END $$;
REVOKE ALL ON FUNCTION public.f5_postsale_apply(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.f5_postsale_apply(uuid) TO authenticated, service_role;

-- Ativar ou tirar o avatar de um cliente na mão (ficha do cliente). Mesmo master; respeita quem pode interferir no funil.
CREATE OR REPLACE FUNCTION public.f5_postsale_manual(p_client text, p_funnel uuid, p_agent uuid DEFAULT NULL, p_on boolean DEFAULT true)
RETURNS public.agent_lead_state LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_master uuid; v_lead uuid; v_agent uuid; v_me text; v_stage text; v public.agent_lead_state;
BEGIN
  v_master := f5_current_master_id();
  SELECT commercial_lead_id INTO v_lead FROM clients WHERE id::text = p_client AND master_id = v_master;
  IF v_lead IS NULL THEN RAISE EXCEPTION 'Cliente sem conversa vinculada.'; END IF;
  IF NOT EXISTS (SELECT 1 FROM f5_postsale_clients(v_master, p_funnel) c WHERE c.client_id = p_client) THEN RAISE EXCEPTION 'O cliente nao esta neste funil.'; END IF;
  PERFORM f5_agent_assert_intervene(p_funnel);
  SELECT name INTO v_me FROM collaborators WHERE id = f5_current_collaborator_id();
  IF p_on THEN
    SELECT c.stage_id INTO v_stage FROM f5_postsale_clients(v_master, p_funnel) c WHERE c.client_id = p_client LIMIT 1;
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

-- Conversa parada no pós-venda: cliente escreveu e a equipe não respondeu no prazo do funil -> prazo armado.
-- Nome com "zzzz" para rodar depois dos gatilhos do comercial e valer o prazo do pós-venda.
CREATE OR REPLACE FUNCTION public.f5_postsale_activity() RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v agent_lead_state; v_min integer;
BEGIN
  IF NEW.type <> 'contact' OR COALESCE((NEW.metadata->>'isViewAudit')::boolean, false) OR COALESCE(NEW.title, '') = 'Mensagem Visualizada' THEN RETURN NEW; END IF;
  SELECT * INTO v FROM agent_lead_state WHERE lead_id = NEW.lead_id AND postsale_funnel_id IS NOT NULL;
  IF v.lead_id IS NULL THEN RETURN NEW; END IF;
  IF v.owner = 'human' AND v.state = 'standby' AND NEW.author_id IS NULL AND COALESCE(NEW.title, '') ILIKE '%recebid%' THEN
    SELECT CASE WHEN jsonb_typeof(agent_rules -> 'standby_minutes') = 'number' THEN GREATEST(1, LEAST(1440, (agent_rules ->> 'standby_minutes')::numeric::int)) END
      INTO v_min FROM commercial_funnels WHERE id = v.postsale_funnel_id AND master_id = v.master_id;
    UPDATE agent_lead_state SET takeover_due_at = CASE WHEN v_min IS NOT NULL THEN COALESCE(NEW.timestamp, now()) + make_interval(mins => v_min) END, updated_at = now()
     WHERE lead_id = NEW.lead_id;
  ELSIF v.owner = 'human' AND v.takeover_due_at IS NOT NULL THEN
    -- a equipe respondeu (ou a conversa foi encerrada): o prazo cai
    UPDATE agent_lead_state SET takeover_due_at = NULL, updated_at = now() WHERE lead_id = NEW.lead_id;
  END IF;
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_f5_agent_zzzz_postsale ON public.lead_activities;
CREATE TRIGGER trg_f5_agent_zzzz_postsale AFTER INSERT ON public.lead_activities FOR EACH ROW EXECUTE FUNCTION public.f5_postsale_activity();

-- Prazo vencido no pós-venda (chamado pelo relógio do servidor): o avatar assume o cliente
CREATE OR REPLACE FUNCTION public.f5_postsale_takeover(p_lead uuid) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v agent_lead_state; v_min integer; v_name text;
BEGIN
  SELECT * INTO v FROM agent_lead_state WHERE lead_id = p_lead FOR UPDATE;
  IF v.lead_id IS NULL OR v.postsale_funnel_id IS NULL THEN RETURN NULL; END IF;
  IF NOT (v.owner = 'human' AND v.state = 'standby' AND v.takeover_due_at <= now()) THEN
    UPDATE agent_lead_state SET takeover_due_at = NULL, updated_at = now() WHERE lead_id = p_lead AND takeover_due_at <= now();
    RETURN NULL;
  END IF;
  SELECT CASE WHEN jsonb_typeof(agent_rules -> 'standby_minutes') = 'number' THEN (agent_rules ->> 'standby_minutes')::numeric::int END
    INTO v_min FROM commercial_funnels WHERE id = v.postsale_funnel_id AND master_id = v.master_id;
  IF v_min IS NULL OR NOT EXISTS (SELECT 1 FROM collaborators WHERE id = v.agent_id AND master_id = v.master_id AND is_agent AND COALESCE(active, true)) THEN
    UPDATE agent_lead_state SET takeover_due_at = NULL, updated_at = now() WHERE lead_id = p_lead;
    RETURN NULL;
  END IF;
  UPDATE agent_lead_state SET owner = 'bot', state = 'waiting', reason = 'pos_venda_conversa_parada', takeover_due_at = NULL, queued_at = NULL,
         taken_by = NULL, idle_check_at = now(), since = now(), updated_at = now()
   WHERE lead_id = p_lead;
  SELECT name INTO v_name FROM collaborators WHERE id = v.agent_id;
  INSERT INTO lead_activities (id, lead_id, master_id, type, title, text, author_id, author_name, timestamp, metadata)
  VALUES (gen_random_uuid(), p_lead, v.master_id, 'note', 'Avatar de IA assumiu o atendimento do pós-venda',
          'O cliente ficou sem resposta da equipe por ' || v_min || ' min e o avatar ' || COALESCE(v_name, 'de IA') || ' assumiu, junto do responsável humano.',
          v.agent_id, COALESCE(v_name, 'Agente de IA'), now(), jsonb_build_object('via', 'ai_agent', 'auto_takeover', true, 'minutes', v_min, 'post_sale_funnel', v.postsale_funnel_id));
  PERFORM f5_agent_enqueue_event(p_lead, 'auto_takeover');
  RETURN v.agent_id;
END $$;
REVOKE ALL ON FUNCTION public.f5_postsale_takeover(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.f5_postsale_takeover(uuid) TO service_role;

-- Passagem de bastão dos subfunis comerciais não mexe nos clientes do pós-venda
CREATE OR REPLACE FUNCTION public.f5_baton_adopt() RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_min INTEGER := COALESCE((NEW.subfunnel_rules -> 'baton' ->> 'minutes')::int, 4320);
BEGIN
  IF COALESCE(NEW.subfunnel_rules -> 'baton' ->> 'enabled', 'false') <> 'true' THEN
    UPDATE agent_lead_state SET baton_due_at = NULL, guest_funnel_id = NULL,
           agent_id = COALESCE((SELECT c.id FROM collaborators c WHERE c.master_id = NEW.master_id AND c.is_agent AND COALESCE(c.active, true)
                                  AND NEW.id = ANY (c.agent_funnel_ids) ORDER BY c.created_at LIMIT 1), agent_id), updated_at = now()
     WHERE master_id = NEW.master_id AND guest_funnel_id = NEW.id AND postsale_funnel_id IS NULL;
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
   WHERE s.lead_id = x.lead_id AND s.master_id = NEW.master_id AND NOT (s.owner = 'human' AND s.state = 'human') AND s.postsale_funnel_id IS NULL;
  RETURN NEW;
END $$;

-- ── Vincular o avatar a um funil de pós-venda não o coloca nos clientes ──────────────────────────────
-- (o vínculo automático em Standby é do comercial; no pós-venda quem decide são as regras do funil acima)
CREATE OR REPLACE FUNCTION public.f5_agent_link_lead(p_lead UUID) RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v RECORD; v_agent UUID;
BEGIN
  IF EXISTS (SELECT 1 FROM agent_lead_state WHERE lead_id = p_lead) THEN RETURN; END IF;
  SELECT l.master_id, l.funnel_id, l.stage, l."group" AS grp, l.tags INTO v FROM leads l
   WHERE l.id = p_lead AND NOT COALESCE(l.is_archived, false) AND l.import_batch_id IS NULL AND l.funnel_id IS NOT NULL AND l.master_id IS NOT NULL;
  IF NOT FOUND THEN RETURN; END IF;
  IF COALESCE(v.grp, '') IN ('Fornecedor', 'Colaborador') THEN RETURN; END IF;
  IF EXISTS (SELECT 1 FROM jsonb_array_elements_text(CASE WHEN jsonb_typeof(v.tags) = 'array' THEN v.tags ELSE '[]'::jsonb END) t WHERE lower(t) IN ('fornecedor', 'colaborador')) THEN RETURN; END IF;
  IF COALESCE((SELECT is_post_sale FROM commercial_funnels WHERE id = v.funnel_id AND master_id = v.master_id), false) THEN RETURN; END IF;
  IF NOT COALESCE((SELECT agent_auto_activate FROM commercial_funnels WHERE id = v.funnel_id AND master_id = v.master_id), true) THEN RETURN; END IF;
  IF f5_agent_stage_won_lost(v.funnel_id, v.stage) THEN RETURN; END IF;
  v_agent := f5_agent_pick(v.master_id, v.funnel_id);
  IF v_agent IS NULL THEN RETURN; END IF;
  INSERT INTO agent_lead_state (lead_id, master_id, agent_id, owner, state, reason)
  VALUES (p_lead, v.master_id, v_agent, 'human', 'standby', 'vinculo_automatico')
  ON CONFLICT (lead_id) DO NOTHING;
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'f5_agent_link_lead: %', SQLERRM;
END $$;
REVOKE ALL ON FUNCTION public.f5_agent_link_lead(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.f5_agent_link_lead(UUID) TO service_role;

CREATE OR REPLACE FUNCTION public.f5_agent_reconcile(p_limit integer DEFAULT 2000)
 RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE r RECORD; n INTEGER := 0; m INTEGER := 0; k INTEGER := 0;
BEGIN
  FOR r IN
    SELECT l.id FROM leads l JOIN commercial_funnels f ON f.id = l.funnel_id AND f.master_id = l.master_id
     WHERE NOT COALESCE(l.is_archived, false) AND l.import_batch_id IS NULL AND COALESCE(f.agent_auto_activate, true) AND NOT COALESCE(f.is_post_sale, false)
       AND EXISTS (SELECT 1 FROM collaborators c WHERE c.master_id = l.master_id AND c.is_agent AND COALESCE(c.active, true) AND l.funnel_id = ANY (c.agent_funnel_ids))
       AND NOT EXISTS (SELECT 1 FROM agent_lead_state s WHERE s.lead_id = l.id)
     ORDER BY l.created_at DESC LIMIT p_limit
  LOOP
    PERFORM f5_agent_link_lead(r.id);
    n := n + 1;
  END LOOP;
  UPDATE agent_lead_state s SET state = 'standby', reason = COALESCE(NULLIF(s.reason, ''), 'regra_do_funil'), takeover_due_at = NULL, queued_at = NULL, updated_at = now()
    FROM leads l JOIN commercial_funnels f ON f.id = l.funnel_id AND f.master_id = l.master_id
   WHERE s.lead_id = l.id AND s.master_id = l.master_id AND s.owner = 'human' AND s.state = 'human'
     AND COALESCE(s.reason, '') NOT IN ('desativado', 'assumido_manual', 'pos_venda_saiu')
     AND s.postsale_funnel_id IS NULL AND NOT COALESCE(f.is_post_sale, false)
     AND NOT COALESCE(l.is_archived, false) AND NOT f5_agent_stage_won_lost(l.funnel_id, l.stage)
     AND COALESCE(l."group", '') NOT IN ('Fornecedor', 'Colaborador');
  GET DIAGNOSTICS m = ROW_COUNT;
  -- avatar voltou: quem ficou sem ele por pausa ou erro volta ao Standby (so em funil comercial que usa Standby)
  UPDATE agent_lead_state s SET owner = 'human', state = 'standby', reason = 'regra_do_funil', taken_by = NULL, takeover_due_at = NULL, queued_at = NULL, since = now(), updated_at = now()
    FROM leads l JOIN commercial_funnels f ON f.id = l.funnel_id AND f.master_id = l.master_id
   WHERE s.lead_id = l.id AND s.master_id = l.master_id
     AND s.owner = 'human' AND s.state = 'needs_human' AND s.reason IN ('bot_fora', 'bot_com_erro')
     AND s.postsale_funnel_id IS NULL AND NOT COALESCE(f.is_post_sale, false)
     AND NOT COALESCE(l.is_archived, false) AND NOT f5_agent_stage_won_lost(l.funnel_id, l.stage)
     AND COALESCE(l."group", '') NOT IN ('Fornecedor', 'Colaborador')
     AND (jsonb_typeof(f.agent_rules -> 'standby_minutes') = 'number' OR lower(COALESCE(f.agent_rules ->> 'standby_lock', '')) = 'true')
     AND EXISTS (SELECT 1 FROM collaborators c WHERE c.master_id = l.master_id AND c.is_agent AND COALESCE(c.active, true) AND l.funnel_id = ANY (c.agent_funnel_ids));
  GET DIAGNOSTICS k = ROW_COUNT;
  RETURN n + m + k;
END $function$;
REVOKE ALL ON FUNCTION public.f5_agent_reconcile(INTEGER) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.f5_agent_reconcile(INTEGER) TO service_role;

CREATE OR REPLACE FUNCTION public.f5_agent_apply_funnel_core(p_master UUID, p_funnel UUID)
RETURNS INTEGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_agents UUID[]; v_won TEXT[]; n INTEGER := 0; m INTEGER := 0; r RECORD; v_pick UUID; v_standby BOOLEAN;
BEGIN
  -- funil de pós-venda: vincular ou salvar não coloca o avatar nos clientes (ver f5_postsale_apply)
  IF COALESCE((SELECT is_post_sale FROM commercial_funnels WHERE id = p_funnel AND master_id = p_master), false) THEN RETURN 0; END IF;
  SELECT array_agg(id ORDER BY created_at, id) INTO v_agents FROM collaborators
   WHERE master_id = p_master AND is_agent AND COALESCE(active, true) AND p_funnel = ANY (agent_funnel_ids);
  IF v_agents IS NULL THEN RETURN 0; END IF;
  IF COALESCE((SELECT agent_rules ->> 'monitor_existing' FROM commercial_funnels WHERE id = p_funnel AND master_id = p_master), 'true') = 'false' THEN RETURN 0; END IF;
  v_standby := f5_agent_rule_minutes(p_funnel, 'standby_minutes') IS NOT NULL
    OR lower(COALESCE((SELECT agent_rules ->> 'standby_lock' FROM commercial_funnels WHERE id = p_funnel AND master_id = p_master), '')) = 'true';
  SELECT array_agg(s ->> 'id') INTO v_won FROM commercial_funnels f, jsonb_array_elements(CASE WHEN jsonb_typeof(f.stages) = 'array' THEN f.stages ELSE '[]'::jsonb END) s
   WHERE f.id = p_funnel AND f.master_id = p_master
     AND ((s ->> 'id') IN ('deal_closed', 'lost') OR lower(COALESCE(s ->> 'isWon', '')) = 'true' OR lower(COALESCE(s ->> 'isLoss', '')) = 'true');
  FOR r IN SELECT l.id FROM leads l
            WHERE l.master_id = p_master AND l.funnel_id = p_funnel AND NOT COALESCE(l.is_archived, false) AND l.import_batch_id IS NULL
              AND NOT (l.stage = ANY (COALESCE(v_won, '{}'::text[])))
              AND NOT EXISTS (SELECT 1 FROM agent_lead_state s WHERE s.lead_id = l.id)
            ORDER BY l.created_at DESC LIMIT 5000 LOOP
    v_pick := f5_agent_pick(p_master, p_funnel);
    INSERT INTO agent_lead_state (lead_id, master_id, agent_id, owner, state, reason)
    VALUES (r.id, p_master, v_pick, 'human', 'standby', 'regra_do_funil')
    ON CONFLICT (lead_id) DO NOTHING;
    n := n + 1;
  END LOOP;
  UPDATE agent_lead_state s SET owner = 'human', state = 'standby',
         reason = CASE WHEN s.owner = 'bot' THEN 'etapa_fora_do_agente' ELSE 'regra_do_funil' END,
         taken_by = NULL, queued_at = NULL, takeover_due_at = NULL, since = now(), updated_at = now()
    FROM leads l
   WHERE s.lead_id = l.id AND l.master_id = p_master AND l.funnel_id = p_funnel AND s.master_id = p_master
     AND NOT COALESCE(l.is_archived, false) AND NOT (l.stage = ANY (COALESCE(v_won, '{}'::text[])))
     AND ((s.owner = 'human' AND s.state = 'human')
          OR (v_standby AND s.owner = 'human' AND s.state = 'needs_human' AND COALESCE(s.reason, '') IN ('bot_fora', 'bot_com_erro', 'avatar_pausado'))
          OR (s.owner = 'bot' AND s.state = 'waiting' AND NOT f5_agent_stage_allowed(l.funnel_id, l.stage)));
  GET DIAGNOSTICS m = ROW_COUNT;
  RETURN n + m;
END $$;
REVOKE ALL ON FUNCTION public.f5_agent_apply_funnel_core(UUID, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.f5_agent_apply_funnel_core(UUID, UUID) TO service_role;

-- Limpeza: o avatar que entrou sozinho (vínculo automático em Standby) em conversas de funis de pós-venda sai delas.
-- Sem configuração do funil o avatar não fica vinculado a cliente nenhum; só quem ele está atendendo de fato (bot ou na fila) fica.
DELETE FROM agent_lead_state s USING leads l, commercial_funnels f
 WHERE s.lead_id = l.id AND l.master_id = s.master_id AND f.id = l.funnel_id AND f.master_id = l.master_id
   AND f.is_post_sale AND s.postsale_funnel_id IS NULL AND s.owner = 'human'
   AND NOT EXISTS (SELECT 1 FROM agent_queue q WHERE q.lead_id = s.lead_id AND q.status IN ('queued', 'active'));
