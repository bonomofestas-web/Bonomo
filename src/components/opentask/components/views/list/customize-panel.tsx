import { ChevronRight, Copy, Download, Filter, Layers, Link2, ListChecks, ListOrdered, RotateCcw, Save, SlidersHorizontal, Trash2, X } from "lucide-react";
import { countConditions, emptyNode } from "../../../lib/filter-tree";
import type { SortBy } from "../../../lib/tasks-logic";
import { Button, IconButton } from "../../../ux-repositorio/button";
import { Switch } from "../../../ux-repositorio/checkbox";
import { Input } from "../../../ux-repositorio/input";
import { Drawer } from "../../../ux-repositorio/modal";
import { Select } from "../../../ux-repositorio/select";
import { useTasksStore } from "../tasks-store";
import { useViews } from "../views-context";
import { DEFAULT_PREFS, SORT_LABEL, type ViewPrefs } from "./prefs";
import { exportViewCsv } from "./export-csv";
import { groupOptions, SUBTASK_HINT, SUBTASK_LABEL } from "./view-options";

function Toggle({ label, checked, onChange, hint, disabled }: { label: string; checked: boolean; onChange: (v: boolean) => void; hint?: string; disabled?: boolean }) {
  return (
    <div className="flex items-center justify-between gap-3 py-1.5">
      <span className="min-w-0">
        <span className="block text-sm">{label}</span>
        {hint && <span className="block text-xs text-ink-3">{hint}</span>}
      </span>
      <Switch checked={checked} onChange={onChange} label={label} disabled={disabled} />
    </div>
  );
}

function LinkRow({ icon, label, value, onClick }: { icon: React.ReactNode; label: string; value: string; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className="flex w-full items-center gap-2.5 rounded-lg px-2 py-2 text-left text-sm hover:bg-surface-2">
      <span className="grid size-5 place-items-center text-ink-3">{icon}</span>
      <span className="flex-1">{label}</span>
      <span className="max-w-[140px] truncate text-xs text-ink-3">{value}</span>
      <ChevronRight size={14} className="text-ink-3" />
    </button>
  );
}

