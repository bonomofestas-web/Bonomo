// Tipos e lógica pura das tarefas (filtros, agrupamento, ordenação). Sem dependências de servidor.
import { addDays, isBefore, startOfDay } from "date-fns";
import { PRIORITIES, type Priority } from "../ux-repositorio/priorities";
import { normalize } from "../ux-repositorio/select";

export type { Priority };
export type StatusCategory = "todo" | "doing" | "done";
export type Recurrence = "daily" | "weekly" | "monthly";

/** Vínculo entre duas tarefas da MESMA lista: "FS" = dependência Fim → Início (com cascata); "related" = só relacionada. */
/** FS = termina → começa; SS = começa → começa; FF = termina → termina; related = só relação (sem datas). */
export type ScheduleLinkType = "FS" | "SS" | "FF";
export type RelationType = ScheduleLinkType | "related";
export const isScheduleLink = (t: RelationType): t is ScheduleLinkType => t !== "related";
/** Tarefa `a` é ancestral (pai, avô…) de `b`? */
export function isAncestor(tasks: Array<{ id: string; parentId: string | null }>, a: string, b: string): boolean {
  const byId = new Map(tasks.map((t) => [t.id, t]));
  let cur = byId.get(b)?.parentId ?? null;
  for (let i = 0; cur && i < 50; i++) {
    if (cur === a) return true;
    cur = byId.get(cur)?.parentId ?? null;
  }
  return false;
}
export type Dependency = { id: string; predecessorId: string; successorId: string; lagDays: number; type: RelationType };

export type Status = { id: string; listId: string; name: string; color: string; category: StatusCategory; position: number };
export type Tag = { id: string; name: string; color: string };
export type Person = { id: string; name: string; email: string; avatarUrl: string | null };
export type FieldOption = { id: string; name: string; color: string };
export type FieldType = "text" | "longtext" | "number" | "money" | "select" | "multiselect" | "checkbox" | "date" | "people" | "email" | "phone" | "url" | "rating" | "progress" | "relation";
export type FieldConfig = { max?: number; unit?: string; /** vínculo: listas permitidas (vazio = qualquer lista do Espaço) */ targetListIds?: string[]; /** vínculo: nome do lado inverso, ex. "Bugs vinculados" */ reverseName?: string };

/** Tarefa ligada por um campo de vínculo (de qualquer lista do mesmo Espaço). */
export type LinkedTask = { id: string; title: string; listId: string; listName: string; statusName: string; statusColor: string; done: boolean; parentTitle?: string | null };
/** Vínculo recebido: outra tarefa aponta para esta por um campo de vínculo. */
export type IncomingLink = { fieldId: string; fieldName: string; reverseName: string | null; task: LinkedTask };
/** Campo personalizado de uma lista (ex.: "Classificação"). */
export type FieldDef = { id: string; name: string; type: FieldType; config: FieldConfig; options: FieldOption[] };
/** Valor de um campo: select = id da opção; multiselect/people = lista de ids; number/money/rating/progress = número; checkbox = boolean; demais = texto. */
export type FieldValue = string | number | boolean | string[];

/** Tipo da tarefa: comum ou marco (entrega/data importante, sem duração). */
export type TaskKind = "task" | "milestone";

export type Task = {
  id: string;
  /** padrão "task" (colunas novas podem vir ausentes de dados antigos) */
  kind?: TaskKind;
  listId: string;
  parentId: string | null;
  title: string;
  statusId: string;
  priority: Priority;
  startAt: string | null;
  dueAt: string | null;
  allDay: boolean;
  estimateMinutes: number | null;
  position: number;
  completedAt: string | null;
  recurrence: Recurrence | null;
  assigneeIds: string[];
  tagIds: string[];
  /** valores dos campos personalizados: fieldId → valor (ver FieldValue) */
  fields: Record<string, FieldValue>;
  /** campos de vínculo: fieldId → ids das tarefas ligadas */
  links?: Record<string, string[]>;
  /** objetivos (checklist): total e feitos */
  objectives?: { total: number; done: number };
  createdAt: string;
  /** F5: capa (thumbnail no Kanban): imagem da própria tarefa */
  coverUrl?: string | null;
  /** F5: rotina de que a tarefa faz parte (origem ou cópia criada por ela) */
  routineId?: string | null;
};

/**
 * O prazo do pai acompanha as subtarefas: o pai (e os avós) só ESTICAM (início = menor, prazo = maior).
 * Espelha o gatilho do banco para a tela atualizar na hora. Devolve só as tarefas que mudaram.
 */
