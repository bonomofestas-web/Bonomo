-- Agendamento de uma unidade nunca fica preso a lead de outra unidade.
-- 1) Agendamento com lead precisa estar na mesma unidade do lead (sem unidade, herda a do lead).
-- 2) Ao trocar a unidade do lead, o que estava em aberto na unidade antiga e cancelado (historico fica).
-- Sem tabela nova; o isolamento entre Masters nao muda (so compara venue do agendamento com venue do lead).

CREATE OR REPLACE FUNCTION public.f5_guard_appointment_venue() RETURNS trigger
LANGUAGE plpgsql SET search_path = public AS $$
DECLARE v_venue uuid;
BEGIN
  IF NEW.lead_id IS NULL THEN RETURN NEW; END IF;
  SELECT venue_id INTO v_venue FROM public.leads WHERE id = NEW.lead_id;
  IF v_venue IS NULL THEN RETURN NEW; END IF;
  IF NEW.venue_id IS NULL THEN NEW.venue_id := v_venue; RETURN NEW; END IF;
  IF NEW.venue_id IS DISTINCT FROM v_venue THEN
    RAISE EXCEPTION 'Agendamento de outra unidade: o lead pertence a uma unidade diferente da do agendamento.' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS trg_f5_guard_appointment_venue ON public.appointments;
CREATE TRIGGER trg_f5_guard_appointment_venue BEFORE INSERT OR UPDATE OF lead_id, venue_id ON public.appointments
  FOR EACH ROW EXECUTE FUNCTION public.f5_guard_appointment_venue();

CREATE OR REPLACE FUNCTION public.f5_lead_venue_changed() RETURNS trigger
LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  UPDATE public.appointments
     SET status = 'cancelled',
         notes = trim(both E'\n' from coalesce(notes, '') || E'\n[Cancelado: lead transferido para outra unidade]')
   WHERE lead_id = NEW.id AND venue_id IS DISTINCT FROM NEW.venue_id AND status IN ('scheduled', 'confirmed');
  IF NEW.tasting_commitment IS NOT NULL AND NEW.tasting_commitment->>'status' = 'scheduled'
     AND coalesce(NEW.tasting_commitment->>'venueId', '') NOT IN ('', NEW.venue_id::text) THEN
    NEW.tasting_commitment := jsonb_set(NEW.tasting_commitment, '{status}', '"cancelled"');
  END IF;
  IF NEW.visit_commitment IS NOT NULL AND NEW.visit_commitment->>'status' = 'scheduled'
     AND coalesce(NEW.visit_commitment->>'venueId', '') NOT IN ('', NEW.venue_id::text) THEN
    NEW.visit_commitment := jsonb_set(NEW.visit_commitment, '{status}', '"cancelled"');
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS trg_f5_lead_venue_changed ON public.leads;
CREATE TRIGGER trg_f5_lead_venue_changed BEFORE UPDATE OF venue_id ON public.leads
  FOR EACH ROW WHEN (OLD.venue_id IS DISTINCT FROM NEW.venue_id) EXECUTE FUNCTION public.f5_lead_venue_changed();
