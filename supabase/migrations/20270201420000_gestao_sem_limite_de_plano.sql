-- A conta de Gestão (espaço próprio do administrador da plataforma) não tem plano nem upgrade: tudo liberado.
-- Sem cadastro de assinatura, o limite ausente era lido como zero nos pedidos de avatar. Idempotente.

CREATE OR REPLACE FUNCTION public.f5_entitlements(p_master uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $function$
DECLARE
  r jsonb := public.f5_entitlements_base(p_master);
  lim jsonb := COALESCE(r -> 'limits', '{}'::jsonb);
  v_plan boolean := EXISTS (SELECT 1 FROM public.saas_accounts a WHERE a.master_id = p_master AND a.plan_id IS NOT NULL AND a.status IN ('active', 'overdue'));
  x record;
BEGIN
  IF EXISTS (SELECT 1 FROM public.platform_admins pa JOIN public.collaborators c ON c.id = pa.collaborator_id
             WHERE c.id = p_master AND c.master_id IS NULL) THEN
    RETURN r || jsonb_build_object(
      'modules', COALESCE(r -> 'modules', '{}'::jsonb) || '{"sites": true, "fiore_construtor": true, "marca_propria": true}'::jsonb,
      'limits', '{"workspaces": 999, "custom_avatars": 999, "avatar_implementations": 999}'::jsonb);
  END IF;
  -- espaços de trabalho: não definido = 0 sem plano, 1 com plano; com plano nunca fica abaixo de 1
  IF NOT (lim ? 'workspaces') THEN lim := lim || jsonb_build_object('workspaces', CASE WHEN v_plan THEN 1 ELSE 0 END);
  ELSIF v_plan AND (lim ->> 'workspaces') IS NOT NULL AND (lim ->> 'workspaces')::int < 1 THEN lim := lim || '{"workspaces": 1}'::jsonb;
  END IF;
  FOR x IN SELECT limit_id, sum(qty)::int AS qty FROM public.account_addons WHERE master_id = p_master AND status = 'active' GROUP BY limit_id LOOP
    IF (lim ->> x.limit_id) IS NOT NULL THEN
      lim := lim || jsonb_build_object(x.limit_id, (lim ->> x.limit_id)::int + x.qty);
    END IF;
  END LOOP;
  RETURN r || jsonb_build_object('limits', lim);
END $function$;

NOTIFY pgrst, 'reload schema';
