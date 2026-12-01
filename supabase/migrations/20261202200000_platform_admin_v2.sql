-- Central de Gestão 2.0
-- - Presença confiável: estado (ativo / aba aberta / offline) e início da sessão.
-- - Usuários de toda a plataforma (nome, e-mail, foto, conta, estado) e detalhe de cada conta.
-- - Séries diárias (só contagens), saúde do banco (o que o Supabase mostra em Database/Reports).
-- - Perfil da própria conta de gestão (nome e foto).
-- - Medições da Vercel em platform_usage_snapshots.
-- Nada aqui devolve conteúdo de cliente (texto de mensagem, lead, contrato). Idempotente.

/* ───────────── Presença ───────────── */
ALTER TABLE public.collaborator_presence ADD COLUMN IF NOT EXISTS state text;
ALTER TABLE public.collaborator_presence ADD COLUMN IF NOT EXISTS session_started_at timestamptz;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'collaborator_presence_state_check') THEN
    ALTER TABLE public.collaborator_presence ADD CONSTRAINT collaborator_presence_state_check
      CHECK (state IS NULL OR state IN ('active', 'away', 'offline'));
  END IF;
END $$;

/* ───────────── Snapshots: Vercel ───────────── */
ALTER TABLE public.platform_usage_snapshots DROP CONSTRAINT IF EXISTS platform_usage_snapshots_kind_check;
ALTER TABLE public.platform_usage_snapshots ADD CONSTRAINT platform_usage_snapshots_kind_check
  CHECK (kind IN ('r2', 'supabase', 'vercel'));

CREATE OR REPLACE FUNCTION public.platform_latest_usage() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM public.f5_require_platform_admin();
  RETURN jsonb_build_object(
    'r2', (SELECT jsonb_build_object('data', data, 'taken_at', taken_at) FROM public.platform_usage_snapshots WHERE kind = 'r2' ORDER BY taken_at DESC LIMIT 1),
    'supabase', (SELECT jsonb_build_object('data', data, 'taken_at', taken_at) FROM public.platform_usage_snapshots WHERE kind = 'supabase' ORDER BY taken_at DESC LIMIT 1),
    'vercel', (SELECT jsonb_build_object('data', data, 'taken_at', taken_at) FROM public.platform_usage_snapshots WHERE kind = 'vercel' ORDER BY taken_at DESC LIMIT 1)
  );
END $$;

/* ───────────── Estado de presença de uma pessoa ───────────── */
-- online = batida nos últimos 3 min e estado diferente de offline
CREATE OR REPLACE FUNCTION public.f5_presence_state(p_state text, p_seen timestamptz) RETURNS text
LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE
    WHEN p_seen IS NULL OR p_seen < now() - interval '3 minutes' OR p_state = 'offline' THEN 'offline'
    WHEN p_state = 'away' THEN 'away'
    ELSE 'active'
  END
$$;

/* ───────────── Usuários (identificação + estado, nunca conteúdo) ───────────── */
CREATE OR REPLACE FUNCTION public.platform_users(p_master_id uuid DEFAULT NULL) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, auth AS $$
DECLARE out jsonb;
BEGIN
  PERFORM public.f5_require_platform_admin();
  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'id', c.id, 'name', c.name, 'email', c.email, 'avatar_url', c.avatar_url,
    'role', c.role, 'job_title', c.custom_job_title, 'department', c.department,
    'account_id', COALESCE(c.master_id, c.id),
    'account_name', (SELECT mm.name FROM public.collaborators mm WHERE mm.id = COALESCE(c.master_id, c.id)),
    'venue_names', (SELECT COALESCE(jsonb_agg(v.name ORDER BY v.name), '[]'::jsonb) FROM public.venues v
                    WHERE v.id = ANY (COALESCE(c.venue_ids, '{}'::uuid[]) || CASE WHEN c.venue_id IS NULL THEN '{}'::uuid[] ELSE ARRAY[c.venue_id] END)),
    'active', COALESCE(c.active, true), 'is_dev', COALESCE(c.is_dev, false),
    'is_platform', EXISTS (SELECT 1 FROM public.platform_admins pa WHERE pa.collaborator_id = c.id),
    'created_at', c.created_at, 'activated_at', c.activated_at,
    'last_login_at', GREATEST(c.last_login_at, u.last_sign_in_at),
    'state', public.f5_presence_state(p.state, p.last_seen_at),
    'last_seen_at', p.last_seen_at, 'session_started_at', p.session_started_at,
    'view', CASE WHEN public.f5_presence_state(p.state, p.last_seen_at) = 'offline' THEN NULL ELSE p.view END
  ) ORDER BY (public.f5_presence_state(p.state, p.last_seen_at) = 'offline'), p.last_seen_at DESC NULLS LAST, c.name), '[]'::jsonb)
  INTO out
  FROM public.collaborators c
  LEFT JOIN public.collaborator_presence p ON p.collaborator_id = c.id
  LEFT JOIN auth.users u ON lower(u.email) = lower(c.email)
  WHERE p_master_id IS NULL OR COALESCE(c.master_id, c.id) = p_master_id;
  RETURN out;
