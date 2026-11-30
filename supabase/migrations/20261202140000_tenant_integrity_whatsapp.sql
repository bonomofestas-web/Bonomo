-- Isolamento entre Masters: WhatsApp, origens, funis e leads
-- Incidente: leads de uma instância de um Master (origem "Teste") foram gravados na unidade de outro Master.
-- 1. Fecha a leitura pública de `sources` (o anon lia `configuration`, que guarda o token das instâncias).
-- 2. Travas no banco: lead, origem e funil só podem apontar para unidades/origens/funis do MESMO Master;
--    mensagem (lead_activities) de uma origem só entra em lead do mesmo Master.
-- 3. Correção dos dados do staging (ids abaixo): devolve os 4 leads cruzados ao Master da origem e corrige a origem
--    "Financeiro • Espaço Rio Lounge". Em produção a correção usa os ids encontrados por scripts/tenant-leak-report.sql.
-- Idempotente.

/* ───────────── 1. Leitura pública de origens: só pelo slug, sem segredos ───────────── */
DROP POLICY IF EXISTS sources_public_read_active ON public.sources;
REVOKE SELECT ON public.sources FROM anon;

-- Formulário público (/f/:slug) e link rastreável (/r/:slug): devolve só o necessário para a página.
CREATE OR REPLACE FUNCTION public.public_source_by_slug(p_slug text)
RETURNS TABLE (id uuid, venue_id text, name text, type text, funnel_id uuid, status text, slug text, configuration jsonb)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT s.id::uuid, s.venue_id::text, s.name::text, s.type::text, s.funnel_id::uuid, s.status::text, s.slug::text,
         jsonb_strip_nulls(jsonb_build_object(
           'title', s.configuration -> 'title',
           'description', s.configuration -> 'description',
           'fields', s.configuration -> 'fields',
           'buttonText', s.configuration -> 'buttonText',
           'successMessage', s.configuration -> 'successMessage',
           'message', s.configuration -> 'message',
           'targetPhone', s.configuration -> 'targetPhone'
         ))
  FROM public.sources s
  WHERE s.slug = lower(trim(p_slug)) AND s.status = 'active' AND s.type IN ('form', 'tracking_link')
  LIMIT 1
