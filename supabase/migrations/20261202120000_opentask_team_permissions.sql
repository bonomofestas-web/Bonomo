-- Projetos (OpenTask): equipe e níveis de acesso
-- - Diretoria (e gerência, como já era) = gestor automático.
-- - O Master ou um diretor podem nomear gestores entre as pessoas do Marketing (ot_managers).
-- - O que um membro (Marketing sem ser gestor) pode fazer é configurável por conta (ot_workspaces.member_permissions):
--     tasks_create  criar tarefas
--     tasks_delete  arquivar e excluir tarefas
--     structure     criar e editar espaços, pastas, listas, status e campos
-- Idempotente.

/* ───────────── Quem é diretor ───────────── */
CREATE OR REPLACE FUNCTION public.ot_collab_is_director(p_collab uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.collaborators c
    WHERE c.id = p_collab AND COALESCE(c.active, true)
      AND (
        lower(COALESCE(c.role, '')) IN ('master', 'dev', 'diretor', 'diretoria')
        OR COALESCE(c.is_dev, false)
        OR COALESCE(c.sectors, '{}') && ARRAY['diretoria']
        OR COALESCE(c.department, '') = 'diretoria'
        OR COALESCE(c.permissions, '[]'::jsonb) ?| ARRAY['sector:diretoria', 'jobrole:diretoria:diretor', 'jobrole:diretoria:master']
      )
  )
$$;

CREATE OR REPLACE FUNCTION public.ot_collab_is_marketing(p_collab uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.collaborators c
    WHERE c.id = p_collab
      AND (
        COALESCE(c.sectors, '{}') && ARRAY['marketing', 'marketing_tecnologia']
        OR COALESCE(c.department, '') IN ('marketing', 'marketing_tecnologia')
        OR COALESCE(c.permissions, '[]'::jsonb) ?| ARRAY['sector:marketing', 'sector:marketing_tecnologia']
      )
  )
$$;

