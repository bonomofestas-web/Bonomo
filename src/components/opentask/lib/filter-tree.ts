// Filtro avançado em árvore (estilo ClickUp): condições combinadas com E/OU e grupos aninhados. Funções puras.
import { addDays, endOfMonth, endOfWeek, isAfter, isBefore, startOfDay, startOfMonth, startOfWeek } from "date-fns";
import type { FieldDef, Task } from "./tasks-logic";

export type FilterField = "status" | "priority" | "assignee" | "tag" | "kind" | "due" | "start" | "created" | "estimate" | "title" | `f:${string}`;

/** is = é · isNot = não é · in = qualquer um de · notIn = nenhum de · contains/notContains = texto · gt/lt/between = número ou data (before/after) */
export type Cmp = "is" | "isNot" | "in" | "notIn" | "contains" | "notContains" | "gt" | "lt" | "between" | "before" | "after" | "empty" | "filled" | "overdue";

export type Condition = { id: string; field: FilterField; cmp: Cmp; value?: unknown };
export type FilterNode = { id: string; op: "and" | "or"; children: Array<Condition | FilterNode> };

export const isNode = (x: Condition | FilterNode): x is FilterNode => "children" in x;

let seq = 0;
export const newId = () => `n${Date.now().toString(36)}${(seq++).toString(36)}`;
export const emptyNode = (op: "and" | "or" = "and"): FilterNode => ({ id: newId(), op, children: [] });

export type Ctx = { fields: FieldDef[]; currentUserId?: string; now?: Date };

/** Natureza do valor de um campo: define quais operadores fazem sentido. */
export type Kind = "list" | "text" | "number" | "date" | "checkbox";

export function kindOf(field: FilterField, fields: FieldDef[]): Kind {
  if (field === "status" || field === "priority" || field === "assignee" || field === "tag" || field === "kind") return "list";
  if (field === "due" || field === "start" || field === "created") return "date";
  if (field === "estimate") return "number";
  if (field === "title") return "text";
  const f = fields.find((x) => x.id === field.slice(2));
  switch (f?.type) {
    case "select":
    case "multiselect":
    case "people":
      return "list";
    case "number":
    case "money":
    case "rating":
    case "progress":
      return "number";
    case "date":
      return "date";
    case "checkbox":
      return "checkbox";
    default:
      return "text";
  }
}

export const CMP_BY_KIND: Record<Kind, Cmp[]> = {
  list: ["in", "notIn", "empty", "filled"],
  text: ["contains", "notContains", "is", "empty", "filled"],
  number: ["is", "isNot", "gt", "lt", "between", "empty", "filled"],
  date: ["is", "before", "after", "between", "empty", "filled", "overdue"],
  checkbox: ["is"],
};

export const CMP_LABEL: Record<Cmp, string> = {
  is: "é",
  isNot: "não é",
  in: "é qualquer um de",
  notIn: "não é nenhum de",
  contains: "contém",
  notContains: "não contém",
  gt: "é maior que",
  lt: "é menor que",
  between: "está entre",
  before: "é antes de",
  after: "é depois de",
  empty: "está vazio",
  filled: "está preenchido",
  overdue: "está atrasado",
};

export const cmpNeedsValue = (c: Cmp) => !["empty", "filled", "overdue"].includes(c);

/* ───────────── valores de uma tarefa para cada campo ───────────── */
function rawValue(t: Task, field: FilterField): unknown {
  switch (field) {
    case "status":
      return t.statusId;
    case "priority":
      return t.priority === "none" ? null : t.priority;
    case "assignee":
      return t.assigneeIds;
    case "tag":
      return t.tagIds;
    case "kind":
      return t.kind ?? "task";
    case "due":
      return t.dueAt;
    case "start":
      return t.startAt;
    case "created":
      return t.createdAt;
    case "estimate":
      return t.estimateMinutes;
    case "title":
      return t.title;
    default:
      return t.fields[field.slice(2)];
  }
}

const isEmpty = (v: unknown) => v === null || v === undefined || v === "" || v === false || (Array.isArray(v) && v.length === 0);
const norm = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
const asArray = (v: unknown): string[] => (Array.isArray(v) ? (v as unknown[]).map(String) : v === null || v === undefined || v === "" ? [] : [String(v)]);

/** Datas relativas: "@today", "@tomorrow", "@yesterday", "@week" (esta semana), "@month" (este mês) ou "AAAA-MM-DD". */
export function dateRange(v: unknown, now: Date): [Date, Date] | null {
  if (typeof v !== "string" || !v) return null;
  const d0 = startOfDay(now);
  const day = (d: Date): [Date, Date] => [startOfDay(d), addDays(startOfDay(d), 1)];
  if (v === "@today") return day(d0);
  if (v === "@tomorrow") return day(addDays(d0, 1));
  if (v === "@yesterday") return day(addDays(d0, -1));
  if (v === "@week") return [startOfWeek(d0, { weekStartsOn: 1 }), addDays(endOfWeek(d0, { weekStartsOn: 1 }), 1)];
  if (v === "@month") return [startOfMonth(d0), addDays(endOfMonth(d0), 1)];
  if (/^\d{4}-\d{2}-\d{2}/.test(v)) {
    const d = new Date(v.length === 10 ? `${v}T00:00:00` : v);
    return Number.isNaN(d.getTime()) ? null : day(d);
  }
  return null;
}

