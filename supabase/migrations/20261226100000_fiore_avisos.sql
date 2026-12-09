-- Fiore: avisos por evento do sistema. A pessoa escolhe (pela tela ou conversando com o Fiore) o que quer saber
-- (lead novo, degustacao/visita marcada, orcamento, venda, etapa do lead, meta). O F5 monta a mensagem e envia pelo
-- numero do Fiore. Tudo isolado por Master (master_id); RLS ligada e sem policy: so o servidor (service role).
--
-- Captura: gatilhos leves gravam uma linha em fiore_events SOMENTE quando existe aviso ativo daquele Master e tipo
-- (um EXISTS indexado): contas sem aviso nao pagam nada. O servidor processa a caixa a cada minuto (cron do tick).

CREATE TABLE IF NOT EXISTS public.fiore_alerts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  master_id UUID NOT NULL REFERENCES public.collaborators(id) ON DELETE CASCADE,
  contact_id UUID NOT NULL REFERENCES public.fiore_contacts(id) ON DELETE CASCADE,
  event_type TEXT NOT NULL,
  name TEXT NOT NULL DEFAULT '',
  filters JSONB NOT NULL DEFAULT '{}'::jsonb,
  mode TEXT NOT NULL DEFAULT 'instant' CHECK (mode IN ('instant', 'digest')),
  digest_at TEXT,
  active BOOLEAN NOT NULL DEFAULT true,
  created_via TEXT NOT NULL DEFAULT 'tela',
  last_sent_at TIMESTAMPTZ,
  sent_count INTEGER NOT NULL DEFAULT 0,
  last_error TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_fiore_alerts_master_type ON public.fiore_alerts (master_id, event_type) WHERE active;
CREATE INDEX IF NOT EXISTS idx_fiore_alerts_contact ON public.fiore_alerts (contact_id);

CREATE TABLE IF NOT EXISTS public.fiore_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  master_id UUID NOT NULL REFERENCES public.collaborators(id) ON DELETE CASCADE,
  event_type TEXT NOT NULL,
  venue_id UUID,
  entity_id TEXT NOT NULL,
  data JSONB NOT NULL DEFAULT '{}'::jsonb,
  occurred_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  processed_at TIMESTAMPTZ
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_fiore_events_entity ON public.fiore_events (master_id, event_type, entity_id);
CREATE INDEX IF NOT EXISTS idx_fiore_events_pending ON public.fiore_events (occurred_at) WHERE processed_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_fiore_events_master_type ON public.fiore_events (master_id, event_type, occurred_at DESC);

