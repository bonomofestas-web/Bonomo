import { DndContext, DragOverlay, PointerSensor, useSensor, useSensors, type DragEndEvent, type DragStartEvent } from "@dnd-kit/core";
import { addDays, addMinutes, differenceInCalendarDays, differenceInMinutes, format, isToday, startOfDay } from "date-fns";
import { ptBR } from "date-fns/locale";
import { ChevronLeft, ChevronRight, CircleCheck, Clock, ListChecks } from "lucide-react";
import { useRouter } from "../../shims/next-navigation";
import { useEffect, useId, useMemo, useState } from "react";
import { formatDuration } from "../../lib/duration";
import { bucketTasks, SECTION_LABEL } from "../../lib/my-sections";
import type { MyTask } from "../../lib/my-tasks";
import { Button, IconButton } from "../../ux-repositorio/button";
import { EmptyState } from "../../ux-repositorio/display";
import { cn } from "../../ux-repositorio/cn";
import { occursOn, relocate, snapMinutes, taskEvent, type CalEvent } from "../views/calendar/cal-utils";
import type { DragData } from "../views/calendar/cal-parts";
import { HOUR_H, TimeGrid } from "../views/calendar/time-grid";
import { MyTaskRow } from "./my-task-row";
import { useMyTasks } from "./my-tasks-store";

const CAPACITY_MIN = 8 * 60;
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

function parseDayKey(key: string) {
  const [y, m, d] = key.split("-").map(Number);
  return new Date(y, m - 1, d);
}