export function extendAncestors(tasks: Task[], changedIds: string[]): Task[] {
  const byId = new Map(tasks.map((t) => [t.id, t]));
  const out = new Map<string, Task>();
  const queue = [...changedIds];
  for (let guard = 0; queue.length && guard < 5000; guard++) {
    const id = queue.shift()!;
    const t = out.get(id) ?? byId.get(id);
    if (!t?.parentId) continue;
    const p = out.get(t.parentId) ?? byId.get(t.parentId);
    if (!p) continue;
    const cs = t.startAt ?? t.dueAt;
    const cd = t.dueAt ?? t.startAt;
    let ns = p.startAt;
    let nd = p.dueAt;
    if (cd && (!p.dueAt || cd > p.dueAt)) nd = cd;
    if (cs && (!p.startAt || cs < p.startAt)) ns = cs;
    if (ns !== p.startAt || nd !== p.dueAt) {
      out.set(p.id, { ...p, startAt: ns, dueAt: nd });
      queue.push(p.id);
    }
  }
  return [...out.values()];
}

/* ───────────── Datas ───────────── */
export const dueDate = (t: Pick<Task, "dueAt">) => (t.dueAt ? new Date(t.dueAt) : null);
export const startDate = (t: Pick<Task, "startAt">) => (t.startAt ? new Date(t.startAt) : null);

/** Atrasada: não concluída e com prazo vencido (tarefas de dia inteiro vencem só no dia seguinte). */
export function isOverdue(t: Pick<Task, "dueAt" | "allDay" | "completedAt">, now = new Date()): boolean {
  if (!t.dueAt || t.completedAt) return false;
  const due = new Date(t.dueAt);
  return t.allDay ? isBefore(startOfDay(due), startOfDay(now)) : isBefore(due, now);
}

/* ───────────── Filtros ───────────── */
export type DueFilter = "overdue" | "today" | "week" | "none" | null;

export type Filters = {
  query: string;
  statusIds: string[];
  /** ids de pessoas; "none" = sem responsável */
  assigneeIds: string[];
  priorities: Priority[];
  tagIds: string[];
  due: DueFilter;
  showCompleted: boolean;
};

export const EMPTY_FILTERS: Filters = {
  query: "",
  statusIds: [],
  assigneeIds: [],
  priorities: [],
  tagIds: [],
  due: null,
  showCompleted: true,
};

export function activeFilterCount(f: Filters): number {
  return (
    (f.query.trim() ? 1 : 0) +
    (f.statusIds.length ? 1 : 0) +
    (f.assigneeIds.length ? 1 : 0) +
    (f.priorities.length ? 1 : 0) +
    (f.tagIds.length ? 1 : 0) +
    (f.due ? 1 : 0) +
    (f.showCompleted ? 0 : 1)
  );
}

export function matchesFilters(t: Task, f: Filters, now = new Date()): boolean {
  if (!f.showCompleted && t.completedAt) return false;
  if (f.statusIds.length && !f.statusIds.includes(t.statusId)) return false;
  if (f.priorities.length && !f.priorities.includes(t.priority)) return false;
  if (f.tagIds.length && !t.tagIds.some((id) => f.tagIds.includes(id))) return false;
  if (f.assigneeIds.length) {
    const wantsNone = f.assigneeIds.includes("none");
    const hit = t.assigneeIds.some((id) => f.assigneeIds.includes(id));
    if (!(hit || (wantsNone && t.assigneeIds.length === 0))) return false;
  }
  if (f.due) {
    const due = dueDate(t);
    if (f.due === "none") {
      if (due) return false;
    } else if (!due) return false;
    else if (f.due === "overdue") {
      if (!isOverdue(t, now)) return false;
    } else if (f.due === "today") {
      if (startOfDay(due).getTime() !== startOfDay(now).getTime()) return false;
    } else if (f.due === "week") {
      // "Próximos 7 dias": de hoje até daqui a 6 dias (inclusive)
      const end = addDays(startOfDay(now), 7);
      if (isBefore(due, startOfDay(now)) || !isBefore(due, end)) return false;
    }
  }
  const q = normalize(f.query.trim());
  if (q && !normalize(t.title).includes(q)) return false;
  return true;
}

/**
 * Tarefas visíveis considerando subtarefas: uma tarefa aparece se ela ou algum
 * descendente passa nos filtros (assim a busca por uma subtarefa mostra o pai).
 */
