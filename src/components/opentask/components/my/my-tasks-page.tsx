import { ChevronRight, ListChecks, Search, SearchX } from "lucide-react";
import Link from "../../shims/next-link";
import { useMemo, useState } from "react";
import { bucketTasks, SECTION_LABEL } from "../../lib/my-sections";
import type { MyTask } from "../../lib/my-tasks";
import { isOverdue } from "../../lib/tasks-logic";
import { PRIORITIES } from "../../ux-repositorio/priorities";
import { normalize } from "../../ux-repositorio/select";
import { Checkbox } from "../../ux-repositorio/checkbox";
import { cn } from "../../ux-repositorio/cn";
import { DatePicker } from "../../ux-repositorio/date-picker";
import { formatRelativeDate } from "../../ux-repositorio/date-utils";
import { EmptyState } from "../../ux-repositorio/display";
import { Input } from "../../ux-repositorio/input";
import { PriorityPicker, StatusPicker } from "../../ux-repositorio/pickers";
import { Tabs } from "../../ux-repositorio/tabs";
import { tagColor } from "../../ux-repositorio/tag-colors";
import { StatusCircle, withDay } from "../views/list/cells";
import { useMyTasks } from "./my-tasks-store";

type GroupMode = "due" | "list" | "priority";
type Group = { key: string; label: string; danger?: boolean; tasks: MyTask[] };

const GRID = "grid grid-cols-[minmax(260px,1fr)_150px_130px_140px] items-center gap-2";

function Row({ task, workspaceId }: { task: MyTask; workspaceId: string }) {
  const my = useMyTasks();
  const done = my.isDone(task);
  const statuses = my.statusesFor(task.listId);
  const st = statuses.find((s) => s.id === task.statusId);
  const due = task.dueAt ? new Date(task.dueAt) : null;
  const overdue = isOverdue(task);

  return (
    <div data-testid="my-task" data-task-id={task.id} className={cn(GRID, "border-b border-line/70 bg-surface px-6 py-2 hover:bg-surface-2/60")}>
      <div className="flex min-w-0 items-center gap-3">
        <StatusCircle done={done} color={st?.color ?? "#64748B"} label={task.title} onToggle={() => my.toggleDone(task)} />
        <div className="min-w-0">
          <Link href={`/w/${workspaceId}/l/${task.listId}?task=${task.id}`} className={cn("block truncate text-sm font-medium hover:text-accent", done && "text-ink-3 line-through")}>
            {task.title}
          </Link>
          <p className="flex items-center gap-1.5 truncate text-xs text-ink-3">
            <span className="size-2 shrink-0 rounded-sm" style={{ backgroundColor: tagColor(task.spaceColor).dot }} />
            {task.spaceName} / {task.listName}
          </p>
        </div>
      </div>

      <StatusPicker statuses={statuses} value={task.statusId} onChange={(id) => my.update(task.id, { statusId: id })} />

      <DatePicker
        value={due}
        onChange={(d) => {
          const iso = d ? withDay(task, task.dueAt, d) : null;
          my.reschedule([{ id: task.id, startAt: iso && task.startAt && iso < task.startAt ? iso : task.startAt, dueAt: iso }]);
        }}
        trigger={
          <button
            type="button"
            aria-label={`Prazo de ${task.title}`}
            className={cn("flex h-7 items-center rounded-md px-1.5 text-[13px] hover:bg-surface-3", overdue ? "font-medium text-danger" : due ? "text-ink-2" : "text-ink-3")}
          >
            {due ? formatRelativeDate(due) : "Sem prazo"}
          </button>
        }
      />

      <PriorityPicker value={task.priority} onChange={(p) => my.update(task.id, { priority: p })} />
    </div>
  );
}

