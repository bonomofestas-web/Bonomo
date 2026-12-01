import { addDays, format, startOfDay } from "date-fns";
import { ptBR } from "date-fns/locale";
import { CalendarCheck, ChevronRight, Link2Off, Plus, Trash2 } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { buildGroups, childrenMap, sortTasks, type Dependency, type Group, type Task } from "../../../lib/tasks-logic";
import { isViolated, planReschedule, type CascadeMode, type Dep, type Move } from "../../../lib/timeline/cascade";
import { usePersistedState } from "../../../lib/use-persisted-state";
import { Button } from "../../../ux-repositorio/button";
import { cn } from "../../../ux-repositorio/cn";
import { AvatarGroup } from "../../../ux-repositorio/display";
import { Input } from "../../../ux-repositorio/input";
import { Select } from "../../../ux-repositorio/select";
import { Tabs } from "../../../ux-repositorio/tabs";
import { StatusCircle } from "../list/cells";
import type { ViewPrefs } from "../list/prefs";
import { ListToolbar } from "../list/toolbar";
import { visibleSet } from "../list/view-filter";
import { useTasksStore } from "../tasks-store";
import { buildRange, DAY_WIDTH, gridBackground, headerCells, spanOf, xOfDate, ZOOM_LABEL, type Zoom } from "./scale";

const ROW_H = 40;
const HEADER_H = 56;
const LEFT_W = 300;
const BAR_H = 26;

type Row =
  | { type: "group"; key: string; group: Group; count: number; collapsed: boolean }
  | { type: "task"; key: string; task: Task; depth: number; hasKids: boolean; expanded: boolean };

type Drag = { kind: "move" | "start" | "end"; id: string; x0: number; delta: number; moved: boolean };
type LinkDrag = { fromId: string; side: "start" | "end"; x: number; y: number };
type Create = { id: string; day0: number; day1: number };

const MODE_LABEL: Record<CascadeMode, string> = {
  push: "Empurrar dependentes",
  shift: "Dependentes acompanham",
  none: "Não mexer nos dependentes",
};

const TL_DEFAULT: { zoom: Zoom } = { zoom: "day" };

/** Mudanças de datas ao arrastar a barra (inteiros de dias; preserva o horário). */
function movesFor(task: Task, kind: Drag["kind"], delta: number): Move[] {
  const s = task.startAt ? new Date(task.startAt) : null;
  const d = task.dueAt ? new Date(task.dueAt) : null;
  const shift = (x: Date) => addDays(x, delta).toISOString();
  if (kind === "move") return [{ id: task.id, startAt: s ? shift(s) : null, dueAt: d ? shift(d) : null }];
  if (kind === "start") {
    const base = s ?? d;
    if (!base) return [];
    let ns = addDays(base, delta);
    if (d && startOfDay(ns) > startOfDay(d)) ns = d;
    return [{ id: task.id, startAt: ns.toISOString(), dueAt: task.dueAt }];
  }
  const base = d ?? s;
  if (!base) return [];
  let nd = addDays(base, delta);
  if (s && startOfDay(nd) < startOfDay(s)) nd = s;
  return [{ id: task.id, startAt: task.startAt, dueAt: nd.toISOString() }];
}

/** Caminho em "cotovelo" da seta Fim → Início. */
function arrowPath(x1: number, y1: number, x2: number, y2: number): string {
  const gap = 12;
  if (x2 >= x1 + gap * 2) {
    const xm = x1 + gap;
    return `M ${x1} ${y1} H ${xm} V ${y2} H ${x2 - 2}`;
  }
  const ym = y1 + (y2 >= y1 ? ROW_H / 2 : -ROW_H / 2);
  return `M ${x1} ${y1} H ${x1 + gap} V ${ym} H ${x2 - gap} V ${y2} H ${x2 - 2}`;
}

