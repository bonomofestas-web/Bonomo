import type { Task } from "../../../lib/tasks-logic";
import type { Person, Status } from "../../../lib/tasks-logic";
import type { ViewPrefs } from "./prefs";
import { taskPredicate } from "./view-filter";

type StoreLike = { tasks: Task[]; statuses: Status[]; people: Person[]; fields: Parameters<typeof taskPredicate>[1]["fields"]; list: { name: string } };

const esc = (v: unknown) => {
  const s = v == null ? "" : String(v);
  return /[",;\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

/** Baixa as tarefas visíveis na visão (respeitando filtro e fechadas) como CSV. */
export function exportViewCsv(store: StoreLike, prefs: ViewPrefs, currentUserId = "") {
  const pred = taskPredicate(prefs, { fields: store.fields, currentUserId, view: "list" });
  const st = new Map(store.statuses.map((s) => [s.id, s.name]));
  const pe = new Map(store.people.map((p) => [p.id, p.name]));
  const rows = store.tasks.filter(pred);
  const head = ["Título", "Status", "Prioridade", "Responsáveis", "Início", "Prazo", "Tipo"];
  const lines = [head.join(";")].concat(
    rows.map((t) => [t.title, st.get(t.statusId), t.priority, t.assigneeIds.map((i) => pe.get(i) ?? "").join(", "), t.startAt?.slice(0, 10), t.dueAt?.slice(0, 10), t.kind === "milestone" ? "Marco" : "Tarefa"].map(esc).join(";")),
  );
  const blob = new Blob(["\ufeff" + lines.join("\n")], { type: "text/csv;charset=utf-8" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `${store.list.name}.csv`;
  a.click();
  URL.revokeObjectURL(a.href);
}
