-- Trava do tick do Fiore: dois jobs do relogio do banco chamam o mesmo endereco no mesmo segundo
-- (agent-queue-tick e fiore-tasks-tick) e o aviso saia duplicado. Quem pega a trava roda; o outro volta sem fazer nada.
-- Tabela sem dados de cliente, so para servico (service_role). Idempotente.

CREATE TABLE IF NOT EXISTS public.f5_tick_lock (
    name TEXT PRIMARY KEY,
    locked_until TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE public.f5_tick_lock ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.f5_tick_lock FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.f5_tick_lock(p_name text, p_seconds integer)
RETURNS boolean
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  WITH got AS (
    INSERT INTO public.f5_tick_lock AS l (name, locked_until)
    VALUES (p_name, now() + make_interval(secs => GREATEST(p_seconds, 1)))
    ON CONFLICT (name) DO UPDATE SET locked_until = EXCLUDED.locked_until
    WHERE l.locked_until < now()
    RETURNING 1
  )
  SELECT EXISTS (SELECT 1 FROM got);
$$;
REVOKE ALL ON FUNCTION public.f5_tick_lock(text, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.f5_tick_lock(text, integer) TO service_role;