export function visibleTaskIds(tasks: Task[], f: Filters, now = new Date()): Set<string> {
  const byId = new Map(tasks.map((t) => [t.id, t]));
  const visible = new Set<string>();
  for (const t of tasks) {
    if (!matchesFilters(t, f, now)) continue;
    let cur: Task | undefined = t;
    while (cur && !visible.has(cur.id)) {
      visible.add(cur.id);
      cur = cur.parentId ? byId.get(cur.parentId) : undefined;
    }
  }
  return visible;
}

/* ───────────── Ordenação ───────────── */
export type SortBy = "manual" | "due" | "priority" | "title" | "created";
export type SortDir = "asc" | "desc";

const prioRank = (p: Priority) => PRIORITIES.find((x) => x.value === p)?.rank ?? 4;

export function sortTasks(tasks: Task[], by: SortBy, dir: SortDir = "asc"): Task[] {
  const sign = dir === "asc" ? 1 : -1;
  const cmp = (a: Task, b: Task): number => {
    switch (by) {
      case "manual":
        return a.position - b.position;
      case "due": {
        // sem prazo sempre por último, independente da direção
        if (!a.dueAt && !b.dueAt) return a.position - b.position;
        if (!a.dueAt) return 2 * sign;
        if (!b.dueAt) return -2 * sign;
        return new Date(a.dueAt).getTime() - new Date(b.dueAt).getTime();
      }
      case "priority":
        return prioRank(a.priority) - prioRank(b.priority) || a.position - b.position;
      case "title":
        return a.title.localeCompare(b.title, "pt-BR", { sensitivity: "base" });
      case "created":
        return new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime();
    }
  };
  return [...tasks].sort((a, b) => sign * cmp(a, b) || a.position - b.position);
}

/* ───────────── Agrupamento ───────────── */
export type GroupBy = "status" | "priority" | "assignee" | "tag" | "due" | "kind" | "none" | `f:${string}`;

export type Group = {
  key: string;
  label: string;
  color?: string;
  /** tarefas principais do grupo (sem subtarefas) */
  tasks: Task[];
  /** status ao qual novas tarefas do grupo pertencem (quando agrupado por status) */
  statusId?: string;
};

export function buildGroups(
  tasks: Task[],
  groupBy: GroupBy,
  ctx: { statuses: Status[]; people: Person[]; tags: Tag[]; fields?: FieldDef[]; now?: Date },
  dir: "asc" | "desc" = "asc",
): Group[] {
  const out = buildGroupsAsc(tasks, groupBy, ctx);
  return dir === "desc" ? [...out].reverse() : out;
}

