import { FolderPlus, Plus, Trash2 } from "lucide-react";
import { useMemo } from "react";
import {
  CMP_BY_KIND,
  CMP_LABEL,
  cmpNeedsValue,
  emptyNode,
  isNode,
  kindOf,
  newId,
  type Cmp,
  type Condition,
  type FilterField,
  type FilterNode,
  type Kind,
} from "../../../lib/filter-tree";
import { Button, IconButton } from "../../../ux-repositorio/button";
import { Input } from "../../../ux-repositorio/input";
import { PRIORITIES } from "../../../ux-repositorio/priorities";
import { MultiSelect, Select, type Option } from "../../../ux-repositorio/select";
import { useTasksStore } from "../tasks-store";
import { DateField } from "../../../../ui/DateField";

const BUILTIN: Array<{ value: FilterField; label: string }> = [
  { value: "status", label: "Status" },
  { value: "priority", label: "Prioridade" },
  { value: "assignee", label: "Responsável" },
  { value: "tag", label: "Etiqueta" },
  { value: "kind", label: "Tipo de tarefa" },
  { value: "due", label: "Data de vencimento" },
  { value: "start", label: "Data de início" },
  { value: "created", label: "Criada em" },
  { value: "estimate", label: "Estimativa (minutos)" },
  { value: "title", label: "Título" },
];

const DATE_PRESETS: Option[] = [
  { value: "@today", label: "Hoje" },
  { value: "@tomorrow", label: "Amanhã" },
  { value: "@yesterday", label: "Ontem" },
  { value: "@week", label: "Esta semana" },
  { value: "@month", label: "Este mês" },
  { value: "custom", label: "Data específica…" },
];

type Actions = {
  setCondition: (id: string, patch: Partial<Condition>) => void;
  setOp: (id: string, op: "and" | "or") => void;
  remove: (id: string) => void;
  addCondition: (parentId: string) => void;
  addGroup: (parentId: string) => void;
};

/* ───────────── edição imutável da árvore ───────────── */
function mapTree(n: FilterNode, id: string, fn: (x: Condition | FilterNode) => Condition | FilterNode | null): FilterNode {
  return {
    ...n,
    children: n.children
      .map((c) => (c.id === id ? fn(c) : isNode(c) ? mapTree(c, id, fn) : c))
      .filter((c): c is Condition | FilterNode => c !== null),
  };
}
function addTo(n: FilterNode, parentId: string, child: Condition | FilterNode): FilterNode {
  if (n.id === parentId) return { ...n, children: [...n.children, child] };
  return { ...n, children: n.children.map((c) => (isNode(c) ? addTo(c, parentId, child) : c)) };
}

function useFieldOptions() {
  const store = useTasksStore();
  const fields = useMemo<Option[]>(
    () => [...BUILTIN.map((b) => ({ value: b.value as string, label: b.label })), ...store.fields.filter((f) => f.type !== "relation").map((f) => ({ value: `f:${f.id}`, label: f.name }))],
    [store.fields],
  );
  const listOptions = (field: FilterField): Option[] => {
    const me: Option = { value: "@me", label: "Eu" };
    if (field === "status") return store.statuses.map((s) => ({ value: s.id, label: s.name, icon: <span className="size-2.5 rounded-full" style={{ backgroundColor: s.color }} /> }));
    if (field === "priority") return PRIORITIES.filter((p) => p.value !== "none").map((p) => ({ value: p.value, label: p.label }));
    if (field === "assignee") return [me, ...store.people.map((p) => ({ value: p.id, label: p.name }))];
    if (field === "tag") return store.tags.map((t) => ({ value: t.id, label: t.name }));
    if (field === "kind") return [{ value: "task", label: "Tarefa" }, { value: "milestone", label: "Marco" }];
    const f = store.fields.find((x) => x.id === field.slice(2));
    if (f?.type === "people") return [me, ...store.people.map((p) => ({ value: p.id, label: p.name }))];
    return (f?.options ?? []).map((o) => ({ value: o.id, label: o.name }));
  };
  return { fields, listOptions, all: store.fields };
}

