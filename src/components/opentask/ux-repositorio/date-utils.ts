// Funções de data/hora (módulo neutro: servidor e cliente).
import { addDays, format, isSameDay, isValid, parse, startOfDay } from "date-fns";
import { ptBR } from "date-fns/locale";

/** "Hoje", "Amanhã", "Ontem" ou "12 out" (com ano se for de outro ano). */
export function formatRelativeDate(d: Date, now = new Date()): string {
  const today = startOfDay(now);
  if (isSameDay(d, today)) return "Hoje";
  if (isSameDay(d, addDays(today, 1))) return "Amanhã";
  if (isSameDay(d, addDays(today, -1))) return "Ontem";
  return format(d, d.getFullYear() === today.getFullYear() ? "d MMM" : "d MMM yyyy", { locale: ptBR });
}

export function formatTime(d: Date) {
  return format(d, "HH:mm");
}

export function combineDateAndTime(date: Date, time: string | null): Date {
  const out = startOfDay(date);
  if (!time) return out;
  const [h, m] = time.split(":").map(Number);
  out.setHours(h || 0, m || 0, 0, 0);
  return out;
}

/** Lê "25/12/2030", "25/12/30", "5/1" etc. Devolve null se não entender. */
export function parseTyped(text: string): Date | null {
  const t = text.trim();
  for (const f of ["dd/MM/yyyy", "dd/MM/yy", "d/M/yyyy", "d/M"]) {
    const d = parse(t, f, new Date());
    if (isValid(d) && d.getFullYear() > 1999) return startOfDay(d);
  }
  return null;
}

/** "9", "930", "9:30", "9h30" → "09:30". */
export function normalizeTime(q: string): string | null {
  const m = q.trim().match(/^(\d{1,2})(?:[:h.]?(\d{2}))?$/);
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2] ?? 0);
  if (h > 23 || min > 59) return null;
  return `${String(h).padStart(2, "0")}:${String(min).padStart(2, "0")}`;
}
