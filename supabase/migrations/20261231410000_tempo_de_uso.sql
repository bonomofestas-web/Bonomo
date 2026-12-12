-- Tempo de uso do sistema por pessoa: online (sistema aberto) e produtivo (usando de fato).
-- Uma linha por pessoa e dia (o banco nao cresce por evento). Fora da publicacao supabase_realtime.
-- Isolamento: master_id obrigatorio; gravacao so pela funcao abaixo (usa auth.uid(), nunca o que o navegador diz);
-- leitura: a propria pessoa, ou gerencia/diretoria/master do MESMO Master. Idempotente.

CREATE TABLE IF NOT EXISTS public.collaborator_usage_daily (
    collaborator_id UUID NOT NULL REFERENCES public.collaborators(id) ON DELETE CASCADE,
    master_id UUID NOT NULL REFERENCES public.collaborators(id) ON DELETE CASCADE,
    day DATE NOT NULL,
    online_seconds INTEGER NOT NULL DEFAULT 0 CHECK (online_seconds >= 0 AND online_seconds <= 86400),
    productive_seconds INTEGER NOT NULL DEFAULT 0 CHECK (productive_seconds >= 0 AND productive_seconds <= 86400),
    by_view JSONB NOT NULL DEFAULT '{}'::jsonb,
    first_seen_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    last_seen_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (collaborator_id, day)
);
CREATE INDEX IF NOT EXISTS idx_collaborator_usage_master_day ON public.collaborator_usage_daily(master_id, day DESC);

ALTER TABLE public.collaborator_usage_daily ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.collaborator_usage_daily FROM anon, authenticated;
GRANT SELECT ON public.collaborator_usage_daily TO authenticated;

DROP POLICY IF EXISTS "collaborator_usage_read" ON public.collaborator_usage_daily;
CREATE POLICY "collaborator_usage_read" ON public.collaborator_usage_daily
    FOR SELECT TO authenticated
    USING (
        master_id = public.f5_current_master_id()
        AND (
            collaborator_id = auth.uid()
            OR EXISTS (
                SELECT 1 FROM public.collaborators me
                WHERE me.id = auth.uid()
                  AND (
                      me.id = me.master_id OR me.master_id IS NULL
                      OR lower(COALESCE(me.role, '')) IN ('master', 'admin', 'gerencia', 'gerente', 'diretor', 'diretoria')
                      OR lower(COALESCE(me.department, '')) IN ('diretoria', 'gerencia')
                  )
            )
        )
    );

-- Soma segundos do dia de quem esta logado. Tetos: 10 min por chamada e nunca mais do que o relogio permite.
CREATE OR REPLACE FUNCTION public.f5_usage_add(p_online integer, p_productive integer, p_view text DEFAULT NULL)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_me UUID := auth.uid();
    v_master UUID;
    v_on INTEGER;
    v_pr INTEGER;
    v_day DATE := (now() AT TIME ZONE 'America/Sao_Paulo')::date;
    v_view TEXT := CASE WHEN p_view ~ '^[a-z0-9-]{1,40}$' THEN p_view ELSE NULL END;
BEGIN
    IF v_me IS NULL THEN RETURN; END IF;
    SELECT COALESCE(c.master_id, c.id) INTO v_master FROM public.collaborators c WHERE c.id = v_me;
    IF v_master IS NULL THEN RETURN; END IF;
    v_on := LEAST(GREATEST(COALESCE(p_online, 0), 0), 600);
    v_pr := LEAST(GREATEST(COALESCE(p_productive, 0), 0), v_on);
    IF v_on = 0 THEN RETURN; END IF;

    INSERT INTO public.collaborator_usage_daily AS u (collaborator_id, master_id, day, online_seconds, productive_seconds, by_view)
    VALUES (v_me, v_master, v_day, v_on, v_pr,
            CASE WHEN v_view IS NULL THEN '{}'::jsonb ELSE jsonb_build_object(v_view, v_pr) END)
    ON CONFLICT (collaborator_id, day) DO UPDATE SET
        online_seconds = LEAST(
            u.online_seconds + v_on,
            GREATEST(EXTRACT(EPOCH FROM (now() - u.first_seen_at))::int + 600, v_on),
            86400),
        productive_seconds = LEAST(
            u.productive_seconds + v_pr,
            GREATEST(EXTRACT(EPOCH FROM (now() - u.first_seen_at))::int + 600, v_pr),
            86400),
        by_view = CASE WHEN v_view IS NULL THEN u.by_view
                       ELSE jsonb_set(u.by_view, ARRAY[v_view], to_jsonb(COALESCE((u.by_view ->> v_view)::int, 0) + v_pr)) END,
        last_seen_at = now();
END;
$$;
REVOKE ALL ON FUNCTION public.f5_usage_add(integer, integer, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.f5_usage_add(integer, integer, text) TO authenticated;
