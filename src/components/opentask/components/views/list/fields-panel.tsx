import { ArrowLeft, GripVertical, Search, X } from "lucide-react";
import { useState } from "react";
import { NewField } from "../../task/field-manager";
import type { FieldType } from "../../../lib/tasks-logic";
import { IconButton } from "../../../ux-repositorio/button";
import { Switch } from "../../../ux-repositorio/checkbox";
import { cn } from "../../../ux-repositorio/cn";
import { FIELD_TYPES, fieldTypeMeta } from "../../../ux-repositorio/field-types";
import { Input } from "../../../ux-repositorio/input";
import { Drawer } from "../../../ux-repositorio/modal";
import { normalize } from "../../../ux-repositorio/select";
import { useTasksStore } from "../tasks-store";
import { COLUMN_ORDER, COLUMNS, type ColumnId, type ViewPrefs } from "./prefs";

/**
 * Painel lateral "Campos" (estilo ClickUp): em "Criar novo" escolhe o tipo e cria um campo da lista;
 * em "Adicionar um existente" liga/desliga e reordena as colunas.
 */
export function FieldsPanel({
  open,
  onClose,
  prefs,
  setPrefs,
  initialTab = "existing",
}: {
  open: boolean;
  onClose: () => void;
  prefs: ViewPrefs;
  setPrefs: (p: Partial<ViewPrefs>) => void;
  initialTab?: "new" | "existing";
}) {
  const store = useTasksStore();
  const [tab, setTab] = useState<"new" | "existing">(initialTab);
  const [q, setQ] = useState("");
  const [creating, setCreating] = useState<FieldType | null>(null);
  const [dragging, setDragging] = useState<ColumnId | null>(null);

  const label = (c: ColumnId) => (c.startsWith("f:") ? (store.fields.find((f) => f.id === c.slice(2))?.name ?? "Campo") : COLUMNS[c as keyof typeof COLUMNS].label);
  const iconOf = (c: ColumnId) => {
    if (!c.startsWith("f:")) return null;
    const f = store.fields.find((x) => x.id === c.slice(2));
    if (!f) return null;
    const I = fieldTypeMeta(f.type).icon;
    return <I size={14} className="text-ink-3" />;
  };
  const allCols: ColumnId[] = [...COLUMN_ORDER, ...store.fields.map((f) => `f:${f.id}` as ColumnId)];
  const shown = prefs.columns.filter((c) => allCols.includes(c));
  const match = (c: ColumnId) => !q.trim() || normalize(label(c)).includes(normalize(q.trim()));
  const hiddenBuiltin = COLUMN_ORDER.filter((c) => !shown.includes(c) && match(c));
  const hiddenFields = store.fields.map((f) => `f:${f.id}` as ColumnId).filter((c) => !shown.includes(c) && match(c));
  const move = (c: ColumnId, to: number) => {
    const next = shown.filter((x) => x !== c);
    next.splice(Math.max(0, Math.min(next.length, to)), 0, c);
    setPrefs({ columns: next });
  };

  const Row = ({ c, on, index }: { c: ColumnId; on: boolean; index?: number }) => (
    <li
      data-testid="fields-panel-row"
      draggable={on}
      onDragStart={() => on && setDragging(c)}
      onDragEnd={() => setDragging(null)}
      onDragOver={(e) => dragging && on && e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault();
        if (dragging && on && index !== undefined && dragging !== c) move(dragging, index);
        setDragging(null);
      }}
      className={cn("flex items-center gap-2 rounded-lg px-2 py-1.5 hover:bg-surface-2", dragging === c && "opacity-50")}
    >
      {on ? <GripVertical size={13} className="shrink-0 cursor-grab text-ink-3" /> : <span className="w-[13px] shrink-0" />}
      <span className="grid size-5 shrink-0 place-items-center">{iconOf(c)}</span>
      <span className={cn("min-w-0 flex-1 truncate text-sm", !on && "text-ink-2")}>{label(c)}</span>
      <Switch checked={on} onChange={(v) => setPrefs({ columns: v ? [...shown, c] : shown.filter((x) => x !== c) })} label={`${on ? "Ocultar" : "Mostrar"} ${label(c)}`} />
    </li>
  );

  return (
    <Drawer open={open} onClose={onClose} width={420} title="Campos">
      <div className="flex min-h-0 flex-1 flex-col" data-testid="fields-panel">
        <header className="flex items-center justify-between border-b border-line px-4 py-3">
          <h2 className="text-[1.05rem] font-extrabold">Campos</h2>
          <IconButton label="Fechar painel de campos" size="sm" onClick={onClose}>
            <X size={15} />
          </IconButton>
        </header>
        <div className="px-4 pt-3">
          <Input size="sm" aria-label="Pesquisar campos" placeholder="Pesquisar campos da tarefa" leftIcon={<Search size={13} />} value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <div role="tablist" className="flex gap-4 border-b border-line px-4 pt-2">
          {(
            [
              ["new", "Criar novo"],
              ["existing", "Adicionar um existente"],
            ] as const
          ).map(([id, text]) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={tab === id}
              onClick={() => {
                setTab(id);
                setCreating(null);
              }}
              className={cn("-mb-px border-b-2 pb-2 text-[13px] font-medium", tab === id ? "border-accent text-ink" : "border-transparent text-ink-3 hover:text-ink")}
            >
              {text}
            </button>
          ))}
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3">
          {tab === "new" ? (
            creating ? (
              <div className="space-y-3">
                <button type="button" onClick={() => setCreating(null)} className="inline-flex items-center gap-1 text-sm text-ink-2 hover:text-ink">
                  <ArrowLeft size={14} /> Escolher outro tipo
                </button>
                <NewField
                  initialType={creating}
                  onDone={() => {
                    setCreating(null);
                    setTab("existing");
                  }}
                />
              </div>
            ) : (
              <ul className="space-y-0.5" data-testid="field-types">
                {FIELD_TYPES.filter((t) => !q.trim() || normalize(`${t.label} ${t.description}`).includes(normalize(q.trim()))).map((t) => (
                  <li key={t.type}>
                    <button type="button" onClick={() => setCreating(t.type)} className="flex w-full items-start gap-2.5 rounded-lg px-2 py-2 text-left hover:bg-surface-2">
                      <t.icon size={16} className="mt-0.5 shrink-0 text-accent" aria-hidden />
                      <span>
                        <span className="block text-sm font-medium">{t.label}</span>
                        <span className="block text-xs text-ink-3">{t.description}</span>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )
          ) : (
            <div className="space-y-4">
              <section aria-label="Mostrados">
                <h3 className="mb-1 flex justify-between px-2 text-xs font-semibold text-ink-3">
                  <span>Mostrados</span>
                  <span>{shown.length + 1}</span>
                </h3>
                <ul>
                  <li className="flex items-center gap-2 rounded-lg px-2 py-1.5 opacity-70">
                    <span className="w-[13px] shrink-0" />
                    <span className="grid size-5 shrink-0 place-items-center text-xs font-semibold text-ink-3">Aa</span>
                    <span className="min-w-0 flex-1 truncate text-sm">Nome da tarefa</span>
                    <Switch checked disabled onChange={() => undefined} label="Nome da tarefa (sempre visível)" />
                  </li>
                  {shown.filter(match).map((c) => (
                    <Row key={c} c={c} on index={shown.indexOf(c)} />
                  ))}
                </ul>
              </section>
              {hiddenBuiltin.length > 0 && (
                <section aria-label="Propriedades">
                  <h3 className="mb-1 flex justify-between px-2 text-xs font-semibold text-ink-3">
                    <span>Propriedades</span>
                    <span>{hiddenBuiltin.length}</span>
                  </h3>
                  <ul>
                    {hiddenBuiltin.map((c) => (
                      <Row key={c} c={c} on={false} />
                    ))}
                  </ul>
                </section>
              )}
              {hiddenFields.length > 0 && (
                <section aria-label="Campos personalizados">
                  <h3 className="mb-1 flex justify-between px-2 text-xs font-semibold text-ink-3">
                    <span>Campos personalizados</span>
                    <span>{hiddenFields.length}</span>
                  </h3>
                  <ul>
                    {hiddenFields.map((c) => (
                      <Row key={c} c={c} on={false} />
                    ))}
                  </ul>
                </section>
              )}
            </div>
          )}
        </div>
      </div>
    </Drawer>
  );
}
