// F5: confirmação ao mover pasta/lista para outro espaço; entre unidades avisa quem será desatribuído.
import { useEffect, useState } from "react";
import { supabase } from "../../../../lib/supabase";
import { ConfirmDialog } from "../../ux-repositorio/modal";

type Preview = { crossUnit: boolean; canMove: boolean; venueName: string; people: string[]; tasks: number };

export function MoveConfirm({ node, nodeId, name, destLabel, destSpaceId, onClose, onConfirm }: {
  node: "folder" | "list"; nodeId: string; name: string; destLabel: string; destSpaceId: string; onClose: () => void; onConfirm: () => void;
}) {
  const [preview, setPreview] = useState<Preview | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    void supabase.rpc("ot_move_preview", { p_node: node, p_id: nodeId, p_space: destSpaceId }).then(({ data, error }) => {
      if (!alive) return;
      if (error || !data) setFailed(error?.message ?? "Não foi possível conferir o destino.");
      else setPreview(data as Preview);
    });
    return () => {
      alive = false;
    };
  }, [node, nodeId, destSpaceId]);

  const what = node === "folder" ? "A pasta leva as listas, tarefas, campos, etiquetas e etapas." : "A lista leva as tarefas, campos, etiquetas e etapas.";
  const names = preview?.people.length ? new Intl.ListFormat("pt-BR").format(preview.people) : "";
  const blocked = !!failed || !preview || !preview.canMove;
  const description = failed
    ? failed
    : !preview
      ? "Conferindo o destino..."
      : !preview.canMove
        ? "Só o gestor pode mover para outra unidade."
        : preview.crossUnit
          ? `Você está levando para OUTRA UNIDADE: ${preview.venueName} (${preview.tasks} tarefa${preview.tasks === 1 ? "" : "s"}). ${what} ${
              names ? `${names} ${preview.people.length === 1 ? "será desatribuído(a) porque não faz" : "serão desatribuídos porque não fazem"} parte desta unidade.` : "Todos os responsáveis têm acesso a esta unidade."
            }`
          : what;

  return (
    <ConfirmDialog
      open
      onClose={onClose}
      title={preview?.crossUnit ? `Tem certeza de mover “${name}” para outra unidade?` : `Mover “${name}” para ${destLabel}?`}
      description={description}
      confirmLabel={blocked ? "Fechar" : "Mover"}
      danger={!!preview?.crossUnit && !blocked}
      onConfirm={() => {
        if (!blocked) onConfirm();
      }}
    />
  );
}
