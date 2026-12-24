-- Crédito do agendamento: agendamento marcado por agente de IA é do agente (appointments.sdr_id = o agente).
-- Dentro do expediente do funil o crédito é sempre dele; fora do expediente só se ele conduziu a conversa
-- (falou antes da marcação e nenhuma mensagem de pessoa antes). Senão continua com o SDR responsável.
-- Em UPDATE só age quando a chamada vem do servidor (sem usuário logado), para não desfazer ajuste manual de gerente. Idempotente.

CREATE OR REPLACE FUNCTION public.f5_agent_conducted(p_lead UUID, p_until TIMESTAMPTZ) RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM public.lead_activities x WHERE x.lead_id = p_lead AND x.timestamp < p_until AND x.metadata ->> 'via' = 'ai_agent')
     AND NOT EXISTS (SELECT 1 FROM public.lead_activities x WHERE x.lead_id = p_lead AND x.timestamp < p_until AND x.type = 'contact'
                       AND COALESCE((x.metadata ->> 'fromMe')::boolean, false) AND COALESCE(x.metadata ->> 'via', '') <> 'ai_agent'
                       AND COALESCE(x.title, '') <> 'Mensagem Visualizada')
$$;
REVOKE ALL ON FUNCTION public.f5_agent_conducted(UUID, TIMESTAMPTZ) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.f5_appointment_agent_credit() RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_funnel UUID; v_at TIMESTAMPTZ := COALESCE(NEW.created_at, now());
BEGIN
  IF NEW.scheduled_by_id IS NULL OR NEW.lead_id IS NULL OR NEW.commitment_type IS NULL THEN RETURN NEW; END IF;
  IF TG_OP = 'UPDATE' AND auth.uid() IS NOT NULL THEN RETURN NEW; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.collaborators c WHERE c.id = NEW.scheduled_by_id AND c.is_agent IS TRUE) THEN RETURN NEW; END IF;
  IF NEW.sdr_id IS NOT DISTINCT FROM NEW.scheduled_by_id THEN RETURN NEW; END IF;
  SELECT l.funnel_id INTO v_funnel FROM public.leads l WHERE l.id = NEW.lead_id;
  IF NOT public.f5_agent_off_hours(v_funnel, v_at) OR public.f5_agent_conducted(NEW.lead_id, v_at) THEN
    NEW.sdr_id := NEW.scheduled_by_id;
  END IF;
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN RETURN NEW; -- o crédito nunca derruba o agendamento
END $$;
REVOKE ALL ON FUNCTION public.f5_appointment_agent_credit() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_appointment_sign_credit ON public.appointments;
CREATE TRIGGER trg_appointment_sign_credit BEFORE INSERT OR UPDATE OF sdr_id, scheduled_by_id ON public.appointments
  FOR EACH ROW EXECUTE FUNCTION public.f5_appointment_agent_credit();
NOTIFY pgrst, 'reload schema';
