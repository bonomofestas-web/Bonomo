-- Central de Gestão > Infraestrutura: a medição do banco levava 39 s (limite de 8 s) e a tela ficava sem números.
-- Histórico do agendador lido uma vez só e limpeza diária do que passa de 7 dias. Idempotente.

CREATE OR REPLACE FUNCTION public.platform_db_health()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'auth', 'storage', 'extensions'
AS $function$
DECLARE
  out jsonb;
  v_queries jsonb := '[]'::jsonb;
  v_realtime bigint := NULL;
  v_cron jsonb := NULL;
BEGIN
  PERFORM public.f5_require_platform_admin();

  -- consultas mais caras (pg_stat_statements já normaliza os valores para $1, $2...)
  IF to_regclass('extensions.pg_stat_statements') IS NOT NULL OR to_regclass('public.pg_stat_statements') IS NOT NULL THEN
    BEGIN
      EXECUTE $q$
        SELECT COALESCE(jsonb_agg(x), '[]'::jsonb) FROM (
          SELECT left(regexp_replace(query, '\s+', ' ', 'g'), 200) AS query, calls,
                 round(total_exec_time::numeric, 1) AS total_ms, round(mean_exec_time::numeric, 2) AS mean_ms, rows
          FROM pg_stat_statements
          WHERE query NOT ILIKE '%pg_stat_statements%'
          ORDER BY total_exec_time DESC LIMIT 15
        ) x
      $q$ INTO v_queries;
    EXCEPTION WHEN OTHERS THEN v_queries := '[]'::jsonb;
    END;
  END IF;

  IF to_regclass('realtime.subscription') IS NOT NULL THEN
    EXECUTE 'SELECT count(*) FROM realtime.subscription' INTO v_realtime;
  END IF;

  IF to_regclass('cron.job') IS NOT NULL THEN
    BEGIN
      -- o histórico é lido uma vez só (antes eram três leituras por tarefa e a medição passava do tempo limite)
      EXECUTE $q$
        WITH r AS (
          SELECT jobid,
                 max(start_time) AS last_run,
                 (array_agg(status ORDER BY start_time DESC NULLS LAST))[1] AS last_status,
                 count(*) FILTER (WHERE status = 'failed' AND start_time > now() - interval '24 hours') AS failures_24h,
                 count(*) FILTER (WHERE start_time > now() - interval '24 hours') AS runs_24h
          FROM cron.job_run_details
          WHERE start_time > now() - interval '7 days'
          GROUP BY jobid
        )
        SELECT COALESCE(jsonb_agg(jsonb_build_object(
          'name', j.jobname, 'schedule', j.schedule, 'active', j.active,
          'last_run', r.last_run, 'last_status', r.last_status,
          'failures_24h', COALESCE(r.failures_24h, 0), 'runs_24h', COALESCE(r.runs_24h, 0)
        ) ORDER BY j.jobname), '[]'::jsonb)
        FROM cron.job j LEFT JOIN r ON r.jobid = j.jobid
      $q$ INTO v_cron;
    EXCEPTION WHEN OTHERS THEN v_cron := NULL;
    END;
  END IF;

  SELECT jsonb_build_object(
    'db_bytes', pg_database_size(current_database()),
    'pg_version', current_setting('server_version'),
    'max_connections', current_setting('max_connections')::int,
    'connections', (SELECT COALESCE(jsonb_object_agg(COALESCE(state, 'outro'), n), '{}'::jsonb)
                    FROM (SELECT state, count(*) n FROM pg_stat_activity WHERE datname = current_database() GROUP BY state) s),
    'connections_total', (SELECT count(*) FROM pg_stat_activity WHERE datname = current_database()),
    'cache_hit_table', (SELECT round(100.0 * sum(heap_blks_hit) / NULLIF(sum(heap_blks_hit) + sum(heap_blks_read), 0), 2) FROM pg_statio_user_tables),
    'cache_hit_index', (SELECT round(100.0 * sum(idx_blks_hit) / NULLIF(sum(idx_blks_hit) + sum(idx_blks_read), 0), 2) FROM pg_statio_user_indexes),
    'tables', (SELECT COALESCE(jsonb_agg(t ORDER BY (t->>'total_bytes')::bigint DESC), '[]'::jsonb) FROM (
                 SELECT jsonb_build_object(
                   'name', s.relname,
                   'total_bytes', pg_total_relation_size(s.relid),
                   'table_bytes', pg_relation_size(s.relid),
                   'index_bytes', pg_indexes_size(s.relid),
                   'rows', s.n_live_tup, 'dead_rows', s.n_dead_tup,
                   'seq_scans', s.seq_scan, 'idx_scans', COALESCE(s.idx_scan, 0),
                   'last_autovacuum', s.last_autovacuum
                 ) t
                 FROM pg_stat_user_tables s WHERE s.schemaname = 'public'
                 ORDER BY pg_total_relation_size(s.relid) DESC LIMIT 20) x),
    'unused_indexes', (SELECT COALESCE(jsonb_agg(jsonb_build_object('table', relname, 'index', indexrelname, 'bytes', pg_relation_size(indexrelid)) ORDER BY pg_relation_size(indexrelid) DESC), '[]'::jsonb)
                       FROM (SELECT * FROM pg_stat_user_indexes ui
                             WHERE ui.schemaname = 'public' AND ui.idx_scan = 0
                               AND NOT EXISTS (SELECT 1 FROM pg_index i WHERE i.indexrelid = ui.indexrelid AND (i.indisunique OR i.indisprimary))
                             ORDER BY pg_relation_size(ui.indexrelid) DESC LIMIT 15) u),
    'auth_users', (SELECT count(*) FROM auth.users),
    'mau', (SELECT count(*) FROM auth.users WHERE last_sign_in_at > now() - interval '30 days'),
    'realtime_subscriptions', v_realtime,
    'storage_buckets', (SELECT COALESCE(jsonb_agg(jsonb_build_object('name', b.bucket_id, 'files', b.files, 'bytes', b.bytes)), '[]'::jsonb)
                        FROM (SELECT bucket_id, count(*) files, COALESCE(sum((metadata->>'size')::bigint), 0) bytes FROM storage.objects GROUP BY bucket_id) b),
    'cron', v_cron,
    'inbox', (SELECT jsonb_build_object(
                'pending', count(*) FILTER (WHERE status IS DISTINCT FROM 'processed' AND status IS DISTINCT FROM 'done' AND processed_at IS NULL),
                'errors_24h', count(*) FILTER (WHERE error IS NOT NULL AND created_at > now() - interval '24 hours'),
                'oldest_pending', min(created_at) FILTER (WHERE processed_at IS NULL),
                'received_24h', count(*) FILTER (WHERE created_at > now() - interval '24 hours'))
              FROM public.whatsapp_inbox),
    'queries', v_queries,
    'measured_at', now()
  ) INTO out;
  RETURN out;
END $function$;

DO $$
BEGIN
  IF to_regclass('cron.job') IS NOT NULL THEN
    PERFORM cron.schedule('cron-history-cleanup', '15 3 * * *',
      $job$ DELETE FROM cron.job_run_details WHERE end_time < now() - interval '7 days' $job$);
    DELETE FROM cron.job_run_details WHERE end_time < now() - interval '7 days';
  END IF;
END $$;