/** Painel "Personalizar visualização" (estilo ClickUp). */
export function CustomizePanel({
  open,
  onClose,
  prefs,
  setPrefs,
  onOpenFields,
  onOpenFilter,
  onOpenStatuses,
  currentUserId = "",
}: {
  open: boolean;
  onClose: () => void;
  prefs: ViewPrefs;
  setPrefs: (p: Partial<ViewPrefs>) => void;
  onOpenFields: () => void;
  onOpenFilter: () => void;
  onOpenStatuses?: () => void;
  currentUserId?: string;
}) {
  const store = useTasksStore();
  const views = useViews();
  const active = views?.active ?? null;
  const filterCount = countConditions(prefs.filter) + (prefs.mine ? 1 : 0);

  return (
    <Drawer open={open} onClose={onClose} width={400} title="Personalizar visualização">
      <div className="flex min-h-0 flex-1 flex-col" data-testid="customize-panel">
        <header className="flex items-center justify-between border-b border-line px-4 py-3">
          <h2 className="text-[1.05rem] font-extrabold">Personalizar visualização</h2>
          <IconButton label="Fechar" size="sm" onClick={onClose}>
            <X size={15} />
          </IconButton>
        </header>
        <div className="min-h-0 flex-1 space-y-1 overflow-y-auto px-4 py-3">
          {active ? (
            <Input
              aria-label="Nome da visualização"
              defaultValue={active.name}
              key={active.id + active.name}
              maxLength={60}
              disabled={!views?.canManage}
              onBlur={(e) => e.target.value.trim() && e.target.value.trim() !== active.name && views?.rename(e.target.value.trim())}
              onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
              className="mb-2"
            />
          ) : (
            <p className="mb-2 rounded-lg bg-surface-2 px-3 py-2 text-xs text-ink-3">Esta é a visão padrão da lista (só para você). Salve como visualização para dar nome, fixar e compartilhar.</p>
          )}

          <Toggle label="Mostrar status vazios" hint="Mostra grupos sem tarefas" checked={prefs.showEmptyGroups === true} onChange={(v) => setPrefs({ showEmptyGroups: v })} />
          <Toggle label="Quebrar texto" hint="Títulos longos usam várias linhas" checked={prefs.wrapText === true} onChange={(v) => setPrefs({ wrapText: v })} />
          <Toggle label="Mostrar nomes de subtarefas pai" hint="Nas subtarefas separadas, mostra de qual tarefa vêm" checked={prefs.showParentNames !== false} onChange={(v) => setPrefs({ showParentNames: v })} />
          <Toggle label="Mostrar tarefas fechadas" hint="Fechadas ficam ocultas para zerar a lista" checked={prefs.showClosed === true} onChange={(v) => setPrefs({ showClosed: v })} />
          <Toggle label="Rodapé de cálculos" hint="Linha de totais no fim da lista" checked={prefs.showCalcs !== false} onChange={(v) => setPrefs({ showCalcs: v })} />

          <div className="my-2 h-px bg-line" />
          <LinkRow icon={<ListChecks size={15} />} label="Campos" value={`${prefs.columns.length + 1} exibidos`} onClick={onOpenFields} />
          {onOpenStatuses && <LinkRow icon={<ListOrdered size={15} />} label="Etapas da lista" value={`${store.statuses.length} etapas`} onClick={onOpenStatuses} />}
          <LinkRow icon={<Filter size={15} />} label="Filtro" value={filterCount ? `${filterCount} ${filterCount === 1 ? "condição" : "condições"}` : "Nenhum"} onClick={onOpenFilter} />
          <div className="grid grid-cols-[1fr_auto] items-center gap-2 rounded-lg px-2 py-1.5">
            <span className="flex items-center gap-2.5 text-sm">
              <Layers size={15} className="text-ink-3" /> Grupo
            </span>
            <div className="w-44">
              <Select
                value={prefs.groupBy}
                onChange={(v) => v && setPrefs({ groupBy: v as ViewPrefs["groupBy"] })}
                options={[{ value: "none", label: "Sem grupo" }, ...groupOptions(store.fields)]}
                ariaLabel="Agrupar por"
              />
            </div>
          </div>
          <div className="grid grid-cols-[1fr_auto] items-center gap-2 rounded-lg px-2 py-1.5">
            <span className="flex items-center gap-2.5 text-sm">
              <SlidersHorizontal size={15} className="text-ink-3" /> Subtarefas
            </span>
            <div className="w-44">
              <Select
                value={prefs.subtasks ?? "collapsed"}
                onChange={(v) => v && setPrefs({ subtasks: v as ViewPrefs["subtasks"] })}
                options={(Object.keys(SUBTASK_LABEL) as Array<keyof typeof SUBTASK_LABEL>).map((k) => ({ value: k, label: SUBTASK_LABEL[k], description: SUBTASK_HINT[k] }))}
                ariaLabel="Subtarefas"
              />
            </div>
          </div>
          <div className="grid grid-cols-[1fr_auto] items-center gap-2 rounded-lg px-2 py-1.5">
            <span className="text-sm">Ordenar por</span>
            <div className="flex w-60 gap-1.5">
              <Select value={prefs.sortBy} onChange={(v) => v && setPrefs({ sortBy: v as SortBy })} options={(Object.keys(SORT_LABEL) as SortBy[]).map((s) => ({ value: s, label: SORT_LABEL[s] }))} ariaLabel="Ordenar por" />
              <Select
                value={prefs.sortDir}
                onChange={(v) => v && setPrefs({ sortDir: v as "asc" | "desc" })}
                options={[
                  { value: "asc", label: "Crescente" },
                  { value: "desc", label: "Decrescente" },
                ]}
                ariaLabel="Direção da ordem"
                minWidth={120}
              />
            </div>
          </div>

          {active && (
            <>
              <div className="my-2 h-px bg-line" />
              <Toggle label="Fixar visualização" hint="Mostra em destaque nas abas" checked={active.isPinned} onChange={(v) => views?.setPinned(v)} disabled={!views?.canManage} />
              <Toggle label="Visualização privada" hint="Só você enxerga" checked={active.visibility === "private"} onChange={(v) => views?.setVisibility(v ? "private" : "shared")} disabled={!views?.canManage} />
              <Toggle label="Definir como visualização padrão" hint="Abre sozinha ao entrar na lista" checked={active.isDefault} onChange={(v) => views?.setDefault(v)} disabled={!views?.canManage} />
            </>
          )}

          <div className="my-2 h-px bg-line" />
          {active && (
            <button type="button" onClick={() => views?.copyLink()} className="flex w-full items-center gap-2.5 rounded-lg px-2 py-2 text-left text-sm hover:bg-surface-2">
              <Link2 size={15} className="text-ink-3" /> Copiar link da visualização
            </button>
          )}
          <button type="button" onClick={() => exportViewCsv(store, prefs, currentUserId)} className="flex w-full items-center gap-2.5 rounded-lg px-2 py-2 text-left text-sm hover:bg-surface-2">
            <Download size={15} className="text-ink-3" /> Exportar visualização (CSV)
          </button>
          {active && views?.canManage && (
            <button type="button" onClick={() => views.remove()} className="flex w-full items-center gap-2.5 rounded-lg px-2 py-2 text-left text-sm text-danger hover:bg-surface-2">
              <Trash2 size={15} /> Excluir visualização
            </button>
          )}
          <button
            type="button"
            onClick={() => setPrefs({ columns: DEFAULT_PREFS.columns, groupBy: DEFAULT_PREFS.groupBy, groupDir: "asc", sortBy: DEFAULT_PREFS.sortBy, sortDir: DEFAULT_PREFS.sortDir, subtasks: "collapsed", showEmptyGroups: false, wrapText: false, showParentNames: true, showClosed: false, showCalcs: true, calcs: {}, filter: emptyNode("and"), filters: DEFAULT_PREFS.filters, mine: false, cardFieldsByView: undefined, colorBy: undefined })}
            className="flex w-full items-center gap-2.5 rounded-lg px-2 py-2 text-left text-sm hover:bg-surface-2"
          >
            <RotateCcw size={15} className="text-ink-3" /> Restaurar padrão
          </button>
        </div>
        <footer className="flex items-center justify-between gap-2 border-t border-line px-4 py-3">
          <Button variant="ghost" size="sm" leftIcon={<Copy size={13} />} onClick={() => views?.saveAsNew()}>
            Salvar como nova visualização
          </Button>
          {active && views?.dirty ? (
            <Button variant="primary" size="sm" leftIcon={<Save size={13} />} onClick={() => views.save()} disabled={!views.canManage}>
              Salvar alterações
            </Button>
          ) : (
            <Button variant="primary" size="sm" onClick={onClose}>
              Pronto
            </Button>
          )}
        </footer>
      </div>
    </Drawer>
  );
}
