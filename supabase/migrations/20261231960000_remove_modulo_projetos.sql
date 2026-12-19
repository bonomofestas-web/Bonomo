-- O módulo Projetos (OpenTask) foi descontinuado: apaga tabelas, visões, funções e tipos `ot_*` e `venue_modules`.
-- Cópia dos dados feita antes em supabase/backups. Idempotente.

-- agendamento das rotinas do módulo
DO $$
BEGIN
  IF to_regclass('cron.job') IS NOT NULL THEN
    PERFORM cron.unschedule(jobid) FROM cron.job WHERE command ~ '\mot_[a-z_]+';
  END IF;
END $$;

-- exclusão de conta deixa de citar a lixeira de arquivos do módulo
DO $$
DECLARE d text;
BEGIN
  IF to_regprocedure('public.f5_account_purge(uuid)') IS NOT NULL THEN
    d := pg_get_functiondef('public.f5_account_purge(uuid)'::regprocedure);
    EXECUTE replace(d, '''ot_file_trash'',', '');
  END IF;
  IF to_regprocedure('public.f5_account_filter(text,uuid,text,integer)') IS NOT NULL THEN
    d := pg_get_functiondef('public.f5_account_filter(text,uuid,text,integer)'::regprocedure);
    EXECUTE regexp_replace(d, '\s*ELSIF p_table = ''ot_file_trash'' THEN\s*RETURN format\([^;]*;', '', 'g');
  END IF;
END $$;

DO $$
DECLARE r record;
BEGIN
  FOR r IN SELECT c.relname, c.relkind FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relname LIKE 'ot\_%' AND c.relkind IN ('v', 'm') LOOP
    EXECUTE format('DROP %s IF EXISTS public.%I CASCADE', CASE r.relkind WHEN 'v' THEN 'VIEW' ELSE 'MATERIALIZED VIEW' END, r.relname);
  END LOOP;
  FOR r IN SELECT c.relname FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND (c.relname LIKE 'ot\_%' OR c.relname = 'venue_modules') AND c.relkind IN ('r', 'p') LOOP
    EXECUTE format('DROP TABLE IF EXISTS public.%I CASCADE', r.relname);
  END LOOP;
  FOR r IN SELECT p.oid::regprocedure::text AS sig FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND (p.proname LIKE 'ot\_%' OR p.proname = 'f5_is_account_owner') LOOP
    EXECUTE 'DROP FUNCTION IF EXISTS ' || r.sig || ' CASCADE';
  END LOOP;
  FOR r IN SELECT t.typname FROM pg_type t WHERE t.typnamespace = 'public'::regnamespace AND t.typname LIKE 'ot\_%' AND t.typtype = 'e' LOOP
    EXECUTE format('DROP TYPE IF EXISTS public.%I CASCADE', r.typname);
  END LOOP;
END $$;

NOTIFY pgrst, 'reload schema';
