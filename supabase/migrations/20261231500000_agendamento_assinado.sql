-- Assinatura de quem marcou: toda vez que um agendamento nasce, fica gravado quem marcou (pessoa logada ou agente de IA),
-- separado do SDR de apoio (sdr_id). O aviso do Fiore mostra os dois. Idempotente.

CREATE OR REPLACE FUNCTION public.f5_appointment_sign() RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_me UUID; v_name TEXT;
BEGIN
  IF NEW.scheduled_by_id IS NULL AND NEW.scheduled_by_name IS NOT NULL THEN
    SELECT c.id INTO NEW.scheduled_by_id FROM public.collaborators c, public.venues v
     WHERE c.is_agent IS TRUE AND v.id = NEW.venue_id AND COALESCE(c.master_id, c.id) = v.master_id
       AND NEW.scheduled_by_name = 'Agente ' || c.name LIMIT 1;
  END IF;
  IF NEW.scheduled_by_id IS NULL THEN
    v_me := public.f5_my_collaborator_id();
    IF v_me IS NOT NULL THEN
      SELECT c.name INTO v_name FROM public.collaborators c WHERE c.id = v_me;
      NEW.scheduled_by_id := v_me;
      IF NEW.scheduled_by_name IS NULL THEN NEW.scheduled_by_name := v_name; END IF;
    END IF;
  END IF;
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_appointment_sign ON public.appointments;
CREATE TRIGGER trg_appointment_sign BEFORE INSERT ON public.appointments FOR EACH ROW EXECUTE FUNCTION public.f5_appointment_sign();

CREATE OR REPLACE FUNCTION public.f5_fiore_on_appointment() RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_master UUID; v_type TEXT; v_unit TEXT; v_sdr TEXT; v_closer TEXT; v_lead TEXT; v_kind TEXT;
        v_status TEXT; v_entity TEXT; v_prev_date TEXT; v_prev_time TEXT; v_by TEXT; v_by_agent BOOLEAN := false;
BEGIN
  IF NEW.venue_id IS NULL THEN RETURN NEW; END IF;
  SELECT v.master_id, v.name INTO v_master, v_unit FROM public.venues v WHERE v.id = NEW.venue_id;
  IF v_master IS NULL THEN RETURN NEW; END IF;
  v_status := COALESCE(NEW.status, '');
  IF TG_OP = 'INSERT' THEN
    v_type := 'appointment.created'; v_entity := NEW.id::text;
  ELSE
    v_type := 'appointment.status';
    IF OLD.status IS DISTINCT FROM NEW.status THEN
      v_entity := NEW.id::text || ':' || v_status || ':' || extract(epoch FROM now())::bigint::text;
    ELSIF (OLD.date IS DISTINCT FROM NEW.date OR OLD.time IS DISTINCT FROM NEW.time)
          AND v_status IN ('scheduled', 'confirmed', 'in_progress') THEN
      -- remarcado no mesmo registro: o aviso diz "de ... para ..."
      v_status := 'rescheduled';
      v_prev_date := OLD.date::text; v_prev_time := OLD.time::text;
      v_entity := NEW.id::text || ':rescheduled:' || COALESCE(NEW.date::text, '') || COALESCE(NEW.time::text, '');
    ELSE
      RETURN NEW;
    END IF;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.fiore_alerts WHERE master_id = v_master AND event_type = v_type AND active) THEN RETURN NEW; END IF;
  IF NEW.lead_id IS NOT NULL THEN SELECT l.sdr_name, l.closer_name, l.name INTO v_sdr, v_closer, v_lead FROM public.leads l WHERE l.id = NEW.lead_id AND l.master_id = v_master; END IF;
  IF NEW.scheduled_by_id IS NOT NULL THEN SELECT c.name, COALESCE(c.is_agent, false) INTO v_by, v_by_agent FROM public.collaborators c WHERE c.id = NEW.scheduled_by_id; END IF;
  v_by := COALESCE(v_by, NEW.scheduled_by_name);
  v_kind := COALESCE(NULLIF(NEW.commitment_type, ''),
    CASE WHEN COALESCE(NEW.title, '') || ' ' || COALESCE(NEW.category, '') ~* 'degust|tasting|buffet' THEN 'tasting'
         WHEN COALESCE(NEW.title, '') || ' ' || COALESCE(NEW.category, '') ~* 'visit' THEN 'visit' END);
  PERFORM public.f5_fiore_emit(v_master, v_type, NEW.venue_id, v_entity, jsonb_build_object(
    'appointment_id', NEW.id, 'category', NEW.category, 'kind', v_kind, 'title', NEW.title, 'lead_name', COALESCE(NEW.lead_name, v_lead), 'status', v_status,
    'date', NEW.date, 'time', NEW.time, 'prev_date', v_prev_date, 'prev_time', v_prev_time, 'pax', NEW.pax, 'responsible', NEW.responsible_name,
    'booked_by', v_by, 'booked_by_agent', v_by_agent, 'sdr', v_sdr, 'closer', COALESCE(NEW.responsible_name, v_closer), 'unit', v_unit));
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN RETURN NEW;
END $$;

