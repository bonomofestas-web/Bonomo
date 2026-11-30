import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from "react";
import { updateTaskAction, type TaskPatch } from "../../routes/list/task-actions";
import { rescheduleAction } from "../../routes/list/schedule-actions";
import type { MyData, MyTask } from "../../lib/my-tasks";
import type { Person, Status, Task } from "../../lib/tasks-logic";
import { TaskOpsContext, type TaskOps } from "../views/task-ops";
import { useToast } from "../../ux-repositorio/toast";

type MyStore = {
  workspaceId: string;
  tasks: MyTask[];
  people: Person[];
  statusesFor: (listId: string) => Status[];
  isDone: (t: Task) => boolean;
  update: (taskId: string, patch: TaskPatch) => void;
  toggleDone: (t: MyTask) => void;
  reschedule: (moves: Array<{ id: string; startAt: string | null; dueAt: string | null }>, opts?: { announce?: boolean }) => void;
  /** Muda o tipo (dia inteiro ↔ com horário) junto com as datas. */
  setSchedule: (taskId: string, s: { allDay: boolean; startAt: string | null; dueAt: string | null }) => void;
};

const Ctx = createContext<MyStore | null>(null);

export function useMyTasks() {
  const s = useContext(Ctx);
  if (!s) throw new Error("useMyTasks precisa estar dentro de <MyTasksProvider>");
  return s;
}

export function MyTasksProvider({ workspaceId, data, children }: { workspaceId: string; data: MyData; children: ReactNode }) {
  const toast = useToast();
  const [tasks, setTasks] = useState<MyTask[]>(data.tasks);
  const ref = useRef(tasks);
  ref.current = tasks;

  const apply = useCallback((fn: (prev: MyTask[]) => MyTask[]) => {
    setTasks((prev) => {
      const next = fn(prev);
      ref.current = next;
      return next;
    });
  }, []);

  const statusesFor = useCallback((listId: string) => data.statusesByList[listId] ?? [], [data.statusesByList]);
  const isDone = useCallback(
    (t: Task) => !!t.completedAt || data.statusesByList[t.listId]?.find((s) => s.id === t.statusId)?.category === "done",
    [data.statusesByList],
  );

  /** Troca apenas as datas/estado de várias tarefas (resposta do servidor, desfazer...). */
  const mergeServer = useCallback(
    (incoming: Task[]) => {
      const m = new Map(incoming.map((t) => [t.id, t]));
      apply((prev) => prev.map((t) => (m.has(t.id) ? { ...t, ...m.get(t.id)! } : t)));
    },
    [apply],
  );

  const fail = useCallback((error: string) => toast.show({ title: error, tone: "error" }), [toast]);

  const update = useCallback(
    (taskId: string, patch: TaskPatch) => {
      const before = ref.current.find((t) => t.id === taskId);
      if (!before) return;
      const { description, ...rest } = patch;
      void description;
      const optimistic: Partial<MyTask> = { ...(rest as Partial<MyTask>) };
      if (patch.statusId !== undefined && patch.statusId !== before.statusId) {
        const cat = data.statusesByList[before.listId]?.find((s) => s.id === patch.statusId)?.category;
        optimistic.completedAt = cat === "done" ? new Date().toISOString() : null;
      }
      apply((prev) => prev.map((t) => (t.id === taskId ? { ...t, ...optimistic } : t)));
      void updateTaskAction(workspaceId, taskId, patch).then((r) => {
        if (r.ok) mergeServer([r.task]);
        else {
          mergeServer([before]);
          fail(r.error);
        }
      });
    },
    [apply, data.statusesByList, fail, mergeServer, workspaceId],
  );

  const toggleDone = useCallback(
    (t: MyTask) => {
      const sts = [...statusesFor(t.listId)].sort((a, b) => a.position - b.position);
      const target = isDone(t) ? sts.find((s) => s.category === "todo") : sts.find((s) => s.category === "done");
      if (target) update(t.id, { statusId: target.id });
    },
    [isDone, statusesFor, update],
  );

  const reschedule = useCallback(
    (moves: Array<{ id: string; startAt: string | null; dueAt: string | null }>, opts?: { announce?: boolean }) => {
      const before = moves.map((m) => ref.current.find((t) => t.id === m.id)).filter((t): t is MyTask => !!t);
      apply((prev) => prev.map((t) => moves.find((m) => m.id === t.id) ? { ...t, ...moves.find((m) => m.id === t.id)! } : t));
      void rescheduleAction(workspaceId, moves, "push").then((r) => {
        if (!r.ok) {
          mergeServer(before);
          fail(r.error);
          return;
        }
        mergeServer(r.tasks);
        const n = r.cascaded.length;
        if (n > 0 || opts?.announce) {
          toast.show({
            title: n > 0 ? `${n} ${n === 1 ? "tarefa encadeada foi reagendada" : "tarefas encadeadas foram reagendadas"}` : "Tarefa reagendada",
            tone: "success",
            action: {
              label: "Desfazer",
              onClick: () => {
                const back = before.map((t) => ({ id: t.id, startAt: t.startAt, dueAt: t.dueAt }));
                // restaura também as encadeadas (alteradas pelo servidor)
                const extra = r.changes.filter((c) => !back.some((b) => b.id === c.id)).map((c) => {
                  const orig = data.tasks.find((t) => t.id === c.id);
                  return orig ? { id: c.id, startAt: orig.startAt, dueAt: orig.dueAt } : null;
                });
                const all = [...back, ...extra.filter((x): x is NonNullable<typeof x> => !!x)];
                apply((prev) => prev.map((t) => (all.find((a) => a.id === t.id) ? { ...t, ...all.find((a) => a.id === t.id)! } : t)));
                void rescheduleAction(workspaceId, all, "none").then((u) => (u.ok ? mergeServer(u.tasks) : fail(u.error)));
              },
            },
          });
        }
      });
    },
    [apply, data.tasks, fail, mergeServer, toast, workspaceId],
  );

  const setSchedule = useCallback(
    (taskId: string, s: { allDay: boolean; startAt: string | null; dueAt: string | null }) => update(taskId, s),
    [update],
  );

  const value = useMemo<MyStore>(
    () => ({ workspaceId, tasks, people: data.people, statusesFor, isDone, update, toggleDone, reschedule, setSchedule }),
    [workspaceId, tasks, data.people, statusesFor, isDone, update, toggleDone, reschedule, setSchedule],
  );

  const ops = useMemo<TaskOps>(
    () => ({
      statusOf: (t) => {
        const st = data.statusesByList[t.listId]?.find((s) => s.id === t.statusId);
        return { color: st?.color ?? "#8a8a99", done: !!t.completedAt || st?.category === "done" };
      },
      reschedule: (moves, opts) => reschedule(moves, opts),
    }),
    [data.statusesByList, reschedule],
  );

  return (
    <Ctx.Provider value={value}>
      <TaskOpsContext.Provider value={ops}>{children}</TaskOpsContext.Provider>
    </Ctx.Provider>
  );
}
