import { BarChart3, CalendarDays, ChevronRight, Kanban, List as ListIcon, Search } from "lucide-react";
import { NodeIcon } from "../../ux-repositorio/node-icons";
import Link from "../../shims/next-link";
import { useMemo, useState } from "react";
import { MyTasksProvider, useMyTasks } from "../my/my-tasks-store";
import { FolderOverview } from "./folder-overview";
import { AssigneesCell, DateCell, PriorityCell, StatusCell, StatusCircle } from "../views/list/cells";
import type { FolderData } from "../../lib/scope";
import type { MyTask } from "../../lib/my-tasks";
import { isOverdue, type StatusCategory } from "../../lib/tasks-logic";
import { AvatarGroup, Badge } from "../../ux-repositorio/display";
import { cn } from "../../ux-repositorio/cn";
import { Input } from "../../ux-repositorio/input";
import { MultiSelect, normalize } from "../../ux-repositorio/select";
import { Tabs } from "../../ux-repositorio/tabs";
import { tagColor } from "../../ux-repositorio/tag-colors";
import { formatRelativeDate } from "../../ux-repositorio/date-utils";

/** Os 3 grupos fixos da visão de pasta (Cancelado conta como Concluído). */
export const GROUPS: Array<{ id: StatusCategory; label: string; hint: string }> = [
  { id: "todo", label: "Não iniciado", hint: "Ainda não começou" },
  { id: "doing", label: "Em andamento", hint: "Em andamento ou em revisão" },
  { id: "done", label: "Concluído", hint: "Concluídas e canceladas" },
];

type Props = {
  workspaceId: string;
  folder: { id: string; name: string; spaceName: string; icon?: string | null; color?: string | null };
  data: FolderData;
  editable: boolean;
};

export function FolderView({ workspaceId, folder, data, editable }: Props) {
  return (
    <MyTasksProvider workspaceId={workspaceId} data={data}>
      <Inner workspaceId={workspaceId} folder={folder} data={data} editable={editable} />
    </MyTasksProvider>
  );
}