END $$;

/* ───────────── Online (com estado) ───────────── */
CREATE OR REPLACE FUNCTION public.platform_online() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE out jsonb;
BEGIN
  PERFORM public.f5_require_platform_admin();
  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'id', c.id, 'name', c.name, 'email', c.email, 'role', c.role, 'avatar_url', c.avatar_url,
    'account_id', COALESCE(c.master_id, c.id),
    'account_name', (SELECT mm.name FROM public.collaborators mm WHERE mm.id = COALESCE(c.master_id, c.id)),
    'view', p.view, 'last_seen_at', p.last_seen_at, 'session_started_at', p.session_started_at,
    'state', public.f5_presence_state(p.state, p.last_seen_at)
  ) ORDER BY p.last_seen_at DESC), '[]'::jsonb) INTO out
  FROM public.collaborator_presence p
  JOIN public.collaborators c ON c.id = p.collaborator_id
  WHERE public.f5_presence_state(p.state, p.last_seen_at) <> 'offline';
  RETURN out;
END $$;

/* ───────────── Detalhe de uma conta ───────────── */
CREATE OR REPLACE FUNCTION public.platform_account_detail(p_master_id uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE out jsonb;
BEGIN
  PERFORM public.f5_require_platform_admin();
  SELECT jsonb_build_object(
    'account', (SELECT jsonb_build_object('id', m.id, 'name', m.name, 'email', m.email, 'avatar_url', m.avatar_url,
                  'active', COALESCE(m.active, true), 'created_at', m.created_at)
                FROM public.collaborators m WHERE m.id = p_master_id),
    'venues', (SELECT COALESCE(jsonb_agg(jsonb_build_object(
        'id', v.id, 'name', v.name, 'created_at', v.created_at,
        'collaborators', (SELECT count(*) FROM public.collaborators c
                          WHERE COALESCE(c.master_id, c.id) = p_master_id AND (c.venue_id = v.id OR v.id = ANY (COALESCE(c.venue_ids, '{}'::uuid[])))),
        'contacts', (SELECT count(*) FROM public.contacts ct WHERE ct.owner_venue_id = v.id AND ct.deleted_at IS NULL),
        'leads', (SELECT count(*) FROM public.leads l WHERE l.venue_id = v.id),
        'clients', (SELECT count(*) FROM public.clients cl WHERE cl.venue_id = v.id),
        'contracts', (SELECT count(*) FROM public.contracts k WHERE k.venue_id = v.id),
        'messages_30d', (SELECT count(*) FROM public.lead_activities a JOIN public.leads l ON l.id = a.lead_id
                         WHERE l.venue_id = v.id AND a.type = 'contact' AND a.timestamp > now() - interval '30 days'),
        'instances', (SELECT COALESCE(jsonb_agg(jsonb_build_object('name', s.name, 'status', s.status) ORDER BY s.name), '[]'::jsonb)
                      FROM public.sources s WHERE s.venue_id = v.id::text AND s.type = 'whatsapp_api')
      ) ORDER BY v.name), '[]'::jsonb) FROM public.venues v WHERE v.master_id = p_master_id),
    'users', public.platform_users(p_master_id)
  ) INTO out;
  RETURN out;
END $$;

/* ───────────── Séries diárias (só contagens) ───────────── */
CREATE OR REPLACE FUNCTION public.platform_timeseries(p_days int DEFAULT 30) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, auth AS $$
DECLARE
  d int := LEAST(GREATEST(COALESCE(p_days, 30), 7), 90);
  since date := (now() AT TIME ZONE 'America/Sao_Paulo')::date - (d - 1);
  out jsonb;
BEGIN
  PERFORM public.f5_require_platform_admin();
  WITH days AS (SELECT generate_series(since, since + (d - 1), interval '1 day')::date AS day),
  msg AS (
    SELECT (a.timestamp AT TIME ZONE 'America/Sao_Paulo')::date AS day,
           count(*) FILTER (WHERE a.title ILIKE '%recebid%' OR a.title ILIKE '%compartilhado%') AS received,
           count(*) FILTER (WHERE NOT (a.title ILIKE '%recebid%' OR a.title ILIKE '%compartilhado%')) AS sent
    FROM public.lead_activities a
    WHERE a.type = 'contact' AND a.timestamp >= since
    GROUP BY 1
  ),
  ld AS (SELECT (created_at AT TIME ZONE 'America/Sao_Paulo')::date AS day, count(*) n FROM public.leads WHERE created_at >= since GROUP BY 1),
  ct AS (SELECT (created_at AT TIME ZONE 'America/Sao_Paulo')::date AS day, count(*) n FROM public.contracts WHERE created_at >= since GROUP BY 1),
  lg AS (SELECT (last_sign_in_at AT TIME ZONE 'America/Sao_Paulo')::date AS day, count(*) n FROM auth.users WHERE last_sign_in_at >= since GROUP BY 1)
  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'day', days.day,
    'received', COALESCE(msg.received, 0), 'sent', COALESCE(msg.sent, 0),
    'leads', COALESCE(ld.n, 0), 'contracts', COALESCE(ct.n, 0), 'logins', COALESCE(lg.n, 0)
  ) ORDER BY days.day), '[]'::jsonb) INTO out
  FROM days
  LEFT JOIN msg ON msg.day = days.day
  LEFT JOIN ld ON ld.day = days.day
  LEFT JOIN ct ON ct.day = days.day
  LEFT JOIN lg ON lg.day = days.day;
  RETURN out;
