-- Modo TV: telas com slides (tv_screens), eventos para os avisos (tv_events) e o inicio da espera do cliente
-- (leads.awaiting_reply_since). A TV abre por link externo: quem le os dados e o servidor (service role), pelo token da
-- tela. O navegador da TV nao tem acesso ao banco. Idempotente. Os gatilhos nunca bloqueiam a operacao principal.

CREATE TABLE IF NOT EXISTS public.tv_screens (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  master_id UUID NOT NULL,
  name TEXT NOT NULL,
  venue_ids UUID[] NOT NULL DEFAULT '{}',
  theme TEXT NOT NULL DEFAULT 'dark',
  slides JSONB NOT NULL DEFAULT '[]'::jsonb,
  rules JSONB NOT NULL DEFAULT '{}'::jsonb,
  audio_url TEXT,
  audio_volume INTEGER NOT NULL DEFAULT 40,
  share_token TEXT NOT NULL UNIQUE DEFAULT replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''),
  link_enabled BOOLEAN NOT NULL DEFAULT true,
  position INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_tv_screens_master ON public.tv_screens (master_id, position);

CREATE TABLE IF NOT EXISTS public.tv_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  master_id UUID NOT NULL,
  venue_id UUID,
  type TEXT NOT NULL CHECK (type IN ('sale', 'tasting', 'visit', 'new_lead')),
  ref_id TEXT NOT NULL,
  actor_id TEXT,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (master_id, type, ref_id)
);
CREATE INDEX IF NOT EXISTS idx_tv_events_master ON public.tv_events (master_id, created_at DESC);

-- Quem pode montar tela: Master, Diretoria e Gerencia da conta; quem tem unidades definidas so mexe nas dele
CREATE OR REPLACE FUNCTION public.f5_tv_can_manage(p_venues UUID[]) RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT public.f5_can_share_funnel_view()
     AND COALESCE(p_venues, '{}') <@ public.f5_my_venue_ids()
     AND EXISTS (
       SELECT 1 FROM public.collaborators c
        WHERE c.id = public.f5_my_collaborator_id()
          AND (lower(COALESCE(c.role, '')) IN ('master', 'diretor', 'diretoria') OR COALESCE(c.is_dev, false)
               OR COALESCE(cardinality(c.venue_ids), 0) = 0
               OR COALESCE(p_venues, '{}')::text[] <@ c.venue_ids::text[]))
