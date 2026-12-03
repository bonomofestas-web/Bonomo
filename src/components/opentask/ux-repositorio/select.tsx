import { Check, ChevronDown, Plus, Search } from "lucide-react";
import { useEffect, useId, useMemo, useRef, useState, type ComponentProps, type KeyboardEvent, type ReactElement, type ReactNode } from "react";
import type { Placement } from "@floating-ui/react";
import { cn } from "./cn";
import { Popover } from "./popover";

export type Option<V extends string = string> = {
  value: V;
  label: string;
  icon?: ReactNode;
  description?: string;
  disabled?: boolean;
  /** Texto extra considerado na busca. */
  keywords?: string;
};

export function normalize(s: string) {
  return s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
}

/* ───────────── Núcleo: lista com busca e teclado ───────────── */
export function ListboxPanel<V extends string>({
  options,
  selected,
  onPick,
  multiple,
  searchable,
  searchPlaceholder = "Buscar…",
  onCreate,
  createLabel = (q) => `Criar “${q}”`,
  emptyText = "Nada encontrado",
  footer,
  header,
}: {
  options: Array<Option<V>>;
  selected: V[];
  onPick: (o: Option<V>) => void;
  multiple?: boolean;
  searchable?: boolean;
  searchPlaceholder?: string;
  onCreate?: (query: string) => void;
  createLabel?: (query: string) => string;
  emptyText?: string;
  footer?: ReactNode;
  header?: ReactNode;
}) {
  const uid = useId();
  const [query, setQuery] = useState("");
  // Começa destacando a opção já selecionada (ou a primeira).
  const [active, setActive] = useState(() => Math.max(0, options.findIndex((o) => selected.includes(o.value))));
  const listRef = useRef<HTMLUListElement>(null);

  const q = normalize(query.trim());
  const filtered = useMemo(
    () => (q ? options.filter((o) => normalize(`${o.label} ${o.keywords ?? ""}`).includes(q)) : options),
    [options, q],
  );
  const canCreate = !!onCreate && query.trim().length > 0 && !options.some((o) => normalize(o.label) === q);
  const total = filtered.length + (canCreate ? 1 : 0);
  const activeIdx = Math.min(active, Math.max(total - 1, 0));

  useEffect(() => {
    listRef.current?.querySelector(`[data-idx="${activeIdx}"]`)?.scrollIntoView({ block: "nearest" });
  }, [activeIdx]);

  function commit(i: number) {
    if (i < filtered.length) {
      const o = filtered[i];
      if (o && !o.disabled) onPick(o);
    } else if (canCreate) {
      onCreate?.(query.trim());
      setQuery("");
    }
  }

  function onKeyDown(e: KeyboardEvent) {
    if (total === 0) return;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActive((activeIdx + 1) % total);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive((activeIdx - 1 + total) % total);
    } else if (e.key === "Home") {
      e.preventDefault();
      setActive(0);
    } else if (e.key === "End") {
      e.preventDefault();
      setActive(total - 1);
    } else if (e.key === "Enter") {
      e.preventDefault();
      commit(activeIdx);
    }
  }

  return (
    <div
      onKeyDown={onKeyDown}
      tabIndex={searchable ? -1 : 0}
      className="flex max-h-[inherit] min-w-[inherit] flex-col outline-none"
      aria-label="Opções"
    >
      {searchable && (
        <div className="flex items-center gap-2 border-b border-line px-3">
          <Search size={14} className="shrink-0 text-ink-3" />
          <input
            autoFocus
            role="combobox"
            aria-expanded
            aria-controls={`${uid}-list`}
            aria-activedescendant={total ? `${uid}-opt-${activeIdx}` : undefined}
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setActive(0);
            }}
            placeholder={searchPlaceholder}
            className="h-9 w-full bg-transparent text-sm outline-none placeholder:text-ink-3"
          />
        </div>
      )}
      {header}
      <ul
        ref={listRef}
        id={`${uid}-list`}
        role="listbox"
        aria-multiselectable={multiple || undefined}
        className="min-h-0 flex-1 overflow-auto p-1"
      >
        {filtered.map((o, i) => {
          const isSel = selected.includes(o.value);
          return (
            <li
              key={o.value}
              id={`${uid}-opt-${i}`}
              data-idx={i}
              role="option"
              aria-selected={isSel}
              aria-disabled={o.disabled || undefined}
              onMouseMove={() => setActive(i)}
              onClick={() => commit(i)}
              className={cn(
                "flex cursor-pointer items-center gap-2 rounded-md px-2.5 py-1.5 text-[13px] font-medium",
                i === activeIdx && "bg-accent-soft",
                isSel && "font-bold text-accent",
                o.disabled && "cursor-not-allowed opacity-40",
              )}
            >
              {o.icon && <span className="grid shrink-0 place-items-center">{o.icon}</span>}
              <span className="min-w-0 flex-1">
                <span className="block truncate text-ink">{o.label}</span>
                {o.description && <span className="block truncate text-xs text-ink-3">{o.description}</span>}
              </span>
              {isSel && <Check size={14} className="shrink-0 text-accent" />}
            </li>
          );
        })}
        {canCreate && (
          <li
            id={`${uid}-opt-${filtered.length}`}
            data-idx={filtered.length}
            role="option"
            aria-selected={false}
            onMouseMove={() => setActive(filtered.length)}
            onClick={() => commit(filtered.length)}
            className={cn(
              "flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-sm font-medium text-accent",
              filtered.length === activeIdx && "bg-accent-soft",
            )}
          >
            <Plus size={14} />
            {createLabel(query.trim())}
          </li>
        )}
        {total === 0 && <li className="px-3 py-6 text-center text-sm text-ink-3">{emptyText}</li>}
      </ul>
      {footer}
    </div>
  );
}

