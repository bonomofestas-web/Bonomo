import {
  Building2,
  CalendarRange,
  ChevronRight,
  Copy,
  FolderClosed,
  FolderInput,
  GripVertical,
  Infinity as InfinityIcon,
  List as ListIcon,
  MoreHorizontal,
  Palette,
  Pencil,
  Plus,
  Archive,
  ChevronsDownUp,
  ChevronsUpDown,
  Clock,
  LayoutDashboard,
  Search,
  Star,
  X,
} from "lucide-react";
import Link from "../../shims/next-link";
import { usePathname, useRouter } from "../../shims/next-navigation";
import { useEffect, useMemo, useOptimistic, useRef, useState, useTransition, type ReactNode } from "react";

const NODE_MIME = "application/x-opentask-node";
import {
  archiveNodeAction,
  createFolderAction,
  createListAction,
  createSpaceAction,
  duplicateFolderAction,
  duplicateListAction,
  moveNodeAction,
  renameNodeAction,
  reorderNodeAction,
  setNodeAppearanceAction,
  setSpaceColorAction,
  updateListAction,
} from "../../routes/structure-actions";
import { canEdit, type Role } from "../../lib/roles";
import { byPosition, positionBetween, type Tree, type TreeFolder, type TreeList, type TreeSpace } from "../../lib/tree-utils";
import { setStoredFlag, useStoredFlag, useStoredSet } from "../../lib/use-stored-set";
import { usePersistedState } from "../../lib/use-persisted-state";
import { useHotkey } from "../../ux-repositorio/hotkeys";
import { IconButton } from "../../ux-repositorio/button";
import { cn } from "../../ux-repositorio/cn";
import { ConfirmDialog } from "../../ux-repositorio/modal";
import { MoveConfirm } from "./move-confirm";
import { Menu, type MenuItem } from "../../ux-repositorio/menu";
import { SortableList, type HandleProps } from "../../ux-repositorio/sortable";
import { tagColor } from "../../ux-repositorio/tag-colors";
import { useToast } from "../../ux-repositorio/toast";
import { NodeIcon } from "../../ux-repositorio/node-icons";
import { AppearanceDialog, FolderDialog, ListDialog, MoveDialog, SpaceDialog } from "./structure-dialogs";
import { useOtVenues } from "../../lib/venue-context";

type NodeKind = "space" | "folder" | "list";
type Dialog =
  | { t: "space"; venueId?: string }
  | { t: "editSpace"; space: TreeSpace }
  | { t: "folder"; spaceId: string }
  | { t: "list"; spaceId: string; folderId: string | null }
  | { t: "editList"; list: TreeList }
  | { t: "look"; node: NodeKind; id: string; name: string; color: string | null; icon: string | null }
  | { t: "move"; node: "folder" | "list"; id: string }
  | { t: "archive"; node: NodeKind; id: string; name: string }
  | { t: "dropMove"; node: "folder" | "list"; id: string; name: string; destLabel: string; dest: { spaceId: string; folderId: string | null } }
  | null;

