-- Leads vinculados: dois leads do mesmo funil viram um so card. O dependente sai do funil (arquivado, com o funil e a etapa
-- guardados para desfazer), o telefone dele vira um contato do lead principal (conversa propria dentro do mesmo lead) e as
-- mensagens, tarefas e agendamentos dele passam para o principal. Mensagem nova do numero do dependente cai no principal.
-- Tudo escopado por master_id (f5_current_master_id). Desvincular devolve o lead ao funil, com as mensagens que eram dele.

ALTER TABLE public.leads ADD COLUMN IF NOT EXISTS linked_parent_id UUID REFERENCES public.leads(id) ON DELETE SET NULL;
ALTER TABLE public.leads ADD COLUMN IF NOT EXISTS linked_at TIMESTAMPTZ;
ALTER TABLE public.leads ADD COLUMN IF NOT EXISTS linked_prev_funnel_id UUID;
ALTER TABLE public.leads ADD COLUMN IF NOT EXISTS linked_prev_stage TEXT;
CREATE INDEX IF NOT EXISTS idx_leads_linked_parent ON public.leads (linked_parent_id) WHERE linked_parent_id IS NOT NULL;

CREATE OR REPLACE FUNCTION public.f5_link_leads(p_parent UUID, p_child UUID, p_author TEXT DEFAULT NULL) RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_master UUID := f5_current_master_id();
  pa public.leads%ROWTYPE; ch public.leads%ROWTYPE;
  v_author TEXT := COALESCE(NULLIF(trim(p_author), ''), 'Equipe');
  v_contacts JSONB; v_extra JSONB; v_moved INTEGER := 0; v_tail TEXT;
