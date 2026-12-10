-- Numeros extras da mesma pessoa: entrada em leads.contacts com "phoneOf" ('main' ou o id de outro contato da ficha).
-- Nao vira contato da base nem dependente. wa_find_lead ja encontra a ficha por qualquer numero de leads.contacts.
-- f5_link_leads ganha p_fields.same_person = 'true' para unir dois leads da mesma pessoa. Idempotente.

CREATE OR REPLACE FUNCTION public.f5_card_contacts(p_master uuid, p_venue uuid, p_contacts jsonb)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  e jsonb; v_id uuid; v_out jsonb := '[]'::jsonb;
BEGIN
  IF p_contacts IS NULL OR jsonb_typeof(p_contacts) <> 'array' THEN RETURN p_contacts; END IF;
  FOR e IN SELECT value FROM jsonb_array_elements(p_contacts) WITH ORDINALITY ORDER BY ordinality LOOP
    IF jsonb_typeof(e) = 'object' AND COALESCE(e ->> 'phoneOf', '') <> '' THEN
      -- numero extra de uma pessoa que ja esta na ficha: nao e outro contato nem entra no grupo familiar
      e := e - 'contactId' - 'contactCode' - 'baseName';
    ELSIF jsonb_typeof(e) = 'object' THEN
      v_id := public.f5_contact_for(p_master, p_venue, e ->> 'name', e ->> 'phone', e ->> 'email', e ->> 'role');
      IF v_id IS NOT NULL THEN
        SELECT e || jsonb_build_object('contactId', c.id, 'contactCode', c.code, 'baseName', c.name) INTO e FROM public.contacts c WHERE c.id = v_id;
      ELSIF length(regexp_replace(COALESCE(e ->> 'phone', ''), '\D', '', 'g')) < 8 THEN
        e := e - 'contactId' - 'contactCode' - 'baseName';
      END IF;
    END IF;
    v_out := v_out || jsonb_build_array(e);
  END LOOP;
  RETURN v_out;
END $$;
REVOKE ALL ON FUNCTION public.f5_card_contacts(uuid, uuid, jsonb) FROM PUBLIC, anon, authenticated;

