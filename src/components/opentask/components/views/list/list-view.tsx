import { ChevronRight, Plus, SearchX } from "lucide-react";
import { useMemo, useRef, useState, type ClipboardEvent as ReactClipboardEvent } from "react";
import {
  buildGroups,
  childrenMap,
  sortTasks,
  subtaskProgress,
  type Group,
  type Priority,
  type Task,
} from "../../../lib/tasks-logic";
import { Button } from "../../../ux-repositorio/button";
import { cn } from "../../../ux-repositorio/cn";
import { EmptyState } from "../../../ux-repositorio/display";
import { useHotkey } from "../../../ux-repositorio/hotkeys";
import { ConfirmDialog } from "../../../ux-repositorio/modal";
import { VirtualList } from "../../../ux-repositorio/virtual-list";
import { useTasksStore, type NewTask } from "../tasks-store";
import { FieldManagerDialog } from "../../task/field-manager";
import { BulkBar } from "./bulk-bar";
import { CalcFooter } from "./calc-footer";
import { emptyNode } from "../../../lib/filter-tree";
import { COLUMN_ORDER, DEFAULT_PREFS, type ColumnId, type ViewPrefs } from "./prefs";
import { visibleSet } from "./view-filter";
import { ColumnLabel, gridTemplate, ListHeaderRow, ROW_HEIGHT, TaskRow, useColumnLabel } from "./task-row";
import { ListToolbar } from "./toolbar";

type Row =
  | { type: "group"; key: string; group: Group; count: number; collapsed: boolean }
  | { type: "task"; key: string; task: Task; depth: number; hasKids: boolean; expanded: boolean; progress: [number, number]; group: Group; parentTitle?: string | null }
  | { type: "add"; key: string; group: Group; parentId: string | null; depth: number };

/* ───────────── Linha "adicionar tarefa" ───────────── */
function AddRow({
  placeholder,
  depth,
  focus,
  onCreate,
  onBlurFocus,
  placeholderHint,
}: {
  placeholder: string;
  depth: number;
  focus: boolean;
  onCreate: (title: string) => void;
  onBlurFocus: () => void;
  placeholderHint?: string;
}) {
  const [value, setValue] = useState("");
  // F5: colar várias linhas cria uma tarefa por linha
  const onPaste = (e: ReactClipboardEvent<HTMLInputElement>) => {
    const text = e.clipboardData.getData("text");
    const lines = text.split(/\r?\n/).map((x) => x.trim()).filter(Boolean);
    if (lines.length < 2) return;
    e.preventDefault();
    for (const l of lines) onCreate(l.slice(0, 300));
    setValue("");
  };
  const ref = useRef<HTMLInputElement>(null);
  const mountedAt = useRef(0);

  // Quando a linha é "pedida" (tecla C / botão), recebe o foco assim que aparece.
  const setRef = (el: HTMLInputElement | null) => {
    ref.current = el;
    if (el && mountedAt.current === 0) mountedAt.current = Date.now();
    if (el && focus) el.focus();
  };

  return (
    <div className="flex items-center border-b border-line/70 bg-surface px-6" style={{ height: ROW_HEIGHT }}>
      <span className="size-7 shrink-0" />
      <div className="flex min-w-0 flex-1 items-center gap-2" style={{ paddingLeft: depth * 22 }}>
        <Plus size={14} className="ml-1 shrink-0 text-ink-3" />
        <input
          ref={setRef}
          value={value}
          aria-label={placeholder}
          placeholder={placeholder}
          title={placeholderHint}
          maxLength={300}
          onChange={(e) => setValue(e.target.value)}
          onPaste={onPaste}
          onBlur={() => {
            // Ao fechar o menu "Adicionar subtarefa", o foco volta ao botão por um instante:
            // nesse período inicial, devolve o foco em vez de fechar a linha.
            if (focus && Date.now() - mountedAt.current < 500) {
              requestAnimationFrame(() => ref.current?.focus());
              return;
            }
            onBlurFocus();
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter" && value.trim()) {
              onCreate(value);
              setValue("");
            }
            if (e.key === "Escape") {
              setValue("");
              e.currentTarget.blur();
            }
          }}
          className="h-7 min-w-0 flex-1 rounded bg-transparent px-1 text-sm outline-none placeholder:text-ink-3 focus:placeholder:text-ink-3/60"
        />
      </div>
    </div>
  );
}