function resolveMe(list: string[], ctx: Ctx): string[] {
  return list.map((x) => (x === "@me" && ctx.currentUserId ? ctx.currentUserId : x));
}

export function matchesCondition(t: Task, c: Condition, ctx: Ctx): boolean {
  const kind = kindOf(c.field, ctx.fields);
  const raw = rawValue(t, c.field);
  const now = ctx.now ?? new Date();

  if (c.cmp === "empty") return isEmpty(raw);
  if (c.cmp === "filled") return !isEmpty(raw);

  switch (kind) {
    case "list": {
      const have = asArray(raw);
      const want = resolveMe(asArray(c.value), ctx);
      if (!want.length) return true; // condição ainda sem valor: não filtra
      const hit = want.some((w) => have.includes(w));
      return c.cmp === "notIn" ? !hit : hit;
    }
    case "text": {
      const s = norm(String(raw ?? ""));
      const q = norm(String(c.value ?? ""));
      if (!q) return true;
      if (c.cmp === "is") return s === q;
      if (c.cmp === "notContains") return !s.includes(q);
      return s.includes(q);
    }
    case "checkbox":
      return (raw === true) === (c.value !== false && c.value !== "false");
    case "number": {
      if (typeof raw !== "number") return false;
      const n = Number(c.value);
      if (c.cmp === "between") {
        const [a, b] = Array.isArray(c.value) ? (c.value as unknown[]).map(Number) : [Number.NaN, Number.NaN];
        return Number.isNaN(a) || Number.isNaN(b) ? true : raw >= Math.min(a, b) && raw <= Math.max(a, b);
      }
      if (Number.isNaN(n)) return true;
      if (c.cmp === "gt") return raw > n;
      if (c.cmp === "lt") return raw < n;
      if (c.cmp === "isNot") return raw !== n;
      return raw === n;
    }
    case "date": {
      if (c.cmp === "overdue") {
        if (!raw || t.completedAt) return false;
        const due = new Date(String(raw));
        return t.allDay ? isBefore(startOfDay(due), startOfDay(now)) : isBefore(due, now);
      }
      if (!raw) return false;
      const d = new Date(String(raw));
      if (c.cmp === "between") {
        const [a, b] = Array.isArray(c.value) ? (c.value as unknown[]) : [];
        const ra = dateRange(a, now);
        const rb = dateRange(b, now);
        if (!ra || !rb) return true;
        return !isBefore(d, ra[0]) && isBefore(d, rb[1]);
      }
      const r = dateRange(c.value, now);
      if (!r) return true;
      if (c.cmp === "before") return isBefore(d, r[0]);
      if (c.cmp === "after") return !isBefore(d, r[1]) && isAfter(d, r[0]);
      return !isBefore(d, r[0]) && isBefore(d, r[1]); // é
    }
  }
}

/** Uma tarefa passa na árvore? Nó sem filhos não filtra nada. */
export function matchesNode(t: Task, n: FilterNode, ctx: Ctx): boolean {
  if (!n.children.length) return true;
  const test = (x: Condition | FilterNode) => (isNode(x) ? matchesNode(t, x, ctx) : matchesCondition(t, x, ctx));
  return n.op === "and" ? n.children.every(test) : n.children.some(test);
}

/** Quantas condições existem (para o número no botão Filtro). */
export function countConditions(n: FilterNode | undefined | null): number {
  if (!n) return 0;
  return n.children.reduce((s, c) => s + (isNode(c) ? countConditions(c) : 1), 0);
}

/** Atalho: filtro "só minhas tarefas". */
export function mineNode(): FilterNode {
  return { id: newId(), op: "and", children: [{ id: newId(), field: "assignee", cmp: "in", value: ["@me"] }] };
}

/** Texto curto de uma condição, para chips e dicas. */
export function describeCondition(c: Condition, labelOf: (field: FilterField, v: string) => string, fieldLabel: (f: FilterField) => string): string {
  const base = `${fieldLabel(c.field)} ${CMP_LABEL[c.cmp]}`;
  if (!cmpNeedsValue(c.cmp)) return base;
  const v = Array.isArray(c.value) ? (c.value as unknown[]).map((x) => labelOf(c.field, String(x))).join(", ") : labelOf(c.field, String(c.value ?? ""));
  return v ? `${base} ${v}` : base;
}
