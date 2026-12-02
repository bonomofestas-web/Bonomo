import { z } from "zod";
import { createClient } from "../../shims/supabase-server";
import { applyMoves, loadGraph, syncAncestors } from "../../lib/schedule-server";
import type { Dependency, RelationType, Task } from "../../lib/tasks-logic";
import type { CascadeMode, DateChange } from "../../lib/timeline/cascade";

type Result<T = object> = ({ ok: true } & T) | { ok: false; error: string };
const fail = (error: string) => ({ ok: false as const, error });

const id = z.guid();
const iso = z.string().datetime({ offset: true }).nullable();
const moveSchema = z.object({ id, startAt: iso, dueAt: iso });
const modeSchema = z.enum(["push", "shift", "none"]);

/* ───────────── Reagendar ───────────── */
export async function rescheduleAction(
  ws: string,
  moves: Array<{ id: string; startAt: string | null; dueAt: string | null }>,
  mode: CascadeMode,
): Promise<Result<{ tasks: Task[]; changes: DateChange[]; cascaded: string[] }>> {
  const p = z.object({ ws: id, moves: z.array(moveSchema).min(1).max(500), mode: modeSchema }).safeParse({ ws, moves, mode });
  if (!p.success) return fail("Dados inválidos.");
  const supabase = await createClient();
  const r = await applyMoves(supabase, p.data.moves, p.data.mode);
  if (!r.ok) return r;
  // se mexeu em subtarefas, o pai (que o banco esticou) e as tarefas encadeadas a ele entram na resposta
  const parents = await syncAncestors(supabase, [...new Set([...p.data.moves.map((m) => m.id), ...r.cascaded])]);
  const byId = new Map(r.tasks.map((t) => [t.id, t]));
  for (const t of parents) byId.set(t.id, t);
  return { ...r, tasks: [...byId.values()] };
}

/* ───────────── Dependências ───────────── */
export async function addDependencyAction(
  ws: string,
  predecessorId: string,
  successorId: string,
  lagDays: number,
  mode: CascadeMode,
  type: RelationType = "FS",
): Promise<Result<{ dep: Dependency; tasks: Task[]; cascaded: string[]; changes: DateChange[] }>> {
  const p = z
    .object({ ws: id, predecessorId: id, successorId: id, lagDays: z.number().int().min(-365).max(365), mode: modeSchema, type: z.enum(["FS", "SS", "FF", "related"]) })
    .safeParse({ ws, predecessorId, successorId, lagDays, mode, type });
  if (!p.success) return fail("Dados inválidos.");
  if (predecessorId === successorId) return fail("Uma tarefa não pode depender dela mesma.");

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("ot_task_dependencies")
    .insert({ predecessor_id: predecessorId, successor_id: successorId, lag_days: lagDays, type: p.data.type })
    .select("id, predecessor_id, successor_id, lag_days, type")
    .single();
  if (error || !data) {
    if (/circular/i.test(error?.message ?? "")) return fail("Isso criaria uma dependência circular.");
    if (/mesma lista/i.test(error?.message ?? "")) return fail("Só é possível relacionar tarefas da mesma lista.");
    if (/duplicate|unique/i.test(error?.message ?? "")) return fail("Essas tarefas já estão vinculadas.");
    return fail("Não foi possível criar a dependência.");
  }
  const dep: Dependency = { id: data.id as string, predecessorId: data.predecessor_id as string, successorId: data.successor_id as string, lagDays: data.lag_days as number, type: p.data.type };
  if (p.data.type === "related") return { ok: true, dep, tasks: [], cascaded: [], changes: [] };

  // garante que a sucessora respeite a nova regra (empurra se preciso)
  const { tasks } = await loadGraph(supabase, [predecessorId]);
  const pred = tasks.get(predecessorId);
  if (!pred || p.data.mode === "none") return { ok: true, dep, tasks: [], cascaded: [], changes: [] };
  const r = await applyMoves(supabase, [{ id: predecessorId, startAt: pred.startAt, dueAt: pred.dueAt }], "push");
  if (!r.ok) return { ok: true, dep, tasks: [], cascaded: [], changes: [] };
  // F5: tarefa-pai esticada pelo banco (subtarefa reagendada) volta na resposta, com o que depende dela
  const parents = await syncAncestors(supabase, r.cascaded);
  const byId = new Map(r.tasks.map((t) => [t.id, t]));
  for (const t of parents) byId.set(t.id, t);
  return { ok: true, dep, tasks: [...byId.values()], cascaded: r.cascaded, changes: r.changes };
}

