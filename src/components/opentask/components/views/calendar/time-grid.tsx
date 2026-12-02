import { useDraggable } from "@dnd-kit/core";
import { addMinutes, differenceInMinutes, format, isToday, startOfDay } from "date-fns";
import { ptBR } from "date-fns/locale";
import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import type { Task } from "../../../lib/tasks-logic";
import { cn } from "../../../ux-repositorio/cn";
import { blockInDay, occursOn, overlapLayout, snapMinutes, MIN_BLOCK_MINUTES, type CalEvent } from "./cal-utils";
import { DraftInput, EventChip, useStatusColor, type DragData } from "./cal-parts";
import { useTaskOps } from "../task-ops";
import { useCardDisplay } from "../card-props";

export const HOUR_H = 52;
const GUTTER = 56;

function TimedBlock({
  task,
  ev,
  day,
  col,
  cols,
  editable,
  resizeDelta,
  onOpen,
  onResizeStart,
}: {
  task: Task;
  ev: CalEvent;
  day: Date;
  col: number;
  cols: number;
  editable: boolean;
  resizeDelta: number;
  onOpen: () => void;
  onResizeStart: (e: ReactPointerEvent<HTMLElement>, task: Task, ev: CalEvent) => void;
}) {
  const { color, done } = useStatusColor(task);
  const disp = useCardDisplay();
  const dayKey = format(day, "yyyy-MM-dd");
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({
    id: `t:${task.id}:${dayKey}`,
    data: { taskId: task.id, kind: "timed", day: dayKey } satisfies DragData,
    disabled: !editable,
  });
  const { top, height } = blockInDay(ev, day);
  const h = Math.max(MIN_BLOCK_MINUTES, height + resizeDelta);
  const px = (m: number) => (m / 60) * HOUR_H;
  const width = 100 / cols;

  return (
    <div
      ref={setNodeRef}
      {...attributes}
      {...listeners}
      role="button"
      tabIndex={0}
      data-testid="cal-block"
      data-task-id={task.id}
      aria-label={`${task.title}, ${format(ev.start, "HH:mm")} às ${format(ev.end, "HH:mm")}`}
      onClick={(e) => {
        e.stopPropagation();
        onOpen();
      }}
      onKeyDown={(e) => e.key === "Enter" && onOpen()}
      className={cn(
        "absolute overflow-hidden rounded-md border border-l-[3px] px-1.5 py-0.5 text-xs select-none",
        editable ? "cursor-grab active:cursor-grabbing" : "cursor-pointer",
        done && "opacity-55",
        isDragging && "opacity-30",
      )}
      style={{
        top: px(top),
        height: Math.max(px(h) - 2, 20),
        left: `calc(${col * width}% + 2px)`,
        width: `calc(${width}% - 4px)`,
        backgroundColor: `${color}26`,
        borderColor: color,
        zIndex: 5,
      }}
    >
      <p className={cn("truncate font-semibold", done && "line-through")}>{task.title}</p>
      {px(h) > 34 && (
        <p className="truncate text-[11px] text-ink-2">
          {format(ev.start, "HH:mm")} – {format(addMinutes(ev.end, resizeDelta), "HH:mm")}
        </p>
      )}
      {disp?.hasProps && px(h) > 52 && <div className="mt-0.5">{disp.render(task)}</div>}
      {editable && (
        <span
          data-resize
          className="absolute inset-x-0 bottom-0 h-2 cursor-ns-resize"
          onPointerDown={(e) => onResizeStart(e, task, ev)}
        />
      )}
    </div>
  );
}

