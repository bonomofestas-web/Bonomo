-- Central de Gestão da plataforma
-- Admin da plataforma (ex.: gestao@sistemaf5.com.br) enxerga NÚMEROS de todas as contas, nunca o conteúdo:
-- as funções abaixo devolvem só contagens, tamanhos e nomes de conta/colaborador. O admin NÃO é dev
-- (não ignora o isolamento): ele continua sem ler leads, contratos ou mensagens de outras contas.
-- Também dá ao admin a caixa de chamados do suporte, os avisos (broadcast), as feature flags e a Central de Atualizações.
-- Idempotente.

/* ───────────── Quem é admin da plataforma ───────────── */
CREATE TABLE IF NOT EXISTS public.platform_admins (
  collaborator_id uuid PRIMARY KEY REFERENCES public.collaborators (id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.platform_admins ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.platform_admins FROM anon, authenticated;

CREATE OR REPLACE FUNCTION public.f5_is_platform_admin() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.platform_admins p
    JOIN public.collaborators c ON c.id = p.collaborator_id
    WHERE lower(c.email) = lower(COALESCE(auth.jwt() ->> 'email', ''))
      AND COALESCE(c.active, true)
  )
$$;
REVOKE ALL ON FUNCTION public.f5_is_platform_admin() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.f5_is_platform_admin() TO authenticated;

CREATE OR REPLACE FUNCTION public.f5_require_platform_admin() RETURNS void
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.f5_is_platform_admin() THEN
    RAISE EXCEPTION 'not found' USING errcode = '42501';
  END IF;
END $$;
REVOKE ALL ON FUNCTION public.f5_require_platform_admin() FROM PUBLIC, anon, authenticated;

/* ───────────── Medições caras (R2, API do Supabase): cache gravado pelo servidor ───────────── */
CREATE TABLE IF NOT EXISTS public.platform_usage_snapshots (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kind text NOT NULL CHECK (kind IN ('r2', 'supabase')),
  data jsonb NOT NULL,
  taken_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS platform_usage_snapshots_kind_idx ON public.platform_usage_snapshots (kind, taken_at DESC);
ALTER TABLE public.platform_usage_snapshots ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.platform_usage_snapshots FROM anon, authenticated;

CREATE OR REPLACE FUNCTION public.platform_latest_usage() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM public.f5_require_platform_admin();
  RETURN jsonb_build_object(
    'r2', (SELECT jsonb_build_object('data', data, 'taken_at', taken_at) FROM public.platform_usage_snapshots WHERE kind = 'r2' ORDER BY taken_at DESC LIMIT 1),
    'supabase', (SELECT jsonb_build_object('data', data, 'taken_at', taken_at) FROM public.platform_usage_snapshots WHERE kind = 'supabase' ORDER BY taken_at DESC LIMIT 1)
  );
END $$;

/* ───────────── Visão geral ───────────── */
CREATE OR REPLACE FUNCTION public.platform_overview() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, storage AS $$
DECLARE
  out jsonb;
BEGIN
  PERFORM public.f5_require_platform_admin();
  SELECT jsonb_build_object(
    'masters_active', (SELECT count(*) FROM public.collaborators WHERE lower(role) = 'master' AND COALESCE(active, true)),
    'masters_inactive', (SELECT count(*) FROM public.collaborators WHERE lower(role) = 'master' AND NOT COALESCE(active, true)),
    'venues', (SELECT count(*) FROM public.venues),
    'collaborators', (SELECT count(*) FROM public.collaborators WHERE COALESCE(active, true)),
    'auth_users', (SELECT count(*) FROM auth.users),
    'online_now', (SELECT count(*) FROM public.collaborator_presence WHERE last_seen_at > now() - interval '3 minutes'),
    'logins_24h', (SELECT count(*) FROM public.collaborators WHERE last_login_at > now() - interval '24 hours'),
    'logins_7d', (SELECT count(*) FROM public.collaborators WHERE last_login_at > now() - interval '7 days'),
    'contacts', (SELECT count(*) FROM public.contacts WHERE deleted_at IS NULL),
    'leads', (SELECT count(*) FROM public.leads),
    'clients', (SELECT count(*) FROM public.clients),
    'contracts', (SELECT count(*) FROM public.contracts),
    'messages', (SELECT count(*) FROM public.lead_activities WHERE type = 'contact'),
    'messages_30d', (SELECT count(*) FROM public.lead_activities WHERE type = 'contact' AND timestamp > now() - interval '30 days'),
    'tasks', (SELECT count(*) FROM public.admin_tasks),
    'whatsapp_instances', (SELECT count(*) FROM public.sources WHERE type = 'whatsapp_api' AND status = 'active'),
    'support_open', (SELECT count(*) FROM public.support_tickets WHERE COALESCE(status, 'open') NOT IN ('resolved', 'closed')),
    'db_bytes', pg_database_size(current_database()),
    'top_tables', (
      SELECT jsonb_agg(t ORDER BY t.bytes DESC) FROM (
        SELECT c.relname AS name, pg_total_relation_size(c.oid) AS bytes, GREATEST(c.reltuples, 0)::bigint AS rows
        FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname = 'public' AND c.relkind = 'r'
        ORDER BY pg_total_relation_size(c.oid) DESC
        LIMIT 15
      ) t
    ),
    'storage_buckets', (
      SELECT jsonb_agg(b ORDER BY b.bytes DESC) FROM (
        SELECT o.bucket_id AS name, count(*) AS files, COALESCE(sum((o.metadata ->> 'size')::bigint), 0) AS bytes
        FROM storage.objects o GROUP BY o.bucket_id
      ) b
    ),
    'measured_at', now()
  ) INTO out;
  RETURN out;
END $$;

/* ───────────── Contas (por Master): só números ───────────── */
CREATE OR REPLACE FUNCTION public.platform_accounts() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  out jsonb;
BEGIN
  PERFORM public.f5_require_platform_admin();
  WITH m AS (
    SELECT c.id, c.name, c.email, COALESCE(c.active, true) AS active, c.created_at
    FROM public.collaborators c WHERE lower(c.role) = 'master'
  )
  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'id', m.id, 'name', m.name, 'email', m.email, 'active', m.active, 'created_at', m.created_at,
    'is_platform', EXISTS (SELECT 1 FROM public.platform_admins p WHERE p.collaborator_id = m.id),
    'venues', (SELECT count(*) FROM public.venues v WHERE v.master_id = m.id),
    'venue_names', (SELECT jsonb_agg(v.name ORDER BY v.name) FROM public.venues v WHERE v.master_id = m.id),
    'collaborators', (SELECT count(*) FROM public.collaborators x WHERE x.master_id = m.id AND COALESCE(x.active, true)),
    'online_now', (SELECT count(*) FROM public.collaborator_presence p WHERE p.master_id = m.id AND p.last_seen_at > now() - interval '3 minutes'),
    'last_login_at', (SELECT max(x.last_login_at) FROM public.collaborators x WHERE x.id = m.id OR x.master_id = m.id),
    'contacts', (SELECT count(*) FROM public.contacts x WHERE x.master_id = m.id AND x.deleted_at IS NULL),
    'leads', (SELECT count(*) FROM public.leads x WHERE x.master_id = m.id),
    'clients', (SELECT count(*) FROM public.clients x WHERE x.master_id = m.id),
    'contracts', (SELECT count(*) FROM public.contracts x WHERE x.master_id = m.id),
    'messages_30d', (SELECT count(*) FROM public.lead_activities a WHERE a.master_id = m.id AND a.type = 'contact' AND a.timestamp > now() - interval '30 days'),
    'whatsapp_instances', (SELECT count(*) FROM public.sources s WHERE s.master_id = m.id AND s.type = 'whatsapp_api' AND s.status = 'active'),
    'db_bytes_approx',
      COALESCE((SELECT sum(pg_column_size(x.*)) FROM public.leads x WHERE x.master_id = m.id), 0)
      + COALESCE((SELECT sum(pg_column_size(a.*)) FROM public.lead_activities a WHERE a.master_id = m.id), 0)
      + COALESCE((SELECT sum(pg_column_size(x.*)) FROM public.contacts x WHERE x.master_id = m.id), 0)
      + COALESCE((SELECT sum(pg_column_size(x.*)) FROM public.contracts x WHERE x.master_id = m.id), 0)
  ) ORDER BY m.created_at), '[]'::jsonb) INTO out
  FROM m;
  RETURN out;
