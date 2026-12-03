import {
  closestCorners,
  DndContext,
  DragOverlay,
  KeyboardSensor,
  PointerSensor,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragOverEvent,
  type DragStartEvent,
} from "@dnd-kit/core";
import { arrayMove, SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { ChevronRight, Plus } from "lucide-react";
import { createContext, useContext, useId, useMemo, useRef, useState } from "react";
import { sortTasks, subtaskProgress, childrenMap, type Task } from "../../../lib/tasks-logic";
import { positionBetween } from "../../../lib/tree-utils";
import { cn } from "../../../ux-repositorio/cn";
import { useHotkey } from "../../../ux-repositorio/hotkeys";
import { PRIORITIES } from "../../../ux-repositorio/priorities";
import { StatusCircle } from "../list/cells";
import { DEFAULT_PREFS, type BoardGroupBy, type ViewPrefs } from "../list/prefs";
import { ListToolbar } from "../list/toolbar";
import { visibleSet } from "../list/view-filter";
import { useTasksStore } from "../tasks-store";
import { CardProps, cardFieldsOf, useCardColor, type CardFieldId } from "../card-props";

/** F5: propriedades e cor escolhidas em "Cartão" (padrão = o cartão de antes). */
const BoardCardCtx = createContext<{ fields: CardFieldId[]; colorOf: ((t: Task) => string) | null; covers?: boolean }>({ fields: ["tags", "due", "priority", "subtasks", "assignees"], colorOf: null });

type Col = { key: string; label: string; color?: string };

function columnOf(t: Task, by: BoardGroupBy): string {
  if (by === "status") return t.statusId;
  if (by === "priority") return t.priority;
  return t.assigneeIds[0] ?? "none";
}

/* ───────────── Cartão ───────────── */
function CardBody({
  task,
  progress,
  overlay,
  editable,
  onOpen,
}: {
  task: Task;
  progress: [number, number];
  overlay?: boolean;
  editable: boolean;
  onOpen: () => void;
}) {
  const store = useTasksStore();
  const card = useContext(BoardCardCtx);
  const status = store.statuses.find((s) => s.id === task.statusId);
  const done = !!task.completedAt || status?.category === "done";
  const sorted = [...store.statuses].sort((a, b) => a.position - b.position);
  void progress; // o progresso agora vem de CardProps ("Subtarefas")
  const accent = card.colorOf && (store.statuses.find((s) => s.id === task.statusId)?.color ?? "") !== card.colorOf(task) ? card.colorOf(task) : null;

  function toggleDone() {
    const target = done ? sorted.find((s) => s.category === "todo") : sorted.find((s) => s.category === "done");
    if (target) store.update(task.id, { statusId: target.id });
  }

  return (
    <div
      data-testid="board-card"
      className={cn(
        "space-y-2 rounded-xl border border-line bg-surface p-3 text-sm shadow-card transition-shadow",
        overlay ? "rotate-1 shadow-pop" : "hover:border-line-strong hover:shadow-pop",
        accent && "border-l-[3px]",
      )}
      style={accent ? { borderLeftColor: accent } : undefined}
    >
      {/* F5: capa na proporção original da imagem (estilo Trello) */}
      {card.covers && task.coverUrl && (
        <button type="button" onClick={onOpen} className="-mx-3 -mt-3 mb-1 block w-[calc(100%+1.5rem)] overflow-hidden rounded-t-xl bg-surface-2" aria-label={`Abrir ${task.title}`}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={task.coverUrl} alt="" loading="lazy" draggable={false} className="block h-auto w-full select-none" onError={(e) => { (e.currentTarget.parentElement as HTMLElement).style.display = "none"; }} />
        </button>
      )}
      <div className="flex items-start gap-2">
        <span className="mt-px">
          <StatusCircle done={done} color={status?.color ?? "#64748B"} label={task.title} disabled={!editable} onToggle={toggleDone} />
        </span>
        <button
          type="button"
          onClick={onOpen}
          className={cn("line-clamp-3 min-w-0 flex-1 text-left leading-snug font-medium hover:text-accent", done && "text-ink-3 line-through")}
        >
          {task.title}
        </button>
      </div>

      {/* etiquetas numa linha própria (como antes); as demais propriedades na linha de baixo */}
      {card.fields.includes("tags") && <CardProps task={task} fields={["tags"]} />}
      <CardProps task={task} fields={card.fields.filter((f) => f !== "tags")} className="text-xs" />
    </div>
  );
}

function SortableCard({ task, progress, editable, onOpen }: { task: Task; progress: [number, number]; editable: boolean; onOpen: () => void }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: task.id, disabled: !editable });
  return (
    <div
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition, opacity: isDragging ? 0.35 : 1 }}
      {...attributes}
      {...listeners}
      role="group"
      aria-roledescription="cartão arrastável"
      aria-label={task.title}
    >
      <CardBody task={task} progress={progress} editable={editable} onOpen={onOpen} />
    </div>
  );
}

