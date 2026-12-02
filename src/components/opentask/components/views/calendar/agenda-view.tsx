import { addDays, format, isToday, isTomorrow, isYesterday, startOfDay } from "date-fns";
import { ptBR } from "date-fns/locale";
import { useMemo } from "react";
import type { Task } from "../../../lib/tasks-logic";
import { cn } from "../../../ux-repositorio/cn";
import { AvatarGroup } from "../../../ux-repositorio/display";
import { StatusCircle } from "../list/cells";
import { useTasksStore } from "../tasks-store";
import { useCardDisplay } from "../card-props";
import { occursOn, type CalEvent } from "./cal-utils";

const DAYS_AHEAD = 60;

function dayLabel(d: Date) {
  const base = format(d, "EEEE, d 'de' MMMM", { locale: ptBR });
  if (isToday(d)) return `Hoje · ${base}`;
  if (isTomorrow(d)) return `Amanhã · ${base}`;
  if (isYesterday(d)) return `Ontem · ${base}`;
  return base.charAt(0).toUpperCase() + base.slice(1);
}

/** Lista cronológica: atrasadas, próximos dias com tarefas e, por fim, as sem data. */
export function AgendaView({
  items,
  noDate,
  now,
  onOpen,
  editable,
}: {
  items: Array<{ task: Task; ev: CalEvent }>;
  noDate: Task[];
  now: Date;
  onOpen: (id: string) => void;
  editable: boolean;
}) {
  const store = useTasksStore();
  const disp = useCardDisplay();
  const today = startOfDay(now);

  const { overdue, byDay } = useMemo(() => {
    const done = (t: Task) => !!t.completedAt || store.statuses.find((s) => s.id === t.statusId)?.category === "done";
    const overdueItems = items.filter((i) => i.ev.end < today && !done(i.task)).sort((a, b) => a.ev.end.getTime() - b.ev.end.getTime());
    const groups: Array<{ day: Date; list: Array<{ task: Task; ev: CalEvent }> }> = [];
    for (let i = 0; i < DAYS_AHEAD; i++) {
      const d = addDays(today, i);
      const list = items.filter((x) => occursOn(x.ev, d)).sort((a, b) => Number(b.ev.allDay) - Number(a.ev.allDay) || a.ev.start.getTime() - b.ev.start.getTime());
      if (list.length) groups.push({ day: d, list });
    }
    return { overdue: overdueItems, byDay: groups };
  }, [items, today, store.statuses]);

  const row = ({ task, ev }: { task: Task; ev: CalEvent }, key: string, late = false) => {
    const st = store.statuses.find((s) => s.id === task.statusId);
    const done = !!task.completedAt || st?.category === "done";
    const people = store.people.filter((p) => task.assigneeIds.includes(p.id));
    return (
      <div key={key} data-testid="agenda-item" className="flex items-center gap-3 border-b border-line/70 px-6 py-2 hover:bg-surface-2/60">
        <StatusCircle
          done={done}
          color={st?.color ?? "#64748B"}
          label={task.title}
          disabled={!editable}
          onToggle={() => {
            const sorted = [...store.statuses].sort((a, b) => a.position - b.position);
            const target = done ? sorted.find((s) => s.category === "todo") : sorted.find((s) => s.category === "done");
            if (target) store.update(task.id, { statusId: target.id });
          }}
        />
        <span className={cn("w-28 shrink-0 text-xs", late ? "font-medium text-danger" : "text-ink-3")}>
          {late ? format(ev.end, "d MMM", { locale: ptBR }) : ev.allDay ? "Dia inteiro" : `${format(ev.start, "HH:mm")} – ${format(ev.end, "HH:mm")}`}
        </span>
        <button type="button" onClick={() => onOpen(task.id)} className={cn("min-w-0 flex-1 truncate text-left text-sm hover:text-accent", done && "text-ink-3 line-through")}>
          {task.title}
        </button>
        {disp?.hasProps ? <span className="max-w-[45%] shrink-0">{disp.render(task)}</span> : people.length > 0 && <AvatarGroup people={people} max={3} size="xs" />}
      </div>
    );
  };

  const empty = overdue.length === 0 && byDay.length === 0 && noDate.length === 0;

  return (
    <div className="min-h-0 flex-1 overflow-y-auto bg-surface" data-testid="cal-agenda">
      {empty && <p className="px-6 py-3 text-sm text-ink-3" role="status">Nada na agenda. Defina datas nas tarefas para vê-las aqui em ordem cronológica.</p>}

      {overdue.length > 0 && (
        <section aria-label="Atrasadas">
          <h3 className="sticky top-0 z-10 border-b border-line bg-danger-soft px-6 py-2 text-xs font-semibold tracking-wide text-danger uppercase">Atrasadas · {overdue.length}</h3>
          {overdue.map((i) => row(i, `o-${i.task.id}`, true))}
        </section>
      )}

      {byDay.map((g) => (
        <section key={g.day.toISOString()} aria-label={dayLabel(g.day)}>
          <h3 className="sticky top-0 z-10 border-b border-line bg-surface-2 px-6 py-2 text-xs font-semibold text-ink-2">{dayLabel(g.day)}</h3>
          {g.list.map((i) => row(i, `${g.day.toISOString()}-${i.task.id}`))}
        </section>
      ))}

      {noDate.length > 0 && (
        <section aria-label="Sem data">
          <h3 className="sticky top-0 z-10 border-b border-line bg-surface-2 px-6 py-2 text-xs font-semibold tracking-wide text-ink-3 uppercase">Sem data · {noDate.length}</h3>
          {noDate.map((t) => (
            <div key={t.id} className="flex items-center gap-3 border-b border-line/70 px-6 py-2 hover:bg-surface-2/60">
              <span className="size-5" />
              <span className="w-28 shrink-0 text-xs text-ink-3">—</span>
              <button type="button" onClick={() => onOpen(t.id)} className="min-w-0 flex-1 truncate text-left text-sm hover:text-accent">
                {t.title}
              </button>
            </div>
          ))}
        </section>
      )}
    </div>
  );
}
