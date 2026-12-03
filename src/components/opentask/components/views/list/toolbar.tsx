import { ArrowDown, ArrowUp, ChevronDown, ChevronsDownUp, ChevronsUpDown, Columns3, Diamond, Filter, ListOrdered, MoreHorizontal, Plus, Search, Settings2, SlidersHorizontal, X } from "lucide-react";
import { createContext, useContext, useState, type ComponentProps, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { StatusManagerDialog } from "../../task/status-manager";
import { countConditions, emptyNode } from "../../../lib/filter-tree";
import type { SortBy } from "../../../lib/tasks-logic";
import { Switch } from "../../../ux-repositorio/checkbox";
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

/** Onde a barra é desenhada: na mesma faixa das abas de visão (uma faixa só em vez de duas). */
export const ToolbarSlotContext = createContext<HTMLElement | null>(null);

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="space-y-1">
      <p className="text-[11px] font-semibold tracking-wide text-ink-3 uppercase">{label}</p>
      {children}
    </div>
  );
}

/** Barra da visão: buscar, filtro (com atalhos), exibir (agrupar, ordenar, subtarefas, colunas), mais opções e criar.
 *  Os ajustes fora do padrão aparecem como etiquetas removíveis numa linha fina logo abaixo. */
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
  const slot = useContext(ToolbarSlotContext);
  const [fieldsOpen, setFieldsOpen] = useState(false);
  const [statusesOpen, setStatusesOpen] = useState(false);
  const [customizeOpen, setCustomizeOpen] = useState(false);
  const [filterOpen, setFilterOpen] = useState(false);
  const tree = prefs.filter ?? emptyNode("and");
  const filterCount = countConditions(tree);
  const query = prefs.filters.query;
  const isList = view === "list";
  const clearSearch = () => setPrefs({ filters: { ...prefs.filters, query: "" } });
  const quickCount = (prefs.mine ? 1 : 0) + (isList && prefs.showClosed ? 1 : 0);
  const displayChanged =
    (view !== "calendar" && view !== "board" && prefs.groupBy !== "status") || (view !== "calendar" && prefs.sortBy !== "manual") || (isList && (prefs.subtasks ?? "collapsed") !== "collapsed");

  // etiquetas do que está fora do padrão (cada uma desfaz o ajuste)
  const chips: Array<{ id: string; label: string; clear: () => void }> = [];
  if (query) chips.push({ id: "q", label: `Busca: ${query}`, clear: clearSearch });
  if (prefs.mine) chips.push({ id: "mine", label: "Só minhas", clear: () => setPrefs({ mine: false }) });
  if (isList && prefs.showClosed) chips.push({ id: "closed", label: "Com concluídas", clear: () => setPrefs({ showClosed: false }) });
  if (filterCount > 0) chips.push({ id: "filter", label: `${filterCount} ${filterCount === 1 ? "filtro" : "filtros"}`, clear: () => setPrefs({ filter: emptyNode("and") }) });
  if (view !== "calendar" && view !== "board" && prefs.groupBy !== "status")
    chips.push({ id: "group", label: prefs.groupBy === "none" ? "Sem agrupamento" : `Agrupado: ${groupLabel(prefs.groupBy, store.fields)}`, clear: () => setPrefs({ groupBy: "status" }) });
  if (view !== "calendar" && prefs.sortBy !== "manual") chips.push({ id: "sort", label: `Ordem: ${SORT_LABEL[prefs.sortBy]} ${prefs.sortDir === "asc" ? "↑" : "↓"}`, clear: () => setPrefs({ sortBy: "manual" }) });

  const bar = (
    <div className="flex shrink-0 items-center gap-1.5" data-testid="view-bar">
      <span className="hidden pr-1 text-xs text-ink-3 xl:inline" aria-live="polite">
        {shown === total ? `${total} ${total === 1 ? "tarefa" : "tarefas"}` : `${shown} de ${total}`}
      </span>
      <div className="w-44">
        <Input
          size="sm"
          aria-label="Buscar tarefas"
          placeholder="Buscar…"
          leftIcon={<Search size={13} />}
          value={query}
          onChange={(e) => setPrefs({ filters: { ...prefs.filters, query: e.target.value } })}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              clearSearch();
              e.currentTarget.blur();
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

      <Popover
        placement="bottom-end"
        open={filterOpen}
        onOpenChange={setFilterOpen}
        initialFocus={-1}
        trigger={
          <ToolButton icon={<Filter size={14} />} active={filterCount + quickCount > 0} count={filterCount + quickCount || undefined} aria-label="Filtro">
            Filtro
          </ToolButton>
        }
      >
        <div data-testid="filter-popover">
          <div className="space-y-1 border-b border-line px-3 py-2.5">
            <label className="flex items-center justify-between gap-6 py-1 text-sm">
              <span>Só as minhas tarefas</span>
              <Switch checked={prefs.mine === true} onChange={(v) => setPrefs({ mine: v })} label="Só as minhas tarefas" />
            </label>
            {isList && (
              <label className="flex items-center justify-between gap-6 py-1 text-sm">
                <span>Mostrar concluídas</span>
                <Switch checked={prefs.showClosed === true} onChange={(v) => setPrefs({ showClosed: v })} label="Mostrar concluídas" />
              </label>
            )}
          </div>
          <FilterPanel tree={tree} onChange={(n) => setPrefs({ filter: n })} />
        </div>
      </Popover>

      {view !== "calendar" && (
        <Popover
          placement="bottom-end"
          minWidth={300}
          trigger={
            <ToolButton icon={<SlidersHorizontal size={14} />} active={displayChanged} aria-label="Exibir">
              Exibir
            </ToolButton>
          }
        >
          {({ close }) => (
            <div className="w-80 space-y-3.5 p-3.5" data-testid="display-popover">
              {view === "board" ? (
                <Row label="Colunas do quadro">
                  <Select
                    value={prefs.boardGroupBy}
                    onChange={(v) => v && setPrefs({ boardGroupBy: v as ViewPrefs["boardGroupBy"] })}
                    options={(["status", "priority", "assignee"] as const).map((g) => ({ value: g, label: GROUP_LABEL[g] }))}
                    ariaLabel="Colunas do quadro"
                  />
                </Row>
              ) : (
                <Row label="Agrupar por">
                  <div className="flex gap-1.5">
                    <div className="min-w-0 flex-1">
                      <Select
                        value={prefs.groupBy}
                        onChange={(v) => v && setPrefs({ groupBy: v as ViewPrefs["groupBy"] })}
                        options={[...groupOptions(store.fields), { value: "none", label: GROUP_LABEL.none }]}
                        ariaLabel="Agrupar por"
                      />
                    </div>
                    {prefs.groupBy !== "none" && (
                      <button
                        type="button"
                        onClick={() => setPrefs({ groupDir: prefs.groupDir === "desc" ? "asc" : "desc" })}
                        className="grid h-9 w-9 shrink-0 place-items-center rounded-ui border border-line bg-surface text-ink-2 hover:bg-surface-2"
                        aria-label={`Direção dos grupos: ${prefs.groupDir === "desc" ? "decrescente" : "crescente"}`}
                        title={prefs.groupDir === "desc" ? "Grupos em ordem decrescente" : "Grupos em ordem crescente"}
                      >
                        {prefs.groupDir === "desc" ? <ArrowDown size={14} /> : <ArrowUp size={14} />}
                      </button>
                    )}
                  </div>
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
                </Row>
              )}

              <Row label="Ordenar por">
                <div className="flex gap-1.5">
                  <div className="min-w-0 flex-1">
                    <Select value={prefs.sortBy} onChange={(v) => v && setPrefs({ sortBy: v as SortBy })} options={(Object.keys(SORT_LABEL) as SortBy[]).map((k) => ({ value: k, label: SORT_LABEL[k] }))} ariaLabel="Ordenar por" />
                  </div>
                  {prefs.sortBy !== "manual" && (
                    <button
                      type="button"
                      onClick={() => setPrefs({ sortDir: prefs.sortDir === "asc" ? "desc" : "asc" })}
                      className="grid h-9 w-9 shrink-0 place-items-center rounded-ui border border-line bg-surface text-ink-2 hover:bg-surface-2"
                      aria-label={`Direção: ${prefs.sortDir === "asc" ? "crescente" : "decrescente"}`}
                      title={prefs.sortDir === "asc" ? "Crescente" : "Decrescente"}
                    >
                      {prefs.sortDir === "asc" ? <ArrowUp size={14} /> : <ArrowDown size={14} />}
                    </button>
                  )}
                </div>
              </Row>

              {(isList || (onExpandAll && onCollapseAll)) && (
                <Row label="Subtarefas">
                  {isList && (
                    <Select
                      value={prefs.subtasks ?? "collapsed"}
                      onChange={(v) => v && setPrefs({ subtasks: v as ViewPrefs["subtasks"] })}
                      options={(Object.keys(SUBTASK_LABEL) as Array<keyof typeof SUBTASK_LABEL>).map((k) => ({ value: k, label: SUBTASK_LABEL[k], description: SUBTASK_HINT[k] }))}
                      ariaLabel="Subtarefas"
                    />
                  )}
                  {onExpandAll && onCollapseAll && prefs.subtasks !== "separate" && (
                    <div className="flex gap-1.5 pt-1">
                      <button type="button" onClick={onExpandAll} className="inline-flex h-8 flex-1 items-center justify-center gap-1.5 rounded-ui border border-line text-xs font-medium text-ink-2 hover:bg-surface-2 hover:text-ink">
                        <ChevronsUpDown size={13} /> Expandir todas
                      </button>
                      <button type="button" onClick={onCollapseAll} className="inline-flex h-8 flex-1 items-center justify-center gap-1.5 rounded-ui border border-line text-xs font-medium text-ink-2 hover:bg-surface-2 hover:text-ink">
                        <ChevronsDownUp size={13} /> Recolher todas
                      </button>
                    </div>
                  )}
                </Row>
              )}

              {view === "board" && (
                <label className="flex items-center justify-between gap-3 text-sm">
                  <span>
                    Mostrar capas
                    <span className="block text-xs text-ink-3">Imagem escolhida em cada tarefa, no tamanho original</span>
                  </span>
                  <Switch checked={prefs.boardCovers === true} onChange={(v) => setPrefs({ boardCovers: v })} label="Mostrar capas" />
                </label>
              )}

              {isList ? (
                <button
                  type="button"
                  onClick={() => {
                    close();
                    setFieldsOpen(true);
                  }}
                  className="flex w-full items-center gap-2 rounded-lg px-2 py-2 text-left text-sm hover:bg-surface-2"
                >
                  <Columns3 size={14} className="text-ink-3" /> Colunas visíveis…
                </button>
              ) : (
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm">{view === "timeline" ? "Propriedades na barra" : "Propriedades do cartão"}</span>
                  <CardSettingsButton view={view} prefs={prefs} setPrefs={setPrefs} />
                </div>
              )}
            </div>
          )}
        </Popover>
      )}
      {view === "calendar" && <CardSettingsButton view={view} prefs={prefs} setPrefs={setPrefs} />}

      <Menu
        trigger={
          <button type="button" aria-label="Mais opções da visualização" className="grid h-8 w-8 place-items-center rounded-ui border border-line bg-surface text-ink-2 hover:bg-surface-2 hover:text-ink">
            <MoreHorizontal size={15} />
          </button>
        }
        items={[
          ...(view !== "calendar" ? [{ id: "customize", label: "Personalizar visualização…", icon: <Settings2 size={14} />, onSelect: () => setCustomizeOpen(true) }] : []),
          ...(isList ? [{ id: "fields", label: "Colunas visíveis…", icon: <Columns3 size={14} />, onSelect: () => setFieldsOpen(true) }] : []),
          ...(canEdit ? [{ id: "statuses", label: "Editar etapas da lista…", icon: <ListOrdered size={14} />, onSelect: () => setStatusesOpen(true) }] : []),
        ]}
      />

      {canEdit && (
        <div className="ot-grad flex h-8 items-center overflow-hidden rounded-[10px] transition-all">
          <button type="button" onClick={() => onNewTask("task")} className="inline-flex h-full items-center gap-1.5 pr-2.5 pl-3 text-[12.5px] font-extrabold">
            <Plus size={14} />
            Tarefa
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
  );

  return (
    <>
      {slot ? createPortal(bar, slot) : <div className="flex items-center justify-end border-b border-line bg-surface px-6 py-2">{bar}</div>}
      {chips.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5 border-b border-line bg-surface px-6 py-1.5" data-testid="view-chips">
          {chips.map((c) => (
            <span key={c.id} className="inline-flex h-6 items-center gap-1 rounded-full bg-accent-soft pr-1 pl-2.5 text-xs font-medium text-accent">
              {c.label}
              <button type="button" aria-label={`Remover: ${c.label}`} onClick={c.clear} className="grid size-4 place-items-center rounded-full hover:bg-accent/15">
                <X size={11} />
              </button>
            </span>
          ))}
          {chips.length > 1 && (
            <button
              type="button"
              onClick={() => setPrefs({ mine: false, showClosed: false, filter: emptyNode("and"), groupBy: "status", sortBy: "manual", filters: { ...prefs.filters, query: "" } })}
              className="ml-1 text-xs text-ink-3 hover:text-ink hover:underline"
            >
              Limpar tudo
            </button>
          )}
        </div>
      )}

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
    </>
  );
}
