-- Agente de IA: tarefa que acorda no prazo, pacote do lead (ponto lido, contextos) e resumo por agente resumidor.
-- Tudo por master_id; as tabelas novas só o servidor escreve (a equipe lê o que é da sua conta).

-- 1) Tarefa que acorda o agente no prazo
ALTER TABLE public.admin_tasks ADD COLUMN IF NOT EXISTS agent_wake BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE public.admin_tasks ADD COLUMN IF NOT EXISTS agent_notified_at TIMESTAMPTZ;
ALTER TABLE public.admin_tasks ADD COLUMN IF NOT EXISTS cancel_on TEXT[] NOT NULL DEFAULT '{}';
ALTER TABLE public.admin_tasks ADD COLUMN IF NOT EXISTS cancel_reason TEXT;
CREATE INDEX IF NOT EXISTS idx_admin_tasks_agent_wake ON public.admin_tasks (due_date)
  WHERE agent_wake AND agent_notified_at IS NULL AND status IN ('todo', 'in_progress');

-- 2) Pacote do lead: ponto lido, trava do resumo, sequência de follow-ups, linha da equipe
ALTER TABLE public.agent_lead_state ADD COLUMN IF NOT EXISTS read_through_at TIMESTAMPTZ;
ALTER TABLE public.agent_lead_state ADD COLUMN IF NOT EXISTS summarizing_until TIMESTAMPTZ;
ALTER TABLE public.agent_lead_state ADD COLUMN IF NOT EXISTS followup_streak INTEGER NOT NULL DEFAULT 0;
ALTER TABLE public.leads ADD COLUMN IF NOT EXISTS team_context TEXT;

-- Resumo do lead (escrito pelo agente resumidor) e nota própria do agente responsável: seções separadas
CREATE TABLE IF NOT EXISTS public.lead_summaries (
  lead_id UUID PRIMARY KEY REFERENCES public.leads(id) ON DELETE CASCADE,
  master_id UUID NOT NULL REFERENCES public.collaborators(id) ON DELETE CASCADE,
  text TEXT NOT NULL,
  read_through_at TIMESTAMPTZ,
  messages_since INTEGER NOT NULL DEFAULT 0,
  updated_by UUID,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_lead_summaries_master ON public.lead_summaries (master_id, updated_at DESC);

CREATE TABLE IF NOT EXISTS public.lead_agent_context (
  lead_id UUID NOT NULL REFERENCES public.leads(id) ON DELETE CASCADE,
  agent_id UUID NOT NULL REFERENCES public.collaborators(id) ON DELETE CASCADE,
  master_id UUID NOT NULL REFERENCES public.collaborators(id) ON DELETE CASCADE,
  text TEXT NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (lead_id, agent_id)
);

ALTER TABLE public.lead_summaries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.lead_agent_context ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.lead_summaries, public.lead_agent_context FROM anon, authenticated;
GRANT SELECT ON public.lead_summaries TO authenticated;
DROP POLICY IF EXISTS lead_summaries_tenant_read ON public.lead_summaries;
CREATE POLICY lead_summaries_tenant_read ON public.lead_summaries FOR SELECT TO authenticated
  USING (master_id = (SELECT public.f5_current_master_id()));

ALTER TABLE public.agent_queue ADD COLUMN IF NOT EXISTS task_id UUID REFERENCES public.admin_tasks(id) ON DELETE CASCADE;

-- 3) Fila: aviso de tarefa vencida (só entra se o lead não tiver outro aviso esperando: o pacote da próxima mensagem já a traz)
CREATE OR REPLACE FUNCTION public.f5_agent_enqueue_task(p_task UUID) RETURNS BOOLEAN
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE t RECORD; v agent_lead_state;
BEGIN
  SELECT id, master_id, lead_id, created_by_id INTO t FROM admin_tasks WHERE id = p_task AND agent_wake AND agent_notified_at IS NULL AND status IN ('todo', 'in_progress');
  IF NOT FOUND OR t.lead_id IS NULL THEN RETURN false; END IF;
  SELECT * INTO v FROM agent_lead_state WHERE lead_id = t.lead_id AND master_id = t.master_id AND owner = 'bot' AND agent_id = t.created_by_id;
  IF NOT FOUND THEN RETURN false; END IF;
  IF EXISTS (SELECT 1 FROM agent_queue WHERE lead_id = t.lead_id AND status IN ('queued', 'active')) THEN RETURN false; END IF;
  INSERT INTO agent_queue (master_id, agent_id, lead_id, kind, task_id) VALUES (t.master_id, v.agent_id, t.lead_id, 'task_due', t.id);
  UPDATE admin_tasks SET agent_notified_at = now() WHERE id = t.id;
  UPDATE agent_lead_state SET state = CASE WHEN state IN ('replying', 'acionado') THEN state ELSE 'queued' END,
         queued_at = COALESCE(queued_at, now()), followup_streak = followup_streak + 1, updated_at = now() WHERE lead_id = t.lead_id;
  RETURN true;
EXCEPTION WHEN unique_violation THEN RETURN false;
END $$;
REVOKE ALL ON FUNCTION public.f5_agent_enqueue_task(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.f5_agent_enqueue_task(UUID) TO service_role;
NOTIFY pgrst, 'reload schema';