/* ───────────── Linha genérica da árvore ───────────── */
function Row({
  depth,
  icon,
  label,
  href,
  active,
  expanded,
  onToggle,
  onActivate,
  handleProps,
  actions,
  renaming,
  onRename,
  onCancelRename,
  testId,
  dragKey,
  acceptDrop,
  onDropNode,
}: {
  depth: number;
  icon: ReactNode;
  label: string;
  href?: string;
  active?: boolean;
  expanded?: boolean;
  onToggle?: () => void;
  /** Clique no nome sem navegar (ex.: Espaço só expande/recolhe). */
  onActivate?: () => void;
  handleProps?: HandleProps;
  actions?: ReactNode;
  renaming?: boolean;
  onRename?: (name: string) => void;
  onCancelRename?: () => void;
  testId?: string;
  /** "list:<id>" ou "folder:<id>": o ícone pode ser arrastado para outra pasta/espaço. */
  dragKey?: string;
  acceptDrop?: (payload: string) => boolean;
  onDropNode?: (payload: string) => void;
}) {
  const [over, setOver] = useState(false);
  const rowRef = useRef<HTMLDivElement>(null);
  // F5: item ativo sempre visível no menu (ao abrir por link, busca ou favoritos)
  useEffect(() => {
    if (active) rowRef.current?.scrollIntoView({ block: "nearest" });
  }, [active]);
  const content = (
    <>
      <span
        className={cn("grid size-5 shrink-0 place-items-center", dragKey && "cursor-grab")}
        draggable={!!dragKey}
        title={dragKey ? "Arraste para outra pasta ou espaço" : undefined}
        onDragStart={(e) => {
          if (!dragKey) return;
          e.dataTransfer.setData(NODE_MIME, dragKey);
          e.dataTransfer.effectAllowed = "move";
        }}
      >
        {icon}
      </span>
      {renaming ? (
        <input
          autoFocus
          defaultValue={label}
          aria-label="Novo nome"
          maxLength={80}
          onFocus={(e) => e.currentTarget.select()}
          onBlur={(e) => onRename?.(e.currentTarget.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") e.currentTarget.blur();
            if (e.key === "Escape") {
              e.preventDefault();
              onCancelRename?.();
            }
          }}
          className="h-6 min-w-0 flex-1 rounded border border-accent bg-surface px-1.5 text-sm outline-none"
        />
      ) : (
        <span className="min-w-0 flex-1 truncate" title={label}>{label}</span>
      )}
    </>
  );

  return (
    <div
      ref={rowRef}
      data-testid={testId}
      onContextMenu={(e) => {
        // F5: clique direito abre o mesmo menu de ações do "..."
        const btns = e.currentTarget.querySelectorAll<HTMLButtonElement>("[data-row-actions] button");
        const menuBtn = btns[btns.length - 1];
        if (!menuBtn || renaming) return;
        e.preventDefault();
        menuBtn.click();
      }}
      onDragOver={(e) => {
        if (!acceptDrop || !e.dataTransfer.types.includes(NODE_MIME)) return;
        e.preventDefault();
        if (!over) setOver(true);
      }}
      onDragLeave={() => over && setOver(false)}
      onDrop={(e) => {
        setOver(false);
        const payload = e.dataTransfer.getData(NODE_MIME);
        if (payload && acceptDrop?.(payload)) {
          e.preventDefault();
          onDropNode?.(payload);
        }
      }}
      className={cn(
        "group relative flex h-8 items-center rounded-lg pr-1 text-[13px] transition-colors",
        over && "bg-accent-soft ring-2 ring-accent/60",
        active ? "bg-accent-soft font-bold text-accent ring-1 ring-inset ring-accent/30" : "font-medium text-ink-2 hover:bg-surface-2 hover:text-ink",
      )}
      style={{ paddingLeft: 10 + depth * 12 }}
    >
      {Array.from({ length: depth }, (_, i) => (
        <span key={i} aria-hidden className="pointer-events-none absolute top-0 bottom-0 w-px bg-line" style={{ left: 10 + i * 12 + 10 }} />
      ))}
      {handleProps && (
        <button
          type="button"
          aria-label={`Reordenar ${label}`}
          {...handleProps}
          ref={handleProps.ref as never}
          className="absolute top-1/2 left-0 grid h-6 w-3 -translate-y-1/2 cursor-grab place-items-center text-ink-3 opacity-0 group-hover:opacity-100 focus-visible:opacity-100"
        >
          <GripVertical size={12} />
        </button>
      )}
      {onToggle ? (
        <button
          type="button"
          aria-label={expanded ? "Recolher" : "Expandir"}
          aria-expanded={expanded}
          onClick={onToggle}
          className="mr-0.5 grid size-5 shrink-0 place-items-center rounded text-ink-3 hover:bg-surface-3"
        >
          <ChevronRight size={14} className={cn("transition-transform", expanded && "rotate-90")} />
        </button>
      ) : (
        <span className="mr-0.5 size-5 shrink-0" />
      )}
      {href && !renaming ? (
        <Link href={href} className="flex min-w-0 flex-1 items-center gap-2" aria-current={active ? "page" : undefined}>
          {content}
        </Link>
      ) : onActivate && !renaming ? (
        <button type="button" onClick={onActivate} className="flex min-w-0 flex-1 items-center gap-2 text-left">
          {content}
        </button>
      ) : (
        <div className="flex min-w-0 flex-1 items-center gap-2">{content}</div>
      )}
      {actions && !renaming && (
        <span data-row-actions className="ml-1 hidden shrink-0 items-center group-focus-within:flex group-hover:flex has-[[data-open]]:flex">{actions}</span>
      )}
    </div>
  );
}

const kindIcon = (list: TreeList) =>
  list.icon ? (
    <NodeIcon icon={list.icon} color={list.color} />
  ) : list.kind === "perpetua" ? (
    <InfinityIcon size={15} style={list.color ? { color: tagColor(list.color).dot } : undefined} />
  ) : list.kind === "sazonal" ? (
    <CalendarRange size={15} style={list.color ? { color: tagColor(list.color).dot } : undefined} />
  ) : (
    <NodeIcon icon="list" color={list.color} />
  );

function SpaceIcon({ space }: { space: TreeSpace }) {
  const c = tagColor(space.color);
  return (
    <span className="grid size-[20px] place-items-center rounded-[6px] text-[10px] font-extrabold" style={{ backgroundColor: c.bg, color: c.dot }}>
      {space.icon ? <NodeIcon icon={space.icon} size={12} /> : space.name.charAt(0).toUpperCase()}
    </span>
  );
}

/** Controla o recolher/expandir de UM item: só ele renderiza de novo ao alternar (a árvore inteira não). */
function Collapsible({ storeKey, id, forceOpen, children }: { storeKey: string; id: string; forceOpen: boolean; children: (open: boolean, toggle: () => void) => ReactNode }) {
  const collapsed = useStoredFlag(storeKey, id);
  const open = forceOpen || !collapsed;
  return <>{children(open, () => setStoredFlag(storeKey, id, open))}</>;
}

