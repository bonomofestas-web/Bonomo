import { cache } from "react";
import { createClient } from "../shims/supabase-server";
import { getTree } from "./tree";
import type { ListKind } from "./tree-utils";
import type { Dependency, FieldDef, FieldValue, IncomingLink, LinkedTask, Person, Priority, Recurrence, Status, StatusCategory, Tag, Task } from "./tasks-logic";

export const TASK_COLUMNS =
  "id, list_id, parent_id, kind, title, status_id, priority, start_at, due_at, all_day, estimate_minutes, position, completed_at, recurrence, created_at, cover_url, routine_id, task_assignees:ot_task_assignees(user_id), task_tags:ot_task_tags(tag_id), task_field_values:ot_task_field_values(field_id, option_id, value), task_links:ot_task_links!task_id(field_id, target_id), task_objectives:ot_task_objectives(done_at)";

type Row = {
  id: string;
  list_id: string;
  parent_id: string | null;
  kind?: string | null;
  title: string;
  status_id: string;
  priority: string;
  start_at: string | null;
  due_at: string | null;
  all_day: boolean;
  estimate_minutes: number | null;
  position: number;
  completed_at: string | null;
  recurrence: string | null;
  created_at: string;
  cover_url?: string | null;
  routine_id?: string | null;
  task_assignees?: Array<{ user_id: string }> | null;
  task_tags?: Array<{ tag_id: string }> | null;
  task_field_values?: Array<{ field_id: string; option_id: string | null; value: unknown }> | null;
  task_links?: Array<{ field_id: string; target_id: string }> | null;
  task_objectives?: Array<{ done_at: string | null }> | null;
};

/** F5: falha de consulta vira erro (vai para a tela "Tentar de novo") em vez de lista vazia ou incompleta. */
export function must<T>(res: { data: T; error: { message?: string } | null }, what: string): T {
  if (res.error) throw new Error(`Falha ao carregar ${what}: ${res.error.message ?? "erro desconhecido"}`);
  return res.data;
}

/** Padroniza timestamps do banco ("...+00:00") para o formato ISO do navegador ("...Z"); strings comparáveis. */
const normIso = (v: string | null) => (v ? new Date(v).toISOString() : null);

export function mapTask(r: Row): Task {
  return {
    id: r.id,
    listId: r.list_id,
    parentId: r.parent_id,
    kind: r.kind === "milestone" ? "milestone" : "task",
    title: r.title,
    statusId: r.status_id,
    priority: r.priority as Priority,
    startAt: normIso(r.start_at),
    dueAt: normIso(r.due_at),
    allDay: r.all_day,
    estimateMinutes: r.estimate_minutes,
    position: r.position,
    completedAt: normIso(r.completed_at),
    recurrence: (r.recurrence as Recurrence | null) ?? null,
    assigneeIds: (r.task_assignees ?? []).map((a) => a.user_id),
    tagIds: (r.task_tags ?? []).map((t) => t.tag_id),
    fields: Object.fromEntries((r.task_field_values ?? []).map((v) => [v.field_id, (v.option_id ?? v.value) as FieldValue])),
    links: (r.task_links ?? []).reduce<Record<string, string[]>>((acc, l) => {
      (acc[l.field_id] ??= []).push(l.target_id);
      return acc;
    }, {}),
    objectives: { total: (r.task_objectives ?? []).length, done: (r.task_objectives ?? []).filter((o) => o.done_at).length },
    createdAt: normIso(r.created_at) ?? r.created_at,
    coverUrl: r.cover_url ?? null,
    routineId: r.routine_id ?? null,
  };
}

export type ListInfo = {
  id: string;
  name: string;
  kind: ListKind;
  startsOn: string | null;
  endsOn: string | null;
  spaceId: string;
  folderId: string | null;
  spaceName: string;
  folderName: string | null;
};

/** Uma lista do workspace (para escolher destino ao mover tarefas e listas-alvo de vínculos). */
export type ListRef = { id: string; name: string; spaceId: string; spaceName: string; folderName: string | null; label: string };

export type ListData = {
  list: ListInfo;
  statuses: Status[];
  tasks: Task[];
  tags: Tag[];
  people: Person[];
  fields: FieldDef[];
  /** todas as listas do workspace */
  lists: ListRef[];
  /** informações das tarefas ligadas por campos de vínculo (alvos e origens) */
  linkInfo: Record<string, LinkedTask>;
  /** vínculos recebidos: taskId → quem aponta para ela */
  incoming: Record<string, IncomingLink[]>;
  /** dependências Fim → Início (entram na cascata de datas) */
  deps: Dependency[];
  /** tarefas apenas relacionadas (sem efeito nas datas) */
  relations: Dependency[];
};

const PAGE = 1000; // limite padrão do PostgREST por requisição

export type StorageProviderId = "supabase" | "google-drive" | "none";

