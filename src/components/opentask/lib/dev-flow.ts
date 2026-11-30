import type { StatusCategory } from "./tasks-logic";

/** Fluxo de desenvolvimento de software: Brainstorming → Planejamento → Pronto → Em desenvolvimento → Em revisão → Aguardando validação → Em teste → Publicado (+ Cancelado). */
export const DEV_FLOW: Array<{ name: string; color: string; category: StatusCategory; from?: string }> = [
  { name: "Brainstorming", color: "#a78bfa", category: "todo", from: "A fazer" },
  { name: "Planejamento", color: "#8a8a99", category: "todo" },
  { name: "Pronto para desenvolver", color: "#06b6d4", category: "todo" },
  { name: "Em desenvolvimento", color: "#3b82f6", category: "doing", from: "Em andamento" },
  { name: "Em revisão", color: "#d98a0b", category: "doing" },
  { name: "Aguardando validação", color: "#ec4899", category: "doing" },
  { name: "Em teste", color: "#f59e0b", category: "doing" },
  { name: "Publicado", color: "#2a9d63", category: "done", from: "Concluído" },
  { name: "Cancelado", color: "#9a9aa8", category: "done" },
];
