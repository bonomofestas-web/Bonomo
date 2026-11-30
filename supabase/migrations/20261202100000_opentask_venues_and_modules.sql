-- Projetos (OpenTask) por unidade
-- 1. venue_modules: o Master ativa módulos (ex.: 'projetos') por unidade.
-- 2. ot_spaces.venue_id: cada espaço pertence a uma unidade; pastas, listas, tarefas, comentários e anexos
--    ficam visíveis só para quem acessa a unidade (e a unidade precisa estar com o módulo ativo).
-- 3. Google Drive: o Master conecta N contas e vincula cada unidade a no máximo UMA conta
--    (ot_storage_venue_links.venue_id UNIQUE). Uma conta pode servir várias unidades.
-- Idempotente.

/* ───────────── 1. Módulos por unidade ───────────── */
CREATE TABLE IF NOT EXISTS public.venue_modules (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  master_id uuid NOT NULL,
  venue_id uuid NOT NULL REFERENCES public.venues (id) ON DELETE CASCADE,
  module_id text NOT NULL CHECK (module_id IN ('projetos')),
  enabled boolean NOT NULL DEFAULT false,
  enabled_by uuid REFERENCES public.collaborators (id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (venue_id, module_id)
);
CREATE INDEX IF NOT EXISTS venue_modules_master_idx ON public.venue_modules (master_id, module_id);
ALTER TABLE public.venue_modules ENABLE ROW LEVEL SECURITY;

-- o Master (dono da conta) ou dev
CREATE OR REPLACE FUNCTION public.f5_is_account_owner() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT public.ot_collab_role(public.f5_current_collaborator_id()) = 'owner'
$$;
REVOKE ALL ON FUNCTION public.f5_is_account_owner() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.f5_is_account_owner() TO authenticated;

-- master_id e venue precisam ser do mesmo tenant
CREATE OR REPLACE FUNCTION public.venue_modules_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  SELECT v.master_id INTO NEW.master_id FROM public.venues v WHERE v.id = NEW.venue_id;
  IF NEW.master_id IS NULL THEN
    RAISE EXCEPTION 'Unidade sem Master' USING errcode = '23514';
  END IF;
  NEW.updated_at := now();
  NEW.enabled_by := COALESCE(public.f5_current_collaborator_id(), NEW.enabled_by);
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS venue_modules_guard ON public.venue_modules;
CREATE TRIGGER venue_modules_guard BEFORE INSERT OR UPDATE ON public.venue_modules
  FOR EACH ROW EXECUTE FUNCTION public.venue_modules_guard();

DROP POLICY IF EXISTS venue_modules_select ON public.venue_modules;
DROP POLICY IF EXISTS venue_modules_insert ON public.venue_modules;
DROP POLICY IF EXISTS venue_modules_update ON public.venue_modules;
DROP POLICY IF EXISTS venue_modules_delete ON public.venue_modules;
CREATE POLICY venue_modules_select ON public.venue_modules FOR SELECT TO authenticated
  USING (master_id = (SELECT public.f5_current_master_id()));
CREATE POLICY venue_modules_insert ON public.venue_modules FOR INSERT TO authenticated
  WITH CHECK ((SELECT public.f5_is_account_owner()) AND master_id = (SELECT public.f5_current_master_id()));
CREATE POLICY venue_modules_update ON public.venue_modules FOR UPDATE TO authenticated
  USING ((SELECT public.f5_is_account_owner()) AND master_id = (SELECT public.f5_current_master_id()))
  WITH CHECK ((SELECT public.f5_is_account_owner()) AND master_id = (SELECT public.f5_current_master_id()));
CREATE POLICY venue_modules_delete ON public.venue_modules FOR DELETE TO authenticated
  USING ((SELECT public.f5_is_account_owner()) AND master_id = (SELECT public.f5_current_master_id()));
REVOKE ALL ON public.venue_modules FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.venue_modules TO authenticated;

/* ───────────── 2. Espaços por unidade ───────────── */
ALTER TABLE public.ot_spaces ADD COLUMN IF NOT EXISTS venue_id uuid REFERENCES public.venues (id) ON DELETE CASCADE;
CREATE INDEX IF NOT EXISTS ot_spaces_venue_idx ON public.ot_spaces (workspace_id, venue_id, position);

-- Unidades do usuário logado com o módulo Projetos ativo.
-- Master/dev: todas as unidades do tenant. Demais: venue_ids (ou venue_id); sem atribuição = todas (mesma regra do portal).
CREATE OR REPLACE FUNCTION public.ot_my_venue_ids() RETURNS uuid[]
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  WITH me AS (
    SELECT c.id, c.venue_ids, c.venue_id::text AS venue_one, public.ot_collab_role(c.id) AS role
    FROM public.collaborators c WHERE c.id = public.f5_current_collaborator_id()
  ),
  tenant AS (
    SELECT v.id FROM public.venues v WHERE v.master_id = public.f5_current_master_id()
  ),
  assigned AS (
    SELECT t.id FROM tenant t, me
    WHERE me.role IS NOT NULL AND (
      me.role = 'owner'
      OR t.id = ANY (COALESCE(me.venue_ids, '{}'))
      OR (COALESCE(cardinality(me.venue_ids), 0) = 0 AND t.id::text = me.venue_one)
    )
  ),
  scoped AS (
    SELECT id FROM assigned
    UNION ALL
    -- sem atribuição válida no tenant: vê todas (como o portal)
    SELECT t.id FROM tenant t, me WHERE me.role IS NOT NULL AND NOT EXISTS (SELECT 1 FROM assigned)
  )
  SELECT COALESCE(array_agg(DISTINCT s.id), '{}'::uuid[])
  FROM scoped s
  JOIN public.venue_modules vm ON vm.venue_id = s.id AND vm.module_id = 'projetos' AND vm.enabled
$$;
REVOKE ALL ON FUNCTION public.ot_my_venue_ids() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.ot_my_venue_ids() TO authenticated;

-- Espaços e listas visíveis (avaliadas uma vez por consulta nas policies via subselect)
CREATE OR REPLACE FUNCTION public.ot_my_space_ids() RETURNS uuid[]
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT COALESCE(array_agg(s.id), '{}'::uuid[])
  FROM public.ot_spaces s
  WHERE s.workspace_id = public.ot_my_workspace_id()
    AND s.venue_id = ANY (public.ot_my_venue_ids())
$$;
CREATE OR REPLACE FUNCTION public.ot_my_list_ids() RETURNS uuid[]
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT COALESCE(array_agg(l.id), '{}'::uuid[])
  FROM public.ot_lists l
  WHERE l.space_id = ANY (public.ot_my_space_ids())
$$;
CREATE OR REPLACE FUNCTION public.ot_task_visible(p_task uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM public.ot_tasks t WHERE t.id = p_task AND t.list_id = ANY (public.ot_my_list_ids()))
$$;
REVOKE ALL ON FUNCTION public.ot_my_space_ids() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.ot_my_list_ids() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.ot_task_visible(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.ot_my_space_ids() TO authenticated;
GRANT EXECUTE ON FUNCTION public.ot_my_list_ids() TO authenticated;
GRANT EXECUTE ON FUNCTION public.ot_task_visible(uuid) TO authenticated;

-- Espaço: unidade obrigatória na criação, do mesmo tenant e com o módulo ativo
CREATE OR REPLACE FUNCTION public.ot_spaces_venue_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  ws_master uuid;
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.venue_id IS NOT DISTINCT FROM OLD.venue_id THEN
    RETURN NEW;
  END IF;
  IF NEW.venue_id IS NULL THEN
    RAISE EXCEPTION 'Escolha a unidade do espaço' USING errcode = '23502';
  END IF;
  SELECT w.master_id INTO ws_master FROM public.ot_workspaces w WHERE w.id = NEW.workspace_id;
  IF NOT EXISTS (SELECT 1 FROM public.venues v WHERE v.id = NEW.venue_id AND v.master_id = ws_master) THEN
    RAISE EXCEPTION 'Unidade inválida para este workspace' USING errcode = '42501';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.venue_modules vm WHERE vm.venue_id = NEW.venue_id AND vm.module_id = 'projetos' AND vm.enabled) THEN
    RAISE EXCEPTION 'Projetos não está ativo nesta unidade' USING errcode = '42501';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS ot_spaces_venue_guard ON public.ot_spaces;
CREATE TRIGGER ot_spaces_venue_guard BEFORE INSERT OR UPDATE OF venue_id ON public.ot_spaces
  FOR EACH ROW EXECUTE FUNCTION public.ot_spaces_venue_guard();

-- Policies: o filtro por unidade entra junto do filtro de workspace já existente
DROP POLICY IF EXISTS ot_spaces_select ON public.ot_spaces;
DROP POLICY IF EXISTS ot_spaces_insert ON public.ot_spaces;
DROP POLICY IF EXISTS ot_spaces_update ON public.ot_spaces;
DROP POLICY IF EXISTS ot_spaces_delete ON public.ot_spaces;
CREATE POLICY ot_spaces_select ON public.ot_spaces FOR SELECT TO authenticated
  USING (public.ot_is_member(workspace_id) AND venue_id = ANY ((SELECT public.ot_my_venue_ids())::uuid[]));
CREATE POLICY ot_spaces_insert ON public.ot_spaces FOR INSERT TO authenticated
  WITH CHECK (public.ot_can_edit(workspace_id) AND venue_id = ANY ((SELECT public.ot_my_venue_ids())::uuid[]));
CREATE POLICY ot_spaces_update ON public.ot_spaces FOR UPDATE TO authenticated
  USING (public.ot_can_edit(workspace_id) AND venue_id = ANY ((SELECT public.ot_my_venue_ids())::uuid[]))
  WITH CHECK (public.ot_can_edit(workspace_id) AND venue_id = ANY ((SELECT public.ot_my_venue_ids())::uuid[]));
CREATE POLICY ot_spaces_delete ON public.ot_spaces FOR DELETE TO authenticated
  USING (public.ot_has_role(workspace_id, ARRAY['owner', 'admin']::public.ot_member_role[]) AND venue_id = ANY ((SELECT public.ot_my_venue_ids())::uuid[]));

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['ot_folders', 'ot_lists'] LOOP
    EXECUTE format('drop policy if exists %I on public.%I', t || '_select', t);
    EXECUTE format('drop policy if exists %I on public.%I', t || '_insert', t);
    EXECUTE format('drop policy if exists %I on public.%I', t || '_update', t);
    EXECUTE format('drop policy if exists %I on public.%I', t || '_delete', t);
    EXECUTE format('create policy %I on public.%I for select to authenticated using (public.ot_is_member(workspace_id) and space_id = any ((select public.ot_my_space_ids())::uuid[]))', t || '_select', t);
    EXECUTE format('create policy %I on public.%I for insert to authenticated with check (public.ot_can_edit(workspace_id) and space_id = any ((select public.ot_my_space_ids())::uuid[]))', t || '_insert', t);
    EXECUTE format('create policy %I on public.%I for update to authenticated using (public.ot_can_edit(workspace_id) and space_id = any ((select public.ot_my_space_ids())::uuid[])) with check (public.ot_can_edit(workspace_id) and space_id = any ((select public.ot_my_space_ids())::uuid[]))', t || '_update', t);
    EXECUTE format('create policy %I on public.%I for delete to authenticated using (public.ot_has_role(workspace_id, array[''owner'', ''admin'']::public.ot_member_role[]) and space_id = any ((select public.ot_my_space_ids())::uuid[]))', t || '_delete', t);
  END LOOP;
END $$;

DROP POLICY IF EXISTS ot_tasks_select ON public.ot_tasks;
DROP POLICY IF EXISTS ot_tasks_insert ON public.ot_tasks;
DROP POLICY IF EXISTS ot_tasks_update ON public.ot_tasks;
DROP POLICY IF EXISTS ot_tasks_delete ON public.ot_tasks;
CREATE POLICY ot_tasks_select ON public.ot_tasks FOR SELECT TO authenticated
  USING (public.ot_is_member(workspace_id) AND archived_at IS NULL AND list_id = ANY ((SELECT public.ot_my_list_ids())::uuid[]));
CREATE POLICY ot_tasks_insert ON public.ot_tasks FOR INSERT TO authenticated
  WITH CHECK (public.ot_can_edit(workspace_id) AND list_id = ANY ((SELECT public.ot_my_list_ids())::uuid[]));
CREATE POLICY ot_tasks_update ON public.ot_tasks FOR UPDATE TO authenticated
  USING (public.ot_can_edit(workspace_id) AND list_id = ANY ((SELECT public.ot_my_list_ids())::uuid[]))
  WITH CHECK (public.ot_can_edit(workspace_id) AND list_id = ANY ((SELECT public.ot_my_list_ids())::uuid[]));
CREATE POLICY ot_tasks_delete ON public.ot_tasks FOR DELETE TO authenticated
  USING (public.ot_can_edit(workspace_id) AND list_id = ANY ((SELECT public.ot_my_list_ids())::uuid[]));

-- Conteúdo da tarefa (leitura): só se a tarefa estiver numa unidade visível
DROP POLICY IF EXISTS ot_comments_select ON public.ot_comments;
CREATE POLICY ot_comments_select ON public.ot_comments FOR SELECT TO authenticated
  USING (public.ot_is_member(workspace_id) AND public.ot_task_visible(task_id));
DROP POLICY IF EXISTS ot_attachments_select ON public.ot_attachments;
CREATE POLICY ot_attachments_select ON public.ot_attachments FOR SELECT TO authenticated
  USING (public.ot_is_member(workspace_id) AND public.ot_task_visible(task_id));

-- Arquivados: só tarefas das unidades visíveis
CREATE OR REPLACE FUNCTION public.ot_list_archived_tasks(p_ws uuid)
RETURNS TABLE (id uuid, title text, list_id uuid, list_name text, space_name text, parent_id uuid, archived_at timestamptz, archived_by_name text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT t.id, t.title, t.list_id, l.name, s.name, t.parent_id, t.archived_at, p.name
  FROM public.ot_tasks t
  JOIN public.ot_lists l ON l.id = t.list_id
  JOIN public.ot_spaces s ON s.id = l.space_id
  LEFT JOIN public.ot_profiles p ON p.id = t.archived_by
  LEFT JOIN public.ot_tasks par ON par.id = t.parent_id
  WHERE t.workspace_id = p_ws AND t.archived_at IS NOT NULL AND public.ot_is_member(p_ws)
    AND s.venue_id = ANY (public.ot_my_venue_ids())
    AND (par.id IS NULL OR par.archived_at IS NULL)
  ORDER BY t.archived_at DESC
$$;

/* ───────────── 3. Google Drive: N contas por Master, 1 conta por unidade ───────────── */
ALTER TABLE public.ot_storage_connections DROP CONSTRAINT IF EXISTS ot_storage_connections_workspace_id_provider_key;
CREATE UNIQUE INDEX IF NOT EXISTS ot_storage_connections_account_uniq
  ON public.ot_storage_connections (workspace_id, provider, lower(COALESCE(account_email, '')));

CREATE TABLE IF NOT EXISTS public.ot_storage_venue_links (
  venue_id uuid PRIMARY KEY REFERENCES public.venues (id) ON DELETE CASCADE,
  master_id uuid NOT NULL,
  workspace_id uuid NOT NULL REFERENCES public.ot_workspaces (id) ON DELETE CASCADE,
  connection_id uuid NOT NULL REFERENCES public.ot_storage_connections (id) ON DELETE CASCADE,
  linked_by uuid REFERENCES public.collaborators (id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ot_storage_venue_links_conn_idx ON public.ot_storage_venue_links (connection_id);
ALTER TABLE public.ot_storage_venue_links ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS ot_storage_venue_links_select ON public.ot_storage_venue_links;
CREATE POLICY ot_storage_venue_links_select ON public.ot_storage_venue_links FOR SELECT TO authenticated
  USING (master_id = (SELECT public.f5_current_master_id()) AND (SELECT public.f5_is_account_owner()));
REVOKE ALL ON public.ot_storage_venue_links FROM anon;
GRANT SELECT ON public.ot_storage_venue_links TO authenticated;
-- escrita só pelo servidor (api/opentask-drive.ts, chave de serviço)

-- Conexões: só o Master vê
DROP POLICY IF EXISTS ot_storage_connections_select ON public.ot_storage_connections;
CREATE POLICY ot_storage_connections_select ON public.ot_storage_connections FOR SELECT TO authenticated
  USING (public.ot_is_member(workspace_id) AND (SELECT public.f5_is_account_owner()));

-- Cache de pastas por unidade
ALTER TABLE public.ot_drive_folders ADD COLUMN IF NOT EXISTS venue_id uuid REFERENCES public.venues (id) ON DELETE CASCADE;
ALTER TABLE public.ot_drive_folders ADD COLUMN IF NOT EXISTS connection_id uuid REFERENCES public.ot_storage_connections (id) ON DELETE CASCADE;
DELETE FROM public.ot_drive_folders WHERE venue_id IS NULL OR connection_id IS NULL;
ALTER TABLE public.ot_drive_folders DROP CONSTRAINT IF EXISTS ot_drive_folders_pkey;
CREATE UNIQUE INDEX IF NOT EXISTS ot_drive_folders_uniq ON public.ot_drive_folders (connection_id, venue_id, key);

-- Anexo lembra qual conta guardou o arquivo (continua servindo se a unidade trocar de conta)
ALTER TABLE public.ot_attachments ADD COLUMN IF NOT EXISTS connection_id uuid REFERENCES public.ot_storage_connections (id) ON DELETE SET NULL;

-- Provedor da unidade de uma tarefa (para o cliente saber se pode anexar)
CREATE OR REPLACE FUNCTION public.ot_task_storage_provider(p_task uuid) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT c.provider
  FROM public.ot_tasks t
  JOIN public.ot_lists l ON l.id = t.list_id
  JOIN public.ot_spaces s ON s.id = l.space_id
  JOIN public.ot_storage_venue_links lk ON lk.venue_id = s.venue_id
  JOIN public.ot_storage_connections c ON c.id = lk.connection_id
  WHERE t.id = p_task AND public.ot_task_visible(p_task)
  LIMIT 1
$$;
REVOKE ALL ON FUNCTION public.ot_task_storage_provider(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.ot_task_storage_provider(uuid) TO authenticated;

-- Compatibilidade: o provedor do workspace passa a indicar se ALGUMA unidade visível tem Drive
CREATE OR REPLACE FUNCTION public.ot_workspace_storage_provider(p_ws uuid) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT CASE WHEN public.ot_is_member(p_ws) THEN (
    SELECT c.provider FROM public.ot_storage_venue_links lk
    JOIN public.ot_storage_connections c ON c.id = lk.connection_id
    WHERE lk.workspace_id = p_ws AND lk.venue_id = ANY (public.ot_my_venue_ids())
    LIMIT 1
  ) ELSE NULL END
$$;

-- Provedor da unidade de uma lista (a tela da lista decide se pode anexar)
CREATE OR REPLACE FUNCTION public.ot_list_storage_provider(p_list uuid) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT c.provider
  FROM public.ot_lists l
  JOIN public.ot_spaces s ON s.id = l.space_id
  JOIN public.ot_storage_venue_links lk ON lk.venue_id = s.venue_id
  JOIN public.ot_storage_connections c ON c.id = lk.connection_id
  WHERE l.id = p_list AND l.space_id = ANY (public.ot_my_space_ids())
  LIMIT 1
$$;
REVOKE ALL ON FUNCTION public.ot_list_storage_provider(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.ot_list_storage_provider(uuid) TO authenticated;