BEGIN
  IF v_master IS NULL THEN RAISE EXCEPTION 'Sessao invalida.'; END IF;
  IF p_parent IS NULL OR p_child IS NULL OR p_parent = p_child THEN RAISE EXCEPTION 'Escolha dois leads diferentes.'; END IF;
  SELECT * INTO pa FROM public.leads WHERE id = p_parent AND master_id = v_master FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Lead principal nao encontrado.'; END IF;
  SELECT * INTO ch FROM public.leads WHERE id = p_child AND master_id = v_master FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Lead dependente nao encontrado.'; END IF;
  IF pa.linked_parent_id IS NOT NULL THEN RAISE EXCEPTION 'O lead principal ja e dependente de outro lead.'; END IF;
  IF ch.linked_parent_id IS NOT NULL THEN RAISE EXCEPTION 'O outro lead ja esta vinculado a um lead.'; END IF;
  IF pa.funnel_id IS NULL OR pa.funnel_id IS DISTINCT FROM ch.funnel_id THEN RAISE EXCEPTION 'Os dois leads precisam estar no mesmo funil.'; END IF;

  -- contatos: o dependente vira um contato do principal (conversa propria), junto com os contatos que ele ja tinha
  v_contacts := CASE WHEN jsonb_typeof(pa.contacts) = 'array' THEN pa.contacts ELSE '[]'::jsonb END;
  v_extra := CASE WHEN jsonb_typeof(ch.contacts) = 'array' THEN ch.contacts ELSE '[]'::jsonb END;
  IF NULLIF(trim(COALESCE(ch.phone, '')), '') IS NOT NULL THEN
    v_extra := jsonb_build_array(jsonb_build_object('id', gen_random_uuid()::text, 'name', COALESCE(NULLIF(ch.name, ''), 'Lead vinculado'),
      'phone', ch.phone, 'role', 'outro', 'roleCustomName', 'Lead vinculado', 'linkedLeadId', ch.id)) || v_extra;
  END IF;
  SELECT COALESCE(jsonb_agg(x ORDER BY o), '[]'::jsonb) INTO v_extra FROM (
    SELECT e AS x, ord AS o FROM jsonb_array_elements(v_extra) WITH ORDINALITY t(e, ord)
     WHERE right(regexp_replace(COALESCE(e ->> 'phone', ''), '\D', '', 'g'), 8) = '' OR NOT EXISTS (
       SELECT 1 FROM jsonb_array_elements(v_contacts) c
        WHERE right(regexp_replace(COALESCE(c ->> 'phone', ''), '\D', '', 'g'), 8) = right(regexp_replace(COALESCE(e ->> 'phone', ''), '\D', '', 'g'), 8))
       AND right(regexp_replace(COALESCE(pa.phone, ''), '\D', '', 'g'), 8) <> right(regexp_replace(COALESCE(e ->> 'phone', ''), '\D', '', 'g'), 8)
  ) s;

  -- mensagens: ficam no principal, marcadas com a origem; sem telefone de remetente, passam a ser da conversa do dependente
  WITH moved AS (
    UPDATE public.lead_activities a SET lead_id = p_parent,
           metadata = (CASE WHEN a.type = 'contact' AND COALESCE(a.metadata ->> 'fromPhone', a.metadata ->> 'customerPhone', a.metadata ->> 'recipientPhone', a.metadata ->> 'phone', '') = ''
                            AND NULLIF(ch.phone, '') IS NOT NULL
                            THEN COALESCE(a.metadata, '{}'::jsonb) || jsonb_build_object('customerPhone', ch.phone)
                            ELSE COALESCE(a.metadata, '{}'::jsonb) END) || jsonb_build_object('linkedFromLeadId', p_child)
     WHERE a.lead_id = p_child RETURNING 1)
  SELECT count(*) INTO v_moved FROM moved;
  UPDATE public.admin_tasks SET lead_id = p_parent WHERE lead_id = p_child AND master_id = v_master;
  UPDATE public.appointments SET lead_id = p_parent WHERE lead_id = p_child;
  -- dependentes do dependente passam para o principal
  UPDATE public.leads SET linked_parent_id = p_parent WHERE linked_parent_id = p_child AND master_id = v_master;

  -- o agente de IA nao atua em lead dependente
  DELETE FROM public.agent_lead_state WHERE lead_id = p_child;
  UPDATE public.agent_queue SET status = 'canceled', finished_at = now() WHERE lead_id = p_child AND status IN ('queued', 'active');

  UPDATE public.leads SET linked_parent_id = p_parent, linked_at = now(), linked_prev_funnel_id = ch.funnel_id, linked_prev_stage = ch.stage,
         is_archived = true, archived_at = now(), funnel_id = NULL, unread_count = 0 WHERE id = p_child;
  UPDATE public.leads SET contacts = v_contacts || v_extra,
         unread_count = COALESCE(pa.unread_count, 0) + COALESCE(ch.unread_count, 0),
         last_interaction_at = GREATEST(pa.last_interaction_at, ch.last_interaction_at),
         last_message_at = GREATEST(pa.last_message_at, ch.last_message_at),
         last_message_text = CASE WHEN COALESCE(ch.last_message_at, '-infinity') > COALESCE(pa.last_message_at, '-infinity') THEN ch.last_message_text ELSE pa.last_message_text END,
         last_message_direction = CASE WHEN COALESCE(ch.last_message_at, '-infinity') > COALESCE(pa.last_message_at, '-infinity') THEN ch.last_message_direction ELSE pa.last_message_direction END,
         updated_at = now()
   WHERE id = p_parent;
  INSERT INTO public.lead_activities (id, lead_id, type, title, text, author_name, timestamp)
  VALUES (gen_random_uuid(), p_parent, 'status_change', 'Leads vinculados',
          'O lead "' || COALESCE(ch.name, '') || '" (' || COALESCE(ch.phone, 'sem telefone') || ') foi vinculado a este lead por ' || v_author || '. A conversa dele agora fica aqui, como um contato.', v_author, now());
  RETURN jsonb_build_object('parent', p_parent, 'child', p_child, 'moved_activities', v_moved);
