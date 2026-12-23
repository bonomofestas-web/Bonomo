-- Modos de início de plano (sem gateway): paga já, teste grátis, teste com cartão, teste pago com reembolso.
-- Só estrutura: o cartão guarda marca/últimos 4 dígitos como marcador; nada é tokenizado nem cobrado automaticamente.

ALTER TABLE public.saas_plans ADD COLUMN IF NOT EXISTS start_options jsonb NOT NULL DEFAULT '{}'::jsonb;

ALTER TABLE public.saas_accounts
  ADD COLUMN IF NOT EXISTS start_mode text,
  ADD COLUMN IF NOT EXISTS trial_days int,
  ADD COLUMN IF NOT EXISTS first_charge_on date,
  ADD COLUMN IF NOT EXISTS refund_days int,
  ADD COLUMN IF NOT EXISTS refund_until date,
  ADD COLUMN IF NOT EXISTS refunded_at date,
  ADD COLUMN IF NOT EXISTS refund_amount numeric,
  ADD COLUMN IF NOT EXISTS card_on_file boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS card_brand text,
  ADD COLUMN IF NOT EXISTS card_last4 text,
  ADD COLUMN IF NOT EXISTS card_registered_at timestamptz,
  ADD COLUMN IF NOT EXISTS gateway_customer_id text;

