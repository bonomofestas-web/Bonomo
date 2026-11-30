import { ArrowLeft, Plus, Trash2, X } from "lucide-react";
import { useState } from "react";
import type { FieldConfig, FieldDef, FieldOption, FieldType } from "../../lib/tasks-logic";
import { Button, IconButton } from "../../ux-repositorio/button";
import { FIELD_TYPES, fieldTypeMeta } from "../../ux-repositorio/field-types";
import { Input } from "../../ux-repositorio/input";
import { ConfirmDialog, Modal } from "../../ux-repositorio/modal";
import { MultiSelect } from "../../ux-repositorio/select";
import { TAG_COLORS, tagColor } from "../../ux-repositorio/tag-colors";
import { useTasksStore } from "../views/tasks-store";

const newId = () => crypto.randomUUID().slice(0, 8);

/** Editor das opções (seleção única/múltipla): nome + cor, adicionar e remover. */
function OptionsEditor({ options, onChange }: { options: FieldOption[]; onChange: (o: FieldOption[]) => void }) {
  const [name, setName] = useState("");
  const add = () => {
    const n = name.trim();
    if (!n || options.some((o) => o.name.toLowerCase() === n.toLowerCase())) return;
    onChange([...options, { id: newId(), name: n, color: TAG_COLORS[options.length % TAG_COLORS.length].key }]);
    setName("");
  };
  return (
    <div className="space-y-2">
      <ul className="space-y-1">
        {options.map((o, i) => (
          <li key={o.id} className="flex items-center gap-2">
            <button
              type="button"
              aria-label={`Trocar a cor de ${o.name}`}
              title="Trocar cor"
              onClick={() => {
                const idx = TAG_COLORS.findIndex((c) => c.key === o.color);
                onChange(options.map((x, j) => (j === i ? { ...x, color: TAG_COLORS[(idx + 1) % TAG_COLORS.length].key } : x)));
              }}
              className="size-4 shrink-0 rounded-full ring-2 ring-surface hover:scale-110"
              style={{ backgroundColor: tagColor(o.color).dot }}
            />
            <Input
              size="sm"
              aria-label={`Opção ${i + 1}`}
              defaultValue={o.name}
              maxLength={40}
              onBlur={(e) => {
                const v = e.target.value.trim();
                if (v && v !== o.name) onChange(options.map((x, j) => (j === i ? { ...x, name: v } : x)));
                else e.target.value = o.name;
              }}
            />
            <IconButton label={`Remover ${o.name}`} size="sm" onClick={() => onChange(options.filter((_, j) => j !== i))}>
              <X size={14} />
            </IconButton>
          </li>
        ))}
      </ul>
      <div className="flex items-center gap-2">
        <Input
          size="sm"
          aria-label="Nova opção"
          placeholder="Nova opção…"
          value={name}
          maxLength={40}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && (e.preventDefault(), add())}
        />
        <Button size="sm" onClick={add} leftIcon={<Plus size={14} />} disabled={!name.trim()}>
          Adicionar
        </Button>
      </div>
    </div>
  );
}

function ConfigEditor({ type, config, onChange }: { type: FieldType; config: FieldConfig; onChange: (c: FieldConfig) => void }) {
  const store = useTasksStore();
  if (type === "relation") {
    const lists = store.lists.filter((l) => l.spaceId === store.list.spaceId);
    return (
      <div className="space-y-3 text-sm">
        <div className="space-y-1">
          <span className="text-ink-2">Listas permitidas (vazio = qualquer lista deste Espaço)</span>
          <MultiSelect
            values={config.targetListIds ?? []}
            onChange={(v) => onChange({ ...config, targetListIds: v })}
            options={lists.map((l) => ({ value: l.id, label: l.label }))}
            placeholder="Qualquer lista do Espaço"
            ariaLabel="Listas permitidas"
            searchable
          />
        </div>
        <label className="flex items-center gap-2">
          <span className="w-44 shrink-0 text-ink-2">Nome do lado inverso</span>
          <Input
            size="sm"
            aria-label="Nome do lado inverso"
            placeholder="Ex.: Bugs vinculados"
            maxLength={40}
            defaultValue={config.reverseName ?? ""}
            onBlur={(e) => onChange({ ...config, reverseName: e.target.value.trim() || undefined })}
          />
        </label>
      </div>
    );
  }
  if (type === "number")
    return (
      <label className="flex items-center gap-2 text-sm">
        <span className="w-28 text-ink-2">Unidade (opcional)</span>
        <Input size="sm" aria-label="Unidade" placeholder="Ex.: leads, kg" maxLength={12} defaultValue={config.unit ?? ""} onBlur={(e) => onChange({ ...config, unit: e.target.value.trim() || undefined })} />
      </label>
    );
  if (type === "rating")
    return (
      <label className="flex items-center gap-2 text-sm">
        <span className="w-28 text-ink-2">Máximo de estrelas</span>
        <Input size="sm" aria-label="Máximo de estrelas" type="number" min={3} max={10} defaultValue={config.max ?? 5} onBlur={(e) => onChange({ ...config, max: Math.min(10, Math.max(3, Number(e.target.value) || 5)) })} />
      </label>
    );
  return null;
}