/* ───────────── Cabeçalho de grupo ───────────── */
function GroupHeader({ row, cols, onToggle, onAdd, editable, onReorder, onHide }: { row: Extract<Row, { type: "group" }>; cols: ColumnId[]; onToggle: () => void; onAdd: () => void; editable: boolean; onReorder: (next: ColumnId[]) => void; onHide: (c: ColumnId) => void }) {
  const colLabel = useColumnLabel();
  const color = row.group.color;
  return (
    <div
      role="row"
      className="group/header grid items-center bg-surface px-6 pt-2"
      style={{ gridTemplateColumns: gridTemplate(cols), height: 38, minWidth: 560 + cols.length * 110 }}
    >
      <span />
      <div className="flex min-w-0 items-center gap-1.5">
        <button
          type="button"
          onClick={onToggle}
          aria-expanded={!row.collapsed}
          aria-label={`${row.collapsed ? "Expandir" : "Recolher"} grupo ${row.group.label}`}
          className="flex min-w-0 items-center gap-1.5 rounded-md py-0.5 pr-1 hover:bg-surface-2"
        >
          <ChevronRight size={13} className={cn("shrink-0 text-ink-3 transition-transform", !row.collapsed && "rotate-90")} />
          <span
            className={cn("max-w-[260px] truncate rounded px-2 py-0.5 text-[11px] font-bold tracking-wide uppercase", !color && "bg-surface-3 text-ink-2")}
            style={color ? { backgroundColor: `color-mix(in srgb, ${color} 16%, transparent)`, color: `color-mix(in srgb, ${color} 78%, var(--adm-text-title))` } : undefined}
          >
            {row.group.label}
          </span>
        </button>
        <span className="text-xs text-ink-3">{row.count}</span>
        {editable && (
          <button
            type="button"
            aria-label={`Adicionar tarefa em ${row.group.label}`}
            onClick={onAdd}
            className="grid size-5 place-items-center rounded text-ink-3 opacity-0 group-hover/header:opacity-100 hover:bg-surface-3 focus-visible:opacity-100"
          >
            <Plus size={13} />
          </button>
        )}
      </div>
      {cols.map((c) => (
        <ColumnLabel key={c} col={c} cols={cols} label={colLabel(c)} onReorder={editable ? onReorder : undefined} onHide={editable ? onHide : undefined} className="text-[11px] font-medium text-ink-3" />
      ))}
      <span />
    </div>
  );
}