function ValueEditor({ c, kind, onChange }: { c: Condition; kind: Kind; onChange: (v: unknown) => void }) {
  const { listOptions } = useFieldOptions();
  if (!cmpNeedsValue(c.cmp)) return <span className="text-xs text-ink-3">sem valor</span>;
  if (kind === "list") {
    return <MultiSelect values={(Array.isArray(c.value) ? (c.value as string[]) : []) as string[]} onChange={onChange} options={listOptions(c.field)} placeholder="Escolher…" ariaLabel="Valores do filtro" />;
  }
  if (kind === "checkbox") {
    return (
      <Select
        value={c.value === false ? "no" : "yes"}
        onChange={(v) => onChange(v !== "no")}
        options={[
          { value: "yes", label: "Sim" },
          { value: "no", label: "Não" },
        ]}
        ariaLabel="Valor"
      />
    );
  }
  if (kind === "number") {
    if (c.cmp === "between") {
      const [a, b] = Array.isArray(c.value) ? (c.value as unknown[]) : [];
      return (
        <div className="flex items-center gap-1.5">
          <Input size="sm" type="number" aria-label="De" value={String(a ?? "")} onChange={(e) => onChange([e.target.value === "" ? "" : Number(e.target.value), b ?? ""])} />
          <span className="text-xs text-ink-3">e</span>
          <Input size="sm" type="number" aria-label="Até" value={String(b ?? "")} onChange={(e) => onChange([a ?? "", e.target.value === "" ? "" : Number(e.target.value)])} />
        </div>
      );
    }
    return <Input size="sm" type="number" aria-label="Valor" value={String(c.value ?? "")} onChange={(e) => onChange(e.target.value === "" ? "" : Number(e.target.value))} />;
  }
  if (kind === "date") {
    const dateInput = (v: unknown, set: (x: string) => void, label: string) => (
      <DateField aria-label={label} title={label} value={typeof v === "string" && /^\d{4}-\d{2}-\d{2}/.test(v) ? v.slice(0, 10) : ""} onChange={(e) => set(e.target.value)} className="h-7 rounded-ui border border-line-strong bg-surface px-2 text-[13px]" />
    );
    if (c.cmp === "between") {
      const [a, b] = Array.isArray(c.value) ? (c.value as unknown[]) : [];
      return (
        <div className="flex items-center gap-1.5">
          {dateInput(a, (x) => onChange([x, b ?? ""]), "De")}
          <span className="text-xs text-ink-3">e</span>
          {dateInput(b, (x) => onChange([a ?? "", x]), "Até")}
        </div>
      );
    }
    const preset = typeof c.value === "string" && c.value.startsWith("@") ? c.value : "custom";
    return (
      <div className="flex items-center gap-1.5">
        <Select value={preset} onChange={(v) => v && onChange(v === "custom" ? "" : v)} options={DATE_PRESETS} ariaLabel="Período" />
        {preset === "custom" && dateInput(c.value, (x) => onChange(x), "Data")}
      </div>
    );
  }
  return <Input size="sm" aria-label="Valor" placeholder="Texto…" value={String(c.value ?? "")} onChange={(e) => onChange(e.target.value)} />;
}

function ConditionRow({ c, lead, act }: { c: Condition; lead: React.ReactNode; act: Actions }) {
  const { fields, all } = useFieldOptions();
  const kind = kindOf(c.field, all);
  const cmps = CMP_BY_KIND[kind];
  return (
    <div className="grid grid-cols-[64px_minmax(130px,1fr)_minmax(130px,1fr)_minmax(180px,1.4fr)_28px] items-center gap-2" data-testid="filter-condition">
      <div className="text-right text-xs text-ink-3">{lead}</div>
      <Select
        value={c.field}
        onChange={(v) => {
          if (!v) return;
          const nk = kindOf(v as FilterField, all);
          act.setCondition(c.id, { field: v as FilterField, cmp: CMP_BY_KIND[nk][0], value: nk === "list" ? [] : undefined });
        }}
        options={fields}
        searchable
        ariaLabel="Campo do filtro"
      />
      <Select value={c.cmp} onChange={(v) => v && act.setCondition(c.id, { cmp: v as Cmp })} options={cmps.map((x) => ({ value: x, label: CMP_LABEL[x] }))} ariaLabel="Condição" />
      <ValueEditor c={c} kind={kind} onChange={(v) => act.setCondition(c.id, { value: v })} />
      <IconButton label="Remover condição" size="sm" onClick={() => act.remove(c.id)}>
        <Trash2 size={13} />
      </IconButton>
    </div>
  );
}

