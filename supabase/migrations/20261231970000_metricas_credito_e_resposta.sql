-- Metricas do dashboard: credito dos agendamentos do agente, agentes do Master e "de quem o agente assumiu". Tudo por Master. Idempotente.

-- 1) Agendamentos marcados por agente que ficaram sem assinatura (anteriores a scheduled_by_id):
--    a anotacao "(Agendamento)" do agente no historico aponta o agendamento criado.
UPDATE public.appointments a SET scheduled_by_id = c.id, scheduled_by_name = 'Agente ' || c.name
  FROM public.lead_activities n, public.collaborators c, public.venues v
 WHERE a.scheduled_by_id IS NULL AND a.lead_id = n.lead_id AND n.metadata->>'appointmentId' = a.id::text
   AND n.title LIKE '%(Agendamento)' AND c.id::text = n.author_id::text AND c.is_agent IS TRUE
   AND v.id = a.venue_id AND COALESCE(c.master_id, c.id) = v.master_id;

-- 2) Agentes de IA do Master logado (a resposta do agente e medida em nome dele, em tempo real)
CREATE OR REPLACE FUNCTION public.f5_agent_ids()
RETURNS SETOF uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT c.id FROM public.collaborators c
   WHERE c.is_agent IS TRUE AND COALESCE(c.master_id, c.id) = public.f5_current_master_id()
$$;
REVOKE ALL ON FUNCTION public.f5_agent_ids() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.f5_agent_ids() TO authenticated;

-- 3) Primeira mensagem de cada agente ao cliente, por lead (participacao em agendamento de outra pessoa)
CREATE OR REPLACE FUNCTION public.f5_agent_first_message(p_leads uuid[])
RETURNS TABLE (lead_id uuid, agent_id uuid, first_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT a.lead_id, c.id, min(a.timestamp)::timestamptz
    FROM public.lead_activities a
    JOIN public.leads l ON l.id = a.lead_id
    JOIN public.collaborators c ON c.id::text = a.author_id::text AND c.is_agent IS TRUE
   WHERE a.lead_id = ANY (p_leads) AND l.master_id = public.f5_current_master_id()
     AND COALESCE(c.master_id, c.id) = l.master_id
     AND a.type = 'contact' AND COALESCE(a.metadata->>'isSessionEnd', '') <> 'true'
   GROUP BY 1, 2
$$;
REVOKE ALL ON FUNCTION public.f5_agent_first_message(uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.f5_agent_first_message(uuid[]) TO authenticated;

-- 4) Quando o agente assume por demora, a nota guarda de quem o lead era
CREATE OR REPLACE FUNCTION public.f5_note_prev_sdr() RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v UUID;
BEGIN
  SELECT s.prev_sdr_id INTO v FROM public.agent_lead_state s WHERE s.lead_id = NEW.lead_id;
  IF v IS NOT NULL THEN NEW.metadata := NEW.metadata || jsonb_build_object('prevSdrId', v); END IF;
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN RETURN NEW; -- a medicao nunca impede o agente de assumir
END $$;
DROP TRIGGER IF EXISTS trg_note_prev_sdr ON public.lead_activities;
CREATE TRIGGER trg_note_prev_sdr BEFORE INSERT ON public.lead_activities FOR EACH ROW
  WHEN (NEW.type = 'note' AND NEW.title = 'Agente de IA assumiu o atendimento') EXECUTE FUNCTION public.f5_note_prev_sdr();

-- historico: so a nota mais recente de cada lead (o estado guarda apenas a ultima tomada)
UPDATE public.lead_activities a SET metadata = a.metadata || jsonb_build_object('prevSdrId', s.prev_sdr_id)
  FROM public.agent_lead_state s,
       (SELECT DISTINCT ON (lead_id) id FROM public.lead_activities
         WHERE type = 'note' AND title = 'Agente de IA assumiu o atendimento' ORDER BY lead_id, timestamp DESC) z
 WHERE a.id = z.id AND s.lead_id = a.lead_id AND s.prev_sdr_id IS NOT NULL AND NOT (a.metadata ? 'prevSdrId');
