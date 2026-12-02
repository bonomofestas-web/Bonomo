// Reagendamento em cascata de tarefas encadeadas.
// Tipos: FS (termina → começa, padrão), SS (começa → começa) e FF (termina → termina; estica o prazo da sucessora).
// Função pura: recebe o estado atual + as mudanças pedidas e devolve todas as datas que mudam.
import { addDays, differenceInCalendarDays, startOfDay } from "date-fns";

export type SchedTask = { id: string; startAt: string | null; dueAt: string | null; allDay: boolean };
export type Dep = { predecessorId: string; successorId: string; lagDays: number; type?: "FS" | "SS" | "FF" };
export type Move = { id: string; startAt: string | null; dueAt: string | null };
export type DateChange = { id: string; startAt: string | null; dueAt: string | null };

/**
 * - `push`: empurra as sucessoras só quando a predecessora invade o espaço delas (nunca antecipa).
 * - `shift`: sucessoras acompanham o deslocamento da predecessora, para a frente ou para trás.
 * - `none`: só aplica as mudanças pedidas.
 */
export type CascadeMode = "push" | "shift" | "none";

export type Plan = {
  /** todas as tarefas cujas datas mudam (inclui as movidas pelo usuário) */
  changes: DateChange[];
  /** ids reagendados por dependência (não foram movidos diretamente) */
  cascaded: string[];
  /** true se o grafo tem ciclo (nada é alterado) */
  cycle: boolean;
};

type Work = { start: Date | null; due: Date | null; allDay: boolean };

const parse = (iso: string | null) => (iso ? new Date(iso) : null);
const iso = (d: Date | null) => (d ? d.toISOString() : null);
const same = (a: Date | null, b: Date | null) => (a === null || b === null ? a === b : a.getTime() === b.getTime());

/** Fim da tarefa (prazo, ou início quando só há início). */
function endOf(w: Work): Date | null {
  return w.due ?? w.start;
}

/** Menor início permitido para a sucessora, dado o fim da predecessora e o atraso. */
function requiredStart(pred: Work, lagDays: number, succAllDay: boolean): Date | null {
  const end = endOf(pred);
  if (!end) return null;
  const req = pred.allDay ? addDays(startOfDay(end), 1 + lagDays) : addDays(end, lagDays);
  return succAllDay ? startOfDay(req) : req;
}

/** Menor início permitido pelo vínculo começa → começa. */
function requiredStartSS(pred: Work, lagDays: number, succAllDay: boolean): Date | null {
  const start = pred.start ?? pred.due;
  if (!start) return null;
  const req = pred.allDay ? addDays(startOfDay(start), lagDays) : addDays(start, lagDays);
  return succAllDay ? startOfDay(req) : req;
}

/** Menor prazo permitido pelo vínculo termina → termina. */
function requiredEndFF(pred: Work, lagDays: number, succAllDay: boolean): Date | null {
  const end = endOf(pred);
  if (!end) return null;
  const req = pred.allDay ? addDays(startOfDay(end), lagDays) : addDays(end, lagDays);
  return succAllDay ? startOfDay(req) : req;
}

/** Restrição de início de um vínculo (FS ou SS); FF não restringe o início. */
function startConstraint(pred: Work, d: Dep, succAllDay: boolean): Date | null {
  const t = d.type ?? "FS";
  if (t === "FS") return requiredStart(pred, d.lagDays, succAllDay);
  if (t === "SS") return requiredStartSS(pred, d.lagDays, succAllDay);
  return null;
}

/** Desloca início e prazo juntos, preservando a duração. */
function shiftBy(w: Work, deltaMs: number, deltaDays: number): void {
  const move = (d: Date) => (w.allDay ? addDays(d, deltaDays) : new Date(d.getTime() + deltaMs));
  if (w.start) w.start = move(w.start);
  if (w.due) w.due = move(w.due);
}