const RECENT_DEFAULT: { ids: string[] } = { ids: [] };
const RECENT_OPEN_DEFAULT: { open: boolean } = { open: true };

/* ───────────── Árvore ───────────── */
export function SpacesTree({ workspaceId, role, tree }: { workspaceId: string; role: Role; tree: Tree }) {
  const ws = workspaceId;
  // F5: criar/editar espaços, pastas e listas depende da permissão "Organizar a estrutura"
  const { venues, visibleVenues, perms } = useOtVenues();
  const editable = canEdit(role) && (perms?.structure ?? false);
  const toast = useToast();
  const router = useRouter();
  const pathname = usePathname();
  // F5: espaços por unidade (só as unidades com Projetos ativo e respeitando a unidade escolhida no topo do portal)
  const [, startTransition] = useTransition();
  const collapsedKey = `opentask:collapsed:${ws}`;
  const toggleCollapsed = (id: string, on: boolean) => setStoredFlag(collapsedKey, id, on);
  const [dialog, setDialog] = useState<Dialog>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [pos, setPos] = useOptimistic<Record<string, number>, Record<string, number>>({}, (cur, patch) => ({ ...cur, ...patch }));

  const activeListId = pathname.match(/\/l\/([0-9a-f-]{36})/)?.[1] ?? null;
  const activeSpaceId = pathname.match(/\/s\/([0-9a-f-]{36})/)?.[1] ?? null;
  const activeFolderId = pathname.match(/\/f\/([0-9a-f-]{36})/)?.[1] ?? null;
  const activeList = tree.lists.find((l) => l.id === activeListId);

  /* F5 · busca, favoritos e recentes (guardados neste navegador, por workspace) */
  const [query, setQuery] = useState("");
  const searchRef = useRef<HTMLInputElement>(null);
  useHotkey("/", (e) => {
    e.preventDefault();
    searchRef.current?.focus();
  });
  const [favs, toggleFav] = useStoredSet(`opentask:favorites:${ws}`);
  const [recentState, setRecentState] = usePersistedState<{ ids: string[] }>(`opentask:recent:${ws}`, RECENT_DEFAULT);
  useEffect(() => {
    if (!activeListId) return;
    setRecentState((prev) => (prev.ids[0] === activeListId ? prev : { ids: [activeListId, ...prev.ids.filter((x) => x !== activeListId)].slice(0, 6) }));
  }, [activeListId, setRecentState]);
  const pathOf = (l: TreeList) => {
    const sp = tree.spaces.find((x) => x.id === l.spaceId);
    const fo = l.folderId ? tree.folders.find((f) => f.id === l.folderId) : null;
    return [sp?.name, fo?.name].filter(Boolean).join(" / ");
  };
  const norm = (v: string) => v.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  const results = useMemo(() => {
    const q = norm(query.trim());
    if (!q) return null;
    const visibleSpaceIds = new Set(tree.spaces.filter((sp) => sp.venueId && visibleVenues.some((v) => v.id === sp.venueId)).map((sp) => sp.id));
    const lists = tree.lists.filter((l) => visibleSpaceIds.has(l.spaceId) && norm(`${l.name} ${pathOf(l)}`).includes(q)).slice(0, 40);
    const folders = tree.folders.filter((f) => visibleSpaceIds.has(f.spaceId) && norm(f.name).includes(q)).slice(0, 10);
    const spacesHit = tree.spaces.filter((sp) => visibleSpaceIds.has(sp.id) && norm(sp.name).includes(q)).slice(0, 10);
    return { lists, folders, spaces: spacesHit };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query, tree, visibleVenues]);
  const favLists = tree.lists.filter((l) => favs.has(l.id));
  const recentLists = recentState.ids.map((id) => tree.lists.find((l) => l.id === id)).filter((l): l is TreeList => !!l && l.id !== activeListId).slice(0, 5);
  const [recentOpen, setRecentOpen] = usePersistedState<{ open: boolean }>(`opentask:recent-open:${ws}`, RECENT_OPEN_DEFAULT);

  function setAllCollapsed(collapsed: boolean) {
    for (const v of visibleVenues) setStoredFlag(collapsedKey, `venue:${v.id}`, false);
    for (const sp of tree.spaces) setStoredFlag(collapsedKey, sp.id, collapsed);
    for (const f of tree.folders) setStoredFlag(collapsedKey, f.id, collapsed);
  }

  const fail = (error: string) => toast.show({ title: error, tone: "error" });

  /** Soltar uma lista/pasta sobre um destino. No mesmo espaço move direto; entre espaços pede confirmação. */
  function dropOn(payload: string, dest: { spaceId: string; folderId: string | null; label: string }) {
    const [node, nid] = payload.split(":") as ["folder" | "list", string];
    const cur = node === "list" ? tree.lists.find((l) => l.id === nid) : tree.folders.find((f) => f.id === nid);
    if (!cur) return;
    const curFolder = node === "list" ? (cur as TreeList).folderId : null;
    if (cur.spaceId === dest.spaceId && curFolder === dest.folderId) return;
    if (node === "folder" && cur.spaceId === dest.spaceId) return;
    if (cur.spaceId !== dest.spaceId) {
      setDialog({ t: "dropMove", node, id: nid, name: cur.name, destLabel: dest.label, dest: { spaceId: dest.spaceId, folderId: dest.folderId } });
      return;
    }
    run(() => moveNodeAction(ws, node, nid, { spaceId: dest.spaceId, folderId: dest.folderId }));
  }
  const acceptsList = (payload: string) => payload.startsWith("list:");
  const acceptsAny = (payload: string) => payload.startsWith("list:") || payload.startsWith("folder:");
  const run = (fn: () => Promise<{ ok: boolean; error?: string }>) =>
    startTransition(async () => {
      const r = await fn();
      if (!r.ok) fail(r.error ?? "Algo deu errado.");
    });

  /** Soltar pasta/lista direto sobre uma UNIDADE: vai para o primeiro espaço dela (cria um se não houver). */
  function dropOnVenue(payload: string, venueId: string, venueName: string) {
    const [node, nid] = payload.split(":") as ["folder" | "list", string];
    const cur = node === "list" ? tree.lists.find((l) => l.id === nid) : tree.folders.find((f) => f.id === nid);
    if (!cur) return;
    const origin = tree.spaces.find((x) => x.id === cur.spaceId);
    if (!origin || origin.venueId === venueId) return;
    const target = tree.spaces.filter((x) => x.venueId === venueId).sort((a, b) => a.position - b.position)[0];
    if (target) return dropOn(payload, { spaceId: target.id, folderId: null, label: `${venueName} / ${target.name}` });
    startTransition(async () => {
      const r = await createSpaceAction(ws, { venueId, name: origin.name, color: origin.color });
      if (!r.ok) {
        fail(r.error);
        return;
      }
      setDialog({ t: "dropMove", node, id: nid, name: cur.name, destLabel: `${venueName} / ${origin.name}`, dest: { spaceId: r.id, folderId: null } });
    });
  }

  function reorder(node: NodeKind, items: Array<{ id: string; position: number }>, orderedIds: string[], movedId: string, newIndex: number) {
    const arr = orderedIds.map((id) => items.find((i) => i.id === id)!);
    const p = positionBetween(arr[newIndex - 1]?.position, arr[newIndex + 1]?.position);
    startTransition(async () => {
      setPos({ [movedId]: p });
      const r = await reorderNodeAction(ws, node, movedId, p);
      if (!r.ok) fail(r.error);
    });
  }

  function rename(node: NodeKind, id: string, current: string, next: string) {
    setRenaming(null);
    const name = next.trim();
    if (!name || name === current) return;
    run(() => renameNodeAction(ws, node, id, name));
  }


  /* ── Listas (linha) ── */
  function listRow(list: TreeList, depth: number, handleProps?: HandleProps) {
    const isFav = favs.has(list.id);
    const items: MenuItem[] = [
      { id: "fav", label: isFav ? "Tirar dos favoritos" : "Favoritar", icon: <Star size={14} />, onSelect: () => toggleFav(list.id, !isFav) },
      { type: "separator", id: "s0" },
      { id: "rename", label: "Renomear", icon: <Pencil size={14} />, onSelect: () => setRenaming(list.id) },
      { id: "look", label: "Cor e ícone…", icon: <Palette size={14} />, onSelect: () => setDialog({ t: "look", node: "list", id: list.id, name: list.name, color: list.color, icon: list.icon }) },
      { id: "edit", label: "Editar tipo e período", icon: <CalendarRange size={14} />, onSelect: () => setDialog({ t: "editList", list }) },
      {
        id: "dup",
        label: "Duplicar",
        icon: <Copy size={14} />,
        onSelect: () =>
          startTransition(async () => {
            const r = await duplicateListAction(ws, list.id);
            if (r.ok) router.push(`/w/${ws}/l/${r.id}`);
            else fail(r.error);
          }),
      },
      { id: "move", label: "Mover para…", icon: <FolderInput size={14} />, onSelect: () => setDialog({ t: "move", node: "list", id: list.id }) },
      { type: "separator", id: "s" },
      { id: "arch", label: "Arquivar", icon: <Archive size={14} />, onSelect: () => setDialog({ t: "archive", node: "list", id: list.id, name: list.name }) },
    ];
    return (
      <Row
        key={list.id}
        testId="tree-list"
        dragKey={editable ? `list:${list.id}` : undefined}
        depth={depth}
        icon={kindIcon(list)}
        label={list.name}
        href={`/w/${ws}/l/${list.id}`}
        active={list.id === activeListId}
        handleProps={editable ? handleProps : undefined}
        renaming={renaming === list.id}
        onRename={(n) => rename("list", list.id, list.name, n)}
        onCancelRename={() => setRenaming(null)}
        actions={
          <>
            <IconButton label={isFav ? `Tirar ${list.name} dos favoritos` : `Favoritar ${list.name}`} size="sm" onClick={() => toggleFav(list.id, !isFav)}>
              <Star size={13} className={cn(isFav && "fill-warning text-warning")} />
            </IconButton>
            <Menu
              items={editable ? items : items.slice(0, 1)}
              trigger={
                <IconButton label={`Ações de ${list.name}`} size="sm">
                  <MoreHorizontal size={14} />
                </IconButton>
              }
            />
          </>
        }
      />
    );
  }

  const listsSortable = (lists: TreeList[], depth: number) => (
    <SortableList
      items={byPosition(lists, pos)}
      onReorder={(ids, moved, idx) => reorder("list", lists, ids, moved, idx)}
      render={(l, { handleProps }) => listRow(l, depth, handleProps)}
    />
  );

  /* ── Pastas ── */
  function folderBlock(folder: TreeFolder, handleProps?: HandleProps) {
    const lists = tree.lists.filter((l) => l.folderId === folder.id);
    return (
      <Collapsible storeKey={collapsedKey} id={folder.id} forceOpen={!!activeList && activeList.folderId === folder.id}>
        {(open, toggle) => (
      <div>
        <Row
          testId="tree-folder"
          dragKey={editable ? `folder:${folder.id}` : undefined}
          acceptDrop={editable ? acceptsList : undefined}
          onDropNode={(p) => dropOn(p, { spaceId: folder.spaceId, folderId: folder.id, label: `${folder.name}` })}
          depth={1}
          icon={<NodeIcon icon={folder.icon} color={folder.color} />}
          label={folder.name}
          href={`/w/${ws}/f/${folder.id}`}
          active={folder.id === activeFolderId}
          expanded={open}
          onToggle={toggle}
          handleProps={editable ? handleProps : undefined}
          renaming={renaming === folder.id}
          onRename={(n) => rename("folder", folder.id, folder.name, n)}
          onCancelRename={() => setRenaming(null)}
          actions={
            editable && (
              <>
                <IconButton label={`Nova lista em ${folder.name}`} size="sm" onClick={() => setDialog({ t: "list", spaceId: folder.spaceId, folderId: folder.id })}>
                  <Plus size={14} />
                </IconButton>
                <Menu
                  items={[
                    { id: "rename", label: "Renomear", icon: <Pencil size={14} />, onSelect: () => setRenaming(folder.id) },
                    { id: "look", label: "Cor e ícone…", icon: <Palette size={14} />, onSelect: () => setDialog({ t: "look", node: "folder", id: folder.id, name: folder.name, color: folder.color, icon: folder.icon }) },
                    { id: "move", label: "Mover para…", icon: <FolderInput size={14} />, onSelect: () => setDialog({ t: "move", node: "folder", id: folder.id }) },
                    {
                      id: "dup-structure",
                      label: "Duplicar pasta (só estrutura)",
                      icon: <Copy size={14} />,
                      onSelect: () =>
                        startTransition(async () => {
                          const r = await duplicateFolderAction(ws, folder.id, false);
                          if (r.ok) router.push(`/w/${ws}/f/${r.id}`);
                          else fail(r.error);
                        }),
                    },
                    {
                      id: "dup-full",
                      label: "Duplicar pasta (com tarefas)",
                      icon: <Copy size={14} />,
                      onSelect: () =>
                        startTransition(async () => {
                          const r = await duplicateFolderAction(ws, folder.id, true);
                          if (r.ok) router.push(`/w/${ws}/f/${r.id}`);
                          else fail(r.error);
                        }),
                    },
                    { type: "separator", id: "s" },
                    { id: "arch", label: "Arquivar", icon: <Archive size={14} />, onSelect: () => setDialog({ t: "archive", node: "folder", id: folder.id, name: folder.name }) },
                  ]}
                  trigger={
                    <IconButton label={`Ações de ${folder.name}`} size="sm">
                      <MoreHorizontal size={14} />
                    </IconButton>
                  }
                />
              </>
            )
          }
        />
        {open && (lists.length ? listsSortable(lists, 2) : <p className="py-1 text-xs text-ink-3" style={{ paddingLeft: 10 + 2 * 12 + 24 }}>Pasta vazia</p>)}
      </div>
        )}
      </Collapsible>
    );
  }

  /* ── Espaços ── */
  function spaceBlock(space: TreeSpace, handleProps?: HandleProps) {
    const folders = tree.folders.filter((f) => f.spaceId === space.id);
    const rootLists = tree.lists.filter((l) => l.spaceId === space.id && !l.folderId);
    const containsActive = !!activeList && activeList.spaceId === space.id;
    const empty = folders.length === 0 && rootLists.length === 0;

    return (
      <Collapsible storeKey={collapsedKey} id={space.id} forceOpen={containsActive}>
        {(open, toggle) => (
      <div className="mb-0.5">
        <Row
          testId="tree-space"
          acceptDrop={editable ? acceptsAny : undefined}
          onDropNode={(p) => dropOn(p, { spaceId: space.id, folderId: null, label: space.name })}
          depth={0}
          icon={<SpaceIcon space={space} />}
          label={space.name}
          href={`/w/${ws}/s/${space.id}`}
          active={space.id === activeSpaceId}
          expanded={open}
          onToggle={toggle}
          handleProps={editable ? handleProps : undefined}
          renaming={renaming === space.id}
          onRename={(n) => rename("space", space.id, space.name, n)}
          onCancelRename={() => setRenaming(null)}
          actions={
            editable && (
              <>
                <Menu
                  items={[
                    { id: "list", label: "Nova lista", icon: <ListIcon size={14} />, onSelect: () => setDialog({ t: "list", spaceId: space.id, folderId: null }) },
                    { id: "folder", label: "Nova pasta", icon: <FolderClosed size={14} />, onSelect: () => setDialog({ t: "folder", spaceId: space.id }) },
                  ]}
                  trigger={
                    <IconButton label={`Adicionar em ${space.name}`} size="sm">
                      <Plus size={14} />
                    </IconButton>
                  }
                />
                <Menu
                  items={[
                    { id: "overview", label: "Visão geral do espaço", icon: <LayoutDashboard size={14} />, onSelect: () => router.push(`/w/${ws}/s/${space.id}`) },
                    { id: "rename", label: "Renomear", icon: <Pencil size={14} />, onSelect: () => setRenaming(space.id) },
                    { id: "look", label: "Cor e ícone…", icon: <Palette size={14} />, onSelect: () => setDialog({ t: "look", node: "space", id: space.id, name: space.name, color: space.color, icon: space.icon }) },
                    { type: "separator", id: "s" },
                    { id: "arch", label: "Arquivar", icon: <Archive size={14} />, onSelect: () => setDialog({ t: "archive", node: "space", id: space.id, name: space.name }) },
                  ]}
                  trigger={
                    <IconButton label={`Ações de ${space.name}`} size="sm">
                      <MoreHorizontal size={14} />
                    </IconButton>
                  }
                />
              </>
            )
          }
        />
        {open && (
          <div>
            {folders.length > 0 && (
              <SortableList
                items={byPosition(folders, pos)}
                onReorder={(ids, moved, idx) => reorder("folder", folders, ids, moved, idx)}
                render={(f, { handleProps: hp }) => folderBlock(f, hp)}
              />
            )}
            {rootLists.length > 0 && listsSortable(rootLists, 1)}
            {empty && (
              <p className="py-1 text-xs text-ink-3" style={{ paddingLeft: 10 + 12 + 24 }}>
                Nada aqui ainda
              </p>
            )}
          </div>
        )}
      </div>
        )}
      </Collapsible>
    );
  }

  const visibleIds = new Set(visibleVenues.map((v) => v.id));
  const spaces = byPosition(tree.spaces.filter((sp) => sp.venueId && visibleIds.has(sp.venueId)), pos);
  const dlgSpace = dialog?.t === "editSpace" ? dialog.space : null;
  const sortable = (items: TreeSpace[]) => (
    <SortableList
      items={items}
      onReorder={(ids, moved, idx) => reorder("space", items, ids, moved, idx)}
      render={(sp, { handleProps }) => spaceBlock(sp, handleProps)}
    />
  );

  return (
    <div aria-label="Espaços">
      {/* busca (atalho "/") */}
      <div className="relative mb-2">
        <Search size={13} className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-ink-3" />
        <input
          ref={searchRef}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              setQuery("");
              e.currentTarget.blur();
            }
            if (e.key === "Enter" && results?.lists[0]) {
              router.push(`/w/${ws}/l/${results.lists[0].id}`);
              setQuery("");
            }
          }}
          placeholder="Buscar lista, pasta ou espaço"
          aria-label="Buscar no menu de Projetos"
          className="h-8 w-full rounded-lg border border-line bg-surface-2/60 pr-7 pl-8 text-[12.5px] outline-none placeholder:text-ink-3 focus:border-line-strong focus:bg-surface"
        />
        {query ? (
          <button type="button" aria-label="Limpar busca" onClick={() => setQuery("")} className="absolute top-1/2 right-1.5 grid size-5 -translate-y-1/2 place-items-center rounded text-ink-3 hover:bg-surface-3">
            <X size={12} />
          </button>
        ) : (
          <kbd className="pointer-events-none absolute top-1/2 right-2 -translate-y-1/2 rounded border border-line px-1 text-[10px] text-ink-3">/</kbd>
        )}
      </div>

      {results ? (
        <div className="space-y-0.5" data-testid="tree-search-results">
          {results.lists.length + results.folders.length + results.spaces.length === 0 && <p className="px-2 py-2 text-xs text-ink-3">Nada encontrado.</p>}
          {[...results.spaces.map((sp) => ({ key: `s:${sp.id}`, href: `/w/${ws}/s/${sp.id}`, icon: <SpaceIcon space={sp} />, name: sp.name, sub: "Espaço" })),
            ...results.folders.map((f) => ({ key: `f:${f.id}`, href: `/w/${ws}/f/${f.id}`, icon: <NodeIcon icon={f.icon} color={f.color} />, name: f.name, sub: tree.spaces.find((x) => x.id === f.spaceId)?.name ?? "" })),
            ...results.lists.map((l) => ({ key: `l:${l.id}`, href: `/w/${ws}/l/${l.id}`, icon: kindIcon(l), name: l.name, sub: pathOf(l) })),
          ].map((r) => (
            <Link key={r.key} href={r.href} onClick={() => setQuery("")} className="flex items-center gap-2 rounded-lg px-2 py-1.5 text-[13px] text-ink-2 hover:bg-surface-2 hover:text-ink">
              <span className="grid size-5 shrink-0 place-items-center">{r.icon}</span>
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium">{r.name}</span>
                {r.sub && <span className="block truncate text-[11px] text-ink-3">{r.sub}</span>}
              </span>
            </Link>
          ))}
        </div>
      ) : (
      <>
      {favLists.length > 0 && (
        <div className="mb-2" data-testid="tree-favorites">
          <div className="flex h-6 items-center gap-1.5 pl-2 text-[10.5px] font-extrabold tracking-[0.06em] text-ink-3 uppercase">
            <Star size={11} /> Favoritos
          </div>
          {favLists.map((l) => listRow(l, 0))}
        </div>
      )}
      {recentLists.length > 0 && (
        <div className="mb-2" data-testid="tree-recent">
          <button type="button" onClick={() => setRecentOpen({ open: !recentOpen.open })} aria-expanded={recentOpen.open} className="flex h-6 w-full items-center gap-1.5 pl-2 text-left text-[10.5px] font-extrabold tracking-[0.06em] text-ink-3 uppercase hover:text-ink-2">
            <Clock size={11} /> Recentes
            <ChevronRight size={11} className={cn("transition-transform", recentOpen.open && "rotate-90")} />
          </button>
          {recentOpen.open && recentLists.map((l) => listRow(l, 0))}
        </div>
      )}
      <div className="mb-1 flex h-6 items-center justify-between pl-2">
        <span className="text-[10.5px] font-extrabold tracking-[0.06em] text-ink-3 uppercase">Espaços</span>
        <span className="flex items-center">
          <IconButton label="Expandir tudo" size="sm" onClick={() => setAllCollapsed(false)}>
            <ChevronsUpDown size={13} />
          </IconButton>
          <IconButton label="Recolher tudo" size="sm" onClick={() => setAllCollapsed(true)}>
            <ChevronsDownUp size={13} />
          </IconButton>
        </span>
      </div>

      {/* Sempre por unidade: cada unidade com o botão de criar espaço dentro dela (sem aviso genérico) */}
      {visibleVenues.length === 0 && <p className="px-2 py-1 text-xs text-ink-3">Nenhuma unidade com Projetos ativo.</p>}
      {visibleVenues.map((v) => {
        const items = spaces.filter((sp) => sp.venueId === v.id);
        const vOpenForced = !!activeList && items.some((sp) => sp.id === activeList.spaceId);
        return (
          <Collapsible key={v.id} storeKey={collapsedKey} id={`venue:${v.id}`} forceOpen={vOpenForced}>
            {(vOpen, vToggle) => (
          <div className="mb-2" data-testid="tree-venue">
            <div
              className="group flex h-8 items-center justify-between rounded-lg pl-1 hover:bg-surface-2"
              onDragOver={(e) => {
                if (!editable) return;
                e.preventDefault();
              }}
              onDrop={(e) => {
                const payload = e.dataTransfer.getData("text/plain");
                if (!editable || !/^(folder|list):/.test(payload)) return;
                e.preventDefault();
                dropOnVenue(payload, v.id, v.name);
              }}
            >
              <button type="button" onClick={vToggle} aria-expanded={vOpen} className="flex min-w-0 flex-1 items-center gap-1.5 truncate text-left text-[12.5px] font-extrabold text-ink" title={v.name}>
                <ChevronRight size={12} className={cn("shrink-0 text-ink-3 transition-transform", vOpen && "rotate-90")} />
                <Building2 size={13} className="shrink-0 text-ink-3" />
                <span className="truncate">{v.name}</span>
              </button>
              {editable && (
                <IconButton label={`Novo espaço em ${v.name}`} size="sm" onClick={() => setDialog({ t: "space", venueId: v.id })}>
                  <Plus size={13} />
                </IconButton>
              )}
            </div>
            {vOpen && (items.length ? sortable(items) : (
              editable
                ? <button type="button" onClick={() => setDialog({ t: "space", venueId: v.id })} className="ml-3 inline-flex items-center gap-1 py-1 text-left text-xs text-ink-3 hover:text-accent"><Plus size={12} /> Criar espaço</button>
                : <p className="py-1 pl-3 text-xs text-ink-3">Nenhum espaço</p>
            ))}
          </div>
            )}
          </Collapsible>
        );
      })}
      </>
      )}

      {dialog?.t === "dropMove" && (
        <MoveConfirm
          node={dialog.node}
          nodeId={dialog.id}
          name={dialog.name}
          destLabel={dialog.destLabel}
          destSpaceId={dialog.dest.spaceId}
          onClose={() => setDialog(null)}
          onConfirm={() => run(() => moveNodeAction(ws, dialog.node, dialog.id, dialog.dest))}
        />
      )}
      {dialog?.t === "look" && (
        <AppearanceDialog
          open
          onClose={() => setDialog(null)}
          title={`Cor e ícone — ${dialog.name}`}
          initial={{ color: dialog.color, icon: dialog.icon }}
          allowNoColor={dialog.node !== "space"}
          fallbackIcon={dialog.node === "list" ? "list" : "folder"}
          onSubmit={async (v) => {
            const r = await setNodeAppearanceAction(ws, dialog.node, dialog.id, v);
            return r.ok ? null : r.error;
          }}
        />
      )}
      {dialog?.t === "space" && (
        <SpaceDialog
          open
          venues={venues}
          defaultVenueId={dialog.venueId ?? (visibleVenues.length === 1 ? visibleVenues[0].id : undefined)}
          onClose={() => setDialog(null)}
          onSubmit={async (v) => {
            const r = await createSpaceAction(ws, v);
            if (!r.ok) return r.error;
            router.push(`/w/${ws}/s/${r.id}`);
            return null;
          }}
        />
      )}
      {dlgSpace && (
        <SpaceDialog
          open
          initial={{ name: dlgSpace.name, color: dlgSpace.color }}
          onClose={() => setDialog(null)}
          onSubmit={async (v) => {
            if (v.name.trim() !== dlgSpace.name) {
              const r = await renameNodeAction(ws, "space", dlgSpace.id, v.name);
              if (!r.ok) return r.error;
            }
            if (v.color !== dlgSpace.color) {
              const r = await setSpaceColorAction(ws, dlgSpace.id, v.color);
              if (!r.ok) return r.error;
            }
            return null;
          }}
        />
      )}
      {dialog?.t === "folder" && (
        <FolderDialog
          open
          onClose={() => setDialog(null)}
          onSubmit={async (name) => {
            const r = await createFolderAction(ws, { spaceId: dialog.spaceId, name });
            if (!r.ok) return r.error;
            toggleCollapsed(dialog.spaceId, false);
            return null;
          }}
        />
      )}
      {dialog?.t === "list" && (
        <ListDialog
          open
          onClose={() => setDialog(null)}
          onSubmit={async (v) => {
            const r = await createListAction(ws, { spaceId: dialog.spaceId, folderId: dialog.folderId, ...v });
            if (!r.ok) return r.error;
            toggleCollapsed(dialog.spaceId, false);
            if (dialog.folderId) toggleCollapsed(dialog.folderId, false);
            router.push(`/w/${ws}/l/${r.id}`);
            return null;
          }}
        />
      )}
      {dialog?.t === "editList" && (
        <ListDialog
          open
          initial={{ name: dialog.list.name, kind: dialog.list.kind, startsOn: dialog.list.startsOn, endsOn: dialog.list.endsOn }}
          onClose={() => setDialog(null)}
          onSubmit={async (v) => {
            const r = await updateListAction(ws, dialog.list.id, v);
            return r.ok ? null : r.error;
          }}
        />
      )}
      {dialog?.t === "move" && (
        <MoveDialog
          open
          tree={tree}
          node={dialog.node}
          nodeId={dialog.id}
          onClose={() => setDialog(null)}
          onSubmit={async (dest) => {
            const cur = dialog.node === "list" ? tree.lists.find((l) => l.id === dialog.id) : tree.folders.find((f) => f.id === dialog.id);
            if (cur && cur.spaceId !== dest.spaceId) {
              const label = tree.spaces.find((x) => x.id === dest.spaceId)?.name ?? "outro espaço";
              // depois que a janela de mover fechar
              setTimeout(() => setDialog({ t: "dropMove", node: dialog.node, id: dialog.id, name: cur.name, destLabel: label, dest: { spaceId: dest.spaceId, folderId: dest.folderId ?? null } }), 0);
              return null;
            }
            const r = await moveNodeAction(ws, dialog.node, dialog.id, dest);
            return r.ok ? null : r.error;
          }}
        />
      )}
      {dialog?.t === "archive" && (
        <ConfirmDialog
          open
          onClose={() => setDialog(null)}
          title={`Arquivar “${dialog.name}”?`}
          description={
            dialog.node === "list"
              ? "A lista sai da barra lateral. Você pode restaurá-la depois."
              : "Tudo que está dentro também sai da barra lateral. Você pode restaurar depois."
          }
          confirmLabel="Arquivar"
          onConfirm={() => run(() => archiveNodeAction(ws, dialog.node, dialog.id, true))}
        />
      )}
    </div>
  );
}
