import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragStartEvent,
} from "@dnd-kit/core";
import { addDays, addMinutes, addMonths, differenceInCalendarDays, differenceInMinutes, format, startOfDay } from "date-fns";
import { ptBR } from "date-fns/locale";
import { ChevronLeft, ChevronRight, PanelRight } from "lucide-react";
import { useEffect, useId, useMemo, useState } from "react";
import { type Task } from "../../../lib/tasks-logic";
import { usePersistedState } from "../../../lib/use-persisted-state";
import { Button, IconButton } from "../../../ux-repositorio/button";
import { Tabs } from "../../../ux-repositorio/tabs";
import type { ViewPrefs } from "../list/prefs";
import { ListToolbar } from "../list/toolbar";
import { visibleSet } from "../list/view-filter";
import { useTasksStore } from "../tasks-store";
import { CardDisplayProvider, cardFieldsOf } from "../card-props";
import { AgendaView } from "./agenda-view";
import { UnscheduledPanel, useStatusColor, type DragData } from "./cal-parts";
import { relocate, snapMinutes, taskEvent, weekDays, type CalEvent } from "./cal-utils";
import { MonthView } from "./month-view";
import { HOUR_H, TimeGrid } from "./time-grid";

type Mode = "month" | "week" | "day" | "agenda";
const MODES: Array<{ id: Mode; label: string }> = [
  { id: "month", label: "Mês" },
  { id: "week", label: "Semana" },
  { id: "day", label: "Dia" },
  { id: "agenda", label: "Agenda" },
];
const CAL_DEFAULT: { mode: Mode; sidebar: boolean } = { mode: "month", sidebar: true };
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

function parseDayKey(key: string) {
  const [y, m, d] = key.split("-").map(Number);
  return new Date(y, m - 1, d);
}

function DragPreview({ task }: { task: Task }) {
  const { color } = useStatusColor(task);
  return (
    <div className="max-w-60 truncate rounded-md border-l-[3px] bg-surface px-2 py-1 text-xs font-medium shadow-pop" style={{ borderLeftColor: color }}>
      {task.title}
    </div>
  );
}

