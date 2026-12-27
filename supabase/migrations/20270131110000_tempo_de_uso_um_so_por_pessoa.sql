-- Tempo de uso único por pessoa: com computador e celular abertos, o mesmo período conta uma vez só (online e produtivo).
-- Cada aparelho envia os seus intervalos; o total do dia soma apenas o pedaço ainda não coberto por nenhum deles.
-- f5_usage_add continua existindo só para abas antigas abertas. Idempotente.

ALTER TABLE public.collaborator_activity_segments ADD COLUMN IF NOT EXISTS device TEXT NOT NULL DEFAULT '';

DROP FUNCTION IF EXISTS public.f5_activity_add(jsonb);
DROP FUNCTION IF EXISTS public.f5_activity_add(jsonb, text, timestamptz);
CREATE OR REPLACE FUNCTION public.f5_activity_add(p_segments jsonb, p_device text DEFAULT '', p_now timestamptz DEFAULT NULL, p_me uuid DEFAULT NULL) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
    v_me UUID := public.f5_my_collaborator_id();
    v_master UUID;
    v_device TEXT := CASE WHEN p_device ~ '^[a-z0-9-]{1,20}$' THEN p_device ELSE '' END;
    -- o relógio do aparelho pode estar errado: tudo é trazido para a hora do servidor
    v_shift INTERVAL := CASE WHEN p_now IS NULL OR abs(extract(epoch FROM now() - p_now)) < 5 THEN interval '0' ELSE now() - p_now END;
    s RECORD;
    v_last public.collaborator_activity_segments%ROWTYPE;
    v_new tstzmultirange;
    v_on INTEGER;
    v_pr INTEGER;
BEGIN
    IF v_me IS NULL OR jsonb_typeof(p_segments) <> 'array' THEN RETURN; END IF;
    -- intervalos guardados de outro login ou de outro espaço nunca entram na pessoa errada
    IF p_me IS NOT NULL AND p_me <> v_me THEN RETURN; END IF;
    SELECT COALESCE(c.master_id, c.id) INTO v_master FROM public.collaborators c WHERE c.id = v_me;
    IF v_master IS NULL THEN RETURN; END IF;
    -- dois aparelhos enviando ao mesmo tempo não podem somar o mesmo período
    PERFORM pg_advisory_xact_lock(hashtext('f5_activity:' || v_me::text));
    FOR s IN
        SELECT x.f + v_shift AS f, x.t + v_shift AS t, COALESCE(x.p, false) AS p,
               CASE WHEN x.v ~ '^[a-z0-9-]{1,40}$' THEN x.v ELSE '' END AS v,
               CASE WHEN x.et IN ('lead', 'client', 'task', 'appointment') THEN x.et ELSE 'none' END AS et,
               left(x.ei, 64) AS ei, left(x.el, 60) AS el
          FROM jsonb_to_recordset(p_segments) AS x(f timestamptz, t timestamptz, p boolean, v text, et text, ei text, el text)
         WHERE x.f IS NOT NULL AND x.t > x.f AND x.t - x.f <= interval '15 minutes'
           AND x.f + v_shift > now() - interval '24 hours' AND x.t + v_shift <= now() + interval '2 minutes'
         ORDER BY x.f
         LIMIT 200
    LOOP
        v_new := tstzmultirange(tstzrange(s.f, s.t));
        SELECT round(COALESCE((SELECT sum(extract(epoch FROM upper(r) - lower(r))) FROM unnest(
                   v_new - COALESCE(range_agg(tstzrange(a.started_at, a.ended_at)), '{}'::tstzmultirange)) r), 0))::int,
               CASE WHEN NOT s.p THEN 0 ELSE round(COALESCE((SELECT sum(extract(epoch FROM upper(r) - lower(r))) FROM unnest(
                   v_new - COALESCE(range_agg(tstzrange(a.started_at, a.ended_at)) FILTER (WHERE a.productive), '{}'::tstzmultirange)) r), 0))::int END
          INTO v_on, v_pr
          FROM public.collaborator_activity_segments a
         WHERE a.master_id = v_master AND a.collaborator_id = v_me
           AND a.started_at > s.f - interval '1 day' AND a.started_at < s.t AND a.ended_at > s.f;

        SELECT * INTO v_last FROM public.collaborator_activity_segments a
         WHERE a.master_id = v_master AND a.collaborator_id = v_me AND a.device = v_device ORDER BY a.started_at DESC LIMIT 1;
        IF FOUND AND v_last.productive = s.p AND v_last.view = s.v AND v_last.entity_type = s.et
           AND v_last.entity_id IS NOT DISTINCT FROM s.ei
           AND s.f BETWEEN v_last.started_at AND v_last.ended_at + interval '30 seconds' THEN
            UPDATE public.collaborator_activity_segments SET ended_at = GREATEST(ended_at, s.t) WHERE id = v_last.id;
        ELSE
            INSERT INTO public.collaborator_activity_segments (master_id, collaborator_id, started_at, ended_at, productive, view, entity_type, entity_id, entity_label, device)
            VALUES (v_master, v_me, s.f, s.t, s.p, s.v, s.et, s.ei, s.el, v_device);
        END IF;

        IF v_on > 0 OR v_pr > 0 THEN
            INSERT INTO public.collaborator_usage_daily AS u (collaborator_id, master_id, day, online_seconds, productive_seconds, by_view)
            VALUES (v_me, v_master, (s.f AT TIME ZONE 'America/Sao_Paulo')::date, v_on, v_pr,
                    CASE WHEN s.v = '' OR v_pr = 0 THEN '{}'::jsonb ELSE jsonb_build_object(s.v, v_pr) END)
            ON CONFLICT (collaborator_id, day) DO UPDATE SET
                online_seconds = LEAST(u.online_seconds + v_on, 86400),
                productive_seconds = LEAST(u.productive_seconds + v_pr, 86400),
                by_view = CASE WHEN s.v = '' OR v_pr = 0 THEN u.by_view
                               ELSE jsonb_set(u.by_view, ARRAY[s.v], to_jsonb(COALESCE((u.by_view ->> s.v)::int, 0) + v_pr)) END,
                last_seen_at = now();
        END IF;
    END LOOP;
END $$;
REVOKE ALL ON FUNCTION public.f5_activity_add(jsonb, text, timestamptz, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.f5_activity_add(jsonb, text, timestamptz, uuid) TO authenticated;
-- Aba antiga ainda aberta depois da publicação não soma em cima da medição nova
DO $$
DECLARE v_def text;
BEGIN
  SELECT pg_get_functiondef(p.oid) INTO v_def FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'public' AND p.proname = 'f5_usage_add' LIMIT 1;
  IF v_def IS NULL OR position('collaborator_activity_segments' IN v_def) > 0 THEN RETURN; END IF;
  EXECUTE replace(v_def, 'IF v_me IS NULL THEN RETURN; END IF;', 'IF v_me IS NULL THEN RETURN; END IF;
    IF EXISTS (SELECT 1 FROM public.collaborator_activity_segments a WHERE a.collaborator_id = v_me AND a.ended_at > now() - interval ''10 minutes'') THEN RETURN; END IF;');
END $$;
NOTIFY pgrst, 'reload schema';
