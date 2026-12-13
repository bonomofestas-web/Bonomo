-- Tempo de uso: corrige a identidade de quem grava e le.
-- Antes: f5_usage_add e a policy usavam auth.uid() como id do colaborador, mas so 7 de 25 colaboradores ativos tem o mesmo id no
-- login (o app liga login e colaborador pelo e-mail). Para os demais a funcao saia em silencio e nada era gravado.
-- Agora usa f5_my_collaborator_id() (pelo e-mail do login), como as outras funcoes do sistema. Idempotente.

CREATE OR REPLACE FUNCTION public.f5_usage_add(p_online integer, p_productive integer, p_view text DEFAULT NULL)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_me UUID := public.f5_my_collaborator_id();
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

DROP POLICY IF EXISTS "collaborator_usage_read" ON public.collaborator_usage_daily;
CREATE POLICY "collaborator_usage_read" ON public.collaborator_usage_daily
    FOR SELECT TO authenticated
    USING (
        master_id = public.f5_current_master_id()
        AND (
            collaborator_id = public.f5_my_collaborator_id()
            OR EXISTS (
                SELECT 1 FROM public.collaborators me
                WHERE me.id = public.f5_my_collaborator_id()
                  AND (
                      me.id = me.master_id OR me.master_id IS NULL
                      OR lower(COALESCE(me.role, '')) IN ('master', 'admin', 'gerencia', 'gerente', 'diretor', 'diretoria')
                      OR lower(COALESCE(me.department, '')) IN ('diretoria', 'gerencia')
                  )
            )
        )
    );