END $$;
REVOKE ALL ON FUNCTION public.f5_link_leads(UUID, UUID, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.f5_link_leads(UUID, UUID, TEXT) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.f5_unlink_lead(p_child UUID, p_author TEXT DEFAULT NULL) RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_master UUID := f5_current_master_id(); ch public.leads%ROWTYPE; pa public.leads%ROWTYPE;
  v_author TEXT := COALESCE(NULLIF(trim(p_author), ''), 'Equipe'); v_back INTEGER := 0;
BEGIN
  IF v_master IS NULL THEN RAISE EXCEPTION 'Sessao invalida.'; END IF;
  SELECT * INTO ch FROM public.leads WHERE id = p_child AND master_id = v_master FOR UPDATE;
  IF NOT FOUND OR ch.linked_parent_id IS NULL THEN RAISE EXCEPTION 'Este lead nao esta vinculado.'; END IF;
  SELECT * INTO pa FROM public.leads WHERE id = ch.linked_parent_id AND master_id = v_master FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Lead principal nao encontrado.'; END IF;

  WITH back AS (
    UPDATE public.lead_activities a SET lead_id = p_child, metadata = COALESCE(a.metadata, '{}'::jsonb) - 'linkedFromLeadId'
     WHERE a.lead_id = ch.linked_parent_id AND a.metadata ->> 'linkedFromLeadId' = p_child::text RETURNING 1)
  SELECT count(*) INTO v_back FROM back;
  UPDATE public.leads SET contacts = COALESCE((SELECT jsonb_agg(e) FROM jsonb_array_elements(CASE WHEN jsonb_typeof(contacts) = 'array' THEN contacts ELSE '[]'::jsonb END) e
                                                WHERE COALESCE(e ->> 'linkedLeadId', '') <> p_child::text), '[]'::jsonb), updated_at = now()
   WHERE id = pa.id;
  UPDATE public.leads SET linked_parent_id = NULL, linked_at = NULL, is_archived = false, archived_at = NULL,
         funnel_id = COALESCE(ch.linked_prev_funnel_id, pa.funnel_id), stage = COALESCE(ch.linked_prev_stage, pa.stage),
         linked_prev_funnel_id = NULL, linked_prev_stage = NULL, updated_at = now()
   WHERE id = p_child;
  INSERT INTO public.lead_activities (id, lead_id, type, title, text, author_name, timestamp)
  VALUES (gen_random_uuid(), pa.id, 'status_change', 'Lead desvinculado', 'O lead "' || COALESCE(ch.name, '') || '" foi desvinculado por ' || v_author || ' e voltou para o funil.', v_author, now()),
         (gen_random_uuid(), p_child, 'status_change', 'Lead desvinculado', 'Este lead foi desvinculado de "' || COALESCE(pa.name, '') || '" por ' || v_author || '.', v_author, now());
  RETURN jsonb_build_object('child', p_child, 'parent', pa.id, 'restored_activities', v_back);
END $$;
REVOKE ALL ON FUNCTION public.f5_unlink_lead(UUID, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.f5_unlink_lead(UUID, TEXT) TO authenticated, service_role;

-- Mensagem do numero do dependente cai no lead principal (mesma regra de busca de antes, com este desvio no comeco)
CREATE OR REPLACE FUNCTION public.wa_find_lead(p_funnel uuid, p_source uuid, p_phone text, p_lid text DEFAULT NULL)
RETURNS uuid
LANGUAGE plpgsql STABLE SET search_path = public AS $$
DECLARE
  v_master uuid;
  v_key text := public.phone_match_key(p_phone);
  v_digits text := regexp_replace(COALESCE(p_phone, ''), '\D', '', 'g');
  v_tail text;
  v_lid text := NULLIF(p_lid, '');
  v_found uuid;
  v_redirect uuid;
BEGIN
  SELECT f.master_id INTO v_master FROM public.commercial_funnels f WHERE f.id = p_funnel;
  v_tail := CASE WHEN length(v_digits) >= 8 THEN right(v_digits, 8) END;

  -- Lead vinculado (dependente): a mensagem do numero dele vai para o lead principal, que continua no funil
  IF v_tail IS NOT NULL AND v_master IS NOT NULL THEN
    SELECT p.id INTO v_redirect
      FROM public.leads l JOIN public.leads p ON p.id = l.linked_parent_id AND p.master_id = l.master_id
     WHERE l.master_id = v_master AND l.linked_parent_id IS NOT NULL AND p.funnel_id = p_funnel
       AND right(regexp_replace(COALESCE(l.phone, ''), '\D', '', 'g'), 8) = v_tail
       AND (v_key IS NULL OR public.phone_match_key(l.phone) IS NULL OR public.phone_match_key(l.phone) = v_key)
     ORDER BY l.linked_at DESC NULLS LAST LIMIT 1;
    IF v_redirect IS NOT NULL THEN RETURN v_redirect; END IF;
  END IF;

  WITH candidates AS (
    SELECT l.id, l.funnel_id, l.entry_funnel_id, l.source_id, l.master_id, l.phone, l.last_interaction_at, l.created_at, false AS by_lid
      FROM public.leads l
     WHERE v_tail IS NOT NULL AND l.master_id = v_master
       AND right(regexp_replace(COALESCE(l.phone, ''), '\D', '', 'g'), 8) = v_tail
    UNION ALL
    -- funil antigo sem master_id: continua valendo só dentro do próprio funil
    SELECT l.id, l.funnel_id, l.entry_funnel_id, l.source_id, l.master_id, l.phone, l.last_interaction_at, l.created_at, false
      FROM public.leads l
     WHERE v_tail IS NOT NULL AND l.funnel_id = p_funnel AND (l.master_id IS NULL OR v_master IS NULL)
       AND right(regexp_replace(COALESCE(l.phone, ''), '\D', '', 'g'), 8) = v_tail
    UNION ALL
    SELECT l.id, l.funnel_id, l.entry_funnel_id, l.source_id, l.master_id, l.phone, l.last_interaction_at, l.created_at, true
      FROM public.leads l
     WHERE v_lid IS NOT NULL AND (l.master_id = v_master OR l.funnel_id = p_funnel)
       AND (l.custom_field_values ->> 'whatsappLid' = v_lid OR l.custom_field_values ->> 'whatsapp_lid' = v_lid)
  ), ranked AS (
    SELECT c.id, c.last_interaction_at, c.created_at,
      CASE
        WHEN c.funnel_id = p_funnel THEN 1         -- funil atual + número
        WHEN c.entry_funnel_id = p_funnel THEN 2   -- origem + número
        -- "já conversou por este número" só vale para card em funil SEM número próprio (ex.: follow-up)
        WHEN p_source IS NOT NULL AND NOT EXISTS (
          SELECT 1 FROM public.sources o WHERE o.type = 'whatsapp_api' AND o.funnel_id = c.funnel_id::text
        ) AND NOT EXISTS (
          -- funil de pós-venda liga os números pelos canais
          SELECT 1 FROM public.commercial_funnels cf,
                 LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(to_jsonb(cf.post_sale_channels)) = 'array'
                                                   THEN to_jsonb(cf.post_sale_channels) ELSE '[]'::jsonb END) ch
           WHERE cf.id = c.funnel_id AND COALESCE(ch ->> 'instanceId', '') <> ''
        ) AND (c.source_id = p_source OR EXISTS (
          SELECT 1 FROM public.lead_activities a WHERE a.lead_id = c.id
             AND (a.metadata ->> 'senderSourceId' = p_source::text OR a.metadata ->> 'sourceId' = p_source::text)
        )) THEN 3
      END AS rank
      FROM candidates c
     -- número BR: confere DDD + número inteiro; sem como comparar, valem os 8 finais
     WHERE c.by_lid OR v_key IS NULL OR public.phone_match_key(c.phone) IS NULL OR public.phone_match_key(c.phone) = v_key
  )
  SELECT r.id INTO v_found FROM ranked r
   WHERE r.rank IS NOT NULL
   ORDER BY r.rank, r.last_interaction_at DESC NULLS LAST, r.created_at DESC
   LIMIT 1;

  RETURN v_found;
END $$;
REVOKE ALL ON FUNCTION public.wa_find_lead(uuid, uuid, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.wa_find_lead(uuid, uuid, text, text) TO service_role;
