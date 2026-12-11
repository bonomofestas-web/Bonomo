-- Grupo familiar: o papel 'noiva' vale como conjuge, igual a 'noivo'. Idempotente.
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
      WHEN 'aniversariante' THEN 'Filho(a) / Aniversariante' WHEN 'noivo' THEN 'Cônjuge / Noivo(a)' WHEN 'noiva' THEN 'Cônjuge / Noivo(a)' WHEN 'tio' THEN 'Tio(a)'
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
