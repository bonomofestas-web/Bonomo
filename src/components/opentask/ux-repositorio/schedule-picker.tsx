import { addDays, addMonths, endOfWeek, isAfter, isBefore, isSameDay, startOfDay, startOfMonth, startOfWeek } from "date-fns";
import { CalendarDays, Clock, X } from "lucide-react";
import { useRef, useState, type ReactElement } from "react";
import { cn } from "./cn";
import { IconButton } from "./button";
import { MonthGrid, TimePicker } from "./date-picker";
import { combineDateAndTime, formatRelativeDate, formatTime } from "./date-utils";
import { Popover } from "./popover";

/** Datas de uma tarefa: início, fim (prazo) e se é "dia inteiro" (sem horário). */
export type Schedule = { start: Date | null; end: Date | null; allDay: boolean };

function scheduleLabel(v: Schedule, placeholder: string) {
  if (!v.start && !v.end) return placeholder;
  const a = v.start ?? v.end!;
  const b = v.end ?? v.start!;
  const time = (d: Date) => (v.allDay ? "" : ` ${formatTime(d)}`);
  if (isSameDay(a, b)) return `${formatRelativeDate(a)}${time(a)}${v.allDay ? "" : ` – ${formatTime(b)}`}`;
  return `${formatRelativeDate(a)}${time(a)} → ${formatRelativeDate(b)}${time(b)}`;
}

/**
 * Seletor de datas da tarefa: UM calendário. 1º clique = início (e prazo no mesmo dia), 2º clique = prazo.
 * Horário é opcional ("Definir horário"). Aplica ao fechar (clicar fora/Esc) ou em "Aplicar".
 */
