-- Cupons de desconto e checkout do cadastro de cliente (Central de Gestão). Idempotente.
-- Regras: cupom sempre registrado no banco e SEMPRE validado no banco; um cupom por cadastro (sem empilhamento);
-- o preço final é calculado aqui, nunca pelo navegador. Tabelas sem policy: só as funções abaixo (admin da plataforma) acessam.

CREATE TABLE IF NOT EXISTS public.saas_coupons (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL,
  description text,
  discount_type text NOT NULL CHECK (discount_type IN ('percent', 'fixed', 'free')),
  discount_value numeric(12,2) NOT NULL DEFAULT 0 CHECK (discount_value >= 0),
  plan_ids uuid[],                         -- null = todos os planos
  cycles text[],                           -- null = todos os ciclos (monthly, semiannual, annual)
  valid_from date,
  valid_until date,
  max_redemptions integer CHECK (max_redemptions IS NULL OR max_redemptions > 0),
  redemptions_count integer NOT NULL DEFAULT 0 CHECK (redemptions_count >= 0),
  active boolean NOT NULL DEFAULT true,
  created_by text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT saas_coupons_code_format CHECK (code ~ '^[A-Z0-9_-]{3,32}$'),
  CONSTRAINT saas_coupons_percent_range CHECK (discount_type <> 'percent' OR (discount_value > 0 AND discount_value <= 100)),
  CONSTRAINT saas_coupons_fixed_positive CHECK (discount_type <> 'fixed' OR discount_value > 0)
);
CREATE UNIQUE INDEX IF NOT EXISTS saas_coupons_code_uq ON public.saas_coupons (code);
ALTER TABLE public.saas_coupons ENABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS public.saas_coupon_redemptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  coupon_id uuid NOT NULL REFERENCES public.saas_coupons (id),
  master_id uuid NOT NULL REFERENCES public.collaborators (id) ON DELETE CASCADE,
  plan_id uuid,
  cycle text NOT NULL,
  list_price numeric(12,2) NOT NULL,
  discount_amount numeric(12,2) NOT NULL,
  final_price numeric(12,2) NOT NULL,
  redeemed_by text,
  created_at timestamptz NOT NULL DEFAULT now()
);
-- um cupom por cadastro de cliente: nunca empilha
CREATE UNIQUE INDEX IF NOT EXISTS saas_coupon_redemptions_master_uq ON public.saas_coupon_redemptions (master_id);
ALTER TABLE public.saas_coupon_redemptions ENABLE ROW LEVEL SECURITY;

-- Preço de tabela do ciclo (igual à tela): preço próprio do ciclo ou mensal x meses
CREATE OR REPLACE FUNCTION public.f5_plan_cycle_price(p_plan uuid, p_cycle text) RETURNS numeric
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT COALESCE(NULLIF(CASE p_cycle WHEN 'annual' THEN price_annual WHEN 'semiannual' THEN price_semiannual ELSE price_monthly END, 0),
                  price_monthly * CASE p_cycle WHEN 'annual' THEN 12 WHEN 'semiannual' THEN 6 ELSE 1 END, 0)
    FROM public.saas_plans WHERE id = p_plan
$$;
REVOKE ALL ON FUNCTION public.f5_plan_cycle_price(uuid, text) FROM PUBLIC, anon, authenticated;

-- Conta do cupom, sempre no banco. p_lock trava a linha do cupom (uso no checkout, evita passar do limite).
CREATE OR REPLACE FUNCTION public.f5_coupon_calc(p_code text, p_plan uuid, p_cycle text, p_lock boolean) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE c public.saas_coupons%ROWTYPE; v_code text := upper(btrim(COALESCE(p_code, ''))); v_list numeric; v_disc numeric; v_today date := public.f5_saas_today();
BEGIN
  v_list := COALESCE(public.f5_plan_cycle_price(p_plan, p_cycle), 0);
  IF v_code = '' THEN RETURN jsonb_build_object('valid', false, 'reason', 'Informe o código do cupom.', 'list_price', v_list); END IF;
  IF p_lock THEN SELECT * INTO c FROM public.saas_coupons WHERE code = v_code FOR UPDATE;
  ELSE SELECT * INTO c FROM public.saas_coupons WHERE code = v_code; END IF;
  IF NOT FOUND OR NOT c.active THEN RETURN jsonb_build_object('valid', false, 'reason', 'Cupom inválido ou desativado.', 'list_price', v_list); END IF;
  IF c.valid_from IS NOT NULL AND v_today < c.valid_from THEN RETURN jsonb_build_object('valid', false, 'reason', 'Este cupom ainda não começou a valer.', 'list_price', v_list); END IF;
  IF c.valid_until IS NOT NULL AND v_today > c.valid_until THEN RETURN jsonb_build_object('valid', false, 'reason', 'Este cupom expirou.', 'list_price', v_list); END IF;
  IF c.max_redemptions IS NOT NULL AND c.redemptions_count >= c.max_redemptions THEN RETURN jsonb_build_object('valid', false, 'reason', 'Este cupom atingiu o limite de usos.', 'list_price', v_list); END IF;
  IF c.plan_ids IS NOT NULL AND NOT (p_plan = ANY (c.plan_ids)) THEN RETURN jsonb_build_object('valid', false, 'reason', 'Este cupom não vale para o plano escolhido.', 'list_price', v_list); END IF;
  IF c.cycles IS NOT NULL AND NOT (p_cycle = ANY (c.cycles)) THEN RETURN jsonb_build_object('valid', false, 'reason', 'Este cupom não vale para este ciclo de cobrança.', 'list_price', v_list); END IF;
  v_disc := CASE c.discount_type WHEN 'percent' THEN round(v_list * c.discount_value / 100, 2) WHEN 'fixed' THEN least(c.discount_value, v_list) ELSE v_list END;
  RETURN jsonb_build_object('valid', true, 'coupon_id', c.id, 'code', c.code, 'description', c.description, 'discount_type', c.discount_type, 'discount_value', c.discount_value,
    'list_price', v_list, 'discount', v_disc, 'final_price', greatest(v_list - v_disc, 0));