$$;
REVOKE ALL ON FUNCTION public.public_source_by_slug(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.public_source_by_slug(text) TO anon, authenticated;

/* ───────────── 2. Travas de integridade por Master ───────────── */
CREATE OR REPLACE FUNCTION public.f5_venue_master(p_venue text) RETURNS uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT v.master_id FROM public.venues v WHERE v.id::text = p_venue
$$;

-- Lead: Master = Master da unidade; origem e funil do mesmo Master
CREATE OR REPLACE FUNCTION public.f5_leads_tenant_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  vm uuid;
  om uuid;
BEGIN
  IF TG_OP = 'UPDATE'
     AND NEW.venue_id IS NOT DISTINCT FROM OLD.venue_id
     AND NEW.master_id IS NOT DISTINCT FROM OLD.master_id
     AND NEW.source_id IS NOT DISTINCT FROM OLD.source_id
     AND NEW.funnel_id IS NOT DISTINCT FROM OLD.funnel_id THEN
    RETURN NEW;
  END IF;
  IF NEW.venue_id IS NOT NULL THEN
    vm := public.f5_venue_master(NEW.venue_id::text);
    IF vm IS NOT NULL THEN
      IF NEW.master_id IS NULL THEN
        NEW.master_id := vm;
      ELSIF NEW.master_id <> vm THEN
        RAISE EXCEPTION '[isolamento] lead % com Master diferente do Master da unidade', COALESCE(NEW.code, NEW.id::text) USING errcode = '42501';
      END IF;
    END IF;
  END IF;
  IF NEW.source_id IS NOT NULL AND NEW.master_id IS NOT NULL THEN
    SELECT COALESCE(s.master_id, public.f5_venue_master(s.venue_id)) INTO om FROM public.sources s WHERE s.id = NEW.source_id;
    IF om IS NOT NULL AND om <> NEW.master_id THEN
      RAISE EXCEPTION '[isolamento] lead % ligado a origem de outro Master', COALESCE(NEW.code, NEW.id::text) USING errcode = '42501';
    END IF;
  END IF;
  IF NEW.funnel_id IS NOT NULL AND NEW.master_id IS NOT NULL THEN
    SELECT COALESCE(f.master_id, public.f5_venue_master(f.venue_id::text)) INTO om FROM public.commercial_funnels f WHERE f.id = NEW.funnel_id;
    IF om IS NOT NULL AND om <> NEW.master_id THEN
      RAISE EXCEPTION '[isolamento] lead % em funil de outro Master', COALESCE(NEW.code, NEW.id::text) USING errcode = '42501';
    END IF;
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS f5_leads_tenant_guard ON public.leads;
CREATE TRIGGER f5_leads_tenant_guard BEFORE INSERT OR UPDATE ON public.leads
  FOR EACH ROW EXECUTE FUNCTION public.f5_leads_tenant_guard();

-- Origem e funil: Master = Master da unidade
CREATE OR REPLACE FUNCTION public.f5_venue_owned_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE vm uuid;
BEGIN
  IF NEW.venue_id IS NULL THEN RETURN NEW; END IF;
  vm := public.f5_venue_master(NEW.venue_id::text);
  IF vm IS NULL THEN RETURN NEW; END IF;
  IF NEW.master_id IS NULL THEN
    NEW.master_id := vm;
  ELSIF NEW.master_id <> vm THEN
    RAISE EXCEPTION '[isolamento] % "%" ligado a unidade de outro Master', TG_TABLE_NAME, NEW.name USING errcode = '42501';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS f5_sources_tenant_guard ON public.sources;
CREATE TRIGGER f5_sources_tenant_guard BEFORE INSERT OR UPDATE OF venue_id, master_id ON public.sources
  FOR EACH ROW EXECUTE FUNCTION public.f5_venue_owned_guard();
DROP TRIGGER IF EXISTS f5_funnels_tenant_guard ON public.commercial_funnels;
CREATE TRIGGER f5_funnels_tenant_guard BEFORE INSERT OR UPDATE OF venue_id, master_id ON public.commercial_funnels
  FOR EACH ROW EXECUTE FUNCTION public.f5_venue_owned_guard();

-- Mensagem de uma origem só entra em lead do mesmo Master
CREATE OR REPLACE FUNCTION public.f5_activity_tenant_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  sm uuid;
  lm uuid;
BEGIN
  IF NEW.metadata IS NULL OR COALESCE(NEW.metadata ->> 'senderSourceId', '') !~ '^[0-9a-f-]{36}$' THEN
    RETURN NEW;
  END IF;
  SELECT COALESCE(s.master_id, public.f5_venue_master(s.venue_id)) INTO sm FROM public.sources s WHERE s.id = (NEW.metadata ->> 'senderSourceId')::uuid;
  SELECT l.master_id INTO lm FROM public.leads l WHERE l.id = NEW.lead_id;
  IF sm IS NOT NULL AND lm IS NOT NULL AND sm <> lm THEN
    RAISE EXCEPTION '[isolamento] mensagem de origem de outro Master no lead %', NEW.lead_id USING errcode = '42501';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS f5_activity_tenant_guard ON public.lead_activities;
CREATE TRIGGER f5_activity_tenant_guard BEFORE INSERT ON public.lead_activities
  FOR EACH ROW EXECUTE FUNCTION public.f5_activity_tenant_guard();

/* ───────────── 3. Correção dos dados do staging ───────────── */
DO $$
DECLARE
  src_master uuid := 'd0000000-0000-0000-0000-000000000001';  -- dono da origem "Teste"
  src_venue  uuid := 'a1111111-1111-1111-1111-111111111111';  -- F5 System
  src_funnel uuid := '41d857a5-107e-4607-908c-7ebd5ba32cc9';  -- funil da origem "Teste"
  src_id     uuid := 'c2c81bf1-ba29-4844-8f34-c0be5b2557a4';  -- origem "Teste"
  base_id    uuid;
  r record;
  dup uuid;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.sources WHERE id = src_id AND master_id = src_master) THEN
    RAISE NOTICE 'Correção do incidente: origem "Teste" não encontrada neste banco; nada a fazer.';
  ELSE
    SELECT contact_base_id INTO base_id FROM public.contacts
    WHERE master_id = src_master AND owner_venue_id::text = src_venue::text AND contact_base_id IS NOT NULL LIMIT 1;

    FOR r IN
      SELECT l.id, l.contact_id, l.stage, l.funnel_id
      FROM public.leads l
      WHERE l.source_id = src_id AND l.master_id IS DISTINCT FROM src_master
    LOOP
      -- contato: leva para o Master da origem (ou reaproveita o que já existe lá com o mesmo telefone)
      IF r.contact_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.leads x WHERE x.contact_id = r.contact_id AND x.id <> r.id AND x.master_id IS DISTINCT FROM src_master) THEN
        SELECT c2.id INTO dup FROM public.contacts c1
        JOIN public.contacts c2 ON c2.master_id = src_master AND c2.deleted_at IS NULL AND c2.primary_phone_key = c1.primary_phone_key AND c2.id <> c1.id
        WHERE c1.id = r.contact_id LIMIT 1;
        IF dup IS NOT NULL THEN
          UPDATE public.leads SET contact_id = dup WHERE id = r.id;
          DELETE FROM public.contact_venue_access WHERE contact_id = r.contact_id;
          UPDATE public.contacts SET deleted_at = now() WHERE id = r.contact_id;
        ELSE
          UPDATE public.contacts SET master_id = src_master, owner_venue_id = src_venue, contact_base_id = COALESCE(base_id, contact_base_id) WHERE id = r.contact_id;
          DELETE FROM public.contact_venue_access WHERE contact_id = r.contact_id;
          INSERT INTO public.contact_venue_access (contact_id, venue_id, master_id) VALUES (r.contact_id, src_venue, src_master) ON CONFLICT (contact_id, venue_id) DO NOTHING;
        END IF;
      END IF;

      UPDATE public.leads SET
        master_id = src_master,
        venue_id = src_venue,
        venue_name = (SELECT name FROM public.venues WHERE id = src_venue),
        funnel_id = src_funnel,
        stage = CASE WHEN EXISTS (
                  SELECT 1 FROM public.commercial_funnels f, jsonb_array_elements(COALESCE(f.stages, '[]'::jsonb)) st
                  WHERE f.id = src_funnel AND st ->> 'id' = r.stage) THEN r.stage ELSE 'new_lead' END,
        sdr_id = NULL, sdr_name = NULL, closer_id = NULL, closer_name = NULL, assigned_to = NULL
      WHERE id = r.id;

      DELETE FROM public.user_pinned_leads WHERE lead_id = r.id;
      DELETE FROM public.notifications WHERE entity_id::text = r.id::text;
    END LOOP;
  END IF;

  -- Origem do Financeiro do Yuri ligada à unidade de outro Master: volta para a unidade do próprio Master
  UPDATE public.sources
  SET venue_id = 'c3333333-3333-3333-3333-333333333333'
  WHERE id = '1593aa7d-4c3b-4c05-b4a4-48924ad27fc7'
    AND master_id = 'a0000000-0000-0000-0000-000000000001'
    AND venue_id = 'a1111111-1111-1111-1111-111111111111';
END $$;
