import { startOfDay } from "date-fns";
import { Star } from "lucide-react";
import { useState } from "react";
import type { FieldDef, FieldValue, Person } from "../lib/tasks-logic";
import { Checkbox } from "./checkbox";
import { cn } from "./cn";
import { DatePicker } from "./date-picker";
import { brl } from "./field-types";
import { Input, Textarea } from "./input";
import { UserPicker } from "./pickers";
import { MultiSelect, Select } from "./select";
import { tagColor } from "./tag-colors";
import { TagPill } from "./tags";
import { Avatar } from "./display";

const bare = "h-8! rounded-md! border-transparent bg-transparent px-2 hover:border-line focus:border-line-strong! focus:bg-surface focus:ring-0!";

/** Interpreta "1.234,56", "12,5", "R$ 10" → número. null se vazio; undefined se inválido. */
export function parseNumberInput(raw: string): number | null | undefined {
  const s = raw.replace(/[R$\s]/g, "");
  if (!s) return null;
  const n = Number(s.includes(",") ? s.replace(/\./g, "").replace(",", ".") : s);
  return Number.isFinite(n) ? n : undefined;
}

/** Texto curto para mostrar o valor (uso em tabelas/cartões). */
export function formatFieldValue(field: FieldDef, value: FieldValue | undefined, people: Person[] = []): string {
  if (value === undefined || value === null) return "";
  switch (field.type) {
    case "select":
      return field.options.find((o) => o.id === value)?.name ?? "";
    case "multiselect":
      return (value as string[]).map((id) => field.options.find((o) => o.id === id)?.name).filter(Boolean).join(", ");
    case "people":
      return (value as string[]).map((id) => people.find((p) => p.id === id)?.name).filter(Boolean).join(", ");
    case "relation":
      return "";
    case "checkbox":
      return value ? "Sim" : "Não";
    case "money":
      return brl.format(value as number);
    case "progress":
      return `${value}%`;
    case "rating":
      return `${Number(value)}/5`;
    case "date":
      return new Date(String(value)).toLocaleDateString("pt-BR");
    case "number":
      return `${(value as number).toLocaleString("pt-BR")}${field.config.unit ? ` ${field.config.unit}` : ""}`;
    default:
      return String(value);
  }
}

