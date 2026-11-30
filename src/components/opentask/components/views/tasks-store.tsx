import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  bulkAssigneeAction,
  bulkTagAction,
  bulkUpdateAction,
  createTagAction,
  createTaskAction,
  deleteTasksAction,
  setAssigneesAction,
  setTagsAction,
  updateTaskAction,
  type TaskPatch,
} from "../../routes/list/task-actions";
import type { ListData } from "../../lib/tasks";
import { extendAncestors, type IncomingLink, type LinkedTask, type Dependency, type FieldDef, type FieldOption, type FieldValue, type Person, type RelationType, type Status, type Tag, type Task } from "../../lib/tasks-logic";
import { duplicateTaskAction, getTaskAction } from "../../routes/list/task-actions";
import { subscribeAuthed } from "../../shims/supabase-client";
import { addDependencyAction, removeDependencyAction, rescheduleAction, setDependencyLagAction } from "../../routes/list/schedule-actions";
import { planReschedule, wouldCreateCycle, type CascadeMode, type DateChange, type Dep, type Move } from "../../lib/timeline/cascade";
import { usePersistedState } from "../../lib/use-persisted-state";
import { TaskOpsContext, type TaskOps } from "./task-ops";
import { setTaskLinksAction } from "../../routes/list/links-actions";
import { applyDevFlowAction, createStatusAction, deleteStatusAction, reorderStatusesAction, updateStatusAction } from "../../routes/list/status-actions";
import { addFieldOptionAction, createFieldAction, deleteFieldAction, setFieldValueAction, updateFieldAction } from "../../routes/list/panel-actions";
import { useToast } from "../../ux-repositorio/toast";

export type NewTask = Partial<Omit<Task, "id" | "listId" | "completedAt" | "createdAt">> & { title: string };

type Store = {
  workspaceId: string;
  list: ListData["list"];
  statuses: Status[];
  people: Person[];
  tags: Tag[];
  fields: FieldDef[];
  createStatus: (input: { name: string; color: string; category: Status["category"] }) => Promise<boolean>;
  updateStatus: (statusId: string, patch: { name?: string; color?: string; category?: Status["category"] }) => Promise<boolean>;
  moveStatus: (statusId: string, dir: -1 | 1) => Promise<void>;
  deleteStatus: (statusId: string, moveToId: string) => Promise<boolean>;
  applyDevFlow: () => Promise<boolean>;
  /** atualiza o contador de objetivos da tarefa na tela */
  setObjectiveCounts: (taskId: string, total: number, done: number) => void;
  /** campos de vínculo: informações das tarefas ligadas e vínculos recebidos */
  linkInfo: Record<string, LinkedTask>;
  incoming: Record<string, IncomingLink[]>;
  setLinks: (taskId: string, fieldId: string, items: LinkedTask[]) => void;
  /** todas as listas do workspace */
  lists: ListData["lists"];
  /** Pede para mover tarefas para outra lista (abre a janela com o aviso de perdas). */
  requestMove: (ids: string[]) => void;
  moveRequest: string[] | null;
  closeMove: () => void;
  /** Tira tarefas (e subtarefas) desta lista na tela, depois de movidas. */
  detach: (ids: string[]) => void;
  deps: Dependency[];
  relations: Dependency[];
  cascadeMode: CascadeMode;
  setCascadeMode: (m: CascadeMode) => void;
  /** Reagenda tarefas (com cascata das dependências, desfazer e salvamento em lote). */
  reschedule: (moves: Move[], opts?: { mode?: CascadeMode; announce?: boolean }) => void;
  addDependency: (predecessorId: string, successorId: string, lagDays?: number, type?: RelationType) => Promise<boolean>;
  removeDependency: (depId: string) => void;
  setDependencyLag: (depId: string, lagDays: number) => void;
  tasks: Task[];
  taskById: (id: string) => Task | undefined;
  setField: (taskId: string, fieldId: string, value: FieldValue | null) => void;
  addFieldOption: (fieldId: string, name: string, color: string) => Promise<FieldOption | null>;
  createField: (input: { name: string; type: FieldDef["type"]; options?: FieldOption[]; config?: FieldDef["config"] }) => Promise<FieldDef | null>;
  updateField: (fieldId: string, patch: { name?: string; options?: FieldOption[]; config?: FieldDef["config"] }) => Promise<boolean>;
  deleteField: (fieldId: string) => Promise<boolean>;
  create: (input: NewTask) => Task | null;
  update: (taskId: string, patch: TaskPatch) => void;
  setAssignees: (taskId: string, ids: string[]) => void;
  setTags: (taskId: string, ids: string[]) => void;
  createTag: (name: string, color: string) => Promise<Tag | null>;
  bulkUpdate: (ids: string[], patch: TaskPatch) => void;
  bulkAssignee: (ids: string[], userId: string, mode: "add" | "remove") => void;
  bulkTag: (ids: string[], tagId: string, mode: "add" | "remove") => void;
  remove: (ids: string[]) => Promise<boolean>;
  /** Duplica a tarefa (com subtarefas); devolve o id da cópia principal. */
  duplicate: (taskId: string) => Promise<string | null>;
  /** Troca tarefas inteiras (ex.: resposta do servidor ou mudança em tempo real). */
  merge: (tasks: Task[]) => void;
};

