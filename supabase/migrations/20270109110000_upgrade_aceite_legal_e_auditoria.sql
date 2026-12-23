-- Página de upgrade (planos visíveis), aceite versionado dos termos e registro de ações da Gestão. Idempotente e aditiva.

-- 1) Planos que a conta pode contratar (preço e limites públicos; nada de outras contas)
CREATE OR REPLACE FUNCTION public.my_upgrade_options() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE m uuid := public.f5_current_master_id();
BEGIN
  IF m IS NULL THEN RAISE EXCEPTION 'Sem permissão.' USING ERRCODE = '42501'; END IF;
  RETURN jsonb_build_object(
    'current_plan_id', (SELECT plan_id FROM public.saas_accounts WHERE master_id = m),
    'plans', COALESCE((SELECT jsonb_agg(jsonb_build_object('id', p.id, 'code', p.code, 'name', p.name, 'price_monthly', p.price_monthly,
                'limits', COALESCE(p.features -> 'limits', '{}'::jsonb), 'modules', COALESCE(p.features -> 'modules', '{}'::jsonb)) ORDER BY p.price_monthly)
              FROM public.saas_plans p WHERE p.active), '[]'::jsonb),
    'support', public.my_support_contact());
END $$;
REVOKE ALL ON FUNCTION public.my_upgrade_options() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.my_upgrade_options() TO authenticated;

-- 2) Aceite dos termos: uma linha por pessoa e versão do pacote jurídico
CREATE TABLE IF NOT EXISTS public.legal_acceptances (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  master_id uuid,
  version text NOT NULL,
  accepted_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, version)
);
ALTER TABLE public.legal_acceptances ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.legal_acceptances FROM anon, authenticated;

