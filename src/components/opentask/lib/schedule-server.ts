import { createClient } from "../shims/supabase-server";
import { mapTask, must, TASK_COLUMNS } from "./tasks";
import type { Task } from "./tasks-logic";
import { planReschedule, type CascadeMode, type DateChange, type Dep, type Move, type SchedTask } from "./timeline/cascade";

export type SchedResult<T = object> = ({ ok: true } & T) | { ok: false; error: string };
const fail = (error: string) => ({ ok: false as const, error });

type Supabase = Awaited<ReturnType<typeof createClient>>;
type EdgeRow = { id: string; predecessor_id: string; successor_id: string; lag_days: number; type: string };

const chunk = <T,>(arr: T[], n = 300) => Array.from({ length: Math.ceil(arr.length / n) }, (_, i) => arr.slice(i * n, i * n + n));

/** Carrega o subgrafo relevante: tudo que está "à frente" das tarefas movidas + os predecessores dessas tarefas. */
export async function loadGraph(supabase: Supabase, startIds: string[]) {
  const nodes = new Set(startIds);
  const edges = new Map<string, EdgeRow>();

  let frontier = [...startIds];
  for (let i = 0; i < 60 && frontier.length; i++) {
    const next: string[] = [];
    for (const part of chunk(frontier)) {
      const data = must(await supabase.from("ot_task_dependencies").select("id, predecessor_id, successor_id, lag_days, type").in("type", ["FS", "SS", "FF"]).in("predecessor_id", part), "dependências");
      for (const e of (data ?? []) as EdgeRow[]) {
        edges.set(e.id, e);
        if (!nodes.has(e.successor_id)) {
          nodes.add(e.successor_id);
          next.push(e.successor_id);
        }
      }
    }
    frontier = next;
  }

  // predecessores das tarefas alcançadas (também restringem o início delas)
  const all = new Set(nodes);
  for (const part of chunk([...nodes])) {
    const data = must(await supabase.from("ot_task_dependencies").select("id, predecessor_id, successor_id, lag_days, type").in("type", ["FS", "SS", "FF"]).in("successor_id", part), "dependências");
    for (const e of (data ?? []) as EdgeRow[]) {
      edges.set(e.id, e);
      all.add(e.predecessor_id);
    }
  }

  const tasks = new Map<string, SchedTask>();
  for (const part of chunk([...all])) {
    const data = must(await supabase.from("ot_tasks").select("id, start_at, due_at, all_day").in("id", part), "datas");
    for (const t of data ?? []) tasks.set(t.id as string, { id: t.id as string, startAt: t.start_at as string | null, dueAt: t.due_at as string | null, allDay: t.all_day as boolean });
  }

  const deps: Dep[] = [...edges.values()].map((e) => ({ predecessorId: e.predecessor_id, successorId: e.successor_id, lagDays: e.lag_days, type: e.type === "SS" || e.type === "FF" ? e.type : "FS" }));
  return { tasks, deps };
}

export async function loadTasks(supabase: Supabase, ids: string[]): Promise<Task[]> {
  const out: Task[] = [];
  for (const part of chunk(ids)) {
    const data = must(await supabase.from("ot_tasks").select(TASK_COLUMNS).in("id", part), "tarefas");
    out.push(...((data ?? []) as never[]).map(mapTask));
  }
  return out;
}

/** Aplica as mudanças de datas (cascata incluída) em uma única transação e devolve as tarefas atualizadas. */
export async function applyMoves(
  supabase: Supabase,
  moves: Move[],
  mode: CascadeMode,
): Promise<SchedResult<{ tasks: Task[]; changes: DateChange[]; cascaded: string[] }>> {
  const { tasks, deps } = await loadGraph(supabase, moves.map((m) => m.id));
  for (const m of moves) if (!tasks.has(m.id)) return fail("Tarefa não encontrada.");

  const plan = planReschedule(tasks, deps, moves, mode);
  if (plan.cycle) return fail("Há uma dependência circular entre estas tarefas.");
  if (plan.changes.length === 0) return { ok: true, tasks: await loadTasks(supabase, moves.map((m) => m.id)), changes: [], cascaded: [] };

  const { error } = await supabase.rpc("ot_apply_task_dates", {
    p_updates: plan.changes.map((c) => ({ id: c.id, start_at: c.startAt, due_at: c.dueAt })),
  });
  if (error) {
    return fail(/início|check/i.test(error.message) ? "O prazo não pode ser antes do início." : "Não foi possível reagendar. Tente novamente.");
  }
  const changedIds = [...new Set([...plan.changes.map((c) => c.id), ...moves.map((m) => m.id)])];
  return { ok: true, tasks: await loadTasks(supabase, changedIds), changes: plan.changes, cascaded: plan.cascaded };
}

/**
 * O prazo do pai acompanha as subtarefas (o banco já estica o pai). Aqui o pai (e os avós) que mudaram
 * também reagendam suas tarefas encadeadas. Devolve as tarefas ancestrais atualizadas (e as encadeadas).
 */
export async function syncAncestors(supabase: Supabase, taskIds: string[]): Promise<Task[]> {
  const out = new Map<string, Task>();
  const seen = new Set<string>();
  for (const start of taskIds) {
    let cur = start;
    for (let depth = 0; depth < 12; depth++) {
      const { data } = await supabase.from("ot_tasks").select("parent_id").eq("id", cur).maybeSingle();
      const pid = (data?.parent_id as string | null) ?? null;
      if (!pid || seen.has(pid)) break;
      seen.add(pid);
      const { data: row } = await supabase.from("ot_tasks").select("start_at, due_at").eq("id", pid).maybeSingle();
      if (!row) break;
      const r = await applyMoves(supabase, [{ id: pid, startAt: row.start_at as string | null, dueAt: row.due_at as string | null }], "push");
      if (r.ok) for (const t of r.tasks) out.set(t.id, t);
      cur = pid;
    }
  }
  return [...out.values()];
}