/* ───────────── Visão em lista ───────────── */
export function ListView({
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

  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [renaming, setRenaming] = useState<string | null>(null);
  const [addingSub, setAddingSub] = useState<string | null>(null);
  const [addFocus, setAddFocus] = useState<string | null>(null);
  const [toDelete, setToDelete] = useState<string[] | null>(null);
  const [newField, setNewField] = useState(false);
  const lastSelected = useRef<string | null>(null);

  const { groupBy, sortBy, sortDir } = prefs;
  const collapsedSet = useMemo(() => new Set(prefs.collapsedGroups), [prefs.collapsedGroups]);
  const statusCategory = (id: string) => store.statuses.find((s) => s.id === id)?.category;

  /* ── Linhas ── */
  const { rows, orderedTaskIds, shown } = useMemo(() => {
    const mode = prefs.subtasks ?? "collapsed";
    const visible = visibleSet(store.tasks, prefs, { fields: store.fields, currentUserId, view: "list" }, mode === "separate");
    const visibleTasks = store.tasks.filter((t) => visible.has(t.id));
    const kids = childrenMap(visibleTasks);
    const allKids = childrenMap(store.tasks);
    const byId = new Map(store.tasks.map((t) => [t.id, t]));
    const top = sortTasks(mode === "separate" ? visibleTasks : visibleTasks.filter((t) => !t.parentId), sortBy, sortDir);
    const effGroupBy = store.tasks.length === 0 ? "none" : groupBy;
    const groups = buildGroups(top, effGroupBy, { statuses: store.statuses, people: store.people, tags: store.tags, fields: store.fields }, prefs.groupDir ?? "asc");
    const hideEmpty = effGroupBy !== "none" && !prefs.showEmptyGroups;

    const out: Row[] = [];
    const ids: string[] = [];

    const pushTask = (t: Task, depth: number, group: Group) => {
      const subs = mode === "separate" ? [] : (kids.get(t.id) ?? []);
      // padrão do modo: recolhidas ou expandidas; clicar na seta inverte só aquela tarefa
      const isOpen = (mode === "expanded") !== expanded.has(t.id) || addingSub === t.id;
      const parentTitle = mode === "separate" && prefs.showParentNames !== false && t.parentId ? (byId.get(t.parentId)?.title ?? null) : null;
      out.push({ type: "task", key: `${group.key}:${t.id}`, task: t, depth, hasKids: subs.length > 0, expanded: isOpen, progress: subtaskProgress(t.id, allKids), group, parentTitle });
      ids.push(t.id);
      if (isOpen) {
        for (const s of subs) pushTask(s, depth + 1, group);
        // F5: tarefa aberta sempre oferece "Adicionar subtarefa…" logo abaixo
        // (no modo "expandidas" só aparece ao pedir pelo "+", para não dobrar a lista)
        const userOpened = mode !== "expanded" && expanded.has(t.id);
        if (editable && mode !== "separate" && (addingSub === t.id || userOpened)) out.push({ type: "add", key: `sub:${t.id}`, group, parentId: t.id, depth: depth + 1 });
      }
    };

    for (const g of groups) {
      if (hideEmpty && g.tasks.length === 0) continue;
      const collapsed = collapsedSet.has(`${groupBy}:${g.key}`);
      if (effGroupBy !== "none") out.push({ type: "group", key: `g:${g.key}`, group: g, count: g.tasks.length, collapsed });
      if (collapsed) continue;
      for (const t of g.tasks) pushTask(t, 0, g);
      out.push({ type: "add", key: `add:${g.key}`, group: g, parentId: null, depth: 0 });
    }
    return { rows: out, orderedTaskIds: ids, shown: visible.size };
  }, [store.tasks, store.statuses, store.people, store.tags, store.fields, prefs, currentUserId, sortBy, sortDir, groupBy, collapsedSet, expanded, addingSub, editable]);

  /* ── Ações ── */
  function createInGroup(group: Group, title: string, parentId: string | null) {
    const base: NewTask = { title, parentId };
    if (!parentId) {
      if (groupBy === "status" && group.statusId) base.statusId = group.statusId;
      if (groupBy === "priority") base.priority = group.key as Priority;
      if (groupBy === "kind") base.kind = group.key as "task" | "milestone";
    }
    // responsável/etiqueta do grupo valem também para a subtarefa criada ali
    if (groupBy === "assignee" && group.key !== "none") base.assigneeIds = [group.key];
    if (groupBy === "tag" && group.key !== "none") base.tagIds = [group.key];
    store.create(base);
  }

  const subMode = prefs.subtasks ?? "collapsed";
  /** Abre a tarefa (mostra as subtarefas) respeitando o modo: em "expandidas" o conjunto guarda as fechadas. */
  function openTaskRow(id: string) {
    setExpanded((s) => {
      const next = new Set(s);
      if (subMode === "expanded") next.delete(id);
      else next.add(id);
      return next;
    });
  }
  function addSubtaskTo(t: Task) {
    if (subMode === "separate") {
      onOpenTask(t.id);
      return;
    }
    openTaskRow(t.id);
    setAddingSub(t.id);
  }
  function setAllExpanded(open: boolean) {
    const withKids = new Set(store.tasks.filter((t) => t.parentId).map((t) => t.parentId as string));
    // "expandidas": o conjunto lista as fechadas; nos outros modos, as abertas
    if (subMode === "expanded") setExpanded(open ? new Set() : withKids);
    else setExpanded(open ? withKids : new Set());
  }

  function newMilestone() {
    const status = store.statuses.find((x) => x.category === "todo") ?? store.statuses[0];
    if (!status) return;
    const t = store.create({ title: "Novo marco", kind: "milestone", statusId: status.id });
    if (t) onOpenTask(t.id);
  }

  function focusFirstAdd() {
    const first = rows.find((r) => r.type === "add" && r.parentId === null);
    if (!first) return;
    // garante que o grupo esteja aberto e pede o foco da linha
    const gk = `${groupBy}:${first.group.key}`;
    if (collapsedSet.has(gk)) patchPrefs({ collapsedGroups: prefs.collapsedGroups.filter((k) => k !== gk) });
    setAddFocus(first.key);
  }

  function toggleGroup(g: Group) {
    const k = `${groupBy}:${g.key}`;
    patchPrefs({ collapsedGroups: collapsedSet.has(k) ? prefs.collapsedGroups.filter((x) => x !== k) : [...prefs.collapsedGroups, k] });
  }

  function onSelect(id: string, checked: boolean, shift: boolean) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (shift && lastSelected.current && orderedTaskIds.includes(lastSelected.current)) {
        const a = orderedTaskIds.indexOf(lastSelected.current);
        const b = orderedTaskIds.indexOf(id);
        for (const tid of orderedTaskIds.slice(Math.min(a, b), Math.max(a, b) + 1)) {
          if (checked) next.add(tid);
          else next.delete(tid);
        }
      } else if (checked) next.add(id);
      else next.delete(id);
      return next;
    });
    lastSelected.current = id;
  }

  useHotkey("c", (e) => {
    if (!editable) return;
    e.preventDefault();
    focusFirstAdd();
  });
  useHotkey("escape", () => setSelected((s) => (s.size ? new Set() : s)), { enabled: selected.size > 0 });

  const calcTasks = useMemo(() => {
    const vis = visibleSet(store.tasks, prefs, { fields: store.fields, currentUserId, view: "list" });
    return store.tasks.filter((t) => vis.has(t.id));
  }, [store.tasks, store.fields, prefs, currentUserId]);
  const cols = prefs.columns.filter((c) => !c.startsWith("f:") || store.fields.some((f) => f.id === c.slice(2)));
  const hiddenCols: ColumnId[] = [...COLUMN_ORDER, ...store.fields.map((f) => `f:${f.id}` as ColumnId)].filter((c) => !cols.includes(c));
  const total = store.tasks.length;
  const selectedIds = [...selected];

  /* ── Estados vazios ── */
  const noTasks = total === 0;
  const noMatches = !noTasks && shown === 0;

  return (
    <div className="relative flex min-h-0 flex-1 flex-col">
      <ListToolbar view="list" prefs={prefs} setPrefs={patchPrefs} onNewTask={(k) => (k === "milestone" ? newMilestone() : focusFirstAdd())} canEdit={editable} shown={shown} total={total} currentUserId={currentUserId} onExpandAll={() => setAllExpanded(true)} onCollapseAll={() => setAllExpanded(false)} />

      {noMatches ? (
        <EmptyState
          className="flex-1"
          icon={<SearchX size={22} />}
          title="Nenhuma tarefa corresponde aos filtros"
          description="Tente remover algum filtro ou mudar a busca."
          action={
            <Button onClick={() => patchPrefs({ filters: DEFAULT_PREFS.filters, filter: emptyNode(), mine: false, showClosed: true })}>Limpar filtros e mostrar tudo</Button>
          }
        />
      ) : (
        <>
          {noTasks && !editable && <p className="border-b border-line bg-surface px-6 py-3 text-sm text-ink-3">Quando alguém criar tarefas, elas aparecem aqui.</p>}
          <VirtualList
            testId="task-list"
            className="min-h-0 flex-1 bg-surface"
            items={rows}
            estimateSize={ROW_HEIGHT}
            getKey={(r) => r.key}
            header={
              rows.some((r) => r.type === "group") ? undefined : <ListHeaderRow
                cols={cols}
                hidden={hiddenCols}
                onShowColumn={(c) => patchPrefs({ columns: [...cols, c] })}
                onReorder={editable ? (next) => patchPrefs({ columns: next }) : undefined}
                onHide={editable ? (c) => patchPrefs({ columns: cols.filter((x) => x !== c) }) : undefined}
                onCreateField={editable ? () => setNewField(true) : undefined}
              />
            }
            headerHeight={rows.some((r) => r.type === "group") ? 0 : 32}
            footer={prefs.showCalcs === false ? undefined : <CalcFooter cols={cols} tasks={calcTasks} fields={store.fields} calcs={prefs.calcs ?? {}} onChange={(c, k) => patchPrefs({ calcs: { ...(prefs.calcs ?? {}), [c]: k } })} />}
            renderItem={(r) => {
              if (r.type === "group") {
                return <GroupHeader row={r} cols={cols} editable={editable} onReorder={(next) => patchPrefs({ columns: next })} onHide={(c) => patchPrefs({ columns: cols.filter((x) => x !== c) })} onToggle={() => toggleGroup(r.group)} onAdd={() => (setAddFocus(`add:${r.group.key}`), patchPrefs({ collapsedGroups: prefs.collapsedGroups.filter((k) => k !== `${groupBy}:${r.group.key}`) }))} />;
              }
              if (r.type === "add") {
                if (!editable) return <div style={{ height: 1 }} />;
                return (
                  <AddRow
                    placeholder={r.parentId ? "Adicionar subtarefa…" : "Adicionar tarefa…"}
                    depth={r.depth}
                    focus={addFocus === r.key || (r.parentId !== null && addingSub === r.parentId)}
                    placeholderHint={r.parentId ? "Enter cria e já abre a próxima; cole várias linhas para criar várias" : undefined}
                    onCreate={(title) => createInGroup(r.group, title, r.parentId)}
                    onBlurFocus={() => {
                      if (addFocus === r.key) setAddFocus(null);
                      if (r.parentId && addingSub === r.parentId) setAddingSub(null);
                    }}
                  />
                );
              }
              const t = r.task;
              return (
                <TaskRow
                  task={t}
                  depth={r.depth}
                  hasKids={r.hasKids}
                  expanded={r.expanded}
                  progress={r.progress}
                  selected={selected.has(t.id)}
                  selectionActive={selected.size > 0}
                  renaming={renaming === t.id}
                  cols={cols}
                  editable={editable}
                  currentCategory={statusCategory(t.statusId)}
                  wrap={prefs.wrapText === true}
                  parentTitle={r.parentTitle}
                  onToggleExpand={() => setExpanded((s) => (s.has(t.id) ? new Set([...s].filter((x) => x !== t.id)) : new Set(s).add(t.id)))}
                  onSelect={(checked, shift) => onSelect(t.id, checked, shift)}
                  onOpen={() => onOpenTask(t.id)}
                  onStartRename={() => setRenaming(t.id)}
                  onRename={(title) => {
                    setRenaming(null);
                    const clean = title.trim();
                    if (clean && clean !== t.title) store.update(t.id, { title: clean });
                  }}
                  onCancelRename={() => setRenaming(null)}
                  onAddSubtask={() => addSubtaskTo(t)}
                  onDelete={() => setToDelete([t.id])}
                />
              );
            }}
          />
        </>
      )}

      {newField && <FieldManagerDialog open startNew onClose={() => setNewField(false)} />}
      {selectedIds.length > 0 && <BulkBar selectedIds={selectedIds} onClear={() => setSelected(new Set())} onDelete={() => setToDelete(selectedIds)} />}

      <ConfirmDialog
        open={!!toDelete}
        onClose={() => setToDelete(null)}
        title={`Arquivar ${toDelete?.length === 1 ? "esta tarefa" : `${toDelete?.length} tarefas`}?`}
        description="As subtarefas vão junto. Elas ficam guardadas em Arquivados, de onde você pode restaurar ou excluir de vez."
        confirmLabel="Arquivar"
        onConfirm={() => {
          const ids = toDelete ?? [];
          setSelected((s) => new Set([...s].filter((x) => !ids.includes(x))));
          void store.remove(ids);
        }}
      />
    </div>
  );
}

export { gridTemplate };