function buildGroupsAsc(tasks: Task[], groupBy: GroupBy, ctx: { statuses: Status[]; people: Person[]; tags: Tag[]; fields?: FieldDef[]; now?: Date }): Group[] {
  if (groupBy === "none") return [{ key: "all", label: "Todas as tarefas", tasks }];

  if (groupBy === "kind") {
    return [
      { key: "task", label: "Tarefa", color: "#64748B", tasks: tasks.filter((t) => (t.kind ?? "task") === "task") },
      { key: "milestone", label: "Marco", color: "#d9a406", tasks: tasks.filter((t) => t.kind === "milestone") },
    ];
  }

  if (groupBy === "due") {
    const now = ctx.now ?? new Date();
    const today = startOfDay(now).getTime();
    const bucket = (t: Task): string => {
      if (!t.dueAt) return "none";
      const d = startOfDay(new Date(t.dueAt)).getTime();
      if (!t.completedAt && isOverdue(t, now)) return "overdue";
      if (d === today) return "today";
      if (d === addDays(startOfDay(now), 1).getTime()) return "tomorrow";
      if (d < addDays(startOfDay(now), 8).getTime()) return "week";
      return "later";
    };
    const defs: Array<[string, string, string?]> = [
      ["overdue", "Atrasadas", "#dc3b41"],
      ["today", "Hoje", "#ec7a1c"],
      ["tomorrow", "Amanhã", "#d9a406"],
      ["week", "Próximos 7 dias", "#0284C7"],
      ["later", "Depois", "#64748B"],
      ["none", "Sem prazo", "#c4c4cf"],
    ];
    return defs.map(([key, label, color]) => ({ key, label, color, tasks: tasks.filter((t) => bucket(t) === key) }));
  }

  if (typeof groupBy === "string" && groupBy.startsWith("f:")) {
    const f = ctx.fields?.find((x) => x.id === groupBy.slice(2));
    const id = groupBy.slice(2);
    if (!f) return [{ key: "all", label: "Todas as tarefas", tasks }];
    if (f.type === "select") {
      const gs: Group[] = f.options.map((o) => ({ key: o.id, label: o.name, tasks: tasks.filter((t) => t.fields[id] === o.id) }));
      gs.push({ key: "none", label: `Sem ${f.name.toLowerCase()}`, tasks: tasks.filter((t) => !t.fields[id]) });
      return gs;
    }
    if (f.type === "multiselect") {
      const has = (t: Task, oid: string) => Array.isArray(t.fields[id]) && (t.fields[id] as string[]).includes(oid);
      const gs: Group[] = f.options.map((o) => ({ key: o.id, label: o.name, tasks: tasks.filter((t) => has(t, o.id)) }));
      gs.push({ key: "none", label: `Sem ${f.name.toLowerCase()}`, tasks: tasks.filter((t) => !(Array.isArray(t.fields[id]) && (t.fields[id] as string[]).length)) });
      return gs;
    }
    if (f.type === "checkbox") {
      return [
        { key: "yes", label: "Sim", tasks: tasks.filter((t) => t.fields[id] === true) },
        { key: "no", label: "Não", tasks: tasks.filter((t) => t.fields[id] !== true) },
      ];
    }
    if (f.type === "people") {
      const gs: Group[] = ctx.people
        .map((p) => ({ key: p.id, label: p.name, tasks: tasks.filter((t) => Array.isArray(t.fields[id]) && (t.fields[id] as string[]).includes(p.id)) }))
        .filter((g) => g.tasks.length > 0);
      gs.push({ key: "none", label: "Ninguém", tasks: tasks.filter((t) => !(Array.isArray(t.fields[id]) && (t.fields[id] as string[]).length)) });
      return gs;
    }
    return [{ key: "all", label: "Todas as tarefas", tasks }];
  }

  if (groupBy === "status") {
    return [...ctx.statuses]
      .sort((a, b) => a.position - b.position)
      .map((s) => ({ key: s.id, label: s.name, color: s.color, statusId: s.id, tasks: tasks.filter((t) => t.statusId === s.id) }));
  }

  if (groupBy === "priority") {
    return PRIORITIES.map((p) => ({ key: p.value, label: p.label, color: p.color, tasks: tasks.filter((t) => t.priority === p.value) }));
  }

  if (groupBy === "assignee") {
    const groups: Group[] = ctx.people
      .map((p) => ({ key: p.id, label: p.name, tasks: tasks.filter((t) => t.assigneeIds.includes(p.id)) }))
      .filter((g) => g.tasks.length > 0);
    groups.push({ key: "none", label: "Sem responsável", tasks: tasks.filter((t) => t.assigneeIds.length === 0) });
    return groups;
  }

  const groups: Group[] = ctx.tags
    .map((g) => ({ key: g.id, label: g.name, color: g.color, tasks: tasks.filter((t) => t.tagIds.includes(g.id)) }))
    .filter((g) => g.tasks.length > 0);
  groups.push({ key: "none", label: "Sem tag", tasks: tasks.filter((t) => t.tagIds.length === 0) });
  return groups;
}

/** Mapa pai → filhos ordenados por posição. */
export function childrenMap(tasks: Task[]): Map<string, Task[]> {
  const m = new Map<string, Task[]>();
  for (const t of tasks) {
    if (!t.parentId) continue;
    const arr = m.get(t.parentId) ?? [];
    arr.push(t);
    m.set(t.parentId, arr);
  }
  for (const arr of m.values()) arr.sort((a, b) => a.position - b.position);
  return m;
}

/** Progresso das subtarefas: [concluídas, total] (considera todos os descendentes). */
export function subtaskProgress(taskId: string, kids: Map<string, Task[]>): [number, number] {
  let done = 0;
  let total = 0;
  const stack = [...(kids.get(taskId) ?? [])];
  while (stack.length) {
    const t = stack.pop()!;
    total += 1;
    if (t.completedAt) done += 1;
    stack.push(...(kids.get(t.id) ?? []));
  }
  return [done, total];
}

export const nextTaskPosition = (tasks: Task[]) => tasks.reduce((m, t) => Math.max(m, t.position), 0) + 1000;
export const addDaysIso = (iso: string, days: number) => addDays(new Date(iso), days).toISOString();
