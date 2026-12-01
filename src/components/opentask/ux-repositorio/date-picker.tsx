import {
  addDays,
  addMonths,
  endOfWeek,
  format,
  isAfter,
  isBefore,
  isSameDay,
  isSameMonth,
  startOfDay,
  startOfMonth,
  startOfWeek,
} from "date-fns";
import { ptBR } from "date-fns/locale";
import { CalendarDays, ChevronLeft, ChevronRight, Clock, X } from "lucide-react";
import { useRef, useState, type KeyboardEvent, type ReactElement } from "react";
import { cn } from "./cn";
import { IconButton } from "./button";
import { combineDateAndTime, formatRelativeDate, formatTime, normalizeTime, parseTyped } from "./date-utils";
import { Popover } from "./popover";
import { Select, type Option } from "./select";

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/* ───────────── Grade do mês (núcleo) ───────────── */
type DayState = { selected?: boolean; inRange?: boolean; rangeEdge?: boolean; disabled?: boolean };

export function MonthGrid({
  view,
  setView,
  focus,
  setFocus,
  stateOf,
  onPick,
  onHover,
}: {
  view: Date;
  setView: (d: Date) => void;
  focus: Date;
  setFocus: (d: Date) => void;
  stateOf: (d: Date) => DayState;
  onPick: (d: Date) => void;
  onHover?: (d: Date | null) => void;
}) {
  const gridRef = useRef<HTMLDivElement>(null);
  const first = startOfWeek(startOfMonth(view), { weekStartsOn: 0 });
  const days = Array.from({ length: 42 }, (_, i) => addDays(first, i));
  const weekdays = days.slice(0, 7).map((d) => format(d, "EEEEE", { locale: ptBR }).toUpperCase());
  const today = startOfDay(new Date());

  function moveFocus(next: Date) {
    setFocus(next);
    if (!isSameMonth(next, view)) setView(startOfMonth(next));
    requestAnimationFrame(() => gridRef.current?.querySelector<HTMLElement>('[tabindex="0"]')?.focus());
  }

  function onKeyDown(e: KeyboardEvent) {
    const map: Record<string, Date> = {
      ArrowLeft: addDays(focus, -1),
      ArrowRight: addDays(focus, 1),
      ArrowUp: addDays(focus, -7),
      ArrowDown: addDays(focus, 7),
      PageUp: addMonths(focus, -1),
      PageDown: addMonths(focus, 1),
      Home: startOfWeek(focus, { weekStartsOn: 0 }),
      End: endOfWeek(focus, { weekStartsOn: 0 }),
    };
    if (map[e.key]) {
      e.preventDefault();
      moveFocus(map[e.key]);
    }
  }

  return (
    <div className="w-[252px]">
      <div className="mb-2 flex items-center justify-between">
        <span className="pl-1 text-[13px] font-extrabold text-ink">{cap(format(view, "MMMM yyyy", { locale: ptBR }))}</span>
        <div className="flex gap-0.5">
          <IconButton label="Mês anterior" size="sm" onClick={() => setView(addMonths(view, -1))}>
            <ChevronLeft size={16} />
          </IconButton>
          <IconButton label="Próximo mês" size="sm" onClick={() => setView(addMonths(view, 1))}>
            <ChevronRight size={16} />
          </IconButton>
        </div>
      </div>
      <div className="grid grid-cols-7 text-center text-[10px] font-bold uppercase text-ink-3">
        {weekdays.map((w, i) => (
          <span key={i} className="py-1">
            {w}
          </span>
        ))}
      </div>
      <div
        ref={gridRef}
        role="grid"
        aria-label={format(view, "MMMM yyyy", { locale: ptBR })}
        onKeyDown={onKeyDown}
        onMouseLeave={() => onHover?.(null)}
        className="grid grid-cols-7"
      >
        {days.map((d) => {
          const st = stateOf(d);
          const outside = !isSameMonth(d, view);
          const isFocus = isSameDay(d, focus);
          return (
            <button
              key={d.toISOString()}
              type="button"
              role="gridcell"
              tabIndex={isFocus ? 0 : -1}
              disabled={st.disabled}
              aria-selected={st.selected || undefined}
              aria-label={format(d, "d 'de' MMMM 'de' yyyy", { locale: ptBR })}
              onClick={() => onPick(d)}
              onMouseEnter={() => onHover?.(d)}
              className={cn(
                "relative grid h-8 place-items-center text-[12.5px] font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-30",
                st.inRange && !st.selected && "bg-accent-soft",
                st.selected
                  ? "z-10 rounded-[7px] bg-accent font-extrabold text-accent-ink"
                  : cn("rounded-[7px] hover:bg-accent-soft", outside ? "text-ink-3/60" : "text-ink"),
                isSameDay(d, today) && !st.selected && "font-extrabold text-accent",
              )}
            >
              {d.getDate()}
            </button>
          );
        })}
      </div>
    </div>
  );
}

