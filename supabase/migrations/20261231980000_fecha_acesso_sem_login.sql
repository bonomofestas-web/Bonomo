-- Fecha o que um visitante sem login (chave pública do site) ainda conseguia ler, gravar ou executar.
-- Quem está logado continua usando as regras f5_tenant_isolation (cada conta só vê o que é seu).

-- 1) Tabelas: remove as regras abertas e tira as permissões do visitante
DO $$
DECLARE t text; p record;
BEGIN
  FOREACH t IN ARRAY ARRAY['whatsapp_instances','whatsapp_webhook_logs','clients_post_sale','collaborator_presence',
    'job_roles','job_role_labels','collaborator_history','job_role_order','job_sectors','password_reset_codes','appointments']
  LOOP
    IF to_regclass('public.' || t) IS NULL THEN CONTINUE; END IF;
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    FOR p IN SELECT policyname FROM pg_policies WHERE schemaname = 'public' AND tablename = t
      AND roles && ARRAY['anon','public']::name[] LOOP
      EXECUTE format('DROP POLICY %I ON public.%I', p.policyname, t);
    END LOOP;
    EXECUTE format('REVOKE ALL ON public.%I FROM anon', t);
  END LOOP;
  -- tabelas sem uso pelo app logado (códigos de recuperação agora são só os do Supabase Auth)
  FOREACH t IN ARRAY ARRAY['whatsapp_instances','clients_post_sale','password_reset_codes'] LOOP
    IF to_regclass('public.' || t) IS NOT NULL THEN
      EXECUTE format('REVOKE ALL ON public.%I FROM authenticated', t);
    END IF;
  END LOOP;
END $$;

REVOKE TRUNCATE ON ALL TABLES IN SCHEMA public FROM anon, authenticated;

-- 2) Funções internas: visitante não executa mais
DO $$
DECLARE f record;
BEGIN
  FOR f IN SELECT oid::regprocedure AS sig, proname FROM pg_proc
    WHERE pronamespace = 'public'::regnamespace AND proname IN (
      'current_user_master_ids','can_manage_venue_sharing','contact_base_ids_for_venues','f5_is_dev','f5_my_venue_ids',
      'f5_venue_master','f5_is_human_activity','f5_current_master_id','f5_is_master_member','f5_current_collaborator_id',
      'f5_caller_level','account_deletion_status','account_request_deletion','account_cancel_deletion',
      'platform_save_legal','platform_deletion_requests')
  LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon', f.sig);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated, service_role', f.sig);
  END LOOP;

  -- só o servidor: busca por telefone recebia a conta como parâmetro; as outras não são usadas pelo app
  FOR f IN SELECT oid::regprocedure AS sig FROM pg_proc
    WHERE pronamespace = 'public'::regnamespace AND proname IN (
      'f5_find_lead_ids_by_phone','purge_all_base64_photos','f5_consume_reset_code','f5_burn_reset_codes')
  LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', f.sig);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', f.sig);
  END LOOP;

  -- funções com poder elevado sempre com caminho de busca fixo
  FOR f IN SELECT p.oid::regprocedure AS sig FROM pg_proc p
    WHERE p.pronamespace = 'public'::regnamespace AND p.prosecdef
      AND NOT EXISTS (SELECT 1 FROM unnest(COALESCE(p.proconfig, ARRAY[]::text[])) x WHERE x LIKE 'search_path=%')
  LOOP
    EXECUTE format('ALTER FUNCTION %s SET search_path = public, extensions, pg_temp', f.sig);
  END LOOP;
END $$;
