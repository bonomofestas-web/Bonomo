import { Check, Sigma } from "lucide-react";
import { useMemo } from "react";
import { CALC_LABEL, calcOptions, computeCalc, formatCalc, type CalcDomain, type CalcKind } from "../../../lib/calc";
import type { FieldDef, Task } from "../../../lib/tasks-logic";
import { cn } from "../../../ux-repositorio/cn";
import { Menu } from "../../../ux-repositorio/menu";
import { gridTemplate } from "./task-row";
import { isFieldColumn, type ColumnId } from "./prefs";

type Spec = { domain: CalcDomain; value: (t: Task) => unknown };

function specFor(c: ColumnId, fields: FieldDef[]): Spec {
  if (isFieldColumn(c)) {
    const f = fields.find((x) => x.id === c.slice(2));
    const id = c.slice(2);
    if (!f) return { domain: "any", value: () => null };
    const domain: CalcDomain =
      f.type === "money" ? "money" : f.type === "number" || f.type === "progress" || f.type === "rating" ? "number" : f.type === "date" ? "date" : f.type === "checkbox" ? "checkbox" : "any";
    if (f.type === "relation") return { domain: "any", value: (t) => t.links?.[id] ?? [] };
    return { domain, value: (t) => t.fields[id] };
  }
  switch (c) {
    case "start":
      return { domain: "date", value: (t) => t.startAt };
    case "due":
      return { domain: "date", value: (t) => t.dueAt };
    case "created":
      return { domain: "date", value: (t) => t.createdAt };
    case "closed":
      return { domain: "date", value: (t) => t.completedAt };
    case "kind":
      return { domain: "any", value: (t) => (t.kind === "milestone" ? "Marco" : "Tarefa") };
    case "estimate":
      return { domain: "number", value: (t) => (t.estimateMinutes ? t.estimateMinutes / 60 : null) };
    case "assignees":
      return { domain: "any", value: (t) => t.assigneeIds };
    case "tags":
      return { domain: "any", value: (t) => t.tagIds };
    case "priority":
      return { domain: "any", value: (t) => (t.priority === "none" ? null : t.priority) };
    default:
      return { domain: "any", value: (t) => t.statusId };
  }
}

/** Rodapé da tabela: um cálculo por coluna (somar dinheiro, contar, média…), escolhido pelo usuário. */
export function CalcFooter({
  cols,
  tasks,
  fields,
  calcs,
  onChange,
}: {
  cols: ColumnId[];
  tasks: Task[];
  fields: FieldDef[];
  calcs: Record<string, CalcKind>;
  onChange: (c: ColumnId, k: CalcKind) => void;
}) {
  const results = useMemo(() => {
    const out: Record<string, string> = {};
    for (const c of cols) {
      const kind = calcs[c];
      if (!kind || kind === "none") continue;
      const s = specFor(c, fields);
      out[c] = formatCalc(computeCalc(kind, tasks.map(s.value), s.domain));
    }
    return out;
  }, [cols, tasks, fields, calcs]);

  return (
    <div
      role="row"
      data-testid="calc-footer"
      className="grid items-center border-t border-line bg-surface-2/60 px-6 text-xs"
      style={{ gridTemplateColumns: gridTemplate(cols), height: 34, minWidth: 560 + cols.length * 110 }}
    >
      <span />
      <span />

      {cols.map((c) => {
        const spec = specFor(c, fields);
        const current = calcs[c] ?? "none";
        return (
          <div key={c} className="min-w-0 px-0.5">
            <Menu
              items={calcOptions(spec.domain).map((k) => ({
                id: k,
                label: CALC_LABEL[k],
                icon: current === k ? <Check size={14} /> : <span className="size-3.5" />,
                onSelect: () => onChange(c, k),
              }))}
              trigger={
                <button
                  type="button"
                  aria-label={`Cálculo da coluna ${c}`}
                  data-testid={`calc-${c}`}
                  className={cn("group/calc flex h-7 w-full items-center gap-1 rounded-md px-1.5 text-left hover:bg-surface-3", current === "none" ? "text-ink-3" : "font-medium text-ink")}
                >
                  {current === "none" ? (
                    <span className="flex items-center gap-1 opacity-0 transition-opacity group-hover/calc:opacity-100 group-focus-visible/calc:opacity-100">
                      <Sigma size={12} /> Calcular
                    </span>
                  ) : (
                    <span className="truncate">
                      <span className="mr-1 font-normal text-ink-3">{CALC_LABEL[current]}</span>
                      {results[c]}
                    </span>
                  )}
                </button>
              }
            />
          </div>
        );
      })}
      <span />
    </div>
  );
}
