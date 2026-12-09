-- Vincular leads com escolha de campos: o sistema compara os dois leads e, nos campos que divergem, o usuario escolhe
-- (ou deixa o automatico decidir) qual valor prevalece. Tags se juntam sem repetir. Substitui f5_link_leads de 3 parametros.
DROP FUNCTION IF EXISTS public.f5_link_leads(UUID, UUID, TEXT);

CREATE OR REPLACE FUNCTION public.f5_link_leads(p_parent UUID, p_child UUID, p_author TEXT DEFAULT NULL, p_fields JSONB DEFAULT NULL) RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_master UUID := f5_current_master_id();
  pa public.leads%ROWTYPE; ch public.leads%ROWTYPE;
  v_author TEXT := COALESCE(NULLIF(trim(p_author), ''), 'Equipe');
  v_contacts JSONB; v_extra JSONB; v_moved INTEGER := 0; v_tags JSONB; v_applied INTEGER := 0;
  r RECORD; v_cols TEXT[]; v_col TEXT; v_choice TEXT; v_pj JSONB; v_cj JSONB; v_pe BOOLEAN; v_ce BOOLEAN;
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

  -- campos: cada item de p_fields diz de qual lead vale o valor ('parent' | 'child' | 'both' so para notas); sem p_fields,
  -- so os campos vazios do principal sao preenchidos com os do dependente. Lista fixa de colunas (nada fora dela e copiado).
  v_pj := to_jsonb(pa); v_cj := to_jsonb(ch);
  FOR r IN SELECT * FROM (VALUES
      ('name', ARRAY['name']), ('email', ARRAY['email']), ('cpf', ARRAY['cpf']), ('birthday', ARRAY['birthday']), ('neighborhood', ARRAY['neighborhood']),
      ('address', ARRAY['address']), ('profession', ARRAY['profession']), ('debutante_name', ARRAY['debutante_name']),
      ('event_type', ARRAY['event_type']), ('event_date', ARRAY['event_date']), ('event_year', ARRAY['event_year']), ('party_date', ARRAY['party_date']),
      ('debutante_birth_date', ARRAY['debutante_birth_date']), ('estimated_guests', ARRAY['estimated_guests']), ('desired_period', ARRAY['desired_period']),
      ('interest_service', ARRAY['interest_service']), ('decision_makers', ARRAY['decision_makers']),
      ('estimated_budget', ARRAY['estimated_budget']), ('payment_method', ARRAY['payment_method']), ('down_payment', ARRAY['down_payment']),
      ('installments', ARRAY['installments']), ('installment_value', ARRAY['installment_value']), ('has_credit_card', ARRAY['has_credit_card']),
      ('sdr', ARRAY['sdr_id', 'sdr_name', 'assigned_to']), ('closer', ARRAY['closer_id', 'closer_name']),
      ('temperature', ARRAY['temperature']), ('urgency_level', ARRAY['urgency_level'])
    ) AS t(k, cols) LOOP
    v_cols := r.cols;
    v_pe := COALESCE(NULLIF(v_pj ->> v_cols[1], ''), NULL) IS NULL;
    v_ce := COALESCE(NULLIF(v_cj ->> v_cols[1], ''), NULL) IS NULL;
    v_choice := CASE WHEN p_fields IS NULL THEN CASE WHEN v_pe AND NOT v_ce THEN 'child' ELSE 'parent' END ELSE COALESCE(p_fields ->> r.k, 'parent') END;
    IF v_choice = 'child' THEN
      FOREACH v_col IN ARRAY v_cols LOOP
        EXECUTE format('UPDATE public.leads SET %I = (SELECT %I FROM public.leads WHERE id = $2) WHERE id = $1', v_col, v_col) USING p_parent, p_child;
      END LOOP;
      v_applied := v_applied + 1;
    END IF;
  END LOOP;
  -- observacoes: principal, dependente ou as duas juntas
  v_choice := CASE WHEN p_fields IS NULL THEN CASE WHEN NULLIF(trim(COALESCE(pa.notes, '')), '') IS NULL THEN 'child' ELSE 'both' END ELSE COALESCE(p_fields ->> 'notes', 'parent') END;
  IF v_choice = 'child' THEN UPDATE public.leads SET notes = ch.notes WHERE id = p_parent; v_applied := v_applied + 1;
  ELSIF v_choice = 'both' AND NULLIF(trim(COALESCE(ch.notes, '')), '') IS NOT NULL AND COALESCE(pa.notes, '') <> COALESCE(ch.notes, '') THEN
    UPDATE public.leads SET notes = CASE WHEN NULLIF(trim(COALESCE(pa.notes, '')), '') IS NULL THEN ch.notes ELSE pa.notes || E'\n---\n' || ch.notes END WHERE id = p_parent; v_applied := v_applied + 1;
  END IF;
  -- tags: as duas se juntam, sem repetidas
  SELECT COALESCE(jsonb_agg(t ORDER BY o), '[]'::jsonb) INTO v_tags FROM (
    SELECT DISTINCT ON (lower(e #>> '{}')) e AS t, o FROM (
      SELECT e, row_number() OVER () AS o FROM (
        SELECT e FROM jsonb_array_elements(CASE WHEN jsonb_typeof(pa.tags) = 'array' THEN pa.tags ELSE '[]'::jsonb END) e
        UNION ALL
        SELECT e FROM jsonb_array_elements(CASE WHEN jsonb_typeof(ch.tags) = 'array' THEN ch.tags ELSE '[]'::jsonb END) e) u) w
     WHERE COALESCE(e #>> '{}', '') <> '' ORDER BY lower(e #>> '{}'), o) d;
  UPDATE public.leads SET tags = v_tags WHERE id = p_parent;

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
  RETURN jsonb_build_object('parent', p_parent, 'child', p_child, 'moved_activities', v_moved, 'fields_applied', v_applied);
END $$;
REVOKE ALL ON FUNCTION public.f5_link_leads(UUID, UUID, TEXT, JSONB) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.f5_link_leads(UUID, UUID, TEXT, JSONB) TO authenticated, service_role;