function Inner({ workspaceId, folder, data, editable }: Props) {
  const my = useMyTasks();
  const [tab, setTab] = useState<"overview" | "list" | "board">("overview");
  const [query, setQuery] = useState("");
  const [listIds, setListIds] = useState<string[]>([]);
  const [peopleIds, setPeopleIds] = useState<string[]>([]);
  const [collapsed, setCollapsed] = useState<Set<StatusCategory>>(new Set(["done"]));

  const catOf = (t: MyTask): StatusCategory => (t.completedAt ? "done" : (my.statusesFor(t.listId).find((s) => s.id === t.statusId)?.category ?? "todo"));

  const filtered = useMemo(() => {
    const q = normalize(query.trim());
    return my.tasks.filter((t) => {
      if (q && !normalize(t.title).includes(q)) return false;
      if (listIds.length && !listIds.includes(t.listId)) return false;
      if (peopleIds.length && !t.assigneeIds.some((a) => peopleIds.includes(a))) return false;
      return true;
    });
  }, [my.tasks, query, listIds, peopleIds]);

  const byGroup = useMemo(() => {
    const m: Record<StatusCategory, MyTask[]> = { todo: [], doing: [], done: [] };
    for (const t of filtered) m[catOf(t)].push(t);
    return m;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filtered, my.statusesFor]);

  const total = my.tasks.length;

  return (
    <div className="flex h-full min-h-0 flex-col">
      <header className="space-y-3 border-b border-line bg-surface px-6 pt-5">
        <div className="flex flex-wrap items-center gap-3">
          <span className="grid size-8 place-items-center rounded-lg bg-surface-3 text-ink-2">
            <NodeIcon icon={folder.icon} color={folder.color} size={17} />
          </span>
          <div>
            <p className="text-xs text-ink-3">{folder.spaceName}</p>
            <h1 className="text-[1.3rem] font-extrabold tracking-[-0.02em]" data-testid="folder-title">
              {folder.name}
            </h1>
          </div>
          <div className="ml-auto flex items-center gap-2" aria-label="Resumo da pasta">
            {GROUPS.map((g) => (
              <span key={g.id} className="rounded-full bg-surface-2 px-2.5 py-1 text-xs text-ink-2" data-testid={`folder-count-${g.id}`}>
                {g.label}: <b className="text-ink">{byGroup[g.id].length}</b>
              </span>
            ))}
          </div>
        </div>
        <Tabs
          tabs={[
            { id: "overview", label: "Visão geral", icon: <BarChart3 size={14} /> },
            { id: "list", label: "Lista", icon: <ListIcon size={14} /> },
            { id: "board", label: "Quadro", icon: <Kanban size={14} /> },
          ]}
          value={tab}
          onChange={(v) => setTab(v as "overview" | "list" | "board")}
          className="border-b-0"
        />
      </header>

      {tab !== "overview" && (
      <div className="flex flex-wrap items-center gap-2 border-b border-line bg-surface px-6 py-2">
        <div className="w-56">
          <Input size="sm" aria-label="Buscar tarefas da pasta" placeholder="Buscar nesta pasta…" leftIcon={<Search size={13} />} value={query} onChange={(e) => setQuery(e.target.value)} />
        </div>
        <div className="w-48">
          <MultiSelect
            values={listIds}
            onChange={setListIds}
            options={data.listOrder.map((l) => ({ value: l.id, label: l.name }))}
            placeholder="Todas as listas"
            ariaLabel="Filtrar por lista"
            className="h-8"
          />
        </div>
        <div className="w-48">
          <MultiSelect
            values={peopleIds}
            onChange={setPeopleIds}
            options={data.people.map((p) => ({ value: p.id, label: p.name }))}
            placeholder="Todas as pessoas"
            ariaLabel="Filtrar por responsável"
            className="h-8"
          />
        </div>
        <span className="ml-auto text-xs text-ink-3" aria-live="polite">
          {filtered.length === total ? `${total} ${total === 1 ? "tarefa" : "tarefas"}` : `${filtered.length} de ${total}`}
        </span>
      </div>
      )}

      <div className="min-h-0 flex-1 overflow-auto bg-app">
        {total === 0 ? (
          <p className="px-6 py-4 text-sm text-ink-3" role="status">
            Esta pasta ainda não tem tarefas. Abra uma das listas da pasta, na barra lateral, e crie a primeira.
          </p>
        ) : tab === "overview" ? (
          <FolderOverview workspaceId={workspaceId} listOrder={data.listOrder} tasks={my.tasks} />
        ) : tab === "list" ? (
          <div className="mx-auto max-w-6xl space-y-5 px-6 py-5">
            <div className="hidden grid-cols-[28px_minmax(220px,1fr)_170px_150px_90px_120px_130px] gap-1 border-b border-line px-3 pb-1.5 text-[11px] font-semibold tracking-wide text-ink-3 uppercase md:grid" aria-hidden>
              <span />
              <span>Tarefa</span>
              <span>Lista</span>
              <span>Etapa</span>
              <span>Resp.</span>
              <span>Prazo</span>
              <span>Prioridade</span>
            </div>
            {GROUPS.map((g) => {
              const items = byGroup[g.id];
              const open = !collapsed.has(g.id);
              return (
                <section key={g.id} aria-label={g.label} data-testid={`folder-group-${g.id}`}>
                  <button
                    type="button"
                    aria-expanded={open}
                    onClick={() => setCollapsed((c) => {
                      const n = new Set(c);
                      if (n.has(g.id)) n.delete(g.id);
                      else n.add(g.id);
                      return n;
                    })}
                    className="mb-1.5 flex items-center gap-2 text-sm"
                  >
                    <ChevronRight size={14} className={cn("text-ink-3 transition-transform", open && "rotate-90")} />
                    <span className="rounded bg-surface-3 px-2 py-0.5 text-[11px] font-bold tracking-wide text-ink-2 uppercase">{g.label}</span>
                    <span className="text-xs text-ink-3">{items.length}</span>
                    <span className="text-xs font-normal text-ink-3">{g.hint}</span>
                  </button>
                  {open &&
                    (items.length === 0 ? (
                      <p className="px-1 py-1 text-sm text-ink-3">Nenhuma tarefa aqui.</p>
                    ) : (
                      <div className="overflow-hidden rounded-xl border border-line bg-surface" role="table" aria-label={g.label}>
                        {items.map((t) => (
                          <FolderTaskRow key={t.id} task={t} workspaceId={workspaceId} editable={editable} />
                        ))}
                      </div>
                    ))}
                </section>
              );
            })}
          </div>
        ) : (
          <div className="grid h-full min-w-[760px] grid-cols-3 gap-4 p-5">
            {GROUPS.map((g) => (
              <section key={g.id} aria-label={g.label} data-testid={`folder-column-${g.id}`} className="flex min-h-0 flex-col rounded-xl bg-surface-2/70 p-2">
                <h2 className="flex items-center gap-2 px-2 py-1.5 text-sm font-semibold">
                  {g.label}
                  <span className="rounded-full bg-surface px-2 py-0.5 text-xs font-medium text-ink-2">{byGroup[g.id].length}</span>
                </h2>
                <div className="min-h-0 flex-1 space-y-2 overflow-auto p-1">
                  {byGroup[g.id].map((t) => (
                    <FolderCard key={t.id} task={t} workspaceId={workspaceId} editable={editable} />
                  ))}
                </div>
              </section>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

const href = (ws: string, t: MyTask) => `/w/${ws}/l/${t.listId}?task=${t.id}`;

function ListBadge({ task }: { task: MyTask }) {
  return (
    <span className="inline-flex max-w-full items-center gap-1.5 truncate text-xs text-ink-3" title={`Lista: ${task.listName}`}>
      <ListIcon size={12} className="shrink-0" style={{ color: tagColor(task.spaceColor).dot }} />
      <span className="truncate">{task.listName}</span>
    </span>
  );
}

function FolderTaskRow({ task, workspaceId, editable }: { task: MyTask; workspaceId: string; editable: boolean }) {
  const my = useMyTasks();
  const done = my.isDone(task);
  const st = my.statusesFor(task.listId).find((s) => s.id === task.statusId);
  return (
    <div
      role="row"
      data-testid="folder-task"
      data-task-id={task.id}
      className="grid grid-cols-[28px_minmax(220px,1fr)_170px_150px_90px_120px_130px] items-center gap-1 border-b border-line/70 px-3 py-1.5 text-sm last:border-b-0 hover:bg-surface-2/60"
    >
      <StatusCircle done={done} color={st?.color ?? "#64748B"} label={task.title} disabled={!editable} onToggle={() => my.toggleDone(task)} />
      <Link href={href(workspaceId, task)} className={cn("truncate font-medium hover:text-accent", done && "text-ink-3 line-through")}>
        {task.title}
      </Link>
      <ListBadge task={task} />
      <StatusCell task={task} statuses={my.statusesFor(task.listId)} onChange={(id) => my.update(task.id, { statusId: id })} disabled={!editable} />
      <AssigneesCell task={task} people={my.people} onChange={() => {}} disabled />
      <DateCell
        task={task}
        field="dueAt"
        onChange={(iso) => my.reschedule([{ id: task.id, startAt: task.startAt && iso && task.startAt > iso ? iso : task.startAt, dueAt: iso }], { announce: true })}
        disabled={!editable}
      />
      <PriorityCell task={task} onChange={(p) => my.update(task.id, { priority: p })} disabled={!editable} />
    </div>
  );
}

function FolderCard({ task, workspaceId, editable }: { task: MyTask; workspaceId: string; editable: boolean }) {
  const my = useMyTasks();
  const done = my.isDone(task);
  const overdue = isOverdue(task);
  const assignees = my.people.filter((p) => task.assigneeIds.includes(p.id));
  return (
    <article data-testid="folder-card" data-task-id={task.id} className="space-y-2 rounded-lg border border-line bg-surface p-3 shadow-card">
      <Link href={href(workspaceId, task)} className={cn("block text-sm font-medium hover:text-accent", done && "text-ink-3 line-through")}>
        {task.title}
      </Link>
      <ListBadge task={task} />
      <div className="flex items-center justify-between gap-2">
        <StatusCell task={task} statuses={my.statusesFor(task.listId)} onChange={(id) => my.update(task.id, { statusId: id })} disabled={!editable} />
        {assignees.length > 0 && <AvatarGroup people={assignees} max={3} size="xs" />}
      </div>
      {task.dueAt && (
        <p className={cn("inline-flex items-center gap-1 text-xs", overdue ? "font-medium text-danger" : "text-ink-3")}>
          <CalendarDays size={12} />
          {formatRelativeDate(new Date(task.dueAt))}
          {overdue && <Badge tone="danger">Atrasada</Badge>}
        </p>
      )}
    </article>
  );
}
