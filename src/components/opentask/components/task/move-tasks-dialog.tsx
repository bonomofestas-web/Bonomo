import { ArrowRight, TriangleAlert } from "lucide-react";
import { useRouter } from "../../shims/next-navigation";
import { useRef, useState } from "react";
import { moveTasksAction, type MoveReport } from "../../routes/list/move-actions";
import { Button } from "../../ux-repositorio/button";
import { Modal } from "../../ux-repositorio/modal";
import { Select } from "../../ux-repositorio/select";
import { Skeleton } from "../../ux-repositorio/display";
import { useToast } from "../../ux-repositorio/toast";
import { useTasksStore } from "../views/tasks-store";

/** Janela "Mover para lista…": escolhe o destino, mostra o que muda/se perde e só então move. */
export function MoveTasksDialog() {
  const store = useTasksStore();
  const ids = store.moveRequest;
  // `key` reinicia o estado a cada novo pedido de mover
  return ids ? <MoveTasksInner key={ids.join(",")} ids={ids} /> : null;
}

function MoveTasksInner({ ids }: { ids: string[] }) {
  const store = useTasksStore();
  const router = useRouter();
  const toast = useToast();
  const [dest, setDest] = useState<string | null>(null);
  const [report, setReport] = useState<MoveReport | null>(null);
  const [loading, setLoading] = useState(false);
  const [moving, setMoving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const seq = useRef(0);

  function choose(next: string | null) {
    setDest(next);
    setReport(null);
    setError(null);
    if (!next) return;
    const mine = ++seq.current;
    setLoading(true);
    void moveTasksAction(store.workspaceId, ids, next, false).then((r) => {
      if (mine !== seq.current) return;
      setLoading(false);
      if (r.ok) setReport(r.report);
      else setError(r.error);
    });
  }
  const count = report?.tasks.length ?? ids.length;
  const withNotes = report?.tasks.filter((t) => t.lost.length > 0 || t.statusChanged) ?? [];
  const lost = report?.lostCount ?? 0;
  const destLabel = store.lists.find((l) => l.id === dest)?.label ?? "";

  async function confirm() {
    if (!dest) return;
    setMoving(true);
    const r = await moveTasksAction(store.workspaceId, ids, dest, true);
    setMoving(false);
    if (!r.ok) return setError(r.error);
    store.detach(ids);
    store.closeMove();
    toast.show({
      title: `${count} ${count === 1 ? "tarefa movida" : "tarefas movidas"} para ${destLabel}`,
      tone: "success",
      action: { label: "Abrir lista", onClick: () => router.push(`/w/${store.workspaceId}/l/${dest}`) },
    });
  }

  return (
    <Modal
      open
      onClose={store.closeMove}
      size="lg"
      title={ids.length === 1 ? "Mover tarefa para outra lista" : `Mover ${ids.length} tarefas para outra lista`}
      description="Tags, campos e etapas são ligados pelo nome na lista de destino. Antes de mover, mostramos o que não tem correspondência."
      footer={
        <>
          <Button variant="secondary" onClick={store.closeMove}>
            Cancelar
          </Button>
          <Button variant={lost > 0 ? "danger" : "primary"} disabled={!dest || loading || !report || moving} loading={moving} onClick={() => void confirm()}>
            {lost > 0 ? "Mover mesmo assim" : "Mover"}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <Select
          value={dest}
          onChange={choose}
          searchable
          placeholder="Escolher a lista de destino…"
          searchPlaceholder="Buscar lista…"
          ariaLabel="Lista de destino"
          options={store.lists.filter((l) => l.id !== store.list.id).map((l) => ({ value: l.id, label: l.label }))}
        />

        {loading && <Skeleton className="h-20 w-full" />}
        {error && <p className="rounded-lg bg-danger-soft px-3 py-2 text-sm text-danger">{error}</p>}

        {report && (
          <div className="space-y-3" data-testid="move-report">
            {lost === 0 ? (
              <p className="rounded-lg bg-success-soft px-3 py-2 text-sm text-success" data-testid="move-no-loss">
                Nada será perdido: tudo tem correspondência em “{report.destination}”.
              </p>
            ) : (
              <p className="flex items-start gap-2 rounded-lg bg-warning-soft px-3 py-2 text-sm text-warning" data-testid="move-loss">
                <TriangleAlert size={16} className="mt-0.5 shrink-0" />
                {lost} {lost === 1 ? "propriedade será perdida" : "propriedades serão perdidas"} porque não existem em “{report.destination}”. Tem certeza?
              </p>
            )}

            {withNotes.length > 0 && (
              <ul className="max-h-72 space-y-2 overflow-auto">
                {withNotes.slice(0, 20).map((t) => (
                  <li key={t.id} className="rounded-xl border border-line px-3 py-2 text-sm">
                    <p className="truncate font-medium">{t.title}</p>
                    {t.statusChanged && (
                      <p className="flex items-center gap-1 text-xs text-ink-2">
                        Etapa: {t.statusFrom} <ArrowRight size={11} /> {t.statusTo}
                      </p>
                    )}
                    {t.lost.map((l, i) => (
                      <p key={i} className="text-xs text-danger" data-testid="move-lost-item">
                        Perde: {l.label}
                        {l.detail ? ` (${l.detail})` : ""}
                      </p>
                    ))}
                  </li>
                ))}
                {withNotes.length > 20 && <li className="text-xs text-ink-3">e mais {withNotes.length - 20}…</li>}
              </ul>
            )}
          </div>
        )}
      </div>
    </Modal>
  );
}