-- O numero extra tambem fica como segundo telefone no cadastro do dono, quando ele ainda nao tem um
CREATE OR REPLACE FUNCTION public.f5_card_extra_phones(p_lead uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  l public.leads%ROWTYPE; e jsonb; v_owner uuid; v_save text;
BEGIN
  SELECT * INTO l FROM public.leads WHERE id = p_lead;
  IF NOT FOUND OR jsonb_typeof(l.contacts) IS DISTINCT FROM 'array' THEN RETURN; END IF;
  FOR e IN SELECT value FROM jsonb_array_elements(l.contacts) LOOP
    CONTINUE WHEN COALESCE(e ->> 'phoneOf', '') = '';
    v_save := regexp_replace(COALESCE(e ->> 'phone', ''), '\D', '', 'g');
    CONTINUE WHEN length(v_save) < 10 OR length(v_save) > 13;
    IF length(v_save) IN (12, 13) AND left(v_save, 2) = '55' THEN v_save := substr(v_save, 3); END IF;
    IF e ->> 'phoneOf' = 'main' THEN
      v_owner := l.contact_id;
    ELSE
      SELECT c.id INTO v_owner FROM jsonb_array_elements(l.contacts) o JOIN public.contacts c ON c.id::text = o ->> 'contactId'
       WHERE o ->> 'id' = e ->> 'phoneOf' AND c.master_id = l.master_id LIMIT 1;
    END IF;
    CONTINUE WHEN v_owner IS NULL;
    UPDATE public.contacts SET secondary_phone = v_save, updated_at = now()
     WHERE id = v_owner AND master_id = l.master_id AND deleted_at IS NULL
       AND COALESCE(secondary_phone, '') = '' AND primary_phone_digits <> v_save;
  END LOOP;
END $$;
REVOKE ALL ON FUNCTION public.f5_card_extra_phones(uuid) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.f5_lead_family() RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.contacts IS NOT DISTINCT FROM OLD.contacts AND NEW.contact_id IS NOT DISTINCT FROM OLD.contact_id THEN RETURN NULL; END IF;
  BEGIN
    -- numero corrigido ou pessoa tirada da ficha: desfaz so o vinculo que ESTA ficha criou e que nenhuma outra sustenta
    IF TG_OP = 'UPDATE' AND jsonb_typeof(OLD.contacts) = 'array' THEN
      DELETE FROM public.contact_dependents d
       USING (SELECT o ->> 'contactId' AS gone FROM jsonb_array_elements(OLD.contacts) o
               WHERE NULLIF(o ->> 'contactId', '') IS NOT NULL AND NOT EXISTS (
                 SELECT 1 FROM jsonb_array_elements(CASE WHEN jsonb_typeof(NEW.contacts) = 'array' THEN NEW.contacts ELSE '[]'::jsonb END) n
                  WHERE n ->> 'contactId' = o ->> 'contactId')) x
       WHERE d.source_lead_id = NEW.id AND d.master_id = NEW.master_id
         AND (d.parent_contact_id::text = x.gone OR d.dependent_contact_id::text = x.gone)
         AND NOT EXISTS (SELECT 1 FROM public.leads o2, jsonb_array_elements(CASE WHEN jsonb_typeof(o2.contacts) = 'array' THEN o2.contacts ELSE '[]'::jsonb END) k
                          WHERE o2.master_id = NEW.master_id AND o2.contact_id = OLD.contact_id AND o2.id <> NEW.id AND k ->> 'contactId' = x.gone);
    END IF;
    PERFORM public.f5_card_family(NEW.id, COALESCE(current_setting('f5.backfill', true), '') <> 'on');
    PERFORM public.f5_card_extra_phones(NEW.id);
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'f5_lead_family (lead %): %', NEW.id, SQLERRM;
  END;
  RETURN NULL;
END $$;

CREATE OR REPLACE FUNCTION public.f5_link_leads(p_parent UUID, p_child UUID, p_author TEXT DEFAULT NULL, p_fields JSONB DEFAULT NULL) RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_master UUID := f5_current_master_id();
  pa public.leads%ROWTYPE; ch public.leads%ROWTYPE;
  v_author TEXT := COALESCE(NULLIF(trim(p_author), ''), 'Equipe');
  v_contacts JSONB; v_extra JSONB; v_moved INTEGER := 0; v_tags JSONB; v_applied INTEGER := 0;
  v_same BOOLEAN := COALESCE(p_fields ->> 'same_person', '') = 'true'; v_dep TEXT := gen_random_uuid()::text;
  r RECORD; v_cols TEXT[]; v_col TEXT; v_choice TEXT; v_pj JSONB; v_cj JSONB; v_pe BOOLEAN; v_ce BOOLEAN;
BEGIN
  -- same_person: o numero do outro lead vira numero da propria pessoa (nao e contato novo nem dependente)
  p_fields := NULLIF(p_fields - 'same_person', '{}'::jsonb);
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
  IF NOT v_same THEN
    -- os numeros extras do outro lead continuam sendo dele, agora como contato
    SELECT COALESCE(jsonb_agg(CASE WHEN e ->> 'phoneOf' = 'main' THEN e || jsonb_build_object('phoneOf', v_dep) ELSE e END ORDER BY o), '[]'::jsonb)
      INTO v_extra FROM jsonb_array_elements(v_extra) WITH ORDINALITY t(e, o);
  END IF;
  IF NULLIF(trim(COALESCE(ch.phone, '')), '') IS NOT NULL THEN
    v_extra := jsonb_build_array(
      CASE WHEN v_same THEN jsonb_build_object('id', v_dep, 'name', pa.name, 'phone', ch.phone, 'role', 'outro', 'roleCustomName', 'Outro número', 'linkedLeadId', ch.id, 'phoneOf', 'main')
      ELSE jsonb_build_object('id', v_dep, 'name', COALESCE(NULLIF(ch.name, ''), 'Lead vinculado'), 'phone', ch.phone, 'role', 'outro', 'roleCustomName', 'Lead vinculado', 'linkedLeadId', ch.id)
      END) || v_extra;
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
          'O lead "' || COALESCE(ch.name, '') || '" (' || COALESCE(ch.phone, 'sem telefone') || ') foi vinculado a este lead por ' || v_author || CASE WHEN v_same THEN '. É a mesma pessoa: o número dele agora é mais um número desta ficha, com a conversa junto.' ELSE '. A conversa dele agora fica aqui, como um contato.' END, v_author, now());
  RETURN jsonb_build_object('parent', p_parent, 'child', p_child, 'moved_activities', v_moved, 'fields_applied', v_applied);
END $$;
REVOKE ALL ON FUNCTION public.f5_link_leads(UUID, UUID, TEXT, JSONB) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.f5_link_leads(UUID, UUID, TEXT, JSONB) TO authenticated, service_role;
