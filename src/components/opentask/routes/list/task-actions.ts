import { z } from "zod";
import { createClient } from "../../shims/supabase-server";
import { mapTask, TASK_COLUMNS } from "../../lib/tasks";
import { syncAncestors } from "../../lib/schedule-server";
import type { Tag, Task } from "../../lib/tasks-logic";

type Result<T = object> = ({ ok: true } & T) | { ok: false; error: string };
const fail = (error: string) => ({ ok: false as const, error });

const id = z.guid();
const iso = z.string().datetime({ offset: true }).nullable();
const priority = z.enum(["urgent", "high", "normal", "low", "none"]);
const title = z.string().trim().min(1, "Dê um título à tarefa.").max(300, "O título pode ter no máximo 300 caracteres.");
const recurrence = z.enum(["daily", "weekly", "monthly"]).nullable();
const kind = z.enum(["task", "milestone"]);

const patchSchema = z
  .object({
    title,
    statusId: id,
    priority,
    startAt: iso,
    dueAt: iso,
    allDay: z.boolean(),
    estimateMinutes: z.number().int().min(0).max(100_000).nullable(),
    position: z.number().finite(),
    recurrence,
    kind,
    listId: id,
    // bloco de notas: teto bem alto (dezenas de páginas), só para barrar abuso
    description: z.string().max(2_000_000, "A descrição passou do tamanho máximo."),
    coverUrl: z
      .string()
      .max(2000)
      .refine((u) => u.startsWith("/api/files/") || u.startsWith("https://"), "Imagem inválida para capa.")
      .nullable(),
  })
  .partial()
  .strict();

export type TaskPatch = z.infer<typeof patchSchema>;

function toColumns(p: TaskPatch) {
  const c: Record<string, unknown> = {};
  if (p.title !== undefined) c.title = p.title;
  if (p.statusId !== undefined) c.status_id = p.statusId;
  if (p.priority !== undefined) c.priority = p.priority;
  if (p.startAt !== undefined) c.start_at = p.startAt;
  if (p.dueAt !== undefined) c.due_at = p.dueAt;
  if (p.allDay !== undefined) c.all_day = p.allDay;
  if (p.estimateMinutes !== undefined) c.estimate_minutes = p.estimateMinutes;
  if (p.position !== undefined) c.position = p.position;
  if (p.recurrence !== undefined) c.recurrence = p.recurrence;
  if (p.kind !== undefined) c.kind = p.kind;
  if (p.listId !== undefined) c.list_id = p.listId;
  if (p.description !== undefined) c.description = p.description;
  if (p.coverUrl !== undefined) c.cover_url = p.coverUrl;
  return c;
}

async function reload(taskId: string): Promise<Task | null> {
  const supabase = await createClient();
  const { data } = await supabase.from("ot_tasks").select(TASK_COLUMNS).eq("id", taskId).maybeSingle();
  return data ? mapTask(data as never) : null;
}

const dbError = (message: string) =>
  /pendências abertas/i.test(message)
    ? "Conclua os objetivos e os pedidos de ação pendentes antes de fechar a tarefa."
    : /início|check|tasks_check/i.test(message) ? "O prazo não pode ser antes do início." : "Não foi possível salvar. Tente novamente.";

