-- Regra: o lead e uma FICHA DE ORCAMENTO que reune pessoas. Pessoa COM numero e um contato (existe na base de contatos
-- da unidade e a ficha aponta para ele: leads.contact_id para o principal, contacts[].contactId para os demais).
-- Pessoa SEM numero e um pre-cadastro: fica so na ficha, ate alguem conseguir o numero.
-- Vale para qualquer porta de entrada (WhatsApp, formulario, agente, tela). Escopado por master_id e pela base de contatos.

CREATE OR REPLACE FUNCTION public.f5_contact_for(p_master uuid, p_venue uuid, p_name text, p_phone text, p_email text DEFAULT NULL, p_role text DEFAULT NULL)
RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_digits text := regexp_replace(COALESCE(p_phone, ''), '\D', '', 'g');
  v_key text := public.phone_match_key(p_phone);
  v_save text := regexp_replace(COALESCE(p_phone, ''), '\D', '', 'g');
  v_base uuid;
  v_id uuid;
BEGIN
  -- sem numero utilizavel nao e contato (14+ digitos e identificador interno do WhatsApp, nao telefone)
  IF p_master IS NULL OR p_venue IS NULL OR length(v_digits) < 8 OR length(v_digits) > 13 OR v_digits ~ '^0+$|^550+$' THEN RETURN NULL; END IF;
  SELECT m.group_id INTO v_base FROM public.venue_share_membership m JOIN public.venues v ON v.id = m.venue_id
   WHERE m.venue_id = p_venue AND m.resource = 'contacts' AND v.master_id = p_master;
  IF v_base IS NULL THEN RETURN NULL; END IF;
  -- grava como a tela grava: sem o 55
  IF length(v_save) IN (12, 13) AND left(v_save, 2) = '55' THEN v_save := substr(v_save, 3); END IF;

  FOR i IN 1..2 LOOP
    SELECT c.id INTO v_id FROM public.contacts c
     WHERE c.master_id = p_master AND c.contact_base_id = v_base AND c.deleted_at IS NULL
       AND (c.primary_phone_digits IN (v_digits, v_save) OR (v_key IS NOT NULL AND c.primary_phone_key = v_key) OR c.secondary_phone_digits IN (v_digits, v_save))
     ORDER BY (c.primary_phone_digits = v_save) DESC, c.created_at LIMIT 1;
    EXIT WHEN v_id IS NOT NULL OR i = 2;
    INSERT INTO public.contacts (master_id, code, name, primary_phone, email, relationship_role, contact_base_id, owner_venue_id)
    VALUES (p_master, public.new_contact_code(), COALESCE(NULLIF(trim(p_name), ''), v_save), v_save,
            NULLIF(trim(COALESCE(p_email, '')), ''), COALESCE(NULLIF(p_role, ''), 'Titular'), v_base, p_venue)
    ON CONFLICT DO NOTHING
    RETURNING id INTO v_id;
    EXIT WHEN v_id IS NOT NULL;
  END LOOP;

  IF v_id IS NOT NULL THEN
    INSERT INTO public.contact_venue_access (master_id, contact_id, venue_id) VALUES (p_master, v_id, p_venue) ON CONFLICT DO NOTHING;
  END IF;
  RETURN v_id;
END $$;
REVOKE ALL ON FUNCTION public.f5_contact_for(uuid, uuid, text, text, text, text) FROM PUBLIC, anon, authenticated;

-- Pessoas da ficha: com numero ganham o contactId; sem numero ficam como pre-cadastro (sem contactId)
CREATE OR REPLACE FUNCTION public.f5_card_contacts(p_master uuid, p_venue uuid, p_contacts jsonb)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  e jsonb; v_id uuid; v_out jsonb := '[]'::jsonb;
BEGIN
  IF p_contacts IS NULL OR jsonb_typeof(p_contacts) <> 'array' THEN RETURN p_contacts; END IF;
  FOR e IN SELECT value FROM jsonb_array_elements(p_contacts) WITH ORDINALITY ORDER BY ordinality LOOP
    IF jsonb_typeof(e) = 'object' THEN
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

CREATE OR REPLACE FUNCTION public.f5_lead_contacts() RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NEW.master_id IS NULL OR NEW.venue_id IS NULL THEN RETURN NEW; END IF;
  -- gravar a ficha (inclusive a mensagem que chega) nunca pode falhar por causa da base de contatos
  BEGIN
    IF NEW.contact_id IS NULL THEN
      NEW.contact_id := public.f5_contact_for(NEW.master_id, NEW.venue_id, NEW.name, NEW.phone, NEW.email);
    END IF;
    IF TG_OP = 'INSERT' OR NEW.contacts IS DISTINCT FROM OLD.contacts THEN
      NEW.contacts := public.f5_card_contacts(NEW.master_id, NEW.venue_id, NEW.contacts);
    END IF;
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'f5_lead_contacts (lead %): %', NEW.id, SQLERRM;
  END;
  RETURN NEW;
