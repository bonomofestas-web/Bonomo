-- Lead x contato: um lead (negociacao) pode ter varios numeros. 1) mensagem de um numero que e contato de uma ficha cai
-- nela; 2) ao unir leads, os compromissos tambem se juntam (sem visita/degustacao repetida). Escopado por master_id.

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
  v_rank int;
  v_contact uuid;
BEGIN
  SELECT f.master_id INTO v_master FROM public.commercial_funnels f WHERE f.id = p_funnel;
  v_tail := CASE WHEN length(v_digits) >= 8 THEN right(v_digits, 8) END;

  -- Lead vinculado (dependente): a mensagem do numero dele vai para o lead principal, que continua no funil
  IF v_tail IS NOT NULL AND v_master IS NOT NULL THEN
    SELECT p.id INTO v_redirect
      FROM public.leads l JOIN public.leads p ON p.id = l.linked_parent_id AND p.master_id = l.master_id
     WHERE l.master_id = v_master AND l.linked_parent_id IS NOT NULL AND (p.funnel_id = p_funnel OR p.entry_funnel_id = p_funnel)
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
  SELECT r.id, r.rank INTO v_found, v_rank FROM ranked r
   WHERE r.rank IS NOT NULL
   ORDER BY r.rank, r.last_interaction_at DESC NULLS LAST, r.created_at DESC
   LIMIT 1;

  -- Lead e a negociacao; contato e uma pessoa/numero dentro dela. Sem card proprio deste numero no funil, a mensagem
  -- de um contato da ficha cai no lead dele (em vez de abrir um lead novo).
  IF v_rank IS DISTINCT FROM 1 AND v_tail IS NOT NULL AND v_master IS NOT NULL THEN
    SELECT l.id INTO v_contact FROM public.leads l
     WHERE l.master_id = v_master AND (l.funnel_id = p_funnel OR l.entry_funnel_id = p_funnel)
       AND l.funnel_id IS NOT NULL AND l.linked_parent_id IS NULL AND COALESCE(l.is_archived, false) = false
       AND jsonb_typeof(l.contacts) = 'array'
       AND EXISTS (
         SELECT 1 FROM jsonb_array_elements(l.contacts) c
          WHERE right(regexp_replace(COALESCE(c ->> 'phone', ''), '\D', '', 'g'), 8) = v_tail
            AND (v_key IS NULL OR public.phone_match_key(c ->> 'phone') IS NULL OR public.phone_match_key(c ->> 'phone') = v_key))
     ORDER BY (l.funnel_id = p_funnel) DESC, l.last_interaction_at DESC NULLS LAST, l.created_at DESC
     LIMIT 1;
    IF v_contact IS NOT NULL THEN RETURN v_contact; END IF;
  END IF;

  RETURN v_found;
END $$;
REVOKE ALL ON FUNCTION public.wa_find_lead(uuid, uuid, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.wa_find_lead(uuid, uuid, text, text) TO service_role;

CREATE OR REPLACE FUNCTION public.f5_merge_linked_commitments() RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  UPDATE public.leads SET
         visit_commitment = COALESCE(visit_commitment, NEW.visit_commitment),
         tasting_commitment = COALESCE(tasting_commitment, NEW.tasting_commitment)
   WHERE id = NEW.linked_parent_id AND master_id = NEW.master_id;
  -- mesmo compromisso marcado nas duas fichas (mesmo tipo, dia e hora): fica um so
  DELETE FROM public.appointments a USING public.appointments b
   WHERE a.lead_id = NEW.linked_parent_id AND b.lead_id = a.lead_id AND a.status = 'scheduled' AND b.status = 'scheduled'
     AND a.category = b.category AND a.date = b.date AND a.time = b.time AND a.id > b.id;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_f5_merge_linked_commitments ON public.leads;
CREATE TRIGGER trg_f5_merge_linked_commitments AFTER UPDATE OF linked_parent_id ON public.leads FOR EACH ROW
  WHEN (NEW.linked_parent_id IS NOT NULL AND OLD.linked_parent_id IS DISTINCT FROM NEW.linked_parent_id)
  EXECUTE FUNCTION public.f5_merge_linked_commitments();
