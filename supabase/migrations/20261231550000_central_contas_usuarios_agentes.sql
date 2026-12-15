-- Central de Gestão: "Contas" estourava o statement_timeout (somava o tamanho de cada linha de 4 tabelas, por conta).
-- Agora agrupa uma vez por tabela e estima o espaço pela média por linha. Também separa pessoas de agentes de IA.

-- Contar mensagens (aqui e no gráfico da Visão geral) lia a tabela linha a linha; com o índice, a leitura é só nele.
CREATE INDEX IF NOT EXISTS idx_lead_activities_contact_master_ts
  ON public.lead_activities (master_id, "timestamp") INCLUDE (title) WHERE type = 'contact';

CREATE OR REPLACE FUNCTION public.platform_accounts() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  out jsonb;
BEGIN
  PERFORM public.f5_require_platform_admin();
  WITH m AS (
    SELECT c.id, c.name, c.email, COALESCE(c.active, true) AS active, COALESCE(c.is_dev, false) AS is_dev, c.created_at
    FROM public.collaborators c WHERE lower(c.role) = 'master'
  ),
  people AS (
    SELECT COALESCE(x.master_id, x.id) AS acc,
           count(*) FILTER (WHERE COALESCE(x.active, true) AND NOT COALESCE(x.is_agent, false)) AS users,
           count(*) FILTER (WHERE COALESCE(x.active, true) AND COALESCE(x.is_agent, false)) AS agents,
           max(x.last_login_at) AS last_login_at
    FROM public.collaborators x GROUP BY 1
  ),
  ct AS (SELECT master_id, count(*) AS total, count(*) FILTER (WHERE deleted_at IS NULL) AS n FROM public.contacts GROUP BY 1),
  ld AS (SELECT master_id, count(*) AS n FROM public.leads GROUP BY 1),
  cl AS (SELECT master_id, count(*) AS n FROM public.clients GROUP BY 1),
  co AS (SELECT master_id, count(*) AS n FROM public.contracts GROUP BY 1),
  ac AS (SELECT master_id, count(*) AS n FROM public.lead_activities GROUP BY 1),
  ms AS (
    SELECT master_id, count(*) AS n FROM public.lead_activities
    WHERE type = 'contact' AND "timestamp" > now() - interval '30 days' GROUP BY 1
  ),
  -- bytes médios por linha (tabela + índices) de cada tabela grande
  avg AS (
    SELECT
      pg_total_relation_size('public.leads')::numeric / GREATEST((SELECT sum(n) FROM ld), 1) AS leads,
      pg_total_relation_size('public.lead_activities')::numeric / GREATEST((SELECT sum(n) FROM ac), 1) AS activities,
      pg_total_relation_size('public.contacts')::numeric / GREATEST((SELECT sum(total) FROM ct), 1) AS contacts,
      pg_total_relation_size('public.contracts')::numeric / GREATEST((SELECT sum(n) FROM co), 1) AS contracts
  )
  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'id', m.id, 'name', m.name, 'email', m.email, 'active', m.active, 'is_dev', m.is_dev, 'created_at', m.created_at,
    'is_platform', EXISTS (SELECT 1 FROM public.platform_admins p WHERE p.collaborator_id = m.id),
    'venues', (SELECT count(*) FROM public.venues v WHERE v.master_id = m.id),
    'venue_names', (SELECT jsonb_agg(v.name ORDER BY v.name) FROM public.venues v WHERE v.master_id = m.id),
    'users', COALESCE(people.users, 0),
    'agents', COALESCE(people.agents, 0),
    'online_now', (SELECT count(*) FROM public.collaborator_presence p WHERE p.master_id = m.id AND p.last_seen_at > now() - interval '3 minutes'),
    'last_login_at', people.last_login_at,
    'contacts', COALESCE(ct.n, 0),
    'leads', COALESCE(ld.n, 0),
    'clients', COALESCE(cl.n, 0),
    'contracts', COALESCE(co.n, 0),
    'messages_30d', COALESCE(ms.n, 0),
    'whatsapp_instances', (SELECT count(*) FROM public.sources s WHERE s.master_id = m.id AND s.type = 'whatsapp_api' AND s.status = 'active'),
    'db_bytes_approx', round(
      COALESCE(ld.n, 0) * avg.leads + COALESCE(ac.n, 0) * avg.activities
      + COALESCE(ct.total, 0) * avg.contacts + COALESCE(co.n, 0) * avg.contracts)
  ) ORDER BY m.created_at), '[]'::jsonb) INTO out
  FROM m
  CROSS JOIN avg
  LEFT JOIN people ON people.acc = m.id
  LEFT JOIN ct ON ct.master_id = m.id
  LEFT JOIN ld ON ld.master_id = m.id
  LEFT JOIN cl ON cl.master_id = m.id
  LEFT JOIN co ON co.master_id = m.id
  LEFT JOIN ac ON ac.master_id = m.id
  LEFT JOIN ms ON ms.master_id = m.id;
  RETURN out;
END $$;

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
    'active', COALESCE(c.active, true), 'is_dev', COALESCE(c.is_dev, false), 'is_agent', COALESCE(c.is_agent, false),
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

REVOKE ALL ON FUNCTION public.platform_accounts() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.platform_users(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.platform_accounts() TO authenticated;
GRANT EXECUTE ON FUNCTION public.platform_users(uuid) TO authenticated;