DO $$ BEGIN
  ALTER TABLE public.saas_accounts ADD CONSTRAINT saas_accounts_start_mode_check
    CHECK (start_mode IS NULL OR start_mode IN ('pay_now','free_trial','card_trial','paid_trial'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE TABLE IF NOT EXISTS public.saas_refunds (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  master_id uuid NOT NULL,
  amount numeric NOT NULL CHECK (amount > 0),
  refunded_at date NOT NULL DEFAULT CURRENT_DATE,
  notes text,
  created_by text,
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.saas_refunds ENABLE ROW LEVEL SECURITY; -- sem policy: só as funções da Gestão (SECURITY DEFINER) acessam

-- Aplica o modo de início a uma conta já cadastrada.
-- p: { mode, days, refund_days, card_brand, card_last4, start_on }
CREATE OR REPLACE FUNCTION public.platform_set_start(p_master uuid, p jsonb)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_mode text := p ->> 'mode';
  v_days int := COALESCE(NULLIF(p ->> 'days', '')::int, 14);
  v_refund int := COALESCE(NULLIF(p ->> 'refund_days', '')::int, 7);
  v_today date := public.f5_saas_today();
  v_start date := COALESCE(NULLIF(p ->> 'start_on', '')::date, public.f5_saas_today());
  v_brand text := NULLIF(btrim(p ->> 'card_brand'), '');
  v_last4 text := NULLIF(btrim(p ->> 'card_last4'), '');
  v_charge uuid;
BEGIN
  PERFORM public.f5_require_platform_admin();
  IF v_mode NOT IN ('pay_now','free_trial','card_trial','paid_trial') THEN RAISE EXCEPTION 'Modo de início inválido.'; END IF;
  IF v_days < 1 OR v_days > 365 THEN RAISE EXCEPTION 'Dias de teste devem ficar entre 1 e 365.'; END IF;
  IF v_refund < 0 OR v_refund > 365 THEN RAISE EXCEPTION 'Prazo de reembolso inválido.'; END IF;
  IF v_mode = 'card_trial' AND (v_last4 IS NULL OR v_last4 !~ '^[0-9]{4}$') THEN
    RAISE EXCEPTION 'Informe os 4 últimos dígitos do cartão cadastrado.';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.saas_accounts WHERE master_id = p_master) THEN
    RAISE EXCEPTION 'Salve o cadastro do cliente primeiro.';
  END IF;

  IF v_mode IN ('free_trial','card_trial') THEN
    UPDATE public.saas_accounts SET start_mode = v_mode, trial_days = v_days, status = 'trial',
      test_until = v_today + v_days - 1, first_charge_on = v_today + v_days, billing_start = v_today + v_days,
      refund_days = NULL, refund_until = NULL, refunded_at = NULL, refund_amount = NULL,
      card_on_file = (v_mode = 'card_trial'),
      card_brand = CASE WHEN v_mode = 'card_trial' THEN v_brand END,
      card_last4 = CASE WHEN v_mode = 'card_trial' THEN v_last4 END,
      card_registered_at = CASE WHEN v_mode = 'card_trial' THEN now() END,
      updated_at = now()
    WHERE master_id = p_master;
  ELSE
    UPDATE public.saas_accounts SET start_mode = v_mode, trial_days = NULL, status = 'active', test_until = NULL,
      first_charge_on = v_start, billing_start = v_start,
      refund_days = CASE WHEN v_mode = 'paid_trial' THEN v_refund END,
      refund_until = CASE WHEN v_mode = 'paid_trial' THEN v_start + v_refund END,
      refunded_at = NULL, refund_amount = NULL,
      card_on_file = false, card_brand = NULL, card_last4 = NULL, card_registered_at = NULL,
      updated_at = now()
    WHERE master_id = p_master;
    PERFORM public.f5_saas_generate_charges(p_master);
    -- teste pago: a primeira cobrança já nasce paga, para o reembolso ter o que devolver
    IF v_mode = 'paid_trial' THEN
      SELECT id INTO v_charge FROM public.saas_charges WHERE master_id = p_master AND status = 'open' ORDER BY due_date LIMIT 1;
      IF v_charge IS NOT NULL THEN
        PERFORM public.platform_pay_charge(v_charge, jsonb_build_object('paid_at', v_start, 'notes', 'Primeiro período (teste pago, reembolsável)'));
      END IF;
    END IF;
  END IF;
END $$;

-- Teste com cartão ou grátis chegou ao fim: vira conta paga e gera as cobranças.
CREATE OR REPLACE FUNCTION public.platform_start_convert(p_master uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM public.f5_require_platform_admin();
  UPDATE public.saas_accounts SET status = 'active', test_until = NULL,
    billing_start = COALESCE(first_charge_on, public.f5_saas_today()), updated_at = now()
  WHERE master_id = p_master AND status = 'trial';
  IF NOT FOUND THEN RAISE EXCEPTION 'A conta não está em teste.'; END IF;
  PERFORM public.f5_saas_generate_charges(p_master);
END $$;

-- Reembolso dentro do prazo: devolve o que foi pago e cancela a conta.
CREATE OR REPLACE FUNCTION public.platform_refund(p_master uuid, p_amount numeric DEFAULT NULL, p_notes text DEFAULT NULL)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  a public.saas_accounts%ROWTYPE;
  v_paid numeric;
  v_amount numeric;
BEGIN
  PERFORM public.f5_require_platform_admin();
  SELECT * INTO a FROM public.saas_accounts WHERE master_id = p_master FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Conta não encontrada.'; END IF;
  IF a.refund_until IS NULL THEN RAISE EXCEPTION 'Esta conta não tem período de reembolso.'; END IF;
  IF a.refunded_at IS NOT NULL THEN RAISE EXCEPTION 'Esta conta já foi reembolsada.'; END IF;
  IF public.f5_saas_today() > a.refund_until THEN RAISE EXCEPTION 'O prazo de reembolso terminou em %.', to_char(a.refund_until, 'DD/MM/YYYY'); END IF;
  SELECT COALESCE(sum(amount), 0) INTO v_paid FROM public.saas_payments
  WHERE master_id = p_master AND paid_at >= a.refund_until - COALESCE(a.refund_days, 0);
  v_amount := COALESCE(p_amount, v_paid);
  IF v_amount <= 0 OR v_amount > v_paid THEN RAISE EXCEPTION 'Valor de reembolso inválido (pago: %).', v_paid; END IF;
  INSERT INTO public.saas_refunds (master_id, amount, notes, created_by)
  VALUES (p_master, v_amount, NULLIF(btrim(p_notes), ''), auth.jwt() ->> 'email');
  DELETE FROM public.saas_charges WHERE master_id = p_master AND status = 'open';
  UPDATE public.saas_accounts SET refunded_at = public.f5_saas_today(), refund_amount = v_amount,
    status = 'canceled', updated_at = now() WHERE master_id = p_master;
END $$;

-- Estado do início para a Gestão e para o dono.
CREATE OR REPLACE FUNCTION public.f5_start_state(p_master uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT CASE WHEN a.start_mode IS NULL THEN NULL ELSE jsonb_build_object(
    'mode', a.start_mode,
    'trial_days', a.trial_days,
    'first_charge_on', a.first_charge_on,
    'refund_until', a.refund_until,
    'refund_open', (a.refund_until IS NOT NULL AND a.refunded_at IS NULL AND public.f5_saas_today() <= a.refund_until),
    'refunded_at', a.refunded_at,
    'refund_amount', a.refund_amount,
    'card_on_file', a.card_on_file,
    'card_brand', a.card_brand,
    'card_last4', a.card_last4) END
  FROM public.saas_accounts a WHERE a.master_id = p_master
$$;

CREATE OR REPLACE FUNCTION public.platform_start_state(p_master uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM public.f5_require_platform_admin();
  RETURN public.f5_start_state(p_master);
END $$;

-- my_account_status passa a devolver também o 'start' (só o estado, sem dados de cartão além dos 4 dígitos).
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'public' AND p.proname = 'my_account_status_base') THEN
    ALTER FUNCTION public.my_account_status() RENAME TO my_account_status_base;
  END IF;
END $$;

CREATE OR REPLACE FUNCTION public.my_account_status()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE v_master uuid;
BEGIN
  v_master := public.f5_current_master_id();
  RETURN public.my_account_status_base() || jsonb_build_object('start', public.f5_start_state(v_master));
END $$;

REVOKE ALL ON FUNCTION public.my_account_status_base() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.f5_start_state(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.platform_set_start(uuid, jsonb), public.platform_start_convert(uuid),
  public.platform_refund(uuid, numeric, text), public.platform_start_state(uuid), public.my_account_status() TO authenticated;