/**
 * Anexos de arquivo exigem o Google Drive conectado (regra do produto). "none" = bloqueado até conectar.
 * No F5 não há armazenamento local: sem Drive conectado, anexo de arquivo fica bloqueado (links continuam livres).
 */
export function resolveStorageProvider(driveConnected: boolean): StorageProviderId {
  // sem Drive na unidade, os anexos vão para o armazenamento do F5 (R2 primeiro, Supabase como reserva)
  return driveConnected ? "google-drive" : "supabase";
}

/** F5: o Drive é por unidade; a lista herda a conta vinculada à unidade do espaço. */
export const getStorageProvider = cache(async (workspaceId: string, listId?: string): Promise<StorageProviderId> => {
  const supabase = await createClient();
  const { data } = listId
    ? await supabase.rpc("ot_list_storage_provider", { p_list: listId })
    : await supabase.rpc("ot_workspace_storage_provider", { p_ws: workspaceId });
  return resolveStorageProvider(data === "google-drive");
});

export const getListTags = cache(async (listId: string): Promise<Tag[]> => {
  const supabase = await createClient();
  const data = must(await supabase.from("ot_tags").select("id, name, color").eq("list_id", listId).order("name"), "etiquetas");
  return (data ?? []).map((t) => ({ id: t.id as string, name: t.name as string, color: t.color as string }));
});

export const getWorkspacePeople = cache(async (workspaceId: string): Promise<Person[]> => {
  // F5: pessoas = colaboradores do Master com acesso ao OpenTask (views sobre collaborators)
  const supabase = await createClient();
  const [membersRes, profilesRes] = await Promise.all([
    supabase.from("ot_workspace_members").select("user_id").eq("workspace_id", workspaceId),
    supabase.from("ot_profiles").select("id, name, email, avatar_url"),
  ]);
  const members = must(membersRes, "equipe");
  const profiles = must(profilesRes, "equipe");
  const byId = new Map((profiles ?? []).map((p) => [p.id as string, p]));
  return (members ?? [])
    .map((m) => byId.get(m.user_id as string))
    .filter((p): p is NonNullable<typeof p> => Boolean(p))
    .map((p) => ({ id: p.id as string, name: (p.name as string) || "Sem nome", email: (p.email as string) ?? "", avatarUrl: (p.avatar_url as string | null) ?? null }))
    .sort((a, b) => a.name.localeCompare(b.name, "pt-BR"));
});