/* ───────────── Adicionar cartão ───────────── */
function ColumnAdd({ label, focus, onCreate, onBlur }: { label: string; focus: boolean; onCreate: (title: string) => void; onBlur: () => void }) {
  const [value, setValue] = useState("");
  return (
    <div className="flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-ink-3 focus-within:bg-surface focus-within:shadow-card hover:bg-surface/70">
      <Plus size={14} className="shrink-0" />
      <input
        ref={(el) => {
          if (el && focus) el.focus();
        }}
        value={value}
        aria-label={`Adicionar tarefa em ${label}`}
        placeholder="Adicionar tarefa…"
        maxLength={300}
        onChange={(e) => setValue(e.target.value)}
        onBlur={onBlur}
        onKeyDown={(e) => {
          if (e.key === "Enter" && value.trim()) {
            onCreate(value);
            setValue("");
          }
          if (e.key === "Escape") {
            setValue("");
            e.currentTarget.blur();
          }
        }}
        className="h-6 min-w-0 flex-1 bg-transparent text-sm text-ink outline-none placeholder:text-ink-3"
      />
    </div>
  );
}

/* ───────────── Coluna ───────────── */
function Column({
  col,
  ids,
  tasks,
  progressOf,
  collapsed,
  editable,
  addFocus,
  onToggle,
  onOpen,
  onCreate,
  onAddBlur,
  onAddRequest,
}: {
  col: Col;
  ids: string[];
  tasks: Map<string, Task>;
  progressOf: (id: string) => [number, number];
  collapsed: boolean;
  editable: boolean;
  addFocus: boolean;
  onToggle: () => void;
  onOpen: (id: string) => void;
  onCreate: (title: string) => void;
  onAddBlur: () => void;
  onAddRequest: () => void;
}) {
  const { setNodeRef, isOver } = useDroppable({ id: col.key });

  if (collapsed) {
    return (
      <div ref={setNodeRef} className="flex w-11 shrink-0 flex-col items-center gap-3 rounded-xl bg-surface-2/70 py-3" data-testid="board-column">
        <button type="button" onClick={onToggle} aria-label={`Expandir coluna ${col.label}`} className="rounded p-1 text-ink-3 hover:bg-surface-3">
          <ChevronRight size={14} />
        </button>
        <span className="text-xs font-semibold text-ink-3">{ids.length}</span>
        <span className="text-sm font-semibold [writing-mode:vertical-rl]">{col.label}</span>
      </div>
    );
  }

  return (
    <section
      aria-label={`Coluna ${col.label}`}
      data-testid="board-column"
      className={cn("flex max-h-full w-[290px] shrink-0 flex-col rounded-xl bg-surface-2/40 transition-colors", isOver && "bg-accent-soft/60")}
    >
      <header className="group/col flex items-center gap-2 px-3 py-2.5">
        <button type="button" onClick={onToggle} aria-label={`Recolher coluna ${col.label}`} className="rounded p-0.5 text-ink-3 hover:bg-surface-3">
          <ChevronRight size={14} className="rotate-90" />
        </button>
        <h3
          className={cn("min-w-0 max-w-[190px] truncate rounded px-2 py-0.5 text-[11px] font-bold tracking-wide uppercase", !col.color && "bg-surface-3 text-ink-2")}
          style={col.color ? { backgroundColor: `color-mix(in srgb, ${col.color} 16%, transparent)`, color: `color-mix(in srgb, ${col.color} 78%, var(--adm-text-title))` } : undefined}
        >
          {col.label}
        </h3>
        <span className="flex-1 text-xs text-ink-3">{ids.length}</span>
        {editable && (
          <button
            type="button"
            aria-label={`Adicionar tarefa em ${col.label}`}
            onClick={onAddRequest}
            className="grid size-6 place-items-center rounded-md text-ink-3 opacity-0 group-hover/col:opacity-100 hover:bg-surface-3 focus-visible:opacity-100"
          >
            <Plus size={14} />
          </button>
        )}
      </header>

      <div ref={setNodeRef} className="min-h-12 flex-1 space-y-2 overflow-y-auto px-2 pb-2">
        <SortableContext items={ids} strategy={verticalListSortingStrategy}>
          {ids.map((id) => {
            const t = tasks.get(id);
            return t ? <SortableCard key={id} task={t} progress={progressOf(id)} editable={editable} onOpen={() => onOpen(id)} /> : null;
          })}
        </SortableContext>
        {ids.length === 0 && <p className="px-2 py-1 text-xs text-ink-3">Sem tarefas</p>}
      </div>

      {editable && (
        <div className="px-2 pb-2">
          <ColumnAdd label={col.label} focus={addFocus} onCreate={onCreate} onBlur={onAddBlur} />
        </div>
      )}
    </section>
  );
}

