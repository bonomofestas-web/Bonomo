-- ==============================================================================
-- F5 SYSTEM • OPENTASK (módulo de tarefas e planejamento do Marketing)
-- Data: 2026-12-01
--
-- Porte das 24 migrações do OpenTask (projeto f5-tasks) para o banco do F5, com:
-- 1) Prefixo ot_ em tabelas, tipos, funções e índices (o F5 já tem notifications e task_*).
-- 2) Identidade = public.collaborators (não há profiles nem workspace_members próprios):
--    ot_uid() = f5_current_collaborator_id(); ot_profiles e ot_workspace_members são VIEWS sobre collaborators,
--    sempre escopadas pelo Master do usuário logado (f5_current_master_id()).
-- 3) Um workspace por Master (ot_workspaces.master_id UNIQUE), criado no primeiro acesso por ot_ensure_workspace().
-- 4) Acesso: setor Marketing (member) e gestão (master/dev = owner; admin/diretoria/gerência = admin).
--    Espelha canUseOpenTask() em src/utils/accessPermissions.ts.
-- 5) Notificações: NÃO há tabela própria. ot_notifications é uma VIEW vazia com gatilho INSTEAD OF INSERT
--    que grava na central do F5 (public.notifications, type 'opentask'). Uma única central para o time.
-- 6) Sem convites, cadastro ou onboarding (equipe e login são do F5). Sem Supabase Storage (anexos = Google Drive).
-- Idempotente: tabelas IF NOT EXISTS, funções/gatilhos OR REPLACE, políticas recriadas.
-- ==============================================================================

-- Políticas das tabelas ot_* são recriadas a cada execução (permite reaplicar a migração)
DO $$
DECLARE r record;
BEGIN
  FOR r IN SELECT policyname, tablename FROM pg_policies WHERE schemaname = 'public' AND tablename LIKE 'ot\_%' LOOP
    EXECUTE format('DROP POLICY %I ON public.%I', r.policyname, r.tablename);
  END LOOP;
END $$;

