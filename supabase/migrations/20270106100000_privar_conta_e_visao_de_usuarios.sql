-- 1) Privar uma conta (espaço de trabalho): efeito em cascata, quem entra naquela conta cai na tela de acesso bloqueado
--    e o banco recusa gravações. Só a Gestão liga e desliga. Dados ficam guardados.
ALTER TABLE public.spaces
  ADD COLUMN IF NOT EXISTS blocked_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS blocked_reason TEXT;

DO $$ BEGIN
  IF to_regprocedure('public.f5_billing_state_base(uuid)') IS NULL THEN
    ALTER FUNCTION public.f5_billing_state(uuid) RENAME TO f5_billing_state_base;
  END IF;
END $$;
CREATE OR REPLACE FUNCTION public.f5_billing_state(p_master uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF p_master IS NOT NULL AND EXISTS (SELECT 1 FROM public.spaces WHERE id = p_master AND blocked_at IS NOT NULL) THEN
    RETURN jsonb_build_object('state', 'blocked', 'reason', 'blocked');
  END IF;
  RETURN public.f5_billing_state_base(p_master);
END $$;
REVOKE ALL ON FUNCTION public.f5_billing_state_base(uuid), public.f5_billing_state(uuid) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.platform_set_space_blocked(p_space UUID, p_blocked BOOLEAN, p_reason TEXT DEFAULT NULL) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM public.f5_require_platform_admin();
  IF EXISTS (SELECT 1 FROM public.platform_admins pa WHERE pa.collaborator_id = p_space) THEN
    RAISE EXCEPTION 'A conta da Gestão não pode ser privada.';
  END IF;
  UPDATE public.spaces SET blocked_at = CASE WHEN p_blocked THEN now() END,
         blocked_reason = CASE WHEN p_blocked THEN NULLIF(btrim(p_reason), '') END WHERE id = p_space;
  IF NOT FOUND THEN RAISE EXCEPTION 'Conta não encontrada.'; END IF;
END $$;

-- Nome do espaço de trabalho (pode ser diferente do nome da conta/empresa)
CREATE OR REPLACE FUNCTION public.platform_set_space_name(p_space UUID, p_name TEXT) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM public.f5_require_platform_admin();
  IF length(btrim(coalesce(p_name, ''))) < 2 THEN RAISE EXCEPTION 'Informe um nome para o espaço.'; END IF;
  UPDATE public.spaces SET name = left(btrim(p_name), 80) WHERE id = p_space;
  IF NOT FOUND THEN RAISE EXCEPTION 'Espaço não encontrado.'; END IF;
END $$;

-- Desativar/reativar o acesso de uma pessoa a um espaço (ficha). Nunca a de um dono nem da Gestão.
CREATE OR REPLACE FUNCTION public.platform_set_user_active(p_id UUID, p_active BOOLEAN) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE c public.collaborators%ROWTYPE;
BEGIN
  PERFORM public.f5_require_platform_admin();
  SELECT * INTO c FROM public.collaborators WHERE id = p_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Usuário não encontrado.'; END IF;
  IF c.master_id IS NULL THEN RAISE EXCEPTION 'Esta é a ficha do dono da conta: use "Privar conta".'; END IF;
  IF EXISTS (SELECT 1 FROM public.platform_admins pa WHERE pa.collaborator_id = c.id) THEN RAISE EXCEPTION 'Usuário da Gestão não pode ser alterado aqui.'; END IF;
  UPDATE public.collaborators SET active = p_active WHERE id = p_id;
END $$;

-- 2) Usuários: conta completa x convidado, quantos espaços, nome do espaço
DO $$ BEGIN
  IF to_regprocedure('public.platform_users_base(uuid)') IS NULL THEN
    ALTER FUNCTION public.platform_users(uuid) RENAME TO platform_users_base;
  END IF;
  IF to_regprocedure('public.platform_accounts_base()') IS NULL THEN
    ALTER FUNCTION public.platform_accounts() RENAME TO platform_accounts_base;
  END IF;
END $$;

CREATE OR REPLACE FUNCTION public.platform_users(p_master_id UUID DEFAULT NULL) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM public.f5_require_platform_admin();
  RETURN COALESCE((
    SELECT jsonb_agg(e || jsonb_build_object(
      'own_space', EXISTS (SELECT 1 FROM public.collaborators o WHERE lower(o.email) = lower(e ->> 'email') AND o.master_id IS NULL),
      'spaces_count', (SELECT count(DISTINCT COALESCE(o.master_id, o.id)) FROM public.collaborators o WHERE lower(o.email) = lower(e ->> 'email') AND COALESCE(o.active, true)),
      'space_name', (SELECT s.name FROM public.spaces s WHERE s.id = (e ->> 'account_id')::uuid),
      'account_blocked', EXISTS (SELECT 1 FROM public.spaces s WHERE s.id = (e ->> 'account_id')::uuid AND s.blocked_at IS NOT NULL),
      'is_owner', (e ->> 'id') = (e ->> 'account_id')
    ))
    FROM jsonb_array_elements(public.platform_users_base(p_master_id)) e), '[]'::jsonb);
END $$;

CREATE OR REPLACE FUNCTION public.platform_accounts() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM public.f5_require_platform_admin();
  RETURN COALESCE((
    SELECT jsonb_agg(e || jsonb_build_object(
      'space_name', s.name, 'space_kind', s.kind, 'blocked', s.blocked_at IS NOT NULL, 'blocked_reason', s.blocked_reason))
    FROM jsonb_array_elements(public.platform_accounts_base()) e
    LEFT JOIN public.spaces s ON s.id = (e ->> 'id')::uuid), '[]'::jsonb);
END $$;

REVOKE ALL ON FUNCTION public.platform_users_base(uuid), public.platform_accounts_base() FROM PUBLIC, anon, authenticated;
DO $$
DECLARE f TEXT;
BEGIN
  FOREACH f IN ARRAY ARRAY['platform_set_space_blocked(uuid,boolean,text)', 'platform_set_space_name(uuid,text)', 'platform_set_user_active(uuid,boolean)', 'platform_users(uuid)', 'platform_accounts()'] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION public.%s FROM PUBLIC, anon', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION public.%s TO authenticated', f);
  END LOOP;
END $$;
