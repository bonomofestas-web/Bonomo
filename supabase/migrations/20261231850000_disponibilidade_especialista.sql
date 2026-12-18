-- Agenda de disponibilidade do especialista (casa de festas) / closer (demais contas).
-- Cada pessoa define, por unidade e por tipo (visita ou degustação), os dias e janelas em que recebe agendamentos,
-- a duração de cada atendimento, o intervalo de descanso e quantas pessoas (familiares) cabem por horário.
-- weekly = { "1": [{"from":"09:00","to":"12:00"}], "3": [...] }  (0 = domingo ... 6 = sábado). Dia ausente = sem atendimento.
-- blocked_dates = datas pontuais sem atendimento (YYYY-MM-DD).
-- Isolamento por master_id; cada pessoa edita a própria agenda, a gestão comercial edita a de qualquer um. Idempotente.

CREATE TABLE IF NOT EXISTS public.specialist_availability (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  master_id UUID NOT NULL,
  user_id UUID NOT NULL,
  venue_id UUID NOT NULL,
  kind TEXT NOT NULL DEFAULT 'visit' CHECK (kind IN ('visit', 'tasting')),
  active BOOLEAN NOT NULL DEFAULT true,
  weekly JSONB NOT NULL DEFAULT '{}'::jsonb,
  blocked_dates TEXT[] NOT NULL DEFAULT '{}',
  slot_minutes INTEGER NOT NULL DEFAULT 60 CHECK (slot_minutes BETWEEN 10 AND 480),
  buffer_minutes INTEGER NOT NULL DEFAULT 30 CHECK (buffer_minutes BETWEEN 0 AND 240),
  max_people INTEGER NOT NULL DEFAULT 4 CHECK (max_people BETWEEN 1 AND 200),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_specialist_availability_unique ON public.specialist_availability (user_id, venue_id, kind);
CREATE INDEX IF NOT EXISTS idx_specialist_availability_venue ON public.specialist_availability (master_id, venue_id, kind) WHERE active;

ALTER TABLE public.specialist_availability ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "specialist_availability_read" ON public.specialist_availability;
CREATE POLICY "specialist_availability_read" ON public.specialist_availability
  FOR SELECT TO authenticated USING (master_id = public.f5_current_master_id());

DROP POLICY IF EXISTS "specialist_availability_write" ON public.specialist_availability;
CREATE POLICY "specialist_availability_write" ON public.specialist_availability
  FOR ALL TO authenticated
  USING (master_id = public.f5_current_master_id()
         AND (user_id = public.f5_current_collaborator_id() OR public.f5_is_commercial_manager(public.f5_current_collaborator_id())))
  WITH CHECK (master_id = public.f5_current_master_id()
         AND (user_id = public.f5_current_collaborator_id() OR public.f5_is_commercial_manager(public.f5_current_collaborator_id())));

REVOKE ALL ON public.specialist_availability FROM anon;
GRANT ALL ON public.specialist_availability TO authenticated, service_role;