const Ctx = createContext<Store | null>(null);

export function useTasksStore() {
  const s = useContext(Ctx);
  if (!s) throw new Error("useTasksStore precisa estar dentro de <TasksStoreProvider>");
  return s;
}

const patchToTask = (patch: TaskPatch): Partial<Task> => {
  const { statusId, startAt, dueAt, allDay, estimateMinutes, ...rest } = patch;
  const out: Partial<Task> = { ...(rest as Partial<Task>) };
  if (statusId !== undefined) out.statusId = statusId;
  if (startAt !== undefined) out.startAt = startAt;
  if (dueAt !== undefined) out.dueAt = dueAt;
  if (allDay !== undefined) out.allDay = allDay;
  if (estimateMinutes !== undefined) out.estimateMinutes = estimateMinutes;
  delete (out as { description?: string }).description;
  return out;
};

const CASCADE_DEFAULT: { mode: CascadeMode } = { mode: "push" };

export function TasksStoreProvider({ workspaceId, data, children }: { workspaceId: string; data: ListData; children: ReactNode }) {
  const toast = useToast();
  const [tasks, setTasks] = useState<Task[]>(data.tasks);
  const [tags, setTagsState] = useState<Tag[]>(data.tags);
  const [fields, setFields] = useState<FieldDef[]>(data.fields);
  const [statuses, setStatuses] = useState<Status[]>(data.statuses);
  const [moveRequest, setMoveRequest] = useState<string[] | null>(null);
  const [linkInfo, setLinkInfo] = useState<Record<string, LinkedTask>>(data.linkInfo);
  const [deps, setDeps] = useState<Dependency[]>(data.deps);
  const [relations, setRelations] = useState<Dependency[]>(data.relations);
  const depsRef = useRef(deps);
  depsRef.current = deps;
  const relationsRef = useRef(relations);
  relationsRef.current = relations;
  const [cascadePref, setCascadePref] = usePersistedState<{ mode: CascadeMode }>(`opentask:cascade:${data.list.id}`, CASCADE_DEFAULT);
  const cascadeModeRef = useRef<CascadeMode>(cascadePref.mode);
  cascadeModeRef.current = cascadePref.mode;
  const ref = useRef(tasks);
  ref.current = tasks;

  const apply = useCallback((fn: (prev: Task[]) => Task[]) => {
    setTasks((prev) => {
      const next = fn(prev);
      ref.current = next;
      return next;
    });
  }, []);

  const statusCategory = useCallback((id: string) => statuses.find((s) => s.id === id)?.category, [statuses]);

  const optimisticPatch = useCallback(
    (ids: Set<string>, patch: TaskPatch) => {
      const base = patchToTask(patch);
      apply((prev) =>
        prev.map((t) => {
          if (!ids.has(t.id)) return t;
          const next = { ...t, ...base };
          if (patch.statusId !== undefined && patch.statusId !== t.statusId) {
            next.completedAt = statusCategory(patch.statusId) === "done" ? new Date().toISOString() : null;
          }
          return next;
        }),
      );
    },
    [apply, statusCategory],
  );

  const fail = useCallback((error: string) => toast.show({ title: error, tone: "error" }), [toast]);

  const merge = useCallback(
    (incoming: Task[]) => {
      const map = new Map(incoming.map((t) => [t.id, t]));
      apply((prev) => {
        const seen = new Set<string>();
        const next = prev.map((t) => {
          const n = map.get(t.id);
          if (n) seen.add(t.id);
          return n ?? t;
        });
        for (const t of incoming) if (!seen.has(t.id)) next.push(t);
        return next;
      });
    },
    [apply],
  );

  const create = useCallback(
    (input: NewTask) => {
      const id = crypto.randomUUID();
      const firstTodo = [...statuses].sort((a, b) => a.position - b.position).find((s) => s.category === "todo") ?? statuses[0];
      const parent = input.parentId ? ref.current.find((t) => t.id === input.parentId) : undefined;
      const task: Task = {
        id,
        listId: data.list.id,
        parentId: input.parentId ?? null,
        kind: input.kind ?? "task",
        title: input.title.trim(),
        statusId: input.statusId ?? firstTodo?.id ?? "",
        priority: input.priority ?? "none",
        startAt: input.startAt ?? null,
        dueAt: input.dueAt ?? null,
        allDay: input.allDay ?? true,
        estimateMinutes: input.estimateMinutes ?? null,
        position: input.position ?? ref.current.reduce((m, t) => Math.max(m, t.position), 0) + 1000,
        completedAt: null,
        recurrence: input.recurrence ?? null,
        assigneeIds: input.assigneeIds ?? [],
        tagIds: input.tagIds ?? [],
        fields: {},
        createdAt: new Date().toISOString(),
      };
      if (!task.title) return null;
      if (parent && !input.statusId) task.statusId = parent.statusId;
      apply((prev) => [...prev, task]);

      void createTaskAction(workspaceId, {
        id,
        listId: task.listId,
        parentId: task.parentId,
        title: task.title,
        statusId: task.statusId,
        priority: task.priority,
        assigneeIds: task.assigneeIds,
        tagIds: task.tagIds,
        startAt: task.startAt,
        dueAt: task.dueAt,
        allDay: task.allDay,
        position: task.position,
        kind: task.kind,
      }).then((r) => {
        if (r.ok) merge([r.task, ...(r.related ?? []).filter((t) => t.listId === data.list.id)]);
        else {
          apply((prev) => prev.filter((t) => t.id !== id));
          fail(r.error);
        }
      });
      return task;
    },
    [apply, data.list.id, statuses, fail, merge, workspaceId],
  );

  const updateFields = useCallback(
    (taskId: string, patch: TaskPatch) => {
      const before = ref.current.find((t) => t.id === taskId);
      if (!before) return;
      optimisticPatch(new Set([taskId]), patch);
      if (patch.startAt !== undefined || patch.dueAt !== undefined) {
        const next = ref.current.map((t) => (t.id === taskId ? { ...t, ...(patch.startAt !== undefined ? { startAt: patch.startAt } : {}), ...(patch.dueAt !== undefined ? { dueAt: patch.dueAt } : {}) } : t));
        const ext = extendAncestors(next, [taskId]);
        if (ext.length) {
          apply((prev) => prev.map((t) => ext.find((e) => e.id === t.id) ?? t));
          toast.show({ title: "Prazo da tarefa-pai ajustado", tone: "success" });
        }
      }
      void updateTaskAction(workspaceId, taskId, patch).then((r) => {
        if (r.ok) merge([r.task, ...(r.related ?? []).filter((t) => t.listId === data.list.id)]);
        else {
          merge([before]);
          fail(r.error);
        }
      });
    },
    [data.list.id, fail, merge, optimisticPatch, toast, workspaceId, apply],
  );

  const applyDateChanges = useCallback(
    (changes: Array<Pick<DateChange, "id" | "startAt" | "dueAt">>) => {
      const m = new Map(changes.map((c) => [c.id, c]));
      apply((prev) =>
        prev.map((t) => {
          const c = m.get(t.id);
          return c ? { ...t, startAt: c.startAt, dueAt: c.dueAt } : t;
        }),
      );
    },
    [apply],
  );

  const restoreDates = useCallback(
    (before: Array<{ id: string; startAt: string | null; dueAt: string | null }>) => {
      applyDateChanges(before);
      void rescheduleAction(workspaceId, before, "none").then((r) => {
        if (r.ok) merge(r.tasks.filter((t) => t.listId === data.list.id));
        else fail(r.error);
      });
    },
    [applyDateChanges, data.list.id, fail, merge, workspaceId],
  );

  const reschedule = useCallback(
    (moves: Move[], opts?: { mode?: CascadeMode; announce?: boolean }) => {
      const mode = opts?.mode ?? cascadeModeRef.current;
      const sched = new Map(ref.current.map((t) => [t.id, { id: t.id, startAt: t.startAt, dueAt: t.dueAt, allDay: t.allDay }]));
      const localDeps: Dep[] = depsRef.current.map((d) => ({ predecessorId: d.predecessorId, successorId: d.successorId, lagDays: d.lagDays }));
      const plan = planReschedule(sched, localDeps, moves, mode);
      if (plan.cycle) {
        fail("Há uma dependência circular entre estas tarefas.");
        return;
      }
      if (plan.changes.length === 0) return;

      const before = plan.changes.map((c) => {
        const t = ref.current.find((x) => x.id === c.id)!;
        return { id: t.id, startAt: t.startAt, dueAt: t.dueAt };
      });
      applyDateChanges(plan.changes);
      // subtarefa com data: o pai (e os avós) acompanham (só esticam)
      const moved = ref.current.map((t) => {
        const c = plan.changes.find((x) => x.id === t.id);
        return c ? { ...t, startAt: c.startAt, dueAt: c.dueAt } : t;
      });
      const ext = extendAncestors(moved, plan.changes.map((c) => c.id));
      if (ext.length) {
        for (const e of ext) {
          const old = ref.current.find((x) => x.id === e.id);
          if (old && !before.some((b) => b.id === e.id)) before.push({ id: old.id, startAt: old.startAt, dueAt: old.dueAt });
        }
        applyDateChanges(ext.map((e) => ({ id: e.id, startAt: e.startAt, dueAt: e.dueAt })));
      }

      void rescheduleAction(workspaceId, moves, mode).then((r) => {
        if (!r.ok) {
          applyDateChanges(before);
          fail(r.error);
          return;
        }
        merge(r.tasks.filter((t) => t.listId === data.list.id));
      });

      const n = plan.cascaded.length;
      if (n > 0 || opts?.announce || ext.length > 0) {
        toast.show({
          title: n > 0 ? `${n} ${n === 1 ? "tarefa encadeada foi reagendada" : "tarefas encadeadas foram reagendadas"}` : ext.length > 0 ? "Prazo da tarefa-pai ajustado" : "Tarefa reagendada",
          tone: "success",
          action: { label: "Desfazer", onClick: () => restoreDates(before) },
        });
      }
    },
    [applyDateChanges, data.list.id, fail, merge, restoreDates, toast, workspaceId],
  );

  const update = useCallback(
    (taskId: string, patch: TaskPatch) => {
      const t = ref.current.find((x) => x.id === taskId);
      if (!t) return;
      // mudanças de datas passam pelo reagendamento (cascata das dependências)
      if ((patch.startAt !== undefined || patch.dueAt !== undefined) && patch.allDay === undefined) {
        const { startAt, dueAt, ...rest } = patch;
        reschedule([{ id: taskId, startAt: startAt !== undefined ? startAt : t.startAt, dueAt: dueAt !== undefined ? dueAt : t.dueAt }]);
        if (Object.keys(rest).length) updateFields(taskId, rest);
        return;
      }
      updateFields(taskId, patch);
    },
    [reschedule, updateFields],
  );

  const addDependency = useCallback(
    async (predecessorId: string, successorId: string, lagDays = 0, type: RelationType = "FS") => {
      const localDeps: Dep[] = depsRef.current.map((d) => ({ predecessorId: d.predecessorId, successorId: d.successorId, lagDays: d.lagDays }));
      const linked = (d: Dependency) => (d.predecessorId === predecessorId && d.successorId === successorId) || (d.predecessorId === successorId && d.successorId === predecessorId && type === "related");
      if (depsRef.current.some(linked) || relationsRef.current.some(linked)) {
        fail("Essas tarefas já estão vinculadas.");
        return false;
      }
      if (type === "FS" && wouldCreateCycle(localDeps, predecessorId, successorId)) {
        fail("Isso criaria uma dependência circular.");
        return false;
      }
      const r = await addDependencyAction(workspaceId, predecessorId, successorId, lagDays, cascadeModeRef.current, type);
      if (!r.ok) {
        fail(r.error);
        return false;
      }
      const setter = type === "FS" ? setDeps : setRelations;
      setter((prev) => (prev.some((d) => d.id === r.dep.id) ? prev : [...prev, r.dep]));
      if (r.tasks.length) merge(r.tasks.filter((t) => t.listId === data.list.id));
      if (r.cascaded.length > 0) {
        const before = r.changes.map((c) => ({ id: c.id, startAt: ref.current.find((x) => x.id === c.id)?.startAt ?? null, dueAt: ref.current.find((x) => x.id === c.id)?.dueAt ?? null }));
        void before;
        toast.show({ title: `${r.cascaded.length} ${r.cascaded.length === 1 ? "tarefa foi reagendada" : "tarefas foram reagendadas"} para respeitar a dependência`, tone: "success" });
      }
      return true;
    },
    [data.list.id, fail, merge, toast, workspaceId],
  );

  const removeDependency = useCallback(
    (depId: string) => {
      const before = depsRef.current.find((d) => d.id === depId) ?? relationsRef.current.find((d) => d.id === depId);
      if (!before) return;
      const setter = before.type === "FS" ? setDeps : setRelations;
      setter((prev) => prev.filter((d) => d.id !== depId));
      void removeDependencyAction(workspaceId, depId).then((r) => {
        if (!r.ok) {
          setter((prev) => [...prev, before]);
          fail(r.error);
        }
      });
    },
    [fail, workspaceId],
  );

  const setDependencyLag = useCallback(
    (depId: string, lagDays: number) => {
      const before = depsRef.current.find((d) => d.id === depId);
      if (!before || before.lagDays === lagDays) return;
      setDeps((prev) => prev.map((d) => (d.id === depId ? { ...d, lagDays } : d)));
      void setDependencyLagAction(workspaceId, depId, lagDays, cascadeModeRef.current).then((r) => {
        if (!r.ok) {
          setDeps((prev) => prev.map((d) => (d.id === depId ? before : d)));
          fail(r.error);
          return;
        }
        if (r.tasks.length) merge(r.tasks.filter((t) => t.listId === data.list.id));
      });
    },
    [data.list.id, fail, merge, workspaceId],
  );

  const setAssignees = useCallback(
    (taskId: string, ids: string[]) => {
      const before = ref.current.find((t) => t.id === taskId);
      if (!before) return;
      apply((prev) => prev.map((t) => (t.id === taskId ? { ...t, assigneeIds: ids } : t)));
      void setAssigneesAction(workspaceId, taskId, ids).then((r) => {
        if (!r.ok) {
          merge([before]);
          fail(r.error);
        }
      });
    },
    [apply, fail, merge, workspaceId],
  );

  const setTags = useCallback(
    (taskId: string, ids: string[]) => {
      const before = ref.current.find((t) => t.id === taskId);
      if (!before) return;
      apply((prev) => prev.map((t) => (t.id === taskId ? { ...t, tagIds: ids } : t)));
      void setTagsAction(workspaceId, taskId, ids).then((r) => {
        if (!r.ok) {
          merge([before]);
          fail(r.error);
        }
      });
    },
    [apply, fail, merge, workspaceId],
  );

  const createTag = useCallback(
    async (name: string, color: string) => {
      const r = await createTagAction(workspaceId, data.list.id, name, color);
      if (!r.ok) {
        fail(r.error);
        return null;
      }
      setTagsState((prev) => (prev.some((t) => t.id === r.tag.id) ? prev : [...prev, r.tag].sort((a, b) => a.name.localeCompare(b.name, "pt-BR"))));
      return r.tag;
    },
    [data.list.id, fail, workspaceId],
  );

  const bulkUpdate = useCallback(
    (ids: string[], patch: TaskPatch) => {
      const set = new Set(ids);
      const before = ref.current.filter((t) => set.has(t.id));
      optimisticPatch(set, patch);
      void bulkUpdateAction(workspaceId, ids, patch).then((r) => {
        if (r.ok) merge(r.tasks);
        else {
          merge(before);
          fail(r.error);
        }
      });
    },
    [fail, merge, optimisticPatch, workspaceId],
  );

  const bulkAssignee = useCallback(
    (ids: string[], userId: string, mode: "add" | "remove") => {
      const set = new Set(ids);
      const before = ref.current.filter((t) => set.has(t.id));
      apply((prev) =>
        prev.map((t) =>
          !set.has(t.id)
            ? t
            : { ...t, assigneeIds: mode === "add" ? [...new Set([...t.assigneeIds, userId])] : t.assigneeIds.filter((u) => u !== userId) },
        ),
      );
      void bulkAssigneeAction(workspaceId, ids, userId, mode).then((r) => {
        if (!r.ok) {
          merge(before);
          fail(r.error);
        }
      });
    },
    [apply, fail, merge, workspaceId],
  );

  const bulkTag = useCallback(
    (ids: string[], tagId: string, mode: "add" | "remove") => {
      const set = new Set(ids);
      const before = ref.current.filter((t) => set.has(t.id));
      apply((prev) =>
        prev.map((t) =>
          !set.has(t.id) ? t : { ...t, tagIds: mode === "add" ? [...new Set([...t.tagIds, tagId])] : t.tagIds.filter((g) => g !== tagId) },
        ),
      );
      void bulkTagAction(workspaceId, ids, tagId, mode).then((r) => {
        if (!r.ok) {
          merge(before);
          fail(r.error);
        }
      });
    },
    [apply, fail, merge, workspaceId],
  );

  const remove = useCallback(
    async (ids: string[]) => {
      const set = new Set(ids);
      // apaga também as subtarefas (o banco faz em cascata)
      const doomed = new Set(ids);
      let grew = true;
      while (grew) {
        grew = false;
        for (const t of ref.current) {
          if (t.parentId && doomed.has(t.parentId) && !doomed.has(t.id)) {
            doomed.add(t.id);
            grew = true;
          }
        }
      }
      const before = ref.current.filter((t) => doomed.has(t.id));
      apply((prev) => prev.filter((t) => !doomed.has(t.id)));
      const r = await deleteTasksAction(workspaceId, [...set]);
      if (!r.ok) {
        merge(before);
        fail(r.error);
        return false;
      }
      return true;
    },
    [apply, fail, merge, workspaceId],
  );

  const setField = useCallback(
    (taskId: string, fieldId: string, value: FieldValue | null) => {
      const before = ref.current.find((t) => t.id === taskId);
      if (!before) return;
      apply((prev) =>
        prev.map((t) => {
          if (t.id !== taskId) return t;
          const next = { ...t.fields };
          if (value === null || value === "" || (Array.isArray(value) && value.length === 0)) delete next[fieldId];
          else next[fieldId] = value;
          return { ...t, fields: next };
        }),
      );
      void setFieldValueAction(workspaceId, taskId, fieldId, value).then((r) => {
        if (!r.ok) {
          merge([before]);
          fail(r.error);
        }
      });
    },
    [apply, fail, merge, workspaceId],
  );

  const addFieldOption = useCallback(
    async (fieldId: string, name: string, color: string) => {
      const r = await addFieldOptionAction(workspaceId, fieldId, name, color);
      if (!r.ok) {
        fail(r.error);
        return null;
      }
      setFields((prev) =>
        prev.map((f) => (f.id === fieldId && !f.options.some((o) => o.id === r.option.id) ? { ...f, options: [...f.options, r.option] } : f)),
      );
      return r.option;
    },
    [fail, workspaceId],
  );

  const createField = useCallback(
    async (input: { name: string; type: FieldDef["type"]; options?: FieldOption[]; config?: FieldDef["config"] }) => {
      const r = await createFieldAction(workspaceId, data.list.id, input);
      if (!r.ok) {
        fail(r.error);
        return null;
      }
      setFields((prev) => (prev.some((f) => f.id === r.field.id) ? prev : [...prev, r.field]));
      return r.field;
    },
    [data.list.id, fail, workspaceId],
  );

  const updateField = useCallback(
    async (fieldId: string, patch: { name?: string; options?: FieldOption[]; config?: FieldDef["config"] }) => {
      const before = fields.find((f) => f.id === fieldId);
      setFields((prev) => prev.map((f) => (f.id === fieldId ? { ...f, ...patch } : f)));
      const r = await updateFieldAction(workspaceId, fieldId, patch);
      if (!r.ok) {
        if (before) setFields((prev) => prev.map((f) => (f.id === fieldId ? before : f)));
        fail(r.error);
        return false;
      }
      return true;
    },
    [fail, fields, workspaceId],
  );

  const deleteField = useCallback(
    async (fieldId: string) => {
      const before = fields;
      setFields((prev) => prev.filter((f) => f.id !== fieldId));
      apply((prev) =>
        prev.map((t) => {
          if (!(fieldId in t.fields)) return t;
          const next = { ...t.fields };
          delete next[fieldId];
          return { ...t, fields: next };
        }),
      );
      const r = await deleteFieldAction(workspaceId, fieldId);
      if (!r.ok) {
        setFields(before);
        fail(r.error);
        return false;
      }
      return true;
    },
    [apply, fail, fields, workspaceId],
  );

  const createStatus = useCallback(
    async (input: { name: string; color: string; category: Status["category"] }) => {
      const r = await createStatusAction(workspaceId, data.list.id, input);
      if (!r.ok) {
        fail(r.error);
        return false;
      }
      setStatuses((prev) => (prev.some((s) => s.id === r.status.id) ? prev : [...prev, r.status]));
      return true;
    },
    [data.list.id, fail, workspaceId],
  );

  const updateStatus = useCallback(
    async (statusId: string, patch: { name?: string; color?: string; category?: Status["category"] }) => {
      const before = statuses.find((s) => s.id === statusId);
      setStatuses((prev) => prev.map((s) => (s.id === statusId ? { ...s, ...patch } : s)));
      if (patch.category) {
        const done = patch.category === "done";
        apply((prev) => prev.map((t) => (t.statusId === statusId ? { ...t, completedAt: done ? (t.completedAt ?? new Date().toISOString()) : null } : t)));
      }
      const r = await updateStatusAction(workspaceId, statusId, patch);
      if (!r.ok) {
        if (before) setStatuses((prev) => prev.map((s) => (s.id === statusId ? before : s)));
        fail(r.error);
        return false;
      }
      return true;
    },
    [apply, fail, statuses, workspaceId],
  );

  const moveStatus = useCallback(
    async (statusId: string, dir: -1 | 1) => {
      const sorted = [...statuses].sort((a, b) => a.position - b.position);
      const i = sorted.findIndex((s) => s.id === statusId);
      const j = i + dir;
      if (i < 0 || j < 0 || j >= sorted.length) return;
      [sorted[i], sorted[j]] = [sorted[j], sorted[i]];
      setStatuses(sorted.map((s, k) => ({ ...s, position: (k + 1) * 1000 })));
      const r = await reorderStatusesAction(workspaceId, data.list.id, sorted.map((s) => s.id));
      if (!r.ok) fail(r.error);
    },
    [data.list.id, fail, statuses, workspaceId],
  );

  const deleteStatus = useCallback(
    async (statusId: string, moveToId: string) => {
      const before = statuses;
      const affected = ref.current.filter((t) => t.statusId === statusId);
      setStatuses((prev) => prev.filter((s) => s.id !== statusId));
      apply((prev) => prev.map((t) => (t.statusId === statusId ? { ...t, statusId: moveToId } : t)));
      const r = await deleteStatusAction(workspaceId, statusId, moveToId);
      if (!r.ok) {
        setStatuses(before);
        merge(affected);
        fail(r.error);
        return false;
      }
      return true;
    },
    [apply, fail, merge, statuses, workspaceId],
  );

  const setLinks = useCallback(
    (taskId: string, fieldId: string, items: LinkedTask[]) => {
      const before = ref.current.find((t) => t.id === taskId);
      if (!before) return;
      setLinkInfo((prev) => ({ ...prev, ...Object.fromEntries(items.map((i) => [i.id, i])) }));
      apply((prev) => prev.map((t) => (t.id === taskId ? { ...t, links: { ...(t.links ?? {}), [fieldId]: items.map((i) => i.id) } } : t)));
      void setTaskLinksAction(workspaceId, taskId, fieldId, items.map((i) => i.id)).then((r) => {
        if (!r.ok) {
          merge([before]);
          fail(r.error);
        }
      });
    },
    [apply, fail, merge, workspaceId],
  );

  const setObjectiveCounts = useCallback(
    (taskId: string, total: number, done: number) => apply((prev) => prev.map((t) => (t.id === taskId ? { ...t, objectives: { total, done } } : t))),
    [apply],
  );

  const detach = useCallback(
    (ids: string[]) => {
      const gone = new Set(ids);
      let grew = true;
      while (grew) {
        grew = false;
        for (const t of ref.current) {
          if (t.parentId && gone.has(t.parentId) && !gone.has(t.id)) {
            gone.add(t.id);
            grew = true;
          }
        }
      }
      apply((prev) => prev.filter((t) => !gone.has(t.id)));
    },
    [apply],
  );

  const applyDevFlow = useCallback(async () => {
    const r = await applyDevFlowAction(workspaceId, data.list.id);
    if (!r.ok) {
      fail(r.error);
      return false;
    }
    setStatuses(r.statuses);
    toast.show({ title: "Fluxo de desenvolvimento aplicado", tone: "success" });
    return true;
  }, [data.list.id, fail, toast, workspaceId]);

  const duplicate = useCallback(
    async (taskId: string) => {
      const r = await duplicateTaskAction(workspaceId, taskId);
      if (!r.ok) {
        fail(r.error);
        return null;
      }
      merge(r.tasks);
      toast.show({ title: "Tarefa duplicada", tone: "success" });
      return r.tasks[0]?.id ?? null;
    },
    [fail, merge, toast, workspaceId],
  );

  // Tempo real: mudanças feitas por outras pessoas (ou pelo servidor, ex.: recorrência) aparecem sozinhas.
  const listId = data.list.id;
  useEffect(() => {
    const timers = new Map<string, ReturnType<typeof setTimeout>>();
    const refetch = (taskId: string) => {
      const prev = timers.get(taskId);
      if (prev) clearTimeout(prev);
      timers.set(
        taskId,
        setTimeout(async () => {
          timers.delete(taskId);
          const r = await getTaskAction(workspaceId, taskId);
          if (!r.ok) return;
          if (r.task && r.task.listId === listId) merge([r.task]);
          else apply((cur) => cur.filter((t) => t.id !== taskId));
        }, 350),
      );
    };
    const idOf = (row: unknown, key: string) => (row && typeof row === "object" ? ((row as Record<string, unknown>)[key] as string | undefined) : undefined);

    const stop = subscribeAuthed((supabase) =>
      supabase
        .channel(`list-${listId}-${crypto.randomUUID()}`)
        .on("postgres_changes", { event: "*", schema: "public", table: "ot_tasks", filter: `list_id=eq.${listId}` }, (p: { eventType: string; new: unknown; old: unknown }) => {
          if (p.eventType === "DELETE") {
            const gone = idOf(p.old, "id");
            if (gone) apply((cur) => cur.filter((t) => t.id !== gone));
          } else {
            const changed = idOf(p.new, "id");
            if (changed) refetch(changed);
          }
        })
        .on("postgres_changes", { event: "*", schema: "public", table: "ot_task_assignees" }, (p: { new: unknown; old: unknown }) => {
          const tid = idOf(p.new, "task_id") ?? idOf(p.old, "task_id");
          if (tid && ref.current.some((t) => t.id === tid)) refetch(tid);
        })
        .on("postgres_changes", { event: "*", schema: "public", table: "ot_task_tags" }, (p: { new: unknown; old: unknown }) => {
          const tid = idOf(p.new, "task_id") ?? idOf(p.old, "task_id");
          if (tid && ref.current.some((t) => t.id === tid)) refetch(tid);
        })
        .subscribe(),
    );
    return () => {
      stop();
      timers.forEach(clearTimeout);
    };
  }, [workspaceId, listId, merge, apply]);

  const taskById = useCallback((id: string) => ref.current.find((t) => t.id === id), []);

  const value = useMemo<Store>(
    () => ({
      workspaceId,
      list: data.list,
      statuses,
      createStatus,
      updateStatus,
      moveStatus,
      deleteStatus,
      applyDevFlow,
      setObjectiveCounts,
      linkInfo,
      incoming: data.incoming,
      setLinks,
      lists: data.lists,
      requestMove: (ids: string[]) => setMoveRequest(ids),
      moveRequest,
      closeMove: () => setMoveRequest(null),
      detach,
      people: data.people,
      tags,
      fields,
      deps,
      relations,
      cascadeMode: cascadePref.mode,
      setCascadeMode: (m: CascadeMode) => setCascadePref({ mode: m }),
      reschedule,
      addDependency,
      removeDependency,
      setDependencyLag,
      tasks,
      taskById,
      setField,
      addFieldOption,
      createField,
      updateField,
      deleteField,
      create,
      update,
      setAssignees,
      setTags,
      createTag,
      bulkUpdate,
      bulkAssignee,
      bulkTag,
      remove,
      duplicate,
      merge,
    }),
    [workspaceId, data.list, statuses, createStatus, updateStatus, moveStatus, deleteStatus, applyDevFlow, setObjectiveCounts, linkInfo, data.incoming, setLinks, data.lists, moveRequest, detach, data.people, tags, fields, deps, relations, cascadePref.mode, setCascadePref, reschedule, addDependency, removeDependency, setDependencyLag, tasks, taskById, setField, addFieldOption, createField, updateField, deleteField, create, update, setAssignees, setTags, createTag, bulkUpdate, bulkAssignee, bulkTag, remove, duplicate, merge],
  );

  const ops = useMemo<TaskOps>(
    () => ({
      statusOf: (t) => {
        const st = statuses.find((s) => s.id === t.statusId);
        return { color: st?.color ?? "#8a8a99", done: !!t.completedAt || st?.category === "done" };
      },
      reschedule: (moves, opts) => reschedule(moves, opts),
    }),
    [statuses, reschedule],
  );

  return (
    <Ctx.Provider value={value}>
      <TaskOpsContext.Provider value={ops}>{children}</TaskOpsContext.Provider>
    </Ctx.Provider>
  );
}