END $$;

/* ───────────── Quem está online (visto nos últimos 3 minutos) ───────────── */
CREATE OR REPLACE FUNCTION public.platform_online() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  out jsonb;
BEGIN
  PERFORM public.f5_require_platform_admin();
  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'id', c.id, 'name', c.name, 'email', c.email, 'role', c.role,
    'account_id', COALESCE(c.master_id, c.id),
    'account_name', (SELECT mm.name FROM public.collaborators mm WHERE mm.id = COALESCE(c.master_id, c.id)),
    'view', p.view, 'last_seen_at', p.last_seen_at
  ) ORDER BY p.last_seen_at DESC), '[]'::jsonb) INTO out
  FROM public.collaborator_presence p
  JOIN public.collaborators c ON c.id = p.collaborator_id
  WHERE p.last_seen_at > now() - interval '3 minutes';
  RETURN out;
END $$;

REVOKE ALL ON FUNCTION public.platform_overview() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.platform_accounts() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.platform_online() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.platform_latest_usage() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.platform_overview() TO authenticated;
GRANT EXECUTE ON FUNCTION public.platform_accounts() TO authenticated;
GRANT EXECUTE ON FUNCTION public.platform_online() TO authenticated;
GRANT EXECUTE ON FUNCTION public.platform_latest_usage() TO authenticated;

/* ───────────── Suporte, avisos, flags e atualizações para o admin ───────────── */
DROP POLICY IF EXISTS f5_platform_admin_all ON public.support_tickets;
CREATE POLICY f5_platform_admin_all ON public.support_tickets FOR ALL TO authenticated
  USING ((SELECT public.f5_is_platform_admin())) WITH CHECK ((SELECT public.f5_is_platform_admin()));
DROP POLICY IF EXISTS f5_platform_admin_all ON public.support_ticket_messages;
CREATE POLICY f5_platform_admin_all ON public.support_ticket_messages FOR ALL TO authenticated
  USING ((SELECT public.f5_is_platform_admin())) WITH CHECK ((SELECT public.f5_is_platform_admin()));
DROP POLICY IF EXISTS f5_platform_admin_write ON public.system_feature_flags;
CREATE POLICY f5_platform_admin_write ON public.system_feature_flags FOR ALL TO authenticated
  USING ((SELECT public.f5_is_platform_admin())) WITH CHECK ((SELECT public.f5_is_platform_admin()));
DO $$ BEGIN
  IF to_regclass('public.system_changelog') IS NOT NULL THEN
    EXECUTE 'DROP POLICY IF EXISTS f5_platform_admin_all ON public.system_changelog';
    EXECUTE 'CREATE POLICY f5_platform_admin_all ON public.system_changelog FOR ALL TO authenticated USING ((SELECT public.f5_is_platform_admin())) WITH CHECK ((SELECT public.f5_is_platform_admin()))';
  END IF;
END $$;
