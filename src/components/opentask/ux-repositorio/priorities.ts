// Prioridades das tarefas (módulo neutro: servidor e cliente).
export const PRIORITIES = [
  { value: "urgent", label: "Urgente", color: "#EF4444", rank: 0 },
  { value: "high", label: "Alta", color: "#F59E0B", rank: 1 },
  { value: "normal", label: "Normal", color: "#0284C7", rank: 2 },
  { value: "low", label: "Baixa", color: "#64748B", rank: 3 },
  { value: "none", label: "Sem prioridade", color: "#94A3B8", rank: 4 },
] as const;

export type Priority = (typeof PRIORITIES)[number]["value"];

export function priorityInfo(p: string | null | undefined) {
  return PRIORITIES.find((x) => x.value === p) ?? PRIORITIES[4];
}
