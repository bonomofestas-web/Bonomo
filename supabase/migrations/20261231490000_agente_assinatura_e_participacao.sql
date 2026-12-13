-- O agente de IA e tratado como colaborador: tudo que ele faz tem assinatura e entra no dashboard ao lado dos humanos.
-- 1) appointments.scheduled_by_id: quem marcou (agente ou pessoa), separado do SDR de apoio (sdr_id).
-- 2) agent_lead_participation: em quais leads o agente atuou (mesmo fora das etapas dele), mantida pelo registro de auditoria.
-- 3) f5_agent_dashboard: numeros do agente no periodo (leads, agendamentos de autoria dele e de apoio). Tudo escopado por master_id.
-- Idempotente.

ALTER TABLE public.appointments ADD COLUMN IF NOT EXISTS scheduled_by_id UUID;
CREATE INDEX IF NOT EXISTS idx_appointments_scheduled_by ON public.appointments (scheduled_by_id) WHERE scheduled_by_id IS NOT NULL;

-- agendamentos antigos do agente: so o nome estava gravado ("Agente <nome>")
UPDATE public.appointments a SET scheduled_by_id = c.id
  FROM public.collaborators c, public.venues v
 WHERE a.scheduled_by_id IS NULL AND c.is_agent IS TRUE
   AND a.scheduled_by_name = 'Agente ' || c.name
   AND v.id = a.venue_id AND COALESCE(c.master_id, c.id) = v.master_id;

CREATE TABLE IF NOT EXISTS public.agent_lead_participation (
  lead_id UUID NOT NULL REFERENCES public.leads(id) ON DELETE CASCADE,
  agent_id UUID NOT NULL,
  master_id UUID NOT NULL,
  first_at TIMESTAMPTZ NOT NULL,
  last_at TIMESTAMPTZ NOT NULL,
  messages INTEGER NOT NULL DEFAULT 0,
  actions INTEGER NOT NULL DEFAULT 0,
  booked INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (lead_id, agent_id)
);
CREATE INDEX IF NOT EXISTS idx_agent_participation_master_last ON public.agent_lead_participation (master_id, last_at DESC);
ALTER TABLE public.agent_lead_participation ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.agent_lead_participation FROM anon, authenticated;
GRANT SELECT ON public.agent_lead_participation TO authenticated;
DROP POLICY IF EXISTS "agent_participation_read" ON public.agent_lead_participation;
CREATE POLICY "agent_participation_read" ON public.agent_lead_participation
  FOR SELECT TO authenticated USING (master_id = public.f5_current_master_id());

CREATE OR REPLACE FUNCTION public.f5_agent_participation_log() RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NEW.lead_id IS NULL OR NEW.collaborator_id IS NULL OR NEW.master_id IS NULL OR NEW.result_status IS DISTINCT FROM 'ok' THEN RETURN NEW; END IF;
  IF NEW.tool NOT IN ('send_whatsapp_text', 'reply_chat', 'book_appointment', 'move_lead_stage', 'update_lead', 'add_note', 'create_task', 'handoff_to_human', 'return_to_team', 'add_lead_contact') THEN RETURN NEW; END IF;
  INSERT INTO public.agent_lead_participation AS p (lead_id, agent_id, master_id, first_at, last_at, messages, actions, booked)
  SELECT NEW.lead_id, NEW.collaborator_id, NEW.master_id, NEW.created_at, NEW.created_at,
         CASE WHEN NEW.tool IN ('send_whatsapp_text', 'reply_chat') THEN 1 ELSE 0 END, 1,
         CASE WHEN NEW.tool = 'book_appointment' THEN 1 ELSE 0 END
   WHERE EXISTS (SELECT 1 FROM public.leads l WHERE l.id = NEW.lead_id)
  ON CONFLICT (lead_id, agent_id) DO UPDATE SET
    last_at = GREATEST(p.last_at, EXCLUDED.last_at), first_at = LEAST(p.first_at, EXCLUDED.first_at),
    messages = p.messages + EXCLUDED.messages, actions = p.actions + 1, booked = p.booked + EXCLUDED.booked;
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN
  RETURN NEW; -- a assinatura nunca derruba a acao do agente
