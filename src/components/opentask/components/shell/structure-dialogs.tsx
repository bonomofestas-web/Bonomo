import { format, parseISO } from "date-fns";
import { useState, type FormEvent, type ReactNode } from "react";
import { KIND_LABEL, type ListKind, type Tree } from "../../lib/tree-utils";
import { Button } from "../../ux-repositorio/button";
import { DateRangePicker, type DateRange } from "../../ux-repositorio/date-picker";
import { Input } from "../../ux-repositorio/input";
import { Modal } from "../../ux-repositorio/modal";
import { Select, type Option } from "../../ux-repositorio/select";
import { ColorPicker } from "../../ux-repositorio/tags";
import { cn } from "../../ux-repositorio/cn";
import { NODE_ICONS, NodeIcon } from "../../ux-repositorio/node-icons";
import { Tabs } from "../../ux-repositorio/tabs";

const iso = (d: Date | null) => (d ? format(d, "yyyy-MM-dd") : null);

function FormModal({
  open,
  onClose,
  title,
  description,
  submitLabel,
  onSubmit,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  submitLabel: string;
  onSubmit: () => Promise<string | null>;
  children: ReactNode;
}) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setPending(true);
    setError(null);
    const err = await onSubmit();
    setPending(false);
    if (err) setError(err);
    else onClose();
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={title}
      description={description}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancelar
          </Button>
          <Button variant="primary" type="submit" form="structure-form" loading={pending}>
            {submitLabel}
          </Button>
        </>
      }
    >
      <form id="structure-form" onSubmit={submit} className="space-y-4 py-1">
        {children}
        {error && (
          <p role="alert" className="rounded-ui bg-danger-soft px-3 py-2 text-sm text-danger">
            {error}
          </p>
        )}
      </form>
    </Modal>
  );
}

function NameField({ value, onChange, label = "Nome", placeholder }: { value: string; onChange: (v: string) => void; label?: string; placeholder?: string }) {
  return (
    <div className="space-y-1.5">
      <label htmlFor="structure-name" className="text-sm font-medium">
        {label}
      </label>
      <Input id="structure-name" value={value} onChange={(e) => onChange(e.target.value)} autoFocus maxLength={80} placeholder={placeholder} />
    </div>
  );
}

/* ───────────── Espaço ───────────── */
export function SpaceDialog({
  open,
  onClose,
  initial,
  venues,
  defaultVenueId,
  onSubmit,
}: {
  open: boolean;
  onClose: () => void;
  initial?: { name: string; color: string };
  /** F5: unidades onde o espaço pode ser criado (só na criação). */
  venues?: Array<{ id: string; name: string }>;
  defaultVenueId?: string;
  onSubmit: (v: { name: string; color: string; venueId: string }) => Promise<string | null>;
}) {
  const [name, setName] = useState(initial?.name ?? "");
  const [color, setColor] = useState(initial?.color ?? "indigo");
  const [venueId, setVenueId] = useState(defaultVenueId ?? (venues?.length === 1 ? venues[0].id : ""));
  const venueOptions: Option[] = (venues ?? []).map((v) => ({ value: v.id, label: v.name }));
  return (
    <FormModal
      open={open}
      onClose={onClose}
      title={initial ? "Editar espaço" : "Novo espaço"}
      description="Um espaço agrupa pastas e listas de uma unidade."
      submitLabel={initial ? "Salvar" : "Criar espaço"}
      onSubmit={() => (!initial && venues && !venueId ? Promise.resolve("Escolha a unidade.") : onSubmit({ name, color, venueId }))}
    >
      {!initial && venues && venues.length > 1 && (
        <div className="space-y-1.5">
          <p className="text-sm font-medium">Unidade</p>
          <Select value={venueId} onChange={(v) => setVenueId(v ?? "")} options={venueOptions} placeholder="Escolher unidade…" ariaLabel="Unidade" />
        </div>
      )}
      <NameField value={name} onChange={setName} placeholder="Ex.: Campanhas de verão" />
      <div className="space-y-1.5">
        <p className="text-sm font-medium">Cor</p>
        <ColorPicker value={color} onChange={setColor} />
      </div>
    </FormModal>
  );
}

/* ───────────── Aparência (cor + ícone) de espaço, pasta ou lista ───────────── */
export function AppearanceDialog({
  open,
  onClose,
  title,
  initial,
  allowNoColor,
  fallbackIcon,
  onSubmit,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  initial: { color: string | null; icon: string | null };
  allowNoColor: boolean;
  fallbackIcon: string;
  onSubmit: (v: { color: string | null; icon: string | null }) => Promise<string | null>;
}) {
  const [color, setColor] = useState<string | null>(initial.color);
  const [icon, setIcon] = useState<string | null>(initial.icon);
  return (
    <FormModal open={open} onClose={onClose} title={title} description="Escolha um ícone e uma cor para reconhecer de relance." submitLabel="Salvar" onSubmit={() => onSubmit({ color, icon })}>
      <div className="space-y-1.5">
        <p className="text-sm font-medium">Cor</p>
        <div className="flex flex-wrap items-center gap-2">
          {allowNoColor && (
            <button
              type="button"
              onClick={() => setColor(null)}
              aria-pressed={color === null}
              className={cn("h-7 rounded-full border px-2.5 text-xs", color === null ? "border-accent bg-accent-soft text-accent" : "border-line text-ink-2 hover:bg-surface-2")}
            >
              Sem cor
            </button>
          )}
          <ColorPicker value={color ?? ""} onChange={setColor} />
        </div>
      </div>
      <div className="space-y-1.5">
        <p className="text-sm font-medium">Ícone</p>
        <div className="grid max-h-56 grid-cols-8 gap-1 overflow-y-auto rounded-ui border border-line p-1.5" role="radiogroup" aria-label="Ícone">
          <button
            type="button"
            role="radio"
            aria-checked={icon === null}
            aria-label="Padrão"
            title="Padrão"
            onClick={() => setIcon(null)}
            className={cn("grid size-9 place-items-center rounded-md border text-[10px] text-ink-3", icon === null ? "border-accent bg-accent-soft" : "border-transparent hover:bg-surface-2")}
          >
            Auto
          </button>
          {Object.entries(NODE_ICONS).map(([key, { label }]) => (
            <button
              key={key}
              type="button"
              role="radio"
              aria-checked={icon === key}
              aria-label={label}
              title={label}
              onClick={() => setIcon(key)}
              className={cn("grid size-9 place-items-center rounded-md border", icon === key ? "border-accent bg-accent-soft" : "border-transparent hover:bg-surface-2")}
            >
              <NodeIcon icon={key} color={color} size={17} />
            </button>
          ))}
        </div>
      </div>
      <div className="flex items-center gap-2 rounded-ui bg-surface-2 px-3 py-2 text-sm text-ink-2">
        <NodeIcon icon={icon} color={color} fallback={fallbackIcon} size={16} /> Pré-visualização
      </div>
    </FormModal>
  );
}

