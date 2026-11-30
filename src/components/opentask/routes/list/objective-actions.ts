import { z } from "zod";
import { createClient } from "../../shims/supabase-server";
import { mapComment, mapObjective, type TaskComment, type TaskObjective } from "../../lib/task-detail";

type Result<T = object> = ({ ok: true } & T) | { ok: false; error: string };
const fail = (error: string) => ({ ok: false as const, error });
const id = z.guid();
const title = z.string().trim().min(1, "Descreva o objetivo.").max(300, "O objetivo pode ter no máximo 300 caracteres.");

/* ───────────── Objetivos da tarefa ───────────── */
export async function addObjectiveAction(ws: string, taskId: string, input: { title: string; assigneeId?: string | null }): Promise<Result<{ objective: TaskObjective }>> {
  const p = z.object({ ws: id, taskId: id, title, assigneeId: id.nullable().optional() }).safeParse({ ws, taskId, title: input.title, assigneeId: input.assigneeId ?? null });
  if (!p.success) return fail(p.error.issues[0].message);
  const supabase = await createClient();
  const { data: last } = await supabase.from("ot_task_objectives").select("position").eq("task_id", taskId).order("position", { ascending: false }).limit(1).maybeSingle();
  const { data, error } = await supabase
    .from("ot_task_objectives")
    .insert({ task_id: taskId, title: p.data.title, assignee_id: p.data.assigneeId ?? null, position: ((last?.position as number | undefined) ?? 0) + 1000 })
    .select("*")
    .single();
  if (error || !data) return fail("Não foi possível adicionar o objetivo.");
  return { ok: true, objective: mapObjective(data) };
}

export async function updateObjectiveAction(
  ws: string,
  objectiveId: string,
  patch: { title?: string; assigneeId?: string | null; done?: boolean },
): Promise<Result<{ objective: TaskObjective }>> {
  const p = z.object({ objectiveId: id, title: title.optional(), assigneeId: id.nullable().optional(), done: z.boolean().optional() }).safeParse({ objectiveId, ...patch });
  if (!p.success) return fail(p.error.issues[0].message);
  const cols: Record<string, unknown> = {};
  if (p.data.title !== undefined) cols.title = p.data.title;
  if (p.data.assigneeId !== undefined) cols.assignee_id = p.data.assigneeId;
  if (p.data.done !== undefined) cols.done_at = p.data.done ? new Date().toISOString() : null;
  if (Object.keys(cols).length === 0) return fail("Nada para atualizar.");
  const supabase = await createClient();
  const { data, error } = await supabase.from("ot_task_objectives").update(cols).eq("id", objectiveId).eq("workspace_id", ws).select("*");
  if (error || !data?.length) return fail("Não foi possível salvar o objetivo.");
  return { ok: true, objective: mapObjective(data[0]) };
}

export async function deleteObjectiveAction(ws: string, objectiveId: string): Promise<Result> {
  if (!id.safeParse(objectiveId).success) return fail("Objetivo inválido.");
  const supabase = await createClient();
  const { data, error } = await supabase.from("ot_task_objectives").delete().eq("id", objectiveId).eq("workspace_id", ws).select("id");
  if (error || !data?.length) return fail("Não foi possível remover o objetivo.");
  return { ok: true };
}

/* ───────────── Comentários que pedem ação ───────────── */
export async function resolveCommentAction(ws: string, commentId: string, text: string, url: string): Promise<Result<{ comment: TaskComment }>> {
  const p = z
    .object({ commentId: id, text: z.string().trim().max(2000), url: z.string().trim().max(1000) })
    .safeParse({ commentId, text, url });
  if (!p.success) return fail("Resposta inválida.");
  if (p.data.url && !/^https?:\/\//i.test(p.data.url)) return fail("O link precisa começar com http:// ou https://");
  const supabase = await createClient();
  const { error } = await supabase.rpc("ot_resolve_comment", { p_comment: commentId, p_text: p.data.text || null, p_url: p.data.url || null });
  if (error) return fail(/Só quem recebeu/i.test(error.message) ? "Só quem recebeu o pedido, quem pediu ou um administrador pode marcar como feito." : "Não foi possível marcar como feito.");
  const { data } = await supabase.from("ot_comments").select("*").eq("id", commentId).eq("workspace_id", ws).maybeSingle();
  return data ? { ok: true, comment: mapComment(data) } : fail("Comentário não encontrado.");
}

export async function reopenCommentAction(ws: string, commentId: string): Promise<Result<{ comment: TaskComment }>> {
  if (!id.safeParse(commentId).success) return fail("Comentário inválido.");
  const supabase = await createClient();
  const { error } = await supabase.rpc("ot_reopen_comment", { p_comment: commentId });
  if (error) return fail("Não foi possível reabrir.");
  const { data } = await supabase.from("ot_comments").select("*").eq("id", commentId).eq("workspace_id", ws).maybeSingle();
  return data ? { ok: true, comment: mapComment(data) } : fail("Comentário não encontrado.");
}