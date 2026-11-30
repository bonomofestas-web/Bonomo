import { emptyNode, matchesNode } from "../../../lib/filter-tree";
import { matchesFilters, type FieldDef, type Task } from "../../../lib/tasks-logic";
import type { ViewPrefs } from "./prefs";

type Ctx = { fields: FieldDef[]; currentUserId: string; /** só a lista esconde fechadas por padrão */ view?: "list" | "other"; now?: Date };

/** Uma tarefa passa na busca, nos filtros antigos, no filtro avançado e em "minhas tarefas"? */
export function taskPredicate(prefs: ViewPrefs, ctx: Ctx): (t: Task) => boolean {
  const now = ctx.now ?? new Date();
  const legacy = ctx.view === "list" ? { ...prefs.filters, showCompleted: prefs.showClosed === true } : prefs.filters;
  const tree = prefs.filter ?? emptyNode();
  const tctx = { fields: ctx.fields, currentUserId: ctx.currentUserId, now };
  return (t) => matchesFilters(t, legacy, now) && matchesNode(t, tree, tctx) && (!prefs.mine || t.assigneeIds.includes(ctx.currentUserId));
}

/**
 * Ids visíveis. `direct = false` (padrão) inclui os "pais" de quem passou (a busca por uma subtarefa mostra o pai);
 * `direct = true` devolve só quem passou (modo "subtarefas separadas").
 */
export function visibleSet(tasks: Task[], prefs: ViewPrefs, ctx: Ctx, direct = false): Set<string> {
  const pred = taskPredicate(prefs, ctx);
  const byId = new Map(tasks.map((t) => [t.id, t]));
  const out = new Set<string>();
  for (const t of tasks) {
    if (!pred(t)) continue;
    if (direct) {
      out.add(t.id);
      continue;
    }
    let cur: Task | undefined = t;
    while (cur && !out.has(cur.id)) {
      out.add(cur.id);
      cur = cur.parentId ? byId.get(cur.parentId) : undefined;
    }
  }
  return out;
}
