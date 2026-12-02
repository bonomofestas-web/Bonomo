import { format } from "date-fns";
import { ptBR } from "date-fns/locale";
import { Archive, ChevronRight, CornerDownRight, Diamond, Copy, ExternalLink, FolderInput, ListPlus, Plus, Target, MoreHorizontal, Pencil, SlidersHorizontal } from "lucide-react";
import { useRef } from "react";
import type { Task } from "../../../lib/tasks-logic";
import { Checkbox } from "../../../ux-repositorio/checkbox";
import { cn } from "../../../ux-repositorio/cn";
import { IconButton } from "../../../ux-repositorio/button";
import { Menu } from "../../../ux-repositorio/menu";
import { useTasksStore } from "../tasks-store";
import { useOtVenues } from "../../../lib/venue-context";
import { AssigneesCell, DateCell, EstimateCell, PriorityCell, StatusCell, StatusCircle, TagsCell } from "./cells";
import { FieldValueEditor } from "../../../ux-repositorio/field-value";
import { columnWidth, COLUMNS, isFieldColumn, type ColumnId } from "./prefs";

export const ROW_HEIGHT = 36;

export const gridTemplate = (cols: ColumnId[]) => `28px minmax(280px,1fr) ${cols.map(columnWidth).join(" ")} 36px`;

/** Nome de uma coluna (nativa ou campo personalizado). */
export function useColumnLabel() {
  const store = useTasksStore();
  return (c: ColumnId) => (isFieldColumn(c) ? (store.fields.find((f) => f.id === c.slice(2))?.name ?? "") : COLUMNS[c].label);
}

/** Rótulo de coluna: arraste para reordenar; o menu oculta a coluna. */
export function ColumnLabel({ col, cols, label, onReorder, onHide, className }: { col: ColumnId; cols: ColumnId[]; label: string; onReorder?: (next: ColumnId[]) => void; onHide?: (c: ColumnId) => void; className?: string }) {
  const move = (from: ColumnId, to: ColumnId) => {
    if (from === to || !cols.includes(from)) return;
    const next = cols.filter((c) => c !== from);
    next.splice(next.indexOf(to), 0, from);
    onReorder?.(next);
  };
  const body = (
    <span
      draggable={!!onReorder}
      onDragStart={(e) => {
        e.dataTransfer.setData("application/x-opentask-column", col);
        e.dataTransfer.effectAllowed = "move";
      }}
      onDragOver={(e) => {
        if (onReorder && e.dataTransfer.types.includes("application/x-opentask-column")) e.preventDefault();
      }}
      onDrop={(e) => {
        const from = e.dataTransfer.getData("application/x-opentask-column") as ColumnId;
        if (from) {
          e.preventDefault();
          move(from, col);
        }
      }}
      title={onReorder ? "Arraste para mudar a ordem" : undefined}
      className={cn("block truncate px-1.5", onReorder && "cursor-grab hover:text-ink active:cursor-grabbing", className)}
    >
      {label}
    </span>
  );
  if (!onHide) return body;
  return (
    <Menu
      items={[
        { id: "left", label: "Mover para a esquerda", onSelect: () => move(col, cols[Math.max(0, cols.indexOf(col) - 1)]) },
        { id: "right", label: "Mover para a direita", onSelect: () => move(col, cols[Math.min(cols.length - 1, cols.indexOf(col) + 1)]) },
        { type: "separator", id: "s" },
        { id: "hide", label: "Ocultar coluna", onSelect: () => onHide(col) },
      ]}
      trigger={<button type="button" className="block w-full min-w-0 text-left" aria-label={`Coluna ${label}`}>{body}</button>}
    />
  );
}