/* ───────────── Criar ───────────── */
export async function createTaskAction(
  ws: string,
  input: {
    id?: string;
    listId: string;
    parentId?: string | null;
    title: string;
    statusId?: string | null;
    priority?: string;
    assigneeIds?: string[];
    tagIds?: string[];
    startAt?: string | null;
    dueAt?: string | null;
    allDay?: boolean;
    position?: number;
    kind?: "task" | "milestone";
  },
): Promise<Result<{ task: Task; related?: Task[]; warning?: string }>> {
  const p = z
    .object({
      ws: id,
      id: id.optional(),
      listId: id,
      parentId: id.nullable().optional(),
      title,
      statusId: id.nullable().optional(),
      priority: priority.optional(),
      assigneeIds: z.array(id).max(50).optional(),
      tagIds: z.array(id).max(50).optional(),
      startAt: iso.optional(),
      dueAt: iso.optional(),
      allDay: z.boolean().optional(),
      position: z.number().finite().optional(),
      kind: kind.optional(),
    })
    .safeParse({ ws, ...input });
  if (!p.success) return fail(p.error.issues[0].message);
  const v = p.data;

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("ot_tasks")
    .insert({
      ...(v.id ? { id: v.id } : {}),
      list_id: v.listId,
      parent_id: v.parentId ?? null,
      title: v.title,
      status_id: v.statusId ?? null,
      priority: v.priority ?? "none",
      start_at: v.startAt ?? null,
      due_at: v.dueAt ?? null,
      all_day: v.allDay ?? true,
      position: v.position ?? Date.now(),
      kind: v.kind ?? "task",
    })
    .select("id")
    .single();
  if (error || !data) return fail(dbError(error?.message ?? ""));
  const taskId = data.id as string;

  // F5: falha ao gravar responsável/etiqueta vira aviso (antes era ignorada em silêncio)
  let warning: string | undefined;
  if (v.assigneeIds?.length) {
    const r = await supabase.from("ot_task_assignees").insert(v.assigneeIds.map((u) => ({ task_id: taskId, user_id: u })));
    if (r.error) warning = "Tarefa criada, mas o responsável não foi salvo.";
  }
  if (v.tagIds?.length) {
    const r = await supabase.from("ot_task_tags").insert(v.tagIds.map((t) => ({ task_id: taskId, tag_id: t })));
    if (r.error) warning = "Tarefa criada, mas a etiqueta não foi salva.";
  }

  const task = await reload(taskId);
  if (!task) return fail("Tarefa criada, mas não foi possível carregá-la.");
  // subtarefa com datas: o pai (esticado pelo banco) e o que depende dele voltam na resposta
  const related = v.parentId && (v.startAt || v.dueAt) ? await syncAncestors(supabase, [taskId]) : undefined;
  return { ok: true, task, related, warning };
}

/* ───────────── Atualizar ───────────── */
export async function updateTaskAction(ws: string, taskId: string, patch: TaskPatch): Promise<Result<{ task: Task; related?: Task[] }>> {
  const p = z.object({ ws: id, taskId: id, patch: patchSchema }).safeParse({ ws, taskId, patch });
  if (!p.success) return fail(p.error.issues[0].message);
  const cols = toColumns(p.data.patch);
  if (Object.keys(cols).length === 0) return fail("Nada para atualizar.");

  const supabase = await createClient();
  const { data, error } = await supabase.from("ot_tasks").update(cols).eq("id", taskId).select("id");
  if (error) return fail(dbError(error.message));
  if (!data?.length) return fail("Você não tem permissão para editar esta tarefa.");

  const task = await reload(taskId);
  if (!task) return fail("Não foi possível recarregar a tarefa.");
  const related = task.parentId && (cols.start_at !== undefined || cols.due_at !== undefined) ? await syncAncestors(supabase, [taskId]) : undefined;
  return { ok: true, task, related };
}

export async function setAssigneesAction(ws: string, taskId: string, userIds: string[]): Promise<Result> {
  const p = z.object({ ws: id, taskId: id, userIds: z.array(id).max(50) }).safeParse({ ws, taskId, userIds });
  if (!p.success) return fail("Dados inválidos.");
  const supabase = await createClient();
  const { data: cur, error: e0 } = await supabase.from("ot_task_assignees").select("user_id").eq("task_id", taskId);
  if (e0) return fail("Não foi possível atribuir.");
  const have = new Set((cur ?? []).map((r) => r.user_id as string));
  const want = new Set(p.data.userIds);
  const add = [...want].filter((u) => !have.has(u));
  const remove = [...have].filter((u) => !want.has(u));
  if (remove.length) {
    const { error } = await supabase.from("ot_task_assignees").delete().eq("task_id", taskId).in("user_id", remove);
    if (error) return fail("Não foi possível atribuir.");
  }
  if (add.length) {
    const { error } = await supabase.from("ot_task_assignees").insert(add.map((u) => ({ task_id: taskId, user_id: u })));
    if (error) return fail("Não foi possível atribuir.");
  }
  return { ok: true };
}

