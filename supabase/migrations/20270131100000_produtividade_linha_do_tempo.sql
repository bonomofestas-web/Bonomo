-- Produtividade: linha do tempo de uso por pessoa (quando, em qual tela e em qual registro). Guardada por 90 dias.
-- Isolamento: master_id obrigatório; gravação só pela função abaixo (identidade pelo login, nunca pelo navegador);
-- leitura só do Master e da Diretoria da própria conta. Fora da publicação supabase_realtime. Idempotente.

CREATE TABLE IF NOT EXISTS public.collaborator_activity_segments (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    master_id UUID NOT NULL REFERENCES public.collaborators(id) ON DELETE CASCADE,
    collaborator_id UUID NOT NULL REFERENCES public.collaborators(id) ON DELETE CASCADE,
    started_at TIMESTAMPTZ NOT NULL,
    ended_at TIMESTAMPTZ NOT NULL CHECK (ended_at > started_at),
    productive BOOLEAN NOT NULL,
    view TEXT NOT NULL DEFAULT '',
    entity_type TEXT NOT NULL DEFAULT 'none',
    entity_id TEXT,
    entity_label TEXT
);
CREATE INDEX IF NOT EXISTS idx_activity_segments_person ON public.collaborator_activity_segments(master_id, collaborator_id, started_at);
CREATE INDEX IF NOT EXISTS idx_activity_segments_day ON public.collaborator_activity_segments(master_id, started_at);

-- Quem vê a produtividade: Master e Diretoria
CREATE OR REPLACE FUNCTION public.f5_can_see_productivity() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
    SELECT EXISTS (
        SELECT 1 FROM public.collaborators me
        WHERE me.id = public.f5_my_collaborator_id()
          AND (
              me.id = me.master_id OR me.master_id IS NULL
              OR lower(COALESCE(me.role, '')) IN ('master', 'diretor', 'diretoria')
              OR lower(COALESCE(me.department, '')) = 'diretoria'
              OR to_jsonb(me.permissions)::text LIKE '%"sector:diretoria"%'
              OR to_jsonb(me.permissions)::text LIKE '%"jobrole:diretoria:%'
          )
    )
$$;
REVOKE ALL ON FUNCTION public.f5_can_see_productivity() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.f5_can_see_productivity() TO authenticated;

ALTER TABLE public.collaborator_activity_segments ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.collaborator_activity_segments FROM anon, authenticated;
GRANT SELECT ON public.collaborator_activity_segments TO authenticated;
DROP POLICY IF EXISTS "activity_segments_read" ON public.collaborator_activity_segments;
CREATE POLICY "activity_segments_read" ON public.collaborator_activity_segments
    FOR SELECT TO authenticated
    USING (master_id = public.f5_current_master_id() AND public.f5_can_see_productivity());

-- Grava os intervalos de quem está logado; emenda no anterior quando é a continuação (mesma tela e registro).
CREATE OR REPLACE FUNCTION public.f5_activity_add(p_segments jsonb) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
    v_me UUID := public.f5_my_collaborator_id();
    v_master UUID;
    s RECORD;
    v_last public.collaborator_activity_segments%ROWTYPE;
BEGIN
    IF v_me IS NULL OR jsonb_typeof(p_segments) <> 'array' THEN RETURN; END IF;
    SELECT COALESCE(c.master_id, c.id) INTO v_master FROM public.collaborators c WHERE c.id = v_me;
    IF v_master IS NULL THEN RETURN; END IF;
    FOR s IN
        SELECT x.f AS f, x.t AS t, COALESCE(x.p, false) AS p,
               CASE WHEN x.v ~ '^[a-z0-9-]{1,40}$' THEN x.v ELSE '' END AS v,
               CASE WHEN x.et IN ('lead', 'client', 'task', 'appointment') THEN x.et ELSE 'none' END AS et,
               left(x.ei, 64) AS ei, left(x.el, 60) AS el
          FROM jsonb_to_recordset(p_segments) AS x(f timestamptz, t timestamptz, p boolean, v text, et text, ei text, el text)
         WHERE x.f IS NOT NULL AND x.t > x.f AND x.t - x.f <= interval '15 minutes'
           AND x.f > now() - interval '24 hours' AND x.t <= now() + interval '2 minutes'
         ORDER BY x.f
         LIMIT 200
    LOOP
        SELECT * INTO v_last FROM public.collaborator_activity_segments a
         WHERE a.master_id = v_master AND a.collaborator_id = v_me ORDER BY a.started_at DESC LIMIT 1;
        IF FOUND AND v_last.productive = s.p AND v_last.view = s.v AND v_last.entity_type = s.et
           AND v_last.entity_id IS NOT DISTINCT FROM s.ei
           AND s.f BETWEEN v_last.started_at AND v_last.ended_at + interval '30 seconds' THEN
            UPDATE public.collaborator_activity_segments SET ended_at = GREATEST(ended_at, s.t) WHERE id = v_last.id;
        ELSE
            INSERT INTO public.collaborator_activity_segments (master_id, collaborator_id, started_at, ended_at, productive, view, entity_type, entity_id, entity_label)
            VALUES (v_master, v_me, s.f, s.t, s.p, s.v, s.et, s.ei, s.el);
        END IF;
    END LOOP;
END $$;
REVOKE ALL ON FUNCTION public.f5_activity_add(jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.f5_activity_add(jsonb) TO authenticated;

DO $$ BEGIN
    IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') THEN
        PERFORM cron.schedule('f5-activity-purge', '40 6 * * *', $job$ DELETE FROM public.collaborator_activity_segments WHERE started_at < now() - interval '90 days'; $job$);
    END IF;
END $$;
NOTIFY pgrst, 'reload schema';
