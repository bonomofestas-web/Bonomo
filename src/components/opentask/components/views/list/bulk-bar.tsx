import { useOtVenues } from "../../../lib/venue-context";
import { Flag, FolderInput, Tag as TagIcon, Trash2, UserPlus, X } from "lucide-react";
import type { Task } from "../../../lib/tasks-logic";
import { Button, IconButton } from "../../../ux-repositorio/button";
import { DatePicker } from "../../../ux-repositorio/date-picker";
import { PriorityPicker, StatusPicker, UserPicker } from "../../../ux-repositorio/pickers";
import { TagPicker } from "../../../ux-repositorio/tags";
import { startOfDay } from "date-fns";
import { useTasksStore } from "../tasks-store";

/** Barra flutuante de ações para as tarefas selecionadas. */
export function BulkBar({
  selectedIds,
  onClear,
  onDelete,
}: {
  selectedIds: string[];
  onClear: () => void;
  onDelete: () => void;
}) {
  // F5: arquivar/excluir depende da permissão do membro (Aplicativos > Projetos > Equipe)
  const canDeleteTasks = useOtVenues().perms?.tasks_delete ?? false;
  const store = useTasksStore();
  const selected = store.tasks.filter((t) => selectedIds.includes(t.id));
  const everyone = (pick: (t: Task) => string[]) => {
    if (!selected.length) return [];
    return pick(selected[0]).filter((id) => selected.every((t) => pick(t).includes(id)));
  };

  const assigneesAll = everyone((t) => t.assigneeIds);
  const tagsAll = everyone((t) => t.tagIds);

  return (
    <div
      role="toolbar"
      aria-label="Ações em lote"
      className="absolute bottom-6 left-1/2 z-30 flex -translate-x-1/2 items-center gap-1.5 rounded-2xl border border-line bg-surface px-3 py-2 shadow-pop animate-toast"
    >
      <span className="px-2 text-sm font-semibold" aria-live="polite">
        {selectedIds.length} {selectedIds.length === 1 ? "selecionada" : "selecionadas"}
      </span>
      <span className="h-5 w-px bg-line" />

      <StatusPicker
        statuses={store.statuses}
        value={null}
        onChange={(id) => store.bulkUpdate(selectedIds, { statusId: id })}
        trigger={
          <Button size="sm" variant="ghost" aria-label="Alterar status em lote">
            Status
          </Button>
        }
      />
      <UserPicker
        users={store.people}
        values={assigneesAll}
        onChange={(ids) => {
          for (const id of ids) if (!assigneesAll.includes(id)) store.bulkAssignee(selectedIds, id, "add");
          for (const id of assigneesAll) if (!ids.includes(id)) store.bulkAssignee(selectedIds, id, "remove");
        }}
        trigger={
          <Button size="sm" variant="ghost" leftIcon={<UserPlus size={14} />} aria-label="Atribuir em lote">
            Responsável
          </Button>
        }
      />
      <PriorityPicker
        value={null}
        onChange={(p) => store.bulkUpdate(selectedIds, { priority: p })}
        trigger={
          <Button size="sm" variant="ghost" leftIcon={<Flag size={14} />} aria-label="Prioridade em lote">
            Prioridade
          </Button>
        }
      />
      <DatePicker
        value={null}
        onChange={(d) => store.bulkUpdate(selectedIds, { dueAt: d ? startOfDay(d).toISOString() : null, allDay: true })}
        trigger={
          <Button size="sm" variant="ghost" aria-label="Prazo em lote">
            Prazo
          </Button>
        }
      />
      <TagPicker
        tags={store.tags}
        selectedIds={tagsAll}
        onChange={(ids) => {
          for (const id of ids) if (!tagsAll.includes(id)) store.bulkTag(selectedIds, id, "add");
          for (const id of tagsAll) if (!ids.includes(id)) store.bulkTag(selectedIds, id, "remove");
        }}
        onCreate={async (name, color) => {
          const tag = await store.createTag(name, color);
          if (tag) store.bulkTag(selectedIds, tag.id, "add");
        }}
        trigger={
          <Button size="sm" variant="ghost" leftIcon={<TagIcon size={14} />} aria-label="Etiquetas em lote">
            Etiquetas
          </Button>
        }
      />
      <Button size="sm" variant="ghost" leftIcon={<FolderInput size={14} />} onClick={() => store.requestMove(selectedIds)} aria-label="Mover para lista em lote">
        Mover
      </Button>
      {canDeleteTasks && (
        <Button size="sm" variant="ghost" className="text-danger hover:bg-danger-soft" leftIcon={<Trash2 size={14} />} onClick={onDelete}>
          Arquivar
        </Button>
      )}
      <span className="h-5 w-px bg-line" />
      <IconButton label="Limpar seleção" size="sm" onClick={onClear}>
        <X size={14} />
      </IconButton>
    </div>
  );
}