END $$;
DROP TRIGGER IF EXISTS trg_agent_participation ON public.agent_audit_log;
CREATE TRIGGER trg_agent_participation AFTER INSERT ON public.agent_audit_log FOR EACH ROW EXECUTE FUNCTION public.f5_agent_participation_log();

-- historico ja registrado
INSERT INTO public.agent_lead_participation (lead_id, agent_id, master_id, first_at, last_at, messages, actions, booked)
SELECT g.lead_id, g.collaborator_id, g.master_id, min(g.created_at), max(g.created_at),
       count(*) FILTER (WHERE g.tool IN ('send_whatsapp_text', 'reply_chat')), count(*), count(*) FILTER (WHERE g.tool = 'book_appointment')
  FROM public.agent_audit_log g
 WHERE g.lead_id IS NOT NULL AND g.collaborator_id IS NOT NULL AND g.master_id IS NOT NULL AND g.result_status = 'ok'
   AND g.tool IN ('send_whatsapp_text', 'reply_chat', 'book_appointment', 'move_lead_stage', 'update_lead', 'add_note', 'create_task', 'handoff_to_human', 'return_to_team', 'add_lead_contact')
   AND EXISTS (SELECT 1 FROM public.leads l WHERE l.id = g.lead_id)
 GROUP BY g.lead_id, g.collaborator_id, g.master_id
ON CONFLICT (lead_id, agent_id) DO NOTHING;

-- Numeros basicos do agente no periodo: mensagens enviadas, leads com quem conversou e agendamentos que ele marcou.
DROP FUNCTION IF EXISTS public.f5_agent_dashboard(timestamptz, timestamptz, uuid[]);
CREATE OR REPLACE FUNCTION public.f5_agent_dashboard(p_from timestamptz, p_to timestamptz, p_venues uuid[] DEFAULT NULL)
RETURNS TABLE (agent_id uuid, agent_name text, messages integer, leads_talked integer, booked integer, booked_done integer)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  WITH m AS (SELECT public.f5_current_master_id() AS id),
  ag AS (SELECT c.id, c.name FROM public.collaborators c, m WHERE c.is_agent IS TRUE AND c.active IS NOT FALSE AND COALESCE(c.master_id, c.id) = m.id),
  sent AS (
    SELECT g.collaborator_id, g.lead_id
      FROM public.agent_audit_log g JOIN public.leads l ON l.id = g.lead_id, m
     WHERE g.master_id = m.id AND g.result_status = 'ok' AND g.tool IN ('send_whatsapp_text', 'reply_chat')
       AND g.created_at >= p_from AND g.created_at <= p_to
       AND (p_venues IS NULL OR l.venue_id = ANY (p_venues))
  ),
  appt AS (
    SELECT a.scheduled_by_id, a.status
      FROM public.appointments a JOIN public.venues v ON v.id = a.venue_id, m
     WHERE v.master_id = m.id AND a.lead_id IS NOT NULL AND a.commitment_type IS NOT NULL
       AND a.created_at >= p_from AND a.created_at <= p_to
       AND (p_venues IS NULL OR a.venue_id = ANY (p_venues))
  )
  SELECT ag.id, ag.name,
    (SELECT count(*)::int FROM sent WHERE sent.collaborator_id = ag.id),
    (SELECT count(DISTINCT sent.lead_id)::int FROM sent WHERE sent.collaborator_id = ag.id),
    (SELECT count(*)::int FROM appt WHERE appt.scheduled_by_id = ag.id),
    (SELECT count(*)::int FROM appt WHERE appt.scheduled_by_id = ag.id AND appt.status = 'completed')
  FROM ag;
$$;
REVOKE ALL ON FUNCTION public.f5_agent_dashboard(timestamptz, timestamptz, uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.f5_agent_dashboard(timestamptz, timestamptz, uuid[]) TO authenticated;
