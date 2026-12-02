import { ArrowDown, ArrowDownUp, ArrowUp, ChevronDown, ChevronsDownUp, ChevronsUpDown, Columns3, Diamond, Filter, Layers, ListTree, Plus, Search, Settings2, User, X } from "lucide-react";
import { useState, type ComponentProps, type ReactNode } from "react";
import { StatusManagerDialog } from "../../task/status-manager";
import { countConditions, emptyNode } from "../../../lib/filter-tree";
import type { SortBy } from "../../../lib/tasks-logic";
import { Button } from "../../../ux-repositorio/button";
import { cn } from "../../../ux-repositorio/cn";
import { Input } from "../../../ux-repositorio/input";
import { Menu } from "../../../ux-repositorio/menu";
import { Popover } from "../../../ux-repositorio/popover";
import { Select } from "../../../ux-repositorio/select";
import { useTasksStore } from "../tasks-store";
import { CustomizePanel } from "./customize-panel";
import { CardSettingsButton } from "../card-props";
import { FieldsPanel } from "./fields-panel";
import { FilterPanel } from "./filter-panel";
import { GROUP_LABEL, SORT_LABEL, type ViewPrefs } from "./prefs";
import { groupLabel, groupOptions, SUBTASK_HINT, SUBTASK_LABEL } from "./view-options";

function ToolButton({ icon, children, active, count, className, ...rest }: ComponentProps<"button"> & { icon: ReactNode; active?: boolean; count?: number }) {
  return (
    <button
      type="button"
      {...rest}
      className={cn(
        "inline-flex h-8 items-center gap-1.5 rounded-ui border px-2.5 text-[12.5px] font-semibold transition-colors",
        active ? "border-accent/40 bg-accent-soft text-accent" : "border-line bg-surface text-ink-2 hover:bg-surface-2 hover:text-ink",
        className,
      )}
    >
      {icon}
      {children}
      {!!count && <span className="grid min-w-4 place-items-center rounded-full bg-accent px-1 text-[10px] font-semibold text-accent-ink">{count}</span>}
    </button>
  );
}