/** `treeP`: árvore já pedida pela página (evita consultar a estrutura duas vezes por carregamento). */
export async function getListData(workspaceId: string, listId: string, treeP?: Promise<Awaited<ReturnType<typeof getTree>>>): Promise<ListData | null> {
  const supabase = await createClient();

  const l = must(
    await supabase
      .from("ot_lists")
      .select("id, name, kind, starts_on, ends_on, space_id, folder_id, spaces:ot_spaces(name), folders:ot_folders(name)")
      .eq("id", listId)
      .eq("workspace_id", workspaceId)
      .is("archived_at", null)
      .maybeSingle(),
    "a lista",
  );
  if (!l) return null;

  const [statusRes, fieldRes, tags, people] = await Promise.all([
    supabase.from("ot_statuses").select("id, list_id, name, color, category, position").eq("list_id", listId).order("position"),
    supabase.from("ot_custom_fields").select("id, name, type, config, options").eq("list_id", listId).order("position"),
    getListTags(listId),
    getWorkspacePeople(workspaceId),
  ]);
  must(statusRes, "etapas");
  must(fieldRes, "campos");

  // todas as tarefas da lista, em páginas (listas grandes passam de 1000 linhas)
  const tasks: Task[] = [];
  for (let from = 0; ; from += PAGE) {
    const data = must(
      await supabase
        .from("ot_tasks")
        .select(TASK_COLUMNS)
        .eq("list_id", listId)
        .order("position")
        .order("id")
        .range(from, from + PAGE - 1),
      "tarefas",
    );
    const rows = (data ?? []) as unknown as Row[];
    tasks.push(...rows.map(mapTask));
    if (rows.length < PAGE) break;
  }

  // dependências entre tarefas desta lista
  const deps: Dependency[] = [];
  const relations: Dependency[] = [];
  if (tasks.length) {
    // F5: só as dependências desta lista (antes baixava as do workspace inteiro e filtrava no navegador).
    // Os vínculos são sempre dentro da mesma lista, então basta buscar pelos predecessores daqui.
    const ids = new Set(tasks.map((t) => t.id));
    const idList = [...ids];
    for (let i = 0; i < idList.length; i += 200) {
      const data = must(
        await supabase
          .from("ot_task_dependencies")
          .select("id, predecessor_id, successor_id, lag_days, type")
          .in("predecessor_id", idList.slice(i, i + 200))
          .order("created_at")
          .order("id"),
        "dependências",
      );
      const rows = data ?? [];
      for (const d of rows) {
        if (ids.has(d.predecessor_id as string) && ids.has(d.successor_id as string)) {
          const ty = d.type === "related" || d.type === "SS" || d.type === "FF" ? d.type : "FS";
          const dep: Dependency = { id: d.id as string, predecessorId: d.predecessor_id as string, successorId: d.successor_id as string, lagDays: d.lag_days as number, type: ty };
          (dep.type === "related" ? relations : deps).push(dep);
        }
      }
    }
  }

  // vínculos entre listas: quem a lista aponta e quem aponta para ela
  const linkInfo: Record<string, LinkedTask> = {};
  const incoming: Record<string, IncomingLink[]> = {};
  {
    const ids = tasks.map((t) => t.id);
    const inRows: Array<{ field_id: string; task_id: string; target_id: string }> = [];
    for (let i = 0; i < ids.length; i += 200) {
      const data = must(await supabase.from("ot_task_links").select("field_id, task_id, target_id").in("target_id", ids.slice(i, i + 200)), "vínculos");
      inRows.push(...((data ?? []) as typeof inRows));
    }
    const refIds = new Set<string>(inRows.map((r) => r.task_id));
    for (const t of tasks) for (const arr of Object.values(t.links ?? {})) for (const x of arr) refIds.add(x);
    const refList = [...refIds];
    for (let i = 0; i < refList.length; i += 200) {
      const data = must(
        await supabase
          .from("ot_tasks")
          .select("id, title, list_id, completed_at, parent:parent_id(title), lists:ot_lists(name), statuses:ot_statuses(name, color, category)")
          .in("id", refList.slice(i, i + 200)),
        "tarefas vinculadas",
      );
      for (const r of (data ?? []) as unknown as Array<{ id: string; title: string; list_id: string; completed_at: string | null; parent: { title: string } | { title: string }[] | null; lists: { name: string } | { name: string }[] | null; statuses: { name: string; color: string; category: string } | { name: string; color: string; category: string }[] | null }>) {
        const lst = Array.isArray(r.lists) ? r.lists[0] : r.lists;
        const st = Array.isArray(r.statuses) ? r.statuses[0] : r.statuses;
        linkInfo[r.id] = { id: r.id, title: r.title, listId: r.list_id, listName: lst?.name ?? "", statusName: st?.name ?? "", statusColor: st?.color ?? "#8a8a99", done: !!r.completed_at || st?.category === "done", parentTitle: (Array.isArray(r.parent) ? r.parent[0] : r.parent)?.title ?? null };
      }
    }
    const fieldIds = [...new Set(inRows.map((r) => r.field_id))];
    const defs = new Map<string, { name: string; reverse: string | null }>();
    if (fieldIds.length) {
      const data = must(await supabase.from("ot_custom_fields").select("id, name, config").in("id", fieldIds), "campos de vínculo");
      for (const f of data ?? []) defs.set(f.id as string, { name: f.name as string, reverse: ((f.config as { reverseName?: string } | null)?.reverseName ?? null) });
    }
    for (const r of inRows) {
      const src = linkInfo[r.task_id];
      const d = defs.get(r.field_id);
      if (src && d) (incoming[r.target_id] ??= []).push({ fieldId: r.field_id, fieldName: d.name, reverseName: d.reverse, task: src });
    }
  }

  const tree = await (treeP ?? getTree(workspaceId));
  const lists: ListRef[] = tree.lists.map((x) => {
    const sp = tree.spaces.find((s) => s.id === x.spaceId);
    const fo = x.folderId ? tree.folders.find((f) => f.id === x.folderId) : undefined;
    return { id: x.id, name: x.name, spaceId: x.spaceId, spaceName: sp?.name ?? "", folderName: fo?.name ?? null, label: [sp?.name, fo?.name, x.name].filter(Boolean).join(" / ") };
  });

  return {
    list: {
      id: l.id as string,
      name: l.name as string,
      kind: l.kind as ListKind,
      startsOn: (l.starts_on as string | null) ?? null,
      endsOn: (l.ends_on as string | null) ?? null,
      spaceId: l.space_id as string,
      folderId: (l.folder_id as string | null) ?? null,
      spaceName: ((Array.isArray(l.spaces) ? l.spaces[0] : l.spaces) as { name: string } | null)?.name ?? "",
      folderName: ((Array.isArray(l.folders) ? l.folders[0] : l.folders) as { name: string } | null)?.name ?? null,
    },
    statuses: (statusRes.data ?? []).map((s) => ({
      id: s.id as string,
      listId: s.list_id as string,
      name: s.name as string,
      color: s.color as string,
      category: s.category as StatusCategory,
      position: s.position as number,
    })),
    tasks,
    tags,
    people,
    fields: (fieldRes.data ?? []).map((f) => ({
      id: f.id as string,
      name: f.name as string,
      type: (f.type as FieldDef["type"]) ?? "select",
      config: (f.config as FieldDef["config"]) ?? {},
      options: (f.options as FieldDef["options"]) ?? [],
    })),
    lists,
    linkInfo,
    incoming,
    deps,
    relations,
  };
}
