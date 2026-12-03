import { format } from "date-fns";
import { ptBR } from "date-fns/locale";
import { Archive, ArchiveRestore, Trash2 } from "lucide-react";
import { useRouter } from "../../shims/next-navigation";
import { useState, useTransition } from "react";
import type { ArchivedItem } from "../../lib/tree";
import { Button } from "../../ux-repositorio/button";
import { EmptyState } from "../../ux-repositorio/display";
import { ConfirmDialog } from "../../ux-repositorio/modal";
import { useToast } from "../../ux-repositorio/toast";
import { driveApi } from "../../shims/drive-api";
import { deleteArchivedTaskAction, deleteNodeAction, restoreNodeAction, restoreTaskAction } from "../structure-actions";

export function ArchiveView({ workspaceId, items, canDelete }: { workspaceId: string; items: ArchivedItem[]; canDelete: boolean }) {
  const router = useRouter();
  const toast = useToast();
  const [pending, start] = useTransition();
  const [toDelete, setToDelete] = useState<ArchivedItem | null>(null);

  const restore = (it: ArchivedItem) =>
    start(async () => {
      const r = it.node === "task" ? await restoreTaskAction(workspaceId, it.id) : await restoreNodeAction(workspaceId, it.node, it.id);
      toast.show(r.ok ? { title: `“${it.name}” foi restaurado`, tone: "success" } : { title: r.error, tone: "error" });
      if (r.ok) router.refresh();
    });

  return (
    <div className="mx-auto max-w-3xl space-y-6 px-8 py-10">
      <header>
        <h1 className="text-[1.3rem] font-extrabold tracking-[-0.02em]">Arquivados</h1>
        <p className="text-sm text-ink-2">Espaços, pastas, listas e tarefas que foram arquivados. Restaure quando precisar ou exclua de vez.</p>
      </header>

      {items.length === 0 ? (
        <EmptyState icon={<Archive size={22} />} title="Nada arquivado" description="Quando você arquivar um espaço, pasta, lista ou tarefa, ele aparece aqui." />
      ) : (
        <div className="divide-y divide-line overflow-hidden rounded-xl border border-line bg-surface" role="list">
          {items.map((it) => (
            <div key={`${it.node}-${it.id}`} role="listitem" data-testid="archived-item" className="flex items-center gap-3 px-4 py-3">
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium">{it.name}</p>
                <p className="text-xs text-ink-3">
                  {it.parent} · arquivado em {format(new Date(it.archivedAt), "d MMM yyyy", { locale: ptBR })}
                </p>
              </div>
              <Button size="sm" leftIcon={<ArchiveRestore size={14} />} onClick={() => restore(it)} disabled={pending}>
                Restaurar
              </Button>
              {canDelete && (
                <Button size="sm" variant="ghost" className="text-danger hover:bg-danger-soft" leftIcon={<Trash2 size={14} />} onClick={() => setToDelete(it)}>
                  Excluir
                </Button>
              )}
            </div>
          ))}
        </div>
      )}

      <ConfirmDialog
        open={!!toDelete}
        onClose={() => setToDelete(null)}
        title={`Excluir “${toDelete?.name}” para sempre?`}
        description="Tudo que está dentro (listas, tarefas, comentários e anexos) será apagado e não poderá ser recuperado."
        confirmLabel="Excluir definitivamente"
        danger
        onConfirm={() =>
          toDelete &&
          start(async () => {
            const r = toDelete.node === "task" ? await deleteArchivedTaskAction(workspaceId, toDelete.id) : await deleteNodeAction(workspaceId, toDelete.node, toDelete.id);
            // excluído de vez: apaga também as mídias do armazenamento
            if (r.ok) void driveApi("purge-files", { body: { ws: workspaceId } });
            toast.show(r.ok ? { title: "Excluído definitivamente", tone: "success" } : { title: r.error, tone: "error" });
            if (r.ok) router.refresh();
          })
        }
      />
    </div>
  );
}