DO $$ BEGIN CREATE TYPE public.ot_member_role AS ENUM ('owner', 'admin', 'member', 'guest'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;

/* ───────────── Identidade e papel do colaborador ───────────── */
CREATE OR REPLACE FUNCTION public.ot_uid() RETURNS uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT public.f5_current_collaborator_id()
$$;

-- Papel no OpenTask de um colaborador (NULL = sem acesso)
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
    WHEN COALESCE(c.sectors, '{}') && ARRAY['marketing', 'marketing_tecnologia']
      OR COALESCE(c.department, '') IN ('marketing', 'marketing_tecnologia')
      OR COALESCE(c.permissions, '[]'::jsonb) ?| ARRAY['sector:marketing', 'sector:marketing_tecnologia']
      THEN 'member'::public.ot_member_role
    ELSE NULL
  END
  FROM (SELECT 1) one
  LEFT JOIN public.collaborators c ON c.id = p_collab
$$;

/* ───────────── Workspace (1 por Master) ───────────── */
CREATE TABLE IF NOT EXISTS public.ot_workspaces (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  master_id uuid NOT NULL UNIQUE REFERENCES public.collaborators (id) ON DELETE CASCADE,
  name text NOT NULL DEFAULT 'Marketing' CHECK (char_length(name) BETWEEN 1 AND 80),
  created_by uuid REFERENCES public.collaborators (id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.ot_workspaces ENABLE ROW LEVEL SECURITY;

-- Workspace do usuário logado (NULL se não tem acesso ao OpenTask)
CREATE OR REPLACE FUNCTION public.ot_my_workspace_id() RETURNS uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT w.id FROM public.ot_workspaces w
  WHERE w.master_id = public.f5_current_master_id()
    AND public.ot_collab_role(public.f5_current_collaborator_id()) IS NOT NULL
  LIMIT 1
$$;

CREATE OR REPLACE FUNCTION public.ot_my_role() RETURNS public.ot_member_role
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT public.ot_collab_role(public.f5_current_collaborator_id())
$$;

-- Funções usadas pelas políticas (SQL simples, sem SET: o Postgres as incorpora na consulta e
-- avalia o workspace/papel uma vez por consulta, não por linha)
CREATE OR REPLACE FUNCTION public.ot_is_member(ws uuid) RETURNS boolean
LANGUAGE sql STABLE AS $$
  SELECT ws IS NOT NULL AND ws = (SELECT public.ot_my_workspace_id())
$$;

CREATE OR REPLACE FUNCTION public.ot_has_role(ws uuid, roles public.ot_member_role[]) RETURNS boolean
LANGUAGE sql STABLE AS $$
  SELECT ws IS NOT NULL AND ws = (SELECT public.ot_my_workspace_id()) AND (SELECT public.ot_my_role()) = ANY (roles)
$$;

/* ───────────── Pessoas (views sobre collaborators, escopadas pelo Master) ───────────── */
-- Perfis: todos os colaboradores do Master (nomes no histórico continuam aparecendo mesmo sem acesso atual)
CREATE OR REPLACE VIEW public.ot_profiles AS
  SELECT c.id,
         COALESCE(NULLIF(trim(c.name), ''), split_part(c.email, '@', 1), 'Sem nome') AS name,
         c.email,
         c.avatar_url,
         c.created_at
  FROM public.collaborators c
  WHERE COALESCE(c.master_id, c.id) = public.f5_current_master_id();

-- Membros: colaboradores do Master com acesso ao OpenTask
CREATE OR REPLACE VIEW public.ot_workspace_members AS
  SELECT w.id AS workspace_id,
         c.id AS user_id,
         public.ot_collab_role(c.id) AS role,
         COALESCE(c.created_at, w.created_at) AS created_at
  FROM public.ot_workspaces w
  JOIN public.collaborators c ON COALESCE(c.master_id, c.id) = w.master_id
  WHERE w.master_id = public.f5_current_master_id()
    AND public.ot_collab_role(c.id) IS NOT NULL;

REVOKE ALL ON public.ot_profiles FROM anon;
REVOKE ALL ON public.ot_workspace_members FROM anon;
GRANT SELECT ON public.ot_profiles TO authenticated;
GRANT SELECT ON public.ot_workspace_members TO authenticated;

CREATE OR REPLACE FUNCTION public.ot_shares_workspace(other uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM public.ot_workspace_members m WHERE m.user_id = other)
$$;

DROP POLICY IF EXISTS ot_workspaces_select ON public.ot_workspaces;
CREATE POLICY ot_workspaces_select ON public.ot_workspaces FOR SELECT TO authenticated
  USING (public.ot_is_member(id));
DROP POLICY IF EXISTS ot_workspaces_update ON public.ot_workspaces;
CREATE POLICY ot_workspaces_update ON public.ot_workspaces FOR UPDATE TO authenticated
  USING (public.ot_has_role(id, ARRAY['owner', 'admin']::public.ot_member_role[]))
  WITH CHECK (public.ot_has_role(id, ARRAY['owner', 'admin']::public.ot_member_role[]));

-- Cria (uma vez) e devolve o workspace do Master do usuário logado
CREATE OR REPLACE FUNCTION public.ot_ensure_workspace() RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  me uuid := public.f5_current_collaborator_id();
  m uuid := public.f5_current_master_id();
  ws uuid;
BEGIN
  IF me IS NULL OR m IS NULL THEN
    RAISE EXCEPTION 'Não autenticado' USING errcode = '28000';
  END IF;
  IF public.ot_collab_role(me) IS NULL THEN
    RAISE EXCEPTION 'Sem acesso ao OpenTask' USING errcode = '42501';
  END IF;
  INSERT INTO public.ot_workspaces (master_id, created_by) VALUES (m, me)
  ON CONFLICT (master_id) DO NOTHING;
  SELECT id INTO ws FROM public.ot_workspaces WHERE master_id = m;
  RETURN ws;
END $$;
REVOKE ALL ON FUNCTION public.ot_ensure_workspace() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.ot_ensure_workspace() TO authenticated;
GRANT EXECUTE ON FUNCTION public.ot_uid() TO authenticated;
GRANT EXECUTE ON FUNCTION public.ot_my_role() TO authenticated;
GRANT EXECUTE ON FUNCTION public.ot_my_workspace_id() TO authenticated;

/* ───────────── Notificações: view de compatibilidade (a gravação vai para a central do F5) ───────────── */
CREATE OR REPLACE VIEW public.ot_notifications AS
  SELECT NULL::uuid AS id, NULL::uuid AS workspace_id, NULL::uuid AS user_id, NULL::uuid AS actor_id,
         NULL::text AS type, NULL::uuid AS task_id, NULL::uuid AS comment_id, '{}'::jsonb AS payload,
         NULL::timestamptz AS read_at, NULL::timestamptz AS created_at
  WHERE false;
REVOKE ALL ON public.ot_notifications FROM anon;
GRANT INSERT ON public.ot_notifications TO authenticated;

-- ═════════════ 20261122100200_hierarchy.sql ═════════════
-- OpenTask · hierarquia: Espaço → Pasta (opcional) → Lista, e status por lista

do $$ begin create type public.ot_list_kind as enum ('normal', 'perpetua', 'sazonal'); exception when duplicate_object then null; end $$;
do $$ begin create type public.ot_status_category as enum ('todo', 'doing', 'done'); exception when duplicate_object then null; end $$;

create or replace function public.ot_can_edit(ws uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select public.ot_has_role(ws, array['owner', 'admin', 'member']::public.ot_member_role[])
$$;

/* ───────────── Tabelas ───────────── */
create table if not exists public.ot_spaces (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.ot_workspaces (id) on delete cascade,
  name text not null check (char_length(trim(name)) between 1 and 80),
  color text not null default 'indigo',
  position double precision not null default 0,
  archived_at timestamptz,
  created_by uuid references public.collaborators (id) on delete set null default public.ot_uid(),
  created_at timestamptz not null default now()
);
create index if not exists ot_spaces_workspace_idx on public.ot_spaces (workspace_id, position);

create table if not exists public.ot_folders (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.ot_workspaces (id) on delete cascade,
  space_id uuid not null references public.ot_spaces (id) on delete cascade,
  name text not null check (char_length(trim(name)) between 1 and 80),
  position double precision not null default 0,
  archived_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists ot_folders_space_idx on public.ot_folders (space_id, position);

create table if not exists public.ot_lists (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.ot_workspaces (id) on delete cascade,
  space_id uuid not null references public.ot_spaces (id) on delete cascade,
  folder_id uuid references public.ot_folders (id) on delete cascade,
  name text not null check (char_length(trim(name)) between 1 and 80),
  kind public.ot_list_kind not null default 'normal',
  starts_on date,
  ends_on date,
  position double precision not null default 0,
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  check (starts_on is null or ends_on is null or ends_on >= starts_on)
);
create index if not exists ot_lists_space_idx on public.ot_lists (space_id, position);
create index if not exists ot_lists_folder_idx on public.ot_lists (folder_id, position);

create table if not exists public.ot_statuses (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.ot_workspaces (id) on delete cascade,
  list_id uuid not null references public.ot_lists (id) on delete cascade,
  name text not null check (char_length(trim(name)) between 1 and 40),
  color text not null default '#8a8a99',
  category public.ot_status_category not null default 'todo',
  position double precision not null default 0,
  created_at timestamptz not null default now()
);
create index if not exists ot_statuses_list_idx on public.ot_statuses (list_id, position);

/* ───────────── Gatilhos: consistência e proteção contra spoof ───────────── */
-- workspace_id e space_id vêm SEMPRE do pai, nunca do cliente.
create or replace function public.ot_folders_inherit() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  select s.workspace_id into new.workspace_id from public.ot_spaces s where s.id = new.space_id;
  if new.workspace_id is null then raise exception 'Espaço inexistente'; end if;
  return new;
end $$;
create or replace trigger folders_inherit_trg before insert or update of space_id on public.ot_folders
  for each row execute function public.ot_folders_inherit();

create or replace function public.ot_lists_inherit() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.folder_id is not null then
    select f.space_id, f.workspace_id into new.space_id, new.workspace_id from public.ot_folders f where f.id = new.folder_id;
  else
    select s.workspace_id into new.workspace_id from public.ot_spaces s where s.id = new.space_id;
  end if;
  if new.workspace_id is null then raise exception 'Espaço ou pasta inexistente'; end if;
  return new;
end $$;
create or replace trigger lists_inherit_trg before insert or update of space_id, folder_id on public.ot_lists
  for each row execute function public.ot_lists_inherit();

create or replace function public.ot_statuses_inherit() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  select l.workspace_id into new.workspace_id from public.ot_lists l where l.id = new.list_id;
  if new.workspace_id is null then raise exception 'Lista inexistente'; end if;
  return new;
end $$;
create or replace trigger statuses_inherit_trg before insert or update of list_id on public.ot_statuses
  for each row execute function public.ot_statuses_inherit();

-- ao mover uma pasta de espaço, as listas dela vão junto
create or replace function public.ot_folders_cascade_space() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.space_id <> old.space_id then
    update public.ot_lists set space_id = new.space_id where folder_id = new.id;
  end if;
  return new;
end $$;
create or replace trigger folders_cascade_space_trg after update of space_id on public.ot_folders
  for each row execute function public.ot_folders_cascade_space();

-- status padrão para toda lista nova
create or replace function public.ot_lists_default_statuses() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.ot_statuses (list_id, name, color, category, position) values
    (new.id, 'A fazer', '#8a8a99', 'todo', 1000),
    (new.id, 'Em andamento', '#3b82f6', 'doing', 2000),
    (new.id, 'Em revisão', '#d98a0b', 'doing', 3000),
    (new.id, 'Concluído', '#2a9d63', 'done', 4000);
  return new;
end $$;
create or replace trigger lists_default_statuses_trg after insert on public.ot_lists
  for each row execute function public.ot_lists_default_statuses();

/* ───────────── RLS ───────────── */
alter table public.ot_spaces enable row level security;
alter table public.ot_folders enable row level security;
alter table public.ot_lists enable row level security;
alter table public.ot_statuses enable row level security;

-- leitura: qualquer membro (inclui convidado). escrita: owner/admin/member. exclusão definitiva: owner/admin.
do $$
declare t text;
begin
  foreach t in array array['ot_spaces', 'ot_folders', 'ot_lists', 'ot_statuses'] loop
    execute format('create policy %I on public.%I for select to authenticated using (public.ot_is_member(workspace_id))', t || '_select', t);
    execute format('create policy %I on public.%I for insert to authenticated with check (public.ot_can_edit(workspace_id))', t || '_insert', t);
    execute format('create policy %I on public.%I for update to authenticated using (public.ot_can_edit(workspace_id)) with check (public.ot_can_edit(workspace_id))', t || '_update', t);
    execute format('create policy %I on public.%I for delete to authenticated using (public.ot_has_role(workspace_id, array[''owner'', ''admin'']::public.ot_member_role[]))', t || '_delete', t);
  end loop;
end $$;

/* ───────────── RPC: duplicar lista (estrutura + status) ───────────── */
create or replace function public.ot_duplicate_list(p_list uuid) returns uuid
language plpgsql security invoker set search_path = public as $$
declare
  src public.ot_lists;
  new_id uuid;
begin
  select * into src from public.ot_lists where id = p_list;
  if not found then raise exception 'Lista não encontrada'; end if;

  insert into public.ot_lists (space_id, folder_id, name, kind, starts_on, ends_on, position)
  values (src.space_id, src.folder_id, left(src.name, 70) || ' (cópia)', src.kind, src.starts_on, src.ends_on, src.position + 0.5)
  returning id into new_id;

  -- troca os status padrão pelos da lista original
  delete from public.ot_statuses where list_id = new_id;
  insert into public.ot_statuses (list_id, name, color, category, position)
  select new_id, name, color, category, position from public.ot_statuses where list_id = p_list;

  return new_id;
end $$;
grant execute on function public.ot_duplicate_list(uuid) to authenticated;

-- ═════════════ 20261122100300_tasks.sql ═════════════
-- OpenTask · tarefas, responsáveis e tags

do $$ begin create type public.ot_task_priority as enum ('urgent', 'high', 'normal', 'low', 'none'); exception when duplicate_object then null; end $$;

/* ───────────── Tags (por workspace) ───────────── */
create table if not exists public.ot_tags (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.ot_workspaces (id) on delete cascade,
  name text not null check (char_length(trim(name)) between 1 and 40),
  color text not null default 'indigo',
  created_at timestamptz not null default now()
);
create unique index if not exists ot_tags_workspace_name_idx on public.ot_tags (workspace_id, lower(name));

/* ───────────── Tarefas ───────────── */
create table if not exists public.ot_tasks (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.ot_workspaces (id) on delete cascade,
  list_id uuid not null references public.ot_lists (id) on delete cascade,
  parent_id uuid references public.ot_tasks (id) on delete cascade,
  title text not null check (char_length(trim(title)) between 1 and 300),
  description text not null default '',
  status_id uuid references public.ot_statuses (id) on delete restrict,
  priority public.ot_task_priority not null default 'none',
  start_at timestamptz,
  due_at timestamptz,
  all_day boolean not null default true,
  estimate_minutes integer check (estimate_minutes is null or estimate_minutes >= 0),
  position double precision not null default 0,
  completed_at timestamptz,
  recurrence text check (recurrence in ('daily', 'weekly', 'monthly')),
  created_by uuid references public.collaborators (id) on delete set null default public.ot_uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (start_at is null or due_at is null or due_at >= start_at)
);
create index if not exists ot_tasks_list_idx on public.ot_tasks (list_id, status_id, position);
create index if not exists ot_tasks_parent_idx on public.ot_tasks (parent_id) where parent_id is not null;
create index if not exists ot_tasks_due_idx on public.ot_tasks (workspace_id, due_at) where due_at is not null;
create index if not exists ot_tasks_start_idx on public.ot_tasks (workspace_id, start_at) where start_at is not null;

create table if not exists public.ot_task_assignees (
  task_id uuid not null references public.ot_tasks (id) on delete cascade,
  user_id uuid not null references public.collaborators (id) on delete cascade,
  workspace_id uuid not null references public.ot_workspaces (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (task_id, user_id)
);
create index if not exists ot_task_assignees_user_idx on public.ot_task_assignees (user_id, workspace_id);

create table if not exists public.ot_task_tags (
  task_id uuid not null references public.ot_tasks (id) on delete cascade,
  tag_id uuid not null references public.ot_tags (id) on delete cascade,
  workspace_id uuid not null references public.ot_workspaces (id) on delete cascade,
  primary key (task_id, tag_id)
);
create index if not exists ot_task_tags_tag_idx on public.ot_task_tags (tag_id);

/* ───────────── Gatilhos ───────────── */
-- Antes de inserir/mover: workspace e lista vêm do pai; status padrão = primeiro status da lista.
create or replace function public.ot_tasks_before_write() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  cat public.ot_status_category;
  st_list uuid;
begin
  if new.parent_id is not null then
    select t.list_id into new.list_id from public.ot_tasks t where t.id = new.parent_id;
    if new.list_id is null then raise exception 'Tarefa pai inexistente'; end if;
  end if;

  select l.workspace_id into new.workspace_id from public.ot_lists l where l.id = new.list_id;
  if new.workspace_id is null then raise exception 'Lista inexistente'; end if;

  if new.status_id is not null then
    select s.list_id into st_list from public.ot_statuses s where s.id = new.status_id;
  end if;
  -- status ausente ou de outra lista (tarefa movida): usa o primeiro status "A fazer" da lista
  if new.status_id is null or st_list is distinct from new.list_id then
    select s.id into new.status_id from public.ot_statuses s
      where s.list_id = new.list_id order by (s.category = 'todo') desc, s.position limit 1;
  end if;

  select s.category into cat from public.ot_statuses s where s.id = new.status_id;
  if tg_op = 'INSERT' then
    new.completed_at := case when cat = 'done' then now() else null end;
  else
    new.updated_at := now();
    if new.status_id is distinct from old.status_id then
      new.completed_at := case when cat = 'done' then now() else null end;
    end if;
  end if;
  return new;
end $$;
create or replace trigger tasks_before_write_trg before insert or update on public.ot_tasks
  for each row execute function public.ot_tasks_before_write();

-- subtarefas acompanham a lista da tarefa pai quando ela é movida
create or replace function public.ot_tasks_after_move() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.list_id is distinct from old.list_id then
    update public.ot_tasks set list_id = new.list_id where parent_id = new.id;
  end if;
  return new;
end $$;
create or replace trigger tasks_after_move_trg after update of list_id on public.ot_tasks
  for each row execute function public.ot_tasks_after_move();

create or replace function public.ot_task_children_inherit() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  task_ws uuid;
begin
  select t.workspace_id into task_ws from public.ot_tasks t where t.id = new.task_id;
  if task_ws is null then raise exception 'Tarefa inexistente'; end if;
  new.workspace_id := task_ws;
  if tg_table_name = 'ot_task_assignees' then
    if not exists (select 1 from public.ot_workspace_members m where m.workspace_id = task_ws and m.user_id = new.user_id) then
      raise exception 'A pessoa não faz parte do workspace';
    end if;
  elsif tg_table_name = 'ot_task_tags' then
    if not exists (select 1 from public.ot_tags g where g.id = new.tag_id and g.workspace_id = task_ws) then
      raise exception 'Tag de outro workspace';
    end if;
  end if;
  return new;
end $$;
create or replace trigger task_assignees_inherit_trg before insert or update on public.ot_task_assignees
  for each row execute function public.ot_task_children_inherit();
create or replace trigger task_tags_inherit_trg before insert or update on public.ot_task_tags
  for each row execute function public.ot_task_children_inherit();

/* ───────────── RLS ───────────── */
alter table public.ot_tags enable row level security;
alter table public.ot_tasks enable row level security;
alter table public.ot_task_assignees enable row level security;
alter table public.ot_task_tags enable row level security;

do $$
declare t text;
begin
  foreach t in array array['ot_tags', 'ot_tasks', 'ot_task_assignees', 'ot_task_tags'] loop
    execute format('create policy %I on public.%I for select to authenticated using (public.ot_is_member(workspace_id))', t || '_select', t);
    execute format('create policy %I on public.%I for insert to authenticated with check (public.ot_can_edit(workspace_id))', t || '_insert', t);
    execute format('create policy %I on public.%I for update to authenticated using (public.ot_can_edit(workspace_id)) with check (public.ot_can_edit(workspace_id))', t || '_update', t);
    execute format('create policy %I on public.%I for delete to authenticated using (public.ot_can_edit(workspace_id))', t || '_delete', t);
  end loop;
end $$;

/* ───────────── Duplicar lista agora também copia as tarefas (sem responsáveis) ───────────── */
create or replace function public.ot_duplicate_list(p_list uuid) returns uuid
language plpgsql security invoker set search_path = public as $$
declare
  src public.ot_lists;
  new_id uuid;
  status_map jsonb := '{}'::jsonb;
  st record;
  new_st uuid;
  t record;
  new_task uuid;
  task_map jsonb := '{}'::jsonb;
begin
  select * into src from public.ot_lists where id = p_list;
  if not found then raise exception 'Lista não encontrada'; end if;

  insert into public.ot_lists (space_id, folder_id, name, kind, starts_on, ends_on, position)
  values (src.space_id, src.folder_id, left(src.name, 70) || ' (cópia)', src.kind, src.starts_on, src.ends_on, src.position + 0.5)
  returning id into new_id;

  delete from public.ot_statuses where list_id = new_id;
  for st in select * from public.ot_statuses where list_id = p_list order by position loop
    insert into public.ot_statuses (list_id, name, color, category, position)
    values (new_id, st.name, st.color, st.category, st.position) returning id into new_st;
    status_map := status_map || jsonb_build_object(st.id::text, new_st::text);
  end loop;

  -- tarefas principais primeiro, depois subtarefas (profundidade por ordem de criação)
  for t in select * from public.ot_tasks where list_id = p_list order by (parent_id is not null), created_at loop
    insert into public.ot_tasks (list_id, parent_id, title, description, status_id, priority, start_at, due_at, all_day, estimate_minutes, position, recurrence)
    values (
      new_id,
      case when t.parent_id is null then null else (task_map ->> t.parent_id::text)::uuid end,
      t.title, t.description,
      (status_map ->> t.status_id::text)::uuid,
      t.priority, t.start_at, t.due_at, t.all_day, t.estimate_minutes, t.position, t.recurrence
    ) returning id into new_task;
    task_map := task_map || jsonb_build_object(t.id::text, new_task::text);
    insert into public.ot_task_tags (task_id, tag_id) select new_task, tag_id from public.ot_task_tags where task_id = t.id;
  end loop;

  return new_id;
end $$;

-- ═════════════ 20261122100400_collab.sql ═════════════
-- OpenTask · colaboração: comentários, atividade, anexos, campos personalizados e notificações

/* ───────────── Comentários ───────────── */
create table if not exists public.ot_comments (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.ot_workspaces (id) on delete cascade,
  task_id uuid not null references public.ot_tasks (id) on delete cascade,
  author_id uuid not null default public.ot_uid() references public.collaborators (id) on delete cascade,
  body text not null check (char_length(trim(body)) between 1 and 10000),
  -- pin em anexo (Etapa 10): posição em % na imagem ou segundo no vídeo
  attachment_id uuid,
  pin_x real check (pin_x is null or pin_x between 0 and 1),
  pin_y real check (pin_y is null or pin_y between 0 and 1),
  pin_time_seconds real check (pin_time_seconds is null or pin_time_seconds >= 0),
  created_at timestamptz not null default now(),
  edited_at timestamptz
);
create index if not exists ot_comments_task_idx on public.ot_comments (task_id, created_at);

/* ───────────── Anexos (arquivo ou link) ───────────── */
create table if not exists public.ot_attachments (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.ot_workspaces (id) on delete cascade,
  task_id uuid not null references public.ot_tasks (id) on delete cascade,
  kind text not null check (kind in ('file', 'link')),
  provider text check (provider in ('supabase', 'google-drive')),
  name text not null check (char_length(trim(name)) between 1 and 300),
  url text,
  storage_path text,
  external_id text,
  mime text,
  size bigint,
  thumb_url text,
  created_by uuid default public.ot_uid() references public.collaborators (id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists ot_attachments_task_idx on public.ot_attachments (task_id, created_at);
alter table public.ot_comments drop constraint if exists ot_comments_attachment_fkey;
alter table public.ot_comments add constraint ot_comments_attachment_fkey foreign key (attachment_id) references public.ot_attachments (id) on delete set null;

/* ───────────── Atividade (histórico automático) ───────────── */
create table if not exists public.ot_activity (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.ot_workspaces (id) on delete cascade,
  task_id uuid not null references public.ot_tasks (id) on delete cascade,
  actor_id uuid references public.collaborators (id) on delete set null,
  type text not null,
  payload jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists ot_activity_task_idx on public.ot_activity (task_id, created_at);

/* ───────────── Campos personalizados (seleção única) ───────────── */
create table if not exists public.ot_custom_fields (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.ot_workspaces (id) on delete cascade,
  list_id uuid not null references public.ot_lists (id) on delete cascade,
  name text not null check (char_length(trim(name)) between 1 and 40),
  -- [{ "id": "...", "name": "Reels", "color": "pink" }]
  options jsonb not null default '[]'::jsonb,
  position double precision not null default 0,
  created_at timestamptz not null default now()
);
create unique index if not exists ot_custom_fields_list_name_idx on public.ot_custom_fields (list_id, lower(name));

create table if not exists public.ot_task_field_values (
  task_id uuid not null references public.ot_tasks (id) on delete cascade,
  field_id uuid not null references public.ot_custom_fields (id) on delete cascade,
  workspace_id uuid not null references public.ot_workspaces (id) on delete cascade,
  option_id text not null,
  primary key (task_id, field_id)
);

-- [F5] removido: tabela notifications própria (usa a central do F5)

/* ───────────── workspace_id herdado do pai ───────────── */
create or replace function public.ot_collab_inherit() returns trigger
language plpgsql security definer set search_path = public as $$
declare ws uuid;
begin
  if tg_table_name = 'ot_custom_fields' then
    select l.workspace_id into ws from public.ot_lists l where l.id = new.list_id;
  else
    select t.workspace_id into ws from public.ot_tasks t where t.id = new.task_id;
  end if;
  if ws is null then raise exception 'Pai inexistente'; end if;
  new.workspace_id := ws;
  return new;
end $$;

create or replace trigger comments_inherit_trg before insert on public.ot_comments for each row execute function public.ot_collab_inherit();
create or replace trigger attachments_inherit_trg before insert on public.ot_attachments for each row execute function public.ot_collab_inherit();
create or replace trigger custom_fields_inherit_trg before insert on public.ot_custom_fields for each row execute function public.ot_collab_inherit();
create or replace trigger task_field_values_inherit_trg before insert or update on public.ot_task_field_values for each row execute function public.ot_collab_inherit();

/* ───────────── Atividade automática ───────────── */
create or replace function public.ot_log_activity(p_task uuid, p_ws uuid, p_type text, p_payload jsonb) returns void
language sql security definer set search_path = public as $$
  insert into public.ot_activity (workspace_id, task_id, actor_id, type, payload)
  values (p_ws, p_task, public.ot_uid(), p_type, p_payload)
$$;

create or replace function public.ot_tasks_activity() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    perform public.ot_log_activity(new.id, new.workspace_id, 'created', jsonb_build_object('title', new.title));
    return new;
  end if;
  if new.title is distinct from old.title then
    perform public.ot_log_activity(new.id, new.workspace_id, 'title', jsonb_build_object('from', old.title, 'to', new.title));
  end if;
  if new.status_id is distinct from old.status_id then
    perform public.ot_log_activity(new.id, new.workspace_id, 'status', jsonb_build_object('from', old.status_id, 'to', new.status_id));
  end if;
  if new.priority is distinct from old.priority then
    perform public.ot_log_activity(new.id, new.workspace_id, 'priority', jsonb_build_object('from', old.priority, 'to', new.priority));
  end if;
  if new.due_at is distinct from old.due_at then
    perform public.ot_log_activity(new.id, new.workspace_id, 'due', jsonb_build_object('from', old.due_at, 'to', new.due_at));
  end if;
  if new.start_at is distinct from old.start_at then
    perform public.ot_log_activity(new.id, new.workspace_id, 'start', jsonb_build_object('from', old.start_at, 'to', new.start_at));
  end if;
  if new.list_id is distinct from old.list_id then
    perform public.ot_log_activity(new.id, new.workspace_id, 'moved', jsonb_build_object('from', old.list_id, 'to', new.list_id));
  end if;
  return new;
end $$;
create or replace trigger tasks_activity_trg after insert or update on public.ot_tasks for each row execute function public.ot_tasks_activity();

create or replace function public.ot_assignees_activity() returns trigger
language plpgsql security definer set search_path = public as $$
declare ws uuid; tid uuid;
begin
  if tg_op = 'INSERT' then
    perform public.ot_log_activity(new.task_id, new.workspace_id, 'assigned', jsonb_build_object('user_id', new.user_id));
    -- avisa quem foi atribuído (menos a própria pessoa)
    if new.user_id is distinct from public.ot_uid() then
      insert into public.ot_notifications (workspace_id, user_id, actor_id, type, task_id)
      values (new.workspace_id, new.user_id, public.ot_uid(), 'assigned', new.task_id);
    end if;
    return new;
  else
    -- na exclusão em cascata da tarefa, a tarefa já não existe: não registra
    select t.workspace_id, t.id into ws, tid from public.ot_tasks t where t.id = old.task_id;
    if tid is not null then
      perform public.ot_log_activity(old.task_id, ws, 'unassigned', jsonb_build_object('user_id', old.user_id));
    end if;
    return old;
  end if;
end $$;
create or replace trigger assignees_activity_ins after insert on public.ot_task_assignees for each row execute function public.ot_assignees_activity();
create or replace trigger assignees_activity_del after delete on public.ot_task_assignees for each row execute function public.ot_assignees_activity();

create or replace function public.ot_tags_activity() returns trigger
language plpgsql security definer set search_path = public as $$
declare ws uuid; tid uuid;
begin
  if tg_op = 'INSERT' then
    perform public.ot_log_activity(new.task_id, new.workspace_id, 'tag_added', jsonb_build_object('tag_id', new.tag_id));
    return new;
  end if;
  select t.workspace_id, t.id into ws, tid from public.ot_tasks t where t.id = old.task_id;
  if tid is not null then
    perform public.ot_log_activity(old.task_id, ws, 'tag_removed', jsonb_build_object('tag_id', old.tag_id));
  end if;
  return old;
end $$;
create or replace trigger tags_activity_ins after insert on public.ot_task_tags for each row execute function public.ot_tags_activity();
create or replace trigger tags_activity_del after delete on public.ot_task_tags for each row execute function public.ot_tags_activity();

/* ───────────── Notificar responsáveis quando o prazo muda ───────────── */
create or replace function public.ot_notify_due_change() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.due_at is distinct from old.due_at then
    insert into public.ot_notifications (workspace_id, user_id, actor_id, type, task_id, payload)
    select new.workspace_id, a.user_id, public.ot_uid(), 'due_changed', new.id, jsonb_build_object('from', old.due_at, 'to', new.due_at)
    from public.ot_task_assignees a
    where a.task_id = new.id and a.user_id is distinct from public.ot_uid();
  end if;
  return new;
end $$;
create or replace trigger tasks_notify_due_trg after update of due_at on public.ot_tasks for each row execute function public.ot_notify_due_change();

/* ───────────── RLS ───────────── */
alter table public.ot_comments enable row level security;
alter table public.ot_attachments enable row level security;
alter table public.ot_activity enable row level security;
alter table public.ot_custom_fields enable row level security;
alter table public.ot_task_field_values enable row level security;
-- [F5] removido: RLS de notifications

-- leitura: membros do workspace
create policy ot_comments_select on public.ot_comments for select to authenticated using (public.ot_is_member(workspace_id));
create policy ot_attachments_select on public.ot_attachments for select to authenticated using (public.ot_is_member(workspace_id));
create policy ot_activity_select on public.ot_activity for select to authenticated using (public.ot_is_member(workspace_id));
create policy ot_custom_fields_select on public.ot_custom_fields for select to authenticated using (public.ot_is_member(workspace_id));
create policy ot_task_field_values_select on public.ot_task_field_values for select to authenticated using (public.ot_is_member(workspace_id));

-- comentários: convidados também comentam; só o autor edita/apaga (admins podem apagar)
create policy ot_comments_insert on public.ot_comments for insert to authenticated
  with check (public.ot_is_member(workspace_id) and author_id = public.ot_uid());
create policy ot_comments_update on public.ot_comments for update to authenticated
  using (author_id = public.ot_uid()) with check (author_id = public.ot_uid());
create policy ot_comments_delete on public.ot_comments for delete to authenticated
  using (author_id = public.ot_uid() or public.ot_has_role(workspace_id, array['owner', 'admin']::public.ot_member_role[]));

-- anexos e campos: quem edita
create policy ot_attachments_insert on public.ot_attachments for insert to authenticated with check (public.ot_can_edit(workspace_id));
create policy ot_attachments_update on public.ot_attachments for update to authenticated using (public.ot_can_edit(workspace_id)) with check (public.ot_can_edit(workspace_id));
create policy ot_attachments_delete on public.ot_attachments for delete to authenticated using (public.ot_can_edit(workspace_id));
create policy ot_custom_fields_write on public.ot_custom_fields for all to authenticated using (public.ot_can_edit(workspace_id)) with check (public.ot_can_edit(workspace_id));
create policy ot_task_field_values_write on public.ot_task_field_values for all to authenticated using (public.ot_can_edit(workspace_id)) with check (public.ot_can_edit(workspace_id));

-- atividade: só gravada pelos gatilhos (sem política de escrita para clientes)

-- [F5] removido: políticas de notifications

/* ───────────── Tempo real ───────────── */
-- [F5] removido: publicação (feita no fim)

-- ═════════════ 20261122100500_default_field.sql ═════════════
-- Toda lista tem o campo "Classificação" (seleção única, opções editáveis pelo time).

create or replace function public.ot_lists_default_field() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.ot_custom_fields (list_id, name, options, position)
  values (new.id, 'Classificação', '[]'::jsonb, 1000)
  on conflict do nothing;
  return new;
end $$;
create or replace trigger lists_default_field_trg after insert on public.ot_lists
  for each row execute function public.ot_lists_default_field();

-- listas que já existiam
insert into public.ot_custom_fields (workspace_id, list_id, name, options, position)
select l.workspace_id, l.id, 'Classificação', '[]'::jsonb, 1000
from public.ot_lists l
where not exists (select 1 from public.ot_custom_fields f where f.list_id = l.id);

-- duplicar lista: também copia as opções do campo e os valores nas tarefas
create or replace function public.ot_duplicate_list(p_list uuid) returns uuid
language plpgsql security invoker set search_path = public as $$
declare
  src public.ot_lists;
  new_id uuid;
  status_map jsonb := '{}'::jsonb;
  st record;
  new_st uuid;
  t record;
  new_task uuid;
  task_map jsonb := '{}'::jsonb;
  src_field public.ot_custom_fields;
  new_field uuid;
begin
  select * into src from public.ot_lists where id = p_list;
  if not found then raise exception 'Lista não encontrada'; end if;

  insert into public.ot_lists (space_id, folder_id, name, kind, starts_on, ends_on, position)
  values (src.space_id, src.folder_id, left(src.name, 70) || ' (cópia)', src.kind, src.starts_on, src.ends_on, src.position + 0.5)
  returning id into new_id;

  delete from public.ot_statuses where list_id = new_id;
  for st in select * from public.ot_statuses where list_id = p_list order by position loop
    insert into public.ot_statuses (list_id, name, color, category, position)
    values (new_id, st.name, st.color, st.category, st.position) returning id into new_st;
    status_map := status_map || jsonb_build_object(st.id::text, new_st::text);
  end loop;

  -- campo "Classificação": o gatilho criou um novo; copia as opções do original
  select * into src_field from public.ot_custom_fields where list_id = p_list order by position limit 1;
  select id into new_field from public.ot_custom_fields where list_id = new_id order by position limit 1;
  if src_field.id is not null and new_field is not null then
    update public.ot_custom_fields set options = src_field.options where id = new_field;
  end if;

  for t in select * from public.ot_tasks where list_id = p_list order by (parent_id is not null), created_at loop
    insert into public.ot_tasks (list_id, parent_id, title, description, status_id, priority, start_at, due_at, all_day, estimate_minutes, position, recurrence)
    values (
      new_id,
      case when t.parent_id is null then null else (task_map ->> t.parent_id::text)::uuid end,
      t.title, t.description,
      (status_map ->> t.status_id::text)::uuid,
      t.priority, t.start_at, t.due_at, t.all_day, t.estimate_minutes, t.position, t.recurrence
    ) returning id into new_task;
    task_map := task_map || jsonb_build_object(t.id::text, new_task::text);
    insert into public.ot_task_tags (task_id, tag_id) select new_task, tag_id from public.ot_task_tags where task_id = t.id;
    if new_field is not null and src_field.id is not null then
      insert into public.ot_task_field_values (task_id, field_id, option_id)
      select new_task, new_field, v.option_id from public.ot_task_field_values v where v.task_id = t.id and v.field_id = src_field.id;
    end if;
  end loop;

  return new_id;
end $$;

-- ═════════════ 20261122100600_dependencies.sql ═════════════
-- OpenTask · dependências entre tarefas (Fim → Início) e reagendamento em lote

create table if not exists public.ot_task_dependencies (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.ot_workspaces (id) on delete cascade,
  predecessor_id uuid not null references public.ot_tasks (id) on delete cascade,
  successor_id uuid not null references public.ot_tasks (id) on delete cascade,
  type text not null default 'FS' check (type = 'FS'),
  lag_days integer not null default 0 check (lag_days between -365 and 365),
  created_by uuid default public.ot_uid() references public.collaborators (id) on delete set null,
  created_at timestamptz not null default now(),
  check (predecessor_id <> successor_id),
  unique (predecessor_id, successor_id)
);
create index if not exists ot_task_dependencies_pred_idx on public.ot_task_dependencies (predecessor_id);
create index if not exists ot_task_dependencies_succ_idx on public.ot_task_dependencies (successor_id);

-- workspace vem da tarefa predecessora; as duas tarefas precisam ser do mesmo workspace; sem ciclos
create or replace function public.ot_task_dependencies_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  ws_p uuid;
  ws_s uuid;
begin
  select workspace_id into ws_p from public.ot_tasks where id = new.predecessor_id;
  select workspace_id into ws_s from public.ot_tasks where id = new.successor_id;
  if ws_p is null or ws_s is null then raise exception 'Tarefa inexistente'; end if;
  if ws_p <> ws_s then raise exception 'As tarefas precisam ser do mesmo workspace'; end if;
  new.workspace_id := ws_p;

  -- ciclo: já existe caminho do sucessor até o predecessor?
  if exists (
    with recursive downstream(id) as (
      select d.successor_id from public.ot_task_dependencies d where d.predecessor_id = new.successor_id
      union
      select d.successor_id from public.ot_task_dependencies d join downstream x on d.predecessor_id = x.id
    )
    select 1 from downstream where id = new.predecessor_id
  ) then
    raise exception 'Dependência circular' using errcode = 'P0004';
  end if;
  return new;
end $$;
create or replace trigger task_dependencies_guard_trg before insert or update on public.ot_task_dependencies
  for each row execute function public.ot_task_dependencies_guard();

alter table public.ot_task_dependencies enable row level security;
create policy ot_task_dependencies_select on public.ot_task_dependencies for select to authenticated using (public.ot_is_member(workspace_id));
create policy ot_task_dependencies_insert on public.ot_task_dependencies for insert to authenticated with check (public.ot_can_edit(workspace_id));
create policy ot_task_dependencies_update on public.ot_task_dependencies for update to authenticated using (public.ot_can_edit(workspace_id)) with check (public.ot_can_edit(workspace_id));
create policy ot_task_dependencies_delete on public.ot_task_dependencies for delete to authenticated using (public.ot_can_edit(workspace_id));

/* ───────────── Reagendar várias tarefas de uma vez (transação única) ───────────── */
-- p_updates: [{ "id": "...", "start_at": "...|null", "due_at": "...|null" }]
create or replace function public.ot_apply_task_dates(p_updates jsonb) returns integer
language plpgsql security invoker set search_path = public as $$
declare
  r record;
  n integer := 0;
  affected integer;
begin
  for r in
    select * from jsonb_to_recordset(p_updates) as x(id uuid, start_at timestamptz, due_at timestamptz)
  loop
    update public.ot_tasks set start_at = r.start_at, due_at = r.due_at where id = r.id;
    get diagnostics affected = row_count;
    n := n + affected;
  end loop;
  return n;
end $$;
grant execute on function public.ot_apply_task_dates(jsonb) to authenticated;

/* ───────────── Tempo real para tarefas e dependências ───────────── */
-- [F5] publicação feita no fim

-- ═════════════ 20261122100700_dependencies_errcode.sql ═════════════
-- O código P0004 é "assert_failure" (não capturável por EXCEPTION WHEN OTHERS). Usa o código padrão de erro lançado.
create or replace function public.ot_task_dependencies_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  ws_p uuid;
  ws_s uuid;
begin
  select workspace_id into ws_p from public.ot_tasks where id = new.predecessor_id;
  select workspace_id into ws_s from public.ot_tasks where id = new.successor_id;
  if ws_p is null or ws_s is null then raise exception 'Tarefa inexistente'; end if;
  if ws_p <> ws_s then raise exception 'As tarefas precisam ser do mesmo workspace'; end if;
  new.workspace_id := ws_p;

  if exists (
    with recursive downstream(id) as (
      select d.successor_id from public.ot_task_dependencies d where d.predecessor_id = new.successor_id
      union
      select d.successor_id from public.ot_task_dependencies d join downstream x on d.predecessor_id = x.id
    )
    select 1 from downstream where id = new.predecessor_id
  ) then
    raise exception 'Dependência circular';
  end if;
  return new;
end $$;

-- ═════════════ 20261122100800_workspace_stats.sql ═════════════
-- Indicadores do painel inicial do workspace, calculados no banco (respeitam as regras de acesso).
-- p_today: início do dia local; p_now: agora; p_date: data local de hoje.
create or replace function public.ot_workspace_stats(p_ws uuid, p_today timestamptz, p_now timestamptz, p_date date) returns jsonb
language sql stable security invoker set search_path = public as $$
with flags as (
  select
    tk.id, tk.list_id, tk.title, tk.due_at, tk.all_day, tk.completed_at, tk.priority,
    s.category, l.name as list_name,
    (tk.completed_at is null and tk.due_at is not null
      and (case when tk.all_day then tk.due_at < p_today else tk.due_at < p_now end)) as is_overdue
  from public.ot_tasks tk
  join public.ot_statuses s on s.id = tk.status_id
  join public.ot_lists l on l.id = tk.list_id and l.archived_at is null
  where tk.workspace_id = p_ws and tk.parent_id is null
)
select jsonb_build_object(
  'total', (select count(*) from flags),
  'byCategory', (select coalesce(jsonb_object_agg(category, n), '{}'::jsonb) from (select category, count(*) as n from flags group by category) x),
  'overdue', (select count(*) from flags where is_overdue),
  'dueNext7', (select count(*) from flags where completed_at is null and due_at >= p_today and due_at < p_today + interval '7 days'),
  'doneLast7', (select count(*) from flags where completed_at >= p_today - interval '7 days'),
  'unassigned', (select count(*) from flags f where f.completed_at is null and not exists (select 1 from public.ot_task_assignees a where a.task_id = f.id)),
  'workload', (
    select coalesce(jsonb_agg(w order by w.open desc, w.user_id), '[]'::jsonb) from (
      select a.user_id,
             count(*) filter (where f.completed_at is null) as open,
             count(*) filter (where f.is_overdue) as overdue
      from public.ot_task_assignees a join flags f on f.id = a.task_id
      where a.workspace_id = p_ws
      group by a.user_id
    ) w
  ),
  'campaigns', (
    select coalesce(jsonb_agg(c order by c.ends_on nulls last, c.name), '[]'::jsonb) from (
      select l.id, l.name, l.kind, l.starts_on, l.ends_on, sp.name as space_name, sp.color as space_color,
             count(f.id) as total,
             count(f.id) filter (where f.completed_at is not null) as done,
             count(f.id) filter (where f.is_overdue) as overdue
      from public.ot_lists l
      join public.ot_spaces sp on sp.id = l.space_id
      left join flags f on f.list_id = l.id
      where l.workspace_id = p_ws and l.archived_at is null and l.kind <> 'normal'
        and (l.kind = 'perpetua'
             or ((l.starts_on is null or l.starts_on <= p_date) and (l.ends_on is null or l.ends_on >= p_date)))
      group by l.id, sp.name, sp.color
    ) c
  ),
  'overdueList', (
    select coalesce(jsonb_agg(o order by o.due_at), '[]'::jsonb) from (
      select id, title, list_id, list_name, due_at from flags where is_overdue order by due_at limit 8
    ) o
  ),
  'upcoming', (
    select coalesce(jsonb_agg(u order by u.due_at), '[]'::jsonb) from (
      select id, title, list_id, list_name, due_at from flags
      where completed_at is null and due_at >= p_today order by due_at limit 6
    ) u
  )
)
$$;
grant execute on function public.ot_workspace_stats(uuid, timestamptz, timestamptz, date) to authenticated;

-- ═════════════ 20261122100900_storage.sql ═════════════
-- OpenTask · armazenamento de arquivos (Supabase Storage local) e conexão com Google Drive

-- [F5] removido: bucket e políticas do Supabase Storage (anexos vão para o Google Drive)

/* ───────────── Conexão do workspace com um provedor externo (Google Drive) ───────────── */
create table if not exists public.ot_storage_connections (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.ot_workspaces (id) on delete cascade,
  provider text not null check (provider in ('google-drive')),
  account_email text,
  root_folder_id text,
  connected_by uuid references public.collaborators (id) on delete set null,
  created_at timestamptz not null default now(),
  unique (workspace_id, provider)
);

-- segredos e cache de pastas: SEM políticas para clientes (só o servidor, com a chave de serviço, acessa)
create table if not exists public.ot_storage_secrets (
  connection_id uuid primary key references public.ot_storage_connections (id) on delete cascade,
  workspace_id uuid not null references public.ot_workspaces (id) on delete cascade,
  refresh_token_enc text not null,
  updated_at timestamptz not null default now()
);

create table if not exists public.ot_drive_folders (
  workspace_id uuid not null references public.ot_workspaces (id) on delete cascade,
  key text not null,
  drive_folder_id text not null,
  created_at timestamptz not null default now(),
  primary key (workspace_id, key)
);

alter table public.ot_storage_connections enable row level security;
alter table public.ot_storage_secrets enable row level security;
alter table public.ot_drive_folders enable row level security;

-- quem administra o workspace vê o status da conexão; escrita só pelo servidor
create policy ot_storage_connections_select on public.ot_storage_connections for select to authenticated
  using (public.ot_has_role(workspace_id, array['owner', 'admin']::public.ot_member_role[]));
-- qualquer membro precisa saber se há Drive conectado (para escolher onde enviar): função mínima
create or replace function public.ot_workspace_storage_provider(p_ws uuid) returns text
language sql stable security definer set search_path = public as $$
  select case when public.ot_is_member(p_ws)
    then (select provider from public.ot_storage_connections where workspace_id = p_ws limit 1)
    else null end
$$;
grant execute on function public.ot_workspace_storage_provider(uuid) to authenticated;

-- ═════════════ 20261122101000_recurrence_duplicate.sql ═════════════
-- Recorrência (campanhas perpétuas) e duplicar tarefa

alter table public.ot_tasks add column if not exists recurred_at timestamptz;

-- Ao concluir uma tarefa recorrente, cria a próxima ocorrência (datas deslocadas, status inicial).
create or replace function public.ot_tasks_recur() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  step interval;
  nt uuid;
  first_status uuid;
begin
  if new.recurrence is null or new.parent_id is not null or new.recurred_at is not null then return new; end if;
  if new.completed_at is null or old.completed_at is not null then return new; end if;

  step := case new.recurrence when 'daily' then interval '1 day' when 'weekly' then interval '7 days' else interval '1 month' end;
  select s.id into first_status from public.ot_statuses s
    where s.list_id = new.list_id order by (s.category = 'todo') desc, s.position limit 1;

  insert into public.ot_tasks (list_id, title, description, status_id, priority, start_at, due_at, all_day, estimate_minutes, position, recurrence)
  values (new.list_id, new.title, new.description, first_status, new.priority,
          new.start_at + step, new.due_at + step, new.all_day, new.estimate_minutes, new.position + 0.001, new.recurrence)
  returning id into nt;

  insert into public.ot_task_assignees (task_id, user_id) select nt, a.user_id from public.ot_task_assignees a where a.task_id = new.id;
  insert into public.ot_task_tags (task_id, tag_id) select nt, g.tag_id from public.ot_task_tags g where g.task_id = new.id;
  insert into public.ot_task_field_values (task_id, field_id, option_id) select nt, v.field_id, v.option_id from public.ot_task_field_values v where v.task_id = new.id;

  -- marca que esta ocorrência já gerou a próxima (reabrir e concluir de novo não duplica)
  update public.ot_tasks set recurred_at = now() where id = new.id;
  return new;
end $$;
create or replace trigger tasks_recur_trg after update of completed_at on public.ot_tasks
  for each row execute function public.ot_tasks_recur();

-- Duplica uma tarefa (com subtarefas, tags, responsáveis e campos). Devolve os ids novos (a raiz primeiro).
create or replace function public.ot_duplicate_task(p_task uuid) returns uuid[]
language plpgsql security invoker set search_path = public as $$
declare
  src public.ot_tasks;
  r record;
  new_id uuid;
  first_status uuid;
  id_map jsonb := '{}'::jsonb;
  out_ids uuid[] := '{}';
begin
  select * into src from public.ot_tasks where id = p_task;
  if not found then raise exception 'Tarefa não encontrada'; end if;
  select s.id into first_status from public.ot_statuses s
    where s.list_id = src.list_id order by (s.category = 'todo') desc, s.position limit 1;

  for r in
    with recursive tree as (
      select t.*, 0 as depth from public.ot_tasks t where t.id = p_task
      union all
      select c.*, tree.depth + 1 from public.ot_tasks c join tree on c.parent_id = tree.id
    )
    select * from tree order by depth, created_at
  loop
    insert into public.ot_tasks (list_id, parent_id, title, description, status_id, priority, start_at, due_at, all_day, estimate_minutes, position)
    values (
      r.list_id,
      case when r.id = p_task then r.parent_id else (id_map ->> r.parent_id::text)::uuid end,
      case when r.id = p_task then left(r.title, 280) || ' (cópia)' else r.title end,
      r.description, first_status, r.priority, r.start_at, r.due_at, r.all_day, r.estimate_minutes,
      case when r.id = p_task then r.position + 0.5 else r.position end
    ) returning id into new_id;

    id_map := id_map || jsonb_build_object(r.id::text, new_id::text);
    out_ids := out_ids || new_id;
    insert into public.ot_task_assignees (task_id, user_id) select new_id, a.user_id from public.ot_task_assignees a where a.task_id = r.id;
    insert into public.ot_task_tags (task_id, tag_id) select new_id, g.tag_id from public.ot_task_tags g where g.task_id = r.id;
    insert into public.ot_task_field_values (task_id, field_id, option_id) select new_id, v.field_id, v.option_id from public.ot_task_field_values v where v.task_id = r.id;
  end loop;

  return out_ids;
end $$;
grant execute on function public.ot_duplicate_task(uuid) to authenticated;

-- ═════════════ 20261122101100_recurrence_trigger_fix.sql ═════════════
-- "UPDATE OF completed_at" só dispara quando a coluna aparece no SET; aqui ela é preenchida por outro gatilho
-- (ao mudar o status). O gatilho precisa rodar em qualquer UPDATE; a função sai cedo quando não é uma conclusão.
drop trigger tasks_recur_trg on public.ot_tasks;
create or replace trigger tasks_recur_trg after update on public.ot_tasks
  for each row when (old.completed_at is null and new.completed_at is not null)
  execute function public.ot_tasks_recur();

-- ═════════════ 20261122101200_task_relations.sql ═════════════
-- Relações entre tarefas: só dentro da MESMA lista. Tipos: 'FS' (depende de / bloqueia, com cascata de datas)
-- e 'related' (apenas relacionada, sem efeito nas datas).

alter table public.ot_task_dependencies drop constraint if exists ot_task_dependencies_type_check;
alter table public.ot_task_dependencies drop constraint if exists ot_task_dependencies_type_check;
alter table public.ot_task_dependencies add constraint ot_task_dependencies_type_check check (type in ('FS', 'related'));

-- limpa vínculos antigos entre listas diferentes
delete from public.ot_task_dependencies d
using public.ot_tasks p, public.ot_tasks s
where p.id = d.predecessor_id and s.id = d.successor_id and p.list_id <> s.list_id;

create or replace function public.ot_task_dependencies_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  ws_p uuid;
  ws_s uuid;
  list_p uuid;
  list_s uuid;
begin
  select workspace_id, list_id into ws_p, list_p from public.ot_tasks where id = new.predecessor_id;
  select workspace_id, list_id into ws_s, list_s from public.ot_tasks where id = new.successor_id;
  if ws_p is null or ws_s is null then raise exception 'Tarefa inexistente'; end if;
  if ws_p <> ws_s then raise exception 'As tarefas precisam ser do mesmo workspace'; end if;
  if list_p <> list_s then raise exception 'Só é possível relacionar tarefas da mesma lista'; end if;
  new.workspace_id := ws_p;

  -- ciclos só importam para dependências (FS); relações simples não encadeiam datas
  if new.type = 'FS' and exists (
    with recursive downstream(id) as (
      select d.successor_id from public.ot_task_dependencies d where d.predecessor_id = new.successor_id and d.type = 'FS'
      union
      select d.successor_id from public.ot_task_dependencies d join downstream x on d.predecessor_id = x.id and d.type = 'FS'
    )
    select 1 from downstream where id = new.predecessor_id
  ) then
    raise exception 'Dependência circular';
  end if;
  return new;
end $$;

-- mover uma tarefa para outra lista desfaz os vínculos dela com a lista antiga
create or replace function public.ot_tasks_drop_relations_on_move() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.list_id is distinct from old.list_id then
    delete from public.ot_task_dependencies where predecessor_id = new.id or successor_id = new.id;
  end if;
  return new;
end $$;
create or replace trigger tasks_drop_relations_on_move_trg after update of list_id on public.ot_tasks
  for each row execute function public.ot_tasks_drop_relations_on_move();

-- ═════════════ 20261122101300_tags_per_list.sql ═════════════
-- Tags passam a pertencer a uma LISTA (tudo que se cria na lista fica na lista).

alter table public.ot_tags add column if not exists list_id uuid references public.ot_lists (id) on delete cascade;

-- cada tag em uso vira uma cópia por lista onde aparece; a primeira lista reaproveita a linha original
do $$
declare
  r record;
  first_row boolean;
  prev_tag uuid := null;
  new_tag uuid;
begin
  for r in
    select g.tag_id, t.list_id
    from public.ot_task_tags g join public.ot_tasks t on t.id = g.task_id
    group by g.tag_id, t.list_id
    order by g.tag_id, t.list_id
  loop
    first_row := prev_tag is distinct from r.tag_id;
    prev_tag := r.tag_id;
    if first_row then
      update public.ot_tags set list_id = r.list_id where id = r.tag_id;
    else
      insert into public.ot_tags (workspace_id, name, color, list_id)
      select workspace_id, name, color, r.list_id from public.ot_tags where id = r.tag_id
      returning id into new_tag;
      update public.ot_task_tags g set tag_id = new_tag
      from public.ot_tasks t
      where g.tag_id = r.tag_id and t.id = g.task_id and t.list_id = r.list_id;
    end if;
  end loop;
end $$;

-- tags sem uso não têm lista de origem: descartadas
delete from public.ot_tags where list_id is null;
alter table public.ot_tags alter column list_id set not null;

drop index if exists public.ot_tags_workspace_name_idx;
create unique index if not exists ot_tags_list_name_idx on public.ot_tags (list_id, lower(name));
create index if not exists ot_tags_list_idx on public.ot_tags (list_id);

-- workspace vem da lista
create or replace function public.ot_tags_inherit() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  select l.workspace_id into new.workspace_id from public.ot_lists l where l.id = new.list_id;
  if new.workspace_id is null then raise exception 'Lista inexistente'; end if;
  return new;
end $$;
create or replace trigger tags_inherit_trg before insert or update of list_id on public.ot_tags
  for each row execute function public.ot_tags_inherit();

-- a tag precisa ser da mesma lista da tarefa
create or replace function public.ot_task_children_inherit() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  task_ws uuid;
  task_list uuid;
begin
  select t.workspace_id, t.list_id into task_ws, task_list from public.ot_tasks t where t.id = new.task_id;
  if task_ws is null then raise exception 'Tarefa inexistente'; end if;
  new.workspace_id := task_ws;
  if tg_table_name = 'ot_task_assignees' then
    if not exists (select 1 from public.ot_workspace_members m where m.workspace_id = task_ws and m.user_id = new.user_id) then
      raise exception 'A pessoa não faz parte do workspace';
    end if;
  elsif tg_table_name = 'ot_task_tags' then
    if not exists (select 1 from public.ot_tags g where g.id = new.tag_id and g.list_id = task_list) then
      raise exception 'A tag pertence a outra lista';
    end if;
  end if;
  return new;
end $$;

-- ao mover a tarefa de lista, as tags da lista antiga e os valores dos campos antigos saem
create or replace function public.ot_tasks_clean_on_move() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.list_id is distinct from old.list_id then
    delete from public.ot_task_tags g using public.ot_tags t where g.task_id = new.id and t.id = g.tag_id and t.list_id <> new.list_id;
    delete from public.ot_task_field_values v using public.ot_custom_fields f where v.task_id = new.id and f.id = v.field_id and f.list_id <> new.list_id;
  end if;
  return new;
end $$;
create or replace trigger tasks_clean_on_move_trg after update of list_id on public.ot_tasks
  for each row execute function public.ot_tasks_clean_on_move();

-- ═════════════ 20261122101400_custom_fields_v2.sql ═════════════
-- Campos personalizados tipados (por lista) + status "Cancelado" + duplicações atualizadas.

alter table public.ot_custom_fields add column if not exists type text not null default 'select'
  check (type in ('text', 'longtext', 'number', 'money', 'select', 'multiselect', 'checkbox', 'date', 'people', 'email', 'phone', 'url', 'rating', 'progress'));
alter table public.ot_custom_fields add column if not exists config jsonb not null default '{}'::jsonb;

-- 'select' continua usando option_id; os demais tipos guardam em value (jsonb)
alter table public.ot_task_field_values alter column option_id drop not null;
alter table public.ot_task_field_values add column if not exists value jsonb;
alter table public.ot_task_field_values drop constraint if exists ot_task_field_values_has_value;
alter table public.ot_task_field_values add constraint ot_task_field_values_has_value check (option_id is not null or value is not null);

create or replace function public.ot_task_field_values_validate() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  f public.ot_custom_fields;
  task_list uuid;
  v jsonb := new.value;
  n numeric;
  max_stars int;
begin
  select * into f from public.ot_custom_fields where id = new.field_id;
  select list_id into task_list from public.ot_tasks where id = new.task_id;
  if f.id is null or task_list is null then raise exception 'Campo ou tarefa inexistente'; end if;
  if f.list_id <> task_list then raise exception 'O campo pertence a outra lista'; end if;

  if f.type = 'select' then
    if new.option_id is null then raise exception 'Escolha uma opção'; end if;
    new.value := null;
    return new;
  end if;

  new.option_id := null;
  if v is null or v = 'null'::jsonb then raise exception 'Valor vazio: remova o valor do campo'; end if;

  if f.type in ('text', 'longtext', 'email', 'phone', 'url') then
    if jsonb_typeof(v) <> 'string' then raise exception 'Valor de texto inválido'; end if;
    if char_length(jsonb_build_array(v) ->> 0) > (case when f.type = 'longtext' then 5000 else 500 end) then raise exception 'Texto longo demais'; end if;
  elsif f.type in ('number', 'money') then
    if jsonb_typeof(v) <> 'number' then raise exception 'Valor numérico inválido'; end if;
  elsif f.type = 'progress' then
    if jsonb_typeof(v) <> 'number' then raise exception 'Progresso inválido'; end if;
    n := (jsonb_build_array(v) ->> 0)::numeric;
    if n < 0 or n > 100 then raise exception 'Progresso deve estar entre 0 e 100'; end if;
  elsif f.type = 'rating' then
    if jsonb_typeof(v) <> 'number' then raise exception 'Avaliação inválida'; end if;
    n := (jsonb_build_array(v) ->> 0)::numeric;
    max_stars := coalesce((f.config ->> 'max')::int, 5);
    if n < 1 or n > max_stars or n <> trunc(n) then raise exception 'Avaliação fora do limite'; end if;
  elsif f.type = 'checkbox' then
    if jsonb_typeof(v) <> 'boolean' then raise exception 'Valor de caixa inválido'; end if;
  elsif f.type = 'date' then
    if jsonb_typeof(v) <> 'string' then raise exception 'Data inválida'; end if;
    perform (jsonb_build_array(v) ->> 0)::timestamptz;
  elsif f.type = 'multiselect' then
    if jsonb_typeof(v) <> 'array' then raise exception 'Seleção múltipla inválida'; end if;
    if exists (select 1 from jsonb_array_elements_text(v) e where not exists (select 1 from jsonb_array_elements(f.options) o where o ->> 'id' = e)) then
      raise exception 'Opção inexistente';
    end if;
  elsif f.type = 'people' then
    if jsonb_typeof(v) <> 'array' then raise exception 'Pessoas inválidas'; end if;
    if exists (
      select 1 from jsonb_array_elements_text(v) e
      where not exists (select 1 from public.ot_workspace_members m where m.workspace_id = f.workspace_id and m.user_id::text = e)
    ) then raise exception 'A pessoa não faz parte do workspace'; end if;
  end if;
  return new;
end $$;
create or replace trigger task_field_values_validate_trg before insert or update on public.ot_task_field_values
  for each row execute function public.ot_task_field_values_validate();

/* ───────────── Status "Cancelado" (categoria concluído) ───────────── */
insert into public.ot_statuses (list_id, name, color, category, position)
select l.id, 'Cancelado', '#9a9aa8', 'done', 5000 from public.ot_lists l
where not exists (select 1 from public.ot_statuses s where s.list_id = l.id and lower(s.name) = 'cancelado');

create or replace function public.ot_lists_default_statuses() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.ot_statuses (list_id, name, color, category, position) values
    (new.id, 'A fazer', '#8a8a99', 'todo', 1000),
    (new.id, 'Em andamento', '#3b82f6', 'doing', 2000),
    (new.id, 'Em revisão', '#d98a0b', 'doing', 3000),
    (new.id, 'Concluído', '#2a9d63', 'done', 4000),
    (new.id, 'Cancelado', '#9a9aa8', 'done', 5000);
  return new;
end $$;

/* ───────────── Duplicar lista: agora copia tags, campos tipados e valores ───────────── */
create or replace function public.ot_duplicate_list(p_list uuid) returns uuid
language plpgsql security invoker set search_path = public as $$
declare
  src public.ot_lists;
  new_id uuid;
  status_map jsonb := '{}'::jsonb;
  tag_map jsonb := '{}'::jsonb;
  field_map jsonb := '{}'::jsonb;
  st record;
  tg record;
  fd record;
  new_row uuid;
  t record;
  new_task uuid;
  task_map jsonb := '{}'::jsonb;
begin
  select * into src from public.ot_lists where id = p_list;
  if not found then raise exception 'Lista não encontrada'; end if;

  insert into public.ot_lists (space_id, folder_id, name, kind, starts_on, ends_on, position)
  values (src.space_id, src.folder_id, left(src.name, 70) || ' (cópia)', src.kind, src.starts_on, src.ends_on, src.position + 0.5)
  returning id into new_id;

  delete from public.ot_statuses where list_id = new_id;
  for st in select * from public.ot_statuses where list_id = p_list order by position loop
    insert into public.ot_statuses (list_id, name, color, category, position)
    values (new_id, st.name, st.color, st.category, st.position) returning id into new_row;
    status_map := status_map || jsonb_build_object(st.id::text, new_row::text);
  end loop;

  for tg in select * from public.ot_tags where list_id = p_list loop
    insert into public.ot_tags (list_id, name, color) values (new_id, tg.name, tg.color) returning id into new_row;
    tag_map := tag_map || jsonb_build_object(tg.id::text, new_row::text);
  end loop;

  -- o gatilho já criou o campo padrão da lista nova; troca pelos campos da original
  delete from public.ot_custom_fields where list_id = new_id;
  for fd in select * from public.ot_custom_fields where list_id = p_list order by position loop
    insert into public.ot_custom_fields (list_id, name, type, config, options, position)
    values (new_id, fd.name, fd.type, fd.config, fd.options, fd.position) returning id into new_row;
    field_map := field_map || jsonb_build_object(fd.id::text, new_row::text);
  end loop;

  for t in select * from public.ot_tasks where list_id = p_list order by (parent_id is not null), created_at loop
    insert into public.ot_tasks (list_id, parent_id, title, description, status_id, priority, start_at, due_at, all_day, estimate_minutes, position, recurrence)
    values (
      new_id,
      case when t.parent_id is null then null else (task_map ->> t.parent_id::text)::uuid end,
      t.title, t.description,
      (status_map ->> t.status_id::text)::uuid,
      t.priority, t.start_at, t.due_at, t.all_day, t.estimate_minutes, t.position, t.recurrence
    ) returning id into new_task;
    task_map := task_map || jsonb_build_object(t.id::text, new_task::text);
    insert into public.ot_task_tags (task_id, tag_id)
      select new_task, (tag_map ->> g.tag_id::text)::uuid from public.ot_task_tags g where g.task_id = t.id and tag_map ? g.tag_id::text;
    insert into public.ot_task_field_values (task_id, field_id, option_id, value)
      select new_task, (field_map ->> v.field_id::text)::uuid, v.option_id, v.value
      from public.ot_task_field_values v where v.task_id = t.id and field_map ? v.field_id::text;
  end loop;

  -- relações (dependências) entre as tarefas copiadas
  insert into public.ot_task_dependencies (predecessor_id, successor_id, type, lag_days)
    select (task_map ->> d.predecessor_id::text)::uuid, (task_map ->> d.successor_id::text)::uuid, d.type, d.lag_days
    from public.ot_task_dependencies d
    where task_map ? d.predecessor_id::text and task_map ? d.successor_id::text;

  return new_id;
end $$;

/* ───────────── Recorrência e duplicar tarefa: copiam também o value ───────────── */
create or replace function public.ot_tasks_recur() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  step interval;
  nt uuid;
  first_status uuid;
begin
  if new.recurrence is null or new.parent_id is not null or new.recurred_at is not null then return new; end if;
  if new.completed_at is null or old.completed_at is not null then return new; end if;

  step := case new.recurrence when 'daily' then interval '1 day' when 'weekly' then interval '7 days' else interval '1 month' end;
  select s.id into first_status from public.ot_statuses s
    where s.list_id = new.list_id order by (s.category = 'todo') desc, s.position limit 1;

  insert into public.ot_tasks (list_id, title, description, status_id, priority, start_at, due_at, all_day, estimate_minutes, position, recurrence)
  values (new.list_id, new.title, new.description, first_status, new.priority,
          new.start_at + step, new.due_at + step, new.all_day, new.estimate_minutes, new.position + 0.001, new.recurrence)
  returning id into nt;

  insert into public.ot_task_assignees (task_id, user_id) select nt, a.user_id from public.ot_task_assignees a where a.task_id = new.id;
  insert into public.ot_task_tags (task_id, tag_id) select nt, g.tag_id from public.ot_task_tags g where g.task_id = new.id;
  insert into public.ot_task_field_values (task_id, field_id, option_id, value)
    select nt, v.field_id, v.option_id, v.value from public.ot_task_field_values v where v.task_id = new.id;

  update public.ot_tasks set recurred_at = now() where id = new.id;
  return new;
end $$;

create or replace function public.ot_duplicate_task(p_task uuid) returns uuid[]
language plpgsql security invoker set search_path = public as $$
declare
  src public.ot_tasks;
  r record;
  new_id uuid;
  first_status uuid;
  id_map jsonb := '{}'::jsonb;
  out_ids uuid[] := '{}';
begin
  select * into src from public.ot_tasks where id = p_task;
  if not found then raise exception 'Tarefa não encontrada'; end if;
  select s.id into first_status from public.ot_statuses s
    where s.list_id = src.list_id order by (s.category = 'todo') desc, s.position limit 1;

  for r in
    with recursive tree as (
      select t.*, 0 as depth from public.ot_tasks t where t.id = p_task
      union all
      select c.*, tree.depth + 1 from public.ot_tasks c join tree on c.parent_id = tree.id
    )
    select * from tree order by depth, created_at
  loop
    insert into public.ot_tasks (list_id, parent_id, title, description, status_id, priority, start_at, due_at, all_day, estimate_minutes, position)
    values (
      r.list_id,
      case when r.id = p_task then r.parent_id else (id_map ->> r.parent_id::text)::uuid end,
      case when r.id = p_task then left(r.title, 280) || ' (cópia)' else r.title end,
      r.description, first_status, r.priority, r.start_at, r.due_at, r.all_day, r.estimate_minutes,
      case when r.id = p_task then r.position + 0.5 else r.position end
    ) returning id into new_id;

    id_map := id_map || jsonb_build_object(r.id::text, new_id::text);
    out_ids := out_ids || new_id;
    insert into public.ot_task_assignees (task_id, user_id) select new_id, a.user_id from public.ot_task_assignees a where a.task_id = r.id;
    insert into public.ot_task_tags (task_id, tag_id) select new_id, g.tag_id from public.ot_task_tags g where g.task_id = r.id;
    insert into public.ot_task_field_values (task_id, field_id, option_id, value)
      select new_id, v.field_id, v.option_id, v.value from public.ot_task_field_values v where v.task_id = r.id;
  end loop;

  return out_ids;
end $$;

-- ═════════════ 20261122101500_space_overview.sql ═════════════
-- Visão macro do Espaço (setor): contagem de tarefas por lista e categoria de status, e carga por pessoa.
-- security invoker: respeita a RLS de quem consulta.

create or replace function public.ot_space_list_stats(p_space uuid)
returns table (list_id uuid, category public.ot_status_category, total bigint, overdue bigint)
language sql stable security invoker set search_path = public as $$
  select t.list_id, s.category, count(*)::bigint,
         (count(*) filter (where t.completed_at is null and t.due_at is not null
            and ((t.all_day and t.due_at < date_trunc('day', now())) or (not t.all_day and t.due_at < now()))))::bigint
  from public.ot_tasks t
  join public.ot_statuses s on s.id = t.status_id
  join public.ot_lists l on l.id = t.list_id
  where l.space_id = p_space and l.archived_at is null and t.parent_id is null
  group by t.list_id, s.category
$$;
grant execute on function public.ot_space_list_stats(uuid) to authenticated;

create or replace function public.ot_space_workload(p_space uuid)
returns table (user_id uuid, open_count bigint, overdue bigint)
language sql stable security invoker set search_path = public as $$
  select a.user_id, count(*)::bigint,
         (count(*) filter (where t.due_at is not null
            and ((t.all_day and t.due_at < date_trunc('day', now())) or (not t.all_day and t.due_at < now()))))::bigint
  from public.ot_task_assignees a
  join public.ot_tasks t on t.id = a.task_id
  join public.ot_lists l on l.id = t.list_id
  where l.space_id = p_space and l.archived_at is null and t.parent_id is null and t.completed_at is null
  group by a.user_id
$$;
grant execute on function public.ot_space_workload(uuid) to authenticated;

-- ═════════════ 20261122101600_codes.sql ═════════════
-- Códigos imutáveis e nunca reutilizados para Espaço, Lista e Tarefa.
-- Usados para organizar o Google Drive (OpenTask / S-0001 / L-0001 / T-000001 ...): o nome da pasta nunca
-- muda e, mesmo que uma lista seja excluída e outra criada, o código novo nunca repete um antigo.

create sequence if not exists public.ot_space_code_seq;
create sequence if not exists public.ot_list_code_seq;
create sequence if not exists public.ot_task_code_seq;

alter table public.ot_spaces add column if not exists code bigint not null default nextval('public.ot_space_code_seq');
alter table public.ot_lists add column if not exists code bigint not null default nextval('public.ot_list_code_seq');
alter table public.ot_tasks add column if not exists code bigint not null default nextval('public.ot_task_code_seq');

alter sequence public.ot_space_code_seq owned by public.ot_spaces.code;
alter sequence public.ot_list_code_seq owned by public.ot_lists.code;
alter sequence public.ot_task_code_seq owned by public.ot_tasks.code;

create unique index if not exists ot_spaces_code_idx on public.ot_spaces (code);
create unique index if not exists ot_lists_code_idx on public.ot_lists (code);
create unique index if not exists ot_tasks_code_idx on public.ot_tasks (code);

-- o código não muda nunca
create or replace function public.ot_code_immutable() returns trigger
language plpgsql set search_path = public as $$
begin
  if new.code is distinct from old.code then
    raise exception 'O código é imutável';
  end if;
  return new;
end $$;
create or replace trigger spaces_code_immutable before update of code on public.ot_spaces for each row execute function public.ot_code_immutable();
create or replace trigger lists_code_immutable before update of code on public.ot_lists for each row execute function public.ot_code_immutable();
create or replace trigger tasks_code_immutable before update of code on public.ot_tasks for each row execute function public.ot_code_immutable();

-- ═════════════ 20261122101700_relations_rollup_move.sql ═════════════
-- Vínculo com tarefas (entre listas do mesmo Espaço), prazo do pai acompanha subtarefas,
-- mover tarefas entre listas com relatório de perdas, status da lista (excluir/categoria) e duplicar pasta.

/* ───────────── 1. Campo "Vínculo com tarefas" ───────────── */
alter table public.ot_custom_fields drop constraint if exists ot_custom_fields_type_check;
alter table public.ot_custom_fields drop constraint if exists ot_custom_fields_type_check;
alter table public.ot_custom_fields add constraint ot_custom_fields_type_check
  check (type in ('text', 'longtext', 'number', 'money', 'select', 'multiselect', 'checkbox', 'date', 'people', 'email', 'phone', 'url', 'rating', 'progress', 'relation'));

create table if not exists public.ot_task_links (
  field_id uuid not null references public.ot_custom_fields (id) on delete cascade,
  task_id uuid not null references public.ot_tasks (id) on delete cascade,
  target_id uuid not null references public.ot_tasks (id) on delete cascade,
  workspace_id uuid not null references public.ot_workspaces (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (field_id, task_id, target_id),
  check (task_id <> target_id)
);
create index if not exists ot_task_links_task_idx on public.ot_task_links (task_id);
create index if not exists ot_task_links_target_idx on public.ot_task_links (target_id);

create or replace function public.ot_task_links_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  f public.ot_custom_fields;
  t_list uuid;
  t_ws uuid;
  tg_list uuid;
  f_space uuid;
  tg_space uuid;
  allowed jsonb;
begin
  select * into f from public.ot_custom_fields where id = new.field_id;
  if f.id is null or f.type <> 'relation' then raise exception 'O campo não é de vínculo'; end if;
  select list_id, workspace_id into t_list, t_ws from public.ot_tasks where id = new.task_id;
  select list_id into tg_list from public.ot_tasks where id = new.target_id;
  if t_list is null or tg_list is null then raise exception 'Tarefa inexistente'; end if;
  if t_list <> f.list_id then raise exception 'A tarefa não pertence à lista deste campo'; end if;
  select space_id into f_space from public.ot_lists where id = f.list_id;
  select space_id into tg_space from public.ot_lists where id = tg_list;
  if f_space <> tg_space then raise exception 'Só é possível vincular tarefas do mesmo Espaço'; end if;
  allowed := coalesce(f.config -> 'targetListIds', '[]'::jsonb);
  if jsonb_array_length(allowed) > 0 and not (allowed @> to_jsonb(tg_list::text)) then
    raise exception 'Esta lista não é permitida neste vínculo';
  end if;
  new.workspace_id := t_ws;
  return new;
end $$;
create or replace trigger task_links_guard_trg before insert on public.ot_task_links
  for each row execute function public.ot_task_links_guard();

alter table public.ot_task_links enable row level security;
create policy ot_task_links_select on public.ot_task_links for select to authenticated using (public.ot_is_member(workspace_id));
create policy ot_task_links_write on public.ot_task_links for all to authenticated
  using (public.ot_can_edit(workspace_id)) with check (public.ot_can_edit(workspace_id));

-- campos de vínculo não guardam valor em task_field_values
create or replace function public.ot_task_field_values_no_relation() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from public.ot_custom_fields f where f.id = new.field_id and f.type = 'relation') then
    raise exception 'Campos de vínculo usam task_links';
  end if;
  return new;
end $$;
create or replace trigger task_field_values_no_relation_trg before insert or update on public.ot_task_field_values
  for each row execute function public.ot_task_field_values_no_relation();

-- [F5] publicação feita no fim

/* ───────────── 2. Prazo do pai acompanha as subtarefas (só estica) ───────────── */
create or replace function public.ot_tasks_rollup_parent() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  p public.ot_tasks;
  c_start timestamptz := coalesce(new.start_at, new.due_at);
  c_due timestamptz := coalesce(new.due_at, new.start_at);
  n_start timestamptz;
  n_due timestamptz;
begin
  if new.parent_id is null or (c_start is null and c_due is null) then return new; end if;
  select * into p from public.ot_tasks where id = new.parent_id;
  if not found then return new; end if;
  n_start := p.start_at;
  n_due := p.due_at;
  if c_due is not null and (p.due_at is null or c_due > p.due_at) then n_due := c_due; end if;
  if c_start is not null and (p.start_at is null or c_start < p.start_at) then n_start := c_start; end if;
  if n_start is distinct from p.start_at or n_due is distinct from p.due_at then
    -- o UPDATE dispara este mesmo gatilho para o avô (recursivo)
    update public.ot_tasks set start_at = n_start, due_at = n_due where id = p.id;
  end if;
  return new;
end $$;
create or replace trigger tasks_rollup_parent_trg after insert or update of start_at, due_at, parent_id on public.ot_tasks
  for each row when (new.parent_id is not null) execute function public.ot_tasks_rollup_parent();

/* ───────────── 3. Status da lista ───────────── */
-- mudar a categoria de um status acerta o "concluído em" das tarefas que estão nele
create or replace function public.ot_statuses_category_sync() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.category is distinct from old.category then
    update public.ot_tasks
      set completed_at = case when new.category = 'done' then coalesce(completed_at, now()) else null end
      where status_id = new.id;
  end if;
  return new;
end $$;
create or replace trigger statuses_category_sync_trg after update of category on public.ot_statuses
  for each row execute function public.ot_statuses_category_sync();

create or replace function public.ot_delete_status(p_status uuid, p_move_to uuid) returns void
language plpgsql security invoker set search_path = public as $$
declare
  s public.ot_statuses;
  d public.ot_statuses;
begin
  select * into s from public.ot_statuses where id = p_status;
  if not found then raise exception 'Status não encontrado'; end if;
  select * into d from public.ot_statuses where id = p_move_to;
  if not found or d.list_id <> s.list_id or d.id = s.id then raise exception 'Escolha outro status para receber as tarefas'; end if;
  update public.ot_tasks set status_id = d.id where status_id = s.id;
  delete from public.ot_statuses where id = s.id;
  if not exists (select 1 from public.ot_statuses where list_id = s.list_id and category = 'todo')
     or not exists (select 1 from public.ot_statuses where list_id = s.list_id and category = 'done') then
    raise exception 'A lista precisa ter ao menos um status "Não iniciado" e um "Concluído"';
  end if;
end $$;
grant execute on function public.ot_delete_status(uuid, uuid) to authenticated;

/* ───────────── 4. Duplicar pasta (modelo de estrutura) ───────────── */
create or replace function public.ot_duplicate_folder(p_folder uuid, p_with_tasks boolean default false) returns uuid
language plpgsql security invoker set search_path = public as $$
declare
  f public.ot_folders;
  nf uuid;
  l record;
  nl uuid;
begin
  select * into f from public.ot_folders where id = p_folder;
  if not found then raise exception 'Pasta não encontrada'; end if;
  insert into public.ot_folders (space_id, name, position)
    values (f.space_id, left(f.name, 70) || ' (cópia)', f.position + 0.5) returning id into nf;
  for l in select id, name, position from public.ot_lists where folder_id = p_folder and archived_at is null order by position loop
    nl := public.ot_duplicate_list(l.id);
    update public.ot_lists set folder_id = nf, name = l.name, position = l.position where id = nl;
    if not p_with_tasks then delete from public.ot_tasks where list_id = nl; end if;
  end loop;
  return nf;
end $$;
grant execute on function public.ot_duplicate_folder(uuid, boolean) to authenticated;

/* ───────────── 5. Mover tarefas entre listas (com relatório do que se perde) ─────────────
   Correspondência: status por nome (senão pela categoria); tags por nome; campos por nome + tipo
   (opções de seleção por nome); datas, responsáveis, comentários, anexos e código ficam.
   p_apply = false só calcula o relatório. */
create or replace function public.ot_move_tasks(p_tasks uuid[], p_list uuid, p_apply boolean default false) returns jsonb
language plpgsql security invoker set search_path = public as $$
declare
  dest public.ot_lists;
  ids uuid[];
  tid uuid;
  t public.ot_tasks;
  st_src public.ot_statuses;
  st_dst uuid;
  st_dst_name text;
  r record;
  df public.ot_custom_fields;
  lost jsonb;
  rep jsonb := '[]'::jsonb;
  total_lost int := 0;
  m_status jsonb := '{}'::jsonb;
  m_tags jsonb := '[]'::jsonb;
  m_vals jsonb := '[]'::jsonb;
  m_links jsonb := '[]'::jsonb;
  m_deps jsonb := '[]'::jsonb;
  m_detach jsonb := '[]'::jsonb;
  bad_links jsonb := '[]'::jsonb;
  tag_dst uuid;
  opt_name text;
  opt_dst text;
  one_id text;
  mapped jsonb;
  src_space uuid;
  dst_space uuid;
  allowed jsonb;
  moved int := 0;
begin
  select * into dest from public.ot_lists where id = p_list;
  if not found then raise exception 'Lista de destino não encontrada'; end if;
  select space_id into dst_space from public.ot_lists where id = p_list;

  -- as tarefas escolhidas + todas as subtarefas delas, em ordem (pai antes dos filhos)
  with recursive tree as (
    select id, 0 as depth from public.ot_tasks where id = any(p_tasks)
    union
    select c.id, tree.depth + 1 from public.ot_tasks c join tree on c.parent_id = tree.id
  )
  select array_agg(id order by depth) into ids from (select id, min(depth) as depth from tree group by id) x;
  if ids is null then raise exception 'Nenhuma tarefa para mover'; end if;
  if exists (select 1 from public.ot_tasks where id = any(ids) and workspace_id <> dest.workspace_id) then
    raise exception 'O destino é de outro workspace';
  end if;
  -- quem já está no destino não muda
  select array_agg(i) into ids from unnest(ids) i where exists (select 1 from public.ot_tasks x where x.id = i and x.list_id <> p_list);
  if ids is null then return jsonb_build_object('destination', dest.name, 'tasks', '[]'::jsonb, 'lostCount', 0, 'applied', p_apply); end if;

  foreach tid in array ids loop
    select * into t from public.ot_tasks where id = tid;
    lost := '[]'::jsonb;

    -- status
    select * into st_src from public.ot_statuses where id = t.status_id;
    select id, name into st_dst, st_dst_name from public.ot_statuses where list_id = p_list and lower(name) = lower(st_src.name) limit 1;
    if st_dst is null then
      select id, name into st_dst, st_dst_name from public.ot_statuses where list_id = p_list and category = st_src.category order by position limit 1;
    end if;
    if st_dst is null then
      select id, name into st_dst, st_dst_name from public.ot_statuses where list_id = p_list order by (category = 'todo') desc, position limit 1;
    end if;
    m_status := m_status || jsonb_build_object(tid::text, st_dst::text);

    -- subtarefa cujo pai não vai junto vira tarefa principal
    if t.parent_id is not null and not (t.parent_id = any(ids)) then
      m_detach := m_detach || to_jsonb(tid::text);
      lost := lost || jsonb_build_array(jsonb_build_object('kind', 'parent', 'label', 'Deixa de ser subtarefa', 'detail', null));
    end if;

    -- tags
    for r in select g.tag_id, tg.name from public.ot_task_tags g join public.ot_tags tg on tg.id = g.tag_id where g.task_id = tid loop
      select id into tag_dst from public.ot_tags where list_id = p_list and lower(name) = lower(r.name) limit 1;
      if tag_dst is null then
        lost := lost || jsonb_build_array(jsonb_build_object('kind', 'tag', 'label', 'Tag “' || r.name || '”', 'detail', null));
      else
        m_tags := m_tags || jsonb_build_array(jsonb_build_object('task', tid, 'tag', tag_dst));
      end if;
    end loop;

    -- campos (valores simples e de seleção)
    for r in
      select v.field_id, v.option_id, v.value, f.name as fname, f.type as ftype, f.options as fopts
      from public.ot_task_field_values v join public.ot_custom_fields f on f.id = v.field_id where v.task_id = tid
    loop
      select * into df from public.ot_custom_fields where list_id = p_list and lower(name) = lower(r.fname) and type = r.ftype limit 1;
      if df.id is null then
        lost := lost || jsonb_build_array(jsonb_build_object(
          'kind', 'field', 'label', 'Campo “' || r.fname || '”',
          'detail', coalesce((select o ->> 'name' from jsonb_array_elements(r.fopts) o where o ->> 'id' = r.option_id), r.value::text)));
      elsif r.ftype = 'select' then
        select o ->> 'name' into opt_name from jsonb_array_elements(r.fopts) o where o ->> 'id' = r.option_id;
        select o ->> 'id' into opt_dst from jsonb_array_elements(df.options) o where lower(o ->> 'name') = lower(opt_name) limit 1;
        if opt_dst is null then
          lost := lost || jsonb_build_array(jsonb_build_object('kind', 'option', 'label', 'Opção “' || coalesce(opt_name, '?') || '” do campo “' || r.fname || '”', 'detail', null));
        else
          m_vals := m_vals || jsonb_build_array(jsonb_build_object('task', tid, 'field', df.id, 'option', opt_dst, 'value', null));
        end if;
      elsif r.ftype = 'multiselect' then
        mapped := '[]'::jsonb;
        for one_id in select jsonb_array_elements_text(r.value) loop
          select o ->> 'name' into opt_name from jsonb_array_elements(r.fopts) o where o ->> 'id' = one_id;
          select o ->> 'id' into opt_dst from jsonb_array_elements(df.options) o where lower(o ->> 'name') = lower(opt_name) limit 1;
          if opt_dst is null then
            lost := lost || jsonb_build_array(jsonb_build_object('kind', 'option', 'label', 'Opção “' || coalesce(opt_name, '?') || '” do campo “' || r.fname || '”', 'detail', null));
          else
            mapped := mapped || to_jsonb(opt_dst);
          end if;
        end loop;
        if jsonb_array_length(mapped) > 0 then
          m_vals := m_vals || jsonb_build_array(jsonb_build_object('task', tid, 'field', df.id, 'option', null, 'value', mapped));
        end if;
      else
        m_vals := m_vals || jsonb_build_array(jsonb_build_object('task', tid, 'field', df.id, 'option', null, 'value', r.value));
      end if;
    end loop;

    -- vínculos de campo (saindo desta tarefa)
    for r in
      select l.field_id, l.target_id, f.name as fname, tt.title as target_title, tl.space_id as target_space, tt.list_id as target_list
      from public.ot_task_links l
      join public.ot_custom_fields f on f.id = l.field_id
      join public.ot_tasks tt on tt.id = l.target_id
      join public.ot_lists tl on tl.id = tt.list_id
      where l.task_id = tid
    loop
      select * into df from public.ot_custom_fields where list_id = p_list and lower(name) = lower(r.fname) and type = 'relation' limit 1;
      allowed := coalesce(df.config -> 'targetListIds', '[]'::jsonb);
      if df.id is null or r.target_space <> dst_space or (jsonb_array_length(allowed) > 0 and not (allowed @> to_jsonb(r.target_list::text))) then
        lost := lost || jsonb_build_array(jsonb_build_object('kind', 'link', 'label', 'Vínculo “' || r.fname || '” com ' || r.target_title, 'detail', null));
      else
        m_links := m_links || jsonb_build_array(jsonb_build_object('field', df.id, 'task', tid, 'target', r.target_id));
      end if;
    end loop;

    -- vínculos de campo (chegando nesta tarefa, vindos de outras)
    for r in
      select l.field_id, l.task_id as src_task, f.name as fname, f.config as fconf, st.title as src_title
      from public.ot_task_links l
      join public.ot_custom_fields f on f.id = l.field_id
      join public.ot_tasks st on st.id = l.task_id
      where l.target_id = tid and not (l.task_id = any(ids))
    loop
      select space_id into src_space from public.ot_lists where id = (select list_id from public.ot_custom_fields where id = r.field_id);
      allowed := coalesce(r.fconf -> 'targetListIds', '[]'::jsonb);
      if src_space <> dst_space or (jsonb_array_length(allowed) > 0 and not (allowed @> to_jsonb(p_list::text))) then
        bad_links := bad_links || jsonb_build_array(jsonb_build_object('field', r.field_id, 'task', r.src_task, 'target', tid));
        lost := lost || jsonb_build_array(jsonb_build_object('kind', 'link', 'label', 'Vínculo recebido de ' || r.src_title || ' (campo “' || r.fname || '”)', 'detail', null));
      end if;
    end loop;

    -- dependências / relações
    for r in
      select d.predecessor_id, d.successor_id, d.type, d.lag_days,
             case when d.predecessor_id = tid then d.successor_id else d.predecessor_id end as other_id
      from public.ot_task_dependencies d where d.predecessor_id = tid or d.successor_id = tid
    loop
      if r.other_id = any(ids) then
        if r.predecessor_id = tid then
          m_deps := m_deps || jsonb_build_array(jsonb_build_object('p', r.predecessor_id, 's', r.successor_id, 'type', r.type, 'lag', r.lag_days));
        end if;
      else
        lost := lost || jsonb_build_array(jsonb_build_object(
          'kind', 'dependency',
          'label', case r.type when 'related' then 'Relação com ' else 'Dependência de ' end || (select title from public.ot_tasks where id = r.other_id),
          'detail', null));
      end if;
    end loop;

    total_lost := total_lost + jsonb_array_length(lost);
    rep := rep || jsonb_build_array(jsonb_build_object(
      'id', tid, 'title', t.title,
      'statusFrom', st_src.name, 'statusTo', st_dst_name, 'statusChanged', lower(st_src.name) <> lower(coalesce(st_dst_name, '')),
      'lost', lost));
  end loop;

  if p_apply then
    -- 1) muda de lista (pais antes dos filhos); os gatilhos limpam o que não vale mais
    foreach tid in array ids loop
      update public.ot_tasks
        set list_id = p_list,
            status_id = (m_status ->> tid::text)::uuid,
            parent_id = case when m_detach @> to_jsonb(tid::text) then null else parent_id end
        where id = tid;
      moved := moved + 1;
    end loop;
    -- 2) remonta o que tem correspondência no destino
    insert into public.ot_task_tags (task_id, tag_id)
      select (x ->> 'task')::uuid, (x ->> 'tag')::uuid from jsonb_array_elements(m_tags) x on conflict do nothing;
    insert into public.ot_task_field_values (task_id, field_id, option_id, value)
      select (x ->> 'task')::uuid, (x ->> 'field')::uuid, x ->> 'option', case when x -> 'value' = 'null'::jsonb then null else x -> 'value' end
      from jsonb_array_elements(m_vals) x
      on conflict (task_id, field_id) do update set option_id = excluded.option_id, value = excluded.value;
    delete from public.ot_task_links where task_id = any(ids) and not exists (
      select 1 from public.ot_custom_fields f where f.id = ot_task_links.field_id and f.list_id = p_list);
    insert into public.ot_task_links (field_id, task_id, target_id)
      select (x ->> 'field')::uuid, (x ->> 'task')::uuid, (x ->> 'target')::uuid from jsonb_array_elements(m_links) x on conflict do nothing;
    delete from public.ot_task_links l using jsonb_array_elements(bad_links) x
      where l.field_id = (x ->> 'field')::uuid and l.task_id = (x ->> 'task')::uuid and l.target_id = (x ->> 'target')::uuid;
    insert into public.ot_task_dependencies (predecessor_id, successor_id, type, lag_days)
      select (x ->> 'p')::uuid, (x ->> 's')::uuid, x ->> 'type', (x ->> 'lag')::int from jsonb_array_elements(m_deps) x on conflict do nothing;
  end if;

  return jsonb_build_object('destination', dest.name, 'tasks', rep, 'lostCount', total_lost, 'applied', p_apply, 'moved', moved);
end $$;
grant execute on function public.ot_move_tasks(uuid[], uuid, boolean) to authenticated;

-- ═════════════ 20261122101800_objectives_and_comment_actions.sql ═════════════
-- Objetivos da tarefa (checklist com responsável) e comentários de ação (precisam ser feitos antes de fechar a tarefa).

/* ───────────── Objetivos ───────────── */
create table if not exists public.ot_task_objectives (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.ot_workspaces (id) on delete cascade,
  task_id uuid not null references public.ot_tasks (id) on delete cascade,
  title text not null check (char_length(trim(title)) between 1 and 300),
  -- o responsável do objetivo é independente do responsável da tarefa
  assignee_id uuid references public.collaborators (id) on delete set null,
  done_at timestamptz,
  done_by uuid references public.collaborators (id) on delete set null,
  position double precision not null default 0,
  created_by uuid default public.ot_uid() references public.collaborators (id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists ot_task_objectives_task_idx on public.ot_task_objectives (task_id, position);

create or replace function public.ot_task_objectives_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare ws uuid;
begin
  if tg_op = 'INSERT' then
    select workspace_id into ws from public.ot_tasks where id = new.task_id;
    if ws is null then raise exception 'Tarefa inexistente'; end if;
    new.workspace_id := ws;
  end if;
  if new.assignee_id is not null and not exists (
    select 1 from public.ot_workspace_members m where m.workspace_id = new.workspace_id and m.user_id = new.assignee_id
  ) then
    raise exception 'A pessoa não faz parte do workspace';
  end if;
  if tg_op = 'UPDATE' then
    if new.done_at is not null and old.done_at is null then new.done_by := coalesce(public.ot_uid(), new.done_by); end if;
    if new.done_at is null then new.done_by := null; end if;
  elsif new.done_at is not null then
    new.done_by := coalesce(public.ot_uid(), new.done_by);
  end if;
  return new;
end $$;
create or replace trigger task_objectives_guard_trg before insert or update on public.ot_task_objectives
  for each row execute function public.ot_task_objectives_guard();

alter table public.ot_task_objectives enable row level security;
create policy ot_task_objectives_select on public.ot_task_objectives for select to authenticated using (public.ot_is_member(workspace_id));
create policy ot_task_objectives_write on public.ot_task_objectives for all to authenticated
  using (public.ot_can_edit(workspace_id)) with check (public.ot_can_edit(workspace_id));
-- [F5] publicação feita no fim

/* ───────────── Comentários de ação ───────────── */
alter table public.ot_comments add column if not exists needs_action boolean not null default false;
alter table public.ot_comments add column if not exists action_assignee uuid references public.collaborators (id) on delete set null;
alter table public.ot_comments add column if not exists resolved_at timestamptz;
alter table public.ot_comments add column if not exists resolved_by uuid references public.collaborators (id) on delete set null;
alter table public.ot_comments add column if not exists resolution_text text check (resolution_text is null or char_length(resolution_text) <= 2000);
alter table public.ot_comments add column if not exists resolution_url text check (resolution_url is null or char_length(resolution_url) <= 1000);
create index if not exists ot_comments_open_actions_idx on public.ot_comments (task_id) where needs_action and resolved_at is null;

-- marcar como feito / reabrir: o autor, a pessoa de quem a ação foi pedida e administradores
create or replace function public.ot_resolve_comment(p_comment uuid, p_text text default null, p_url text default null) returns void
language plpgsql security definer set search_path = public as $$
declare c public.ot_comments;
begin
  select * into c from public.ot_comments where id = p_comment;
  if not found or not c.needs_action then raise exception 'Este comentário não pede ação'; end if;
  if not public.ot_can_edit(c.workspace_id) then raise exception 'Sem permissão'; end if;
  if public.ot_uid() is distinct from c.author_id and public.ot_uid() is distinct from c.action_assignee
     and not public.ot_has_role(c.workspace_id, array['owner', 'admin']::public.ot_member_role[]) then
    raise exception 'Só quem recebeu o pedido, quem pediu ou um administrador pode marcar como feito';
  end if;
  update public.ot_comments
    set resolved_at = now(), resolved_by = public.ot_uid(),
        resolution_text = nullif(trim(coalesce(p_text, '')), ''), resolution_url = nullif(trim(coalesce(p_url, '')), '')
    where id = p_comment;
end $$;
grant execute on function public.ot_resolve_comment(uuid, text, text) to authenticated;

create or replace function public.ot_reopen_comment(p_comment uuid) returns void
language plpgsql security definer set search_path = public as $$
declare c public.ot_comments;
begin
  select * into c from public.ot_comments where id = p_comment;
  if not found or not c.needs_action then raise exception 'Este comentário não pede ação'; end if;
  if not public.ot_can_edit(c.workspace_id) then raise exception 'Sem permissão'; end if;
  update public.ot_comments set resolved_at = null, resolved_by = null, resolution_text = null, resolution_url = null where id = p_comment;
end $$;
grant execute on function public.ot_reopen_comment(uuid) to authenticated;

/* ───────────── A tarefa só fecha sem pendências ───────────── */
create or replace function public.ot_tasks_guard_open_items() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  cat public.ot_status_category;
  n_obj int;
  n_cmt int;
begin
  select category into cat from public.ot_statuses where id = new.status_id;
  if cat <> 'done' then return new; end if;
  select count(*) into n_obj from public.ot_task_objectives where task_id = new.id and done_at is null;
  select count(*) into n_cmt from public.ot_comments where task_id = new.id and needs_action and resolved_at is null;
  if n_obj > 0 or n_cmt > 0 then
    raise exception 'Há pendências abertas: % objetivo(s) e % pedido(s) de ação', n_obj, n_cmt;
  end if;
  return new;
end $$;
create or replace trigger tasks_guard_open_items_trg before update of status_id on public.ot_tasks
  for each row when (new.status_id is distinct from old.status_id) execute function public.ot_tasks_guard_open_items();

-- ═════════════ 20261122101900_node_appearance.sql ═════════════
-- Personalização visual da hierarquia: ícone (espaço, pasta, lista) e cor (pasta, lista).
alter table public.ot_spaces  add column if not exists icon  text check (icon  is null or char_length(icon)  <= 40);
alter table public.ot_folders add column if not exists icon  text check (icon  is null or char_length(icon)  <= 40);
alter table public.ot_folders add column if not exists color text check (color is null or char_length(color) <= 20);
alter table public.ot_lists   add column if not exists icon  text check (icon  is null or char_length(icon)  <= 40);
alter table public.ot_lists   add column if not exists color text check (color is null or char_length(color) <= 20);

-- ═════════════ 20261122102000_activity_extended.sql ═════════════
-- Registro automático de atividade (quem mudou o quê) estendido: estimativa, objetivos, pedidos de ação, campos,
-- vínculos, dependências, anexos e subtarefas. Tudo aparece no histórico da tarefa com o autor e a hora.

/* texto legível do valor de um campo personalizado (opção, várias opções ou valor simples) */
create or replace function public.ot_field_value_text(p_field uuid, p_option text, p_value jsonb) returns text
language plpgsql stable security definer set search_path = public as $$
declare opts jsonb; names text;
begin
  select options into opts from public.ot_custom_fields where id = p_field;
  if p_option is not null and p_option <> '' then
    return coalesce((select o ->> 'name' from jsonb_array_elements(coalesce(opts, '[]'::jsonb)) o where o ->> 'id' = p_option limit 1), p_option);
  end if;
  if p_value is null or p_value = 'null'::jsonb then return null; end if;
  if jsonb_typeof(p_value) = 'array' then
    select string_agg(coalesce((select o ->> 'name' from jsonb_array_elements(coalesce(opts, '[]'::jsonb)) o where o ->> 'id' = v), v), ', ')
      into names from jsonb_array_elements_text(p_value) v;
    return names;
  end if;
  return jsonb_build_array(p_value) ->> 0;
end $$;

/* estimativa na tarefa + subtarefa criada (registra no pai) */
create or replace function public.ot_tasks_activity() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    perform public.ot_log_activity(new.id, new.workspace_id, 'created', jsonb_build_object('title', new.title));
    if new.parent_id is not null then
      perform public.ot_log_activity(new.parent_id, new.workspace_id, 'subtask_added', jsonb_build_object('title', new.title, 'task_id', new.id));
    end if;
    return new;
  end if;
  if new.title is distinct from old.title then
    perform public.ot_log_activity(new.id, new.workspace_id, 'title', jsonb_build_object('from', old.title, 'to', new.title));
  end if;
  if new.status_id is distinct from old.status_id then
    perform public.ot_log_activity(new.id, new.workspace_id, 'status', jsonb_build_object('from', old.status_id, 'to', new.status_id));
  end if;
  if new.priority is distinct from old.priority then
    perform public.ot_log_activity(new.id, new.workspace_id, 'priority', jsonb_build_object('from', old.priority, 'to', new.priority));
  end if;
  if new.due_at is distinct from old.due_at then
    perform public.ot_log_activity(new.id, new.workspace_id, 'due', jsonb_build_object('from', old.due_at, 'to', new.due_at));
  end if;
  if new.start_at is distinct from old.start_at then
    perform public.ot_log_activity(new.id, new.workspace_id, 'start', jsonb_build_object('from', old.start_at, 'to', new.start_at));
  end if;
  if new.list_id is distinct from old.list_id then
    perform public.ot_log_activity(new.id, new.workspace_id, 'moved', jsonb_build_object('from', old.list_id, 'to', new.list_id));
  end if;
  if new.estimate_minutes is distinct from old.estimate_minutes then
    perform public.ot_log_activity(new.id, new.workspace_id, 'estimate', jsonb_build_object('from', old.estimate_minutes, 'to', new.estimate_minutes));
  end if;
  return new;
end $$;

/* objetivos */
create or replace function public.ot_objectives_activity() returns trigger
language plpgsql security definer set search_path = public as $$
declare ws uuid;
begin
  if tg_op = 'INSERT' then
    perform public.ot_log_activity(new.task_id, new.workspace_id, 'objective_added', jsonb_build_object('title', new.title));
    return new;
  elsif tg_op = 'UPDATE' then
    if new.done_at is not null and old.done_at is null then
      perform public.ot_log_activity(new.task_id, new.workspace_id, 'objective_done', jsonb_build_object('title', new.title));
    elsif new.done_at is null and old.done_at is not null then
      perform public.ot_log_activity(new.task_id, new.workspace_id, 'objective_reopened', jsonb_build_object('title', new.title));
    end if;
    return new;
  else
    select workspace_id into ws from public.ot_tasks where id = old.task_id;
    if ws is not null then
      perform public.ot_log_activity(old.task_id, ws, 'objective_removed', jsonb_build_object('title', old.title));
    end if;
    return old;
  end if;
end $$;
create or replace trigger objectives_activity_trg after insert or update or delete on public.ot_task_objectives for each row execute function public.ot_objectives_activity();

/* pedidos de ação nos comentários */
create or replace function public.ot_comments_action_activity() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    if new.needs_action then
      perform public.ot_log_activity(new.task_id, new.workspace_id, 'action_requested', jsonb_build_object('user_id', new.action_assignee));
    end if;
  elsif new.needs_action then
    if new.resolved_at is not null and old.resolved_at is null then
      perform public.ot_log_activity(new.task_id, new.workspace_id, 'action_resolved', jsonb_build_object('user_id', new.action_assignee));
    elsif new.resolved_at is null and old.resolved_at is not null then
      perform public.ot_log_activity(new.task_id, new.workspace_id, 'action_reopened', jsonb_build_object('user_id', new.action_assignee));
    end if;
  end if;
  return new;
end $$;
create or replace trigger comments_action_activity_trg after insert or update on public.ot_comments for each row execute function public.ot_comments_action_activity();

/* campos personalizados */
create or replace function public.ot_field_values_activity() returns trigger
language plpgsql security definer set search_path = public as $$
declare f text; v_new text; v_old text; tid uuid; ws uuid; fid uuid;
begin
  if tg_op = 'DELETE' then tid := old.task_id; fid := old.field_id; else tid := new.task_id; fid := new.field_id; end if;
  select workspace_id into ws from public.ot_tasks where id = tid;
  if ws is null then return coalesce(new, old); end if;
  select name into f from public.ot_custom_fields where id = fid;
  if f is null then return coalesce(new, old); end if;
  if tg_op = 'DELETE' then
    v_old := public.ot_field_value_text(fid, to_jsonb(old) ->> 'option_id', to_jsonb(old) -> 'value');
    perform public.ot_log_activity(tid, ws, 'field', jsonb_build_object('field', f, 'from', v_old, 'to', null));
    return old;
  end if;
  v_new := public.ot_field_value_text(fid, to_jsonb(new) ->> 'option_id', to_jsonb(new) -> 'value');
  if tg_op = 'UPDATE' then
    v_old := public.ot_field_value_text(fid, to_jsonb(old) ->> 'option_id', to_jsonb(old) -> 'value');
    if v_old is not distinct from v_new then return new; end if;
  end if;
  perform public.ot_log_activity(tid, ws, 'field', jsonb_build_object('field', f, 'from', v_old, 'to', v_new));
  return new;
end $$;
create or replace trigger field_values_activity_trg after insert or update or delete on public.ot_task_field_values for each row execute function public.ot_field_values_activity();

/* vínculos entre listas */
create or replace function public.ot_links_activity() returns trigger
language plpgsql security definer set search_path = public as $$
declare ws uuid; f text; other_title text; tid uuid; oid uuid; kind text;
begin
  if tg_op = 'INSERT' then
    tid := new.task_id; oid := new.target_id; kind := 'link_added';
  else
    tid := old.task_id; oid := old.target_id; kind := 'link_removed';
  end if;
  select workspace_id into ws from public.ot_tasks where id = tid;
  if ws is null then return coalesce(new, old); end if;
  select title into other_title from public.ot_tasks where id = oid;
  select name into f from public.ot_custom_fields where id = coalesce(new.field_id, old.field_id);
  perform public.ot_log_activity(tid, ws, kind, jsonb_build_object('field', f, 'title', other_title, 'task_id', oid));
  return coalesce(new, old);
end $$;
create or replace trigger links_activity_trg after insert or delete on public.ot_task_links for each row execute function public.ot_links_activity();

/* dependências e relações */
create or replace function public.ot_dependencies_activity() returns trigger
language plpgsql security definer set search_path = public as $$
declare ws uuid; t_pred text; t_succ text; is_related boolean;
begin
  if tg_op = 'INSERT' then
    is_related := coalesce((to_jsonb(new) ->> 'type') = 'related', false);
    select title into t_pred from public.ot_tasks where id = new.predecessor_id;
    select title into t_succ from public.ot_tasks where id = new.successor_id;
    perform public.ot_log_activity(new.successor_id, new.workspace_id, 'dependency_added', jsonb_build_object('role', 'depends_on', 'title', t_pred, 'task_id', new.predecessor_id, 'related', is_related));
    perform public.ot_log_activity(new.predecessor_id, new.workspace_id, 'dependency_added', jsonb_build_object('role', 'blocks', 'title', t_succ, 'task_id', new.successor_id, 'related', is_related));
    return new;
  else
    select workspace_id into ws from public.ot_tasks where id = old.successor_id;
    if ws is not null then
      select title into t_pred from public.ot_tasks where id = old.predecessor_id;
      perform public.ot_log_activity(old.successor_id, ws, 'dependency_removed', jsonb_build_object('title', t_pred, 'task_id', old.predecessor_id));
    end if;
    return old;
  end if;
end $$;
create or replace trigger dependencies_activity_trg after insert or delete on public.ot_task_dependencies for each row execute function public.ot_dependencies_activity();

/* anexos e links */
create or replace function public.ot_attachments_activity() returns trigger
language plpgsql security definer set search_path = public as $$
declare ws uuid;
begin
  if tg_op = 'INSERT' then
    perform public.ot_log_activity(new.task_id, new.workspace_id, 'attachment_added', jsonb_build_object('name', new.name, 'kind', new.kind));
    return new;
  else
    select workspace_id into ws from public.ot_tasks where id = old.task_id;
    if ws is not null then
      perform public.ot_log_activity(old.task_id, ws, 'attachment_removed', jsonb_build_object('name', old.name, 'kind', old.kind));
    end if;
    return old;
  end if;
end $$;
create or replace trigger attachments_activity_trg after insert or delete on public.ot_attachments for each row execute function public.ot_attachments_activity();

-- ═════════════ 20261122102100_archive_tasks.sql ═════════════
-- Arquivar tarefas antes de excluir: a tarefa arquivada some das listas (a RLS esconde), mas fica guardada e pode ser
-- restaurada ou excluída de vez a partir da tela Arquivados. Subtarefas acompanham a tarefa-pai.

alter table public.ot_tasks add column if not exists archived_at timestamptz;
alter table public.ot_tasks add column if not exists archived_by uuid references public.collaborators (id) on delete set null;
create index if not exists ot_tasks_archived_idx on public.ot_tasks (workspace_id, archived_at) where archived_at is not null;

-- tarefas arquivadas não aparecem para ninguém (as funções de estatística são security invoker e já respeitam isso)
drop policy if exists ot_tasks_select on public.ot_tasks;
create policy ot_tasks_select on public.ot_tasks for select to authenticated using (public.ot_is_member(workspace_id) and archived_at is null);

/* ids + todas as subtarefas (descendentes) */
create or replace function public.ot_task_family_down(p_tasks uuid[]) returns setof uuid
language sql stable security definer set search_path = public as $$
  with recursive d as (
    select id from public.ot_tasks where id = any (p_tasks)
    union
    select t.id from public.ot_tasks t join d on t.parent_id = d.id
  ) select id from d
$$;
revoke all on function public.ot_task_family_down(uuid[]) from public, anon, authenticated;

/* arquivar (com as subtarefas) */
create or replace function public.ot_archive_tasks(p_tasks uuid[]) returns integer
language plpgsql security definer set search_path = public as $$
declare n integer;
begin
  with fam as (select id from public.ot_task_family_down(p_tasks) id),
  upd as (
    update public.ot_tasks t set archived_at = now(), archived_by = public.ot_uid()
    from fam
    where t.id = fam.id and t.archived_at is null and public.ot_can_edit(t.workspace_id)
    returning t.id, t.workspace_id
  )
  select count(*) into n from upd;
  insert into public.ot_activity (workspace_id, task_id, actor_id, type, payload)
  select t.workspace_id, t.id, public.ot_uid(), 'archived', '{}'::jsonb
  from public.ot_tasks t where t.id = any (p_tasks) and t.archived_at is not null and public.ot_can_edit(t.workspace_id);
  return coalesce(n, 0);
end $$;
grant execute on function public.ot_archive_tasks(uuid[]) to authenticated;

/* restaurar (traz junto as subtarefas e os "pais" arquivados) */
create or replace function public.ot_restore_tasks(p_tasks uuid[]) returns integer
language plpgsql security definer set search_path = public as $$
declare n integer;
begin
  with recursive up as (
    select id, parent_id from public.ot_tasks where id = any (p_tasks)
    union
    select t.id, t.parent_id from public.ot_tasks t join up on t.id = up.parent_id
  ),
  fam as (
    select id from up
    union
    select id from public.ot_task_family_down(p_tasks) id
  ),
  upd as (
    update public.ot_tasks t set archived_at = null, archived_by = null
    from fam
    where t.id = fam.id and t.archived_at is not null and public.ot_can_edit(t.workspace_id)
    returning t.id
  )
  select count(*) into n from upd;
  return coalesce(n, 0);
end $$;
grant execute on function public.ot_restore_tasks(uuid[]) to authenticated;

/* excluir de vez (somente o que já está arquivado) */
create or replace function public.ot_delete_archived_tasks(p_tasks uuid[]) returns integer
language plpgsql security definer set search_path = public as $$
declare n integer;
begin
  with del as (
    delete from public.ot_tasks t
    where t.id = any (p_tasks) and t.archived_at is not null and public.ot_can_edit(t.workspace_id)
    returning t.id
  )
  select count(*) into n from del;
  return coalesce(n, 0);
end $$;
grant execute on function public.ot_delete_archived_tasks(uuid[]) to authenticated;

/* lista das arquivadas (apenas tarefas principais ou subtarefas arquivadas sozinhas) */
create or replace function public.ot_list_archived_tasks(p_ws uuid)
returns table (id uuid, title text, list_id uuid, list_name text, space_name text, parent_id uuid, archived_at timestamptz, archived_by_name text)
language sql stable security definer set search_path = public as $$
  select t.id, t.title, t.list_id, l.name, s.name, t.parent_id, t.archived_at, p.name
  from public.ot_tasks t
  join public.ot_lists l on l.id = t.list_id
  join public.ot_spaces s on s.id = l.space_id
  left join public.ot_profiles p on p.id = t.archived_by
  left join public.ot_tasks par on par.id = t.parent_id
  where t.workspace_id = p_ws and t.archived_at is not null and public.ot_is_member(p_ws)
    and (par.id is null or par.archived_at is null)
  order by t.archived_at desc
$$;
grant execute on function public.ot_list_archived_tasks(uuid) to authenticated;

-- ═════════════ 20261122102200_task_kind_and_list_views.sql ═════════════
-- Tipo da tarefa (tarefa comum ou marco) e visões salvas de cada lista (nome, configuração, fixar, padrão, privada/compartilhada).

alter table public.ot_tasks add column if not exists kind text not null default 'task' check (kind in ('task', 'milestone'));
create index if not exists ot_tasks_kind_idx on public.ot_tasks (list_id) where kind <> 'task';

create or replace function public.ot_tasks_kind_activity() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.kind is distinct from old.kind then
    perform public.ot_log_activity(new.id, new.workspace_id, 'kind', jsonb_build_object('from', old.kind, 'to', new.kind));
  end if;
  return new;
end $$;
create or replace trigger tasks_kind_activity_trg after update of kind on public.ot_tasks for each row execute function public.ot_tasks_kind_activity();

/* ───────────── Visões salvas ───────────── */
create table if not exists public.ot_list_views (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.ot_workspaces (id) on delete cascade,
  list_id uuid not null references public.ot_lists (id) on delete cascade,
  name text not null check (char_length(trim(name)) between 1 and 60),
  -- tipo da visão (lista, quadro, timeline, calendário) + preferências (grupo, filtro, colunas, subtarefas...)
  config jsonb not null default '{}'::jsonb,
  owner_id uuid not null default public.ot_uid() references public.collaborators (id) on delete cascade,
  visibility text not null default 'shared' check (visibility in ('private', 'shared')),
  is_default boolean not null default false,
  is_pinned boolean not null default false,
  position double precision not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists ot_list_views_list_idx on public.ot_list_views (list_id, position);
-- só uma visão padrão por lista
create unique index if not exists ot_list_views_default_idx on public.ot_list_views (list_id) where is_default;

create or replace function public.ot_list_views_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare ws uuid;
begin
  if tg_op = 'INSERT' then
    select workspace_id into ws from public.ot_lists where id = new.list_id;
    if ws is null then raise exception 'Lista inexistente'; end if;
    new.workspace_id := ws;
  else
    new.workspace_id := old.workspace_id;
    new.list_id := old.list_id;
    new.owner_id := old.owner_id;
  end if;
  new.updated_at := now();
  return new;
end $$;
create or replace trigger list_views_guard_trg before insert or update on public.ot_list_views for each row execute function public.ot_list_views_guard();

/* definir como padrão: desliga a anterior (ou desliga todas) */
create or replace function public.ot_set_default_view(p_view uuid, p_on boolean) returns void
language plpgsql security definer set search_path = public as $$
declare v public.ot_list_views;
begin
  select * into v from public.ot_list_views where id = p_view;
  if v.id is null or not public.ot_can_edit(v.workspace_id) then raise exception 'Sem permissão'; end if;
  if v.visibility = 'private' and v.owner_id <> public.ot_uid() then raise exception 'Sem permissão'; end if;
  update public.ot_list_views set is_default = false where list_id = v.list_id and is_default;
  if p_on then update public.ot_list_views set is_default = true where id = p_view; end if;
end $$;
grant execute on function public.ot_set_default_view(uuid, boolean) to authenticated;

alter table public.ot_list_views enable row level security;
-- vê: membros, exceto as privadas dos outros
create policy ot_list_views_select on public.ot_list_views for select to authenticated
  using (public.ot_is_member(workspace_id) and (visibility = 'shared' or owner_id = public.ot_uid()));
create policy ot_list_views_insert on public.ot_list_views for insert to authenticated
  with check (public.ot_can_edit(workspace_id) and owner_id = public.ot_uid());
-- edita: o dono (privada ou compartilhada) ou administradores nas compartilhadas
create policy ot_list_views_update on public.ot_list_views for update to authenticated
  using (public.ot_can_edit(workspace_id) and (owner_id = public.ot_uid() or (visibility = 'shared' and public.ot_has_role(workspace_id, array['owner', 'admin']::public.ot_member_role[]))))
  with check (public.ot_can_edit(workspace_id));
create policy ot_list_views_delete on public.ot_list_views for delete to authenticated
  using (public.ot_can_edit(workspace_id) and (owner_id = public.ot_uid() or (visibility = 'shared' and public.ot_has_role(workspace_id, array['owner', 'admin']::public.ot_member_role[]))));
-- [F5] publicação feita no fim

-- ═════════════ 20261122102300_review_pins.sql ═════════════
-- Revisão de arquivos: miniatura do quadro do vídeo no pin e anexos enviados dentro de um comentário.
alter table public.ot_comments add column if not exists pin_thumb text
  check (pin_thumb is null or (pin_thumb like 'data:image/jpeg;base64,%' and char_length(pin_thumb) <= 60000));

alter table public.ot_attachments add column if not exists comment_id uuid references public.ot_comments (id) on delete set null;
create index if not exists ot_attachments_comment_idx on public.ot_attachments (comment_id) where comment_id is not null;

-- liga anexos recém-enviados a um comentário (do mesmo autor e da mesma tarefa)
create or replace function public.ot_link_comment_attachments(p_comment uuid, p_attachments uuid[]) returns void
language plpgsql security definer set search_path = public as $$
declare c public.ot_comments;
begin
  select * into c from public.ot_comments where id = p_comment;
  if c.id is null or c.author_id <> public.ot_uid() or not public.ot_can_edit(c.workspace_id) then raise exception 'Sem permissão'; end if;
  update public.ot_attachments set comment_id = p_comment
   where id = any (p_attachments) and task_id = c.task_id and workspace_id = c.workspace_id;
end $$;
grant execute on function public.ot_link_comment_attachments(uuid, uuid[]) to authenticated;

/* ═════════════ Ajustes F5 (depois do porte) ═════════════ */

-- can_edit incorporável (sem SET, avaliado uma vez por consulta)
CREATE OR REPLACE FUNCTION public.ot_can_edit(ws uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY INVOKER AS $$
  SELECT ws IS NOT NULL AND ws = (SELECT public.ot_my_workspace_id())
     AND (SELECT public.ot_my_role()) = ANY (ARRAY['owner', 'admin', 'member']::public.ot_member_role[])
$$;

/* ───────────── Central única de notificações ───────────── */
ALTER TABLE public.notifications DROP CONSTRAINT IF EXISTS notifications_type_check;
ALTER TABLE public.notifications ADD CONSTRAINT notifications_type_check CHECK (type IN (
  'new_opportunity', 'message', 'task', 'contract', 'post_sale',
  'appointment', 'visit_tasting', 'support', 'announcement', 'opentask'
));
ALTER TABLE public.notifications DROP CONSTRAINT IF EXISTS notifications_entity_type_check;
ALTER TABLE public.notifications ADD CONSTRAINT notifications_entity_type_check CHECK (entity_type IS NULL OR entity_type IN (
  'lead', 'contract', 'task', 'appointment', 'placement', 'ticket', 'announcement', 'ot_task'
));

-- Toda notificação do OpenTask (gatilhos e menções do cliente) vira uma linha em public.notifications
CREATE OR REPLACE FUNCTION public.ot_notifications_forward() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  m uuid;
  t_title text;
  t_list uuid;
  actor_name text;
  v_title text;
  v_body text;
  v_key text;
BEGIN
  IF NEW.user_id IS NULL OR NEW.workspace_id IS NULL THEN RETURN NULL; END IF;
  -- nunca avisa a própria pessoa
  IF NEW.actor_id IS NOT NULL AND NEW.user_id = NEW.actor_id THEN RETURN NULL; END IF;
  -- autor = quem está logado (impede gravar aviso em nome de outra pessoa)
  IF NEW.actor_id IS NOT NULL AND NEW.actor_id IS DISTINCT FROM public.ot_uid() THEN RETURN NULL; END IF;

  SELECT w.master_id INTO m FROM public.ot_workspaces w WHERE w.id = NEW.workspace_id;
  -- só dentro do próprio Master, e só para quem tem acesso ao OpenTask
  IF m IS NULL OR m IS DISTINCT FROM public.f5_current_master_id() THEN RETURN NULL; END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.collaborators c
    WHERE c.id = NEW.user_id AND COALESCE(c.master_id, c.id) = m AND public.ot_collab_role(c.id) IS NOT NULL
  ) THEN RETURN NULL; END IF;

  SELECT t.title, t.list_id INTO t_title, t_list FROM public.ot_tasks t WHERE t.id = NEW.task_id;
  SELECT split_part(COALESCE(NULLIF(trim(c.name), ''), c.email, 'Alguém'), ' ', 1) INTO actor_name
    FROM public.collaborators c WHERE c.id = NEW.actor_id;
  actor_name := COALESCE(actor_name, 'Alguém');

  v_title := CASE NEW.type
    WHEN 'assigned' THEN actor_name || ' atribuiu uma tarefa a você'
    WHEN 'due_changed' THEN 'Prazo de tarefa alterado'
    WHEN 'mention' THEN actor_name || ' mencionou você'
    WHEN 'comment' THEN actor_name || ' comentou numa tarefa sua'
    ELSE 'Atualização no OpenTask'
  END;
  v_body := COALESCE(t_title, 'Tarefa');

  v_key := 'ot:' || NEW.type || ':' || COALESCE(NEW.task_id::text, '-') || ':' || CASE
    WHEN NEW.comment_id IS NOT NULL THEN NEW.comment_id::text
    -- arrastar na timeline muda vários prazos seguidos: um aviso por tarefa a cada minuto
    WHEN NEW.type = 'due_changed' THEN to_char(now(), 'YYYYMMDDHH24MI')
    ELSE to_char(clock_timestamp(), 'YYYYMMDDHH24MISSMS')
  END;

  INSERT INTO public.notifications (master_id, recipient_id, type, title, body, entity_type, entity_id, payload, dedupe_key)
  VALUES (
    m, NEW.user_id, 'opentask', v_title, v_body, 'ot_task', NEW.task_id::text,
    COALESCE(NEW.payload, '{}'::jsonb) || jsonb_build_object(
      'kind', NEW.type, 'taskId', NEW.task_id, 'listId', t_list, 'commentId', NEW.comment_id,
      'workspaceId', NEW.workspace_id, 'actorId', NEW.actor_id
    ),
    v_key
  )
  ON CONFLICT (recipient_id, dedupe_key) WHERE dedupe_key IS NOT NULL DO NOTHING;
  RETURN NULL;
END $$;

DROP TRIGGER IF EXISTS ot_notifications_forward_trg ON public.ot_notifications;
CREATE TRIGGER ot_notifications_forward_trg INSTEAD OF INSERT ON public.ot_notifications
  FOR EACH ROW EXECUTE FUNCTION public.ot_notifications_forward();

/* ───────────── Segredos do Google Drive: só o servidor (service role) ───────────── */
REVOKE ALL ON public.ot_storage_secrets FROM anon, authenticated;
REVOKE ALL ON public.ot_drive_folders FROM anon, authenticated;

/* ───────────── Tempo real (sem notificações: elas chegam pela central do F5) ───────────── */
DO $$
DECLARE t text;
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    FOREACH t IN ARRAY ARRAY['ot_tasks', 'ot_task_dependencies', 'ot_task_assignees', 'ot_task_tags', 'ot_comments',
                             'ot_activity', 'ot_task_objectives', 'ot_task_links', 'ot_list_views'] LOOP
      IF NOT EXISTS (SELECT 1 FROM pg_publication_tables WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = t) THEN
        EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', t);
      END IF;
    END LOOP;
  END IF;
END $$;

-- Nada do OpenTask para anônimos
DO $$
DECLARE r record;
BEGIN
  FOR r IN SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename LIKE 'ot\_%' LOOP
    EXECUTE format('REVOKE ALL ON public.%I FROM anon', r.tablename);
  END LOOP;
END $$;