function NodeEditor({ node, act, root }: { node: FilterNode; act: Actions; root?: boolean }) {
  return (
    <div className={root ? "space-y-2" : "space-y-2 rounded-xl border border-line bg-surface-2/50 p-3"} data-testid={root ? "filter-root" : "filter-group"}>
      {node.children.map((child, i) => {
        const lead =
          i === 0 ? (
            "Onde"
          ) : i === 1 ? (
            <Select
              value={node.op}
              onChange={(v) => v && act.setOp(node.id, v as "and" | "or")}
              options={[
                { value: "and", label: "E" },
                { value: "or", label: "OU" },
              ]}
              ariaLabel="Combinar com"
            />
          ) : (
            <span className="font-medium">{node.op === "and" ? "E" : "OU"}</span>
          );
        return isNode(child) ? (
          <div key={child.id} className="grid grid-cols-[64px_1fr_28px] items-start gap-2">
            <div className="pt-3 text-right text-xs text-ink-3">{lead}</div>
            <NodeEditor node={child} act={act} />
            <IconButton label="Remover grupo" size="sm" className="mt-2" onClick={() => act.remove(child.id)}>
              <Trash2 size={13} />
            </IconButton>
          </div>
        ) : (
          <ConditionRow key={child.id} c={child} lead={lead} act={act} />
        );
      })}
      <div className="flex flex-wrap gap-2 pl-[72px]">
        <Button size="sm" variant="ghost" leftIcon={<Plus size={13} />} onClick={() => act.addCondition(node.id)}>
          Adicionar filtro
        </Button>
        <Button size="sm" variant="ghost" leftIcon={<FolderPlus size={13} />} onClick={() => act.addGroup(node.id)}>
          Adicionar grupo de filtros
        </Button>
      </div>
    </div>
  );
}

/** Filtro avançado: condições combinadas com E/OU e grupos aninhados (como no ClickUp). */
export function FilterPanel({ tree, onChange }: { tree: FilterNode; onChange: (n: FilterNode) => void }) {
  const act: Actions = {
    setCondition: (id, patch) => onChange(mapTree(tree, id, (x) => (isNode(x) ? x : { ...x, ...patch }))),
    setOp: (id, op) => onChange(id === tree.id ? { ...tree, op } : mapTree(tree, id, (x) => (isNode(x) ? { ...x, op } : x))),
    remove: (id) => onChange(mapTree(tree, id, () => null)),
    addCondition: (parentId) => onChange(addTo(tree, parentId, { id: newId(), field: "status", cmp: "in", value: [] })),
    addGroup: (parentId) => {
      const g = emptyNode("or");
      g.children.push({ id: newId(), field: "status", cmp: "in", value: [] });
      onChange(addTo(tree, parentId, g));
    },
  };
  // a combinação (E/OU) do primeiro nível também pode ser trocada: usa o seletor da 2ª linha
  return (
    <div className="w-[760px] max-w-[92vw] space-y-3 p-4">
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-semibold">Filtro</h3>
        <span className="text-xs text-ink-3">Combine condições com E / OU e crie grupos para filtros mais específicos.</span>
      </div>
      {tree.children.length === 0 && <p className="rounded-xl border border-dashed border-line px-4 py-3 text-sm text-ink-3">Nenhum filtro. Adicione uma condição para começar.</p>}
      <NodeEditor node={tree} act={act} root />
      {tree.children.length > 0 && (
        <div className="flex justify-end">
          <Button size="sm" variant="ghost" className="text-danger hover:bg-danger-soft" leftIcon={<Trash2 size={13} />} onClick={() => onChange(emptyNode("and"))}>
            Limpar filtro
          </Button>
        </div>
      )}
    </div>
  );
}