export async function setTagsAction(ws: string, taskId: string, tagIds: string[]): Promise<Result> {
  const p = z.object({ ws: id, taskId: id, tagIds: z.array(id).max(50) }).safeParse({ ws, taskId, tagIds });
  if (!p.success) return fail("Dados inválidos.");
  const supabase = await createClient();
  const { data: cur, error: e0 } = await supabase.from("ot_task_tags").select("tag_id").eq("task_id", taskId);
  if (e0) return fail("Não foi possível salvar as tags.");
  const have = new Set((cur ?? []).map((r) => r.tag_id as string));
  const want = new Set(p.data.tagIds);
  const add = [...want].filter((t) => !have.has(t));
  const remove = [...have].filter((t) => !want.has(t));
  if (remove.length) {
    const { error } = await supabase.from("ot_task_tags").delete().eq("task_id", taskId).in("tag_id", remove);
    if (error) return fail("Não foi possível salvar as tags.");
  }
  if (add.length) {
    const { error } = await supabase.from("ot_task_tags").insert(add.map((t) => ({ task_id: taskId, tag_id: t })));
    if (error) return fail("Não foi possível salvar as tags.");
  }
  return { ok: true };
}

export async function createTagAction(ws: string, listId: string, name: string, color: string): Promise<Result<{ tag: Tag }>> {
  const p = z
    .object({ ws: id, listId: id, name: z.string().trim().min(1, "Dê um nome à tag.").max(40), color: z.string().min(1).max(20) })
    .safeParse({ ws, listId, name, color });
  if (!p.success) return fail(p.error.issues[0].message);
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("ot_tags")
    .insert({ list_id: p.data.listId, name: p.data.name, color: p.data.color })
    .select("id, name, color")
    .single();
  if (error) {
    // já existe uma tag com esse nome nesta lista (sem diferenciar maiúsculas): reaproveita
    const { data: existing } = await supabase.from("ot_tags").select("id, name, color").eq("list_id", p.data.listId).ilike("name", p.data.name).maybeSingle();
    if (existing) return { ok: true, tag: { id: existing.id as string, name: existing.name as string, color: existing.color as string } };
    return fail("Não foi possível criar a tag.");
  }
  return { ok: true, tag: { id: data.id as string, name: data.name as string, color: data.color as string } };
}

/** Uma tarefa atualizada (usada pelo tempo real). null se não existe mais ou não está visível. */
export async function getTaskAction(ws: string, taskId: string): Promise<Result<{ task: Task | null }>> {
  if (!id.safeParse(taskId).success) return fail("Tarefa inválida.");
  const supabase = await createClient();
  const { data, error } = await supabase.from("ot_tasks").select(TASK_COLUMNS).eq("id", taskId).eq("workspace_id", ws).maybeSingle();
  // F5: erro de rede não pode parecer "tarefa sumiu" (o tempo real tirava a tarefa da tela)
  if (error) return fail("Não foi possível atualizar a tarefa.");
  return { ok: true, task: data ? mapTask(data as never) : null };
}

/** F5: ids das tarefas visíveis da lista (reconciliação leve do tempo real). */
export async function listTaskIdsAction(ws: string, listId: string, from = 0): Promise<Result<{ ids: string[] }>> {
  if (!id.safeParse(listId).success) return fail("Lista inválida.");
  const supabase = await createClient();
  const { data, error } = await supabase.from("ot_tasks").select("id").eq("list_id", listId).eq("workspace_id", ws).order("id").range(from, from + 999);
  if (error) return fail("Falha ao sincronizar.");
  return { ok: true, ids: (data ?? []).map((r) => r.id as string) };
}

