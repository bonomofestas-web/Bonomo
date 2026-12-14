-- Subfunis: um funil pode viver dentro de uma etapa de outro. Principal e subfunis valem como um só funil.

ALTER TABLE public.commercial_funnels ADD COLUMN IF NOT EXISTS parent_funnel_id UUID REFERENCES public.commercial_funnels(id) ON DELETE SET NULL;
ALTER TABLE public.commercial_funnels ADD COLUMN IF NOT EXISTS parent_stage_id TEXT;
-- funil aposentado (unificado em outro): some das telas, sem excluir
ALTER TABLE public.commercial_funnels ADD COLUMN IF NOT EXISTS is_hidden BOOLEAN NOT NULL DEFAULT false;
CREATE INDEX IF NOT EXISTS commercial_funnels_parent_idx ON public.commercial_funnels (parent_funnel_id) WHERE parent_funnel_id IS NOT NULL;

-- Mesmo Master, mesma unidade, um nível só.
CREATE OR REPLACE FUNCTION public.f5_check_subfunnel()
RETURNS TRIGGER LANGUAGE plpgsql SET search_path = public AS $$
DECLARE p public.commercial_funnels%ROWTYPE;
BEGIN
    IF NEW.parent_funnel_id IS NULL THEN
        NEW.parent_stage_id := NULL;
        RETURN NEW;
    END IF;
    SELECT * INTO p FROM commercial_funnels WHERE id = NEW.parent_funnel_id;
    IF p.id IS NULL OR p.id = NEW.id
       OR p.master_id IS DISTINCT FROM NEW.master_id
       OR p.venue_id IS DISTINCT FROM NEW.venue_id
       OR p.parent_funnel_id IS NOT NULL
       OR EXISTS (SELECT 1 FROM commercial_funnels c WHERE c.parent_funnel_id = NEW.id)
       OR NOT EXISTS (SELECT 1 FROM jsonb_array_elements(p.stages) s WHERE s ->> 'id' = NEW.parent_stage_id)
    THEN
        RAISE EXCEPTION 'Subfunil inválido: use um funil principal da mesma unidade e uma etapa dele.';
    END IF;
    RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS f5_check_subfunnel ON public.commercial_funnels;
CREATE TRIGGER f5_check_subfunnel
BEFORE INSERT OR UPDATE OF parent_funnel_id, parent_stage_id, venue_id, master_id ON public.commercial_funnels
FOR EACH ROW EXECUTE FUNCTION public.f5_check_subfunnel();

CREATE OR REPLACE FUNCTION public.f5_funnel_family(p_funnel uuid)
RETURNS uuid[] LANGUAGE sql STABLE SET search_path = public AS $$
    WITH root AS (
        SELECT COALESCE((SELECT parent_funnel_id FROM commercial_funnels WHERE id = p_funnel), p_funnel) AS id
    )
    SELECT ARRAY[p_funnel] || COALESCE(array_agg(f.id) FILTER (WHERE f.id <> p_funnel), '{}')
      FROM root r
      LEFT JOIN commercial_funnels f ON f.id = r.id OR f.parent_funnel_id = r.id
$$;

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
BEGIN
  SELECT f.master_id INTO v_master FROM public.commercial_funnels f WHERE f.id = p_funnel;
  v_family := public.f5_funnel_family(p_funnel); -- funil principal e subfunis valem como um só
  v_tail := CASE WHEN length(v_digits) >= 8 THEN right(v_digits, 8) END;

  -- Lead vinculado (dependente): a mensagem do numero dele vai para o lead principal, que continua no funil
  IF v_tail IS NOT NULL AND v_master IS NOT NULL THEN
    SELECT p.id INTO v_redirect
      FROM public.leads l JOIN public.leads p ON p.id = l.linked_parent_id AND p.master_id = l.master_id
     WHERE l.master_id = v_master AND l.linked_parent_id IS NOT NULL AND (p.funnel_id = ANY(v_family) OR p.entry_funnel_id = ANY(v_family))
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
     WHERE v_tail IS NOT NULL AND l.funnel_id = ANY(v_family) AND (l.master_id IS NULL OR v_master IS NULL)
       AND right(regexp_replace(COALESCE(l.phone, ''), '\D', '', 'g'), 8) = v_tail
    UNION ALL
    SELECT l.id, l.funnel_id, l.entry_funnel_id, l.source_id, l.master_id, l.phone, l.last_interaction_at, l.created_at, true
      FROM public.leads l
     WHERE v_lid IS NOT NULL AND (l.master_id = v_master OR l.funnel_id = ANY(v_family))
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
     WHERE l.master_id = v_master AND (l.funnel_id = ANY(v_family) OR l.entry_funnel_id = ANY(v_family))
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

-- Vale para qualquer gravação (tela, agente, webhook): a etapa-mãe leva ao subfunil,
-- e uma etapa que só existe no principal devolve o lead para ele.
CREATE OR REPLACE FUNCTION public.f5_route_subfunnel()
RETURNS TRIGGER LANGUAGE plpgsql SET search_path = public AS $$
DECLARE
    own public.commercial_funnels%ROWTYPE;
    sub public.commercial_funnels%ROWTYPE;
BEGIN
    IF NEW.stage IS NOT DISTINCT FROM OLD.stage AND NEW.funnel_id IS NOT DISTINCT FROM OLD.funnel_id THEN
        RETURN NEW;
    END IF;
    SELECT * INTO own FROM commercial_funnels WHERE id = NEW.funnel_id;
    IF own.id IS NULL THEN
        RETURN NEW;
    END IF;
    IF own.parent_funnel_id IS NULL THEN
        SELECT * INTO sub FROM commercial_funnels
         WHERE parent_funnel_id = own.id AND parent_stage_id = NEW.stage LIMIT 1;
        IF sub.id IS NOT NULL THEN
            NEW.funnel_id := sub.id;
            NEW.stage := COALESCE(
                (SELECT s ->> 'id' FROM jsonb_array_elements(sub.stages) s WHERE s ->> 'id' = sub.parent_stage_id),
                (SELECT s ->> 'id' FROM jsonb_array_elements(sub.stages) WITH ORDINALITY x(s, n)
                  WHERE COALESCE(s ->> 'isWon', 'false') <> 'true' AND COALESCE(s ->> 'isLoss', 'false') <> 'true'
                    AND s ->> 'id' NOT IN ('new_lead', 'onboarding') ORDER BY n LIMIT 1),
                'new_lead');
        END IF;
    ELSIF NOT EXISTS (SELECT 1 FROM jsonb_array_elements(own.stages) s WHERE s ->> 'id' = NEW.stage)
      AND EXISTS (SELECT 1 FROM commercial_funnels p, jsonb_array_elements(p.stages) s
                   WHERE p.id = own.parent_funnel_id AND s ->> 'id' = NEW.stage)
    THEN
        NEW.funnel_id := own.parent_funnel_id;
    END IF;
    RETURN NEW;
END $$;

-- Roda antes da trava de NOVO LEAD (ordem alfabética dos gatilhos).
DROP TRIGGER IF EXISTS f5_route_subfunnel ON public.leads;
CREATE TRIGGER f5_route_subfunnel
BEFORE UPDATE ON public.leads
FOR EACH ROW EXECUTE FUNCTION public.f5_route_subfunnel();
