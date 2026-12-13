-- O aviso privado ao vendedor so saia para agendamento criado pelo agente (commitment_type preenchido).
-- Agendamento marcado por pessoa pela tela vem sem commitment_type: o tipo passa a sair do titulo/categoria.
CREATE OR REPLACE FUNCTION public.f5_fiore_on_appt_assigned() RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_master UUID; v_kind TEXT;
BEGIN
  IF NEW.venue_id IS NULL OR NEW.responsible_collaborator_id IS NULL THEN RETURN NEW; END IF;
  v_kind := COALESCE(NULLIF(NEW.commitment_type, ''),
    CASE WHEN COALESCE(NEW.title, '') || ' ' || COALESCE(NEW.category, '') ~* 'degust|tasting|buffet' THEN 'tasting'
         WHEN COALESCE(NEW.title, '') || ' ' || COALESCE(NEW.category, '') ~* 'visit' THEN 'visit' END);
  IF COALESCE(v_kind, '') NOT IN ('visit', 'tasting') THEN RETURN NEW; END IF;
  SELECT v.master_id INTO v_master FROM public.venues v WHERE v.id = NEW.venue_id;
  IF v_master IS NULL THEN RETURN NEW; END IF;
  INSERT INTO public.fiore_events (master_id, event_type, venue_id, entity_id, data)
  VALUES (v_master, 'appointment.assigned', NEW.venue_id, NEW.id::text || ':' || NEW.responsible_collaborator_id::text,
    jsonb_build_object('appointment_id', NEW.id, 'collaborator_id', NEW.responsible_collaborator_id))
  ON CONFLICT DO NOTHING;
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN RETURN NEW;
END $$;
