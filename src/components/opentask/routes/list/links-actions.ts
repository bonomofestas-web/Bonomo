import { z } from "zod";
import { createClient } from "../../shims/supabase-server";
import type { LinkedTask } from "../../lib/tasks-logic";

type Result<T = object> = ({ ok: true } & T) | { ok: false; error: string };
const fail = (error: string) => ({ ok: false as const, error });
const id = z.guid();

type Row = { id: string; title: string; list_id: string; completed_at: string | null; parent: { title: string } | { title: string }[] | null; lists: { name: string } | { name: string }[] | null; statuses: { name: string; color: string; category: string } | { name: string; color: string; category: string }[] | null };
const one = <T,>(v: T | T[] | null): T | null => (Array.isArray(v) ? (v[0] ?? null) : v);
const SELECT_LINKED = "id, title, list_id, completed_at, parent:parent_id(title), lists:ot_lists(name), statuses:ot_statuses(name, color, category)";
function toLinked(r: Row): LinkedTask {
  const l = one(r.lists);
  const s = one(r.statuses);
  return { id: r.id, title: r.title, listId: r.list_id, listName: l?.name ?? "", statusName: s?.name ?? "", statusColor: s?.color ?? "#8a8a99", done: !!r.completed_at || s?.category === "done", parentTitle: one(r.parent)?.title ?? null };
}

/** Busca tarefas para vincular: do mesmo Espaço do campo (e só das listas permitidas, se o campo restringir). */
export async function searchLinkTargetsAction(ws: string, fieldId: string, fromTaskId: string, query: string): Promise<Result<{ items: LinkedTask[] }>> {
  const p = z.object({ ws: id, fieldId: id, fromTaskId: id, query: z.string().max(100) }).safeParse({ ws, fieldId, fromTaskId, query });
  if (!p.success) return fail("Dados inválidos.");
  const supabase = await createClient();
  const { data: field } = await supabase.from("ot_custom_fields").select("list_id, config, type").eq("id", fieldId).eq("workspace_id", ws).maybeSingle();
  if (!field || field.type !== "relation") return fail("Campo não encontrado.");
  const { data: fl } = await supabase.from("ot_lists").select("space_id").eq("id", field.list_id as string).maybeSingle();
  if (!fl) return fail("Lista não encontrada.");
  const { data: spaceLists } = await supabase.from("ot_lists").select("id").eq("space_id", fl.space_id as string).is("archived_at", null);
  let listIds = (spaceLists ?? []).map((l) => l.id as string);
  const allowed = ((field.config as { targetListIds?: string[] } | null)?.targetListIds ?? []).filter(Boolean);
  if (allowed.length) listIds = listIds.filter((l) => allowed.includes(l));
  if (!listIds.length) return { ok: true, items: [] };

  let q = supabase.from("ot_tasks").select(SELECT_LINKED).in("list_id", listIds).neq("id", fromTaskId).order("created_at", { ascending: false }).limit(15);
  const term = p.data.query.trim().replace(/[%_,()]/g, " ");
  if (term) q = q.ilike("title", `%${term}%`);
  const { data } = await q;
  return { ok: true, items: ((data ?? []) as unknown as Row[]).map(toLinked) };
}

/** Define os vínculos de uma tarefa em um campo (compara com o que já existe e grava só a diferença). */
export async function setTaskLinksAction(ws: string, taskId: string, fieldId: string, targetIds: string[]): Promise<Result> {
  const p = z.object({ ws: id, taskId: id, fieldId: id, targetIds: z.array(id).max(200) }).safeParse({ ws, taskId, fieldId, targetIds });
  if (!p.success) return fail("Dados inválidos.");
  const supabase = await createClient();
  const { data: cur, error: e0 } = await supabase.from("ot_task_links").select("target_id").eq("field_id", fieldId).eq("task_id", taskId);
  if (e0) return fail("Não foi possível salvar os vínculos.");
  const have = new Set((cur ?? []).map((r) => r.target_id as string));
  const want = new Set(p.data.targetIds);
  const add = [...want].filter((t) => !have.has(t));
  const remove = [...have].filter((t) => !want.has(t));
  if (remove.length) {
    const { error } = await supabase.from("ot_task_links").delete().eq("field_id", fieldId).eq("task_id", taskId).in("target_id", remove);
    if (error) return fail("Não foi possível salvar os vínculos.");
  }
  if (add.length) {
    const { error } = await supabase.from("ot_task_links").insert(add.map((t) => ({ field_id: fieldId, task_id: taskId, target_id: t })));
    if (error) return fail(/mesmo Espaço/i.test(error.message) ? "Só dá para vincular tarefas do mesmo Espaço." : /não é permitida/i.test(error.message) ? "Essa lista não é permitida neste vínculo." : "Não foi possível salvar os vínculos.");
  }
  return { ok: true };
}