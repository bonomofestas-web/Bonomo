-- ==============================================================================
-- F5 SYSTEM • SEGURANÇA: FECHA O ACESSO ANÔNIMO (fase 2)
-- Data: 2026-11-30
--
-- Problema: sem login, só com a chave anon (que vai no JavaScript do site), era possível LER todos os leads,
-- contatos e colaboradores (incluindo o hash das senhas) e ALTERAR leads/contatos.
--
-- O que muda:
-- 1) Nova função collaborator_login_status(email): a tela de login consulta só o mínimo
--    (existe, ativo, primeiro acesso, tem senha) sem ler a tabela collaborators.
-- 2) collaborators: some a leitura anônima (collaborators_public_read). Logado continua igual.
-- 3) leads, contacts, contact_venue_access: as policies passam a valer só para `authenticated`.
--    O formulário público passa a criar o lead pela rota de servidor /api/public-form (service role).
--
-- Fica para a fase 3: isolamento por master_id nas policies (hoje um usuário logado de um Master ainda
-- consegue ler dados de outro Master consultando a API diretamente), coluna password fora do alcance de
-- `authenticated`, password_reset_codes, debutantes/guests/referrals/appointments/venues/funis públicos.
--
-- Idempotente. Reverter (emergência): ALTER POLICY <nome> ON <tabela> TO anon, authenticated;
--   e recriar: CREATE POLICY collaborators_public_read ON public.collaborators FOR SELECT TO anon USING (true);
-- ==============================================================================

-- 1. Status mínimo para a tela de login (sem expor senha, telefone, master etc.) ---------------
CREATE OR REPLACE FUNCTION public.collaborator_login_status(p_email TEXT)
RETURNS JSON
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  r RECORD;
BEGIN
  IF p_email IS NULL OR length(trim(p_email)) < 3 THEN
    RETURN json_build_object('exists', false);
  END IF;

  SELECT id, name, email, role, active, is_first_access,
         (password IS NOT NULL AND password <> '' AND position('••' in password) = 0 AND password <> '123456') AS has_password
    INTO r
    FROM public.collaborators
   WHERE lower(email) = lower(trim(p_email))
   LIMIT 1;

  IF NOT FOUND THEN
    RETURN json_build_object('exists', false);
  END IF;

  RETURN json_build_object(
    'exists', true,
    'id', r.id,
    'name', r.name,
    'email', r.email,
    'role', r.role,
    'active', COALESCE(r.active, true),
    'is_first_access', COALESCE(r.is_first_access, false),
    'has_password', COALESCE(r.has_password, false)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.collaborator_login_status(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.collaborator_login_status(TEXT) TO anon, authenticated;

-- 2. collaborators: sem leitura anônima ---------------------------------------------------------
DROP POLICY IF EXISTS collaborators_public_read ON public.collaborators;

-- 3. leads, contacts, contact_venue_access: só com login ---------------------------------------
DO $$
DECLARE
  r RECORD;
BEGIN
  FOR r IN
    SELECT p.tablename, p.policyname
    FROM pg_policies p
    WHERE p.schemaname = 'public'
      AND ('anon' = ANY (p.roles) OR 'public' = ANY (p.roles))
      AND p.tablename IN ('leads', 'contacts', 'contact_venue_access', 'collaborators')
  LOOP
    EXECUTE format('ALTER POLICY %I ON public.%I TO authenticated', r.policyname, r.tablename);
    RAISE NOTICE 'anon removido: %.%', r.tablename, r.policyname;
  END LOOP;
END $$;
