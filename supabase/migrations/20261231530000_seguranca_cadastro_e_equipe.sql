-- ==============================================================================
-- F5 SYSTEM • SEGURANÇA: cadastro e escalada de privilégio
--
-- Antes: (a) o gatilho de cadastro aceitava master_id/role/venue_id enviados pelo navegador, então um estranho
-- entrava na conta de outro Master; (b) qualquer usuário logado alterava o próprio is_dev, role e permissões,
-- e a senha de um colega. Cenários cobertos por scripts/check-tenant-security.ts.
--
-- 1) Cadastro: ficha já existente (convite/equipe) só é ligada ao login. E-mail desconhecido vira ficha neutra,
--    sem conta, unidade ou cargo vindos do navegador. Quem define isso é o servidor (/api/invite-collaborator).
-- 2) Trava em collaborators para requisições do navegador (service role e funções do banco não mudam):
--    - is_dev: só dev.
--    - usuário que não é gestão: não cria nem apaga ficha; campos sensíveis (cargo, conta, unidades, ativo,
--      e-mail, permissões, metas) são mantidos; senha só a própria. Preferências 'ui:' continuam livres.
--    - cargo de Master/Diretoria e fichas desse nível: só Master/Diretoria.
--    Campos protegidos são mantidos em silêncio, para não derrubar salvamentos legítimos de perfil.
-- Idempotente.
-- ==============================================================================

-- 1. Cadastro ---------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.handle_new_auth_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.collaborators (id, email, name, role, active, avatar_url, phone, is_first_access, created_at, updated_at)
  VALUES (
    NEW.id,
    lower(trim(NEW.email)),
    COALESCE(NEW.raw_user_meta_data->>'name', split_part(NEW.email, '@', 1)),
    'crm',
    true,
    NEW.raw_user_meta_data->>'avatar_url',
    NEW.raw_user_meta_data->>'phone',
    true,
    now(),
    now()
  )
  ON CONFLICT (email) DO UPDATE SET
    name = COALESCE(public.collaborators.name, EXCLUDED.name),
    phone = COALESCE(public.collaborators.phone, EXCLUDED.phone),
    updated_at = now();
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN
  -- Falha na ficha não pode impedir o Auth de concluir e enviar o e-mail
  RETURN NEW;
END;
$$;

-- 2. Quem é quem (pelo e-mail do usuário logado) ----------------------------------------------------
-- collaborators.permissions é jsonb: devolve sempre uma lista de textos
CREATE OR REPLACE FUNCTION public.f5_perm_list(p_permissions jsonb)
RETURNS SETOF text LANGUAGE sql IMMUTABLE AS $$
  SELECT jsonb_array_elements_text(CASE WHEN jsonb_typeof(p_permissions) = 'array' THEN p_permissions ELSE '[]'::jsonb END)
$$;

-- Nível Master/Diretoria a partir dos campos de uma ficha
CREATE OR REPLACE FUNCTION public.f5_is_top_level(p_role text, p_permissions jsonb)
RETURNS boolean LANGUAGE sql IMMUTABLE AS $$
  SELECT lower(COALESCE(p_role, '')) IN ('master', 'dev', 'diretor', 'diretoria')
      OR EXISTS (SELECT 1 FROM public.f5_perm_list(p_permissions) p WHERE p LIKE 'jobrole:diretoria:%')
$$;

CREATE OR REPLACE FUNCTION public.f5_caller_level()
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT CASE
    WHEN bool_or(COALESCE(c.is_dev, false)) THEN 'dev'
    WHEN bool_or(public.f5_is_top_level(c.role, c.permissions)) THEN 'top'
    WHEN bool_or(
      lower(COALESCE(c.role, '')) IN ('admin', 'gerencia', 'gerente')
      OR EXISTS (SELECT 1 FROM public.f5_perm_list(c.permissions) p WHERE p = 'sector:gerencia' OR p LIKE 'jobrole:gerencia:%')
    ) THEN 'manager'
    ELSE 'member'
  END
  FROM public.collaborators c
  WHERE lower(c.email) = lower(COALESCE(auth.jwt() ->> 'email', ''))
    AND COALESCE(c.active, true)