END $$;

/* ───────────── Saúde do banco (o que o Supabase mostra em Database/Reports) ───────────── */
CREATE OR REPLACE FUNCTION public.platform_db_health() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, auth, storage, extensions AS $$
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
      EXECUTE $q$
        SELECT COALESCE(jsonb_agg(jsonb_build_object(
          'name', j.jobname, 'schedule', j.schedule, 'active', j.active,
          'last_run', r.start_time, 'last_status', r.status,
          'failures_24h', (SELECT count(*) FROM cron.job_run_details f WHERE f.jobid = j.jobid AND f.status = 'failed' AND f.start_time > now() - interval '24 hours'),
          'runs_24h', (SELECT count(*) FROM cron.job_run_details f WHERE f.jobid = j.jobid AND f.start_time > now() - interval '24 hours')
        ) ORDER BY j.jobname), '[]'::jsonb)
        FROM cron.job j
        LEFT JOIN LATERAL (SELECT start_time, status FROM cron.job_run_details d WHERE d.jobid = j.jobid ORDER BY start_time DESC LIMIT 1) r ON true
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
END $$;

/* ───────────── Perfil da conta de gestão ───────────── */
CREATE OR REPLACE FUNCTION public.platform_my_profile() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE out jsonb;
BEGIN
  PERFORM public.f5_require_platform_admin();
  SELECT jsonb_build_object('id', c.id, 'name', c.name, 'email', c.email, 'avatar_url', c.avatar_url)
  INTO out FROM public.collaborators c WHERE lower(c.email) = lower(COALESCE(auth.jwt() ->> 'email', '')) LIMIT 1;
  RETURN out;
END $$;

CREATE OR REPLACE FUNCTION public.platform_update_my_profile(p_name text, p_avatar_url text) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public AS $$
DECLARE v_name text := btrim(COALESCE(p_name, ''));
BEGIN
  PERFORM public.f5_require_platform_admin();
  IF length(v_name) < 2 OR length(v_name) > 80 THEN
    RAISE EXCEPTION 'Nome inválido' USING errcode = '22023';
  END IF;
  IF p_avatar_url IS NOT NULL AND p_avatar_url <> '' AND p_avatar_url !~ '^https://' THEN
    RAISE EXCEPTION 'Foto inválida' USING errcode = '22023';
  END IF;
  UPDATE public.collaborators
     SET name = v_name, avatar_url = NULLIF(p_avatar_url, ''), updated_at = now()
   WHERE lower(email) = lower(COALESCE(auth.jwt() ->> 'email', ''))
     AND id IN (SELECT collaborator_id FROM public.platform_admins);
  RETURN public.platform_my_profile();
END $$;

/* ───────────── Permissões ───────────── */
DO $$
DECLARE f text;
BEGIN
  FOREACH f IN ARRAY ARRAY[
    'public.platform_users(uuid)', 'public.platform_online()', 'public.platform_account_detail(uuid)',
    'public.platform_timeseries(int)', 'public.platform_db_health()', 'public.platform_latest_usage()',
    'public.platform_my_profile()', 'public.platform_update_my_profile(text, text)'
  ] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated', f);
  END LOOP;
END $$;
