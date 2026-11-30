// Agrupa "minhas tarefas" por quando vencem. Lógica pura.
import { addDays, startOfDay } from "date-fns";
import { PRIORITIES } from "../ux-repositorio/priorities";
import { occursOn, taskEvent } from "../components/views/calendar/cal-utils";
import type { Task } from "./tasks-logic";

export type SectionKey = "overdue" | "today" | "week" | "later" | "nodate" | "done";

export const SECTION_LABEL: Record<SectionKey, string> = {
  overdue: "Atrasadas",
  today: "Hoje",
  week: "Próximos 7 dias",
  later: "Mais tarde",
  nodate: "Sem data",
  done: "Concluídas recentemente",
};

export const SECTION_ORDER: SectionKey[] = ["overdue", "today", "week", "later", "nodate", "done"];

export type Section<T extends Task> = { key: SectionKey; label: string; tasks: T[] };

const prio = (p: string) => PRIORITIES.find((x) => x.value === p)?.rank ?? 4;

/** Distribui as tarefas em seções relativas a `day` (normalmente hoje). */
export function bucketTasks<T extends Task>(tasks: T[], day: Date, isDone: (t: T) => boolean): Section<T>[] {
  const d0 = startOfDay(day);
  const weekEnd = addDays(d0, 7);
  const buckets: Record<SectionKey, T[]> = { overdue: [], today: [], week: [], later: [], nodate: [], done: [] };

  for (const t of tasks) {
    if (isDone(t)) {
      buckets.done.push(t);
      continue;
    }
    const ev = taskEvent(t);
    if (!ev) buckets.nodate.push(t);
    else if (ev.end < d0) buckets.overdue.push(t);
    else if (occursOn(ev, d0)) buckets.today.push(t);
    else if (ev.start < weekEnd) buckets.week.push(t);
    else buckets.later.push(t);
  }

  const start = (t: T) => taskEvent(t)?.start.getTime() ?? Number.MAX_SAFE_INTEGER;
  const byDate = (a: T, b: T) => start(a) - start(b) || prio(a.priority) - prio(b.priority) || a.position - b.position;
  for (const k of ["overdue", "today", "week", "later"] as const) buckets[k].sort(byDate);
  buckets.nodate.sort((a, b) => prio(a.priority) - prio(b.priority) || a.position - b.position);
  buckets.done.sort((a, b) => (b.completedAt ?? "").localeCompare(a.completedAt ?? ""));

  return SECTION_ORDER.filter((k) => buckets[k].length > 0).map((k) => ({ key: k, label: SECTION_LABEL[k], tasks: buckets[k] }));
}