export function ListHeaderRow({
  cols,
  hidden = [],
  onShowColumn,
  onCreateField,
  onReorder,
  onHide,
}: {
  cols: ColumnId[];
  hidden?: ColumnId[];
  onShowColumn?: (c: ColumnId) => void;
  onCreateField?: () => void;
  onReorder?: (next: ColumnId[]) => void;
  onHide?: (c: ColumnId) => void;
}) {
  const label = useColumnLabel();
  return (
    <div
      role="row"
      className="grid items-center border-b border-line bg-surface px-6 text-[11px] font-semibold tracking-wide text-ink-3 uppercase"
      style={{ gridTemplateColumns: gridTemplate(cols), height: 32, minWidth: 560 + cols.length * 110 }}
    >
      <span />
      <span>Tarefa</span>
      {cols.map((c) => (
        <ColumnLabel key={c} col={c} cols={cols} label={label(c)} onReorder={onReorder} onHide={onHide} />
      ))}
      {onShowColumn || onCreateField ? (
        <Menu
          items={[
            ...hidden.map((c) => ({ id: `show-${c}`, label: `Mostrar “${label(c)}”`, onSelect: () => onShowColumn?.(c) })),
            ...(hidden.length && onCreateField ? [{ type: "separator" as const, id: "sep" }] : []),
            ...(onCreateField ? [{ id: "new-field", label: "Criar campo personalizado…", icon: <SlidersHorizontal size={14} />, onSelect: onCreateField }] : []),
          ]}
          trigger={
            <IconButton label="Adicionar coluna ou campo" size="sm">
              <Plus size={14} />
            </IconButton>
          }
        />
      ) : (
        <span />
      )}
    </div>
  );
}

