-- Agendamento (visita/degustação) cancelado: gera uma tarefa de remarcação para o SDR do lead (uma por agendamento).
CREATE OR REPLACE FUNCTION public.f5_appointment_cancelled_task() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE l RECORD; kind TEXT;
BEGIN
  IF NEW.lead_id IS NULL THEN RETURN NEW; END IF;
  SELECT id, name, master_id, venue_id, sdr_id INTO l FROM leads WHERE id = NEW.lead_id;
  IF NOT FOUND OR l.sdr_id IS NULL THEN RETURN NEW; END IF;
  IF EXISTS (SELECT 1 FROM admin_tasks WHERE lead_id = l.id AND custom_properties ->> 'cancelledAppointmentId' = NEW.id::text) THEN RETURN NEW; END IF;
  kind := CASE WHEN lower(coalesce(NEW.category, '') || ' ' || coalesce(NEW.title, '')) LIKE '%degust%' THEN 'degustação' ELSE 'visita' END;
  INSERT INTO admin_tasks (master_id, lead_id, venue_id, title, description, due_date, due_time, status, priority, type, created_by_name, assigned_to_ids, custom_properties)
  VALUES (l.master_id, l.id, COALESCE(l.venue_id, NEW.venue_id), 'Remarcar ' || kind || ' de ' || COALESCE(l.name, NEW.lead_name, 'cliente'),
          'A ' || kind || ' de ' || to_char(NEW.date, 'DD/MM/YYYY') || ' foi cancelada. Entre em contato e remarque.',
          (now() AT TIME ZONE 'America/Sao_Paulo')::date, NULL, 'todo', 'high', 'followup', 'Sistema', ARRAY[l.sdr_id],
          jsonb_build_object('masterId', l.master_id, 'cancelledAppointmentId', NEW.id::text, 'createdVia', 'appointment_cancelled'));
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS trg_appointment_cancelled_task ON public.appointments;
CREATE TRIGGER trg_appointment_cancelled_task AFTER UPDATE OF status ON public.appointments
  FOR EACH ROW WHEN (NEW.status IN ('cancelled', 'canceled') AND OLD.status IS DISTINCT FROM NEW.status)
  EXECUTE FUNCTION public.f5_appointment_cancelled_task();