export function SchedulePicker({
  value,
  onChange,
  placeholder = "Definir datas",
  disabled,
  className,
  trigger,
}: {
  value: Schedule;
  onChange: (s: Schedule) => void;
  placeholder?: string;
  disabled?: boolean;
  className?: string;
  trigger?: ReactElement<Record<string, unknown>>;
}) {
  const [view, setView] = useState(startOfMonth(value.start ?? new Date()));
  const [focus, setFocus] = useState(value.start ?? startOfDay(new Date()));
  const [hover, setHover] = useState<Date | null>(null);
  const [start, setStart] = useState<Date | null>(value.start ? startOfDay(value.start) : null);
  const [end, setEnd] = useState<Date | null>(value.end ? startOfDay(value.end) : null);
  const [allDay, setAllDay] = useState(value.allDay);
  const [t1, setT1] = useState(value.start && !value.allDay ? formatTime(value.start) : "09:00");
  const [t2, setT2] = useState(value.end && !value.allDay ? formatTime(value.end) : "18:00");
  const [next, setNext] = useState<"start" | "end">("start");
  const draft = useRef({ start, end, allDay, t1, t2 });
  draft.current = { start, end, allDay, t1, t2 };

  function build(): Schedule {
    const d = draft.current;
    if (!d.start && !d.end) return { start: null, end: null, allDay: true };
    const s = d.start ?? d.end!;
    const e = d.end ?? d.start!;
    if (d.allDay) return { start: startOfDay(s), end: startOfDay(e), allDay: true };
    const sd = combineDateAndTime(s, d.t1);
    let ed = combineDateAndTime(e, d.t2);
    if (isBefore(ed, sd)) ed = sd;
    return { start: sd, end: ed, allDay: false };
  }

  function sync() {
    setStart(value.start ? startOfDay(value.start) : null);
    setEnd(value.end ? startOfDay(value.end) : null);
    setAllDay(value.allDay);
    setT1(value.start && !value.allDay ? formatTime(value.start) : "09:00");
    setT2(value.end && !value.allDay ? formatTime(value.end) : "18:00");
    setNext("start");
    setView(startOfMonth(value.start ?? new Date()));
  }

  function commit() {
    const n = build();
    const same =
      (n.start?.getTime() ?? null) === (value.start?.getTime() ?? null) &&
      (n.end?.getTime() ?? null) === (value.end?.getTime() ?? null) &&
      n.allDay === value.allDay;
    if (!same) onChange(n);
  }

  const today = startOfDay(new Date());
  const monday = startOfWeek(today, { weekStartsOn: 1 });
  const presets: Array<{ label: string; s: Date; e: Date }> = [
    { label: "Hoje", s: today, e: today },
    { label: "Amanhã", s: addDays(today, 1), e: addDays(today, 1) },
    { label: "Esta semana", s: today, e: endOfWeek(today, { weekStartsOn: 1 }) },
    { label: "Próxima semana", s: addDays(monday, 7), e: addDays(monday, 13) },
    { label: "Em 2 semanas", s: addDays(today, 14), e: addDays(today, 14) },
    { label: "Em 1 mês", s: addMonths(today, 1), e: addMonths(today, 1) },
  ];

  const label = scheduleLabel(value, placeholder);
  const empty = !value.start && !value.end;

  return (
    <Popover
      disabled={disabled}
      onOpenChange={(o) => (o ? sync() : commit())}
      trigger={
        trigger ?? (
          <button
            type="button"
            disabled={disabled}
            aria-label="Datas"
            className={cn(
              "inline-flex h-8 max-w-full items-center gap-2 rounded-md px-2 text-left text-sm transition hover:bg-surface-2 disabled:opacity-60 data-[open]:bg-surface-2",
              empty && "text-ink-3",
              className,
            )}
          >
            <CalendarDays size={14} className="shrink-0 text-ink-3" />
            <span className="truncate">{label}</span>
          </button>
        )
      }
    >
      {({ close }) => {
        const preview = end ?? (next === "end" && start && hover && !isBefore(hover, start) ? hover : null);
        return (
          <div className="flex" data-testid="schedule-picker">
            <div className="flex w-40 flex-col gap-0.5 border-r border-line p-2">
              {presets.map((p) => (
                <button
                  key={p.label}
                  type="button"
                  onClick={() => {
                    setStart(p.s);
                    setEnd(p.e);
                    setView(startOfMonth(p.s));
                    setNext("start");
                  }}
                  className="rounded-md px-2 py-1.5 text-left text-[13px] hover:bg-surface-2"
                >
                  {p.label}
                </button>
              ))}
              {(start || end) && (
                <button
                  type="button"
                  onClick={() => {
                    setStart(null);
                    setEnd(null);
                    setNext("start");
                  }}
                  className="mt-1 flex items-center gap-1.5 rounded-md px-2 py-1.5 text-left text-[13px] text-danger hover:bg-danger-soft"
                >
                  <X size={12} /> Limpar datas
                </button>
              )}
            </div>
            <div className="space-y-3 p-3">
              <div className="grid grid-cols-2 gap-2 text-sm">
                <button
                  type="button"
                  onClick={() => setNext("start")}
                  className={cn("rounded-md border px-2.5 py-1.5 text-left", next === "start" ? "border-accent ring-2 ring-accent-soft" : "border-line-strong")}
                >
                  <span className="block text-[11px] text-ink-3">Início</span>
                  {start ? formatRelativeDate(start) : "—"}
                </button>
                <button
                  type="button"
                  onClick={() => setNext("end")}
                  className={cn("rounded-md border px-2.5 py-1.5 text-left", next === "end" ? "border-accent ring-2 ring-accent-soft" : "border-line-strong")}
                >
                  <span className="block text-[11px] text-ink-3">Prazo</span>
                  {end ? formatRelativeDate(end) : "—"}
                </button>
              </div>
              <MonthGrid
                view={view}
                setView={setView}
                focus={focus}
                setFocus={setFocus}
                onHover={setHover}
                onPick={(d) => {
                  setFocus(d);
                  if (next === "start" || !start) {
                    setStart(d);
                    setEnd(d);
                    setNext("end");
                  } else if (isBefore(d, start)) {
                    setEnd(start);
                    setStart(d);
                    setNext("start");
                  } else {
                    setEnd(d);
                    setNext("start");
                  }
                }}
                stateOf={(d) => ({
                  selected: (!!start && isSameDay(d, start)) || (!!end && isSameDay(d, end)),
                  inRange: !!start && !!preview && !isBefore(d, start) && !isAfter(d, preview),
                })}
              />
              <div className="flex items-center justify-between gap-2">
                {allDay ? (
                  <button type="button" onClick={() => setAllDay(false)} className="inline-flex items-center gap-1.5 rounded-md px-1.5 py-1 text-[13px] text-accent hover:bg-accent-soft">
                    <Clock size={13} /> Definir horário
                  </button>
                ) : (
                  <div className="flex items-center gap-1.5">
                    <div className="w-24">
                      <TimePicker value={t1} onChange={(t) => t && setT1(t)} />
                    </div>
                    <span className="text-ink-3">→</span>
                    <div className="w-24">
                      <TimePicker value={t2} onChange={(t) => t && setT2(t)} />
                    </div>
                    <IconButton label="Remover horário (dia inteiro)" size="sm" onClick={() => setAllDay(true)}>
                      <X size={14} />
                    </IconButton>
                  </div>
                )}
                <button type="button" onClick={close} className="h-8 rounded-md bg-accent px-3 text-[13px] font-medium text-accent-ink hover:bg-accent-hover">
                  Aplicar
                </button>
              </div>
            </div>
          </div>
        );
      }}
    </Popover>
  );
}
