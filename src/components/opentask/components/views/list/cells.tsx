import { addDays, startOfDay } from "date-fns";
import { Check, Plus } from "lucide-react";
import type { Person, Status, Tag, Task } from "../../../lib/tasks-logic";
import { isOverdue } from "../../../lib/tasks-logic";
import { cn } from "../../../ux-repositorio/cn";
import { DatePicker } from "../../../ux-repositorio/date-picker";
import { combineDateAndTime, formatRelativeDate, formatTime } from "../../../ux-repositorio/date-utils";
import { AvatarGroup } from "../../../ux-repositorio/display";
import { PriorityFlag, PriorityPicker, StatusPicker, StatusPill, UserPicker } from "../../../ux-repositorio/pickers";
import { TagPicker, TagPill } from "../../../ux-repositorio/tags";
import type { TagColorKey } from "../../../ux-repositorio/tag-colors";

/** Mantém a hora (se houver) ao trocar só o dia. */
export function withDay(task: Pick<Task, "allDay">, current: string | null, day: Date): string {
  if (task.allDay || !current) return startOfDay(day).toISOString();
  return combineDateAndTime(day, formatTime(new Date(current))).toISOString();
}

/* ───────────── Círculo de status (concluir/reabrir) ───────────── */
export function StatusCircle({
  done,
  color,
  onToggle,
  disabled,
  label,
}: {
  done: boolean;
  color: string;
  onToggle: () => void;
  disabled?: boolean;
  label: string;
}) {
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={done}
      aria-label={`${done ? "Reabrir" : "Concluir"}: ${label}`}
      disabled={disabled}
      onClick={(e) => {
        e.stopPropagation();
        onToggle();
      }}
      className="grid size-5 shrink-0 place-items-center rounded-full border-2 transition-colors hover:brightness-95 disabled:cursor-default"
      style={{ borderColor: color, backgroundColor: done ? color : "transparent", color: "white" }}
    >
      {done && <Check size={12} strokeWidth={3.5} />}
    </button>
  );
}

/* ───────────── Status (pílula) ───────────── */
export function StatusCell({ task, statuses, onChange, disabled }: { task: Task; statuses: Status[]; onChange: (id: string) => void; disabled?: boolean }) {
  return <StatusPicker statuses={statuses} value={task.statusId} onChange={onChange} disabled={disabled} />;
}

/* ───────────── Responsáveis ───────────── */
export function AssigneesCell({ task, people, onChange, disabled }: { task: Task; people: Person[]; onChange: (ids: string[]) => void; disabled?: boolean }) {
  const chosen = people.filter((p) => task.assigneeIds.includes(p.id));
  return (
    <UserPicker
      users={people}
      values={task.assigneeIds}
      onChange={onChange}
      disabled={disabled}
      trigger={
        <button
          type="button"
          disabled={disabled}
          aria-label={`Responsáveis de ${task.title}`}
          className="flex h-7 items-center rounded-md px-1 hover:bg-surface-3 disabled:cursor-default disabled:hover:bg-transparent"
        >
          {chosen.length ? <AvatarGroup people={chosen} max={3} /> : <span className="text-ink-3 opacity-0 group-hover/row:opacity-100"><Plus size={14} /></span>}
        </button>
      }
    />
  );
}

/* ───────────── Datas ───────────── */
export function DateCell({
  task,
  field,
  onChange,
  disabled,
}: {
  task: Task;
  field: "startAt" | "dueAt";
  onChange: (iso: string | null) => void;
  disabled?: boolean;
}) {
  const iso = task[field];
  const date = iso ? new Date(iso) : null;
  const overdue = field === "dueAt" && isOverdue(task);
  const today = date && startOfDay(date).getTime() === startOfDay(new Date()).getTime();
  const soon = date && !overdue && startOfDay(date).getTime() === startOfDay(addDays(new Date(), 1)).getTime();

  return (
    <DatePicker
      value={date}
      disabled={disabled}
      onChange={(d) => onChange(d ? withDay(task, iso, d) : null)}
      trigger={
        <button
          type="button"
          disabled={disabled}
          aria-label={`${field === "dueAt" ? "Prazo" : "Início"} de ${task.title}`}
          className={cn(
            "flex h-7 items-center rounded-md px-1.5 text-[13px] hover:bg-surface-3 disabled:cursor-default disabled:hover:bg-transparent",
            overdue ? "font-medium text-danger" : today ? "font-medium text-warning" : soon ? "text-ink" : date ? "text-ink-2" : "text-ink-3 opacity-0 group-hover/row:opacity-100",
          )}
        >
          {date ? (
            <>
              {formatRelativeDate(date)}
              {!task.allDay && <span className="ml-1 text-ink-3">{formatTime(date)}</span>}
            </>
          ) : (
            <Plus size={14} />
          )}
        </button>
      }
    />
  );
}

/* ───────────── Prioridade ───────────── */
export function PriorityCell({ task, onChange, disabled }: { task: Task; onChange: (p: Task["priority"]) => void; disabled?: boolean }) {
  return (
    <PriorityPicker
      value={task.priority}
      onChange={onChange}
      disabled={disabled}
      trigger={
        <button
          type="button"
          disabled={disabled}
          aria-label={`Prioridade de ${task.title}`}
          className={cn("flex h-7 items-center rounded-md px-1.5 hover:bg-surface-3 disabled:cursor-default disabled:hover:bg-transparent", task.priority === "none" && "opacity-0 group-hover/row:opacity-100")}
        >
          <PriorityFlag value={task.priority} withLabel={task.priority !== "none"} />
        </button>
      }
    />
  );
}

/* ───────────── Tags ───────────── */
export function TagsCell({
  task,
  tags,
  onChange,
  onCreate,
  disabled,
}: {
  task: Task;
  tags: Tag[];
  onChange: (ids: string[]) => void;
  onCreate: (name: string, color: TagColorKey) => Promise<Tag | null>;
  disabled?: boolean;
}) {
  const chosen = tags.filter((t) => task.tagIds.includes(t.id));
  return (
    <TagPicker
      tags={tags}
      selectedIds={task.tagIds}
      onChange={onChange}
      onCreate={disabled ? undefined : async (name, color) => {
        const tag = await onCreate(name, color);
        if (tag) onChange([...new Set([...task.tagIds, tag.id])]);
      }}
      trigger={
        <button
          type="button"
          disabled={disabled}
          aria-label={`Tags de ${task.title}`}
          className="flex h-7 max-w-full items-center gap-1 overflow-hidden rounded-md px-1 hover:bg-surface-3 disabled:cursor-default disabled:hover:bg-transparent"
        >
          {chosen.length ? (
            chosen.slice(0, 2).map((t) => <TagPill key={t.id} name={t.name} color={t.color} size="xs" />)
          ) : (
            <span className="text-ink-3 opacity-0 group-hover/row:opacity-100"><Plus size={14} /></span>
          )}
          {chosen.length > 2 && <span className="text-xs text-ink-3">+{chosen.length - 2}</span>}
        </button>
      }
    />
  );
}

export function EstimateCell({ minutes }: { minutes: number | null }) {
  if (!minutes) return <span className="px-1.5 text-ink-3">—</span>;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return <span className="px-1.5 text-[13px] text-ink-2">{h ? `${h}h` : ""}{m ? `${h ? " " : ""}${m}min` : ""}</span>;
}

export { StatusPill };