END $$;
-- "zzz": roda depois das travas de tenant e de origem, que podem preencher master_id
DROP TRIGGER IF EXISTS f5_leads_zzz_contacts ON public.leads;
CREATE TRIGGER f5_leads_zzz_contacts BEFORE INSERT OR UPDATE OF phone, contacts, venue_id, contact_id ON public.leads
  FOR EACH ROW EXECUTE FUNCTION public.f5_lead_contacts();

-- Grupo familiar: as pessoas com numero de uma ficha entram no grupo familiar do contato principal (nos dois sentidos),
-- na mesma estrutura da Central de Contatos (contact_dependents). Colaborador e fornecedor ficam fora (atendem varias festas).
ALTER TABLE public.contact_dependents ADD COLUMN IF NOT EXISTS source_lead_id uuid;

CREATE OR REPLACE FUNCTION public.f5_card_family(p_lead uuid, p_note boolean DEFAULT true) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  l public.leads%ROWTYPE; main public.contacts%ROWTYPE; c public.contacts%ROWTYPE;
  e jsonb; v_kin text; v_back text; v_rows integer; v_total integer := 0;
BEGIN
  SELECT * INTO l FROM public.leads WHERE id = p_lead;
  IF NOT FOUND OR l.contact_id IS NULL OR jsonb_typeof(l.contacts) IS DISTINCT FROM 'array' THEN RETURN 0; END IF;
  SELECT * INTO main FROM public.contacts WHERE id = l.contact_id AND master_id = l.master_id AND deleted_at IS NULL;
  IF NOT FOUND OR COALESCE(main.is_supplier, false) OR COALESCE(main.is_collaborator, false) THEN RETURN 0; END IF;

  FOR e IN SELECT value FROM jsonb_array_elements(l.contacts) LOOP
    CONTINUE WHEN NULLIF(e ->> 'contactId', '') IS NULL;
    -- mesma conta e mesma base de contatos do principal
    SELECT * INTO c FROM public.contacts WHERE id::text = e ->> 'contactId' AND master_id = l.master_id AND deleted_at IS NULL
       AND contact_base_id IS NOT DISTINCT FROM main.contact_base_id;
    CONTINUE WHEN NOT FOUND OR c.id = main.id OR COALESCE(c.is_supplier, false) OR COALESCE(c.is_collaborator, false);
    CONTINUE WHEN EXISTS (SELECT 1 FROM public.contact_dependents d WHERE d.parent_contact_id = main.id AND d.dependent_contact_id = c.id);
    v_kin := CASE e ->> 'role' WHEN 'mother' THEN 'Mãe' WHEN 'father' THEN 'Pai' WHEN 'debutante' THEN 'Filho(a) / Debutante'
      WHEN 'aniversariante' THEN 'Filho(a) / Aniversariante' WHEN 'noivo' THEN 'Cônjuge / Noivo(a)' WHEN 'tio' THEN 'Tio(a)'
      WHEN 'responsavel' THEN 'Responsável' WHEN 'dependent' THEN 'Dependente' ELSE 'Familiar' END;
    v_back := CASE WHEN v_kin LIKE 'Filho%' THEN 'Pai/Mãe' WHEN v_kin IN ('Mãe', 'Pai') THEN 'Filho(a) / Debutante'
      WHEN v_kin LIKE 'Cônjuge%' THEN v_kin ELSE 'Familiar' END;
    INSERT INTO public.contact_dependents (master_id, parent_contact_id, dependent_contact_id, kinship, source_lead_id)
    VALUES (l.master_id, main.id, c.id, v_kin, l.id), (l.master_id, c.id, main.id, v_back, l.id)
    ON CONFLICT (parent_contact_id, dependent_contact_id) DO NOTHING;
    GET DIAGNOSTICS v_rows = ROW_COUNT;
    CONTINUE WHEN v_rows = 0;
    v_total := v_total + 1;
    IF p_note THEN
      INSERT INTO public.lead_activities (id, lead_id, type, title, text, author_name, timestamp)
      VALUES (gen_random_uuid(), l.id, 'status_change', 'Grupo familiar',
        '"' || COALESCE(NULLIF(e ->> 'name', ''), c.name) || '" ' ||
        CASE WHEN c.created_at < now() - interval '1 minute' THEN 'já estava na base de contatos (' || c.code || ', como "' || c.name || '") e' ELSE 'entrou na base de contatos (' || c.code || ') e' END ||
        ' a partir de agora faz parte do grupo familiar de "' || main.name || '".', 'F5 System', now());
    END IF;
  END LOOP;
  RETURN v_total;
