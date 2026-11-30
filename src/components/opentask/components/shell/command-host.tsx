import { FileSearch, FolderClosed, Home, Keyboard, List as ListIcon } from "lucide-react";
import { useRouter } from "../../shims/next-navigation";
import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { searchTasksAction, type SearchHit } from "../../routes/search-actions";
import type { Role } from "../../lib/roles";
import type { Tree } from "../../lib/tree-utils";
import { CommandPalette, type Command } from "../../ux-repositorio/command-palette";
import { Kbd } from "../../ux-repositorio/display";
import { useHotkey } from "../../ux-repositorio/hotkeys";
import { Modal } from "../../ux-repositorio/modal";

const SHORTCUTS: Array<[string, string]> = [
  ["Ctrl K", "Buscar tarefas, listas e comandos"],
  ["C", "Nova tarefa (na visão aberta)"],
  ["[", "Mostrar ou esconder o menu lateral"],
  ["Esc", "Fechar painel, janela ou seleção"],
  ["?", "Ver esta lista de atalhos"],
  ["Shift + clique", "Selecionar um intervalo de tarefas na Lista"],
  ["Setas + Enter", "Navegar e escolher em menus, listas e calendários"],
];

/** Paleta de comandos (Ctrl+K) com busca de tarefas e navegação, e a ajuda de atalhos (?). */
export function CommandHost({ workspaceId, role, tree }: { workspaceId: string; role: Role; tree: Tree }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [help, setHelp] = useState(false);
  const [hits, setHits] = useState<{ q: string; items: SearchHit[] }>({ q: "", items: [] });
  const [loading, startTransition] = useTransition();
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // F5: Ctrl K foca a barra de busca do topo do portal (ProjectsHeaderSearch); a paleta abre pelo evento abaixo
  useHotkey("shift+/", (e) => {
    e.preventDefault();
    setHelp(true);
  });

  useEffect(() => {
    const onOpen = () => setOpen(true);
    window.addEventListener("opentask:open-palette", onOpen);
    return () => window.removeEventListener("opentask:open-palette", onOpen);
  }, []);

  const go = (path: string) => () => router.push(`/w/${workspaceId}${path}`);

  const commands: Command[] = useMemo(() => {
    const spaceName = (id: string) => tree.spaces.find((s) => s.id === id)?.name ?? "";
    const list: Command[] = [
      { id: "nav-home", label: "Ir para a visão geral de Projetos", group: "Navegar", icon: <Home size={14} />, run: go("") },
      ...tree.spaces.map((s) => ({ id: `space-${s.id}`, label: s.name, group: "Espaços", icon: <FolderClosed size={14} />, hint: "Espaço", run: go(`/s/${s.id}`) })),
      ...tree.lists.map((l) => ({ id: `list-${l.id}`, label: l.name, group: "Listas", icon: <ListIcon size={14} />, hint: spaceName(l.spaceId), run: go(`/l/${l.id}`) })),
      { id: "help", label: "Atalhos de teclado", group: "Ajuda", icon: <Keyboard size={14} />, hint: "?", run: () => setHelp(true) },
    ];
    // resultados da busca de tarefas (vêm do servidor); "keywords" faz o filtro local aceitá-los
    const tasks: Command[] = hits.items.map((t) => ({
      id: `task-${t.id}`,
      label: t.title,
      group: "Tarefas",
      icon: <FileSearch size={14} />,
      hint: `${t.spaceName} / ${t.listName}`,
      keywords: hits.q,
      run: () => router.push(`/w/${workspaceId}/l/${t.listId}?task=${t.id}`),
    }));
    return [...tasks, ...list];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tree, role, hits, workspaceId]);

  function onQueryChange(q: string) {
    if (timer.current) clearTimeout(timer.current);
    if (q.trim().length < 2) return setHits({ q: "", items: [] });
    timer.current = setTimeout(() => {
      startTransition(async () => {
        const items = await searchTasksAction(workspaceId, q);
        setHits({ q: q.trim(), items });
      });
    }, 220);
  }

  return (
    <>
      <CommandPalette
        open={open}
        onOpenChange={(o) => {
          setOpen(o);
          if (!o) setHits({ q: "", items: [] });
        }}
        commands={commands}
        onQueryChange={onQueryChange}
        loading={loading}
      />
      <Modal open={help} onClose={() => setHelp(false)} title="Atalhos de teclado" size="md">
        <ul className="divide-y divide-line">
          {SHORTCUTS.map(([k, d]) => (
            <li key={k} className="flex items-center justify-between gap-4 py-2.5 text-sm">
              <span className="text-ink-2">{d}</span>
              <Kbd>{k}</Kbd>
            </li>
          ))}
        </ul>
      </Modal>
    </>
  );
}