function FieldRow({ field }: { field: FieldDef }) {
  const store = useTasksStore();
  const meta = fieldTypeMeta(field.type);
  const [open, setOpen] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const Icon = meta.icon;
  const editable = meta.hasOptions || field.type === "number" || field.type === "rating" || field.type === "relation";
  return (
    <li className="rounded-xl border border-line bg-surface" data-testid="field-row">
      <div className="flex items-center gap-2 px-3 py-2">
        <Icon size={15} className="shrink-0 text-ink-3" aria-hidden />
        <Input
          size="sm"
          aria-label={`Nome do campo ${field.name}`}
          defaultValue={field.name}
          maxLength={40}
          className="border-transparent bg-transparent hover:border-line"
          onBlur={(e) => {
            const v = e.target.value.trim();
            if (v && v !== field.name) void store.updateField(field.id, { name: v });
            else e.target.value = field.name;
          }}
        />
        <span className="shrink-0 text-xs text-ink-3">{meta.label}</span>
        {editable && (
          <Button size="sm" variant="ghost" onClick={() => setOpen((o) => !o)}>
            {open ? "Fechar" : meta.hasOptions ? `Opções (${field.options.length})` : "Ajustes"}
          </Button>
        )}
        <IconButton label={`Excluir campo ${field.name}`} size="sm" onClick={() => setConfirm(true)}>
          <Trash2 size={14} />
        </IconButton>
      </div>
      {open && (
        <div className="border-t border-line px-3 py-3">
          {meta.hasOptions ? (
            <OptionsEditor options={field.options} onChange={(o) => void store.updateField(field.id, { options: o })} />
          ) : (
            <ConfigEditor type={field.type} config={field.config} onChange={(c) => void store.updateField(field.id, { config: c })} />
          )}
        </div>
      )}
      <ConfirmDialog
        open={confirm}
        onClose={() => setConfirm(false)}
        title={`Excluir o campo “${field.name}”?`}
        description="Os valores preenchidos nas tarefas desta lista serão apagados. Essa ação não pode ser desfeita."
        confirmLabel="Excluir campo"
        danger
        onConfirm={() => void store.deleteField(field.id)}
      />
    </li>
  );
}

/** Escolhe o tipo e cria um campo novo. */
export function NewField({ onDone, initialType }: { onDone: () => void; initialType?: FieldType }) {
  const store = useTasksStore();
  const [type, setType] = useState<FieldType | null>(initialType ?? null);
  const [name, setName] = useState(initialType && initialType !== "select" ? fieldTypeMeta(initialType).label : "");
  const [options, setOptions] = useState<FieldOption[]>([]);
  const [config, setConfig] = useState<FieldConfig>({});
  const [busy, setBusy] = useState(false);
  const meta = type ? fieldTypeMeta(type) : null;

  if (!type || !meta)
    return (
      <div className="space-y-3">
        <p className="text-sm text-ink-2">Escolha o tipo do campo:</p>
        <div className="grid grid-cols-2 gap-2">
          {FIELD_TYPES.map((t) => (
            <button
              key={t.type}
              type="button"
              onClick={() => {
                setType(t.type);
                setName(t.type === "select" ? "" : t.label);
              }}
              className="flex items-start gap-2.5 rounded-xl border border-line p-3 text-left hover:border-accent hover:bg-accent-soft/40"
            >
              <t.icon size={16} className="mt-0.5 shrink-0 text-accent" aria-hidden />
              <span>
                <span className="block text-sm font-medium">{t.label}</span>
                <span className="block text-xs text-ink-3">{t.description}</span>
              </span>
            </button>
          ))}
        </div>
      </div>
    );

  async function create() {
    if (!type || busy) return;
    setBusy(true);
    const f = await store.createField({ name, type, options: meta?.hasOptions ? options : undefined, config });
    setBusy(false);
    if (f) onDone();
  }

  return (
    <div className="space-y-4">
      <button type="button" onClick={() => setType(null)} className="inline-flex items-center gap-1 text-sm text-ink-2 hover:text-ink">
        <ArrowLeft size={14} /> Trocar tipo ({meta.label})
      </button>
      <label className="block space-y-1 text-sm">
        <span className="font-medium">Nome do campo</span>
        <Input aria-label="Nome do campo" autoFocus value={name} maxLength={40} placeholder="Ex.: Canal, Orçamento, Aprovado" onChange={(e) => setName(e.target.value)} />
      </label>
      {meta.hasOptions && (
        <div className="space-y-1 text-sm">
          <span className="font-medium">Opções</span>
          <OptionsEditor options={options} onChange={setOptions} />
        </div>
      )}
      <ConfigEditor type={type} config={config} onChange={setConfig} />
      <div className="flex justify-end">
        <Button variant="primary" onClick={() => void create()} disabled={!name.trim() || busy}>
          Criar campo
        </Button>
      </div>
    </div>
  );
}

/** Gerenciador dos campos personalizados da lista. `startNew` abre direto na criação. */
export function FieldManagerDialog({ open, onClose, startNew }: { open: boolean; onClose: () => void; startNew?: boolean }) {
  const store = useTasksStore();
  const [creating, setCreating] = useState(!!startNew);
  return (
    <Modal open={open} onClose={() => (onClose(), setCreating(false))} size="lg" title="Campos personalizados" description={`Só desta lista: ${store.list.name}`}>
      {creating ? (
        <NewField onDone={() => setCreating(false)} />
      ) : (
        <div className="space-y-3">
          {store.fields.length === 0 ? (
            <p className="rounded-xl border border-dashed border-line p-6 text-center text-sm text-ink-3">Nenhum campo ainda. Crie o primeiro para registrar o que importa nesta lista.</p>
          ) : (
            <ul className="space-y-2">
              {store.fields.map((f) => (
                <FieldRow key={f.id} field={f} />
              ))}
            </ul>
          )}
          <Button leftIcon={<Plus size={14} />} onClick={() => setCreating(true)}>
            Novo campo
          </Button>
        </div>
      )}
    </Modal>
  );
}