export function MyTasksPage({ workspaceId }: { workspaceId: string }) {
  const my = useMyTasks();
  const [mode, setMode] = useState<GroupMode>("due");
  const [query, setQuery] = useState("");
  const [showDone, setShowDone] = useState(false);
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set(["done"]));
  const { tasks, isDone } = my;

  const groups: Group[] = useMemo(() => {
    const q = normalize(query.trim());
    const list = tasks.filter((t) => (showDone || !isDone(t)) && (!q || normalize(`${t.title} ${t.listName} ${t.spaceName}`).includes(q)));

    if (mode === "due") {
      return bucketTasks(list, new Date(), isDone).map((s) => ({ key: s.key, label: SECTION_LABEL[s.key], danger: s.key === "overdue", tasks: s.tasks }));
    }
    if (mode === "priority") {
      return PRIORITIES.map((p) => ({ key: p.value, label: p.label, tasks: list.filter((t) => t.priority === p.value) })).filter((g) => g.tasks.length);
    }
    const byList = new Map<string, Group>();
    for (const t of list) {
      const g = byList.get(t.listId) ?? { key: t.listId, label: `${t.spaceName} / ${t.listName}`, tasks: [] };
      g.tasks.push(t);
      byList.set(t.listId, g);
    }
    return [...byList.values()].sort((a, b) => a.label.localeCompare(b.label, "pt-BR"));
  }, [tasks, isDone, mode, query, showDone]);

  const open = tasks.filter((t) => !isDone(t)).length;
  const overdueN = tasks.filter((t) => !isDone(t) && isOverdue(t)).length;
  const shown = groups.reduce((n, g) => n + g.tasks.length, 0);

  return (
    <div className="flex h-full flex-col">
      <header className="space-y-3 border-b border-line bg-surface px-6 pt-5 pb-3">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="text-[1.3rem] font-extrabold tracking-[-0.02em]">Minhas tarefas</h1>
            <p className="text-sm text-ink-2" data-testid="my-summary">
              {open} {open === 1 ? "tarefa aberta" : "tarefas abertas"}
              {overdueN > 0 && <span className="font-medium text-danger"> · {overdueN} {overdueN === 1 ? "atrasada" : "atrasadas"}</span>}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <div className="w-60">
              <Input size="sm" aria-label="Buscar nas minhas tarefas" placeholder="Buscar…" leftIcon={<Search size={13} />} value={query} onChange={(e) => setQuery(e.target.value)} />
            </div>
            <Checkbox checked={showDone} onChange={setShowDone} label={<span className="text-sm">Mostrar concluídas</span>} />
          </div>
        </div>
        <Tabs
          variant="pill"
          value={mode}
          onChange={setMode}
          tabs={[
            { id: "due", label: "Por prazo" },
            { id: "list", label: "Por lista" },
            { id: "priority", label: "Por prioridade" },
          ]}
        />
      </header>

      <div className="min-h-0 flex-1 overflow-auto">
        <div className="min-w-[760px]">
          <div className={cn(GRID, "sticky top-0 z-20 border-b border-line bg-surface px-6 py-2 text-[11px] font-semibold tracking-wide text-ink-3 uppercase")}>
            <span>Tarefa</span>
            <span>Etapa</span>
            <span>Prazo</span>
            <span>Prioridade</span>
          </div>

          {tasks.length === 0 ? (
            <EmptyState icon={<ListChecks size={22} />} title="Nenhuma tarefa atribuída a você" description="Quando alguém atribuir tarefas a você, elas aparecem aqui, de todas as listas." />
          ) : shown === 0 ? (
            <EmptyState icon={<SearchX size={22} />} title="Nada encontrado" description="Tente outra busca ou mostre as tarefas concluídas." />
          ) : (
            groups.map((g) => {
              const isCollapsed = collapsed.has(g.key);
              return (
                <section key={g.key} aria-label={g.label}>
                  <button
                    type="button"
                    aria-expanded={!isCollapsed}
                    aria-label={`${isCollapsed ? "Expandir" : "Recolher"} ${g.label}`}
                    onClick={() => setCollapsed((s) => (s.has(g.key) ? new Set([...s].filter((k) => k !== g.key)) : new Set(s).add(g.key)))}
                    className={cn(
                      "sticky top-[33px] z-10 flex w-full items-center gap-2 border-b border-line px-6 py-2 text-left text-sm font-semibold",
                      g.danger ? "bg-danger-soft text-danger" : "bg-surface-2",
                    )}
                  >
                    <ChevronRight size={14} className={cn("text-ink-3 transition-transform", !isCollapsed && "rotate-90")} />
                    {g.label}
                    <span className="text-xs font-normal text-ink-3">{g.tasks.length}</span>
                  </button>
                  {!isCollapsed && g.tasks.map((t) => <Row key={t.id} task={t} workspaceId={workspaceId} />)}
                </section>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