CREATE OR REPLACE FUNCTION public.my_legal_state(p_version text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM public.legal_acceptances WHERE user_id = auth.uid() AND version = left(p_version, 40))
$$;
CREATE OR REPLACE FUNCTION public.legal_accept(p_version text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF auth.uid() IS NULL OR btrim(COALESCE(p_version, '')) = '' THEN RAISE EXCEPTION 'Sem permissão.' USING ERRCODE = '42501'; END IF;
  INSERT INTO public.legal_acceptances (user_id, master_id, version) VALUES (auth.uid(), public.f5_current_master_id(), left(p_version, 40))
  ON CONFLICT (user_id, version) DO NOTHING;
END $$;
REVOKE ALL ON FUNCTION public.my_legal_state(text), public.legal_accept(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.my_legal_state(text), public.legal_accept(text) TO authenticated;

-- A Gestão vê quem aceitou o quê
CREATE OR REPLACE FUNCTION public.platform_legal_acceptances(p_master uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM public.f5_require_platform_admin();
  RETURN COALESCE((SELECT jsonb_agg(jsonb_build_object('user_id', l.user_id, 'email', c.email, 'version', l.version, 'accepted_at', l.accepted_at) ORDER BY l.accepted_at DESC)
                   FROM public.legal_acceptances l LEFT JOIN public.collaborators c ON c.id = l.user_id WHERE l.master_id = p_master), '[]'::jsonb);
END $$;
REVOKE ALL ON FUNCTION public.platform_legal_acceptances(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.platform_legal_acceptances(uuid) TO authenticated;

-- 3) Registro das ações da Gestão sobre contas (plano, cobrança, pagamento, privar, exclusão, usuário ativo/inativo)
CREATE TABLE IF NOT EXISTS public.platform_audit_log (
  id bigserial PRIMARY KEY,
  at timestamptz NOT NULL DEFAULT now(),
  actor_id uuid,
  actor_email text,
  table_name text NOT NULL,
  op text NOT NULL,
  master_id uuid,
  row_id text,
  changes jsonb
);
CREATE INDEX IF NOT EXISTS platform_audit_master_idx ON public.platform_audit_log (master_id, at DESC);
ALTER TABLE public.platform_audit_log ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.platform_audit_log FROM anon, authenticated;

CREATE OR REPLACE FUNCTION public.f5_audit_trigger() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE n jsonb; o jsonb; v_master text; diff jsonb := '{}'::jsonb; k text;
BEGIN
  IF auth.uid() IS NULL THEN RETURN COALESCE(NEW, OLD); END IF;  -- só ações feitas por pessoas logadas
  n := CASE WHEN TG_OP <> 'DELETE' THEN to_jsonb(NEW) END;
  o := CASE WHEN TG_OP <> 'INSERT' THEN to_jsonb(OLD) END;
  v_master := COALESCE((COALESCE(n, o)) ->> TG_ARGV[0], (COALESCE(n, o)) ->> 'id');
  IF TG_OP = 'UPDATE' THEN
    FOR k IN SELECT jsonb_object_keys(n) LOOP
      IF k NOT IN ('updated_at', 'last_seen_at', 'last_seen') AND n -> k IS DISTINCT FROM o -> k THEN diff := diff || jsonb_build_object(k, jsonb_build_object('de', o -> k, 'para', n -> k)); END IF;
    END LOOP;
    IF diff = '{}'::jsonb THEN RETURN NEW; END IF;
  ELSE
    diff := COALESCE(n, o) - 'features' - 'notes';
  END IF;
  INSERT INTO public.platform_audit_log (actor_id, actor_email, table_name, op, master_id, row_id, changes)
  VALUES (auth.uid(), (SELECT email FROM public.collaborators WHERE id = auth.uid() LIMIT 1), TG_TABLE_NAME, TG_OP,
          NULLIF(v_master, '')::uuid, COALESCE((COALESCE(n, o)) ->> 'id', v_master), diff);
  RETURN COALESCE(NEW, OLD);
END $$;
REVOKE ALL ON FUNCTION public.f5_audit_trigger() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS zz_audit ON public.saas_accounts;
CREATE TRIGGER zz_audit AFTER INSERT OR UPDATE OR DELETE ON public.saas_accounts FOR EACH ROW EXECUTE FUNCTION public.f5_audit_trigger('master_id');
DROP TRIGGER IF EXISTS zz_audit ON public.saas_payments;
CREATE TRIGGER zz_audit AFTER INSERT OR UPDATE OR DELETE ON public.saas_payments FOR EACH ROW EXECUTE FUNCTION public.f5_audit_trigger('master_id');
DROP TRIGGER IF EXISTS zz_audit ON public.saas_charges;
CREATE TRIGGER zz_audit AFTER INSERT OR UPDATE OR DELETE ON public.saas_charges FOR EACH ROW EXECUTE FUNCTION public.f5_audit_trigger('master_id');
DROP TRIGGER IF EXISTS zz_audit ON public.saas_deletion_requests;
CREATE TRIGGER zz_audit AFTER INSERT OR UPDATE ON public.saas_deletion_requests FOR EACH ROW EXECUTE FUNCTION public.f5_audit_trigger('master_id');
DROP TRIGGER IF EXISTS zz_audit ON public.spaces;
CREATE TRIGGER zz_audit AFTER UPDATE ON public.spaces FOR EACH ROW EXECUTE FUNCTION public.f5_audit_trigger('id');
DROP TRIGGER IF EXISTS zz_audit ON public.collaborators;
CREATE TRIGGER zz_audit AFTER UPDATE OF active ON public.collaborators FOR EACH ROW EXECUTE FUNCTION public.f5_audit_trigger('master_id');

CREATE OR REPLACE FUNCTION public.platform_audit_list(p_master uuid DEFAULT NULL, p_limit int DEFAULT 100) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM public.f5_require_platform_admin();
  RETURN COALESCE((SELECT jsonb_agg(to_jsonb(x) ORDER BY x.at DESC) FROM (
    SELECT id, at, actor_email, table_name, op, master_id, row_id, changes FROM public.platform_audit_log
    WHERE p_master IS NULL OR master_id = p_master ORDER BY at DESC LIMIT LEAST(GREATEST(COALESCE(p_limit, 100), 1), 500)) x), '[]'::jsonb);
END $$;
REVOKE ALL ON FUNCTION public.platform_audit_list(uuid, int) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.platform_audit_list(uuid, int) TO authenticated;
