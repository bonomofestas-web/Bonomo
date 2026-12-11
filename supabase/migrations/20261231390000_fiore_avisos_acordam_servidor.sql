-- Fiore: os avisos por evento nunca chegavam. Causa 1: o relógio do banco (pg_cron) só acordava o servidor quando havia tarefa
-- ou fila do Fiore vencida; evento pendente em fiore_events nao contava. Causa 2: agendamentos sem o tipo preenchido
-- (commitment_type nulo) nao casavam com o filtro "degustacao". Idempotente.

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM vault.decrypted_secrets WHERE name = 'cron_secret') THEN
    PERFORM cron.schedule('fiore-tasks-tick', '* * * * *', $job$
      SELECT net.http_post(
        url := 'https://sistemaf5.com.br/api/mcp?action=tick',
        headers := jsonb_build_object('Content-Type', 'application/json',
          'Authorization', 'Bearer ' || (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'cron_secret' LIMIT 1)),
        body := '{}'::jsonb, timeout_milliseconds := 30000)
      WHERE EXISTS (SELECT 1 FROM public.fiore_tasks WHERE active AND next_run_at IS NOT NULL AND next_run_at <= now())
         OR EXISTS (SELECT 1 FROM public.fiore_queue WHERE (status = 'queued' AND available_at <= now()) OR (status = 'active' AND started_at < now() - interval '3 minutes'))
         OR EXISTS (SELECT 1 FROM public.fiore_events WHERE processed_at IS NULL)
         OR (EXTRACT(MINUTE FROM now())::int % 5 = 0 AND EXISTS (SELECT 1 FROM public.fiore_alerts WHERE active AND (mode = 'digest' OR event_type = 'goal.progress')))
         OR (EXTRACT(MINUTE FROM now())::int = 7 AND EXISTS (SELECT 1 FROM public.fiore_alerts));
    $job$);
  END IF;
END $$;

-- Tipo e nome do cliente tambem quando o agendamento nao os traz preenchidos
CREATE OR REPLACE FUNCTION public.f5_fiore_on_appointment() RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_master UUID; v_type TEXT; v_unit TEXT; v_sdr TEXT; v_closer TEXT; v_lead TEXT; v_kind TEXT;
BEGIN
  IF NEW.venue_id IS NULL THEN RETURN NEW; END IF;
  SELECT v.master_id, v.name INTO v_master, v_unit FROM public.venues v WHERE v.id = NEW.venue_id;
  IF v_master IS NULL THEN RETURN NEW; END IF;
  v_type := CASE WHEN TG_OP = 'INSERT' THEN 'appointment.created' ELSE 'appointment.status' END;
  IF NOT EXISTS (SELECT 1 FROM public.fiore_alerts WHERE master_id = v_master AND event_type = v_type AND active) THEN RETURN NEW; END IF;
  IF NEW.lead_id IS NOT NULL THEN SELECT l.sdr_name, l.closer_name, l.name INTO v_sdr, v_closer, v_lead FROM public.leads l WHERE l.id = NEW.lead_id AND l.master_id = v_master; END IF;
  v_kind := COALESCE(NEW.commitment_type,
    CASE WHEN COALESCE(NEW.title, '') || ' ' || COALESCE(NEW.category, '') ~* 'degust|tasting' THEN 'tasting'
         WHEN COALESCE(NEW.title, '') || ' ' || COALESCE(NEW.category, '') ~* 'visit' THEN 'visit' END);
  PERFORM public.f5_fiore_emit(v_master, v_type, NEW.venue_id, NEW.id::text || CASE WHEN TG_OP = 'UPDATE' THEN ':' || COALESCE(NEW.status, '') ELSE '' END, jsonb_build_object(
    'appointment_id', NEW.id, 'category', NEW.category, 'kind', v_kind, 'title', NEW.title, 'lead_name', COALESCE(NEW.lead_name, v_lead), 'status', NEW.status,
    'date', NEW.date, 'time', NEW.time, 'pax', NEW.pax, 'responsible', NEW.responsible_name, 'sdr', v_sdr, 'closer', COALESCE(NEW.responsible_name, v_closer), 'unit', v_unit));
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN RETURN NEW;
END $$;