/** Editor de um campo personalizado, no formato certo para cada tipo. */
export function FieldValueEditor({
  field,
  value,
  onChange,
  people,
  disabled,
  onCreateOption,
  fill,
}: {
  field: FieldDef;
  value: FieldValue | undefined;
  onChange: (v: FieldValue | null) => void;
  people: Person[];
  disabled?: boolean;
  onCreateOption?: (name: string) => Promise<string | null>;
  /** Seleção única: a opção escolhida ocupa a célula inteira (visão em tabela/lista). */
  fill?: boolean;
}) {
  const label = field.name;
  const optionIcon = (color: string) => <span className="size-2.5 rounded-full" style={{ backgroundColor: tagColor(color).dot }} />;
  const options = field.options.map((o) => ({ value: o.id, label: o.name, icon: optionIcon(o.color) }));
  const createProps = onCreateOption
    ? {
        searchable: true,
        searchPlaceholder: "Buscar ou criar opção…",
        createLabel: (q: string) => `Criar opção “${q}”`,
        onCreate: async (name: string) => {
          const id = await onCreateOption(name);
          if (!id) return;
          if (field.type === "multiselect") onChange([...((value as string[]) ?? []), id]);
          else onChange(id);
        },
      }
    : { searchable: true };

  switch (field.type) {
    case "text":
    case "email":
    case "phone":
    case "url": {
      const v = typeof value === "string" ? value : "";
      const href = field.type === "email" ? `mailto:${v}` : field.type === "phone" ? `tel:${v}` : /^https?:\/\//i.test(v) ? v : `https://${v}`;
      return (
        <div className="flex items-center gap-1">
          <Input
            key={v}
            size="sm"
            aria-label={label}
            defaultValue={v}
            readOnly={disabled}
            maxLength={500}
            placeholder={field.type === "email" ? "nome@exemplo.com" : field.type === "url" ? "https://…" : "Vazio"}
            className={bare}
            onBlur={(e) => e.target.value.trim() !== v && onChange(e.target.value.trim() || null)}
            onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
          />
          {v && field.type !== "text" && (
            <a href={href} target="_blank" rel="noreferrer" className="shrink-0 px-1 text-xs text-accent hover:underline">
              Abrir
            </a>
          )}
        </div>
      );
    }
    case "longtext": {
      const v = typeof value === "string" ? value : "";
      return (
        <Textarea
          key={v}
          autoGrow
          aria-label={label}
          defaultValue={v}
          readOnly={disabled}
          maxLength={5000}
          placeholder="Vazio"
          className={cn(bare, "min-h-8! h-auto! py-1.5!")}
          onBlur={(e) => e.target.value !== v && onChange(e.target.value.trim() || null)}
        />
      );
    }
    case "number":
    case "money": {
      const v = typeof value === "number" ? value : null;
      const shown = v === null ? "" : field.type === "money" ? brl.format(v) : String(v).replace(".", ",");
      return (
        <div className="flex items-center gap-1">
          <Input
            key={String(v)}
            size="sm"
            aria-label={label}
            inputMode="decimal"
            defaultValue={shown}
            readOnly={disabled}
            placeholder={field.type === "money" ? "R$ 0,00" : "0"}
            className={bare}
            onFocus={(e) => v !== null && (e.target.value = String(v).replace(".", ","))}
            onBlur={(e) => {
              const n = parseNumberInput(e.target.value);
              if (n === undefined) e.target.value = shown;
              else if (n !== v) onChange(n);
              else e.target.value = shown;
            }}
            onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
          />
          {field.type === "number" && field.config.unit && <span className="shrink-0 text-xs text-ink-3">{field.config.unit}</span>}
        </div>
      );
    }
    case "checkbox":
      return <Checkbox checked={value === true} onChange={(c) => onChange(c)} disabled={disabled} aria-label={label} />;
    case "date":
      return (
        <DatePicker
          value={typeof value === "string" ? new Date(value) : null}
          onChange={(d) => onChange(d ? startOfDay(d).toISOString() : null)}
          disabled={disabled}
          placeholder="Definir data"
          className="h-8 rounded-md border-transparent bg-transparent hover:border-line"
        />
      );
    case "people": {
      const ids = Array.isArray(value) ? (value as string[]) : [];
      return (
        <div className="flex items-center gap-2">
          <UserPicker users={people} values={ids} onChange={(v) => onChange(v.length ? v : null)} disabled={disabled} />
          <span className="flex -space-x-1">
            {people
              .filter((p) => ids.includes(p.id))
              .slice(0, 3)
              .map((p) => (
                <Avatar key={p.id} name={p.name} src={p.avatarUrl} size="xs" />
              ))}
          </span>
        </div>
      );
    }
    case "rating": {
      const max = field.config.max ?? 5;
      const n = typeof value === "number" ? value : 0;
      return (
        <div className="flex items-center gap-0.5" role="radiogroup" aria-label={label}>
          {Array.from({ length: max }, (_, i) => (
            <button
              key={i}
              type="button"
              role="radio"
              aria-checked={n === i + 1}
              aria-label={`${i + 1} de ${max}`}
              disabled={disabled}
              onClick={() => onChange(n === i + 1 ? null : i + 1)}
              className="rounded p-0.5 text-warning hover:scale-110 disabled:cursor-default disabled:hover:scale-100"
            >
              <Star size={16} className={i < n ? "fill-current" : "text-ink-3/50"} />
            </button>
          ))}
        </div>
      );
    }
    case "progress":
      return <ProgressInput label={label} value={typeof value === "number" ? value : 0} filled={typeof value === "number"} disabled={disabled} onCommit={onChange} />;
    case "relation":
      return null; // editado no painel da tarefa (precisa buscar tarefas de outras listas)
    case "select": {
      const current = field.options.find((o) => o.id === value);
      return (
        <Select
          value={typeof value === "string" ? value : null}
          onChange={(v) => onChange(v)}
          clearable
          disabled={disabled}
          placeholder="Escolher…"
          ariaLabel={label}
          options={options}
          {...createProps}
          trigger={
            fill ? (
              <button
                type="button"
                disabled={disabled}
                aria-label={label}
                data-testid="select-fill"
                className={cn("flex h-8 w-full items-center justify-center truncate rounded-md px-3 text-[13px] font-semibold transition-opacity hover:opacity-85 disabled:opacity-70", !current && "border border-dashed border-line text-ink-3 font-normal")}
                style={current ? { backgroundColor: tagColor(current.color).dot, color: "#fff" } : undefined}
              >
                {current ? current.name : "—"}
              </button>
            ) : (
              <button type="button" disabled={disabled} aria-label={label} className="rounded-md hover:opacity-80 disabled:opacity-60">
                {current ? <TagPill name={current.name} color={current.color} /> : <span className="px-1 text-sm text-ink-3">Escolher…</span>}
              </button>
            )
          }
        />
      );
    }
    case "multiselect": {
      const ids = Array.isArray(value) ? (value as string[]) : [];
      const chosen = field.options.filter((o) => ids.includes(o.id));
      return (
        <MultiSelect
          values={ids}
          onChange={(v) => onChange(v.length ? v : null)}
          disabled={disabled}
          ariaLabel={label}
          options={options}
          {...createProps}
          trigger={
            <button type="button" disabled={disabled} aria-label={label} className="flex flex-wrap items-center gap-1 rounded-md hover:opacity-80 disabled:opacity-60">
              {chosen.length ? chosen.map((o) => <TagPill key={o.id} name={o.name} color={o.color} />) : <span className="px-1 text-sm text-ink-3">Escolher…</span>}
            </button>
          }
        />
      );
    }
  }
}

function ProgressInput({ label, value, filled, disabled, onCommit }: { label: string; value: number; filled: boolean; disabled?: boolean; onCommit: (v: number | null) => void }) {
  const [draft, setDraft] = useState<number | null>(null);
  const shown = draft ?? value;
  const commit = () => {
    if (draft !== null && draft !== value) onCommit(draft);
    setDraft(null);
  };
  return (
    <div className="flex items-center gap-2">
      <input
        type="range"
        min={0}
        max={100}
        step={5}
        value={shown}
        disabled={disabled}
        aria-label={label}
        onChange={(e) => setDraft(Number(e.target.value))}
        onPointerUp={commit}
        onKeyUp={commit}
        onBlur={commit}
        style={{ accentColor: "var(--color-accent)" }}
        className="h-1.5 w-32 cursor-pointer"
      />
      <span className={cn("w-10 text-sm tabular-nums", !filled && draft === null && "text-ink-3")}>{shown}%</span>
    </div>
  );
}