export function planReschedule(tasksIn: SchedTask[] | Map<string, SchedTask>, deps: Dep[], moves: Move[], mode: CascadeMode = "push"): Plan {
  const tasks = tasksIn instanceof Map ? tasksIn : new Map(tasksIn.map((t) => [t.id, t]));
  const original = new Map<string, Work>();
  const work = new Map<string, Work>();
  for (const t of tasks.values()) {
    const w = { start: parse(t.startAt), due: parse(t.dueAt), allDay: t.allDay };
    original.set(t.id, { ...w });
    work.set(t.id, { ...w });
  }

  // 1) aplica o que o usuário pediu (essas tarefas são "raízes": nunca são corrigidas pela cascata)
  const roots = new Set<string>();
  for (const m of moves) {
    const w = work.get(m.id);
    if (!w) continue;
    w.start = parse(m.startAt);
    w.due = parse(m.dueAt);
    roots.add(m.id);
  }

  const result = (cycle = false): Plan => {
    const changes: DateChange[] = [];
    for (const [id, w] of work) {
      const o = original.get(id)!;
      if (!same(w.start, o.start) || !same(w.due, o.due)) changes.push({ id, startAt: iso(w.start), dueAt: iso(w.due) });
    }
    const moved = new Set(moves.map((m) => m.id));
    return { changes: cycle ? [] : changes, cascaded: cycle ? [] : changes.filter((c) => !moved.has(c.id)).map((c) => c.id), cycle };
  };

  if (mode === "none" || roots.size === 0) return result();

  // 2) grafo
  const succs = new Map<string, Dep[]>();
  const preds = new Map<string, Dep[]>();
  for (const d of deps) {
    if (!work.has(d.predecessorId) || !work.has(d.successorId)) continue;
    (succs.get(d.predecessorId) ?? succs.set(d.predecessorId, []).get(d.predecessorId)!).push(d);
    (preds.get(d.successorId) ?? preds.set(d.successorId, []).get(d.successorId)!).push(d);
  }

  // 3) ordem topológica do que é alcançável a partir das raízes (DFS, detectando ciclo)
  const order: string[] = [];
  const state = new Map<string, 1 | 2>(); // 1 = visitando, 2 = pronto
  let cycle = false;
  const visit = (id: string) => {
    if (cycle) return;
    const s = state.get(id);
    if (s === 2) return;
    if (s === 1) {
      cycle = true;
      return;
    }
    state.set(id, 1);
    for (const d of succs.get(id) ?? []) visit(d.successorId);
    state.set(id, 2);
    order.push(id);
  };
  for (const r of roots) visit(r);
  if (cycle) return result(true);
  order.reverse();

  // 4) propaga na ordem topológica
  const endDelta = new Map<string, { ms: number; days: number }>();
  const startDelta = new Map<string, { ms: number; days: number }>();
  const noteDelta = (id: string) => {
    const o = original.get(id)!;
    const w = work.get(id)!;
    const oe = endOf(o);
    const we = endOf(w);
    if (oe && we && oe.getTime() !== we.getTime()) {
      endDelta.set(id, { ms: we.getTime() - oe.getTime(), days: differenceInCalendarDays(we, oe) });
    }
    const os = o.start ?? o.due;
    const ws = w.start ?? w.due;
    if (os && ws && os.getTime() !== ws.getTime()) {
      startDelta.set(id, { ms: ws.getTime() - os.getTime(), days: differenceInCalendarDays(ws, os) });
    }
  };
  for (const r of roots) noteDelta(r);

  for (const id of order) {
    if (roots.has(id)) continue;
    const w = work.get(id)!;
    const incoming = preds.get(id) ?? [];

    if (mode === "shift") {
      // acompanha a predecessora que mais avançou (ou a que menos recuou)
      let best: { ms: number; days: number } | null = null;
      for (const d of incoming) {
        const dl = (d.type === "SS" ? startDelta : endDelta).get(d.predecessorId);
        if (dl && (best === null || dl.ms > best.ms)) best = dl;
      }
      if (best && best.ms !== 0) {
        shiftBy(w, best.ms, best.days);
        noteDelta(id);
      }
      continue;
    }

    // push: o início respeita TODAS as predecessoras (FS/SS); depois o prazo respeita as FF
    let req: Date | null = null;
    let reqEnd: Date | null = null;
    for (const d of incoming) {
      const p = work.get(d.predecessorId)!;
      const r = startConstraint(p, d, w.allDay);
      if (r && (req === null || r.getTime() > req.getTime())) req = r;
      if (d.type === "FF") {
        const e = requiredEndFF(p, d.lagDays, w.allDay);
        if (e && (reqEnd === null || e.getTime() > reqEnd.getTime())) reqEnd = e;
      }
    }
    let changed = false;
    const sStart = w.start ?? w.due;
    if (req && sStart && sStart.getTime() < req.getTime()) {
      shiftBy(w, req.getTime() - sStart.getTime(), differenceInCalendarDays(req, sStart));
      changed = true;
    }
    const sEnd = endOf(w);
    if (reqEnd && sEnd && sEnd.getTime() < reqEnd.getTime()) {
      // termina → termina: estica o prazo (mantém o início)
      w.due = reqEnd;
      changed = true;
    }
    if (changed) noteDelta(id);
  }

  return result();
}

/** O vínculo está desrespeitado? (FS/SS: começa cedo demais; FF: termina cedo demais) */
export function isViolated(pred: SchedTask, succ: SchedTask, lagDays: number, type: "FS" | "SS" | "FF" = "FS"): boolean {
  const p: Work = { start: parse(pred.startAt), due: parse(pred.dueAt), allDay: pred.allDay };
  const s: Work = { start: parse(succ.startAt), due: parse(succ.dueAt), allDay: succ.allDay };
  if (type === "FF") {
    const reqEnd = requiredEndFF(p, lagDays, s.allDay);
    const end = endOf(s);
    return !!reqEnd && !!end && end.getTime() < reqEnd.getTime();
  }
  const req = type === "SS" ? requiredStartSS(p, lagDays, s.allDay) : requiredStart(p, lagDays, s.allDay);
  const start = s.start ?? s.due;
  if (!req || !start) return false;
  return start.getTime() < req.getTime();
}

/** Criar `pred → succ` fecharia um ciclo? (o banco também recusa) */
export function wouldCreateCycle(deps: Dep[], predecessorId: string, successorId: string): boolean {
  if (predecessorId === successorId) return true;
  const succs = new Map<string, string[]>();
  for (const d of deps) (succs.get(d.predecessorId) ?? succs.set(d.predecessorId, []).get(d.predecessorId)!).push(d.successorId);
  const seen = new Set<string>();
  const stack = [successorId];
  while (stack.length) {
    const cur = stack.pop()!;
    if (cur === predecessorId) return true;
    if (seen.has(cur)) continue;
    seen.add(cur);
    stack.push(...(succs.get(cur) ?? []));
  }
  return false;
}
