import { ArrowDown, ArrowUp, Plus, Trash2, Workflow } from "lucide-react";
import { useState } from "react";
import { DEV_FLOW } from "../../lib/dev-flow";
import type { Status, StatusCategory } from "../../lib/tasks-logic";
import { Button, IconButton } from "../../ux-repositorio/button";
import { Input } from "../../ux-repositorio/input";
import { Modal } from "../../ux-repositorio/modal";
import { Select } from "../../ux-repositorio/select";
import { TAG_COLORS } from "../../ux-repositorio/tag-colors";
import { useTasksStore } from "../views/tasks-store";

const CATEGORIES: Array<{ value: StatusCategory; label: string }> = [
  { value: "todo", label: "Não iniciado" },
  { value: "doing", label: "Em andamento" },
  { value: "done", label: "Concluído" },
];

const PALETTE = TAG_COLORS.map((c) => c.dot);

function StatusRow({ status, first, last, count }: { status: Status; first: boolean; last: boolean; count: number }) {
  const store = useTasksStore();
  const [del, setDel] = useState(false);
  const [target, setTarget] = useState<string | null>(null);
  const others = store.statuses.filter((s) => s.id !== status.id).sort((a, b) => a.position - b.position);
  const nextColor = () => {
    const i = PALETTE.findIndex((c) => c.toLowerCase() === status.color.toLowerCase());
    void store.updateStatus(status.id, { color: PALETTE[(i + 1) % PALETTE.length] });
  };
  return (
    <li className="flex items-center gap-2 rounded-xl border border-line bg-surface px-3 py-2" data-testid="status-row">
      <button
        type="button"
        aria-label={`Trocar a cor de ${status.name}`}
        title="Trocar cor"
        onClick={nextColor}
        className="size-4 shrink-0 rounded-full ring-2 ring-surface hover:scale-110"
        style={{ backgroundColor: status.color }}
      />
      <Input
        size="sm"
        aria-label={`Nome da etapa ${status.name}`}
        defaultValue={status.name}
        maxLength={40}
        className="border-transparent bg-transparent hover:border-line"
        onBlur={(e) => {
          const v = e.target.value.trim();
          if (v && v !== status.name) void store.updateStatus(status.id, { name: v });
          else e.target.value = status.name;
        }}
        onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
      />
      <div className="w-40 shrink-0">
        <Select
          value={status.category}
          onChange={(v) => v && void store.updateStatus(status.id, { category: v as StatusCategory })}
          options={CATEGORIES}
          ariaLabel={`Grupo de ${status.name}`}
        />
      </div>
      <span className="w-8 shrink-0 text-right text-xs text-ink-3" title="Tarefas nesta etapa">
        {count}
      </span>
      <IconButton label={`Subir ${status.name}`} size="sm" disabled={first} onClick={() => void store.moveStatus(status.id, -1)}>
        <ArrowUp size={14} />
      </IconButton>
      <IconButton label={`Descer ${status.name}`} size="sm" disabled={last} onClick={() => void store.moveStatus(status.id, 1)}>
        <ArrowDown size={14} />
      </IconButton>
      <IconButton label={`Excluir etapa ${status.name}`} size="sm" disabled={others.length === 0} onClick={() => setDel(true)}>
        <Trash2 size={14} />
      </IconButton>

      <Modal
        open={del}
        onClose={() => setDel(false)}
        size="sm"
        title={`Excluir “${status.name}”?`}
        description={count > 0 ? `${count} ${count === 1 ? "tarefa está" : "tarefas estão"} nesta etapa. Escolha para onde elas vão.` : "Nenhuma tarefa está nesta etapa."}
        footer={
          <>
            <Button variant="secondary" onClick={() => setDel(false)}>
              Cancelar
            </Button>
            <Button
              variant="danger"
              disabled={!target}
              onClick={async () => {
                if (!target) return;
                if (await store.deleteStatus(status.id, target)) setDel(false);
              }}
            >
              Excluir etapa
            </Button>
          </>
        }
      >
        <Select
          value={target}
          onChange={setTarget}
          options={others.map((s) => ({ value: s.id, label: s.name }))}
          placeholder="Mover as tarefas para…"
          ariaLabel="Mover as tarefas para"
        />
      </Modal>
    </li>
  );
}

/** Gerenciador das etapas (status) da lista. */
export function StatusManagerDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const store = useTasksStore();
  const [name, setName] = useState("");
  const [category, setCategory] = useState<StatusCategory>("doing");
  const sorted = [...store.statuses].sort((a, b) => a.position - b.position);
  const counts = new Map<string, number>();
  for (const t of store.tasks) counts.set(t.statusId, (counts.get(t.statusId) ?? 0) + 1);

  async function add() {
    const n = name.trim();
    if (!n) return;
    const ok = await store.createStatus({ name: n, color: PALETTE[sorted.length % PALETTE.length], category });
    if (ok) setName("");
  }

  return (
    <Modal open={open} onClose={onClose} size="xl" title="Etapas da lista" description={`Os status desta lista: ${store.list.name}. Cada etapa pertence a um grupo (Não iniciado, Em andamento ou Concluído) usado nas visões gerais.`}>
      <div className="space-y-4">
        <ul className="space-y-2">
          {sorted.map((s, i) => (
            <StatusRow key={s.id} status={s} first={i === 0} last={i === sorted.length - 1} count={counts.get(s.id) ?? 0} />
          ))}
        </ul>

        <div className="flex items-center gap-2">
          <Input
            size="sm"
            aria-label="Nova etapa"
            placeholder="Nova etapa…"
            value={name}
            maxLength={40}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && (e.preventDefault(), void add())}
          />
          <div className="w-44 shrink-0">
            <Select value={category} onChange={(v) => v && setCategory(v as StatusCategory)} options={CATEGORIES} ariaLabel="Grupo da nova etapa" />
          </div>
          <Button size="sm" leftIcon={<Plus size={14} />} onClick={() => void add()} disabled={!name.trim()}>
            Adicionar
          </Button>
        </div>

        <div className="rounded-xl bg-surface-2 p-3 text-sm">
          <p className="flex items-center gap-2 font-medium">
            <Workflow size={15} /> Fluxo de desenvolvimento de software
          </p>
          <p className="mt-1 text-xs text-ink-2">{DEV_FLOW.map((s) => s.name).join(" → ")}</p>
          <p className="mt-1 text-xs text-ink-3">Reaproveita as etapas atuais (renomeia “A fazer”, “Em andamento” e “Concluído”) sem perder tarefas.</p>
          <Button size="sm" variant="secondary" className="mt-2" onClick={() => void store.applyDevFlow()}>
            Aplicar este fluxo
          </Button>
        </div>
      </div>
    </Modal>
  );
}