$$;
REVOKE ALL ON FUNCTION public.f5_caller_level() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.f5_caller_level() TO authenticated;

-- 3. Trava ------------------------------------------------------------------------------------------
-- SECURITY INVOKER de propósito: current_user diz se a gravação vem do navegador.
CREATE OR REPLACE FUNCTION public.f5_guard_collaborator()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  v_level text;
  v_email text;
  v_own boolean;
  v_keep jsonb;
  v_perms jsonb;
BEGIN
  IF current_user NOT IN ('authenticated', 'anon') THEN
    RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
  END IF;

  v_level := COALESCE(public.f5_caller_level(), 'member');
  IF v_level = 'dev' THEN
    RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
  END IF;

  IF TG_OP = 'DELETE' THEN
    IF v_level = 'member' OR (v_level = 'manager' AND public.f5_is_top_level(OLD.role, OLD.permissions)) THEN
      RAISE EXCEPTION 'Sem permissão para excluir este colaborador.';
    END IF;
    RETURN OLD;
  END IF;

  IF TG_OP = 'INSERT' THEN
    IF v_level = 'member' THEN
      RAISE EXCEPTION 'Somente a gestão cadastra colaboradores.';
    END IF;
    IF v_level = 'manager' AND public.f5_is_top_level(NEW.role, NEW.permissions) THEN
      RAISE EXCEPTION 'Somente Master ou Diretoria cria esse nível de acesso.';
    END IF;
    NEW.is_dev := false;
    RETURN NEW;
  END IF;

  NEW.is_dev := OLD.is_dev;
  v_email := lower(COALESCE(auth.jwt() ->> 'email', ''));
  v_own := lower(COALESCE(OLD.email, '')) = v_email;

  -- Gestão não mexe em quem está acima, nem sobe alguém (ou a si mesmo) para Master/Diretoria
  IF v_level = 'manager' AND (
       public.f5_is_top_level(OLD.role, OLD.permissions) OR public.f5_is_top_level(NEW.role, NEW.permissions)
     ) THEN
    v_level := 'member';
    IF NOT v_own THEN
      NEW.password := OLD.password;
    END IF;
  END IF;

  IF v_level = 'member' THEN
    IF NOT v_own THEN
      NEW.password := OLD.password;
    END IF;

    -- Permissões: mantém as antigas, aceita só preferências de interface ('ui:') vindas da própria pessoa
    SELECT COALESCE(jsonb_agg(x.p), '[]'::jsonb) INTO v_perms FROM (
      SELECT p FROM public.f5_perm_list(OLD.permissions) p WHERE p NOT LIKE 'ui:%'
      UNION ALL
      SELECT p FROM public.f5_perm_list(CASE WHEN v_own THEN NEW.permissions ELSE OLD.permissions END) p WHERE p LIKE 'ui:%'
    ) x;

    -- Só as colunas que existem neste banco
    SELECT COALESCE(jsonb_object_agg(e.key, e.value), '{}'::jsonb) INTO v_keep
    FROM jsonb_each(to_jsonb(OLD)) e
    WHERE e.key IN ('role', 'master_id', 'venue_id', 'venue_ids', 'active', 'email', 'goals', 'sectors', 'department', 'job_roles', 'is_agent');
    NEW := jsonb_populate_record(NEW, v_keep);
    NEW.permissions := v_perms;
  END IF;

  RETURN NEW;
END;
$$;

-- O prefixo "trg_a0" faz a trava rodar antes do gatilho que guarda o hash da senha
DROP TRIGGER IF EXISTS trg_a0_f5_guard_collaborator ON public.collaborators;
CREATE TRIGGER trg_a0_f5_guard_collaborator
  BEFORE INSERT OR UPDATE OR DELETE ON public.collaborators
  FOR EACH ROW EXECUTE FUNCTION public.f5_guard_collaborator();
