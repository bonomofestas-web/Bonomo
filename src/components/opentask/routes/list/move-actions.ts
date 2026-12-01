import { revalidatePath } from "../../shims/next-cache";
import { z } from "zod";
import { createClient } from "../../shims/supabase-server";

export type MoveLoss = { kind: string; label: string; detail: string | null };
export type MoveReport = {
  destination: string;
  tasks: Array<{ id: string; title: string; statusFrom: string; statusTo: string | null; statusChanged: boolean; lost: MoveLoss[] }>;
  lostCount: number;
  applied: boolean;
  moved?: number;
};
type Result<T = object> = ({ ok: true } & T) | { ok: false; error: string };
const id = z.guid();

/** Mostra o que muda/se perde (apply = false) ou move de verdade (apply = true) as tarefas (e subtarefas) para outra lista. */
export async function moveTasksAction(ws: string, taskIds: string[], listId: string, apply: boolean): Promise<Result<{ report: MoveReport }>> {
  const p = z.object({ ws: id, taskIds: z.array(id).min(1).max(500), listId: id }).safeParse({ ws, taskIds, listId });
  if (!p.success) return { ok: false, error: "Dados inválidos." };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("ot_move_tasks", { p_tasks: taskIds, p_list: listId, p_apply: apply });
  if (error || !data) {
    return { ok: false, error: /outro workspace/i.test(error?.message ?? "") ? "O destino pertence a outra conta." : "Não foi possível mover. Tente novamente." };
  }
  if (apply) revalidatePath(`/w/${ws}`, "layout");
  return { ok: true, report: data as MoveReport };
}