export function TimelineView({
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
  const [tl, setTl] = usePersistedState<{ zoom: Zoom }>(`opentask:timeline:${store.list.id}`, TL_DEFAULT);
  const zoom = tl.zoom;
  const dayW = DAY_WIDTH[zoom];

  const scrollRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<Drag | null>(null);
  const [scroll, setScroll] = useState({ top: 0, height: 700 });
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [hoverId, setHoverId] = useState<string | null>(null);
  const [preview, setPreview] = useState<Map<string, { startAt: string | null; dueAt: string | null }>>(new Map());
  const [cascaded, setCascaded] = useState<Set<string>>(new Set());
  const [link, setLink] = useState<LinkDrag | null>(null);
  const [create, setCreate] = useState<Create | null>(null);
  const [selectedDep, setSelectedDep] = useState<{ id: string; x: number; y: number } | null>(null);
  const [newTitle, setNewTitle] = useState("");
  const [today] = useState(() => startOfDay(new Date()));

  const taskMap = useMemo(() => new Map(store.tasks.map((t) => [t.id, t])), [store.tasks]);
  const sched = useMemo(() => new Map(store.tasks.map((t) => [t.id, { id: t.id, startAt: t.startAt, dueAt: t.dueAt, allDay: t.allDay }])), [store.tasks]);
  const depsForPlan: Dep[] = useMemo(() => store.deps.map((d) => ({ predecessorId: d.predecessorId, successorId: d.successorId, lagDays: d.lagDays })), [store.deps]);

  /* ── Escala ── */
  const { origin, days } = useMemo(() => buildRange(store.tasks, today), [store.tasks, today]);
  const canvasW = days * dayW;
  const header = useMemo(() => headerCells(origin, days, zoom, today), [origin, days, zoom, today]);

  /* ── Linhas ── */
  const { rows, rowIndex, shown } = useMemo(() => {
    const visible = visibleSet(store.tasks, prefs, { fields: store.fields, currentUserId, view: "other" });
    const vis = store.tasks.filter((t) => visible.has(t.id));
    const kids = childrenMap(vis);
    const top = sortTasks(vis.filter((t) => !t.parentId), prefs.sortBy, prefs.sortDir);
    const groups = buildGroups(top, prefs.groupBy, { statuses: store.statuses, people: store.people, tags: store.tags });
    const hideEmpty = prefs.groupBy !== "status" && prefs.groupBy !== "none";
    const collapsedSet = new Set(prefs.collapsedGroups);

    const out: Row[] = [];
    const idx = new Map<string, number>();
    const push = (t: Task, depth: number, gk: string) => {
      const subs = kids.get(t.id) ?? [];
      const open = expanded.has(t.id);
      idx.set(t.id, out.length);
      out.push({ type: "task", key: `${gk}:${t.id}`, task: t, depth, hasKids: subs.length > 0, expanded: open });
      if (open) for (const s of subs) push(s, depth + 1, gk);
    };
    for (const g of groups) {
      if (hideEmpty && g.tasks.length === 0) continue;
      const ck = `tl:${prefs.groupBy}:${g.key}`;
      const collapsed = collapsedSet.has(ck);
      if (prefs.groupBy !== "none") out.push({ type: "group", key: `g:${g.key}`, group: g, count: g.tasks.length, collapsed });
      if (collapsed) continue;
      for (const t of g.tasks) push(t, 0, g.key);
    }
    return { rows: out, rowIndex: idx, shown: visible.size };
  }, [store.tasks, store.statuses, store.people, store.tags, store.fields, currentUserId, prefs, expanded]);

  const totalH = rows.length * ROW_H;
  const first = Math.max(0, Math.floor((scroll.top - HEADER_H) / ROW_H) - 6);
  const last = Math.min(rows.length - 1, Math.ceil((scroll.top + scroll.height) / ROW_H) + 6);
  const visibleRows = rows.slice(first, last + 1);

  const eff = useCallback(
    (t: Task): Task => {
      const p = preview.get(t.id);
      return p ? { ...t, startAt: p.startAt, dueAt: p.dueAt } : t;
    },
    [preview],
  );

  /* ── Rolagem ── */
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const update = () => setScroll({ top: el.scrollTop, height: el.clientHeight });
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const scrollToToday = useCallback(
    (smooth = false) => {
      const el = scrollRef.current;
      if (!el) return;
      el.scrollTo({ left: Math.max(0, xOfDate(today, origin, dayW) - 160), behavior: smooth ? "smooth" : "auto" });
    },
    [today, origin, dayW],
  );
  // centraliza em "hoje" ao abrir e ao mudar o zoom
  useEffect(() => {
    scrollToToday(false);
  }, [scrollToToday]);

  /* ── Arrastar barras ── */
  const startDrag = (e: ReactPointerEvent<HTMLElement>, task: Task, kind: Drag["kind"]) => {
    if (!editable || e.button !== 0) return;
    e.stopPropagation();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    dragRef.current = { kind, id: task.id, x0: e.clientX, delta: 0, moved: false };
  };

  const moveDrag = (e: ReactPointerEvent<HTMLElement>) => {
    const d = dragRef.current;
    if (!d) return;
    if (Math.abs(e.clientX - d.x0) > 3) d.moved = true;
    if (!d.moved) return;
    const delta = Math.round((e.clientX - d.x0) / dayW);
    if (delta === d.delta && preview.size) return;
    d.delta = delta;
    const task = taskMap.get(d.id);
    if (!task) return;
    const plan = planReschedule(sched, depsForPlan, movesFor(task, d.kind, delta), store.cascadeMode);
    setPreview(new Map(plan.changes.map((c) => [c.id, { startAt: c.startAt, dueAt: c.dueAt }])));
    setCascaded(new Set(plan.cascaded));
  };

  const endDrag = () => {
    const d = dragRef.current;
    dragRef.current = null;
    setPreview(new Map());
    setCascaded(new Set());
    if (!d) return;
    const task = taskMap.get(d.id);
    if (!d.moved) {
      onOpenTask(d.id);
      return;
    }
    if (task && d.delta !== 0) store.reschedule(movesFor(task, d.kind, d.delta), { announce: true });
  };

  /* ── Criar dependência arrastando ── */
  const canvasPoint = (e: { clientX: number; clientY: number }) => {
    const r = canvasRef.current!.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };

  const startLink = (e: ReactPointerEvent<HTMLElement>, task: Task, side: "start" | "end") => {
    if (!editable) return;
    e.stopPropagation();
    e.preventDefault();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    setLink({ fromId: task.id, side, ...canvasPoint(e) });
  };
  const moveLink = (e: ReactPointerEvent<HTMLElement>) => link && setLink({ ...link, ...canvasPoint(e) });
  const endLink = (e: ReactPointerEvent<HTMLElement>) => {
    const l = link;
    setLink(null);
    if (!l) return;
    const target = document
      .elementsFromPoint(e.clientX, e.clientY)
      .map((el) => (el as HTMLElement).closest?.("[data-bar-id]") as HTMLElement | null)
      .find((el) => el && el.dataset.barId !== l.fromId);
    const toId = target?.dataset.barId;
    if (!toId) return;
    void (l.side === "end" ? store.addDependency(l.fromId, toId) : store.addDependency(toId, l.fromId));
  };

  /* ── Criar datas em tarefa sem datas (arrastar na linha) ── */
  const dayOfEvent = (e: { clientX: number }) => {
    const r = canvasRef.current!.getBoundingClientRect();
    return Math.floor((e.clientX - r.left) / dayW);
  };
  const startCreate = (e: ReactPointerEvent<HTMLElement>, task: Task) => {
    if (!editable || e.button !== 0) return;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    const d = dayOfEvent(e);
    setCreate({ id: task.id, day0: d, day1: d });
  };
  const moveCreate = (e: ReactPointerEvent<HTMLElement>) => create && setCreate({ ...create, day1: dayOfEvent(e) });
  const endCreate = () => {
    const c = create;
    setCreate(null);
    if (!c) return;
    const a = Math.min(c.day0, c.day1);
    const b = Math.max(c.day0, c.day1);
    store.reschedule([{ id: c.id, startAt: addDays(origin, a).toISOString(), dueAt: addDays(origin, b).toISOString() }], { announce: true });
  };

  /* ── Setas ── */
  const barGeom = (t: Task) => {
    const sp = spanOf(eff(t));
    if (!sp) return null;
    const x = xOfDate(sp.start, origin, dayW);
    const w = (xOfDate(sp.end, origin, dayW) - x) + dayW;
    return { x, w, left: x, right: x + w };
  };

  const arrows = useMemo(() => {
    const out: Array<{ dep: Dependency; d: string; violated: boolean; mid: { x: number; y: number } }> = [];
    for (const dep of store.deps) {
      const pi = rowIndex.get(dep.predecessorId);
      const si = rowIndex.get(dep.successorId);
      if (pi === undefined || si === undefined) continue;
      if (Math.max(pi, si) < first || Math.min(pi, si) > last) continue;
      const p = taskMap.get(dep.predecessorId);
      const s = taskMap.get(dep.successorId);
      if (!p || !s) continue;
      const pg = barGeom(p);
      const sg = barGeom(s);
      if (!pg || !sg) continue;
      const y1 = pi * ROW_H + ROW_H / 2;
      const y2 = si * ROW_H + ROW_H / 2;
      const pe = eff(p);
      const se = eff(s);
      out.push({
        dep,
        d: arrowPath(pg.right, y1, sg.left, y2),
        violated: isViolated({ id: p.id, startAt: pe.startAt, dueAt: pe.dueAt, allDay: p.allDay }, { id: s.id, startAt: se.startAt, dueAt: se.dueAt, allDay: s.allDay }, dep.lagDays),
        mid: { x: (pg.right + sg.left) / 2, y: (y1 + y2) / 2 },
      });
    }
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [store.deps, rowIndex, first, last, taskMap, preview, origin, dayW]);

  const linkSource = link ? taskMap.get(link.fromId) : null;
  const linkGeom = linkSource ? barGeom(linkSource) : null;
  const linkRow = link ? rowIndex.get(link.fromId) : undefined;

  /* ── Marcar/desmarcar subtarefas ── */
  const toggleExpand = (id: string) => setExpanded((s) => (s.has(id) ? new Set([...s].filter((x) => x !== id)) : new Set(s).add(id)));

  const scheduledCount = store.tasks.filter((t) => t.startAt || t.dueAt).length;
  const selectedDepObj = selectedDep ? store.deps.find((d) => d.id === selectedDep.id) : null;

  return (
    <div className="relative flex min-h-0 flex-1 flex-col">
      <ListToolbar
        view="timeline"
        prefs={prefs}
        setPrefs={patchPrefs}
        onNewTask={() => document.getElementById("timeline-new-task")?.focus()}
        canEdit={editable}
        shown={shown}
        total={store.tasks.length}
        currentUserId={currentUserId}
      />

      <div className="flex flex-wrap items-center gap-3 border-b border-line bg-surface px-6 py-2">
        <Tabs
          variant="pill"
          value={zoom}
          onChange={(z) => setTl({ zoom: z })}
          tabs={(Object.keys(ZOOM_LABEL) as Zoom[]).map((z) => ({ id: z, label: ZOOM_LABEL[z] }))}
        />
        <Button size="sm" leftIcon={<CalendarCheck size={14} />} onClick={() => scrollToToday(true)}>
          Hoje
        </Button>
        <Select
          value={store.cascadeMode}
          onChange={(v) => v && store.setCascadeMode(v as CascadeMode)}
          options={(Object.keys(MODE_LABEL) as CascadeMode[]).map((m) => ({ value: m, label: MODE_LABEL[m] }))}
          ariaLabel="Comportamento das tarefas dependentes"
          minWidth={250}
          trigger={
            <button
              type="button"
              aria-label="Comportamento das tarefas dependentes"
              className="inline-flex h-7 items-center gap-1.5 rounded-ui border border-line bg-surface px-2.5 text-[13px] font-medium text-ink-2 hover:bg-surface-2"
            >
              <Link2Off size={13} />
              {MODE_LABEL[store.cascadeMode]}
            </button>
          }
        />
        <span className="ml-auto hidden text-xs text-ink-3 lg:block">Arraste a barra para mover · as pontas para ajustar · o círculo para criar uma dependência</span>
      </div>

      {rows.length === 0 ? (
        <p className="flex-1 border-b border-line bg-surface px-6 py-3 text-sm text-ink-3" role="status">Nada para mostrar na linha do tempo. Crie tarefas na visão Lista ou limpe os filtros.</p>
      ) : (
        <div ref={scrollRef} data-testid="timeline" onScroll={(e) => setScroll({ top: e.currentTarget.scrollTop, height: e.currentTarget.clientHeight })} className="relative min-h-0 flex-1 overflow-auto bg-surface">
          <div style={{ display: "grid", gridTemplateColumns: `${LEFT_W}px ${canvasW}px`, gridTemplateRows: `${HEADER_H}px ${totalH + ROW_H * 2}px`, width: LEFT_W + canvasW }}>
            {/* canto */}
            <div className="sticky top-0 left-0 z-30 flex items-end border-r border-b border-line bg-surface px-4 pb-2 text-[11px] font-semibold tracking-wide text-ink-3 uppercase">
              Tarefa
            </div>

            {/* cabeçalho de datas */}
            <div className="sticky top-0 z-20 border-b border-line bg-surface" style={{ height: HEADER_H }}>
              <div className="relative h-7 border-b border-line/70">
                {header.top.map((c) => (
                  <div key={c.key} className="absolute top-0 flex h-7 items-center border-l border-line/70 px-2 text-xs font-semibold text-ink-2" style={{ left: c.x, width: c.w }}>
                    <span className="sticky left-[316px] truncate">{c.label}</span>
                  </div>
                ))}
              </div>
              <div className="relative h-7">
                {header.bottom.map((c) => (
                  <div
                    key={c.key}
                    className={cn("absolute top-0 grid h-7 place-items-center text-[11px] text-ink-3", zoom === "day" && "border-l border-line/50", c.weekend && "bg-surface-2/70")}
                    style={{ left: c.x, width: c.w }}
                  >
                    {c.today ? <span className="grid size-5 place-items-center rounded-full bg-accent font-extrabold text-white">{c.label}</span> : c.label}
                  </div>
                ))}
              </div>
            </div>

            {/* lista de tarefas (fixa à esquerda) */}
            <div className="sticky left-0 z-10 border-r border-line bg-surface" style={{ height: totalH + ROW_H * 2 }}>
              {visibleRows.map((r, i) => {
                const top = (first + i) * ROW_H;
                if (r.type === "group") {
                  const ck = `tl:${prefs.groupBy}:${r.group.key}`;
                  return (
                    <button
                      key={r.key}
                      type="button"
                      onClick={() => patchPrefs({ collapsedGroups: r.collapsed ? prefs.collapsedGroups.filter((k) => k !== ck) : [...prefs.collapsedGroups, ck] })}
                      aria-expanded={!r.collapsed}
                      aria-label={`${r.collapsed ? "Expandir" : "Recolher"} grupo ${r.group.label}`}
                      className="absolute flex w-full items-center gap-2 border-b border-line bg-surface-2/70 px-3 text-left text-sm font-semibold"
                      style={{ top, height: ROW_H }}
                    >
                      <ChevronRight size={14} className={cn("text-ink-3 transition-transform", !r.collapsed && "rotate-90")} />
                      {r.group.color && <span className="size-2.5 rounded-full" style={{ backgroundColor: r.group.color }} />}
                      <span className="truncate">{r.group.label}</span>
                      <span className="text-xs font-normal text-ink-3">{r.count}</span>
                    </button>
                  );
                }
                const t = eff(r.task);
                const st = store.statuses.find((s) => s.id === t.statusId);
                const done = !!t.completedAt || st?.category === "done";
                const sp = spanOf(t);
                return (
                  <div
                    key={r.key}
                    data-testid="timeline-row"
                    onMouseEnter={() => setHoverId(t.id)}
                    onMouseLeave={() => setHoverId(null)}
                    className={cn("absolute flex w-full items-center gap-1.5 border-b border-line/70 pr-3", hoverId === t.id && "bg-surface-2/70")}
                    style={{ top, height: ROW_H, paddingLeft: 10 + r.depth * 18 }}
                  >
                    {r.hasKids ? (
                      <button type="button" onClick={() => toggleExpand(t.id)} aria-label={r.expanded ? "Recolher subtarefas" : "Mostrar subtarefas"} aria-expanded={r.expanded} className="grid size-5 place-items-center rounded text-ink-3 hover:bg-surface-3">
                        <ChevronRight size={13} className={cn("transition-transform", r.expanded && "rotate-90")} />
                      </button>
                    ) : (
                      <span className="size-5" />
                    )}
                    <StatusCircle
                      done={done}
                      color={st?.color ?? "#64748B"}
                      label={t.title}
                      disabled={!editable}
                      onToggle={() => {
                        const sorted = [...store.statuses].sort((a, b) => a.position - b.position);
                        const target = done ? sorted.find((s) => s.category === "todo") : sorted.find((s) => s.category === "done");
                        if (target) store.update(t.id, { statusId: target.id });
                      }}
                    />
                    <button type="button" onClick={() => onOpenTask(t.id)} title={t.title} className={cn("min-w-0 flex-1 truncate text-left text-sm hover:text-accent", done && "text-ink-3 line-through")}>
                      {t.title}
                    </button>
                    <span className="shrink-0 text-[11px] text-ink-3">
                      {sp ? (sp.start.getTime() === sp.end.getTime() ? format(sp.start, "d MMM", { locale: ptBR }) : `${format(sp.start, "d MMM", { locale: ptBR })} → ${format(sp.end, "d MMM", { locale: ptBR })}`) : "sem datas"}
                    </span>
                  </div>
                );
              })}
              {editable && (
                <div className="absolute flex w-full items-center gap-2 border-b border-line/70 px-3" style={{ top: totalH, height: ROW_H }}>
                  <Plus size={14} className="text-ink-3" />
                  <input
                    id="timeline-new-task"
                    value={newTitle}
                    aria-label="Nova tarefa na linha do tempo"
                    placeholder="Adicionar tarefa…"
                    maxLength={300}
                    onChange={(e) => setNewTitle(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && newTitle.trim()) {
                        store.create({ title: newTitle });
                        setNewTitle("");
                      }
                    }}
                    className="h-7 min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-ink-3"
                  />
                </div>
              )}
            </div>

            {/* área das barras */}
            <div
              ref={canvasRef}
              data-testid="timeline-canvas"
              className="relative"
              style={{ height: totalH + ROW_H * 2, backgroundImage: gridBackground(dayW, zoom, ROW_H), backgroundSize: undefined }}
              onPointerDown={() => setSelectedDep(null)}
            >
              {/* linha de hoje */}
              <div className="pointer-events-none absolute top-0 z-10 w-0.5 bg-accent/70" style={{ left: xOfDate(today, origin, dayW) + dayW / 2 - 1, height: "100%" }} aria-hidden />

              {/* setas */}
              <svg className="absolute left-0" style={{ top: first * ROW_H, width: canvasW, height: (last - first + 2) * ROW_H, overflow: "visible" }} aria-label="Dependências">
                <defs>
                  <marker id="arrow" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto">
                    <path d="M0,0 L8,4 L0,8 z" fill="context-stroke" />
                  </marker>
                </defs>
                <g transform={`translate(0, ${-first * ROW_H})`}>
                  {arrows.map((a) => (
                    <g key={a.dep.id} data-testid="dependency" data-dep-id={a.dep.id}>
                      <path d={a.d} fill="none" stroke="transparent" strokeWidth={12} className="cursor-pointer" onPointerDown={(e) => e.stopPropagation()} onClick={() => setSelectedDep({ id: a.dep.id, x: a.mid.x, y: a.mid.y })} />
                      <path
                        d={a.d}
                        fill="none"
                        stroke={a.violated ? "var(--ot-danger)" : selectedDep?.id === a.dep.id ? "var(--ot-accent)" : "#94A3B8"}
                        strokeWidth={selectedDep?.id === a.dep.id ? 2.5 : 1.6}
                        markerEnd="url(#arrow)"
                        className="pointer-events-none"
                      />
                    </g>
                  ))}
                  {link && linkGeom && linkRow !== undefined && (
                    <path
                      d={`M ${link.side === "end" ? linkGeom.right : linkGeom.left} ${linkRow * ROW_H + ROW_H / 2} L ${link.x} ${link.y}`}
                      stroke="var(--ot-accent)"
                      strokeWidth={2}
                      strokeDasharray="5 4"
                      fill="none"
                      className="pointer-events-none"
                    />
                  )}
                </g>
              </svg>

              {/* barras */}
              {visibleRows.map((r, i) => {
                if (r.type !== "task") return null;
                const top = (first + i) * ROW_H;
                const real = r.task;
                const t = eff(real);
                const g = barGeom(real);
                const st = store.statuses.find((s) => s.id === t.statusId);
                const color = st?.color ?? "#64748B";
                const done = !!t.completedAt || st?.category === "done";
                const people = store.people.filter((p) => t.assigneeIds.includes(p.id));

                if (!g) {
                  // linha sem datas: arrastar para criar
                  const ghost = create && create.id === t.id ? { a: Math.min(create.day0, create.day1), b: Math.max(create.day0, create.day1) } : null;
                  return (
                    <div
                      key={r.key}
                      data-testid="timeline-empty-row"
                      className={cn("group/empty absolute left-0 w-full", editable && "cursor-crosshair")}
                      style={{ top, height: ROW_H }}
                      onMouseEnter={() => setHoverId(t.id)}
                      onMouseLeave={() => setHoverId(null)}
                      onPointerDown={(e) => {
                        e.stopPropagation();
                        startCreate(e, real);
                      }}
                      onPointerMove={moveCreate}
                      onPointerUp={endCreate}
                    >
                      {ghost ? (
                        <div className="absolute rounded-md bg-accent/25 ring-1 ring-accent" style={{ left: ghost.a * dayW, width: (ghost.b - ghost.a + 1) * dayW, top: 7, height: BAR_H }} />
                      ) : (
                        editable && <span className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-xs text-ink-3 opacity-0 group-hover/empty:opacity-100">Arraste aqui para definir as datas</span>
                      )}
                    </div>
                  );
                }

                const isCascaded = cascaded.has(t.id);
                const isDragging = dragRef.current?.id === t.id;
                const small = g.w < 96;
                return (
                  <div
                    key={r.key}
                    data-bar-id={t.id}
                    data-testid="timeline-bar"
                    data-title={t.title}
                    data-start={t.startAt ?? ""}
                    data-due={t.dueAt ?? ""}
                    onMouseEnter={() => setHoverId(t.id)}
                    onMouseLeave={() => setHoverId(null)}
                    className={cn(
                      "group/bar absolute flex items-center rounded-md border border-l-[3px] text-xs select-none",
                      editable ? "cursor-grab active:cursor-grabbing" : "cursor-pointer",
                      done && "opacity-55",
                      isCascaded && "ring-2 ring-accent/60",
                      isDragging && "shadow-pop",
                    )}
                    style={{ left: g.x, width: Math.max(g.w, 10), top: top + (ROW_H - BAR_H) / 2, height: BAR_H, backgroundColor: `${color}26`, borderColor: color, borderLeftColor: color, zIndex: isDragging ? 15 : 5 }}
                    onPointerDown={(e) => startDrag(e, real, "move")}
                    onPointerMove={moveDrag}
                    onPointerUp={endDrag}
                    onPointerCancel={endDrag}
                  >
                    {editable && (
                      <>
                        <span data-handle="start" className="absolute inset-y-0 -left-0.5 z-10 w-2 cursor-ew-resize" onPointerDown={(e) => startDrag(e, real, "start")} onPointerMove={moveDrag} onPointerUp={endDrag} />
                        <span data-handle="end" className="absolute inset-y-0 -right-0.5 z-10 w-2 cursor-ew-resize" onPointerDown={(e) => startDrag(e, real, "end")} onPointerMove={moveDrag} onPointerUp={endDrag} />
                        <span
                          aria-label={`Criar dependência a partir do início de ${t.title}`}
                          data-link="start"
                          className="absolute top-1/2 -left-4 z-20 size-3 -translate-y-1/2 cursor-crosshair rounded-full border-2 bg-surface opacity-0 group-hover/bar:opacity-100"
                          style={{ borderColor: color }}
                          onPointerDown={(e) => startLink(e, real, "start")}
                          onPointerMove={moveLink}
                          onPointerUp={endLink}
                        />
                        <span
                          aria-label={`Criar dependência a partir do fim de ${t.title}`}
                          data-link="end"
                          className="absolute top-1/2 -right-4 z-20 size-3 -translate-y-1/2 cursor-crosshair rounded-full border-2 bg-surface opacity-0 group-hover/bar:opacity-100"
                          style={{ borderColor: color }}
                          onPointerDown={(e) => startLink(e, real, "end")}
                          onPointerMove={moveLink}
                          onPointerUp={endLink}
                        />
                      </>
                    )}
                    {!small && <span className={cn("min-w-0 flex-1 truncate px-2 font-medium", done && "line-through")}>{t.title}</span>}
                    {!small && people.length > 0 && g.w > 150 && <span className="mr-1"><AvatarGroup people={people} max={2} size="xs" /></span>}
                    {small && <span className="pointer-events-none absolute left-full ml-2 whitespace-nowrap font-medium text-ink-2">{t.title}</span>}
                  </div>
                );
              })}

              {/* mini-barra da dependência selecionada */}
              {selectedDep && selectedDepObj && editable && (
                <div
                  className="absolute z-30 flex items-center gap-2 rounded-xl border border-line bg-surface px-2.5 py-1.5 text-xs shadow-pop animate-pop"
                  style={{ left: selectedDep.x, top: selectedDep.y + 10 }}
                  onPointerDown={(e) => e.stopPropagation()}
                >
                  <label className="flex items-center gap-1.5 font-medium text-ink-2">
                    Atraso
                    <span className="w-16">
                      <Input
                        size="sm"
                        type="number"
                        aria-label="Atraso da dependência em dias"
                        defaultValue={selectedDepObj.lagDays}
                        min={-365}
                        max={365}
                        onBlur={(e) => {
                          const v = Number(e.target.value);
                          if (Number.isInteger(v)) store.setDependencyLag(selectedDepObj.id, v);
                        }}
                        onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
                      />
                    </span>
                    dias
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      store.removeDependency(selectedDepObj.id);
                      setSelectedDep(null);
                    }}
                    className="inline-flex h-7 items-center gap-1 rounded-md px-2 font-medium text-danger hover:bg-danger-soft"
                  >
                    <Trash2 size={12} /> Remover
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {scheduledCount === 0 && store.tasks.length > 0 && (
        <p className="border-t border-line bg-surface px-6 py-2 text-xs text-ink-3" role="status">
          Nenhuma tarefa tem datas ainda. Arraste na linha de uma tarefa para definir início e prazo.
        </p>
      )}
    </div>
  );
}