/** Troca o tipo do vínculo (FS/SS/FF/relacionada) e reaplica a regra nas datas. */
export async function setDependencyTypeAction(
  ws: string,
  depId: string,
  type: RelationType,
  mode: CascadeMode,
): Promise<Result<{ tasks: Task[]; cascaded: string[]; changes: DateChange[] }>> {
  const p = z.object({ depId: id, type: z.enum(["FS", "SS", "FF", "related"]), mode: modeSchema }).safeParse({ depId, type, mode });
  if (!p.success) return fail("Dados inválidos.");
  const supabase = await createClient();
  const { data, error } = await supabase.from("ot_task_dependencies").update({ type }).eq("id", depId).eq("workspace_id", ws).select("predecessor_id");
  if (error || !data?.length) return fail(/circular/i.test(error?.message ?? "") ? "Isso criaria uma dependência circular." : "Não foi possível alterar o vínculo.");
  if (type === "related" || mode === "none") return { ok: true, tasks: [], cascaded: [], changes: [] };
  const predId = data[0].predecessor_id as string;
  const { tasks } = await loadGraph(supabase, [predId]);
  const pred = tasks.get(predId);
  if (!pred) return { ok: true, tasks: [], cascaded: [], changes: [] };
  const r = await applyMoves(supabase, [{ id: predId, startAt: pred.startAt, dueAt: pred.dueAt }], "push");
  if (!r.ok) return { ok: true, tasks: [], cascaded: [], changes: [] };
  const parents = await syncAncestors(supabase, r.cascaded);
  const byId = new Map(r.tasks.map((t) => [t.id, t]));
  for (const t of parents) byId.set(t.id, t);
  return { ok: true, tasks: [...byId.values()], cascaded: r.cascaded, changes: r.changes };
}

export async function removeDependencyAction(ws: string, depId: string): Promise<Result> {
  if (!id.safeParse(depId).success) return fail("Dependência inválida.");
  const supabase = await createClient();
  const { data, error } = await supabase.from("ot_task_dependencies").delete().eq("id", depId).eq("workspace_id", ws).select("id");
  if (error || !data?.length) return fail("Não foi possível remover a dependência.");
  return { ok: true };
}

export async function setDependencyLagAction(
  ws: string,
  depId: string,
  lagDays: number,
  mode: CascadeMode,
): Promise<Result<{ tasks: Task[]; cascaded: string[]; changes: DateChange[] }>> {
  const p = z.object({ depId: id, lagDays: z.number().int().min(-365).max(365), mode: modeSchema }).safeParse({ depId, lagDays, mode });
  if (!p.success) return fail("Atraso inválido (use um número de dias entre -365 e 365).");
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("ot_task_dependencies")
    .update({ lag_days: lagDays })
    .eq("id", depId)
    .eq("workspace_id", ws)
    .select("predecessor_id");
  if (error || !data?.length) return fail("Não foi possível alterar o atraso.");
  if (mode === "none") return { ok: true, tasks: [], cascaded: [], changes: [] };

  const predId = data[0].predecessor_id as string;
  const { tasks } = await loadGraph(supabase, [predId]);
  const pred = tasks.get(predId);
  if (!pred) return { ok: true, tasks: [], cascaded: [], changes: [] };
  const r = await applyMoves(supabase, [{ id: predId, startAt: pred.startAt, dueAt: pred.dueAt }], "push");
  return r.ok ? { ok: true, tasks: r.tasks, cascaded: r.cascaded, changes: r.changes } : { ok: true, tasks: [], cascaded: [], changes: [] };
}