/* ───────────── Pasta ───────────── */
export function FolderDialog({ open, onClose, onSubmit }: { open: boolean; onClose: () => void; onSubmit: (name: string) => Promise<string | null> }) {
  const [name, setName] = useState("");
  return (
    <FormModal open={open} onClose={onClose} title="Nova pasta" submitLabel="Criar pasta" onSubmit={() => onSubmit(name)}>
      <NameField value={name} onChange={setName} placeholder="Ex.: Campanhas 2026" />
    </FormModal>
  );
}

/* ───────────── Lista (criar/editar) ───────────── */
export type ListFormValue = { name: string; kind: ListKind; startsOn: string | null; endsOn: string | null };

export function ListDialog({
  open,
  onClose,
  initial,
  onSubmit,
}: {
  open: boolean;
  onClose: () => void;
  initial?: ListFormValue;
  onSubmit: (v: ListFormValue) => Promise<string | null>;
}) {
  const [name, setName] = useState(initial?.name ?? "");
  const [kind, setKind] = useState<ListKind>(initial?.kind ?? "normal");
  const [range, setRange] = useState<DateRange>({
    start: initial?.startsOn ? parseISO(initial.startsOn) : null,
    end: initial?.endsOn ? parseISO(initial.endsOn) : null,
  });

  return (
    <FormModal
      open={open}
      onClose={onClose}
      title={initial ? "Editar lista" : "Nova lista"}
      description="Uma lista reúne as tarefas de uma campanha ou de um projeto."
      submitLabel={initial ? "Salvar" : "Criar lista"}
      onSubmit={() => onSubmit({ name, kind, startsOn: iso(range.start), endsOn: kind === "sazonal" ? iso(range.end) : null })}
    >
      <NameField value={name} onChange={setName} placeholder="Ex.: Dia das Crianças 2026" />
      <div className="space-y-1.5">
        <p className="text-sm font-medium">Tipo</p>
        <Tabs
          variant="pill"
          value={kind}
          onChange={setKind}
          tabs={(["normal", "sazonal", "perpetua"] as ListKind[]).map((k) => ({ id: k, label: KIND_LABEL[k] }))}
        />
        <p className="text-xs text-ink-3">
          {kind === "normal" && "Lista comum, sem período definido."}
          {kind === "sazonal" && "Campanha com início e fim (ex.: Dia das Crianças)."}
          {kind === "perpetua" && "Campanha contínua, sem data de término (ex.: conteúdo sempre ativo)."}
        </p>
      </div>
      {kind === "sazonal" && (
        <div className="space-y-1.5">
          <p className="text-sm font-medium">Período</p>
          <DateRangePicker value={range} onChange={setRange} placeholder="Escolher início e fim" />
        </div>
      )}
    </FormModal>
  );
}

/* ───────────── Mover ───────────── */
export function MoveDialog({
  open,
  onClose,
  tree,
  node,
  nodeId,
  onSubmit,
}: {
  open: boolean;
  onClose: () => void;
  tree: Tree;
  node: "folder" | "list";
  nodeId: string;
  onSubmit: (dest: { spaceId: string; folderId: string | null }) => Promise<string | null>;
}) {
  const options: Option[] = [];
  for (const s of tree.spaces) {
    options.push({ value: `space:${s.id}`, label: s.name, description: "Espaço" });
    if (node === "list") {
      for (const f of tree.folders.filter((f) => f.spaceId === s.id)) {
        options.push({ value: `folder:${f.id}`, label: `${s.name} / ${f.name}`, description: "Pasta" });
      }
    }
  }
  const [dest, setDest] = useState<string | null>(null);
  void nodeId;

  return (
    <FormModal
      open={open}
      onClose={onClose}
      title={node === "folder" ? "Mover pasta" : "Mover lista"}
      submitLabel="Mover"
      onSubmit={async () => {
        if (!dest) return "Escolha o destino.";
        const [kind, id] = dest.split(":");
        if (kind === "space") return onSubmit({ spaceId: id, folderId: null });
        const folder = tree.folders.find((f) => f.id === id);
        return onSubmit({ spaceId: folder?.spaceId ?? "", folderId: id });
      }}
    >
      <div className="space-y-1.5">
        <p className="text-sm font-medium">Destino</p>
        <Select value={dest} onChange={setDest} options={options} searchable placeholder="Escolher espaço ou pasta…" ariaLabel="Destino" />
      </div>
    </FormModal>
  );
}