export function TaskRow({
  task,
  depth,
  hasKids,
  expanded,
  progress,
  selected,
  selectionActive,
  renaming,
  cols,
  editable,
  currentCategory,
  onToggleExpand,
  onSelect,
  onOpen,
  onStartRename,
  onRename,
  onCancelRename,
  onAddSubtask,
  onDelete,
  wrap,
  parentTitle,
}: {
  task: Task;
  depth: number;
  hasKids: boolean;
  expanded: boolean;
  progress: [number, number];
  selected: boolean;
  selectionActive: boolean;
  renaming: boolean;
  cols: ColumnId[];
  editable: boolean;
  currentCategory: "todo" | "doing" | "done" | undefined;
  onToggleExpand: () => void;
  onSelect: (checked: boolean, shift: boolean) => void;
  onOpen: () => void;
  onStartRename: () => void;
  onRename: (title: string) => void;
  onCancelRename: () => void;
  onAddSubtask: () => void;
  onDelete: () => void;
  /** quebra o título em várias linhas em vez de cortar */
  wrap?: boolean;
  /** nome da tarefa-pai (modo "subtarefas separadas") */
  parentTitle?: string | null;
}) {
  // F5: arquivar/excluir depende da permissão do membro (Aplicativos > Projetos > Equipe)
  const canDeleteTasks = useOtVenues().perms?.tasks_delete ?? false;
  const store = useTasksStore();
  const shift = useRef(false);
  const done = currentCategory === "done" || !!task.completedAt;
  const status = store.statuses.find((s) => s.id === task.statusId);
  const sorted = [...store.statuses].sort((a, b) => a.position - b.position);

  function toggleDone() {
    const target = done ? sorted.find((s) => s.category === "todo") : sorted.find((s) => s.category === "done");
    if (target) store.update(task.id, { statusId: target.id });
  }

  const setDue = (iso: string | null) => store.update(task.id, { dueAt: iso, ...(iso && task.startAt && iso < task.startAt ? { startAt: iso } : {}) });
  const setStart = (iso: string | null) => store.update(task.id, { startAt: iso, ...(iso && task.dueAt && task.dueAt < iso ? { dueAt: iso } : {}) });

  return (
    <div
      role="row"
      aria-selected={selected}
      data-testid="task-row"
      data-task-id={task.id}
      className={cn(
        "group/row grid items-center border-b border-line/70 bg-surface px-6 text-sm transition-colors hover:bg-surface-2/70",
        selected && "bg-accent-soft/60 hover:bg-accent-soft/70",
      )}
      style={{ gridTemplateColumns: gridTemplate(cols), ...(wrap ? { minHeight: ROW_HEIGHT } : { height: ROW_HEIGHT }), minWidth: 560 + cols.length * 110 }}
    >
      <span
        className={cn("grid place-items-center", !selected && !selectionActive && "opacity-0 group-focus-within/row:opacity-100 group-hover/row:opacity-100")}
        onClickCapture={(e) => {
          shift.current = e.shiftKey;
        }}
      >
        {editable && <Checkbox checked={selected} onChange={(c) => onSelect(c, shift.current)} aria-label={`Selecionar ${task.title}`} />}
      </span>

      <div className="flex min-w-0 items-center gap-2" style={{ paddingLeft: depth * 22 }}>
        {/* F5: a seta aparece em toda tarefa (sem subtarefas, só ao passar o mouse) e abre "Adicionar subtarefa…" */}
        {hasKids || expanded || editable ? (
          <button
            type="button"
            aria-label={hasKids || expanded ? (expanded ? "Recolher subtarefas" : "Mostrar subtarefas") : "Adicionar subtarefa"}
            title={hasKids || expanded ? undefined : "Adicionar subtarefa"}
            aria-expanded={expanded}
            onClick={hasKids || expanded ? onToggleExpand : onAddSubtask}
            className={cn(
              "grid size-5 shrink-0 place-items-center rounded text-ink-3 hover:bg-surface-3",
              !hasKids && !expanded && "opacity-0 group-focus-within/row:opacity-100 group-hover/row:opacity-100",
            )}
          >
            <ChevronRight size={14} className={cn("transition-transform", expanded && "rotate-90")} />
          </button>
        ) : (
          <span className="size-5 shrink-0" />
        )}
        <StatusCircle
          done={done}
          color={status?.color ?? "#64748B"}
          label={task.title}
          disabled={!editable}
          onToggle={toggleDone}
        />
        {task.kind === "milestone" && <Diamond size={13} className="shrink-0 fill-warning/30 text-warning" aria-label="Marco" />}
        {renaming ? (
          <input
            autoFocus
            aria-label="Título da tarefa"
            defaultValue={task.title}
            maxLength={300}
            onFocus={(e) => e.currentTarget.select()}
            onBlur={(e) => onRename(e.currentTarget.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") e.currentTarget.blur();
              if (e.key === "Escape") {
                e.preventDefault();
                onCancelRename();
              }
            }}
            className="h-7 min-w-0 flex-1 rounded border border-accent bg-surface px-2 text-sm outline-none"
          />
        ) : (
          <button
            type="button"
            onClick={onOpen}
            onDoubleClick={editable ? onStartRename : undefined}
            title={task.title}
            className={cn("min-w-0 text-left hover:text-accent", wrap ? "py-1.5 break-words whitespace-normal" : "truncate", done && "text-ink-3 line-through")}
          >
            {task.title}
          </button>
        )}
        {parentTitle && (
          <span className="max-w-40 shrink-0 truncate text-xs text-ink-3" title={`Subtarefa de ${parentTitle}`}>
            <CornerDownRight size={11} className="mr-0.5 inline align-[-1px]" />
            {parentTitle}
          </span>
        )}
        {task.objectives && task.objectives.total > 0 && (
          <span
            className={cn("inline-flex shrink-0 items-center gap-1 rounded px-1.5 py-px text-[11px] font-medium", task.objectives.done === task.objectives.total ? "bg-success-soft text-success" : "bg-surface-3 text-ink-2")}
            title="Objetivos concluídos"
            data-testid="objectives-badge"
          >
            <Target size={10} />
            {task.objectives.done}/{task.objectives.total}
          </span>
        )}
        {progress[1] > 0 && (
          <span className="shrink-0 rounded bg-surface-3 px-1.5 py-px text-[11px] font-medium text-ink-2" title="Subtarefas concluídas">
            {progress[0]}/{progress[1]}
          </span>
        )}
        {editable && !renaming && (
          <button
            type="button"
            onClick={onAddSubtask}
            aria-label={`Adicionar subtarefa em ${task.title}`}
            title="Adicionar subtarefa"
            className="grid size-5 shrink-0 place-items-center rounded text-ink-3 opacity-0 group-focus-within/row:opacity-100 group-hover/row:opacity-100 hover:bg-surface-3 hover:text-accent"
          >
            <Plus size={13} />
          </button>
        )}
      </div>

      {cols.map((c) => (
        <div key={c} className="min-w-0 px-0.5">
          {c === "status" && <StatusCell task={task} statuses={store.statuses} onChange={(id) => store.update(task.id, { statusId: id })} disabled={!editable} />}
          {c === "assignees" && <AssigneesCell task={task} people={store.people} onChange={(ids) => store.setAssignees(task.id, ids)} disabled={!editable} />}
          {c === "start" && <DateCell task={task} field="startAt" onChange={setStart} disabled={!editable} />}
          {c === "due" && <DateCell task={task} field="dueAt" onChange={setDue} disabled={!editable} />}
          {c === "priority" && <PriorityCell task={task} onChange={(p) => store.update(task.id, { priority: p })} disabled={!editable} />}
          {c === "tags" && <TagsCell task={task} tags={store.tags} onChange={(ids) => store.setTags(task.id, ids)} onCreate={store.createTag} disabled={!editable} />}
          {c === "estimate" && <EstimateCell minutes={task.estimateMinutes} />}
          {c === "created" && <span className="px-1.5 text-xs text-ink-3">{format(new Date(task.createdAt), "d MMM yy", { locale: ptBR })}</span>}
          {c === "closed" && <span className="px-1.5 text-xs text-ink-3">{task.completedAt ? format(new Date(task.completedAt), "d MMM yy", { locale: ptBR }) : "—"}</span>}
          {c === "kind" && <span className="px-1.5 text-xs text-ink-2">{task.kind === "milestone" ? "Marco" : "Tarefa"}</span>}
          {isFieldColumn(c) &&
            (() => {
              const f = store.fields.find((x) => x.id === c.slice(2));
              return f ? (
                <FieldValueEditor
                  field={f}
                  value={task.fields[f.id]}
                  people={store.people}
                  disabled={!editable}
                  fill
                  onChange={(v) => store.setField(task.id, f.id, v)}
                />
              ) : null;
            })()}
        </div>
      ))}

      <div className="flex justify-end opacity-0 group-focus-within/row:opacity-100 group-hover/row:opacity-100">
        <Menu
          items={[
            { id: "open", label: "Abrir", icon: <ExternalLink size={14} />, onSelect: onOpen },
            ...(editable
              ? [
                  { id: "rename", label: "Renomear", icon: <Pencil size={14} />, onSelect: onStartRename },
                  { id: "sub", label: "Adicionar subtarefa", icon: <ListPlus size={14} />, onSelect: onAddSubtask },
                  { id: "dup", label: "Duplicar", icon: <Copy size={14} />, onSelect: () => void store.duplicate(task.id) },
                  { id: "move", label: "Mover para lista…", icon: <FolderInput size={14} />, onSelect: () => store.requestMove([task.id]) },
                  ...(canDeleteTasks ? [{ type: "separator" as const, id: "s" }, { id: "del", label: "Arquivar", icon: <Archive size={14} />, onSelect: onDelete }] : []),
                ]
              : []),
          ]}
          trigger={
            <IconButton label={`Ações de ${task.title}`} size="sm">
              <MoreHorizontal size={14} />
            </IconButton>
          }
        />
      </div>
    </div>
  );
}