-- Registro do que ja foi enviado (nao repete aviso; tambem limita mensagens por pessoa por hora e metas por periodo)
CREATE TABLE IF NOT EXISTS public.fiore_alert_log (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  contact_id UUID NOT NULL REFERENCES public.fiore_contacts(id) ON DELETE CASCADE,
  alert_id UUID NOT NULL REFERENCES public.fiore_alerts(id) ON DELETE CASCADE,
  dedupe_key TEXT NOT NULL,
  kind TEXT NOT NULL DEFAULT 'event' CHECK (kind IN ('event', 'msg')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_fiore_alert_log ON public.fiore_alert_log (alert_id, dedupe_key);
CREATE INDEX IF NOT EXISTS idx_fiore_alert_log_hour ON public.fiore_alert_log (contact_id, created_at DESC) WHERE kind = 'msg';

-- Pedidos de aviso que o Fiore nao conseguiu atender (fila de produto da Gestao; sem conteudo de cliente)
CREATE TABLE IF NOT EXISTS public.fiore_alert_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  master_id UUID NOT NULL REFERENCES public.collaborators(id) ON DELETE CASCADE,
  contact_id UUID REFERENCES public.fiore_contacts(id) ON DELETE SET NULL,
  request TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_fiore_alert_requests_created ON public.fiore_alert_requests (created_at DESC);

DO $$
DECLARE t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY['fiore_alerts', 'fiore_events', 'fiore_alert_log', 'fiore_alert_requests'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('REVOKE ALL ON public.%I FROM anon, authenticated', t);
    EXECUTE format('GRANT ALL ON public.%I TO service_role', t);
  END LOOP;
END $$;

-- Emissor: so grava quando alguem do Master quer este aviso. Nunca atrapalha a gravacao original.
CREATE OR REPLACE FUNCTION public.f5_fiore_emit(p_master UUID, p_type TEXT, p_venue UUID, p_entity TEXT, p_data JSONB)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF p_master IS NULL OR p_entity IS NULL THEN RETURN; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.fiore_alerts WHERE master_id = p_master AND event_type = p_type AND active) THEN RETURN; END IF;
  INSERT INTO public.fiore_events (master_id, event_type, venue_id, entity_id, data)
  VALUES (p_master, p_type, p_venue, p_entity, COALESCE(p_data, '{}'::jsonb))
  ON CONFLICT DO NOTHING;
EXCEPTION WHEN OTHERS THEN
  RETURN;
END $$;
REVOKE ALL ON FUNCTION public.f5_fiore_emit(UUID, TEXT, UUID, TEXT, JSONB) FROM PUBLIC, anon, authenticated;

-- Lead novo (importacoes em lote nao geram aviso)
CREATE OR REPLACE FUNCTION public.f5_fiore_on_lead_insert() RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NEW.import_batch_id IS NOT NULL OR NEW.master_id IS NULL THEN RETURN NEW; END IF;
  PERFORM public.f5_fiore_emit(NEW.master_id, 'lead.created', NEW.venue_id, NEW.id::text, jsonb_build_object(
    'lead_id', NEW.id, 'code', NEW.code, 'name', NEW.name, 'source', NEW.source_name, 'sdr', NEW.sdr_name, 'event_type', NEW.event_type,
    'unit', (SELECT v.name FROM public.venues v WHERE v.id = NEW.venue_id),
    'funnel', (SELECT f.name FROM public.commercial_funnels f WHERE f.id = NEW.funnel_id)));
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_f5_fiore_lead_insert ON public.leads;
CREATE TRIGGER trg_f5_fiore_lead_insert AFTER INSERT ON public.leads FOR EACH ROW EXECUTE FUNCTION public.f5_fiore_on_lead_insert();

-- Lead mudou de etapa
CREATE OR REPLACE FUNCTION public.f5_fiore_on_lead_stage() RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_from TEXT; v_to TEXT;
BEGIN
  IF NEW.master_id IS NULL OR NEW.import_batch_id IS NOT NULL THEN RETURN NEW; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.fiore_alerts WHERE master_id = NEW.master_id AND event_type = 'lead.stage_changed' AND active) THEN RETURN NEW; END IF;
  SELECT s->>'name' INTO v_to FROM public.commercial_funnels f, jsonb_array_elements(COALESCE(f.stages, '[]'::jsonb)) s WHERE f.id = NEW.funnel_id AND s->>'id' = NEW.stage LIMIT 1;
  SELECT s->>'name' INTO v_from FROM public.commercial_funnels f, jsonb_array_elements(COALESCE(f.stages, '[]'::jsonb)) s WHERE f.id = NEW.funnel_id AND s->>'id' = OLD.stage LIMIT 1;
  PERFORM public.f5_fiore_emit(NEW.master_id, 'lead.stage_changed', NEW.venue_id, NEW.id::text || ':' || COALESCE(NEW.stage, '') || ':' || extract(epoch FROM now())::bigint::text, jsonb_build_object(
    'lead_id', NEW.id, 'code', NEW.code, 'name', NEW.name, 'sdr', NEW.sdr_name, 'closer', NEW.closer_name,
    'from', COALESCE(v_from, OLD.stage), 'to', COALESCE(v_to, NEW.stage),
    'unit', (SELECT v.name FROM public.venues v WHERE v.id = NEW.venue_id),
    'funnel', (SELECT f.name FROM public.commercial_funnels f WHERE f.id = NEW.funnel_id)));
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_f5_fiore_lead_stage ON public.leads;
CREATE TRIGGER trg_f5_fiore_lead_stage AFTER UPDATE OF stage ON public.leads FOR EACH ROW WHEN (OLD.stage IS DISTINCT FROM NEW.stage) EXECUTE FUNCTION public.f5_fiore_on_lead_stage();

-- Agendamento marcado (visita, degustacao...) e mudanca de status (realizado, cancelado...)
CREATE OR REPLACE FUNCTION public.f5_fiore_on_appointment() RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_master UUID; v_type TEXT; v_unit TEXT; v_sdr TEXT; v_closer TEXT;
BEGIN
  IF NEW.venue_id IS NULL THEN RETURN NEW; END IF;
  SELECT v.master_id, v.name INTO v_master, v_unit FROM public.venues v WHERE v.id = NEW.venue_id;
  IF v_master IS NULL THEN RETURN NEW; END IF;
  v_type := CASE WHEN TG_OP = 'INSERT' THEN 'appointment.created' ELSE 'appointment.status' END;
  IF NOT EXISTS (SELECT 1 FROM public.fiore_alerts WHERE master_id = v_master AND event_type = v_type AND active) THEN RETURN NEW; END IF;
  IF NEW.lead_id IS NOT NULL THEN SELECT l.sdr_name, l.closer_name INTO v_sdr, v_closer FROM public.leads l WHERE l.id = NEW.lead_id; END IF;
  PERFORM public.f5_fiore_emit(v_master, v_type, NEW.venue_id, NEW.id::text || CASE WHEN TG_OP = 'UPDATE' THEN ':' || COALESCE(NEW.status, '') ELSE '' END, jsonb_build_object(
    'appointment_id', NEW.id, 'category', NEW.category, 'kind', NEW.commitment_type, 'title', NEW.title, 'lead_name', NEW.lead_name, 'status', NEW.status,
    'date', NEW.date, 'time', NEW.time, 'pax', NEW.pax, 'responsible', NEW.responsible_name, 'sdr', v_sdr, 'closer', COALESCE(NEW.responsible_name, v_closer), 'unit', v_unit));
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_f5_fiore_appt_insert ON public.appointments;
CREATE TRIGGER trg_f5_fiore_appt_insert AFTER INSERT ON public.appointments FOR EACH ROW EXECUTE FUNCTION public.f5_fiore_on_appointment();
DROP TRIGGER IF EXISTS trg_f5_fiore_appt_status ON public.appointments;
CREATE TRIGGER trg_f5_fiore_appt_status AFTER UPDATE OF status ON public.appointments FOR EACH ROW WHEN (OLD.status IS DISTINCT FROM NEW.status) EXECUTE FUNCTION public.f5_fiore_on_appointment();

-- Orcamento (proposta) registrado
CREATE OR REPLACE FUNCTION public.f5_fiore_on_proposal() RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NEW.master_id IS NULL THEN RETURN NEW; END IF;
  PERFORM public.f5_fiore_emit(NEW.master_id, 'proposal.created', NEW.venue_id, NEW.id::text, jsonb_build_object(
    'proposal_id', NEW.id, 'code', NEW.proposal_code, 'name', COALESCE(NEW.client_snapshot->>'name', NEW.title), 'amount', NEW.total_amount, 'package', NEW.package_name,
    'event_type', NEW.event_type, 'event_date', NEW.event_date, 'sdr', NEW.sdr_name, 'closer', NEW.closer_name,
    'unit', (SELECT v.name FROM public.venues v WHERE v.id = NEW.venue_id)));
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_f5_fiore_proposal ON public.proposals;
CREATE TRIGGER trg_f5_fiore_proposal AFTER INSERT ON public.proposals FOR EACH ROW EXECUTE FUNCTION public.f5_fiore_on_proposal();

-- Venda fechada (contrato aprovado). Contrato antigo (importacao/historico) nao gera aviso.
CREATE OR REPLACE FUNCTION public.f5_fiore_on_contract() RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NEW.master_id IS NULL OR NEW.approval_status IS DISTINCT FROM 'approved' THEN RETURN NEW; END IF;
  IF TG_OP = 'UPDATE' AND OLD.approval_status IS NOT DISTINCT FROM 'approved' THEN RETURN NEW; END IF;
  IF NEW.closed_at IS NOT NULL AND NEW.closed_at < (current_date - 7) THEN RETURN NEW; END IF;
  PERFORM public.f5_fiore_emit(NEW.master_id, 'contract.closed', NEW.venue_id, NEW.id::text, jsonb_build_object(
    'contract_id', NEW.id, 'code', NEW.contract_code, 'name', COALESCE(NEW.client_snapshot->>'name', NEW.title), 'amount', NEW.total_amount, 'package', NEW.package_name,
    'event_type', NEW.event_type, 'event_date', NEW.event_date, 'sdr', NEW.sdr_name, 'closer', NEW.closer_name,
    'unit', (SELECT v.name FROM public.venues v WHERE v.id = NEW.venue_id)));
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_f5_fiore_contract ON public.contracts;
CREATE TRIGGER trg_f5_fiore_contract AFTER INSERT OR UPDATE OF approval_status ON public.contracts FOR EACH ROW WHEN (NEW.approval_status = 'approved') EXECUTE FUNCTION public.f5_fiore_on_contract();