/* ───────────── Calendário simples (uma data) ───────────── */
export function Calendar({
  value,
  onChange,
  minDate,
  maxDate,
}: {
  value: Date | null;
  onChange: (d: Date) => void;
  minDate?: Date;
  maxDate?: Date;
}) {
  const [view, setView] = useState(startOfMonth(value ?? new Date()));
  const [focus, setFocus] = useState(value ?? startOfDay(new Date()));
  return (
    <MonthGrid
      view={view}
      setView={setView}
      focus={focus}
      setFocus={setFocus}
      onPick={onChange}
      stateOf={(d) => ({
        selected: !!value && isSameDay(d, value),
        disabled: (!!minDate && isBefore(d, startOfDay(minDate))) || (!!maxDate && isAfter(d, maxDate)),
      })}
    />
  );
}

/* ───────────── DatePicker ───────────── */
const SHORTCUTS = [
  { label: "Hoje", get: () => startOfDay(new Date()) },
  { label: "Amanhã", get: () => addDays(startOfDay(new Date()), 1) },
  { label: "Em 3 dias", get: () => addDays(startOfDay(new Date()), 3) },
  { label: "Próxima semana", get: () => addDays(startOfDay(new Date()), 7) },
  { label: "Em 2 semanas", get: () => addDays(startOfDay(new Date()), 14) },
  { label: "Em 1 mês", get: () => addMonths(startOfDay(new Date()), 1) },
];

function DateField({
  value,
  onCommit,
}: {
  value: Date | null;
  onCommit: (d: Date | null) => void;
}) {
  const [text, setText] = useState(value ? format(value, "dd/MM/yyyy") : "");
  const [bad, setBad] = useState(false);
  function commit() {
    if (!text.trim()) return onCommit(null);
    const d = parseTyped(text);
    if (d) {
      setBad(false);
      onCommit(d);
    } else setBad(true);
  }
  return (
    <input
      value={text}
      onChange={(e) => {
        setText(e.target.value);
        setBad(false);
      }}
      onKeyDown={(e) => e.key === "Enter" && (e.preventDefault(), commit())}
      onBlur={commit}
      placeholder="dd/mm/aaaa"
      aria-label="Digitar data"
      aria-invalid={bad || undefined}
      className={cn(
        "h-8 w-full rounded-ui border bg-[var(--adm-bg-input)] px-2.5 text-[13px] outline-none focus:border-accent focus:ring-2 focus:ring-accent-soft",
        bad ? "border-danger" : "border-line",
      )}
    />
  );
}

