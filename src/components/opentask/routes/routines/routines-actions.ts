import { z } from "zod";
import { createClient } from "../../shims/supabase-server";
import { mapRoutine, ROUTINE_COLUMNS, type Routine, type RoutineTemplate } from "../../lib/routines";

type Result<T = object> = ({ ok: true } & T) | { ok: false; error: string };
const fail = (error: string) => ({ ok: false as const, error });
const id = z.guid();
const frequency = z.enum(["daily", "weekly", "monthly"]);

/** Rotinas visíveis para o usuário (a RLS já limita ao Master e às unidades dele). */
export async function listRoutinesAction(): Promise<Result<{ routines: Routine[] }>> {
  const supabase = await createClient();
  const { data, error } = await supabase.from("ot_routines").select(ROUTINE_COLUMNS).order("next_run_at");
  if (error) return fail("Não foi possível carregar as rotinas.");
  return { ok: true, routines: (data ?? []).map((r) => mapRoutine(r as Record<string, unknown>)) };
}

export async function getRoutineAction(routineId: string): Promise<Result<{ routine: Routine; template: RoutineTemplate }>> {
  if (!id.safeParse(routineId).success) return fail("Rotina inválida.");
  const supabase = await createClient();
  const { data, error } = await supabase.from("ot_routines").select(ROUTINE_COLUMNS).eq("id", routineId).maybeSingle();
  if (error || !data) return fail("Rotina não encontrada.");
  return { ok: true, routine: mapRoutine(data as Record<string, unknown>), template: (data as { template: RoutineTemplate }).template };
}

/** Transforma a tarefa (principal) em rotina; a estrutura atual vira o modelo. */
export async function createRoutineAction(taskId: string, freq: "daily" | "weekly" | "monthly"): Promise<Result<{ routineId: string }>> {
  const p = z.object({ taskId: id, freq: frequency }).safeParse({ taskId, freq });
  if (!p.success) return fail("Dados inválidos.");
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("ot_routine_create", { p_task: taskId, p_frequency: freq });
  if (error || !data) return fail(error?.message?.includes("Só tarefas principais") ? error.message : "Não foi possível criar a rotina.");
  return { ok: true, routineId: String(data) };
}

export async function updateRoutineAction(
  routineId: string,
  patch: { title?: string; frequency?: "daily" | "weekly" | "monthly"; nextRunAt?: string; endsAt?: string | null; paused?: boolean; template?: RoutineTemplate },
): Promise<Result> {
  const p = z
    .object({
      routineId: id,
      patch: z.object({
        title: z.string().trim().min(1, "Dê um nome à rotina.").max(300).optional(),
        frequency: frequency.optional(),
        nextRunAt: z.string().datetime({ offset: true }).optional(),
        endsAt: z.string().datetime({ offset: true }).nullable().optional(),
        paused: z.boolean().optional(),
        template: z.record(z.string(), z.unknown()).refine((t) => JSON.stringify(t).length < 8_000_000, "Modelo grande demais.").optional(),
      }),
    })
    .safeParse({ routineId, patch });
  if (!p.success) return fail(p.error.issues[0].message);
  const cols: Record<string, unknown> = {};
  const q = p.data.patch;
  if (q.title !== undefined) cols.title = q.title;
  if (q.frequency !== undefined) cols.frequency = q.frequency;
  if (q.nextRunAt !== undefined) cols.next_run_at = q.nextRunAt;
  if (q.endsAt !== undefined) cols.ends_at = q.endsAt;
  if (q.paused !== undefined) cols.paused = q.paused;
  if (q.template !== undefined) cols.template = q.template;
  if (!Object.keys(cols).length) return fail("Nada para atualizar.");
  const supabase = await createClient();
  const { data, error } = await supabase.from("ot_routines").update(cols).eq("id", routineId).select("id");
  if (error || !data?.length) return fail("Você não pode editar esta rotina.");
  return { ok: true };
}

/** Exclui a rotina (as tarefas já criadas ficam). A tarefa de origem deixa de repetir. */
export async function deleteRoutineAction(routineId: string): Promise<Result> {
  if (!id.safeParse(routineId).success) return fail("Rotina inválida.");
  const supabase = await createClient();
  await supabase.from("ot_tasks").update({ recurrence: null }).eq("routine_id", routineId).is("parent_id", null);
  const { data, error } = await supabase.from("ot_routines").delete().eq("id", routineId).select("id");
  if (error || !data?.length) return fail("Você não pode excluir esta rotina.");
  return { ok: true };
}

/** Atualiza o resumo da rotina (nome, contagens) a partir do modelo editado. */
export async function syncRoutineAction(routineId: string): Promise<void> {
  if (!id.safeParse(routineId).success) return;
  const supabase = await createClient();
  await supabase.rpc("ot_routine_sync", { p_routine: routineId });
}

/** Refaz o modelo a partir da tarefa de origem (como ela está agora). */
export async function refreshRoutineAction(routineId: string): Promise<Result> {
  if (!id.safeParse(routineId).success) return fail("Rotina inválida.");
  const supabase = await createClient();
  const { error } = await supabase.rpc("ot_routine_refresh", { p_routine: routineId });
  if (error) return fail(error.message.includes("origem foi apagada") ? error.message : "Não foi possível atualizar o modelo.");
  return { ok: true };
}