/** Duplica a tarefa (com subtarefas, tags, responsáveis e campos). */
export async function duplicateTaskAction(_ws: string, taskId: string): Promise<Result<{ tasks: Task[] }>> {
  if (!id.safeParse(taskId).success) return fail("Tarefa inválida.");
  const supabase = await createClient();
  const { data: ids, error } = await supabase.rpc("ot_duplicate_task", { p_task: taskId });
  if (error || !Array.isArray(ids)) return fail("Não foi possível duplicar a tarefa.");
  const { data } = await supabase.from("ot_tasks").select(TASK_COLUMNS).in("id", ids as string[]);
  const byId = new Map(((data ?? []) as never[]).map(mapTask).map((t) => [t.id, t]));
  return { ok: true, tasks: (ids as string[]).map((i) => byId.get(i)).filter((t): t is Task => !!t) };
}

/* ───────────── Em lote ───────────── */
export async function bulkUpdateAction(ws: string, taskIds: string[], patch: TaskPatch): Promise<Result<{ tasks: Task[] }>> {
  const p = z.object({ ws: id, taskIds: z.array(id).min(1).max(1000), patch: patchSchema }).safeParse({ ws, taskIds, patch });
  if (!p.success) return fail("Dados inválidos.");
  const cols = toColumns(p.data.patch);
  if (Object.keys(cols).length === 0) return fail("Nada para atualizar.");
  const supabase = await createClient();
  const { data, error } = await supabase.from("ot_tasks").update(cols).in("id", taskIds).select(TASK_COLUMNS);
  if (error) return fail(dbError(error.message));
  return { ok: true, tasks: ((data ?? []) as never[]).map(mapTask) };
}

export async function deleteTasksAction(ws: string, taskIds: string[]): Promise<Result> {
  const p = z.object({ ws: id, taskIds: z.array(id).min(1).max(1000) }).safeParse({ ws, taskIds });
  if (!p.success) return fail("Dados inválidos.");
  const supabase = await createClient();
  // "excluir" agora arquiva: a tarefa (e as subtarefas) saem da lista, mas ficam em Arquivados
  const { data, error } = await supabase.rpc("ot_archive_tasks", { p_tasks: taskIds });
  if (error || !data) return fail("Não foi possível arquivar.");
  return { ok: true };
}

/** Atribuição/tags em lote (adiciona ou remove em todas as tarefas). */
export async function bulkAssigneeAction(ws: string, taskIds: string[], userId: string, mode: "add" | "remove"): Promise<Result> {
  const p = z.object({ ws: id, taskIds: z.array(id).min(1).max(1000), userId: id }).safeParse({ ws, taskIds, userId });
  if (!p.success) return fail("Dados inválidos.");
  const supabase = await createClient();
  if (mode === "add") {
    const { error } = await supabase
      .from("ot_task_assignees")
      .upsert(taskIds.map((t) => ({ task_id: t, user_id: userId })), { onConflict: "task_id,user_id", ignoreDuplicates: true });
    if (error) return fail("Não foi possível atribuir.");
  } else {
    const { error } = await supabase.from("ot_task_assignees").delete().in("task_id", taskIds).eq("user_id", userId);
    if (error) return fail("Não foi possível remover a atribuição.");
  }
  return { ok: true };
}

export async function bulkTagAction(ws: string, taskIds: string[], tagId: string, mode: "add" | "remove"): Promise<Result> {
  const p = z.object({ ws: id, taskIds: z.array(id).min(1).max(1000), tagId: id }).safeParse({ ws, taskIds, tagId });
  if (!p.success) return fail("Dados inválidos.");
  const supabase = await createClient();
  if (mode === "add") {
    const { error } = await supabase
      .from("ot_task_tags")
      .upsert(taskIds.map((t) => ({ task_id: t, tag_id: tagId })), { onConflict: "task_id,tag_id", ignoreDuplicates: true });
    if (error) return fail("Não foi possível adicionar a tag.");
  } else {
    const { error } = await supabase.from("ot_task_tags").delete().in("task_id", taskIds).eq("tag_id", tagId);
    if (error) return fail("Não foi possível remover a tag.");
  }
  return { ok: true };
}
