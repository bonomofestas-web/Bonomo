// Funções puras do calendário: eventos a partir de tarefas, sobreposição, matriz do mês.
import { addDays, addMinutes, differenceInCalendarDays, differenceInMinutes, isSameDay, startOfDay, startOfMonth, startOfWeek } from "date-fns";
import type { Task } from "../../../lib/tasks-logic";

export type CalEvent = {
  id: string;
  /** dia inteiro (faixa de dias) ou com horário (bloco na grade) */
  allDay: boolean;
  /** all-day: primeiro dia (00:00). timed: início exato */
  start: Date;
  /** all-day: último dia (00:00, inclusivo). timed: fim exato */
  end: Date;
  /** tarefa tem prazo/início de fato (false = fim estimado) */
  hasEnd: boolean;
};

export const MIN_BLOCK_MINUTES = 15;
export const DEFAULT_BLOCK_MINUTES = 60;

/** Converte uma tarefa em evento de calendário (null se não tem datas). */
export function taskEvent(t: Pick<Task, "id" | "startAt" | "dueAt" | "allDay" | "estimateMinutes">): CalEvent | null {
  if (!t.startAt && !t.dueAt) return null;

  if (t.allDay) {
    const s = startOfDay(new Date((t.startAt ?? t.dueAt)!));
    const e = startOfDay(new Date((t.dueAt ?? t.startAt)!));
    return e < s ? { id: t.id, allDay: true, start: e, end: s, hasEnd: true } : { id: t.id, allDay: true, start: s, end: e, hasEnd: true };
  }

  const dur = t.estimateMinutes && t.estimateMinutes >= MIN_BLOCK_MINUTES ? t.estimateMinutes : DEFAULT_BLOCK_MINUTES;
  const start = t.startAt ? new Date(t.startAt) : addMinutes(new Date(t.dueAt!), -dur);
  let end = t.dueAt ? new Date(t.dueAt) : addMinutes(start, dur);
  if (differenceInMinutes(end, start) < MIN_BLOCK_MINUTES) end = addMinutes(start, MIN_BLOCK_MINUTES);
  return { id: t.id, allDay: false, start, end, hasEnd: !!t.dueAt };
}

/** O evento aparece neste dia? */
export function occursOn(ev: CalEvent, day: Date): boolean {
  const d0 = startOfDay(day);
  if (ev.allDay) return ev.start <= d0 && d0 <= ev.end;
  const d1 = addDays(d0, 1);
  return ev.start < d1 && ev.end > d0;
}

/** Posição vertical (minutos desde 00:00) e duração visível de um bloco dentro de um dia. */
export function blockInDay(ev: CalEvent, day: Date): { top: number; height: number } {
  const d0 = startOfDay(day);
  const d1 = addDays(d0, 1);
  const s = ev.start < d0 ? d0 : ev.start;
  const e = ev.end > d1 ? d1 : ev.end;
  const top = differenceInMinutes(s, d0);
  return { top, height: Math.max(differenceInMinutes(e, s), MIN_BLOCK_MINUTES) };
}

/** Arredonda minutos para o passo (padrão 15 min). */
export const snapMinutes = (m: number, step = 15) => Math.round(m / step) * step;

/** Matriz 6×7 do mês (semana começa no domingo). */
export function monthMatrix(cursor: Date): Date[][] {
  const first = startOfWeek(startOfMonth(cursor), { weekStartsOn: 0 });
  return Array.from({ length: 6 }, (_, w) => Array.from({ length: 7 }, (_, d) => addDays(first, w * 7 + d)));
}

export function weekDays(cursor: Date): Date[] {
  const first = startOfWeek(cursor, { weekStartsOn: 0 });
  return Array.from({ length: 7 }, (_, i) => addDays(first, i));
}

/**
 * Distribui blocos que se sobrepõem em colunas lado a lado.
 * Devolve, para cada id, a coluna e o total de colunas do seu grupo de sobreposição.
 */
export function overlapLayout(blocks: Array<{ id: string; top: number; height: number }>): Map<string, { col: number; cols: number }> {
  const sorted = [...blocks].sort((a, b) => a.top - b.top || b.height - a.height);
  const out = new Map<string, { col: number; cols: number }>();
  let cluster: typeof sorted = [];
  let clusterEnd = -1;
  const flush = () => {
    if (!cluster.length) return;
    const colEnds: number[] = [];
    const assigned = new Map<string, number>();
    for (const b of cluster) {
      let c = colEnds.findIndex((end) => end <= b.top);
      if (c === -1) {
        c = colEnds.length;
        colEnds.push(0);
      }
      colEnds[c] = b.top + b.height;
      assigned.set(b.id, c);
    }
    for (const b of cluster) out.set(b.id, { col: assigned.get(b.id)!, cols: colEnds.length });
    cluster = [];
  };
  for (const b of sorted) {
    if (cluster.length && b.top >= clusterEnd) flush();
    cluster.push(b);
    clusterEnd = Math.max(clusterEnd, b.top + b.height);
  }
  flush();
  return out;
}

/** Novo início/prazo ao mover um evento para outro dia/horário preservando a duração. */
export function relocate(ev: CalEvent, target: { day: Date; minutes?: number }): { startAt: string; dueAt: string } {
  if (ev.allDay) {
    const delta = differenceInCalendarDays(target.day, ev.start);
    return { startAt: addDays(ev.start, delta).toISOString(), dueAt: addDays(ev.end, delta).toISOString() };
  }
  const mins = target.minutes ?? ev.start.getHours() * 60 + ev.start.getMinutes();
  const start = addMinutes(startOfDay(target.day), mins);
  return { startAt: start.toISOString(), dueAt: addMinutes(start, differenceInMinutes(ev.end, ev.start)).toISOString() };
}

export { isSameDay };
