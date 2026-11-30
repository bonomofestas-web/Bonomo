import { useDraggable } from "@dnd-kit/core";
import { format } from "date-fns";
import { CalendarDays, Clock } from "lucide-react";
import Link from "../../shims/next-link";
import { isOverdue } from "../../lib/tasks-logic";
import type { MyTask } from "../../lib/my-tasks";
import { cn } from "../../ux-repositorio/cn";
import { formatDuration } from "../../lib/duration";
import { formatRelativeDate } from "../../ux-repositorio/date-utils";
import { PriorityFlag } from "../../ux-repositorio/pickers";
import { tagColor } from "../../ux-repositorio/tag-colors";
import { StatusCircle } from "../views/list/cells";
import { taskEvent } from "../views/calendar/cal-utils";
import { useMyTasks } from "./my-tasks-store";

/** Linha de uma das minhas tarefas (pode ser arrastada para o horário do dia). */
export function MyTaskRow({ task, workspaceId, draggable = true }: { task: MyTask; workspaceId: string; draggable?: boolean }) {
  const my = useMyTasks();
  const done = my.isDone(task);
  const st = my.statusesFor(task.listId).find((s) => s.id === task.statusId);
  const ev = taskEvent(task);
  const overdue = isOverdue(task);
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({
    id: `my:${task.id}`,
    data: { taskId: task.id, kind: "unscheduled" },
    disabled: !draggable,
  });

  return (
    <div
      ref={setNodeRef}
      {...attributes}
      {...listeners}
      data-testid="my-task"
      data-task-id={task.id}
      className={cn(
        "group/my flex items-center gap-3 border-b border-line/70 bg-surface px-4 py-2.5 hover:bg-surface-2/60",
        draggable && "cursor-grab active:cursor-grabbing",
        isDragging && "opacity-40",
      )}
    >
      <StatusCircle done={done} color={st?.color ?? "#8a8a99"} label={task.title} onToggle={() => my.toggleDone(task)} />
      <div className="min-w-0 flex-1">
        <Link
          href={`/w/${workspaceId}/l/${task.listId}?task=${task.id}`}
          className={cn("block truncate text-sm font-medium hover:text-accent", done && "text-ink-3 line-through")}
        >
          {task.title}
        </Link>
        <p className="flex items-center gap-1.5 truncate text-xs text-ink-3">
          <span className="size-2 shrink-0 rounded-sm" style={{ backgroundColor: tagColor(task.spaceColor).dot }} />
          {task.spaceName} / {task.listName}
        </p>
      </div>
      <div className="flex shrink-0 items-center gap-2.5 text-xs text-ink-2">
        {task.estimateMinutes ? (
          <span className="inline-flex items-center gap-1" title="Estimativa">
            <Clock size={12} />
            {formatDuration(task.estimateMinutes)}
          </span>
        ) : null}
        {ev && (
          <span className={cn("inline-flex items-center gap-1", overdue && "font-medium text-danger")}>
            <CalendarDays size={12} />
            {formatRelativeDate(ev.end)}
            {!ev.allDay && <span className="text-ink-3">{format(ev.start, "HH:mm")}</span>}
          </span>
        )}
        {task.priority !== "none" && <PriorityFlag value={task.priority} />}
      </div>
    </div>
  );
}
