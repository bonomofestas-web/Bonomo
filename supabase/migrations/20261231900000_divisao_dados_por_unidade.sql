-- Divisão de dados por unidade: o que é de uma unidade fica nela.
-- 1) Corrige leads gravados com a unidade errada (importação do Kommo): a unidade do lead é a do funil dele.
-- 2) Mensagem que chega procura card só na unidade do funil (mesmo número em unidades diferentes = fichas diferentes).
-- 3) Mensagem rápida sempre tem unidade; as antigas sem unidade são vinculadas pelo texto/autor.

UPDATE public.leads l
   SET venue_id = f.venue_id
  FROM public.commercial_funnels f
 WHERE f.id = l.funnel_id AND f.venue_id IS NOT NULL
   AND COALESCE(cardinality(f.shared_venue_ids), 0) <= 1
   AND l.venue_id IS DISTINCT FROM f.venue_id
   AND (l.master_id IS NULL OR f.master_id IS NULL OR l.master_id = f.master_id);

CREATE OR REPLACE FUNCTION public.wa_find_lead(p_funnel uuid, p_source uuid, p_phone text, p_lid text DEFAULT NULL)
RETURNS uuid
LANGUAGE plpgsql STABLE SET search_path = public AS $$
DECLARE
  v_master uuid;
  v_family uuid[];
  v_key text := public.phone_match_key(p_phone);
  v_digits text := regexp_replace(COALESCE(p_phone, ''), '\D', '', 'g');
  v_tail text;
  v_lid text := NULLIF(p_lid, '');
  v_found uuid;
  v_redirect uuid;
  v_rank int;
  v_contact uuid;
  v_venue uuid;
