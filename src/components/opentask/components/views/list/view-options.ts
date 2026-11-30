import type { FieldDef } from "../../../lib/tasks-logic";
import type { Option } from "../../../ux-repositorio/select";
import { GROUP_LABEL } from "./prefs";

/** Campos pelos quais dá para agrupar: os nativos e os campos personalizados de seleção, caixa e pessoas. */
export function groupOptions(fields: FieldDef[]): Option[] {
  const base = ["status", "assignee", "priority", "tag", "due", "kind"].map((k) => ({ value: k, label: GROUP_LABEL[k] }));
  const custom = fields.filter((f) => ["select", "multiselect", "checkbox", "people"].includes(f.type)).map((f) => ({ value: `f:${f.id}`, label: f.name }));
  return [...base, ...custom];
}

export function groupLabel(groupBy: string, fields: FieldDef[]): string {
  if (groupBy.startsWith("f:")) return fields.find((f) => f.id === groupBy.slice(2))?.name ?? "Campo";
  return GROUP_LABEL[groupBy] ?? groupBy;
}

export const SUBTASK_LABEL = { collapsed: "Recolhidas", expanded: "Expandidas", separate: "Separadas" } as const;
export const SUBTASK_HINT = {
  collapsed: "Mostra só as tarefas principais; abra uma a uma.",
  expanded: "Abre todas as tarefas já mostrando as subtarefas.",
  separate: "Cada subtarefa vira uma linha própria (útil para filtrar).",
} as const;