/** Barra abaixo das abas de visão: agrupar, subtarefas, campos, filtro, fechadas, responsável, busca, personalizar e criar. */
export function ListToolbar({
  view,
  prefs,
  setPrefs,
  onNewTask,
  canEdit,
  shown,
  total,
  currentUserId = "",
  onExpandAll,
  onCollapseAll,
}: {
  view: "list" | "board" | "timeline" | "calendar";
  prefs: ViewPrefs;
  setPrefs: (p: Partial<ViewPrefs>) => void;
  onNewTask: (kind?: "task" | "milestone") => void;
  canEdit: boolean;
  shown: number;
  total: number;
  currentUserId?: string;
  /** expandir/recolher todas as subtarefas (lista e cronograma) */
  onExpandAll?: () => void;
  onCollapseAll?: () => void;
}) {
  const store = useTasksStore();
  const [fieldsOpen, setFieldsOpen] = useState(false);
  const [statusesOpen, setStatusesOpen] = useState(false);
  const [customizeOpen, setCustomizeOpen] = useState(false);
  const [filterOpen, setFilterOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const tree = prefs.filter ?? emptyNode("and");
  const filterCount = countConditions(tree);
  const query = prefs.filters.query;
  const showSearch = searchOpen || !!query;
  const isList = view === "list";
  const clearSearch = () => setPrefs({ filters: { ...prefs.filters, query: "" } });

  return (
    <div className="flex flex-wrap items-center gap-2 border-b border-line bg-surface px-6 py-2" data-testid="view-bar">
      {view === "board" ? (
        <Select
          value={prefs.boardGroupBy}
          onChange={(v) => v && setPrefs({ boardGroupBy: v as ViewPrefs["boardGroupBy"] })}
          options={(["status", "priority", "assignee"] as const).map((g) => ({ value: g, label: GROUP_LABEL[g] }))}
          ariaLabel="Colunas do quadro"
          minWidth={190}
          trigger={
            <ToolButton icon={<Layers size={14} />} aria-label="Colunas do quadro">
              Colunas: {GROUP_LABEL[prefs.boardGroupBy]}
            </ToolButton>
          }
        />
      ) : view === "calendar" ? null : (
        <Popover
          placement="bottom-start"
          minWidth={260}
          trigger={
            prefs.groupBy === "none" ? (
              <ToolButton icon={<Plus size={14} />} aria-label="Agrupar">
                Agrupar
              </ToolButton>
            ) : (
              <ToolButton icon={<Layers size={14} />} active aria-label="Agrupar por">
                Grupo: {groupLabel(prefs.groupBy, store.fields)}
              </ToolButton>
            )
          }
        >
          {({ close }) => (
            <div className="w-72 space-y-2 p-3">
              <p className="text-xs font-medium text-ink-3">Agrupar por</p>
              <Select
                value={prefs.groupBy === "none" ? "status" : prefs.groupBy}
                onChange={(v) => v && setPrefs({ groupBy: v as ViewPrefs["groupBy"] })}
                options={groupOptions(store.fields)}
                ariaLabel="Campo do grupo"
              />
              <Select
                value={prefs.groupDir ?? "asc"}
                onChange={(v) => v && setPrefs({ groupDir: v as "asc" | "desc" })}
                options={[
                  { value: "asc", label: "Crescente" },
                  { value: "desc", label: "Decrescente" },
                ]}
                ariaLabel="Direção do grupo"
              />
              {prefs.groupBy === "status" && canEdit && (
                <button
                  type="button"
                  className="text-xs text-accent hover:underline"
                  onClick={() => {
                    close();
                    setStatusesOpen(true);
                  }}
                >
                  Editar etapas da lista
                </button>
              )}
              {prefs.groupBy !== "none" && (
                <Button
                  variant="ghost"
                  size="sm"
                  leftIcon={<X size={13} />}
                  onClick={() => {
                    setPrefs({ groupBy: "none" });
                    close();
                  }}
                >
                  Remover agrupamento
                </Button>
              )}
            </div>
          )}
        </Popover>
      )}
      {prefs.groupBy !== "none" && isList && (
        <button type="button" aria-label="Remover agrupamento" onClick={() => setPrefs({ groupBy: "none" })} className="-ml-1.5 grid size-6 place-items-center rounded text-ink-3 hover:bg-surface-2 hover:text-ink">
          <X size={12} />
        </button>
      )}

      {isList && (
        <Select
          value={prefs.subtasks ?? "collapsed"}
          onChange={(v) => v && setPrefs({ subtasks: v as ViewPrefs["subtasks"] })}
          options={(Object.keys(SUBTASK_LABEL) as Array<keyof typeof SUBTASK_LABEL>).map((k) => ({ value: k, label: SUBTASK_LABEL[k], description: SUBTASK_HINT[k] }))}
          ariaLabel="Subtarefas"
          minWidth={250}
          trigger={
            <ToolButton icon={<ListTree size={14} />} aria-label="Subtarefas">
              Subtarefas: {SUBTASK_LABEL[prefs.subtasks ?? "collapsed"]}
            </ToolButton>
          }
        />
      )}
      {onExpandAll && onCollapseAll && prefs.subtasks !== "separate" && (
        <span className="inline-flex h-8 items-center overflow-hidden rounded-ui border border-line bg-surface">
          <button type="button" onClick={onExpandAll} title="Expandir todas as subtarefas" aria-label="Expandir todas as subtarefas" className="grid h-full w-8 place-items-center text-ink-2 hover:bg-surface-2 hover:text-ink">
            <ChevronsUpDown size={14} />
          </button>
          <span className="h-4 w-px bg-line" />
          <button type="button" onClick={onCollapseAll} title="Recolher todas as subtarefas" aria-label="Recolher todas as subtarefas" className="grid h-full w-8 place-items-center text-ink-2 hover:bg-surface-2 hover:text-ink">
            <ChevronsDownUp size={14} />
          </button>
        </span>
      )}

      {view !== "calendar" && (
        <Select
          value={prefs.sortBy}
          onChange={(v) => v && setPrefs({ sortBy: v as SortBy })}
          options={(Object.keys(SORT_LABEL) as SortBy[]).map((s) => ({ value: s, label: SORT_LABEL[s] }))}
          ariaLabel="Ordenar por"
          minWidth={170}
          trigger={
            <ToolButton icon={<ArrowDownUp size={14} />} aria-label="Ordenar por">
              Ordenar: {SORT_LABEL[prefs.sortBy]}
            </ToolButton>
          }
        />
      )}
      {view !== "calendar" && prefs.sortBy !== "manual" && (
        <button
          type="button"
          onClick={() => setPrefs({ sortDir: prefs.sortDir === "asc" ? "desc" : "asc" })}
          className="grid h-8 w-8 place-items-center rounded-ui border border-line bg-surface text-ink-2 hover:bg-surface-2"
          aria-label={`Direção: ${prefs.sortDir === "asc" ? "crescente" : "decrescente"}`}
          title={prefs.sortDir === "asc" ? "Crescente" : "Decrescente"}
        >
          {prefs.sortDir === "asc" ? <ArrowUp size={14} /> : <ArrowDown size={14} />}
        </button>
      )}

      <div className="ml-auto flex flex-wrap items-center gap-2">
        <span className="text-xs text-ink-3" aria-live="polite">
          {shown === total ? `${total} ${total === 1 ? "tarefa" : "tarefas"}` : `${shown} de ${total}`}
        </span>
        {isList && (
          <ToolButton icon={<Columns3 size={14} />} aria-label="Colunas" onClick={() => setFieldsOpen(true)}>
            Colunas
          </ToolButton>
        )}
        {view !== "list" && <CardSettingsButton view={view} prefs={prefs} setPrefs={setPrefs} />}
        <Popover
          placement="bottom-end"
          open={filterOpen}
          onOpenChange={setFilterOpen}
          initialFocus={-1}
          trigger={
            <ToolButton icon={<Filter size={14} />} active={filterCount > 0} count={filterCount || undefined} aria-label="Filtro">
              Filtro
            </ToolButton>
          }
        >
          <div data-testid="filter-popover">
            <FilterPanel tree={tree} onChange={(n) => setPrefs({ filter: n })} />
          </div>
        </Popover>
        {isList && (
          <ToolButton
            icon={<span className="size-3.5 rounded-sm border border-current" />}
            active={prefs.showClosed === true}
            aria-pressed={prefs.showClosed === true}
            onClick={() => setPrefs({ showClosed: !prefs.showClosed })}
          >
            Fechadas
          </ToolButton>
        )}
        <ToolButton icon={<User size={14} />} active={prefs.mine === true} aria-pressed={prefs.mine === true} onClick={() => setPrefs({ mine: !prefs.mine })}>
          Minhas
        </ToolButton>
        {showSearch ? (
          <div className="w-52">
            <Input
              size="sm"
              autoFocus
              aria-label="Buscar tarefas"
              placeholder="Buscar nesta lista…"
              leftIcon={<Search size={13} />}
              value={query}
              onChange={(e) => setPrefs({ filters: { ...prefs.filters, query: e.target.value } })}
              onBlur={() => !query && setSearchOpen(false)}
              onKeyDown={(e) => {
                if (e.key === "Escape") {
                  clearSearch();
                  setSearchOpen(false);
                }
              }}
              rightSlot={
                query ? (
                  <button type="button" aria-label="Limpar busca" onClick={clearSearch} className="grid size-5 place-items-center rounded text-ink-3 hover:text-ink">
                    <X size={12} />
                  </button>
                ) : undefined
              }
            />
          </div>
        ) : (
          <ToolButton icon={<Search size={14} />} aria-label="Buscar tarefas" onClick={() => setSearchOpen(true)} className="px-2" />
        )}
        {view !== "calendar" && (
          <ToolButton icon={<Settings2 size={14} />} onClick={() => setCustomizeOpen(true)} aria-label="Personalizar visualização">
            Personalizar
          </ToolButton>
        )}
        {canEdit && (
          <div className="ot-grad flex h-8 items-center overflow-hidden rounded-[10px] transition-all">
            <button type="button" onClick={() => onNewTask("task")} className="inline-flex h-full items-center gap-1.5 pr-2.5 pl-3 text-[12.5px] font-extrabold">
              <Plus size={14} />
              Adicionar tarefa
            </button>
            <span className="h-4 w-px bg-white/40" aria-hidden />
            <Menu
              trigger={
                <button type="button" aria-label="Tipo de tarefa" className="grid h-full w-7 place-items-center hover:bg-white/10">
                  <ChevronDown size={14} />
                </button>
              }
              items={[
                { id: "task", label: "Tarefa", icon: <Plus size={14} />, onSelect: () => onNewTask("task") },
                { id: "milestone", label: "Marco", icon: <Diamond size={14} />, onSelect: () => onNewTask("milestone") },
              ]}
            />
          </div>
        )}
      </div>

      <FieldsPanel open={fieldsOpen} onClose={() => setFieldsOpen(false)} prefs={prefs} setPrefs={setPrefs} />
      <CustomizePanel
        open={customizeOpen}
        onClose={() => setCustomizeOpen(false)}
        prefs={prefs}
        setPrefs={setPrefs}
        currentUserId={currentUserId}
        onOpenFields={() => {
          setCustomizeOpen(false);
          setFieldsOpen(true);
        }}
        onOpenFilter={() => {
          setCustomizeOpen(false);
          setFilterOpen(true);
        }}
        onOpenStatuses={canEdit ? () => {
          setCustomizeOpen(false);
          setStatusesOpen(true);
        } : undefined}
      />
      <StatusManagerDialog open={statusesOpen} onClose={() => setStatusesOpen(false)} />
    </div>
  );
}
