-- Remarcar gera UM aviso so do Fiore ("Degustacao remarcada ... Era / Dia"), nao "remarcada" + "marcada".
-- Cobre as duas ordens: novo criado antes de o antigo virar 'rescheduled' (app) e o inverso (agente de IA).
-- Se o primeiro aviso ja foi enviado, o segundo e descartado. Idempotente; escopado por master_id.

CREATE OR REPLACE FUNCTION public.f5_fiore_on_appointment() RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_master UUID; v_type TEXT; v_unit TEXT; v_sdr TEXT; v_closer TEXT; v_lead TEXT; v_kind TEXT;
        v_status TEXT; v_entity TEXT; v_prev_date TEXT; v_prev_time TEXT; v_by TEXT; v_by_agent BOOLEAN := false;
        v_sib RECORD; v_ev RECORD; v_date DATE; v_time TEXT; v_new_id UUID; v_pax INT; v_resp TEXT;
BEGIN
  IF NEW.venue_id IS NULL THEN RETURN NEW; END IF;
  SELECT v.master_id, v.name INTO v_master, v_unit FROM public.venues v WHERE v.id = NEW.venue_id;
  IF v_master IS NULL THEN RETURN NEW; END IF;
  v_status := COALESCE(NEW.status, '');
  v_date := NEW.date; v_time := NEW.time; v_pax := NEW.pax; v_resp := NEW.responsible_name;
  IF TG_OP = 'INSERT' THEN
    v_type := 'appointment.created'; v_entity := NEW.id::text;
    -- O antigo ja virou 'remarcado' e o aviso esta na fila: completa esse aviso com o novo horario e nao cria outro
    IF NEW.lead_id IS NOT NULL AND v_status IN ('scheduled', 'confirmed', 'reschedule_target') THEN
      SELECT e.id INTO v_ev FROM public.fiore_events e
       WHERE e.master_id = v_master AND e.event_type = 'appointment.status' AND e.processed_at IS NULL
         AND e.occurred_at >= now() - interval '10 minutes' AND e.data->>'status' = 'rescheduled'
         AND e.data->>'new_appointment_id' IS NULL AND e.venue_id IS NOT DISTINCT FROM NEW.venue_id
         AND EXISTS (SELECT 1 FROM public.appointments o WHERE o.id::text = e.data->>'appointment_id' AND o.id <> NEW.id
                      AND o.lead_id = NEW.lead_id AND o.commitment_type IS NOT DISTINCT FROM NEW.commitment_type)
       ORDER BY e.occurred_at DESC LIMIT 1;
      IF FOUND THEN
        UPDATE public.fiore_events SET data = data || jsonb_build_object('prev_date', data->>'date', 'prev_time', data->>'time',
               'date', NEW.date, 'time', NEW.time, 'new_appointment_id', NEW.id, 'pax', NEW.pax, 'responsible', NEW.responsible_name,
               'closer', COALESCE(NEW.responsible_name, data->>'closer'))
         WHERE id = v_ev.id;
        RETURN NEW;
      END IF;
    END IF;
  ELSE
    v_type := 'appointment.status';
    IF OLD.status IS DISTINCT FROM NEW.status THEN
      v_entity := NEW.id::text || ':' || v_status || ':' || extract(epoch FROM now())::bigint::text;
      -- O novo ja nasceu e o aviso "marcada" dele ainda esta na fila: troca pelo aviso unico de remarcacao
      IF v_status = 'rescheduled' AND NEW.lead_id IS NOT NULL THEN
        SELECT a.id, a.date, a.time, a.pax, a.responsible_name INTO v_sib FROM public.appointments a
         WHERE a.lead_id = NEW.lead_id AND a.venue_id = NEW.venue_id AND a.id <> NEW.id
           AND a.commitment_type IS NOT DISTINCT FROM NEW.commitment_type
           AND a.status IN ('scheduled', 'confirmed', 'reschedule_target') AND a.created_at >= now() - interval '10 minutes'
           AND EXISTS (SELECT 1 FROM public.fiore_events e WHERE e.master_id = v_master AND e.event_type = 'appointment.created'
                        AND e.entity_id = a.id::text AND e.processed_at IS NULL)
         ORDER BY a.created_at DESC LIMIT 1;
        IF FOUND THEN
          DELETE FROM public.fiore_events WHERE master_id = v_master AND event_type = 'appointment.created'
             AND entity_id = v_sib.id::text AND processed_at IS NULL;
          v_prev_date := OLD.date::text; v_prev_time := OLD.time::text;
          v_new_id := v_sib.id; v_date := v_sib.date; v_time := v_sib.time; v_pax := v_sib.pax; v_resp := COALESCE(v_sib.responsible_name, NEW.responsible_name);
          v_entity := NEW.id::text || ':rescheduled:' || COALESCE(v_date::text, '') || COALESCE(v_time::text, '');
        END IF;
      END IF;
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
    'date', v_date, 'time', v_time, 'prev_date', v_prev_date, 'prev_time', v_prev_time, 'pax', v_pax, 'responsible', v_resp,
    'new_appointment_id', v_new_id,
    'booked_by', v_by, 'booked_by_agent', v_by_agent, 'sdr', v_sdr, 'closer', COALESCE(v_resp, v_closer), 'unit', v_unit));
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN RETURN NEW;
END $$;
