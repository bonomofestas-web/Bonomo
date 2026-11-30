import { createContext, useContext } from "react";
import type { Task } from "../../lib/tasks-logic";
import type { Move } from "../../lib/timeline/cascade";

/**
 * Operações mínimas que os componentes de calendário precisam, independentes de onde
 * as tarefas vêm (uma lista, ou "Meu dia" com tarefas de várias listas).
 */
export type TaskOps = {
  /** cor do status e se a tarefa está concluída */
  statusOf: (task: Task) => { color: string; done: boolean };
  reschedule: (moves: Move[], opts?: { announce?: boolean }) => void;
};

export const TaskOpsContext = createContext<TaskOps | null>(null);

export function useTaskOps(): TaskOps {
  const ctx = useContext(TaskOpsContext);
  if (!ctx) throw new Error("useTaskOps precisa estar dentro de um provedor de tarefas");
  return ctx;
}
