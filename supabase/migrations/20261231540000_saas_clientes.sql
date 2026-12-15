-- ==============================================================================
-- F5 SYSTEM • CLIENTES DA PLATAFORMA (planos, contas assinantes e pagamentos à mão)
--
-- Uma linha de saas_accounts por Master. Só a Central de Gestão lê e grava, sempre por função com
-- f5_require_platform_admin(). O navegador não tem acesso direto a nenhuma destas tabelas.
-- A situação da conta é registro: ainda não bloqueia o acesso de ninguém.
-- Idempotente e apenas aditiva.
-- ==============================================================================

CREATE TABLE IF NOT EXISTS public.saas_plans (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL UNIQUE,
  name text NOT NULL,
  package text NOT NULL DEFAULT 'servicos' CHECK (package IN ('completo', 'servicos')),
  price_monthly numeric(12,2) NOT NULL DEFAULT 0 CHECK (price_monthly >= 0),
  white_label boolean NOT NULL DEFAULT false,
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.saas_accounts (
  master_id uuid PRIMARY KEY REFERENCES public.collaborators (id) ON DELETE CASCADE,
  company_name text,
  document text,
  phone text,
  plan_id uuid REFERENCES public.saas_plans (id),
  niche text NOT NULL DEFAULT 'eventos',
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('trial', 'active', 'overdue', 'suspended', 'canceled')),
  cycle text NOT NULL DEFAULT 'monthly' CHECK (cycle IN ('monthly', 'semiannual', 'annual')),
  amount numeric(12,2) NOT NULL DEFAULT 0 CHECK (amount >= 0),
  next_due_date date,
  subdomain text UNIQUE CHECK (subdomain IS NULL OR subdomain ~ '^[a-z0-9]([a-z0-9-]{1,30}[a-z0-9])$'),
  contract_url text CHECK (contract_url IS NULL OR contract_url ~* '^https://'),
  seller_name text,
  referrer_name text,
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.saas_payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  master_id uuid NOT NULL REFERENCES public.saas_accounts (master_id) ON DELETE CASCADE,
  amount numeric(12,2) NOT NULL CHECK (amount > 0),
  paid_at date NOT NULL,
  method text NOT NULL DEFAULT 'pix',
  notes text,
  created_by text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS saas_payments_master_idx ON public.saas_payments (master_id, paid_at DESC);

ALTER TABLE public.saas_plans ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.saas_accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.saas_payments ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.saas_plans, public.saas_accounts, public.saas_payments FROM anon, authenticated;

-- Plano das contas que já existem
INSERT INTO public.saas_plans (code, name, package, price_monthly, white_label)
VALUES ('fundador', 'Fundador', 'completo', 0, true)
ON CONFLICT (code) DO NOTHING;

INSERT INTO public.saas_accounts (master_id, company_name, plan_id, niche)
SELECT c.id, c.name, (SELECT id FROM public.saas_plans WHERE code = 'fundador'), 'eventos'
FROM public.collaborators c
WHERE lower(c.role) = 'master'
  AND NOT EXISTS (SELECT 1 FROM public.platform_admins p WHERE p.collaborator_id = c.id)
ON CONFLICT (master_id) DO NOTHING;

/* ───────────── Leitura ───────────── */
CREATE OR REPLACE FUNCTION public.platform_plans() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM public.f5_require_platform_admin();
  RETURN COALESCE((
    SELECT jsonb_agg(to_jsonb(p) || jsonb_build_object('accounts', (SELECT count(*) FROM public.saas_accounts a WHERE a.plan_id = p.id))
                     ORDER BY p.price_monthly, p.name)
    FROM public.saas_plans p
  ), '[]'::jsonb);
END $$;

-- Todos os Masters, com ou sem cadastro comercial (o que falta cadastrar também aparece)
CREATE OR REPLACE FUNCTION public.platform_clients() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM public.f5_require_platform_admin();
  RETURN COALESCE((
    SELECT jsonb_agg(jsonb_build_object(
      'master_id', c.id, 'name', c.name, 'email', c.email, 'registered', a.master_id IS NOT NULL,
      'created_at', c.created_at, 'last_login_at', c.last_login_at,
      'company_name', a.company_name, 'document', a.document, 'phone', a.phone,
      'plan_id', a.plan_id, 'plan_name', p.name, 'niche', a.niche, 'status', a.status, 'cycle', a.cycle,
      'amount', a.amount, 'next_due_date', a.next_due_date, 'subdomain', a.subdomain, 'contract_url', a.contract_url,
      'seller_name', a.seller_name, 'referrer_name', a.referrer_name, 'notes', a.notes,
      'payments', (SELECT COALESCE(jsonb_agg(to_jsonb(x) ORDER BY x.paid_at DESC, x.created_at DESC), '[]'::jsonb)
                   FROM public.saas_payments x WHERE x.master_id = c.id)
    ) ORDER BY COALESCE(a.company_name, c.name))
    FROM public.collaborators c
    LEFT JOIN public.saas_accounts a ON a.master_id = c.id
    LEFT JOIN public.saas_plans p ON p.id = a.plan_id
    WHERE lower(c.role) = 'master'
      AND NOT EXISTS (SELECT 1 FROM public.platform_admins pa WHERE pa.collaborator_id = c.id)
  ), '[]'::jsonb);
END $$;

/* ───────────── Escrita ───────────── */
CREATE OR REPLACE FUNCTION public.platform_save_plan(p jsonb) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_id uuid := NULLIF(p ->> 'id', '')::uuid;
  v_name text := btrim(COALESCE(p ->> 'name', ''));
BEGIN
  PERFORM public.f5_require_platform_admin();
  IF v_name = '' THEN RAISE EXCEPTION 'Informe o nome do plano.'; END IF;
  IF v_id IS NULL THEN
    INSERT INTO public.saas_plans (code, name, package, price_monthly, white_label, active)
    VALUES (
      'plano-' || substr(gen_random_uuid()::text, 1, 8), v_name, COALESCE(p ->> 'package', 'servicos'),
      COALESCE(NULLIF(p ->> 'price_monthly', '')::numeric, 0), COALESCE((p ->> 'white_label')::boolean, false),
      COALESCE((p ->> 'active')::boolean, true)
    ) RETURNING id INTO v_id;
  ELSE
    UPDATE public.saas_plans SET
      name = v_name, package = COALESCE(p ->> 'package', package),
      price_monthly = COALESCE(NULLIF(p ->> 'price_monthly', '')::numeric, price_monthly),
      white_label = COALESCE((p ->> 'white_label')::boolean, white_label),
      active = COALESCE((p ->> 'active')::boolean, active), updated_at = now()
    WHERE id = v_id;
  END IF;
  RETURN v_id;
END $$;

CREATE OR REPLACE FUNCTION public.platform_save_client(p_master_id uuid, p jsonb) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM public.f5_require_platform_admin();
  IF NOT EXISTS (SELECT 1 FROM public.collaborators WHERE id = p_master_id AND lower(role) = 'master') THEN
    RAISE EXCEPTION 'Conta não encontrada.';
  END IF;
  IF EXISTS (SELECT 1 FROM public.saas_accounts WHERE subdomain = NULLIF(lower(btrim(p ->> 'subdomain')), '') AND master_id <> p_master_id) THEN
    RAISE EXCEPTION 'Este endereço já está em uso por outra conta.';
  END IF;
  IF lower(btrim(COALESCE(p ->> 'subdomain', ''))) IN ('app', 'www', 'api', 'admin', 'mail', 'smtp', 'suporte') THEN
    RAISE EXCEPTION 'Este endereço é reservado.';
  END IF;

  INSERT INTO public.saas_accounts AS a (
    master_id, company_name, document, phone, plan_id, niche, status, cycle, amount, next_due_date,
    subdomain, contract_url, seller_name, referrer_name, notes
  ) VALUES (
    p_master_id, NULLIF(btrim(p ->> 'company_name'), ''), NULLIF(btrim(p ->> 'document'), ''), NULLIF(btrim(p ->> 'phone'), ''),
    NULLIF(p ->> 'plan_id', '')::uuid, COALESCE(NULLIF(p ->> 'niche', ''), 'eventos'), COALESCE(NULLIF(p ->> 'status', ''), 'active'),
    COALESCE(NULLIF(p ->> 'cycle', ''), 'monthly'), COALESCE(NULLIF(p ->> 'amount', '')::numeric, 0), NULLIF(p ->> 'next_due_date', '')::date,
    NULLIF(lower(btrim(p ->> 'subdomain')), ''), NULLIF(btrim(p ->> 'contract_url'), ''),
    NULLIF(btrim(p ->> 'seller_name'), ''), NULLIF(btrim(p ->> 'referrer_name'), ''), NULLIF(btrim(p ->> 'notes'), '')
  )
  ON CONFLICT (master_id) DO UPDATE SET
    company_name = EXCLUDED.company_name, document = EXCLUDED.document, phone = EXCLUDED.phone, plan_id = EXCLUDED.plan_id,
    niche = EXCLUDED.niche, status = EXCLUDED.status, cycle = EXCLUDED.cycle, amount = EXCLUDED.amount,
    next_due_date = EXCLUDED.next_due_date, subdomain = EXCLUDED.subdomain, contract_url = EXCLUDED.contract_url,
    seller_name = EXCLUDED.seller_name, referrer_name = EXCLUDED.referrer_name, notes = EXCLUDED.notes, updated_at = now();
END $$;

CREATE OR REPLACE FUNCTION public.platform_add_payment(p_master_id uuid, p jsonb) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_id uuid;
BEGIN
  PERFORM public.f5_require_platform_admin();
  IF NOT EXISTS (SELECT 1 FROM public.saas_accounts WHERE master_id = p_master_id) THEN
    RAISE EXCEPTION 'Salve o cadastro do cliente antes de lançar pagamento.';
  END IF;
  INSERT INTO public.saas_payments (master_id, amount, paid_at, method, notes, created_by)
  VALUES (
    p_master_id, (p ->> 'amount')::numeric, (p ->> 'paid_at')::date, COALESCE(NULLIF(p ->> 'method', ''), 'pix'),
    NULLIF(btrim(p ->> 'notes'), ''), auth.jwt() ->> 'email'
  ) RETURNING id INTO v_id;
  -- Se o próximo vencimento veio junto, já avança
  IF NULLIF(p ->> 'next_due_date', '') IS NOT NULL THEN
    UPDATE public.saas_accounts SET next_due_date = (p ->> 'next_due_date')::date, updated_at = now() WHERE master_id = p_master_id;
  END IF;
  RETURN v_id;
END $$;

CREATE OR REPLACE FUNCTION public.platform_delete_payment(p_id uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM public.f5_require_platform_admin();
  DELETE FROM public.saas_payments WHERE id = p_id;
END $$;

REVOKE ALL ON FUNCTION public.platform_plans(), public.platform_clients(), public.platform_save_plan(jsonb),
  public.platform_save_client(uuid, jsonb), public.platform_add_payment(uuid, jsonb), public.platform_delete_payment(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.platform_plans(), public.platform_clients(), public.platform_save_plan(jsonb),
  public.platform_save_client(uuid, jsonb), public.platform_add_payment(uuid, jsonb), public.platform_delete_payment(uuid) TO authenticated;

NOTIFY pgrst, 'reload schema';