$$;
REVOKE ALL ON FUNCTION public.f5_tv_can_manage(UUID[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.f5_tv_can_manage(UUID[]) TO authenticated;

ALTER TABLE public.tv_screens ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "tv_screens_manage" ON public.tv_screens;
CREATE POLICY "tv_screens_manage" ON public.tv_screens
  FOR ALL TO authenticated
  USING (master_id = public.f5_current_master_id() AND public.f5_tv_can_manage(venue_ids))
  WITH CHECK (master_id = public.f5_current_master_id() AND public.f5_tv_can_manage(venue_ids));
REVOKE ALL ON public.tv_screens FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.tv_screens TO authenticated;

-- Eventos: so o servidor le e so os gatilhos gravam
ALTER TABLE public.tv_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.tv_events FROM anon, authenticated;

-- Venda: contrato aprovado
CREATE OR REPLACE FUNCTION public.f5_tv_on_contract() RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NEW.approval_status IS DISTINCT FROM 'approved' OR NEW.master_id IS NULL THEN RETURN NEW; END IF;
  IF TG_OP = 'UPDATE' AND OLD.approval_status IN ('approved', 'completed') THEN RETURN NEW; END IF;
  -- Importacao ou venda antiga nao vira comemoracao
  IF NEW.closed_at IS NOT NULL AND NEW.closed_at < CURRENT_DATE - 7 THEN RETURN NEW; END IF;
  IF NEW.closed_at IS NULL AND (NEW.commercial_fields_snapshot ->> 'importKey') IS NOT NULL THEN RETURN NEW; END IF;
  INSERT INTO public.tv_events (master_id, venue_id, type, ref_id, actor_id, payload)
  VALUES (NEW.master_id, NEW.venue_id, 'sale', NEW.id::text, NEW.closer_id::text, jsonb_build_object(
    'closer_id', NEW.closer_id, 'closer_name', NEW.closer_name, 'sdr_id', NEW.sdr_id, 'sdr_name', NEW.sdr_name,
    'client_name', NEW.client_snapshot ->> 'name', 'event_title', NEW.event_title, 'amount', NEW.total_amount))
  ON CONFLICT (master_id, type, ref_id) DO NOTHING;
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_f5_tv_contract ON public.contracts;
CREATE TRIGGER trg_f5_tv_contract AFTER INSERT OR UPDATE OF approval_status ON public.contracts
  FOR EACH ROW EXECUTE FUNCTION public.f5_tv_on_contract();

-- Visita / degustacao marcada
CREATE OR REPLACE FUNCTION public.f5_tv_on_appointment() RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_master UUID; v_kind TEXT; v_actor TEXT; v_actor_name TEXT;
  v_sdr_id TEXT; v_sdr_name TEXT; v_lead_name TEXT;
BEGIN
  IF NEW.venue_id IS NULL OR NEW.lead_id IS NULL THEN RETURN NEW; END IF;
  v_kind := CASE
    WHEN NEW.commitment_type = 'tasting' OR NEW.category ILIKE '%degusta%' THEN 'tasting'
    WHEN NEW.commitment_type = 'visit' OR NEW.category ILIKE '%visita%' THEN 'visit'
  END;
  IF v_kind IS NULL THEN RETURN NEW; END IF;
  SELECT v.master_id INTO v_master FROM public.venues v WHERE v.id = NEW.venue_id;
  IF v_master IS NULL THEN RETURN NEW; END IF;
  SELECT l.sdr_id::text, l.sdr_name, l.name INTO v_sdr_id, v_sdr_name, v_lead_name FROM public.leads l WHERE l.id = NEW.lead_id;

  -- Quem marcou: usuario logado; senao o agente (scheduled_by_name); senao o SDR do lead
  SELECT c.id::text, c.name INTO v_actor, v_actor_name FROM public.collaborators c
   WHERE c.id = public.f5_my_collaborator_id() AND c.master_id IS NOT DISTINCT FROM v_master;
  IF v_actor IS NULL AND NEW.scheduled_by_name IS NOT NULL THEN
    v_actor_name := NEW.scheduled_by_name;
    SELECT c.id::text INTO v_actor FROM public.collaborators c
     WHERE c.master_id = v_master AND c.is_agent AND NEW.scheduled_by_name ILIKE '%' || c.name || '%' LIMIT 1;
  END IF;
  IF v_actor_name IS NULL THEN v_actor := v_sdr_id; v_actor_name := v_sdr_name; END IF;

  INSERT INTO public.tv_events (master_id, venue_id, type, ref_id, actor_id, payload)
  VALUES (v_master, NEW.venue_id, v_kind, NEW.id::text, v_actor, jsonb_build_object(
    'actor_name', v_actor_name, 'client_name', COALESCE(NEW.lead_name, v_lead_name),
    'date', NEW.date, 'time', NEW.time, 'pax', NEW.pax))
  ON CONFLICT (master_id, type, ref_id) DO NOTHING;
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_f5_tv_appointment ON public.appointments;
CREATE TRIGGER trg_f5_tv_appointment AFTER INSERT ON public.appointments
  FOR EACH ROW EXECUTE FUNCTION public.f5_tv_on_appointment();

-- Lead novo (ignora importacao e cadastro retroativo)
CREATE OR REPLACE FUNCTION public.f5_tv_on_lead() RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_master UUID;
BEGIN
  IF NEW.import_batch_id IS NOT NULL OR NEW.created_at < now() - interval '10 minutes' THEN RETURN NEW; END IF;
  v_master := NEW.master_id;
  IF v_master IS NULL THEN SELECT v.master_id INTO v_master FROM public.venues v WHERE v.id = NEW.venue_id; END IF;
  IF v_master IS NULL THEN RETURN NEW; END IF;
  INSERT INTO public.tv_events (master_id, venue_id, type, ref_id, actor_id, payload)
  VALUES (v_master, NEW.venue_id, 'new_lead', NEW.id::text, NEW.sdr_id::text, jsonb_build_object(
    'actor_name', NEW.sdr_name, 'client_name', NEW.name))
  ON CONFLICT (master_id, type, ref_id) DO NOTHING;
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_f5_tv_lead ON public.leads;
CREATE TRIGGER trg_f5_tv_lead AFTER INSERT ON public.leads
  FOR EACH ROW EXECUTE FUNCTION public.f5_tv_on_lead();

-- Inicio da espera: primeira mensagem do cliente ainda sem resposta (last_message_at reinicia a cada mensagem)
ALTER TABLE public.leads ADD COLUMN IF NOT EXISTS awaiting_reply_since TIMESTAMPTZ;
CREATE INDEX IF NOT EXISTS idx_leads_awaiting_reply ON public.leads (venue_id, awaiting_reply_since) WHERE awaiting_reply_since IS NOT NULL;

CREATE OR REPLACE FUNCTION public.f5_tv_awaiting_reply() RETURNS TRIGGER
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.last_message_direction IN ('incoming', 'inbound') THEN
    IF NEW.awaiting_reply_since IS NULL THEN NEW.awaiting_reply_since := COALESCE(NEW.last_message_at, now()); END IF;
  ELSIF NEW.last_message_direction IN ('outgoing', 'outbound') THEN
    NEW.awaiting_reply_since := NULL;
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_f5_tv_awaiting ON public.leads;
CREATE TRIGGER trg_f5_tv_awaiting BEFORE INSERT OR UPDATE OF last_message_direction, last_message_at ON public.leads
  FOR EACH ROW EXECUTE FUNCTION public.f5_tv_awaiting_reply();

UPDATE public.leads SET awaiting_reply_since = last_message_at
 WHERE awaiting_reply_since IS NULL AND last_message_direction IN ('incoming', 'inbound') AND last_message_at > now() - interval '24 hours';