END $$;
REVOKE ALL ON FUNCTION public.f5_card_family(uuid, boolean) FROM PUBLIC, anon, authenticated;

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
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'f5_lead_family (lead %): %', NEW.id, SQLERRM;
  END;
  RETURN NULL;
END $$;
DROP TRIGGER IF EXISTS f5_leads_zzz_family ON public.leads;
CREATE TRIGGER f5_leads_zzz_family AFTER INSERT OR UPDATE OF phone, contacts, contact_id ON public.leads
  FOR EACH ROW EXECUTE FUNCTION public.f5_lead_family();

-- Curadoria das fichas antigas (idempotente). Simular: BEGIN; SELECT public.f5_backfill_lead_contacts(); ROLLBACK;
CREATE OR REPLACE FUNCTION public.f5_backfill_lead_contacts(p_master uuid DEFAULT NULL) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  r record; v_main uuid; v_list jsonb;
  v_before bigint; v_linked int := 0; v_cards int := 0; v_failed int := 0; v_family int := 0;
BEGIN
  PERFORM set_config('f5.backfill', 'on', true); -- curadoria nao enche o historico das fichas
  SELECT count(*) INTO v_before FROM public.contacts;
  FOR r IN SELECT l.id, l.master_id, l.venue_id, l.name, l.phone, l.email, l.contact_id, l.contacts FROM public.leads l
            WHERE l.master_id IS NOT NULL AND l.venue_id IS NOT NULL AND (p_master IS NULL OR l.master_id = p_master)
              AND (l.contact_id IS NULL OR (jsonb_typeof(l.contacts) = 'array' AND jsonb_array_length(l.contacts) > 0))
            ORDER BY l.created_at LOOP
    BEGIN
      v_main := COALESCE(r.contact_id, public.f5_contact_for(r.master_id, r.venue_id, r.name, r.phone, r.email));
      v_list := public.f5_card_contacts(r.master_id, r.venue_id, r.contacts);
      IF v_main IS DISTINCT FROM r.contact_id OR v_list IS DISTINCT FROM r.contacts THEN
        UPDATE public.leads SET contact_id = v_main, contacts = v_list WHERE id = r.id;
        IF v_main IS DISTINCT FROM r.contact_id THEN v_linked := v_linked + 1; END IF;
        IF v_list IS DISTINCT FROM r.contacts THEN v_cards := v_cards + 1; END IF;
      END IF;
    EXCEPTION WHEN OTHERS THEN
      v_failed := v_failed + 1;
    END;
  END LOOP;
  FOR r IN SELECT l.id FROM public.leads l
            WHERE l.contact_id IS NOT NULL AND (p_master IS NULL OR l.master_id = p_master)
              AND jsonb_typeof(l.contacts) = 'array' AND jsonb_array_length(l.contacts) > 0 LOOP
    BEGIN
      PERFORM public.f5_card_family(r.id, false);
    EXCEPTION WHEN OTHERS THEN
      v_failed := v_failed + 1;
    END;
  END LOOP;
  SELECT count(*) / 2 INTO v_family FROM public.contact_dependents d WHERE d.source_lead_id IS NOT NULL AND (p_master IS NULL OR d.master_id = p_master);
  RETURN jsonb_build_object(
    'vinculos_familiares_das_fichas', v_family,
    'contatos_criados', (SELECT count(*) FROM public.contacts) - v_before,
    'fichas_ligadas_ao_contato_principal', v_linked,
    'fichas_com_pessoas_ligadas', v_cards,
    'fichas_que_falharam', v_failed,
    'fichas_ainda_sem_contato', (SELECT count(*) FROM public.leads WHERE contact_id IS NULL AND (p_master IS NULL OR master_id = p_master)),
    'pre_cadastros_sem_numero', (SELECT count(*) FROM public.leads l, jsonb_array_elements(CASE WHEN jsonb_typeof(l.contacts) = 'array' THEN l.contacts ELSE '[]'::jsonb END) e
                                   WHERE (p_master IS NULL OR l.master_id = p_master) AND length(regexp_replace(COALESCE(e ->> 'phone', ''), '\D', '', 'g')) < 8));
END $$;
REVOKE ALL ON FUNCTION public.f5_backfill_lead_contacts(uuid) FROM PUBLIC, anon, authenticated;