END $$;
REVOKE ALL ON FUNCTION public.f5_coupon_calc(text, uuid, text, boolean) FROM PUBLIC, anon, authenticated;

-- Prévia no checkout (não grava nada)
CREATE OR REPLACE FUNCTION public.platform_coupon_quote(p_code text, p_plan uuid, p_cycle text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM public.f5_require_platform_admin();
  IF p_cycle NOT IN ('monthly', 'semiannual', 'annual') THEN RAISE EXCEPTION 'Ciclo inválido.'; END IF;
  RETURN public.f5_coupon_calc(p_code, p_plan, p_cycle, false);
END $$;

CREATE OR REPLACE FUNCTION public.platform_coupons() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM public.f5_require_platform_admin();
  RETURN COALESCE((SELECT jsonb_agg(to_jsonb(c) ORDER BY c.created_at DESC) FROM public.saas_coupons c), '[]'::jsonb);
END $$;

CREATE OR REPLACE FUNCTION public.platform_save_coupon(p jsonb) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_id uuid := NULLIF(p ->> 'id', '')::uuid; v_code text := upper(btrim(COALESCE(p ->> 'code', ''))); v_type text := COALESCE(p ->> 'discount_type', 'percent');
  v_val numeric := COALESCE(NULLIF(p ->> 'discount_value', '')::numeric, 0);
  v_plans uuid[]; v_cycles text[];
BEGIN
  PERFORM public.f5_require_platform_admin();
  IF v_type NOT IN ('percent', 'fixed', 'free') THEN RAISE EXCEPTION 'Tipo de desconto inválido.'; END IF;
  IF v_type = 'percent' AND (v_val <= 0 OR v_val > 100) THEN RAISE EXCEPTION 'O percentual deve ficar entre 0 e 100.'; END IF;
  IF v_type = 'fixed' AND v_val <= 0 THEN RAISE EXCEPTION 'Informe o valor do desconto.'; END IF;
  IF v_type = 'free' THEN v_val := 0; END IF;
  IF v_id IS NULL AND v_code !~ '^[A-Z0-9_-]{3,32}$' THEN RAISE EXCEPTION 'O código deve ter de 3 a 32 letras, números, - ou _.'; END IF;
  SELECT COALESCE(array_agg(x::uuid), NULL) INTO v_plans FROM jsonb_array_elements_text(CASE WHEN jsonb_typeof(p -> 'plan_ids') = 'array' AND jsonb_array_length(p -> 'plan_ids') > 0 THEN p -> 'plan_ids' ELSE '[]'::jsonb END) x;
  SELECT COALESCE(array_agg(x), NULL) INTO v_cycles FROM jsonb_array_elements_text(CASE WHEN jsonb_typeof(p -> 'cycles') = 'array' AND jsonb_array_length(p -> 'cycles') > 0 THEN p -> 'cycles' ELSE '[]'::jsonb END) x WHERE x IN ('monthly', 'semiannual', 'annual');
  IF v_id IS NULL THEN
    INSERT INTO public.saas_coupons (code, description, discount_type, discount_value, plan_ids, cycles, valid_from, valid_until, max_redemptions, active, created_by)
    VALUES (v_code, NULLIF(btrim(p ->> 'description'), ''), v_type, v_val, v_plans, v_cycles, NULLIF(p ->> 'valid_from', '')::date, NULLIF(p ->> 'valid_until', '')::date,
            NULLIF(p ->> 'max_redemptions', '')::int, COALESCE((p ->> 'active')::boolean, true), auth.jwt() ->> 'email') RETURNING id INTO v_id;
  ELSE
    -- o código nunca muda depois de criado; o desconto de quem já usou não muda (fica em saas_coupon_redemptions)
    UPDATE public.saas_coupons SET description = NULLIF(btrim(p ->> 'description'), ''), discount_type = v_type, discount_value = v_val, plan_ids = v_plans, cycles = v_cycles,
      valid_from = NULLIF(p ->> 'valid_from', '')::date, valid_until = NULLIF(p ->> 'valid_until', '')::date, max_redemptions = NULLIF(p ->> 'max_redemptions', '')::int,
      active = COALESCE((p ->> 'active')::boolean, active), updated_at = now() WHERE id = v_id;
    IF NOT FOUND THEN RAISE EXCEPTION 'Cupom não encontrado.'; END IF;
  END IF;
  RETURN v_id;
EXCEPTION WHEN unique_violation THEN RAISE EXCEPTION 'Já existe um cupom com este código.';
END $$;

-- Checkout do cadastro: grava a conta com o preço calculado AQUI (o navegador não manda valor) e consome o cupom, tudo numa transação.
CREATE OR REPLACE FUNCTION public.platform_checkout_client(p_master uuid, p jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_plan uuid := NULLIF(p ->> 'plan_id', '')::uuid; v_cycle text := COALESCE(NULLIF(p ->> 'cycle', ''), 'monthly');
  v_status text := CASE WHEN p ->> 'status' = 'trial' THEN 'trial' ELSE 'active' END;
  v_list numeric; v_calc jsonb; v_disc numeric := 0; v_final numeric; v_code text := NULLIF(btrim(COALESCE(p ->> 'coupon_code', '')), '');
BEGIN
  PERFORM public.f5_require_platform_admin();
  IF v_cycle NOT IN ('monthly', 'semiannual', 'annual') THEN RAISE EXCEPTION 'Ciclo inválido.'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.saas_plans WHERE id = v_plan AND active) THEN RAISE EXCEPTION 'Plano indisponível.'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.collaborators WHERE id = p_master AND lower(role) = 'master') THEN RAISE EXCEPTION 'Conta não encontrada.'; END IF;
  IF EXISTS (SELECT 1 FROM public.saas_coupon_redemptions WHERE master_id = p_master) THEN RAISE EXCEPTION 'Esta conta já usou um cupom no cadastro.'; END IF;
  v_list := COALESCE(public.f5_plan_cycle_price(v_plan, v_cycle), 0);
  v_final := v_list;
  IF v_code IS NOT NULL THEN
    v_calc := public.f5_coupon_calc(v_code, v_plan, v_cycle, true);
    IF NOT COALESCE((v_calc ->> 'valid')::boolean, false) THEN RAISE EXCEPTION '%', COALESCE(v_calc ->> 'reason', 'Cupom inválido.'); END IF;
    v_disc := (v_calc ->> 'discount')::numeric; v_final := (v_calc ->> 'final_price')::numeric;
    INSERT INTO public.saas_coupon_redemptions (coupon_id, master_id, plan_id, cycle, list_price, discount_amount, final_price, redeemed_by)
    VALUES ((v_calc ->> 'coupon_id')::uuid, p_master, v_plan, v_cycle, v_list, v_disc, v_final, auth.jwt() ->> 'email');
    UPDATE public.saas_coupons SET redemptions_count = redemptions_count + 1, updated_at = now() WHERE id = (v_calc ->> 'coupon_id')::uuid;
  END IF;
  PERFORM public.platform_save_client(p_master, jsonb_build_object(
    'company_name', p ->> 'company_name', 'document', p ->> 'document', 'phone', p ->> 'phone', 'plan_id', v_plan, 'niche', COALESCE(NULLIF(p ->> 'niche', ''), 'eventos'),
    'status', v_status, 'cycle', v_cycle, 'amount', v_final, 'discount_pct', CASE WHEN v_list > 0 THEN round(v_disc * 100 / v_list, 2) ELSE 0 END,
    'billing_start', '', 'seller_name', '', 'referrer_name', ''));
  RETURN jsonb_build_object('list_price', v_list, 'discount', v_disc, 'final_price', v_final, 'coupon', v_code IS NOT NULL);
END $$;

REVOKE ALL ON FUNCTION public.platform_coupon_quote(text, uuid, text), public.platform_coupons(), public.platform_save_coupon(jsonb), public.platform_checkout_client(uuid, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.platform_coupon_quote(text, uuid, text), public.platform_coupons(), public.platform_save_coupon(jsonb), public.platform_checkout_client(uuid, jsonb) TO authenticated;

NOTIFY pgrst, 'reload schema';