BEGIN
  SELECT f.master_id,
         -- funil de uma unidade só: a conversa só procura card dessa unidade (cada unidade tem a sua base)
         CASE WHEN COALESCE(cardinality(f.shared_venue_ids), 0) <= 1 THEN f.venue_id END
    INTO v_master, v_venue
    FROM public.commercial_funnels f WHERE f.id = p_funnel;
  v_family := public.f5_funnel_family(p_funnel); -- funil principal e subfunis valem como um só
  v_tail := CASE WHEN length(v_digits) >= 8 THEN right(v_digits, 8) END;

  -- Lead vinculado (dependente): a mensagem do numero dele vai para o lead principal, que continua no funil
  IF v_tail IS NOT NULL AND v_master IS NOT NULL THEN
    SELECT p.id INTO v_redirect
      FROM public.leads l JOIN public.leads p ON p.id = l.linked_parent_id AND p.master_id = l.master_id
     WHERE l.master_id = v_master AND (v_venue IS NULL OR l.venue_id = v_venue) AND l.linked_parent_id IS NOT NULL AND (p.funnel_id = ANY(v_family) OR p.entry_funnel_id = ANY(v_family))
       AND right(regexp_replace(COALESCE(l.phone, ''), '\D', '', 'g'), 8) = v_tail
       AND (v_key IS NULL OR public.phone_match_key(l.phone) IS NULL OR public.phone_match_key(l.phone) = v_key)
     ORDER BY l.linked_at DESC NULLS LAST LIMIT 1;
    IF v_redirect IS NOT NULL THEN RETURN v_redirect; END IF;
  END IF;

  WITH candidates AS (
    SELECT l.id, l.funnel_id, l.entry_funnel_id, l.source_id, l.master_id, l.phone, l.last_interaction_at, l.created_at, false AS by_lid
      FROM public.leads l
     WHERE v_tail IS NOT NULL AND l.master_id = v_master AND (v_venue IS NULL OR l.venue_id = v_venue)
       AND right(regexp_replace(COALESCE(l.phone, ''), '\D', '', 'g'), 8) = v_tail
    UNION ALL
    -- funil antigo sem master_id: continua valendo só dentro do próprio funil
    SELECT l.id, l.funnel_id, l.entry_funnel_id, l.source_id, l.master_id, l.phone, l.last_interaction_at, l.created_at, false
      FROM public.leads l
     WHERE v_tail IS NOT NULL AND l.funnel_id = ANY(v_family) AND (l.master_id IS NULL OR v_master IS NULL)
       AND right(regexp_replace(COALESCE(l.phone, ''), '\D', '', 'g'), 8) = v_tail
    UNION ALL
    SELECT l.id, l.funnel_id, l.entry_funnel_id, l.source_id, l.master_id, l.phone, l.last_interaction_at, l.created_at, true
      FROM public.leads l
     WHERE v_lid IS NOT NULL AND (l.master_id = v_master OR l.funnel_id = ANY(v_family)) AND (v_venue IS NULL OR l.venue_id = v_venue)
       AND (l.custom_field_values ->> 'whatsappLid' = v_lid OR l.custom_field_values ->> 'whatsapp_lid' = v_lid)
  ), ranked AS (
    SELECT c.id, c.last_interaction_at, c.created_at,
      CASE
        WHEN c.funnel_id = ANY(v_family) THEN 1         -- funil atual + número
        WHEN c.entry_funnel_id = ANY(v_family) THEN 2   -- origem + número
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
     WHERE l.master_id = v_master AND (v_venue IS NULL OR l.venue_id = v_venue) AND (l.funnel_id = ANY(v_family) OR l.entry_funnel_id = ANY(v_family))
       AND l.funnel_id IS NOT NULL AND l.linked_parent_id IS NULL AND COALESCE(l.is_archived, false) = false
       AND jsonb_typeof(l.contacts) = 'array'
       AND EXISTS (
         SELECT 1 FROM jsonb_array_elements(l.contacts) c
          WHERE right(regexp_replace(COALESCE(c ->> 'phone', ''), '\D', '', 'g'), 8) = v_tail
            AND (v_key IS NULL OR public.phone_match_key(c ->> 'phone') IS NULL OR public.phone_match_key(c ->> 'phone') = v_key))
     ORDER BY (l.funnel_id = ANY(v_family)) DESC, l.last_interaction_at DESC NULLS LAST, l.created_at DESC
     LIMIT 1;
    IF v_contact IS NOT NULL THEN RETURN v_contact; END IF;
  END IF;

  RETURN v_found;
END $$;

-- Mensagens rápidas: unidade obrigatória
UPDATE public.quick_messages q SET venue_id = v.id
  FROM public.venues v
 WHERE q.venue_id IS NULL AND q.master_id IS NOT NULL AND v.master_id = q.master_id
   AND v.name ILIKE CASE
         WHEN q.keyword ILIKE '%viena%' THEN '%viena%'
         ELSE '%realizar%' END;

-- Sem pista no texto: a primeira unidade do autor; senão a primeira do Master
UPDATE public.quick_messages q SET venue_id = COALESCE(
    (SELECT c.venue_ids[1] FROM public.collaborators c WHERE c.name = q.created_by AND c.master_id = q.master_id AND cardinality(c.venue_ids) > 0 LIMIT 1),
    (SELECT v.id FROM public.venues v WHERE v.master_id = q.master_id ORDER BY v.created_at NULLS LAST, v.name LIMIT 1))
 WHERE q.venue_id IS NULL AND q.master_id IS NOT NULL;

CREATE OR REPLACE FUNCTION public.f5_quick_message_needs_venue()
RETURNS TRIGGER LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF NEW.master_id IS NOT NULL AND NEW.venue_id IS NULL THEN
    RAISE EXCEPTION 'Mensagem rápida precisa de uma unidade';
  END IF;
  IF NEW.venue_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.venues v WHERE v.id = NEW.venue_id AND v.master_id IS NOT DISTINCT FROM NEW.master_id) THEN
    RAISE EXCEPTION 'A unidade da mensagem rápida não pertence a este Master';
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS f5_quick_message_needs_venue ON public.quick_messages;
CREATE TRIGGER f5_quick_message_needs_venue
BEFORE INSERT OR UPDATE OF venue_id, master_id ON public.quick_messages
FOR EACH ROW EXECUTE FUNCTION public.f5_quick_message_needs_venue();