export function CalendarView({
  editable,
  currentUserId,
  onOpenTask,
  prefs,
  patchPrefs,
}: {
  editable: boolean;
  currentUserId: string;
  onOpenTask: (id: string) => void;
  prefs: ViewPrefs;
  patchPrefs: (p: Partial<ViewPrefs>) => void;
}) {
  const store = useTasksStore();
  const dndId = useId();
  const [cal, setCal] = usePersistedState<{ mode: Mode; sidebar: boolean }>(`opentask:calendar:${store.list.id}`, CAL_DEFAULT);
  const [cursor, setCursor] = useState(() => startOfDay(new Date()));
  const [now, setNow] = useState(() => new Date());
  const [draftDay, setDraftDay] = useState<string | null>(null);
  const [draftTime, setDraftTime] = useState<{ day: string; minutes: number } | null>(null);
  const [active, setActive] = useState<Task | null>(null);

  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 60_000);
    return () => clearInterval(t);
  }, []);

  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }), useSensor(KeyboardSensor));
  // F5: o modo também fica salvo na visão (antes só no navegador)
  const mode: Mode = prefs.calendarMode ?? cal.mode;
  const setMode = (m: Mode) => {
    setCal({ mode: m });
    patchPrefs({ calendarMode: m });
  };
  const cardFields = useMemo(() => cardFieldsOf(prefs, "calendar"), [prefs]);

  /* ── Dados ── */
  const { items, noDate, shown } = useMemo(() => {
    const visible = visibleSet(store.tasks, prefs, { fields: store.fields, currentUserId, view: "other" });
    const list: Array<{ task: Task; ev: CalEvent }> = [];
    const none: Task[] = [];
    for (const t of store.tasks) {
      if (!visible.has(t.id)) continue;
      const ev = taskEvent(t);
      if (ev) list.push({ task: t, ev });
      else if (!t.parentId && !t.completedAt) none.push(t);
    }
    return { items: list, noDate: none, shown: visible.size };
  }, [store.tasks, store.fields, currentUserId, prefs]);

  const days = useMemo(() => (mode === "week" ? weekDays(cursor) : [cursor]), [mode, cursor]);

  /* ── Navegação ── */
  const step = (dir: 1 | -1) => setCursor((c) => (mode === "month" ? addMonths(c, dir) : mode === "week" ? addDays(c, 7 * dir) : addDays(c, dir)));
  const title =
    mode === "month"
      ? cap(format(cursor, "MMMM 'de' yyyy", { locale: ptBR }))
      : mode === "week"
        ? `${format(days[0], "d MMM", { locale: ptBR })} – ${format(days[6], "d MMM yyyy", { locale: ptBR })}`
        : mode === "day"
          ? cap(format(cursor, "EEEE, d 'de' MMMM 'de' yyyy", { locale: ptBR }))
          : "Agenda";

  /* ── Criar ── */
  function createOnDay(day: Date, titleText: string) {
    store.create({ title: titleText, allDay: true, dueAt: startOfDay(day).toISOString() });
    setDraftDay(null);
  }
  function createAtTime(day: Date, minutes: number, titleText: string) {
    const start = addMinutes(startOfDay(day), minutes);
    store.create({ title: titleText, allDay: false, startAt: start.toISOString(), dueAt: addMinutes(start, 60).toISOString() });
    setDraftTime(null);
  }
  function newTask() {
    if (mode === "week" || mode === "day") setDraftTime({ day: format(mode === "day" ? cursor : new Date(), "yyyy-MM-dd"), minutes: 9 * 60 });
    else {
      if (mode === "agenda") setMode("month");
      setDraftDay(format(new Date(), "yyyy-MM-dd"));
    }
  }

  /* ── Arrastar e soltar ── */
  function onDragStart(e: DragStartEvent) {
    const data = e.active.data.current as DragData | undefined;
    setActive(data ? (store.taskById(data.taskId) ?? null) : null);
  }

  function onDragEnd(e: DragEndEvent) {
    setActive(null);
    const data = e.active.data.current as DragData | undefined;
    const task = data ? store.taskById(data.taskId) : undefined;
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
    const day = parseDayKey(dayKey);
    const zone = zoneEl.dataset.calZone;
    const ev = taskEvent(task);

    if (zone === "time") {
      const rect = zoneEl.getBoundingClientRect();
      const minutes = Math.max(0, Math.min(23 * 60 + 45, snapMinutes(((translated.top - rect.top) / HOUR_H) * 60)));
      if (ev && !ev.allDay && data.kind === "timed") {
        const r = relocate(ev, { day, minutes });
        if (r.startAt !== task.startAt || r.dueAt !== task.dueAt) store.reschedule([{ id: task.id, ...r }], { announce: true });
        return;
      }
      const dur = ev && !ev.allDay ? differenceInMinutes(ev.end, ev.start) : task.estimateMinutes && task.estimateMinutes >= 15 ? task.estimateMinutes : 60;
      const start = addMinutes(startOfDay(day), minutes);
      store.update(task.id, { allDay: false, startAt: start.toISOString(), dueAt: addMinutes(start, dur).toISOString() });
      return;
    }

    // zonas de dia (mês ou faixa "dia inteiro")
    if (!ev || data.kind === "unscheduled") {
      if (task.allDay) store.update(task.id, { dueAt: startOfDay(day).toISOString() });
      else store.update(task.id, { allDay: true, startAt: startOfDay(day).toISOString(), dueAt: startOfDay(day).toISOString() });
      return;
    }
    if (!ev.allDay) {
      if (zone === "allday") {
        store.update(task.id, { allDay: true, startAt: startOfDay(day).toISOString(), dueAt: startOfDay(day).toISOString() });
      } else {
        const r = relocate(ev, { day });
        if (r.startAt !== task.startAt || r.dueAt !== task.dueAt) store.reschedule([{ id: task.id, ...r }], { announce: true });
      }
      return;
    }
    const delta = differenceInCalendarDays(day, data.day ? parseDayKey(data.day) : ev.start);
    if (delta === 0) return;
    const shift = (iso: string | null) => (iso ? addDays(new Date(iso), delta).toISOString() : null);
    store.reschedule([{ id: task.id, startAt: shift(task.startAt), dueAt: shift(task.dueAt) }], { announce: true });
  }

  const showSidebar = cal.sidebar && mode !== "agenda";

  return (
    <div className="relative flex min-h-0 flex-1 flex-col">
      <ListToolbar view="calendar" prefs={prefs} setPrefs={patchPrefs} onNewTask={newTask} canEdit={editable} shown={shown} total={store.tasks.length} currentUserId={currentUserId} />

      <div className="flex flex-wrap items-center gap-3 border-b border-line bg-surface px-6 py-2">
        {mode !== "agenda" && (
          <div className="flex items-center gap-1">
            <IconButton label="Anterior" onClick={() => step(-1)}>
              <ChevronLeft size={16} />
            </IconButton>
            <Button size="sm" onClick={() => setCursor(startOfDay(new Date()))}>
              Hoje
            </Button>
            <IconButton label="Próximo" onClick={() => step(1)}>
              <ChevronRight size={16} />
            </IconButton>
          </div>
        )}
        <h2 className="text-base font-semibold" aria-live="polite" data-testid="cal-title">
          {title}
        </h2>
        <div className="ml-auto flex items-center gap-2">
          <Tabs variant="pill" value={mode} onChange={(m) => setMode(m)} tabs={MODES} />
          {mode !== "agenda" && (
            <IconButton label={cal.sidebar ? "Ocultar tarefas sem data" : `Mostrar tarefas sem data (${noDate.length})`} variant={cal.sidebar ? "subtle" : "ghost"} onClick={() => setCal({ sidebar: !cal.sidebar })}>
              <PanelRight size={16} />
            </IconButton>
          )}
        </div>
      </div>

      <CardDisplayProvider fields={cardFields} colorBy={prefs.colorBy}>
      <DndContext id={dndId} autoScroll={false} sensors={sensors} onDragStart={onDragStart} onDragEnd={onDragEnd} onDragCancel={() => setActive(null)}>
        <div className="flex min-h-0 flex-1">
          {mode === "month" && (
            <MonthView cursor={cursor} items={items} editable={editable} draftDay={draftDay} onDraft={setDraftDay} onCreate={createOnDay} onOpen={onOpenTask} />
          )}
          {(mode === "week" || mode === "day") && (
            <TimeGrid days={days} items={items} now={now} editable={editable} draft={draftTime} onDraft={setDraftTime} onCreate={createAtTime} onOpen={onOpenTask} />
          )}
          {mode === "agenda" && <AgendaView items={items} noDate={noDate} now={now} onOpen={onOpenTask} editable={editable} />}
          {showSidebar && <UnscheduledPanel tasks={noDate} editable={editable} onOpen={onOpenTask} />}
        </div>
        <DragOverlay dropAnimation={null}>{active ? <DragPreview task={active} /> : null}</DragOverlay>
      </DndContext>
      </CardDisplayProvider>
    </div>
  );
}
