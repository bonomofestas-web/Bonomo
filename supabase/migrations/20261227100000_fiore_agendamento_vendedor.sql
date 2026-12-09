-- Fiore avisa o vendedor (closer/responsavel) no privado sempre que um agendamento e designado a ele.
-- Captura direta na caixa fiore_events (nao depende de aviso criado por ninguem): o servidor monta a ficha e envia pelo numero do Fiore.

ALTER TABLE public.appointments ADD COLUMN IF NOT EXISTS scheduled_by_name TEXT;

CREATE OR REPLACE FUNCTION public.f5_fiore_on_appt_assigned() RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_master UUID;
BEGIN
  IF NEW.venue_id IS NULL OR NEW.responsible_collaborator_id IS NULL THEN RETURN NEW; END IF;
  IF COALESCE(NEW.commitment_type, '') NOT IN ('visit', 'tasting') THEN RETURN NEW; END IF;
  SELECT v.master_id INTO v_master FROM public.venues v WHERE v.id = NEW.venue_id;
  IF v_master IS NULL THEN RETURN NEW; END IF;
  INSERT INTO public.fiore_events (master_id, event_type, venue_id, entity_id, data)
  VALUES (v_master, 'appointment.assigned', NEW.venue_id, NEW.id::text || ':' || NEW.responsible_collaborator_id::text,
    jsonb_build_object('appointment_id', NEW.id, 'collaborator_id', NEW.responsible_collaborator_id))
  ON CONFLICT DO NOTHING;
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.f5_fiore_on_appt_assigned() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_f5_fiore_appt_assigned_ins ON public.appointments;
CREATE TRIGGER trg_f5_fiore_appt_assigned_ins AFTER INSERT ON public.appointments FOR EACH ROW EXECUTE FUNCTION public.f5_fiore_on_appt_assigned();
DROP TRIGGER IF EXISTS trg_f5_fiore_appt_assigned_upd ON public.appointments;
CREATE TRIGGER trg_f5_fiore_appt_assigned_upd AFTER UPDATE OF responsible_collaborator_id ON public.appointments FOR EACH ROW
  WHEN (OLD.responsible_collaborator_id IS DISTINCT FROM NEW.responsible_collaborator_id) EXECUTE FUNCTION public.f5_fiore_on_appt_assigned();