/* ───────────── Gestores nomeados (só pessoas do Marketing) ───────────── */
CREATE TABLE IF NOT EXISTS public.ot_managers (
  master_id uuid NOT NULL,
  collaborator_id uuid NOT NULL REFERENCES public.collaborators (id) ON DELETE CASCADE,
  created_by uuid REFERENCES public.collaborators (id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (master_id, collaborator_id)
);
ALTER TABLE public.ot_managers ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION public.ot_managers_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  NEW.master_id := public.f5_current_master_id();
  NEW.created_by := public.f5_current_collaborator_id();
  IF NOT EXISTS (SELECT 1 FROM public.collaborators c WHERE c.id = NEW.collaborator_id AND COALESCE(c.master_id, c.id) = NEW.master_id) THEN
    RAISE EXCEPTION 'Colaborador de outra conta' USING errcode = '42501';
  END IF;
  IF NOT public.ot_collab_is_marketing(NEW.collaborator_id) THEN
    RAISE EXCEPTION 'Só pessoas do Marketing podem ser gestoras de Projetos' USING errcode = '23514';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS ot_managers_guard ON public.ot_managers;
CREATE TRIGGER ot_managers_guard BEFORE INSERT ON public.ot_managers FOR EACH ROW EXECUTE FUNCTION public.ot_managers_guard();

-- Pode administrar a equipe de Projetos: o Master (ou dev) e os diretores
CREATE OR REPLACE FUNCTION public.ot_can_manage_team() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT public.ot_collab_is_director(public.f5_current_collaborator_id())
$$;
REVOKE ALL ON FUNCTION public.ot_can_manage_team() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.ot_can_manage_team() TO authenticated;

DROP POLICY IF EXISTS ot_managers_select ON public.ot_managers;
DROP POLICY IF EXISTS ot_managers_insert ON public.ot_managers;
DROP POLICY IF EXISTS ot_managers_delete ON public.ot_managers;
CREATE POLICY ot_managers_select ON public.ot_managers FOR SELECT TO authenticated
  USING (master_id = (SELECT public.f5_current_master_id()));
CREATE POLICY ot_managers_insert ON public.ot_managers FOR INSERT TO authenticated
  WITH CHECK ((SELECT public.ot_can_manage_team()) AND master_id = (SELECT public.f5_current_master_id()));
CREATE POLICY ot_managers_delete ON public.ot_managers FOR DELETE TO authenticated
  USING ((SELECT public.ot_can_manage_team()) AND master_id = (SELECT public.f5_current_master_id()));
REVOKE ALL ON public.ot_managers FROM anon;
GRANT SELECT, INSERT, DELETE ON public.ot_managers TO authenticated;

/* ───────────── Papel: gestor nomeado vira admin ───────────── */
CREATE OR REPLACE FUNCTION public.ot_collab_role(p_collab uuid) RETURNS public.ot_member_role
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT CASE
    WHEN c.id IS NULL OR COALESCE(c.active, true) = false THEN NULL
    WHEN COALESCE(c.is_dev, false) OR lower(COALESCE(c.role, '')) IN ('master', 'dev') THEN 'owner'::public.ot_member_role
    WHEN lower(COALESCE(c.role, '')) IN ('admin', 'diretor', 'diretoria', 'gerencia')
      OR COALESCE(c.sectors, '{}') && ARRAY['diretoria', 'gerencia']
      OR COALESCE(c.department, '') IN ('diretoria', 'gerencia')
      OR COALESCE(c.permissions, '[]'::jsonb) ?| ARRAY['sector:diretoria', 'sector:gerencia', 'jobrole:diretoria:diretor', 'jobrole:diretoria:master', 'jobrole:marketing_tecnologia:head_growth']
      THEN 'admin'::public.ot_member_role
    WHEN public.ot_collab_is_marketing(c.id)
      AND EXISTS (SELECT 1 FROM public.ot_managers m WHERE m.collaborator_id = c.id AND m.master_id = COALESCE(c.master_id, c.id))
      THEN 'admin'::public.ot_member_role
    WHEN public.ot_collab_is_marketing(c.id)
      THEN 'member'::public.ot_member_role
    ELSE NULL
  END
  FROM (SELECT 1) one
  LEFT JOIN public.collaborators c ON c.id = p_collab
$$;

/* ───────────── Permissões dos membros ───────────── */
ALTER TABLE public.ot_workspaces ADD COLUMN IF NOT EXISTS member_permissions jsonb NOT NULL
  DEFAULT '{"tasks_create": true, "tasks_delete": false, "structure": false}'::jsonb;

-- O usuário logado pode fazer `perm` neste workspace? (gestor/owner: sempre; membro: conforme a configuração)
CREATE OR REPLACE FUNCTION public.ot_member_can(ws uuid, perm text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT ws IS NOT NULL AND ws = public.ot_my_workspace_id() AND CASE public.ot_my_role()
    WHEN 'owner' THEN true
    WHEN 'admin' THEN true
    WHEN 'member' THEN COALESCE(((SELECT w.member_permissions FROM public.ot_workspaces w WHERE w.id = ws) ->> perm)::boolean, false)
    ELSE false
  END
$$;
REVOKE ALL ON FUNCTION public.ot_member_can(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.ot_member_can(uuid, text) TO authenticated;

-- Papel e permissões efetivas do usuário logado (para a interface)
CREATE OR REPLACE FUNCTION public.ot_my_permissions() RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT jsonb_build_object(
    'role', public.ot_my_role(),
    'tasks_create', public.ot_member_can(public.ot_my_workspace_id(), 'tasks_create'),
    'tasks_delete', public.ot_member_can(public.ot_my_workspace_id(), 'tasks_delete'),
    'structure', public.ot_member_can(public.ot_my_workspace_id(), 'structure'),
    'manage_team', public.ot_can_manage_team()
  )
$$;
REVOKE ALL ON FUNCTION public.ot_my_permissions() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.ot_my_permissions() TO authenticated;

-- Lê e grava a configuração dos membros (Master ou diretor)
CREATE OR REPLACE FUNCTION public.ot_get_member_permissions() RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT w.member_permissions FROM public.ot_workspaces w WHERE w.master_id = public.f5_current_master_id()
$$;
CREATE OR REPLACE FUNCTION public.ot_set_member_permissions(p jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  clean jsonb;
  out jsonb;
BEGIN
  IF NOT public.ot_can_manage_team() THEN
    RAISE EXCEPTION 'Só o Master e a diretoria configuram as permissões' USING errcode = '42501';
  END IF;
  clean := jsonb_build_object(
    'tasks_create', COALESCE((p ->> 'tasks_create')::boolean, true),
    'tasks_delete', COALESCE((p ->> 'tasks_delete')::boolean, false),
    'structure', COALESCE((p ->> 'structure')::boolean, false)
  );
  UPDATE public.ot_workspaces SET member_permissions = clean
  WHERE master_id = public.f5_current_master_id()
  RETURNING member_permissions INTO out;
  RETURN out;
END $$;
REVOKE ALL ON FUNCTION public.ot_get_member_permissions() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.ot_set_member_permissions(jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.ot_get_member_permissions() TO authenticated;
GRANT EXECUTE ON FUNCTION public.ot_set_member_permissions(jsonb) TO authenticated;

/* ───────────── Policies: estrutura (espaços, pastas, listas, status, campos) ───────────── */
DROP POLICY IF EXISTS ot_spaces_insert ON public.ot_spaces;
DROP POLICY IF EXISTS ot_spaces_update ON public.ot_spaces;
CREATE POLICY ot_spaces_insert ON public.ot_spaces FOR INSERT TO authenticated
  WITH CHECK (public.ot_member_can(workspace_id, 'structure') AND venue_id = ANY ((SELECT public.ot_my_venue_ids())::uuid[]));
CREATE POLICY ot_spaces_update ON public.ot_spaces FOR UPDATE TO authenticated
  USING (public.ot_member_can(workspace_id, 'structure') AND venue_id = ANY ((SELECT public.ot_my_venue_ids())::uuid[]))
  WITH CHECK (public.ot_member_can(workspace_id, 'structure') AND venue_id = ANY ((SELECT public.ot_my_venue_ids())::uuid[]));

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['ot_folders', 'ot_lists'] LOOP
    EXECUTE format('drop policy if exists %I on public.%I', t || '_insert', t);
    EXECUTE format('drop policy if exists %I on public.%I', t || '_update', t);
    EXECUTE format('create policy %I on public.%I for insert to authenticated with check (public.ot_member_can(workspace_id, ''structure'') and space_id = any ((select public.ot_my_space_ids())::uuid[]))', t || '_insert', t);
    EXECUTE format('create policy %I on public.%I for update to authenticated using (public.ot_member_can(workspace_id, ''structure'') and space_id = any ((select public.ot_my_space_ids())::uuid[])) with check (public.ot_member_can(workspace_id, ''structure'') and space_id = any ((select public.ot_my_space_ids())::uuid[]))', t || '_update', t);
  END LOOP;
END $$;

DROP POLICY IF EXISTS ot_statuses_insert ON public.ot_statuses;
DROP POLICY IF EXISTS ot_statuses_update ON public.ot_statuses;
CREATE POLICY ot_statuses_insert ON public.ot_statuses FOR INSERT TO authenticated WITH CHECK (public.ot_member_can(workspace_id, 'structure'));
CREATE POLICY ot_statuses_update ON public.ot_statuses FOR UPDATE TO authenticated
  USING (public.ot_member_can(workspace_id, 'structure')) WITH CHECK (public.ot_member_can(workspace_id, 'structure'));

DROP POLICY IF EXISTS ot_custom_fields_write ON public.ot_custom_fields;
CREATE POLICY ot_custom_fields_write ON public.ot_custom_fields FOR ALL TO authenticated
  USING (public.ot_member_can(workspace_id, 'structure')) WITH CHECK (public.ot_member_can(workspace_id, 'structure'));

/* ───────────── Policies: tarefas (criar / excluir) ───────────── */
DROP POLICY IF EXISTS ot_tasks_insert ON public.ot_tasks;
DROP POLICY IF EXISTS ot_tasks_delete ON public.ot_tasks;
CREATE POLICY ot_tasks_insert ON public.ot_tasks FOR INSERT TO authenticated
  WITH CHECK (public.ot_member_can(workspace_id, 'tasks_create') AND list_id = ANY ((SELECT public.ot_my_list_ids())::uuid[]));
CREATE POLICY ot_tasks_delete ON public.ot_tasks FOR DELETE TO authenticated
  USING (public.ot_member_can(workspace_id, 'tasks_delete') AND list_id = ANY ((SELECT public.ot_my_list_ids())::uuid[]));

-- Arquivar / restaurar / excluir de vez também respeitam a permissão de excluir
CREATE OR REPLACE FUNCTION public.ot_archive_tasks(p_tasks uuid[]) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE n integer;
BEGIN
  WITH fam AS (SELECT id FROM public.ot_task_family_down(p_tasks) id),
  upd AS (
    UPDATE public.ot_tasks t SET archived_at = now(), archived_by = public.ot_uid()
    FROM fam
    WHERE t.id = fam.id AND t.archived_at IS NULL AND public.ot_member_can(t.workspace_id, 'tasks_delete')
      AND public.ot_task_visible(t.id)
    RETURNING t.id, t.workspace_id
  )
  SELECT count(*) INTO n FROM upd;
  INSERT INTO public.ot_activity (workspace_id, task_id, actor_id, type, payload)
  SELECT t.workspace_id, t.id, public.ot_uid(), 'archived', '{}'::jsonb
  FROM public.ot_tasks t WHERE t.id = ANY (p_tasks) AND t.archived_at IS NOT NULL AND public.ot_member_can(t.workspace_id, 'tasks_delete');
  RETURN COALESCE(n, 0);
END $$;

CREATE OR REPLACE FUNCTION public.ot_restore_tasks(p_tasks uuid[]) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE n integer;
BEGIN
  WITH RECURSIVE up AS (
    SELECT id, parent_id FROM public.ot_tasks WHERE id = ANY (p_tasks)
    UNION
    SELECT t.id, t.parent_id FROM public.ot_tasks t JOIN up ON t.id = up.parent_id
  ),
  fam AS (
    SELECT id FROM up
    UNION
    SELECT id FROM public.ot_task_family_down(p_tasks) id
  ),
  upd AS (
    UPDATE public.ot_tasks t SET archived_at = NULL, archived_by = NULL
    FROM fam
    JOIN public.ot_lists l ON true
    WHERE t.id = fam.id AND l.id = t.list_id AND t.archived_at IS NOT NULL
      AND public.ot_member_can(t.workspace_id, 'tasks_delete')
      AND l.space_id = ANY (public.ot_my_space_ids())
    RETURNING t.id
  )
  SELECT count(*) INTO n FROM upd;
  RETURN COALESCE(n, 0);
END $$;

CREATE OR REPLACE FUNCTION public.ot_delete_archived_tasks(p_tasks uuid[]) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE n integer;
BEGIN
  WITH del AS (
    DELETE FROM public.ot_tasks t
    USING public.ot_lists l
    WHERE t.id = ANY (p_tasks) AND l.id = t.list_id AND t.archived_at IS NOT NULL
      AND public.ot_member_can(t.workspace_id, 'tasks_delete')
      AND l.space_id = ANY (public.ot_my_space_ids())
    RETURNING t.id
  )
  SELECT count(*) INTO n FROM del;
  RETURN COALESCE(n, 0);
END $$;
