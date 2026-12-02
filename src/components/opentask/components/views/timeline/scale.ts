// Escala da timeline: conversão datas ↔ pixels e cabeçalhos. Funções puras.
import { addDays, differenceInCalendarDays, endOfMonth, format, getDay, startOfDay, startOfMonth, startOfWeek } from "date-fns";
import { ptBR } from "date-fns/locale";
import type { Task } from "../../../lib/tasks-logic";

export type Zoom = "day" | "week" | "month";
export const DAY_WIDTH: Record<Zoom, number> = { day: 44, week: 22, month: 7 };
export const ZOOM_LABEL: Record<Zoom, string> = { day: "Dia", week: "Semana", month: "Mês" };

/** Intervalo de dias de uma tarefa (inclusivo): do início ao prazo; só com uma data vira 1 dia. */
export function spanOf(t: Pick<Task, "startAt" | "dueAt">): { start: Date; end: Date } | null {
  const s = t.startAt ? startOfDay(new Date(t.startAt)) : null;
  const d = t.dueAt ? startOfDay(new Date(t.dueAt)) : null;
  if (!s && !d) return null;
  const start = s ?? d!;
  const end = d ?? s!;
  return end < start ? { start: end, end: start } : { start, end };
}

/** Origem (domingo) e número de dias exibidos, cobrindo as tarefas e dando folga para o futuro. */
export function buildRange(tasks: Array<Pick<Task, "startAt" | "dueAt">>, today: Date): { origin: Date; days: number } {
  let min = addDays(startOfDay(today), -21);
  let max = addDays(startOfDay(today), 90);
  for (const t of tasks) {
    const sp = spanOf(t);
    if (!sp) continue;
    if (sp.start < addDays(min, 14)) min = addDays(sp.start, -21);
    if (sp.end > addDays(max, -30)) max = addDays(sp.end, 45);
  }
  const origin = startOfWeek(min, { weekStartsOn: 0 });
  return { origin, days: differenceInCalendarDays(max, origin) + 1 };
}

export const xOfDate = (d: Date, origin: Date, dayW: number) => differenceInCalendarDays(d, origin) * dayW;

/** Dia (início do dia) correspondente a uma posição x. */
export const dateOfX = (x: number, origin: Date, dayW: number) => addDays(origin, Math.floor(x / dayW));

export type HeaderCell = { key: string; label: string; x: number; w: number; today?: boolean; weekend?: boolean };

/** Cabeçalho em dois níveis: topo (meses/anos) e base (dias/semanas/meses). */
export function headerCells(origin: Date, days: number, zoom: Zoom, today: Date): { top: HeaderCell[]; bottom: HeaderCell[] } {
  const dayW = DAY_WIDTH[zoom];
  const top: HeaderCell[] = [];
  const bottom: HeaderCell[] = [];
  const end = addDays(origin, days - 1);
  const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

  if (zoom === "month") {
    // topo: anos; base: meses
    for (let m = startOfMonth(origin); m <= end; m = addDays(endOfMonth(m), 1)) {
      const from = m < origin ? origin : m;
      const to = endOfMonth(m) > end ? end : endOfMonth(m);
      bottom.push({ key: `m${format(m, "yyyy-MM")}`, label: cap(format(m, "MMM", { locale: ptBR })), x: xOfDate(from, origin, dayW), w: (differenceInCalendarDays(to, from) + 1) * dayW });
    }
    for (let y = origin.getFullYear(); y <= end.getFullYear(); y++) {
      const from = new Date(Math.max(new Date(y, 0, 1).getTime(), origin.getTime()));
      const to = new Date(Math.min(new Date(y, 11, 31).getTime(), end.getTime()));
      top.push({ key: `y${y}`, label: String(y), x: xOfDate(from, origin, dayW), w: (differenceInCalendarDays(to, from) + 1) * dayW });
    }
    return { top, bottom };
  }

  // topo: meses
  for (let m = startOfMonth(origin); m <= end; m = addDays(endOfMonth(m), 1)) {
    const from = m < origin ? origin : m;
    const to = endOfMonth(m) > end ? end : endOfMonth(m);
    top.push({ key: `t${format(m, "yyyy-MM")}`, label: cap(format(m, "MMMM yyyy", { locale: ptBR })), x: xOfDate(from, origin, dayW), w: (differenceInCalendarDays(to, from) + 1) * dayW });
  }

  if (zoom === "week") {
    for (let i = 0; i < days; i += 7) {
      const d = addDays(origin, i);
      bottom.push({ key: `w${i}`, label: format(d, "d MMM", { locale: ptBR }), x: i * dayW, w: Math.min(7, days - i) * dayW });
    }
    return { top, bottom };
  }

  const t0 = startOfDay(today).getTime();
  for (let i = 0; i < days; i++) {
    const d = addDays(origin, i);
    const dow = getDay(d);
    bottom.push({
      key: `d${i}`,
      label: `${format(d, "d")}`,
      x: i * dayW,
      w: dayW,
      today: d.getTime() === t0,
      weekend: dow === 0 || dow === 6,
    });
  }
  return { top, bottom };
}

/** Fundo com listras de fim de semana (origem é domingo) e linhas verticais por dia. */
export function gridBackground(dayW: number, zoom: Zoom, rowH: number): string {
  const rows = `repeating-linear-gradient(180deg, transparent 0, transparent ${rowH - 1}px, var(--ot-line) ${rowH - 1}px, var(--ot-line) ${rowH}px)`;
  if (zoom === "month") return rows;
  // repeating: a listra se repete a cada 7 dias (antes só pintava a primeira semana)
  const weekend = `repeating-linear-gradient(90deg, rgba(100,116,139,.08) 0, rgba(100,116,139,.08) ${dayW}px, transparent ${dayW}px, transparent ${dayW * 6}px, rgba(100,116,139,.08) ${dayW * 6}px, rgba(100,116,139,.08) ${dayW * 7}px)`;
  const dayLines = zoom === "day" ? `, repeating-linear-gradient(90deg, transparent 0, transparent ${dayW - 1}px, var(--ot-line) ${dayW - 1}px, var(--ot-line) ${dayW}px)` : "";
  return `${rows}, ${weekend}${dayLines}`;
}
