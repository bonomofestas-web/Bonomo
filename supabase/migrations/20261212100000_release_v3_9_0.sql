-- Release v3.9.0: tudo o que falta no banco de producao, em um unico arquivo (8 partes, na ordem).
-- Rodar ANTES de publicar o codigo, fora do horario de pico (ha preenchimento de dados em leads).
-- Idempotente e em uma transacao: se algo falhar, nada e aplicado.

BEGIN;

-- ============================================================================
-- Parte: 20261208100000_lead_entry_funnel
-- ============================================================================

-- O card acompanha a origem: o lead guarda o funil de entrada e a mensagem recebida segue o card,
-- mesmo depois de movido de funil. Idempotente.

ALTER TABLE public.leads ADD COLUMN IF NOT EXISTS entry_funnel_id uuid;

-- preenchimento sem disparar os gatilhos do lead (não pode mexer em updated_at nem em agente)
ALTER TABLE public.leads DISABLE TRIGGER USER;
UPDATE public.leads l SET entry_funnel_id = COALESCE(
    (SELECT f.id FROM public.sources s
       JOIN public.commercial_funnels f ON f.id::text = s.funnel_id
      WHERE s.id = l.source_id AND f.master_id = l.master_id),
    l.funnel_id)
 WHERE l.entry_funnel_id IS NULL;
ALTER TABLE public.leads ENABLE TRIGGER USER;

CREATE INDEX IF NOT EXISTS idx_leads_master_entry_funnel ON public.leads (master_id, entry_funnel_id);
CREATE INDEX IF NOT EXISTS idx_leads_master_phone_tail
  ON public.leads (master_id, (right(regexp_replace(COALESCE(phone, ''), '\D', '', 'g'), 8)));

-- Funil de entrada é gravado uma vez e não muda; nunca aponta para funil de outro Master.
-- (o nome "zz" faz rodar depois do f5_leads_tenant_guard, que completa o master_id)
CREATE OR REPLACE FUNCTION public.f5_leads_entry_funnel() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND OLD.entry_funnel_id IS NOT NULL THEN
    NEW.entry_funnel_id := OLD.entry_funnel_id;
    RETURN NEW;
  END IF;
  IF NEW.entry_funnel_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.commercial_funnels f WHERE f.id = NEW.entry_funnel_id AND f.master_id = NEW.master_id
  ) THEN
    NEW.entry_funnel_id := NULL;
  END IF;
  IF NEW.entry_funnel_id IS NULL THEN
    SELECT f.id INTO NEW.entry_funnel_id FROM public.sources s
      JOIN public.commercial_funnels f ON f.id::text = s.funnel_id
     WHERE s.id = NEW.source_id AND f.master_id = NEW.master_id;
    NEW.entry_funnel_id := COALESCE(NEW.entry_funnel_id, NEW.funnel_id);
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS f5_leads_zz_entry_funnel ON public.leads;
CREATE TRIGGER f5_leads_zz_entry_funnel BEFORE INSERT OR UPDATE ON public.leads
  FOR EACH ROW EXECUTE FUNCTION public.f5_leads_entry_funnel();

