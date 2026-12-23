-- Limite de espaços de trabalho próprios: conta sem plano = 0; toda conta com plano tem no mínimo 1; extras do Marketplace somam.
DO $$ BEGIN
  IF to_regprocedure('public.f5_entitlements_base(uuid)') IS NULL THEN RAISE EXCEPTION 'Rode antes a migração dos extras do Marketplace.'; END IF;
END $$;

CREATE OR REPLACE FUNCTION public.f5_entitlements(p_master uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  r jsonb := public.f5_entitlements_base(p_master);
  lim jsonb := COALESCE(r -> 'limits', '{}'::jsonb);
  v_plan boolean := EXISTS (SELECT 1 FROM public.saas_accounts a WHERE a.master_id = p_master AND a.plan_id IS NOT NULL AND a.status IN ('active', 'overdue'));
  x record;
BEGIN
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
END $$;
REVOKE ALL ON FUNCTION public.f5_entitlements(uuid) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.f5_saas_usage(p_master uuid) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT public.f5_saas_usage_base(p_master)
      || jsonb_build_object('custom_avatars', (SELECT count(*) FROM public.account_avatars WHERE master_id = p_master AND is_custom),
                            'call_numbers', (SELECT count(*) FROM public.sources WHERE master_id = p_master AND type = 'whatsapp_api' AND calls_enabled),
                            'workspaces', (SELECT count(*) FROM public.collaborators o
                                            WHERE o.master_id IS NULL AND lower(o.email) = (SELECT lower(m.email) FROM public.collaborators m WHERE m.id = p_master)))
$$;
REVOKE ALL ON FUNCTION public.f5_saas_usage(uuid) FROM PUBLIC, anon, authenticated;

-- Extra de espaço de trabalho no Marketplace (preço fictício para a Gestão ajustar)
INSERT INTO public.marketplace_items (id, name, role_title, tagline, description, price_cents, period_label, what_it_does, impacts, sort_order, kind, addon_limit, addon_qty)
VALUES ('extra-espaco', 'Espaço de trabalho extra', 'Mais um espaço na sua conta', 'Crie um espaço para outra empresa ou operação.', 'Soma mais um espaço de trabalho ao limite do seu plano, com unidades, equipe e dados separados.', 14900, 'por mês', '[]'::jsonb, '[]'::jsonb, 230, 'addon', 'workspaces', 1)
ON CONFLICT (id) DO NOTHING;