export function DatePicker({
  value,
  onChange,
  placeholder = "Sem data",
  clearable = true,
  trigger,
  disabled,
  className,
  minDate,
}: {
  value: Date | null;
  onChange: (d: Date | null) => void;
  placeholder?: string;
  clearable?: boolean;
  trigger?: ReactElement<Record<string, unknown>>;
  disabled?: boolean;
  className?: string;
  minDate?: Date;
}) {
  return (
    <Popover
      disabled={disabled}
      trigger={
        trigger ?? (
          <button
            type="button"
            disabled={disabled}
            className={cn(
              "inline-flex h-9 w-full items-center gap-2 rounded-ui border border-line bg-[var(--adm-bg-input)] px-3 text-left text-[13px] font-semibold transition",
              "hover:border-accent data-[open]:border-accent data-[open]:ring-2 data-[open]:ring-accent-soft disabled:opacity-50",
              !value && "text-ink-3",
              className,
            )}
          >
            <CalendarDays size={14} className="shrink-0 text-ink-3" />
            <span className="flex-1 truncate">{value ? formatRelativeDate(value) : placeholder}</span>
          </button>
        )
      }
    >
      {({ close }) => (
        <div className="flex">
          <div className="flex w-36 flex-col gap-0.5 border-r border-line p-2">
            {SHORTCUTS.map((s) => (
              <button
                key={s.label}
                type="button"
                onClick={() => {
                  onChange(s.get());
                  close();
                }}
                className="rounded-lg px-2 py-1.5 text-left text-[13px] font-semibold text-ink hover:bg-accent-soft"
              >
                {s.label}
              </button>
            ))}
            {clearable && value && (
              <button
                type="button"
                onClick={() => {
                  onChange(null);
                  close();
                }}
                className="mt-1 flex items-center gap-1.5 rounded-md px-2 py-1.5 text-left text-[13px] text-danger hover:bg-danger-soft"
              >
                <X size={12} /> Remover data
              </button>
            )}
          </div>
          <div className="space-y-2 p-3">
            <DateField
              key={value?.toISOString() ?? "none"}
              value={value}
              onCommit={(d) => {
                onChange(d);
                if (d) close();
              }}
            />
            <Calendar
              value={value}
              minDate={minDate}
              onChange={(d) => {
                onChange(d);
                close();
              }}
            />
          </div>
        </div>
      )}
    </Popover>
  );
}

/* ───────────── DateRangePicker ───────────── */
export type DateRange = { start: Date | null; end: Date | null };

export function DateRangePicker({
  value,
  onChange,
  placeholder = "Sem período",
  trigger,
  disabled,
  className,
}: {
  value: DateRange;
  onChange: (r: DateRange) => void;
  placeholder?: string;
  trigger?: ReactElement<Record<string, unknown>>;
  disabled?: boolean;
  className?: string;
}) {
  const [view, setView] = useState(startOfMonth(value.start ?? new Date()));
  const [focus, setFocus] = useState(value.start ?? startOfDay(new Date()));
  const [hover, setHover] = useState<Date | null>(null);
  const [draft, setDraft] = useState<DateRange>(value);

  const label =
    value.start && value.end
      ? `${formatRelativeDate(value.start)} → ${formatRelativeDate(value.end)}`
      : value.start
        ? `${formatRelativeDate(value.start)} → …`
        : placeholder;

  const presets: Array<{ label: string; get: () => DateRange }> = [
    { label: "Esta semana", get: () => ({ start: startOfWeek(new Date(), { weekStartsOn: 1 }), end: addDays(startOfWeek(new Date(), { weekStartsOn: 1 }), 6) }) },
    { label: "Próximos 7 dias", get: () => ({ start: startOfDay(new Date()), end: addDays(startOfDay(new Date()), 6) }) },
    { label: "Próximos 30 dias", get: () => ({ start: startOfDay(new Date()), end: addDays(startOfDay(new Date()), 29) }) },
  ];

  return (
    <Popover
      disabled={disabled}
      onOpenChange={(o) => o && setDraft(value)}
      trigger={
        trigger ?? (
          <button
            type="button"
            disabled={disabled}
            className={cn(
              "inline-flex h-9 w-full items-center gap-2 rounded-ui border border-line bg-[var(--adm-bg-input)] px-3 text-left text-[13px] font-semibold transition",
              "hover:border-accent data-[open]:border-accent data-[open]:ring-2 data-[open]:ring-accent-soft disabled:opacity-50",
              !value.start && "text-ink-3",
              className,
            )}
          >
            <CalendarDays size={14} className="shrink-0 text-ink-3" />
            <span className="flex-1 truncate">{label}</span>
          </button>
        )
      }
    >
      {({ close }) => (
        <div className="flex">
          <div className="flex w-40 flex-col gap-0.5 border-r border-line p-2">
            {presets.map((p) => (
              <button
                key={p.label}
                type="button"
                onClick={() => {
                  onChange(p.get());
                  close();
                }}
                className="rounded-lg px-2 py-1.5 text-left text-[13px] font-semibold hover:bg-accent-soft"
              >
                {p.label}
              </button>
            ))}
            {(value.start || value.end) && (
              <button
                type="button"
                onClick={() => {
                  onChange({ start: null, end: null });
                  close();
                }}
                className="mt-1 flex items-center gap-1.5 rounded-md px-2 py-1.5 text-left text-[13px] text-danger hover:bg-danger-soft"
              >
                <X size={12} /> Limpar período
              </button>
            )}
          </div>
          <div className="p-3">
            <MonthGrid
              view={view}
              setView={setView}
              focus={focus}
              setFocus={setFocus}
              onHover={setHover}
              onPick={(d) => {
                if (!draft.start || draft.end) {
                  setDraft({ start: d, end: null });
                } else {
                  const r = isBefore(d, draft.start) ? { start: d, end: draft.start } : { start: draft.start, end: d };
                  setDraft(r);
                  onChange(r);
                  close();
                }
              }}
              stateOf={(d) => {
                const s = draft.start;
                const e = draft.end ?? (s && hover && !isBefore(hover, s) ? hover : null);
                const selected = (!!s && isSameDay(d, s)) || (!!draft.end && isSameDay(d, draft.end));
                const inRange = !!s && !!e && !isBefore(d, s) && !isAfter(d, e);
                return { selected, inRange };
              }}
            />
          </div>
        </div>
      )}
    </Popover>
  );
}

