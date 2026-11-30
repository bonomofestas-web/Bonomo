import { Tag as TagIcon, X } from "lucide-react";
import { useState, type ReactElement } from "react";
import { cn } from "./cn";
import { MultiSelect, type Option } from "./select";

import { TAG_COLORS, tagColor, type TagColorKey } from "./tag-colors";

export function TagPill({
  name,
  color,
  onRemove,
  size = "sm",
  className,
}: {
  name: string;
  color: string;
  onRemove?: () => void;
  size?: "xs" | "sm";
  className?: string;
}) {
  const c = tagColor(color);
  return (
    <span
      className={cn(
        "inline-flex max-w-full items-center gap-1 rounded-md font-medium whitespace-nowrap",
        size === "xs" ? "px-1.5 py-px text-[11px]" : "px-2 py-0.5 text-xs",
        className,
      )}
      style={{ backgroundColor: c.bg, color: c.fg }}
    >
      <span className="truncate">{name}</span>
      {onRemove && (
        <button
          type="button"
          aria-label={`Remover tag ${name}`}
          onClick={(e) => {
            e.stopPropagation();
            onRemove();
          }}
          className="-mr-0.5 grid size-3.5 place-items-center rounded hover:bg-black/10"
        >
          <X size={10} />
        </button>
      )}
    </span>
  );
}

/** Seletor de cor (grade de bolinhas). */
export function ColorPicker({
  value,
  onChange,
  label = "Cor",
}: {
  value: string;
  onChange: (key: TagColorKey) => void;
  label?: string;
}) {
  return (
    <div role="radiogroup" aria-label={label} className="flex flex-wrap gap-1.5">
      {TAG_COLORS.map((c) => (
        <button
          key={c.key}
          type="button"
          role="radio"
          aria-checked={value === c.key}
          aria-label={c.name}
          title={c.name}
          onClick={() => onChange(c.key)}
          className={cn(
            "size-5 rounded-full ring-offset-2 ring-offset-surface transition",
            value === c.key ? "ring-2 ring-ink" : "hover:scale-110",
          )}
          style={{ backgroundColor: c.dot }}
        />
      ))}
    </div>
  );
}

export type TagData = { id: string; name: string; color: string };

/**
 * Seletor de tags (várias) com busca e criação na hora.
 * `onCreate` recebe o nome e a cor escolhida no rodapé.
 */
export function TagPicker({
  tags,
  selectedIds,
  onChange,
  onCreate,
  trigger,
  placeholder = "Adicionar tag",
}: {
  tags: TagData[];
  selectedIds: string[];
  onChange: (ids: string[]) => void;
  onCreate?: (name: string, color: TagColorKey) => void | Promise<void>;
  trigger?: ReactElement<Record<string, unknown>>;
  placeholder?: string;
}) {
  const [newColor, setNewColor] = useState<TagColorKey>("indigo");

  const options: Array<Option> = tags.map((t) => ({
    value: t.id,
    label: t.name,
    icon: <span className="size-2.5 rounded-full" style={{ backgroundColor: tagColor(t.color).dot }} />,
  }));

  return (
    <MultiSelect
      values={selectedIds}
      onChange={onChange}
      options={options}
      placeholder={placeholder}
      searchPlaceholder="Buscar ou criar tag…"
      createLabel={(q) => `Criar tag “${q}”`}
      onCreate={onCreate ? (q) => void onCreate(q, newColor) : undefined}
      trigger={
        trigger ?? (
          <button
            type="button"
            className="inline-flex h-7 items-center gap-1.5 rounded-md px-2 text-[13px] text-ink-3 hover:bg-surface-2 hover:text-ink"
          >
            <TagIcon size={14} />
            {placeholder}
          </button>
        )
      }
      footer={
        onCreate ? (
          <div className="space-y-1.5 border-t border-line p-2.5">
            <p className="text-xs font-medium text-ink-3">Cor das novas tags</p>
            <ColorPicker value={newColor} onChange={setNewColor} />
          </div>
        ) : undefined
      }
    />
  );
}
