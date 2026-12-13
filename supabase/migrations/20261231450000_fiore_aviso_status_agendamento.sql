-- Fiore avisa tambem quando um agendamento muda: confirmado, realizado, nao compareceu, cancelado e remarcado
-- (inclusive remarcado pela troca de data/hora no mesmo registro). Idempotente; escopado por master_id.

CREATE OR REPLACE FUNCTION public.f5_fiore_on_appointment() RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_master UUID; v_type TEXT; v_unit TEXT; v_sdr TEXT; v_closer TEXT; v_lead TEXT; v_kind TEXT;
        v_status TEXT; v_entity TEXT; v_prev_date TEXT; v_prev_time TEXT;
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
  v_kind := COALESCE(NULLIF(NEW.commitment_type, ''),
    CASE WHEN COALESCE(NEW.title, '') || ' ' || COALESCE(NEW.category, '') ~* 'degust|tasting|buffet' THEN 'tasting'
         WHEN COALESCE(NEW.title, '') || ' ' || COALESCE(NEW.category, '') ~* 'visit' THEN 'visit' END);
  PERFORM public.f5_fiore_emit(v_master, v_type, NEW.venue_id, v_entity, jsonb_build_object(
    'appointment_id', NEW.id, 'category', NEW.category, 'kind', v_kind, 'title', NEW.title, 'lead_name', COALESCE(NEW.lead_name, v_lead), 'status', v_status,
    'date', NEW.date, 'time', NEW.time, 'prev_date', v_prev_date, 'prev_time', v_prev_time, 'pax', NEW.pax, 'responsible', NEW.responsible_name,
    'sdr', v_sdr, 'closer', COALESCE(NEW.responsible_name, v_closer), 'unit', v_unit));
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS trg_f5_fiore_appt_status ON public.appointments;
CREATE TRIGGER trg_f5_fiore_appt_status AFTER UPDATE OF status, date, time ON public.appointments FOR EACH ROW
  WHEN (OLD.status IS DISTINCT FROM NEW.status OR OLD.date IS DISTINCT FROM NEW.date OR OLD.time IS DISTINCT FROM NEW.time)
  EXECUTE FUNCTION public.f5_fiore_on_appointment();

-- Quem ja recebe "agendamento marcado" passa a receber tambem as mudancas (mesmo contato, mesmos filtros de unidade e tipo)
INSERT INTO public.fiore_alerts (master_id, contact_id, event_type, name, filters, mode, active, created_via)
SELECT a.master_id, a.contact_id, 'appointment.status', 'Mudanças de agendamento',
       jsonb_build_object('statuses', jsonb_build_array('confirmed', 'completed', 'no_show', 'cancelled', 'canceled', 'rescheduled'))
         || (a.filters - 'statuses'), 'instant', true, 'migracao'
  FROM public.fiore_alerts a
 WHERE a.event_type = 'appointment.created' AND a.active AND a.mode = 'instant'
   AND NOT EXISTS (SELECT 1 FROM public.fiore_alerts b WHERE b.contact_id = a.contact_id AND b.event_type = 'appointment.status');