/* ───────────── TimePicker ───────────── */
const TIME_OPTIONS: Array<Option> = Array.from({ length: 96 }, (_, i) => {
  const h = String(Math.floor(i / 4)).padStart(2, "0");
  const m = String((i % 4) * 15).padStart(2, "0");
  return { value: `${h}:${m}`, label: `${h}:${m}` };
});

export function TimePicker({
  value,
  onChange,
  placeholder = "Hora",
  disabled,
  className,
}: {
  value: string | null;
  onChange: (t: string | null) => void;
  placeholder?: string;
  disabled?: boolean;
  className?: string;
}) {
  const options =
    value && !TIME_OPTIONS.some((o) => o.value === value) ? [{ value, label: value }, ...TIME_OPTIONS] : TIME_OPTIONS;
  return (
    <Select
      value={value}
      onChange={onChange}
      options={options}
      searchable
      searchPlaceholder="Digite a hora (ex.: 14:30)"
      createLabel={(q) => `Usar ${normalizeTime(q) ?? q}`}
      onCreate={(q) => {
        const t = normalizeTime(q);
        if (t) onChange(t);
      }}
      placeholder={placeholder}
      disabled={disabled}
      className={className}
      ariaLabel="Hora"
      minWidth={150}
      trigger={
        <button
          type="button"
          disabled={disabled}
          className={cn(
            "inline-flex h-9 w-full items-center gap-2 rounded-ui border border-line bg-[var(--adm-bg-input)] px-3 text-left text-[13px] font-semibold transition",
            "hover:border-accent data-[open]:border-accent data-[open]:ring-2 data-[open]:ring-accent-soft disabled:opacity-50",
            !value && "text-ink-3",
            className,
          )}
        >
          <Clock size={14} className="shrink-0 text-ink-3" />
          {value ?? placeholder}
        </button>
      }
    />
  );
}

/* ───────────── DateTimePicker ───────────── */
export function DateTimePicker({
  value,
  onChange,
  disabled,
}: {
  value: Date | null;
  onChange: (d: Date | null) => void;
  disabled?: boolean;
}) {
  const time = value ? formatTime(value) : null;
  const hasTime = value ? value.getHours() !== 0 || value.getMinutes() !== 0 : false;
  return (
    <div className="flex gap-2">
      <div className="min-w-0 flex-1">
        <DatePicker
          value={value}
          disabled={disabled}
          onChange={(d) => onChange(d ? combineDateAndTime(d, hasTime ? time : null) : null)}
        />
      </div>
      <div className="w-32">
        <TimePicker
          value={hasTime ? time : null}
          disabled={disabled || !value}
          onChange={(t) => value && onChange(combineDateAndTime(value, t))}
        />
      </div>
    </div>
  );
}