export function MyDay({ workspaceId, userName }: { workspaceId: string; userName: string }) {
  const my = useMyTasks();
  const router = useRouter();
  const dndId = useId();
  const [day, setDay] = useState(() => startOfDay(new Date()));
  const [now, setNow] = useState(() => new Date());
  const [active, setActive] = useState<MyTask | null>(null);
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }));

  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 60_000);
    return () => clearInterval(t);
  }, []);

  /* ── Dados do dia ── */
  const { tasks: myTasks, isDone } = my;
  const { sections, items, stats } = useMemo(() => {
    const sections = bucketTasks(myTasks, day, isDone);
    const items: Array<{ task: MyTask; ev: CalEvent }> = [];
    for (const t of myTasks) {
      const ev = taskEvent(t);
      if (ev && occursOn(ev, day)) items.push({ task: t, ev });
    }
    const open = items.filter((i) => !isDone(i.task));
    const doneN = items.length - open.length;
    const scheduled = open.filter((i) => !i.ev.allDay).reduce((s, i) => s + differenceInMinutes(i.ev.end, i.ev.start), 0);
    const estimated = open.filter((i) => i.ev.allDay).reduce((s, i) => s + (i.task.estimateMinutes ?? 0), 0);
    return { sections, items, stats: { total: items.length, open: open.length, done: doneN, scheduled, estimated } };
  }, [myTasks, isDone, day]);

  const planned = stats.scheduled + stats.estimated;
  const pct = Math.min(100, Math.round((planned / CAPACITY_MIN) * 100));
  const label = isToday(day) ? "Hoje" : cap(format(day, "EEEE", { locale: ptBR }));

  /* ── Arrastar para a grade ── */
  function onDragStart(e: DragStartEvent) {
    const data = e.active.data.current as DragData | undefined;
    setActive(data ? (my.tasks.find((t) => t.id === data.taskId) ?? null) : null);
  }

  function onDragEnd(e: DragEndEvent) {
    setActive(null);
    const data = e.active.data.current as DragData | undefined;
    const task = data ? my.tasks.find((t) => t.id === data.taskId) : undefined;
    const translated = e.active.rect.current.translated;
    const origin = e.activatorEvent as PointerEvent | undefined;
    if (!data || !task || !translated || !origin) return;

    const px = origin.clientX + e.delta.x;
    const py = origin.clientY + e.delta.y;
    const zoneEl = document
      .elementsFromPoint(px, py)
      .map((el) => (el as HTMLElement).closest?.("[data-cal-zone]") as HTMLElement | null)
      .find(Boolean);
    const dayKey = zoneEl?.dataset.calDay;
    if (!zoneEl || !dayKey) return;
    const target = parseDayKey(dayKey);
    const zone = zoneEl.dataset.calZone;
    const ev = taskEvent(task);

    if (zone === "time") {
      const rect = zoneEl.getBoundingClientRect();
      const minutes = Math.max(0, Math.min(23 * 60 + 45, snapMinutes(((translated.top - rect.top) / HOUR_H) * 60)));
      if (ev && !ev.allDay && data.kind === "timed") {
        const r = relocate(ev, { day: target, minutes });
        if (r.startAt !== task.startAt || r.dueAt !== task.dueAt) my.reschedule([{ id: task.id, ...r }], { announce: true });
        return;
      }
      const dur = ev && !ev.allDay ? differenceInMinutes(ev.end, ev.start) : task.estimateMinutes && task.estimateMinutes >= 15 ? task.estimateMinutes : 60;
      const start = addMinutes(startOfDay(target), minutes);
      my.setSchedule(task.id, { allDay: false, startAt: start.toISOString(), dueAt: addMinutes(start, dur).toISOString() });
      return;
    }

    // faixa "dia inteiro"
    if (!ev || !ev.allDay) {
      const d = startOfDay(target).toISOString();
      my.setSchedule(task.id, { allDay: true, startAt: d, dueAt: d });
      return;
    }
    const delta = differenceInCalendarDays(target, ev.start);
    if (delta === 0) return;
    const shift = (iso: string | null) => (iso ? addDays(new Date(iso), delta).toISOString() : null);
    my.reschedule([{ id: task.id, startAt: shift(task.startAt), dueAt: shift(task.dueAt) }], { announce: true });
  }

  const hasAnything = my.tasks.length > 0;

  return (
    <div className="flex h-full flex-col">
      <header className="flex flex-wrap items-center gap-4 border-b border-line bg-surface px-6 py-4">
        <div>
          <p className="text-xs text-ink-3">{userName}</p>
          <h1 className="text-[1.3rem] font-extrabold tracking-[-0.02em]">Meu dia</h1>
        </div>

        <div className="ml-4 flex items-center gap-1">
          <IconButton label="Dia anterior" onClick={() => setDay((d) => addDays(d, -1))}>
            <ChevronLeft size={16} />
          </IconButton>
          <Button size="sm" onClick={() => setDay(startOfDay(new Date()))}>
            Hoje
          </Button>
          <IconButton label="Próximo dia" onClick={() => setDay((d) => addDays(d, 1))}>
            <ChevronRight size={16} />
          </IconButton>
          <span className="ml-2 text-sm font-medium" data-testid="myday-title" aria-live="polite">
            {label}, {format(day, "d 'de' MMMM", { locale: ptBR })}
          </span>
        </div>

        <div className="ml-auto flex flex-wrap items-center gap-5" data-testid="myday-stats">
          <div className="flex items-center gap-2 text-sm">
            <ListChecks size={16} className="text-accent" />
            <span>
              <strong data-testid="stat-open">{stats.open}</strong> {stats.open === 1 ? "tarefa" : "tarefas"} para o dia
            </span>
          </div>
          <div className="flex items-center gap-2 text-sm">
            <CircleCheck size={16} className="text-success" />
            <span>
              <strong data-testid="stat-done">{stats.done}</strong> {stats.done === 1 ? "concluída" : "concluídas"}
            </span>
          </div>
          <div className="w-44">
            <div className="mb-1 flex items-center justify-between text-xs text-ink-2">
              <span className="inline-flex items-center gap-1">
                <Clock size={12} /> Planejado
              </span>
              <span data-testid="stat-planned">
                {formatDuration(planned) || "0h"} de 8h
              </span>
            </div>
            <div className="h-1.5 overflow-hidden rounded-full bg-surface-3" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label="Carga do dia">
              <div className={cn("h-full rounded-full transition-all", planned > CAPACITY_MIN ? "bg-danger" : "bg-accent")} style={{ width: `${pct}%` }} />
            </div>
          </div>
        </div>
      </header>

      {!hasAnything ? (
        <EmptyState
          className="flex-1"
          icon={<ListChecks size={22} />}
          title="Nenhuma tarefa atribuída a você"
          description="Quando alguém atribuir tarefas a você (ou você mesmo se atribuir), elas aparecem aqui para planejar o dia."
        />
      ) : (
        <DndContext id={dndId} autoScroll={false} sensors={sensors} onDragStart={onDragStart} onDragEnd={onDragEnd} onDragCancel={() => setActive(null)}>
          <div className="flex min-h-0 flex-1">
            <aside className="flex w-[440px] shrink-0 flex-col overflow-y-auto border-r border-line bg-surface" aria-label="Minhas tarefas">
              <p className="border-b border-line bg-surface-2/50 px-4 py-2 text-xs text-ink-3">Arraste uma tarefa para um horário do dia para planejá-la.</p>
              {sections.map((s) => (
                <section key={s.key} aria-label={SECTION_LABEL[s.key]}>
                  <h2
                    className={cn(
                      "sticky top-0 z-10 flex items-center justify-between border-b border-line px-4 py-2 text-xs font-semibold tracking-wide uppercase",
                      s.key === "overdue" ? "bg-danger-soft text-danger" : "bg-surface-2 text-ink-2",
                    )}
                  >
                    {s.key === "today" && !isToday(day) ? label : s.label}
                    <span className="font-normal normal-case">{s.tasks.length}</span>
                  </h2>
                  {s.tasks.map((t) => (
                    <MyTaskRow key={t.id} task={t} workspaceId={workspaceId} draggable={s.key !== "done"} />
                  ))}
                </section>
              ))}
            </aside>

            <div className="flex min-w-0 flex-1 flex-col" data-testid="myday-grid">
              <TimeGrid days={[day]} items={items} now={now} editable onOpen={(id) => {
                const t = my.tasks.find((x) => x.id === id);
                if (t) router.push(`/w/${workspaceId}/l/${t.listId}?task=${t.id}`);
              }} />
            </div>
          </div>
          <DragOverlay dropAnimation={null}>
            {active ? <div className="max-w-72 truncate rounded-lg border border-line bg-surface px-3 py-2 text-sm font-medium shadow-pop">{active.title}</div> : null}
          </DragOverlay>
        </DndContext>
      )}
    </div>
  );
}
