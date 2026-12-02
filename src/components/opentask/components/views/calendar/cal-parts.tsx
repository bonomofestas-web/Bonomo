import { useDraggable } from "@dnd-kit/core";
import { format } from "date-fns";
import { Inbox } from "lucide-react";
import type { ReactNode } from "react";
import type { Task } from "../../../lib/tasks-logic";
import { cn } from "../../../ux-repositorio/cn";
import { useTaskOps } from "../task-ops";
import { useCardDisplay } from "../card-props";
import type { CalEvent } from "./cal-utils";

export type DragData = { taskId: string; kind: "allday" | "timed" | "unscheduled"; day?: string };

export function useStatusColor(task: Task): { color: string; done: boolean } {
  const base = useTaskOps().statusOf(task);
  // F5: "Cor por" da visão (etiqueta, prioridade, campo); fora de uma lista ("Meu dia") fica a cor da etapa
  const disp = useCardDisplay();
  return disp ? { color: disp.colorOf(task), done: base.done } : base;
}

/** Chip de tarefa (mês, linha "dia inteiro", agenda). Arrastável quando `editable`. */
export function EventChip({
  task,
  ev,
  day,
  editable,
  onOpen,
  showTime,
  dragPrefix = "m",
  className,
}: {
  task: Task;
  ev: CalEvent;
  day: Date;
  editable: boolean;
  onOpen: () => void;
  showTime?: boolean;
  dragPrefix?: string;
  className?: string;
}) {
  const { color, done } = useStatusColor(task);
  const disp = useCardDisplay();
  const props = disp?.hasProps ? disp.render(task) : null;
  const dayKey = format(day, "yyyy-MM-dd");
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({
    id: `${dragPrefix}:${task.id}:${dayKey}`,
    data: { taskId: task.id, kind: ev.allDay ? "allday" : "timed", day: dayKey } satisfies DragData,
    disabled: !editable,
  });

  const startsHere = ev.allDay ? format(ev.start, "yyyy-MM-dd") === dayKey : true;
  const endsHere = ev.allDay ? format(ev.end, "yyyy-MM-dd") === dayKey : true;

  return (
    <div
      ref={setNodeRef}
      {...attributes}
      {...listeners}
      role="button"
      tabIndex={0}
      data-testid="cal-chip"
      data-task-id={task.id}
      aria-label={task.title}
      onClick={(e) => {
        // não deixa o clique chegar na célula do dia (abria o rascunho de nova tarefa junto)
        e.stopPropagation();
        onOpen();
      }}
      onKeyDown={(e) => e.key === "Enter" && onOpen()}
      title={task.title}
      className={cn(
        "flex min-w-0 border-l-[3px] px-1.5 text-xs font-medium select-none",
        props ? "min-h-[22px] flex-col justify-center gap-0.5 py-1" : "h-[22px] items-center gap-1",
        startsHere ? "rounded-l-md" : "-ml-1 rounded-l-none border-l-transparent pl-2.5",
        endsHere ? "rounded-r-md" : "-mr-1 rounded-r-none",
        editable ? "cursor-grab active:cursor-grabbing" : "cursor-pointer",
        done && "opacity-55",
        isDragging && "opacity-30",
        className,
      )}
      style={{ backgroundColor: `${color}26`, borderLeftColor: startsHere ? color : undefined }}
    >
      <span className="flex min-w-0 items-center gap-1">
        {showTime && !ev.allDay && <span className="shrink-0 text-ink-3">{format(ev.start, "HH:mm")}</span>}
        <span className={cn("truncate", done && "line-through")}>{task.title}</span>
      </span>
      {props}
    </div>
  );
}

/** Chip arrastável de tarefa sem data (painel lateral). */
export function UnscheduledChip({ task, editable, onOpen }: { task: Task; editable: boolean; onOpen: () => void }) {
  const { color, done } = useStatusColor(task);
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({
    id: `u:${task.id}`,
    data: { taskId: task.id, kind: "unscheduled" } satisfies DragData,
    disabled: !editable,
  });
  return (
    <div
      ref={setNodeRef}
      {...attributes}
      {...listeners}
      role="button"
      tabIndex={0}
      data-testid="unscheduled-chip"
      aria-label={`${task.title} (sem data)`}
      onClick={onOpen}
      onKeyDown={(e) => e.key === "Enter" && onOpen()}
      className={cn(
        "flex items-center gap-2 rounded-lg border border-line bg-surface px-2.5 py-2 text-sm shadow-card select-none",
        editable ? "cursor-grab active:cursor-grabbing" : "cursor-pointer",
        isDragging && "opacity-30",
      )}
    >
      <span className="size-2.5 shrink-0 rounded-full" style={{ backgroundColor: color }} />
      <span className={cn("min-w-0 flex-1 truncate", done && "text-ink-3 line-through")}>{task.title}</span>
    </div>
  );
}

export function UnscheduledPanel({
  tasks,
  editable,
  onOpen,
  children,
}: {
  tasks: Task[];
  editable: boolean;
  onOpen: (id: string) => void;
  children?: ReactNode;
}) {
  return (
    <aside aria-label="Tarefas sem data" className="flex w-64 shrink-0 flex-col border-l border-line bg-surface-2/40">
      <div className="flex items-center justify-between border-b border-line px-4 py-3">
        <h3 className="text-sm font-semibold">Sem data</h3>
        <span className="rounded-full bg-surface-3 px-2 py-0.5 text-xs font-medium text-ink-2" data-testid="unscheduled-count">
          {tasks.length}
        </span>
      </div>
      {editable && tasks.length > 0 && <p className="px-4 pt-3 text-xs text-ink-3">Arraste para um dia ou horário do calendário.</p>}
      <div className="min-h-0 flex-1 space-y-1.5 overflow-y-auto p-3">
        {tasks.map((t) => (
          <UnscheduledChip key={t.id} task={t} editable={editable} onOpen={() => onOpen(t.id)} />
        ))}
        {tasks.length === 0 && (
          <div className="flex flex-col items-center gap-2 px-3 py-10 text-center text-sm text-ink-3">
            <Inbox size={20} />
            Todas as tarefas têm data.
          </div>
        )}
      </div>
      {children}
    </aside>
  );
}

/** Campo de criação rápida (rascunho) dentro de uma célula ou slot. */
export function DraftInput({ placeholder, onSubmit, onCancel, className }: { placeholder: string; onSubmit: (title: string) => void; onCancel: () => void; className?: string }) {
  return (
    <input
      autoFocus
      aria-label="Título da nova tarefa"
      placeholder={placeholder}
      maxLength={300}
      onClick={(e) => e.stopPropagation()}
      onPointerDown={(e) => e.stopPropagation()}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === "Enter" && e.currentTarget.value.trim()) onSubmit(e.currentTarget.value);
        if (e.key === "Escape") onCancel();
      }}
      onBlur={onCancel}
      className={cn("h-[22px] w-full min-w-0 rounded-md border border-accent bg-surface px-1.5 text-xs outline-none ring-2 ring-accent-soft", className)}
    />
  );
}