-- Em qual card cai a mensagem que chegou no número p_source (origem do funil p_funnel):
--   1) card que está no funil da origem
--   2) card que ENTROU por esse funil, esteja onde estiver
--   3) card que já conversou por esse número
-- Empate: interação mais recente. Sempre dentro do mesmo Master.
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
BEGIN
  SELECT f.master_id INTO v_master FROM public.commercial_funnels f WHERE f.id = p_funnel;
  v_tail := CASE WHEN length(v_digits) >= 8 THEN right(v_digits, 8) END;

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
        WHEN c.funnel_id = p_funnel THEN 1
        WHEN c.entry_funnel_id = p_funnel THEN 2
        WHEN p_source IS NOT NULL AND (c.source_id = p_source OR EXISTS (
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

-- Criação atômica usa a mesma regra de busca
CREATE OR REPLACE FUNCTION public.wa_insert_lead_if_absent(p_lead jsonb, p_lid text DEFAULT NULL)
RETURNS TABLE (lead_id uuid, created boolean)
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  v_funnel uuid := NULLIF(p_lead ->> 'funnel_id', '')::uuid;
  v_key text := public.phone_match_key(p_lead ->> 'phone');
  v_existing uuid;
  v_cols text;
  v_new uuid;
BEGIN
  IF v_funnel IS NULL THEN
    RAISE EXCEPTION 'funnel_id obrigatório';
  END IF;

  -- Trava funil de entrada + número (ou LID) até o fim da transação
  PERFORM pg_advisory_xact_lock(hashtext('wa_lead:' || v_funnel::text || ':' || COALESCE(v_key, NULLIF(p_lid, ''), p_lead ->> 'phone', '')));

  v_existing := public.wa_find_lead(v_funnel, NULLIF(p_lead ->> 'source_id', '')::uuid, p_lead ->> 'phone', p_lid);

  IF v_existing IS NOT NULL THEN
    RETURN QUERY SELECT v_existing, false;
    RETURN;
  END IF;

  -- Insere só as colunas enviadas (as demais ficam com o valor padrão da tabela)
  SELECT string_agg(format('%I', c.column_name), ', ')
    INTO v_cols
    FROM information_schema.columns c
   WHERE c.table_schema = 'public' AND c.table_name = 'leads'
     AND p_lead ? c.column_name;

  EXECUTE format('INSERT INTO public.leads (%1$s) SELECT %1$s FROM jsonb_populate_record(NULL::public.leads, $1) RETURNING id', v_cols)
    INTO v_new
    USING p_lead;

  RETURN QUERY SELECT v_new, true;
END;
$$;
REVOKE ALL ON FUNCTION public.wa_insert_lead_if_absent(jsonb, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.wa_insert_lead_if_absent(jsonb, text) TO service_role;

-- ============================================================================
-- Parte: 20261208110000_attendant_numbers_and_agent_wheel
-- ============================================================================

-- Número prioritário por atendente, esteira de agentes por funil/unidade e comparativo humano x agente. Idempotente.

CREATE TABLE IF NOT EXISTS public.funnel_attendant_numbers (
  funnel_id uuid NOT NULL REFERENCES public.commercial_funnels(id) ON DELETE CASCADE,
  collaborator_id uuid NOT NULL REFERENCES public.collaborators(id) ON DELETE CASCADE,
  source_id uuid NOT NULL REFERENCES public.sources(id) ON DELETE CASCADE,
  master_id uuid NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (funnel_id, collaborator_id)
);

CREATE TABLE IF NOT EXISTS public.funnel_attendance_config (
  funnel_id uuid NOT NULL REFERENCES public.commercial_funnels(id) ON DELETE CASCADE,
  venue_id uuid NOT NULL REFERENCES public.venues(id) ON DELETE CASCADE,
  master_id uuid NOT NULL,
  wheel text[] NOT NULL DEFAULT '{}',               -- cada posição: 'human' ou o id de um agente
  on_move text NOT NULL DEFAULT 'keep' CHECK (on_move IN ('keep', 'reroll', 'agent')),
  on_move_agent uuid,
  counter bigint NOT NULL DEFAULT 0,
  sdr_human_counter bigint NOT NULL DEFAULT 0,
  sdr_agent_counter bigint NOT NULL DEFAULT 0,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (funnel_id, venue_id)
);

-- Quem COMEÇOU o atendimento (base do comparativo; não muda com transferência)
CREATE TABLE IF NOT EXISTS public.lead_attendance (
  lead_id uuid NOT NULL REFERENCES public.leads(id) ON DELETE CASCADE,
  funnel_id uuid NOT NULL REFERENCES public.commercial_funnels(id) ON DELETE CASCADE,
  master_id uuid NOT NULL,
  starter text NOT NULL CHECK (starter IN ('human', 'agent')),
  agent_id uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (lead_id, funnel_id)
);
CREATE INDEX IF NOT EXISTS idx_lead_attendance_funnel ON public.lead_attendance (master_id, funnel_id, created_at);

-- Isolamento: funil, unidade, pessoa e número têm de ser do mesmo Master
CREATE OR REPLACE FUNCTION public.f5_attendance_tenant_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE j jsonb := to_jsonb(NEW); m uuid;
BEGIN
  SELECT master_id INTO m FROM public.commercial_funnels WHERE id = NEW.funnel_id;
  IF m IS DISTINCT FROM NEW.master_id THEN RAISE EXCEPTION '[isolamento] funil de outro Master' USING errcode = '42501'; END IF;
  IF j ? 'venue_id' AND NOT EXISTS (SELECT 1 FROM public.venues v WHERE v.id = (j->>'venue_id')::uuid AND v.master_id = m) THEN
    RAISE EXCEPTION '[isolamento] unidade de outro Master' USING errcode = '42501';
  END IF;
  IF j ? 'collaborator_id' AND NOT EXISTS (SELECT 1 FROM public.collaborators c WHERE c.id = (j->>'collaborator_id')::uuid AND COALESCE(c.master_id, c.id) = m) THEN
    RAISE EXCEPTION '[isolamento] atendente de outro Master' USING errcode = '42501';
  END IF;
  IF j ? 'source_id' AND NOT EXISTS (SELECT 1 FROM public.sources s WHERE s.id = (j->>'source_id')::uuid AND s.master_id = m) THEN
    RAISE EXCEPTION '[isolamento] número de outro Master' USING errcode = '42501';
  END IF;
  RETURN NEW;
END $$;

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['funnel_attendant_numbers', 'funnel_attendance_config', 'lead_attendance'] LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS %I ON public.%I', t || '_guard', t);
    EXECUTE format('CREATE TRIGGER %I BEFORE INSERT OR UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.f5_attendance_tenant_guard()', t || '_guard', t);
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('REVOKE ALL ON public.%I FROM anon', t);
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', t || '_tenant', t);
  END LOOP;
END $$;
CREATE POLICY funnel_attendant_numbers_tenant ON public.funnel_attendant_numbers FOR ALL TO authenticated
  USING (master_id = public.f5_current_master_id()) WITH CHECK (master_id = public.f5_current_master_id());
CREATE POLICY funnel_attendance_config_tenant ON public.funnel_attendance_config FOR ALL TO authenticated
  USING (master_id = public.f5_current_master_id()) WITH CHECK (master_id = public.f5_current_master_id());
CREATE POLICY lead_attendance_tenant ON public.lead_attendance FOR SELECT TO authenticated
  USING (master_id = public.f5_current_master_id());

-- agente ativo, do mesmo Master e que atende o funil
CREATE OR REPLACE FUNCTION public.f5_agent_serves(p_agent text, p_master uuid, p_funnel uuid) RETURNS uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT id FROM public.collaborators
   WHERE id::text = p_agent AND master_id = p_master AND is_agent AND COALESCE(active, true) AND p_funnel = ANY (agent_funnel_ids)
$$;
REVOKE ALL ON FUNCTION public.f5_agent_serves(text, uuid, uuid) FROM PUBLIC, anon, authenticated;

-- Esteira: decide quem começa o lead novo e, no rodízio de SDR, usa um contador para cada tipo de posição
CREATE OR REPLACE FUNCTION public.f5_attendance_decide(p_lead uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  l record; c public.funnel_attendance_config; f record;
  v_slot text; v_agent uuid; v_pos bigint; v_ids text[]; v_mode text; v_vcfg jsonb; v_sdr record;
BEGIN
  SELECT id, master_id, funnel_id, venue_id, source_id, sdr_id INTO l FROM leads WHERE id = p_lead;
  UPDATE funnel_attendance_config SET counter = counter + 1
   WHERE funnel_id = l.funnel_id AND venue_id = l.venue_id AND master_id = l.master_id AND cardinality(wheel) > 0
   RETURNING * INTO c;
  IF c.funnel_id IS NULL THEN RETURN; END IF;

  v_slot := c.wheel[1 + ((c.counter - 1) % cardinality(c.wheel))::int];
  -- cadastro manual (sem origem) sempre começa com humano
  IF v_slot <> 'human' AND l.source_id IS NOT NULL THEN v_agent := f5_agent_serves(v_slot, l.master_id, l.funnel_id); END IF;

  INSERT INTO lead_attendance (lead_id, funnel_id, master_id, starter, agent_id)
  VALUES (l.id, l.funnel_id, l.master_id, CASE WHEN v_agent IS NULL THEN 'human' ELSE 'agent' END, v_agent)
  ON CONFLICT (lead_id, funnel_id) DO UPDATE SET starter = excluded.starter, agent_id = excluded.agent_id;

  IF v_agent IS NOT NULL THEN
    INSERT INTO agent_lead_state (lead_id, master_id, agent_id, owner, state, reason)
    VALUES (l.id, l.master_id, v_agent, 'bot', 'waiting', 'esteira')
    ON CONFLICT (lead_id) DO NOTHING;
  END IF;

  IF l.source_id IS NULL THEN RETURN; END IF;
  SELECT distribution_mode, to_jsonb(assigned_sdr_ids) AS sdrs, venue_distribution_config AS vdc INTO f FROM commercial_funnels WHERE id = l.funnel_id;
  v_vcfg := f.vdc -> (l.venue_id::text);
  v_mode := COALESCE(v_vcfg ->> 'distributionMode', 'inherit');
  IF v_mode = 'inherit' THEN v_mode := f.distribution_mode; v_vcfg := jsonb_build_object('assignedSdrIds', f.sdrs); END IF;
  IF v_mode IS DISTINCT FROM 'round_robin' THEN RETURN; END IF;

  -- repetições na lista são o peso de cada SDR
  SELECT array_agg(x.id ORDER BY x.ord) INTO v_ids
    FROM jsonb_array_elements_text(CASE WHEN jsonb_typeof(v_vcfg -> 'assignedSdrIds') = 'array' THEN v_vcfg -> 'assignedSdrIds' ELSE '[]'::jsonb END)
         WITH ORDINALITY x(id, ord)
    JOIN collaborators p ON p.id::text = x.id AND COALESCE(p.active, true) AND NOT COALESCE(p.is_agent, false)
                        AND COALESCE(p.master_id, p.id) = l.master_id;
  IF v_ids IS NULL THEN RETURN; END IF;

  IF v_agent IS NULL THEN
    UPDATE funnel_attendance_config SET sdr_human_counter = sdr_human_counter + 1
     WHERE funnel_id = l.funnel_id AND venue_id = l.venue_id RETURNING sdr_human_counter INTO v_pos;
  ELSE
    UPDATE funnel_attendance_config SET sdr_agent_counter = sdr_agent_counter + 1
     WHERE funnel_id = l.funnel_id AND venue_id = l.venue_id RETURNING sdr_agent_counter INTO v_pos;
  END IF;
  SELECT id, name INTO v_sdr FROM collaborators WHERE id::text = v_ids[1 + ((v_pos - 1) % cardinality(v_ids))::int];
  UPDATE leads SET sdr_id = v_sdr.id, sdr_name = v_sdr.name, assigned_to = v_sdr.name WHERE id = l.id;
END $$;
REVOKE ALL ON FUNCTION public.f5_attendance_decide(uuid) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.f5_has_wheel(p_funnel uuid, p_venue uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM public.funnel_attendance_config WHERE funnel_id = p_funnel AND venue_id = p_venue AND cardinality(wheel) > 0)
$$;
REVOKE ALL ON FUNCTION public.f5_has_wheel(uuid, uuid) FROM PUBLIC, anon, authenticated;

-- Funil com esteira: só a esteira entrega lead a agente. Sem esteira, vale o revezamento antigo.
CREATE OR REPLACE FUNCTION public.f5_agent_assign(p_lead UUID)
RETURNS public.agent_lead_state LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_row public.agent_lead_state;
  v_master UUID; v_funnel UUID; v_venue UUID;
  v_agents UUID[]; v_counter BIGINT; v_agent UUID; v_human BOOLEAN;
BEGIN
  SELECT * INTO v_row FROM agent_lead_state WHERE lead_id = p_lead;
  IF FOUND THEN RETURN v_row; END IF;
  SELECT master_id, funnel_id, venue_id INTO v_master, v_funnel, v_venue FROM leads WHERE id = p_lead AND NOT COALESCE(is_archived, false);
  IF v_master IS NULL OR v_funnel IS NULL OR f5_has_wheel(v_funnel, v_venue) THEN RETURN NULL; END IF;
  SELECT array_agg(id ORDER BY created_at, id) INTO v_agents FROM collaborators
   WHERE master_id = v_master AND is_agent AND COALESCE(active, true) AND v_funnel = ANY (agent_funnel_ids);
  IF v_agents IS NULL THEN RETURN NULL; END IF;
  INSERT INTO agent_rotation (funnel_id, counter) VALUES (v_funnel, 1)
    ON CONFLICT (funnel_id) DO UPDATE SET counter = agent_rotation.counter + 1
    RETURNING counter INTO v_counter;
  v_agent := v_agents[1 + ((v_counter - 1) % array_length(v_agents, 1))::int];
  v_human := EXISTS (SELECT 1 FROM lead_activities a WHERE a.lead_id = p_lead AND f5_is_human_activity(a.type, a.title, a.author_id, a.metadata));
  INSERT INTO agent_lead_state (lead_id, master_id, agent_id, owner, state, reason)
  VALUES (p_lead, v_master, v_agent, CASE WHEN v_human THEN 'human' ELSE 'bot' END,
          CASE WHEN v_human THEN 'human' ELSE 'waiting' END, CASE WHEN v_human THEN 'historico_humano' ELSE NULL END)
  ON CONFLICT (lead_id) DO NOTHING;
  SELECT * INTO v_row FROM agent_lead_state WHERE lead_id = p_lead;
  RETURN v_row;
END $$;

-- "Devolver ao agente" continua valendo em funil com esteira, mesmo para lead que começou com humano
CREATE OR REPLACE FUNCTION public.f5_agent_release(p_lead UUID, p_agent UUID DEFAULT NULL)
RETURNS public.agent_lead_state LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v public.agent_lead_state; l RECORD; v_pick UUID;
BEGIN
  SELECT id, master_id, funnel_id INTO l FROM leads WHERE id = p_lead AND master_id = f5_current_master_id();
  IF NOT FOUND THEN RAISE EXCEPTION 'Lead nao encontrado.'; END IF;
  PERFORM f5_agent_assign(p_lead);
  SELECT * INTO v FROM agent_lead_state WHERE lead_id = p_lead;
  v_pick := COALESCE(p_agent, v.agent_id, (SELECT id FROM collaborators WHERE master_id = l.master_id AND is_agent AND COALESCE(active, true)
                                            AND l.funnel_id = ANY (agent_funnel_ids) ORDER BY created_at, id LIMIT 1));
  IF v_pick IS NULL OR f5_agent_serves(v_pick::text, l.master_id, l.funnel_id) IS NULL THEN
    RAISE EXCEPTION 'Agente indisponivel para este funil.';
  END IF;
  INSERT INTO agent_lead_state (lead_id, master_id, agent_id, owner, state, reason)
  VALUES (p_lead, l.master_id, v_pick, 'bot', 'waiting', 'liberado')
  ON CONFLICT (lead_id) DO UPDATE SET agent_id = excluded.agent_id, owner = 'bot', state = 'waiting', reason = 'liberado',
    task_id = NULL, cause_activity_id = NULL, taken_by = NULL, queued_at = NULL, since = now(), updated_at = now();
  SELECT * INTO v FROM agent_lead_state WHERE lead_id = p_lead;
  RETURN v;
END $$;

CREATE OR REPLACE FUNCTION public.f5_agent_on_lead() RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_role TEXT; c public.funnel_attendance_config; v_agent UUID;
BEGIN
  BEGIN
    IF TG_OP = 'INSERT' THEN
      IF f5_has_wheel(NEW.funnel_id, NEW.venue_id) THEN PERFORM f5_attendance_decide(NEW.id);
      ELSE PERFORM f5_agent_assign(NEW.id);
      END IF;
      RETURN NEW;
    END IF;
    IF NEW.funnel_id IS DISTINCT FROM OLD.funnel_id THEN
      SELECT * INTO c FROM funnel_attendance_config WHERE funnel_id = NEW.funnel_id AND venue_id = NEW.venue_id AND master_id = NEW.master_id;
      IF c.on_move = 'agent' THEN v_agent := f5_agent_serves(c.on_move_agent::text, NEW.master_id, NEW.funnel_id); END IF;
      -- o vínculo antigo cai se o funil novo manda trocar ou se o agente não atende o funil novo
      DELETE FROM agent_lead_state s USING collaborators a
       WHERE s.lead_id = NEW.id AND a.id = s.agent_id
         AND (c.on_move = 'reroll' OR v_agent IS NOT NULL OR NOT COALESCE(NEW.funnel_id = ANY (a.agent_funnel_ids), false));
      IF FOUND THEN UPDATE agent_queue SET status = 'canceled', finished_at = now() WHERE lead_id = NEW.id AND status IN ('queued', 'active'); END IF;
      IF v_agent IS NOT NULL THEN
        INSERT INTO agent_lead_state (lead_id, master_id, agent_id, owner, state, reason)
        VALUES (NEW.id, NEW.master_id, v_agent, 'bot', 'waiting', 'movido') ON CONFLICT (lead_id) DO NOTHING;
        INSERT INTO lead_attendance (lead_id, funnel_id, master_id, starter, agent_id)
        VALUES (NEW.id, NEW.funnel_id, NEW.master_id, 'agent', v_agent) ON CONFLICT (lead_id, funnel_id) DO NOTHING;
      ELSIF c.on_move = 'reroll' THEN
        IF f5_has_wheel(NEW.funnel_id, NEW.venue_id) THEN PERFORM f5_attendance_decide(NEW.id); ELSE PERFORM f5_agent_assign(NEW.id); END IF;
      ELSIF c.funnel_id IS NULL THEN
        PERFORM f5_agent_assign(NEW.id);
      END IF;
      RETURN NEW;
    END IF;
    v_role := COALESCE(NULLIF(current_setting('request.jwt.claims', true), '')::jsonb->>'role', '');
    IF v_role = 'authenticated' AND (
         NEW.stage IS DISTINCT FROM OLD.stage OR NEW.event_type IS DISTINCT FROM OLD.event_type
      OR NEW.event_date IS DISTINCT FROM OLD.event_date OR NEW.estimated_guests IS DISTINCT FROM OLD.estimated_guests
      OR NEW.desired_period IS DISTINCT FROM OLD.desired_period OR NEW.temperature IS DISTINCT FROM OLD.temperature
      OR NEW.notes IS DISTINCT FROM OLD.notes OR NEW.closer_id IS DISTINCT FROM OLD.closer_id
      OR (NEW.name IS DISTINCT FROM OLD.name AND COALESCE(OLD.name, '') ~ '[[:alpha:]]')
    ) THEN
      PERFORM f5_agent_set_human(NEW.id, 'trabalho') FROM agent_lead_state WHERE lead_id = NEW.id AND owner = 'bot';
    END IF;
  EXCEPTION WHEN OTHERS THEN RAISE WARNING 'f5_agent_on_lead: %', SQLERRM;
  END;
  RETURN NEW;
END $$;

-- Comparativo humano x agente (só do próprio Master)
CREATE OR REPLACE FUNCTION public.f5_attendance_report(p_funnel uuid, p_venue uuid, p_days integer DEFAULT 30)
RETURNS TABLE (starter text, agent_name text, leads bigint, replied bigint, visits bigint, contracts bigint, handoffs bigint, first_reply_minutes numeric)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  WITH base AS (
    SELECT a.lead_id, a.starter, a.agent_id FROM lead_attendance a JOIN leads l ON l.id = a.lead_id
     WHERE a.master_id = f5_current_master_id() AND a.funnel_id = p_funnel AND l.venue_id = p_venue
       AND a.created_at >= now() - make_interval(days => p_days)
  ), msg AS (
    SELECT b.lead_id,
      min(x.timestamp) FILTER (WHERE x.title ILIKE '%recebid%') AS first_in,
      min(x.timestamp) FILTER (WHERE x.title ILIKE '%enviad%') AS first_out,
      max(x.timestamp) FILTER (WHERE x.title ILIKE '%recebid%') AS last_in
      FROM base b JOIN lead_activities x ON x.lead_id = b.lead_id AND x.type = 'contact'
     GROUP BY b.lead_id
  )
  SELECT b.starter, c.name, count(*),
    count(*) FILTER (WHERE m.last_in > m.first_out),
    count(*) FILTER (WHERE EXISTS (SELECT 1 FROM appointments p WHERE p.lead_id::text = b.lead_id::text)),
    count(*) FILTER (WHERE EXISTS (SELECT 1 FROM contracts k WHERE k.origin_lead_id::text = b.lead_id::text OR k.lead_id::text = b.lead_id::text)),
    count(*) FILTER (WHERE b.starter = 'agent' AND EXISTS (SELECT 1 FROM agent_lead_state s WHERE s.lead_id = b.lead_id AND s.owner = 'human')),
    round((avg(extract(epoch FROM (m.first_out - m.first_in)) / 60) FILTER (WHERE m.first_out >= m.first_in))::numeric, 1)
    FROM base b LEFT JOIN msg m ON m.lead_id = b.lead_id LEFT JOIN collaborators c ON c.id = b.agent_id
   GROUP BY b.starter, c.name
   ORDER BY b.starter DESC, c.name
$$;
REVOKE ALL ON FUNCTION public.f5_attendance_report(uuid, uuid, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.f5_attendance_report(uuid, uuid, integer) TO authenticated;

-- ============================================================================
-- Parte: 20261209100000_one_number_one_funnel
-- ============================================================================

-- Um número em um funil só: entrega de mensagem mais restrita, funil de entrada corrigido e telefone único por instância.
-- Idempotente.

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
BEGIN
  SELECT f.master_id INTO v_master FROM public.commercial_funnels f WHERE f.id = p_funnel;
  v_tail := CASE WHEN length(v_digits) >= 8 THEN right(v_digits, 8) END;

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
        WHEN c.funnel_id = p_funnel THEN 1
        WHEN c.entry_funnel_id = p_funnel THEN 2
        -- "já conversou por este número" só vale para card em funil SEM número próprio (ex.: follow-up)
        WHEN p_source IS NOT NULL AND NOT EXISTS (
          SELECT 1 FROM public.sources o WHERE o.type = 'whatsapp_api' AND o.funnel_id = c.funnel_id::text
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

-- Corrige o funil de entrada preenchido por uma origem que nunca trocou mensagem com o card
ALTER TABLE public.leads DISABLE TRIGGER USER;
UPDATE public.leads l SET entry_funnel_id = l.funnel_id
 WHERE l.funnel_id IS NOT NULL AND l.entry_funnel_id IS DISTINCT FROM l.funnel_id
   AND NOT EXISTS (SELECT 1 FROM public.lead_activities a WHERE a.lead_id = l.id
                    AND (a.metadata ->> 'senderSourceId' = l.source_id::text OR a.metadata ->> 'sourceId' = l.source_id::text));
ALTER TABLE public.leads ENABLE TRIGGER USER;

CREATE OR REPLACE FUNCTION public.f5_leads_entry_funnel() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND OLD.entry_funnel_id IS NOT NULL THEN
    NEW.entry_funnel_id := OLD.entry_funnel_id;
    RETURN NEW;
  END IF;
  IF NEW.entry_funnel_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.commercial_funnels f WHERE f.id = NEW.entry_funnel_id AND f.master_id = NEW.master_id
  ) THEN
    NEW.entry_funnel_id := NULL;
  END IF;
  -- a origem só define a entrada na criação; depois, o que vale é o funil do card
  IF NEW.entry_funnel_id IS NULL AND TG_OP = 'UPDATE' THEN
    NEW.entry_funnel_id := NEW.funnel_id;
  ELSIF NEW.entry_funnel_id IS NULL THEN
    SELECT f.id INTO NEW.entry_funnel_id FROM public.sources s
      JOIN public.commercial_funnels f ON f.id::text = s.funnel_id
     WHERE s.id = NEW.source_id AND f.master_id = NEW.master_id;
    NEW.entry_funnel_id := COALESCE(NEW.entry_funnel_id, NEW.funnel_id);
  END IF;
  RETURN NEW;
END $$;

-- Um telefone conectado em uma instância só. Confere apenas quando o telefone muda
-- (duplicadas antigas continuam recebendo status até o gestor desconectar). A mensagem não revela a outra conta.
CREATE OR REPLACE FUNCTION public.f5_sources_unique_phone() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_new text := regexp_replace(COALESCE(NEW.configuration ->> 'connectedPhone', ''), '\D', '', 'g');
  v_key text;
BEGIN
  IF NEW.type <> 'whatsapp_api' OR v_new = '' OR NEW.status = 'inactive' THEN RETURN NEW; END IF;
  IF TG_OP = 'UPDATE' AND v_new = regexp_replace(COALESCE(OLD.configuration ->> 'connectedPhone', ''), '\D', '', 'g') THEN
    RETURN NEW;
  END IF;
  v_key := COALESCE(public.phone_match_key(v_new), v_new);
  PERFORM pg_advisory_xact_lock(hashtext('wa_phone:' || v_key));
  IF EXISTS (
    SELECT 1 FROM public.sources s
     WHERE s.id <> NEW.id AND s.type = 'whatsapp_api' AND s.status IS DISTINCT FROM 'inactive'
       AND COALESCE(s.configuration ->> 'connectedPhone', '') <> ''
       AND COALESCE(public.phone_match_key(s.configuration ->> 'connectedPhone'),
                    regexp_replace(s.configuration ->> 'connectedPhone', '\D', '', 'g')) = v_key
  ) THEN
    RAISE EXCEPTION 'Este número já está conectado em outra instância. Desconecte-o lá antes de conectar aqui.'
      USING errcode = '23505';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS f5_sources_unique_phone ON public.sources;
CREATE TRIGGER f5_sources_unique_phone BEFORE INSERT OR UPDATE ON public.sources
  FOR EACH ROW EXECUTE FUNCTION public.f5_sources_unique_phone();

-- ============================================================================
-- Parte: 20261209110000_lead_dedup_rule
-- ============================================================================

-- Regra de duplicidade na entrada de mensagem (número N, cuja origem é o funil F), sempre no mesmo Master:
--   1) card que ESTÁ no funil F com esse telefone (é onde dá para responder pelo mesmo número)
--   2) card que NASCEU no funil F com esse telefone, esteja onde estiver
--   3) card que já conversou por N, só se o funil dele não tem número próprio
--   nenhum: lead novo em F
-- Empate: interação mais recente. Idempotente.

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
BEGIN
  SELECT f.master_id INTO v_master FROM public.commercial_funnels f WHERE f.id = p_funnel;
  v_tail := CASE WHEN length(v_digits) >= 8 THEN right(v_digits, 8) END;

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

-- ============================================================================
-- Parte: 20261210100000_distribution_queue_humans_and_agents
-- ============================================================================

-- Rodízio por unidade com colaboradores e agentes de IA na mesma ordem. Idempotente.
-- commercial_funnels.venue_distribution_config -> <venue_id>:
--   queue      = ordem de quem atende (ids de colaboradores e de agentes; repetição = peso)
--   aiOwnerIds = humanos que se responsabilizam pelos leads cuja vez é de um agente
-- Vez de humano: ele é o responsável e o lead não fica ligado a agente.

CREATE OR REPLACE FUNCTION public.f5_has_wheel(p_funnel uuid, p_venue uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.commercial_funnels f, LATERAL (SELECT f.venue_distribution_config -> (p_venue::text) AS cfg) x
     WHERE f.id = p_funnel AND x.cfg ->> 'distributionMode' = 'round_robin'
       AND CASE WHEN jsonb_typeof(x.cfg -> 'queue') = 'array' THEN jsonb_array_length(x.cfg -> 'queue') > 0 ELSE false END
  )
$$;
REVOKE ALL ON FUNCTION public.f5_has_wheel(uuid, uuid) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.f5_attendance_decide(p_lead uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  l record; v_cfg jsonb; v_slot text; v_agent uuid; v_sdr record;
  v_pos bigint; v_owner_pos bigint; v_queue text[]; v_owners text[];
BEGIN
  SELECT id, master_id, funnel_id, venue_id, source_id INTO l FROM leads WHERE id = p_lead;
  IF NOT public.f5_has_wheel(l.funnel_id, l.venue_id) THEN RETURN; END IF;

  -- cadastro manual (sem origem): quem cadastrou conduz; não consome a vez de ninguém
  IF l.source_id IS NULL THEN
    INSERT INTO lead_attendance (lead_id, funnel_id, master_id, starter) VALUES (l.id, l.funnel_id, l.master_id, 'human')
    ON CONFLICT (lead_id, funnel_id) DO NOTHING;
    RETURN;
  END IF;

  SELECT venue_distribution_config -> (l.venue_id::text) INTO v_cfg FROM commercial_funnels WHERE id = l.funnel_id AND master_id = l.master_id;

  -- só entra na fila quem é do mesmo Master, está ativo e (se agente) atende este funil
  SELECT array_agg(x.id ORDER BY x.ord) INTO v_queue
    FROM jsonb_array_elements_text(v_cfg -> 'queue') WITH ORDINALITY x(id, ord)
    JOIN collaborators p ON p.id::text = x.id AND COALESCE(p.active, true) AND COALESCE(p.master_id, p.id) = l.master_id
                        AND (NOT COALESCE(p.is_agent, false) OR l.funnel_id = ANY (p.agent_funnel_ids));
  IF v_queue IS NULL THEN RETURN; END IF;

  SELECT array_agg(x.id ORDER BY x.ord) INTO v_owners
    FROM jsonb_array_elements_text(CASE WHEN jsonb_typeof(v_cfg -> 'aiOwnerIds') = 'array' THEN v_cfg -> 'aiOwnerIds' ELSE '[]'::jsonb END)
         WITH ORDINALITY x(id, ord)
    JOIN collaborators p ON p.id::text = x.id AND COALESCE(p.active, true) AND NOT COALESCE(p.is_agent, false)
                        AND COALESCE(p.master_id, p.id) = l.master_id;

  -- agente não atua sem apoio humano: sem SDR vinculado, a vez dele é pulada
  IF v_owners IS NULL THEN
    SELECT array_agg(x.id ORDER BY x.ord) INTO v_queue
      FROM unnest(v_queue) WITH ORDINALITY x(id, ord)
      JOIN collaborators p ON p.id::text = x.id AND NOT COALESCE(p.is_agent, false);
    IF v_queue IS NULL THEN RETURN; END IF;
  END IF;

  INSERT INTO funnel_attendance_config (funnel_id, venue_id, master_id, counter)
  VALUES (l.funnel_id, l.venue_id, l.master_id, 1)
  ON CONFLICT (funnel_id, venue_id) DO UPDATE SET counter = funnel_attendance_config.counter + 1
  RETURNING counter INTO v_pos;

  v_slot := v_queue[1 + ((v_pos - 1) % cardinality(v_queue))::int];
  v_agent := f5_agent_serves(v_slot, l.master_id, l.funnel_id);

  INSERT INTO lead_attendance (lead_id, funnel_id, master_id, starter, agent_id)
  VALUES (l.id, l.funnel_id, l.master_id, CASE WHEN v_agent IS NULL THEN 'human' ELSE 'agent' END, v_agent)
  ON CONFLICT (lead_id, funnel_id) DO UPDATE SET starter = excluded.starter, agent_id = excluded.agent_id;

  IF v_agent IS NULL THEN
    SELECT id, name INTO v_sdr FROM collaborators WHERE id::text = v_slot;
  ELSE
    INSERT INTO agent_lead_state (lead_id, master_id, agent_id, owner, state, reason)
    VALUES (l.id, l.master_id, v_agent, 'bot', 'waiting', 'esteira')
    ON CONFLICT (lead_id) DO NOTHING;
    UPDATE funnel_attendance_config SET sdr_agent_counter = sdr_agent_counter + 1
     WHERE funnel_id = l.funnel_id AND venue_id = l.venue_id RETURNING sdr_agent_counter INTO v_owner_pos;
    SELECT id, name INTO v_sdr FROM collaborators WHERE id::text = v_owners[1 + ((v_owner_pos - 1) % cardinality(v_owners))::int];
  END IF;

  UPDATE leads SET sdr_id = v_sdr.id, sdr_name = v_sdr.name, assigned_to = v_sdr.name WHERE id = l.id;
END $$;
REVOKE ALL ON FUNCTION public.f5_attendance_decide(uuid) FROM PUBLIC, anon, authenticated;

-- ============================================================================
-- Parte: 20261211100000_lead_urgency_level
-- ============================================================================

-- A ficha grava o nível de urgência em leads.urgency_level, coluna que nunca foi criada. Idempotente.
ALTER TABLE public.leads ADD COLUMN IF NOT EXISTS urgency_level text;
NOTIFY pgrst, 'reload schema';

-- ============================================================================
-- Parte: 20261211110000_lead_first_attendant
-- ============================================================================

-- Primeiro atendimento do lead: quem enviou a PRIMEIRA mensagem (pessoa ou agente). Gravado uma vez e nunca muda. Idempotente.
ALTER TABLE public.leads ADD COLUMN IF NOT EXISTS first_attendant_id uuid;
ALTER TABLE public.leads ADD COLUMN IF NOT EXISTS first_attendant_name text;
ALTER TABLE public.leads ADD COLUMN IF NOT EXISTS first_attendant_is_agent boolean;
ALTER TABLE public.leads ADD COLUMN IF NOT EXISTS first_attendant_at timestamptz;

CREATE OR REPLACE FUNCTION public.f5_set_first_attendant() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE c record;
BEGIN
  IF NEW.type <> 'contact' OR COALESCE(NEW.title, '') NOT ILIKE '%enviad%' OR COALESCE(NEW.author_name, '') ILIKE 'Robô F5%' THEN RETURN NEW; END IF;
  BEGIN
    SELECT p.name, COALESCE(p.is_agent, false) AS is_agent INTO c
      FROM collaborators p JOIN leads l ON l.id = NEW.lead_id
     WHERE p.id = NEW.author_id AND COALESCE(p.master_id, p.id) = l.master_id;
    UPDATE leads SET
      first_attendant_id = CASE WHEN c.name IS NULL THEN NULL ELSE NEW.author_id END,
      first_attendant_name = COALESCE(c.name, CASE WHEN NEW.title ILIKE '%(Celular/Web)%' THEN 'Direto pelo celular' ELSE NULLIF(NEW.author_name, '') END, 'Não identificado'),
      first_attendant_is_agent = COALESCE(c.is_agent, false) OR COALESCE(NEW.metadata ->> 'via', '') = 'ai_agent',
      first_attendant_at = COALESCE(NEW.timestamp, now())
     WHERE id = NEW.lead_id AND first_attendant_at IS NULL;
  EXCEPTION WHEN OTHERS THEN RAISE WARNING 'f5_set_first_attendant: %', SQLERRM; -- nunca bloqueia a mensagem
  END;
  RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION public.f5_lock_first_attendant() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.first_attendant_at IS NOT NULL THEN
    NEW.first_attendant_id := OLD.first_attendant_id;
    NEW.first_attendant_name := OLD.first_attendant_name;
    NEW.first_attendant_is_agent := OLD.first_attendant_is_agent;
    NEW.first_attendant_at := OLD.first_attendant_at;
  END IF;
  RETURN NEW;
END $$;

-- preenche o histórico com a mensagem enviada mais antiga de cada lead
WITH primeira AS (
  SELECT DISTINCT ON (a.lead_id) a.lead_id, a.author_id, a.author_name, a.title, a.metadata, a.timestamp
    FROM public.lead_activities a
   WHERE a.type = 'contact' AND a.title ILIKE '%enviad%' AND COALESCE(a.author_name, '') NOT ILIKE 'Robô F5%'
   ORDER BY a.lead_id, a.timestamp
)
UPDATE public.leads l SET
  first_attendant_id = p.id,
  first_attendant_name = COALESCE(p.name, CASE WHEN m.title ILIKE '%(Celular/Web)%' THEN 'Direto pelo celular' ELSE NULLIF(m.author_name, '') END, 'Não identificado'),
  first_attendant_is_agent = COALESCE(p.is_agent, false) OR COALESCE(m.metadata ->> 'via', '') = 'ai_agent',
  first_attendant_at = m.timestamp
 FROM primeira m
 LEFT JOIN public.collaborators p ON p.id = m.author_id
 WHERE l.id = m.lead_id AND l.first_attendant_at IS NULL
   AND (p.id IS NULL OR COALESCE(p.master_id, p.id) = l.master_id);

DROP TRIGGER IF EXISTS lead_activities_first_attendant_trg ON public.lead_activities;
CREATE TRIGGER lead_activities_first_attendant_trg AFTER INSERT ON public.lead_activities
  FOR EACH ROW EXECUTE FUNCTION public.f5_set_first_attendant();
DROP TRIGGER IF EXISTS leads_lock_first_attendant_trg ON public.leads;
CREATE TRIGGER leads_lock_first_attendant_trg BEFORE UPDATE ON public.leads
  FOR EACH ROW EXECUTE FUNCTION public.f5_lock_first_attendant();

NOTIFY pgrst, 'reload schema';

-- ============================================================================
-- Parte: 20261212100000_followup_campaigns
-- ============================================================================

-- Campanhas de follow-up e recuperacao executadas por agente externo.
-- Regras:
--  * Tudo tem master_id. Funil, agente, numero e lead precisam ser da mesma conta (trava abaixo).
--  * Navegador so LE (RLS por conta). Escrita: servidor (service role) e gatilhos.
--  * Um lead (e um telefone) em uma campanha ativa por vez.
--  * Resposta do cliente encerra a sequencia; humano que assume o lead tambem.
-- Idempotente.

ALTER TABLE public.leads ADD COLUMN IF NOT EXISTS followup_opt_out_at TIMESTAMPTZ;
ALTER TABLE public.leads ADD COLUMN IF NOT EXISTS followup_opt_out_reason TEXT;

CREATE TABLE IF NOT EXISTS public.followup_campaigns (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  master_id UUID NOT NULL REFERENCES public.collaborators(id) ON DELETE CASCADE,
  funnel_id UUID NOT NULL REFERENCES public.commercial_funnels(id) ON DELETE CASCADE,
  agent_id UUID NOT NULL REFERENCES public.collaborators(id) ON DELETE CASCADE,
  name TEXT NOT NULL DEFAULT 'Nova campanha',
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'running', 'paused', 'finished', 'canceled')),
  pause_reason TEXT,
  config JSONB NOT NULL DEFAULT '{}'::jsonb,
  chat_waiting_since TIMESTAMPTZ,
  created_by UUID REFERENCES public.collaborators(id) ON DELETE SET NULL,
  created_by_name TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  started_at TIMESTAMPTZ,
  finished_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_followup_campaigns_funnel ON public.followup_campaigns (master_id, funnel_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.followup_targets (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  master_id UUID NOT NULL REFERENCES public.collaborators(id) ON DELETE CASCADE,
  campaign_id UUID NOT NULL REFERENCES public.followup_campaigns(id) ON DELETE CASCADE,
  lead_id UUID NOT NULL REFERENCES public.leads(id) ON DELETE CASCADE,
  phone_key TEXT,
  status TEXT NOT NULL DEFAULT 'waiting' CHECK (status IN ('waiting', 'queued', 'replied', 'finished', 'exited', 'failed')),
  reason TEXT,
  steps_sent INTEGER NOT NULL DEFAULT 0,
  next_at TIMESTAMPTZ,
  source_id TEXT,
  attempts INTEGER NOT NULL DEFAULT 0,
  last_sent_at TIMESTAMPTZ,
  last_text TEXT,
  replied_at TIMESTAMPTZ,
  action_pending BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_followup_target_campaign_lead ON public.followup_targets (campaign_id, lead_id);
CREATE UNIQUE INDEX IF NOT EXISTS uq_followup_target_active_lead ON public.followup_targets (lead_id) WHERE status IN ('waiting', 'queued');
CREATE UNIQUE INDEX IF NOT EXISTS uq_followup_target_active_phone ON public.followup_targets (master_id, phone_key) WHERE status IN ('waiting', 'queued') AND phone_key IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_followup_targets_due ON public.followup_targets (next_at) WHERE status = 'waiting';
CREATE INDEX IF NOT EXISTS idx_followup_targets_action ON public.followup_targets (campaign_id) WHERE action_pending;
CREATE INDEX IF NOT EXISTS idx_followup_targets_campaign ON public.followup_targets (campaign_id, status);

CREATE TABLE IF NOT EXISTS public.followup_number_pace (
  source_id TEXT NOT NULL,
  master_id UUID NOT NULL REFERENCES public.collaborators(id) ON DELETE CASCADE,
  next_allowed_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  day DATE,
  sent_today INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (master_id, source_id)
);

CREATE TABLE IF NOT EXISTS public.followup_chat_messages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  master_id UUID NOT NULL REFERENCES public.collaborators(id) ON DELETE CASCADE,
  campaign_id UUID NOT NULL REFERENCES public.followup_campaigns(id) ON DELETE CASCADE,
  author TEXT NOT NULL CHECK (author IN ('user', 'agent', 'system')),
  author_name TEXT,
  text TEXT NOT NULL,
  options JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_followup_chat ON public.followup_chat_messages (campaign_id, created_at);

ALTER TABLE public.agent_queue ADD COLUMN IF NOT EXISTS kind TEXT NOT NULL DEFAULT 'reply';
ALTER TABLE public.agent_queue ADD COLUMN IF NOT EXISTS target_id UUID REFERENCES public.followup_targets(id) ON DELETE CASCADE;

ALTER TABLE public.followup_campaigns ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.followup_targets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.followup_number_pace ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.followup_chat_messages ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.followup_campaigns, public.followup_targets, public.followup_number_pace, public.followup_chat_messages FROM anon, authenticated;
GRANT SELECT ON public.followup_campaigns, public.followup_targets, public.followup_chat_messages TO authenticated;
DROP POLICY IF EXISTS followup_campaigns_tenant_read ON public.followup_campaigns;
CREATE POLICY followup_campaigns_tenant_read ON public.followup_campaigns FOR SELECT TO authenticated
  USING (master_id = (SELECT public.f5_current_master_id()));
DROP POLICY IF EXISTS followup_targets_tenant_read ON public.followup_targets;
CREATE POLICY followup_targets_tenant_read ON public.followup_targets FOR SELECT TO authenticated
  USING (master_id = (SELECT public.f5_current_master_id()));
DROP POLICY IF EXISTS followup_chat_tenant_read ON public.followup_chat_messages;
CREATE POLICY followup_chat_tenant_read ON public.followup_chat_messages FOR SELECT TO authenticated
  USING (master_id = (SELECT public.f5_current_master_id()));

-- Nada cruza contas: campanha, alvo e mensagem sempre do mesmo master do que apontam
CREATE OR REPLACE FUNCTION public.f5_guard_followup() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF TG_TABLE_NAME = 'followup_campaigns' THEN
    IF NOT EXISTS (SELECT 1 FROM commercial_funnels f WHERE f.id = NEW.funnel_id AND f.master_id = NEW.master_id) THEN
      RAISE EXCEPTION 'O funil da campanha precisa ser da mesma conta.';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM collaborators c WHERE c.id = NEW.agent_id AND c.master_id = NEW.master_id AND c.is_agent) THEN
      RAISE EXCEPTION 'O agente da campanha precisa ser da mesma conta.';
    END IF;
  ELSE
    IF NOT EXISTS (SELECT 1 FROM followup_campaigns c WHERE c.id = NEW.campaign_id AND c.master_id = NEW.master_id) THEN
      RAISE EXCEPTION 'Campanha de outra conta.';
    END IF;
    IF TG_TABLE_NAME = 'followup_targets' THEN
      IF TG_OP = 'INSERT' AND NOT EXISTS (
        SELECT 1 FROM leads l JOIN followup_campaigns c ON c.id = NEW.campaign_id
         WHERE l.id = NEW.lead_id AND l.master_id = NEW.master_id AND l.funnel_id = c.funnel_id
      ) THEN
        RAISE EXCEPTION 'O lead precisa ser do funil e da conta da campanha.';
      END IF;
    END IF;
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_f5_guard_followup_campaigns ON public.followup_campaigns;
CREATE TRIGGER trg_f5_guard_followup_campaigns BEFORE INSERT OR UPDATE OF master_id, funnel_id, agent_id ON public.followup_campaigns
  FOR EACH ROW EXECUTE FUNCTION public.f5_guard_followup();
DROP TRIGGER IF EXISTS trg_f5_guard_followup_targets ON public.followup_targets;
CREATE TRIGGER trg_f5_guard_followup_targets BEFORE INSERT OR UPDATE OF master_id, campaign_id, lead_id ON public.followup_targets
  FOR EACH ROW EXECUTE FUNCTION public.f5_guard_followup();
DROP TRIGGER IF EXISTS trg_f5_guard_followup_chat ON public.followup_chat_messages;
CREATE TRIGGER trg_f5_guard_followup_chat BEFORE INSERT OR UPDATE ON public.followup_chat_messages
  FOR EACH ROW EXECUTE FUNCTION public.f5_guard_followup();

-- Cliente respondeu: a sequencia para na hora (antes de o aviso entrar na fila do agente).
-- "parar" / "sair" (mensagem so com isso) vira pedido de nao contato.
CREATE OR REPLACE FUNCTION public.f5_followup_on_activity() RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_text TEXT; v_optout BOOLEAN;
BEGIN
  BEGIN
    IF NEW.type <> 'contact' OR COALESCE(NEW.title, '') NOT ILIKE '%recebid%' THEN RETURN NEW; END IF;
    IF NEW.timestamp < now() - interval '10 minutes' THEN RETURN NEW; END IF; -- importacao de historico
    IF NOT EXISTS (SELECT 1 FROM followup_targets WHERE lead_id = NEW.lead_id) THEN RETURN NEW; END IF;
    v_text := lower(btrim(COALESCE(NEW.text, ''), E' .!\n\t'));
    v_optout := v_text IN ('parar', 'pare', 'sair');
    IF v_optout THEN
      UPDATE leads SET followup_opt_out_at = now(), followup_opt_out_reason = 'Cliente respondeu "' || v_text || '"'
       WHERE id = NEW.lead_id AND followup_opt_out_at IS NULL;
    END IF;
    DELETE FROM agent_queue WHERE lead_id = NEW.lead_id AND kind = 'followup' AND status = 'queued';
    UPDATE followup_targets t SET
        status = CASE WHEN v_optout THEN 'exited' ELSE 'replied' END,
        reason = CASE WHEN v_optout THEN 'opt_out' ELSE NULL END,
        replied_at = now(), next_at = NULL, action_pending = NOT v_optout, updated_at = now()
     WHERE t.lead_id = NEW.lead_id
       AND (t.status IN ('waiting', 'queued') OR (t.status = 'finished' AND t.last_sent_at > now() - interval '7 days'))
       AND t.steps_sent > 0;
    -- respondeu antes da primeira mensagem: sai sem contar como resposta da campanha
    UPDATE followup_targets SET status = 'exited', reason = CASE WHEN v_optout THEN 'opt_out' ELSE 'cliente_chamou' END, next_at = NULL, updated_at = now()
     WHERE lead_id = NEW.lead_id AND status IN ('waiting', 'queued') AND steps_sent = 0;
  EXCEPTION WHEN OTHERS THEN RAISE WARNING 'f5_followup_on_activity: %', SQLERRM;
  END;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_f5_followup_on_activity ON public.lead_activities;
CREATE TRIGGER trg_f5_followup_on_activity AFTER INSERT ON public.lead_activities
  FOR EACH ROW EXECUTE FUNCTION public.f5_followup_on_activity();

-- Alguem da equipe assumiu o lead: sai da sequencia
CREATE OR REPLACE FUNCTION public.f5_followup_on_owner() RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  BEGIN
    IF NEW.owner = 'human' AND OLD.owner IS DISTINCT FROM 'human' THEN
      UPDATE followup_targets SET status = 'exited', reason = 'equipe_assumiu', next_at = NULL, updated_at = now()
       WHERE lead_id = NEW.lead_id AND status IN ('waiting', 'queued');
    END IF;
  EXCEPTION WHEN OTHERS THEN RAISE WARNING 'f5_followup_on_owner: %', SQLERRM;
  END;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_f5_followup_on_owner ON public.agent_lead_state;
CREATE TRIGGER trg_f5_followup_on_owner AFTER UPDATE OF owner ON public.agent_lead_state
  FOR EACH ROW EXECUTE FUNCTION public.f5_followup_on_owner();

-- Entrega o lead parado ao agente da campanha (SDR e Closer do lead nao mudam)
CREATE OR REPLACE FUNCTION public.f5_followup_take(p_lead UUID, p_agent UUID)
RETURNS BOOLEAN LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE l RECORD;
BEGIN
  SELECT id, master_id, funnel_id INTO l FROM leads WHERE id = p_lead AND NOT COALESCE(is_archived, false);
  IF NOT FOUND THEN RETURN false; END IF;
  IF NOT EXISTS (SELECT 1 FROM collaborators c WHERE c.id = p_agent AND c.is_agent AND COALESCE(c.active, true)
                   AND c.master_id = l.master_id AND l.funnel_id = ANY (c.agent_funnel_ids)) THEN
    RETURN false;
  END IF;
  INSERT INTO agent_lead_state (lead_id, master_id, agent_id, owner, state, reason)
  VALUES (l.id, l.master_id, p_agent, 'bot', 'waiting', 'campanha')
  ON CONFLICT (lead_id) DO UPDATE SET agent_id = p_agent, owner = 'bot', state = 'waiting', reason = 'campanha',
    task_id = NULL, cause_activity_id = NULL, taken_by = NULL, queued_at = NULL, since = now(), updated_at = now();
  RETURN true;
END $$;
REVOKE ALL ON FUNCTION public.f5_followup_take(UUID, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.f5_followup_take(UUID, UUID) TO service_role;

-- Fila do agente: resposta a cliente passa na frente de follow-up
CREATE OR REPLACE FUNCTION public.f5_agent_claim(p_agent UUID)
RETURNS SETOF public.agent_queue LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_id UUID;
BEGIN
  IF EXISTS (SELECT 1 FROM agent_queue WHERE agent_id = p_agent AND status = 'active') THEN RETURN; END IF;
  SELECT id INTO v_id FROM agent_queue
   WHERE agent_id = p_agent AND status = 'queued' AND available_at <= now()
   ORDER BY (kind = 'followup'), first_message_at, id LIMIT 1 FOR UPDATE SKIP LOCKED;
  IF v_id IS NULL THEN RETURN; END IF;
  BEGIN
    UPDATE agent_queue SET status = 'active', started_at = now(), attempts = attempts + 1 WHERE id = v_id;
  EXCEPTION WHEN unique_violation THEN RETURN;
  END;
  UPDATE agent_lead_state SET state = 'replying', updated_at = now()
   WHERE lead_id = (SELECT lead_id FROM agent_queue WHERE id = v_id) AND owner = 'bot';
  RETURN QUERY SELECT * FROM agent_queue WHERE id = v_id;
END $$;

DO $$
DECLARE t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY['followup_campaigns', 'followup_targets', 'followup_chat_messages'] LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_publication_tables WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = t) THEN
      EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', t);
    END IF;
  END LOOP;
END $$;

-- Relogio: o mesmo job de 1 minuto da fila, agora tambem quando ha passo de campanha vencido.
-- So onde o segredo existe (producao); no staging nada e agendado.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM vault.decrypted_secrets WHERE name = 'cron_secret') THEN
    PERFORM cron.schedule(
      'agent-queue-tick',
      '* * * * *',
      $job$
        SELECT net.http_post(
          url := 'https://sistemaf5.com.br/api/mcp?action=tick',
          headers := jsonb_build_object(
            'Content-Type', 'application/json',
            'Authorization', 'Bearer ' || (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'cron_secret' LIMIT 1)
          ),
          body := '{}'::jsonb,
          timeout_milliseconds := 30000
        )
        WHERE EXISTS (
          SELECT 1 FROM public.agent_queue
          WHERE (status = 'queued' AND available_at <= now()) OR (status = 'active' AND started_at < now() - interval '2 minutes')
        ) OR EXISTS (
          SELECT 1 FROM public.followup_targets t JOIN public.followup_campaigns c ON c.id = t.campaign_id
          WHERE (c.status = 'running' AND t.status = 'waiting' AND t.next_at <= now()) OR t.action_pending
        );
      $job$
    );
  END IF;
END $$;

COMMIT;