/* ───────────── Gatilho padrão ───────────── */
function FieldTrigger({
  children,
  placeholder,
  empty,
  className,
  ariaLabel,
  ...rest
}: Omit<ComponentProps<"button">, "children"> & {
  children?: ReactNode;
  placeholder: string;
  empty: boolean;
  ariaLabel?: string;
}) {
  // `rest` traz ref, onClick e atributos do Popover (precisa ir no <button>).
  return (
    <button
      type="button"
      {...rest}
      aria-label={ariaLabel}
      className={cn(
        "flex h-9 w-full items-center justify-between gap-2 rounded-ui border border-line bg-[var(--adm-bg-input)] px-3 text-left text-[13px] font-semibold transition",
        "hover:border-accent focus-visible:border-line-strong data-[open]:border-accent data-[open]:ring-2 data-[open]:ring-accent-soft disabled:opacity-50",
        className,
      )}
    >
      <span className={cn("flex min-w-0 flex-1 items-center gap-2 truncate", empty && "text-ink-3")}>
        {empty ? placeholder : children}
      </span>
      <ChevronDown size={14} className="shrink-0 text-ink-3" />
    </button>
  );
}

type CommonProps<V extends string> = {
  options: Array<Option<V>>;
  placeholder?: string;
  searchable?: boolean;
  searchPlaceholder?: string;
  onCreate?: (query: string) => void;
  createLabel?: (q: string) => string;
  disabled?: boolean;
  className?: string;
  ariaLabel?: string;
  placement?: Placement;
  /** Gatilho personalizado (ex.: uma célula de tabela). Recebe só o elemento. */
  trigger?: ReactElement<Record<string, unknown>>;
  footer?: ReactNode;
  minWidth?: number;
  emptyText?: string;
};

/* ───────────── Select (escolha única) ───────────── */
export function Select<V extends string>({
  value,
  onChange,
  options,
  placeholder = "Selecionar…",
  searchable,
  searchPlaceholder,
  onCreate,
  createLabel,
  disabled,
  className,
  ariaLabel,
  placement,
  trigger,
  footer,
  minWidth = 220,
  emptyText,
  clearable,
}: CommonProps<V> & { value: V | null; onChange: (v: V | null) => void; clearable?: boolean }) {
  const current = options.find((o) => o.value === value);
  return (
    <Popover
      placement={placement}
      minWidth={minWidth}
      disabled={disabled}
      trigger={
        trigger ?? (
          <FieldTrigger placeholder={placeholder} empty={!current} className={className} disabled={disabled} ariaLabel={ariaLabel}>
            {current?.icon}
            {current?.label}
          </FieldTrigger>
        )
      }
    >
      {({ close }) => (
        <ListboxPanel
          options={options}
          selected={value ? [value] : []}
          searchable={searchable}
          searchPlaceholder={searchPlaceholder}
          onCreate={onCreate}
          createLabel={createLabel}
          emptyText={emptyText}
          footer={footer}
          onPick={(o) => {
            onChange(clearable && o.value === value ? null : o.value);
            close();
          }}
        />
      )}
    </Popover>
  );
}

/* ───────────── MultiSelect ───────────── */
export function MultiSelect<V extends string>({
  values,
  onChange,
  options,
  placeholder = "Selecionar…",
  searchable = true,
  searchPlaceholder,
  onCreate,
  createLabel,
  disabled,
  className,
  ariaLabel,
  placement,
  trigger,
  footer,
  minWidth = 240,
  emptyText,
}: CommonProps<V> & { values: V[]; onChange: (v: V[]) => void }) {
  const chosen = options.filter((o) => values.includes(o.value));
  const label =
    chosen.length <= 2 ? chosen.map((o) => o.label).join(", ") : `${chosen[0].label} +${chosen.length - 1}`;
  return (
    <Popover
      placement={placement}
      minWidth={minWidth}
      disabled={disabled}
      trigger={
        trigger ?? (
          <FieldTrigger placeholder={placeholder} empty={chosen.length === 0} className={className} disabled={disabled} ariaLabel={ariaLabel}>
            {label}
          </FieldTrigger>
        )
      }
    >
      <ListboxPanel
        multiple
        options={options}
        selected={values}
        searchable={searchable}
        searchPlaceholder={searchPlaceholder}
        onCreate={onCreate}
        createLabel={createLabel}
        emptyText={emptyText}
        footer={footer}
        onPick={(o) => onChange(values.includes(o.value) ? values.filter((v) => v !== o.value) : [...values, o.value])}
      />
    </Popover>
  );
}

/** Select com busca e opção "Criar novo". */
export function Combobox<V extends string>(props: Parameters<typeof Select<V>>[0]) {
  return <Select<V> searchable {...props} />;
}
