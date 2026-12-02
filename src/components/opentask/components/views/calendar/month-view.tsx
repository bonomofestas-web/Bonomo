import { format, isSameMonth, isToday } from "date-fns";
import { ptBR } from "date-fns/locale";
import { Plus } from "lucide-react";
import type { Task } from "../../../lib/tasks-logic";
import { cn } from "../../../ux-repositorio/cn";
import { Popover } from "../../../ux-repositorio/popover";
import { monthMatrix, occursOn, type CalEvent } from "./cal-utils";
import { DraftInput, EventChip } from "./cal-parts";
import { useCardDisplay } from "../card-props";

const MAX_CHIPS = 3;
/** com propriedades no cartão, cada chip ocupa duas linhas */
const MAX_CHIPS_WITH_PROPS = 2;
const WEEKDAYS = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];

export function MonthView({
  cursor,
  items,
  editable,
  draftDay,
  onDraft,
  onCreate,
  onOpen,
}: {
  cursor: Date;
  items: Array<{ task: Task; ev: CalEvent }>;
  editable: boolean;
  draftDay: string | null;
  onDraft: (dayKey: string | null) => void;
  onCreate: (day: Date, title: string) => void;
  onOpen: (id: string) => void;
}) {
  const weeks = monthMatrix(cursor);
  const maxChips = useCardDisplay()?.hasProps ? MAX_CHIPS_WITH_PROPS : MAX_CHIPS;

  return (
    <div className="flex min-h-0 flex-1 flex-col" data-testid="cal-month">
      <div className="grid grid-cols-7 border-b border-line bg-surface text-center text-[11px] font-semibold tracking-wide text-ink-3 uppercase" style={{ overflowY: 'hidden', scrollbarGutter: 'stable' }}>
        {WEEKDAYS.map((w) => (
          <div key={w} className="py-2">
            {w}
          </div>
        ))}
      </div>
      <div className="grid min-h-0 flex-1 grid-rows-[repeat(6,minmax(120px,1fr))] overflow-auto bg-surface" style={{ scrollbarGutter: 'stable' }}>
        {weeks.map((week, wi) => (
          <div key={wi} className="grid min-h-0 grid-cols-7 grid-rows-[minmax(0,1fr)]">
            {week.map((day) => {
              const key = format(day, "yyyy-MM-dd");
              const dayItems = items.filter((i) => occursOn(i.ev, day)).sort((a, b) => Number(b.ev.allDay) - Number(a.ev.allDay) || a.ev.start.getTime() - b.ev.start.getTime());
              const visible = dayItems.slice(0, maxChips);
              const extra = dayItems.length - visible.length;
              const inMonth = isSameMonth(day, cursor);
              return (
                <div
                  key={key}
                  data-cal-zone="month"
                  data-cal-day={key}
                  data-testid="cal-day"
                  onClick={() => editable && onDraft(key)}
                  className={cn("group/day relative flex min-h-0 min-w-0 flex-col overflow-hidden gap-1 border-r border-b border-line p-1.5", !inMonth && "bg-surface-2/50", editable && "cursor-cell")}
                >
                  <div className="flex items-center justify-between">
                    <span
                      className={cn(
                        "grid size-6 place-items-center rounded-full text-xs font-medium",
                        isToday(day) ? "bg-accent font-extrabold text-white" : inMonth ? "text-ink" : "text-ink-3",
                      )}
                    >
                      {format(day, "d")}
                    </span>
                    {editable && (
                      <button
                        type="button"
                        aria-label={`Criar tarefa em ${format(day, "d 'de' MMMM", { locale: ptBR })}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          onDraft(key);
                        }}
                        className="grid size-5 place-items-center rounded text-ink-3 opacity-0 group-hover/day:opacity-100 hover:bg-surface-3 focus-visible:opacity-100"
                      >
                        <Plus size={12} />
                      </button>
                    )}
                  </div>

                  {visible.map(({ task, ev }) => (
                    <EventChip key={task.id} task={task} ev={ev} day={day} editable={editable} showTime onOpen={() => onOpen(task.id)} />
                  ))}

                  {extra > 0 && (
                    <Popover
                      placement="bottom-start"
                      minWidth={240}
                      trigger={
                        <button type="button" onClick={(e) => e.stopPropagation()} className="rounded px-1.5 text-left text-xs font-medium text-ink-2 hover:bg-surface-3">
                          +{extra} {extra === 1 ? "tarefa" : "tarefas"}
                        </button>
                      }
                    >
                      {({ close }) => (
                        <div className="w-64 space-y-1 p-2">
                          <p className="px-1 pb-1 text-xs font-semibold text-ink-2">{format(day, "EEEE, d 'de' MMMM", { locale: ptBR })}</p>
                          {dayItems.map(({ task, ev }) => (
                            <EventChip
                              key={task.id}
                              task={task}
                              ev={ev}
                              day={day}
                              editable={editable}
                              showTime
                              dragPrefix="p"
                              onOpen={() => {
                                close();
                                onOpen(task.id);
                              }}
                            />
                          ))}
                        </div>
                      )}
                    </Popover>
                  )}

                  {draftDay === key && (
                    <DraftInput placeholder="Título da tarefa…" onCancel={() => onDraft(null)} onSubmit={(title) => onCreate(day, title)} />
                  )}
                </div>
              );
            })}
          </div>
        ))}
      </div>
    </div>
  );
}
