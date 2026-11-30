// Prioridades das tarefas (módulo neutro: servidor e cliente).
export const PRIORITIES = [
  { value: "urgent", label: "Urgente", color: "#dc3b41", rank: 0 },
  { value: "high", label: "Alta", color: "#ec7a1c", rank: 1 },
  { value: "normal", label: "Normal", color: "#3b82f6", rank: 2 },
  { value: "low", label: "Baixa", color: "#8a8a99", rank: 3 },
  { value: "none", label: "Sem prioridade", color: "#c4c4cf", rank: 4 },
] as const;

export type Priority = (typeof PRIORITIES)[number]["value"];

export function priorityInfo(p: string | null | undefined) {
  return PRIORITIES.find((x) => x.value === p) ?? PRIORITIES[4];
}
