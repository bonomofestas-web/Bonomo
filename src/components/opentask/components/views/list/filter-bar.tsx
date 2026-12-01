import { ChevronDown, X } from "lucide-react";
import type { ComponentProps, ReactNode } from "react";
import { EMPTY_FILTERS, type DueFilter, type Filters, type Person, type Status, type Tag } from "../../../lib/tasks-logic";
import { cn } from "../../../ux-repositorio/cn";
import { Switch } from "../../../ux-repositorio/checkbox";
import { MultiSelect, Select } from "../../../ux-repositorio/select";
import { PRIORITIES, type Priority } from "../../../ux-repositorio/priorities";
import { tagColor } from "../../../ux-repositorio/tag-colors";

function Chip({ label, count, ...rest }: ComponentProps<"button"> & { label: string; count?: number }) {
  return (
    <button
      type="button"
      {...rest}
      aria-label={label}
      className={cn(
        "inline-flex h-7 items-center gap-1.5 rounded-full border px-2.5 text-xs font-medium transition-colors",
        count ? "border-accent/40 bg-accent-soft text-accent" : "border-line-strong bg-surface text-ink-2 hover:bg-surface-2",
      )}
    >
      {label}
      {!!count && <span className="rounded-full bg-accent px-1.5 text-[10px] text-accent-ink">{count}</span>}
      <ChevronDown size={12} />
    </button>
  );
}

const DUE_LABEL: Record<Exclude<DueFilter, null>, string> = {
  overdue: "Atrasadas",
  today: "Hoje",
  week: "Próximos 7 dias",
  none: "Sem prazo",
};

export function FilterBar({
  filters,
  onChange,
  statuses,
  people,
  tags,
  currentUserId,
}: {
  filters: Filters;
  onChange: (f: Filters) => void;
  statuses: Status[];
  people: Person[];
  tags: Tag[];
  currentUserId: string;
}): ReactNode {
  const set = (patch: Partial<Filters>) => onChange({ ...filters, ...patch });
  const dirty = JSON.stringify({ ...filters, query: "" }) !== JSON.stringify({ ...EMPTY_FILTERS, query: "" });

  return (
    <div className="flex flex-wrap items-center gap-2 border-b border-line bg-surface-2/50 px-6 py-2" role="group" aria-label="Filtros">
      <MultiSelect
        values={filters.statusIds}
        onChange={(v) => set({ statusIds: v })}
        options={statuses.map((s) => ({ value: s.id, label: s.name, icon: <span className="size-2.5 rounded-full" style={{ backgroundColor: s.color }} /> }))}
        searchable={false}
        trigger={<Chip label="Etapa" count={filters.statusIds.length} />}
      />
      <MultiSelect
        values={filters.assigneeIds}
        onChange={(v) => set({ assigneeIds: v })}
        options={[
          { value: "none", label: "Sem responsável" },
          ...people.map((p) => ({ value: p.id, label: p.id === currentUserId ? `${p.name} (você)` : p.name, keywords: p.email })),
        ]}
        searchPlaceholder="Buscar pessoa…"
        trigger={<Chip label="Responsável" count={filters.assigneeIds.length} />}
      />
      <MultiSelect
        values={filters.priorities}
        onChange={(v) => set({ priorities: v as Priority[] })}
        options={PRIORITIES.map((p) => ({ value: p.value, label: p.label, icon: <span className="size-2.5 rounded-full" style={{ backgroundColor: p.color }} /> }))}
        searchable={false}
        trigger={<Chip label="Prioridade" count={filters.priorities.length} />}
      />
      <MultiSelect
        values={filters.tagIds}
        onChange={(v) => set({ tagIds: v })}
        options={tags.map((t) => ({ value: t.id, label: t.name, icon: <span className="size-2.5 rounded-full" style={{ backgroundColor: tagColor(t.color).dot }} /> }))}
        searchPlaceholder="Buscar tag…"
        emptyText="Nenhuma tag criada ainda"
        trigger={<Chip label="Etiquetas" count={filters.tagIds.length} />}
      />
      <Select
        value={filters.due}
        onChange={(v) => set({ due: (v as DueFilter) ?? null })}
        clearable
        options={(Object.keys(DUE_LABEL) as Array<Exclude<DueFilter, null>>).map((k) => ({ value: k, label: DUE_LABEL[k] }))}
        minWidth={180}
        trigger={<Chip label={filters.due ? `Prazo: ${DUE_LABEL[filters.due]}` : "Prazo"} count={filters.due ? 1 : 0} />}
      />

      <label className="ml-1 inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-ink-2">
        <Switch checked={filters.showCompleted} onChange={(v) => set({ showCompleted: v })} label="Mostrar concluídas" />
        Concluídas
      </label>

      {dirty && (
        <button
          type="button"
          onClick={() => onChange({ ...EMPTY_FILTERS, query: filters.query })}
          className="ml-auto inline-flex h-7 items-center gap-1 rounded-md px-2 text-xs font-medium text-ink-2 hover:bg-surface-3"
        >
          <X size={12} /> Limpar filtros
        </button>
      )}
    </div>
  );
}