/* ───────────── Quadro ───────────── */
export function BoardView({
  editable,
  currentUserId,
  onOpenTask,
  prefs,
  patchPrefs,
}: {
  editable: boolean;
  currentUserId: string;
  onOpenTask: (id: string) => void;
  prefs: ViewPrefs;
  patchPrefs: (p: Partial<ViewPrefs>) => void;
}) {
  const store = useTasksStore();
  const by = prefs.boardGroupBy;
  const boardColor = useCardColor(prefs.colorBy);
  const cardCtx = useMemo(() => ({ fields: cardFieldsOf(prefs, "board"), colorOf: prefs.colorBy && prefs.colorBy !== "status" ? boardColor : null, covers: prefs.boardCovers === true }), [prefs, boardColor]);
  const dndId = useId();
  const [dragItems, setDragItems] = useState<Record<string, string[]> | null>(null);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [addFocus, setAddFocus] = useState<string | null>(null);
  const dragStartCol = useRef<string | null>(null);

  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }), useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }));

  const cols: Col[] = useMemo(() => {
    if (by === "status") return [...store.statuses].sort((a, b) => a.position - b.position).map((s) => ({ key: s.id, label: s.name, color: s.color }));
    if (by === "priority") return PRIORITIES.map((p) => ({ key: p.value, label: p.label, color: p.color }));
    return [...store.people.map((p) => ({ key: p.id, label: p.name })), { key: "none", label: "Sem responsável" }];
  }, [by, store.statuses, store.people]);

  const { baseItems, tasksById, progressOf, shown } = useMemo(() => {
    const visible = visibleSet(store.tasks, prefs, { fields: store.fields, currentUserId, view: "other" });
    const top = sortTasks(
      store.tasks.filter((t) => !t.parentId && visible.has(t.id)),
      prefs.sortBy,
      prefs.sortDir,
    );
    const items: Record<string, string[]> = Object.fromEntries(cols.map((c) => [c.key, [] as string[]]));
    for (const t of top) (items[columnOf(t, by)] ??= []).push(t.id);
    const allKids = childrenMap(store.tasks);
    return {
      baseItems: items,
      tasksById: new Map(store.tasks.map((t) => [t.id, t])),
      progressOf: (id: string) => subtaskProgress(id, allKids),
      shown: visible.size,
    };
  }, [store.tasks, store.fields, currentUserId, prefs, by, cols]);

  const items = dragItems ?? baseItems;
  const findContainer = (id: string, map: Record<string, string[]>) => (id in map ? id : Object.keys(map).find((k) => map[k].includes(id)));
  const collapsed = new Set(prefs.collapsedColumns);
  const colKey = (k: string) => `${by}:${k}`;

  function onDragStart(e: DragStartEvent) {
    const id = String(e.active.id);
    setActiveId(id);
    dragStartCol.current = findContainer(id, baseItems) ?? null;
    setDragItems(Object.fromEntries(Object.entries(baseItems).map(([k, v]) => [k, [...v]])));
  }

  function onDragOver(e: DragOverEvent) {
    const { active, over } = e;
    if (!over) return;
    const aId = String(active.id);
    const oId = String(over.id);
    setDragItems((prev) => {
      if (!prev) return prev;
      const a = findContainer(aId, prev);
      const o = findContainer(oId, prev);
      if (!a || !o || a === o) return prev;
      const aItems = prev[a].filter((i) => i !== aId);
      const oItems = [...prev[o]];
      const overIndex = oId in prev ? oItems.length : oItems.indexOf(oId);
      oItems.splice(overIndex >= 0 ? overIndex : oItems.length, 0, aId);
      return { ...prev, [a]: aItems, [o]: oItems };
    });
  }

  function onDragEnd(e: DragEndEvent) {
    const map = dragItems;
    const from = dragStartCol.current;
    setDragItems(null);
    setActiveId(null);
    dragStartCol.current = null;
    const { active, over } = e;
    if (!over || !map || !from) return;
    const id = String(active.id);
    const to = findContainer(id, map);
    if (!to) return;

    let finalIds = map[to];
    const overId = String(over.id);
    if (overId !== id && overId in Object.fromEntries(finalIds.map((x) => [x, 1]))) {
      const ai = finalIds.indexOf(id);
      const oi = finalIds.indexOf(overId);
      if (ai >= 0 && oi >= 0 && ai !== oi) finalIds = arrayMove(finalIds, ai, oi);
    }
    const idx = finalIds.indexOf(id);
    const task = tasksById.get(id);
    if (!task) return;

    const patch: Parameters<typeof store.update>[1] = {};
    if (from !== to) {
      if (by === "status") patch.statusId = to;
      if (by === "priority") patch.priority = to as Task["priority"];
    }
    if (prefs.sortBy === "manual") {
      const prev = tasksById.get(finalIds[idx - 1] ?? "")?.position;
      const next = tasksById.get(finalIds[idx + 1] ?? "")?.position;
      const pos = positionBetween(prev, next);
      if (pos !== task.position) patch.position = pos;
    }
    if (from !== to && by === "assignee") {
      const rest = task.assigneeIds.filter((u) => u !== from && u !== to);
      store.setAssignees(id, to === "none" ? rest : [to, ...rest]);
    }
    if (Object.keys(patch).length) store.update(id, patch);
  }

  function createIn(col: Col, title: string) {
    const base: Parameters<typeof store.create>[0] = { title };
    if (by === "status") base.statusId = col.key;
    if (by === "priority") base.priority = col.key as Task["priority"];
    if (by === "assignee" && col.key !== "none") base.assigneeIds = [col.key];
    store.create(base);
  }

  useHotkey("c", (e) => {
    if (!editable) return;
    e.preventDefault();
    setAddFocus(cols[0]?.key ?? null);
  });

  const total = store.tasks.length;
  const activeTask = activeId ? tasksById.get(activeId) : undefined;

  return (
    <div className="relative flex min-h-0 flex-1 flex-col">
      <ListToolbar
        view="board"
        prefs={prefs}
        setPrefs={patchPrefs}
        onNewTask={() => setAddFocus(cols[0]?.key ?? null)}
        canEdit={editable}
        shown={shown}
        total={total}
        currentUserId={currentUserId}
      />

      <BoardCardCtx.Provider value={cardCtx}>
      <DndContext
        id={dndId}
        sensors={sensors}
        collisionDetection={closestCorners}
        onDragStart={onDragStart}
        onDragOver={onDragOver}
        onDragEnd={onDragEnd}
        onDragCancel={() => {
          setDragItems(null);
          setActiveId(null);
        }}
      >
        <div data-testid="board" className="flex min-h-0 flex-1 items-start gap-3 overflow-x-auto bg-app p-4">
          {cols.map((c) => (
            <Column
              key={c.key}
              col={c}
              ids={items[c.key] ?? []}
              tasks={tasksById}
              progressOf={progressOf}
              collapsed={collapsed.has(colKey(c.key))}
              editable={editable}
              addFocus={addFocus === c.key}
              onToggle={() =>
                patchPrefs({
                  collapsedColumns: collapsed.has(colKey(c.key))
                    ? prefs.collapsedColumns.filter((k) => k !== colKey(c.key))
                    : [...prefs.collapsedColumns, colKey(c.key)],
                })
              }
              onOpen={onOpenTask}
              onCreate={(title) => createIn(c, title)}
              onAddBlur={() => setAddFocus((cur) => (cur === c.key ? null : cur))}
              onAddRequest={() => setAddFocus(c.key)}
            />
          ))}
        </div>
        <DragOverlay>
          {activeTask ? <CardBody task={activeTask} progress={progressOf(activeTask.id)} editable={false} overlay onOpen={() => {}} /> : null}
        </DragOverlay>
      </DndContext>
      </BoardCardCtx.Provider>
    </div>
  );
}

export { DEFAULT_PREFS };
