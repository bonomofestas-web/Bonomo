// F5: Rotinas de Projetos. Uma tarefa vira rotina: a estrutura (subtarefas, descrições, objetivos, responsáveis,
// etiquetas, campos e datas relativas) fica guardada como MODELO e uma cópia nova nasce a cada período,
// concluída a anterior ou não. Editar o modelo só muda as próximas cópias. A criação roda no banco (pg_cron).

export type RoutineFrequency = "daily" | "weekly" | "monthly";

export const FREQUENCY_LABEL: Record<RoutineFrequency, string> = { daily: "Todo dia", weekly: "Toda semana", monthly: "Todo mês" };
export const FREQUENCY_SHORT: Record<RoutineFrequency, string> = { daily: "Diária", weekly: "Semanal", monthly: "Mensal" };

/** Nó do modelo (espelha ot_routine_node no banco). */
export type RoutineNode = {
  key: string;
  title: string;
  description: string;
  priority?: string;
  kind?: string;
  estimate_minutes?: number | null;
  all_day?: boolean;
  position?: number;
  start_off?: number | null;
  due_off?: number | null;
  assignees?: string[];
  tags?: string[];
  fields?: Array<{ field_id: string; option_id: string | null; value: unknown }>;
  objectives?: Array<{ title: string; assignee_id: string | null; position: number }>;
  children?: RoutineNode[];
};

export type RoutineTemplate = { version: number; has_anchor: boolean; root: RoutineNode; deps: unknown[] };

export type Routine = {
  id: string;
  title: string;
  frequency: RoutineFrequency;
  nextRunAt: string;
  endsAt: string | null;
  paused: boolean;
  runsCount: number;
  lastRunAt: string | null;
  lastError: string | null;
  listId: string;
  sourceTaskId: string | null;
  /** tarefa escondida que é o modelo da rotina */
  templateTaskId: string | null;
  lastTaskId: string | null;
  /** Espaço / pasta / lista */
  location: string;
  /** quantidade de subtarefas no modelo (todas as profundidades) */
  subtaskCount: number;
  venueId: string | null;
  /** responsáveis marcados no modelo (tarefa e subtarefas) */
  assigneeIds: string[];
  objectiveCount: number;
};

export const ROUTINE_COLUMNS =
  "id, title, frequency, next_run_at, ends_at, paused, runs_count, last_run_at, last_error, list_id, source_task_id, template_task_id, last_task_id, template, lists:ot_lists(name, spaces:ot_spaces(name, venue_id), folders:ot_folders(name))";

type One<T> = T | T[] | null;
const one = <T,>(v: One<T>): T | null => (Array.isArray(v) ? (v[0] ?? null) : v);

export function countNodes(n: RoutineNode | undefined): number {
  return (n?.children ?? []).reduce((acc, c) => acc + 1 + countNodes(c), 0);
}

const walk = (n: RoutineNode | undefined, fn: (x: RoutineNode) => void) => {
  if (!n) return;
  fn(n);
  (n.children ?? []).forEach((c) => walk(c, fn));
};

export function mapRoutine(r: Record<string, unknown>): Routine {
  const list = one(r.lists as One<{ name: string; spaces: One<{ name: string; venue_id: string | null }>; folders: One<{ name: string }> }>);
  const tpl = r.template as RoutineTemplate | null;
  return {
    id: String(r.id),
    title: String(r.title),
    frequency: r.frequency as RoutineFrequency,
    nextRunAt: String(r.next_run_at),
    endsAt: (r.ends_at as string | null) ?? null,
    paused: Boolean(r.paused),
    runsCount: Number(r.runs_count ?? 0),
    lastRunAt: (r.last_run_at as string | null) ?? null,
    lastError: (r.last_error as string | null) ?? null,
    listId: String(r.list_id),
    sourceTaskId: (r.source_task_id as string | null) ?? null,
    templateTaskId: (r.template_task_id as string | null) ?? null,
    lastTaskId: (r.last_task_id as string | null) ?? null,
    location: [one(list?.spaces ?? null)?.name, one(list?.folders ?? null)?.name, list?.name].filter(Boolean).join(" / "),
    subtaskCount: countNodes(tpl?.root),
    venueId: one(list?.spaces ?? null)?.venue_id ?? null,
    assigneeIds: (() => {
      const ids = new Set<string>();
      walk(tpl?.root, (n) => (n.assignees ?? []).forEach((a) => ids.add(a)));
      return [...ids];
    })(),
    objectiveCount: (() => {
      let total = 0;
      walk(tpl?.root, (n) => (total += n.objectives?.length ?? 0));
      return total;
    })(),
  };
}