export function TimeGrid({
  days,
  items,
  now,
  editable,
  draft,
  onDraft,
  onCreate,
  onOpen,
}: {
  days: Date[];
  items: Array<{ task: Task; ev: CalEvent }>;
  now: Date;
  editable: boolean;
  /** criação rápida clicando na grade (omita para desativar, ex.: "Meu dia") */
  draft?: { day: string; minutes: number } | null;
  onDraft?: (d: { day: string; minutes: number } | null) => void;
  onCreate?: (day: Date, minutes: number, title: string) => void;
  onOpen: (id: string) => void;
}) {
  const ops = useTaskOps();
  const scrollRef = useRef<HTMLDivElement>(null);
  const [resize, setResize] = useState<{ id: string; delta: number } | null>(null);
  const resizeRef = useRef<{ id: string; y0: number; delta: number; task: Task; ev: CalEvent } | null>(null);

  // abre já rolado para o começo do expediente (ou perto de agora). Só reage a MUDAR o dia exibido:
  // re-renders comuns (arrastar, relógio) não podem devolver a rolagem.
  const firstDay = days[0]?.getTime();
  const showsToday = days.some((d) => isToday(d));
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    el.scrollTop = (showsToday ? Math.max(0, new Date().getHours() - 2) : 7) * HOUR_H;
  }, [firstDay, days.length, showsToday]);

  const startResize = (e: ReactPointerEvent<HTMLElement>, task: Task, ev: CalEvent) => {
    e.stopPropagation();
    e.preventDefault();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    resizeRef.current = { id: task.id, y0: e.clientY, delta: 0, task, ev };
    const move = (m: PointerEvent) => {
      const r = resizeRef.current;
      if (!r) return;
      const minutes = snapMinutes(((m.clientY - r.y0) / HOUR_H) * 60);
      const minDelta = MIN_BLOCK_MINUTES - differenceInMinutes(r.ev.end, r.ev.start);
      r.delta = Math.max(minutes, minDelta);
      setResize({ id: r.id, delta: r.delta });
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      const r = resizeRef.current;
      resizeRef.current = null;
      setResize(null);
      if (!r || r.delta === 0) return;
      ops.reschedule([{ id: r.id, startAt: r.task.startAt ?? r.ev.start.toISOString(), dueAt: addMinutes(r.ev.end, r.delta).toISOString() }], { announce: true });
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };

  const gridTemplate = `${GUTTER}px repeat(${days.length}, minmax(0, 1fr))`;
  const nowMin = differenceInMinutes(now, startOfDay(now));

  return (
    <div className="flex min-h-0 flex-1 flex-col bg-surface" data-testid="cal-timegrid">
      {/* cabeçalho dos dias */}
      <div className="grid border-b border-line" style={{ gridTemplateColumns: gridTemplate, overflowY: 'hidden', scrollbarGutter: 'stable' }}>
        <div />
        {days.map((d) => (
          <div key={d.toISOString()} className="border-l border-line/70 py-2 text-center">
            <p className="text-[11px] font-semibold tracking-wide text-ink-3 uppercase">{format(d, "EEE", { locale: ptBR })}</p>
            <p className={cn("mx-auto grid size-7 place-items-center rounded-full text-sm font-semibold", isToday(d) && "bg-accent font-extrabold text-white")}>{format(d, "d")}</p>
          </div>
        ))}
      </div>

      {/* faixa "dia inteiro" */}
      <div className="grid border-b border-line" style={{ gridTemplateColumns: gridTemplate, overflowY: 'hidden', scrollbarGutter: 'stable' }}>
        <div className="flex items-start justify-end px-2 py-1.5 text-[10px] text-ink-3">dia inteiro</div>
        {days.map((d) => {
          const key = format(d, "yyyy-MM-dd");
          const list = items.filter((i) => i.ev.allDay && occursOn(i.ev, d));
          return (
            <div key={key} data-cal-zone="allday" data-cal-day={key} data-testid="cal-allday" className="min-h-9 space-y-1 border-l border-line/70 p-1">
              {list.map(({ task, ev }) => (
                <EventChip key={task.id} task={task} ev={ev} day={d} editable={editable} dragPrefix="a" onOpen={() => onOpen(task.id)} />
              ))}
            </div>
          );
        })}
      </div>

      {/* grade de horas */}
      <div ref={scrollRef} data-testid="cal-scroll" className="min-h-0 flex-1 overflow-y-auto" style={{ scrollbarGutter: 'stable' }}>
        <div className="relative grid" style={{ gridTemplateColumns: gridTemplate, height: 24 * HOUR_H }}>
          <div className="relative">
            {Array.from({ length: 24 }, (_, h) => (
              <span key={h} className="absolute right-2 -translate-y-2 text-[10px] text-ink-3" style={{ top: h * HOUR_H }}>
                {h === 0 ? "" : `${String(h).padStart(2, "0")}:00`}
              </span>
            ))}
          </div>
          {days.map((d) => {
            const key = format(d, "yyyy-MM-dd");
            const timed = items.filter((i) => !i.ev.allDay && occursOn(i.ev, d));
            const layout = overlapLayout(timed.map((i) => ({ id: i.task.id, ...blockInDay(i.ev, d) })));
            return (
              <div
                key={key}
                data-cal-zone="time"
                data-cal-day={key}
                data-testid="cal-column"
                className={cn("relative border-l border-line/70", editable && onDraft && "cursor-cell")}
                style={{ backgroundImage: `repeating-linear-gradient(180deg, transparent 0, transparent ${HOUR_H - 1}px, var(--ot-line) ${HOUR_H - 1}px, var(--ot-line) ${HOUR_H}px)` }}
                onClick={(e) => {
                  if (!editable || !onDraft) return;
                  const r = e.currentTarget.getBoundingClientRect();
                  onDraft({ day: key, minutes: Math.max(0, Math.min(23 * 60, Math.floor((((e.clientY - r.top) / HOUR_H) * 60) / 15) * 15)) });
                }}
              >
                {timed.map(({ task, ev }) => {
                  const l = layout.get(task.id) ?? { col: 0, cols: 1 };
                  return (
                    <TimedBlock
                      key={task.id}
                      task={task}
                      ev={ev}
                      day={d}
                      col={l.col}
                      cols={l.cols}
                      editable={editable}
                      resizeDelta={resize?.id === task.id ? resize.delta : 0}
                      onOpen={() => onOpen(task.id)}
                      onResizeStart={startResize}
                    />
                  );
                })}
                {isToday(d) && (
                  <div className="pointer-events-none absolute inset-x-0 z-10 flex items-center" style={{ top: (nowMin / 60) * HOUR_H }} aria-hidden>
                    <span className="-ml-1 size-2 rounded-full bg-accent" />
                    <span className="h-px flex-1 bg-accent" />
                  </div>
                )}
                {draft?.day === key && onDraft && onCreate && (
                  <div className="absolute inset-x-1 z-20" style={{ top: (draft.minutes / 60) * HOUR_H }}>
                    <DraftInput
                      placeholder={`Novo às ${String(Math.floor(draft.minutes / 60)).padStart(2, "0")}:${String(draft.minutes % 60).padStart(2, "0")}…`}
                      onCancel={() => onDraft(null)}
                      onSubmit={(title) => onCreate(d, draft.minutes, title)}
                    />
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
