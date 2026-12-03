import { CalendarDays, GanttChart, Kanban, List as ListIcon, Pin, Plus } from "lucide-react";
import { usePathname, useRouter, useSearchParams } from "../../shims/next-navigation";
import { Component, useMemo, useState, type ReactNode } from "react";
import type { ListData } from "../../lib/tasks";
import { canEdit, canManage, type Role } from "../../lib/roles";
import { clearPersisted, usePersistedState } from "../../lib/use-persisted-state";
import type { SavedView, ViewVisibility } from "../../lib/views";
import { Button } from "../../ux-repositorio/button";
import { Menu } from "../../ux-repositorio/menu";
import { Tabs, type TabItem } from "../../ux-repositorio/tabs";
import { useToast } from "../../ux-repositorio/toast";
import { createViewAction, deleteViewAction, setDefaultViewAction, updateViewAction } from "../../routes/list/views-actions";
import { MoveTasksDialog } from "../task/move-tasks-dialog";
import { TaskPanel } from "../task/task-panel";
import { BoardView } from "./board/board-view";
import { CalendarView } from "./calendar/calendar-view";
import { ListView } from "./list/list-view";
import { ToolbarSlotContext } from "./list/toolbar";
import { DEFAULT_PREFS, type ViewId, type ViewPrefs } from "./list/prefs";
import { TasksStoreProvider } from "./tasks-store";
import { TimelineView } from "./timeline/timeline-view";
import { ViewsContext, type ViewsApi } from "./views-context";

const TYPES: Array<{ id: ViewId; label: string; icon: React.ReactNode }> = [
  { id: "list", label: "Lista", icon: <ListIcon size={14} /> },
  { id: "board", label: "Quadro", icon: <Kanban size={14} /> },
  { id: "timeline", label: "Cronograma", icon: <GanttChart size={14} /> },
  { id: "calendar", label: "Calendário", icon: <CalendarDays size={14} /> },
];

/** Barreira de erro por visão: se uma visão quebrar, mostra como recuperar em vez de derrubar a tela inteira. */
class ViewBoundary extends Component<{ resetKey: string; onReset: () => void; children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null };
  static getDerivedStateFromError(error: Error) {
    return { error };
  }
  componentDidCatch(error: Error) {
    console.error("[Projetos] erro ao abrir visualização", error);
  }
  componentDidUpdate(prev: { resetKey: string }) {
    if (prev.resetKey !== this.props.resetKey && this.state.error) this.setState({ error: null });
  }
  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="grid flex-1 place-items-center p-10 text-center" data-testid="view-error">
        <div className="max-w-sm space-y-3">
          <p className="font-semibold">Não foi possível abrir esta visualização</p>
          <p className="text-sm text-ink-2">Alguma preferência salva neste navegador ficou inválida. Restaure a visão padrão para voltar a usar a lista.</p>
          <Button
            variant="primary"
            size="sm"
            onClick={() => {
              this.setState({ error: null });
              this.props.onReset();
            }}
          >
            Restaurar visão padrão
          </Button>
        </div>
      </div>
    );
  }
}

/** Apaga as preferências locais (visão, cronograma, calendário) de uma lista. */
function clearListPrefs(listId: string) {
  try {
    const keys: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && k.startsWith("opentask:") && k.endsWith(`:${listId}`)) keys.push(k);
    }
    keys.forEach((k) => clearPersisted(k));
  } catch {
    /* sem acesso ao armazenamento */
  }
}

/** Área de trabalho de uma lista: estado compartilhado das tarefas + abas de visão (padrão e salvas). */
export function ListWorkspace({
  workspaceId,
  data,
  role,
  currentUserId,
  storageProvider,
  views: initialViews,
}: {
  workspaceId: string;
  data: ListData;
  role: Role;
  currentUserId: string;
  storageProvider: "supabase" | "google-drive" | "none";
  views: SavedView[];
}) {
  const router = useRouter();
  const pathname = usePathname();
  const search = useSearchParams();
  const taskId = search.get("task");
  const toast = useToast();
  const listId = data.list.id;
  const [views, setViews] = useState<SavedView[]>(initialViews);
  // a barra de ferramentas da visão é desenhada aqui, na mesma faixa das abas
  const [toolbarSlot, setToolbarSlot] = useState<HTMLDivElement | null>(null);
  const [activeId, setActiveId] = useState<string | null>(() => {
    const q = search.get("view");
    if (q && initialViews.some((v) => v.id === q)) return q;
    return initialViews.find((v) => v.isDefault)?.id ?? null;
  });
  const active = views.find((v) => v.id === activeId) ?? null;

  // sem visão salva: preferências pessoais da lista; com visão salva: rascunho local por cima da configuração salva
  const initial = useMemo<ViewPrefs>(() => (active ? { ...DEFAULT_PREFS, ...(active.config as Partial<ViewPrefs>) } : DEFAULT_PREFS), [active]);
  const key = active ? `opentask:view-draft:${active.id}` : `opentask:list-prefs:${listId}`;
  const [prefs, setPrefs] = usePersistedState<ViewPrefs>(key, initial);
  const patch = (p: Partial<ViewPrefs>) => setPrefs(p);
  const editable = canEdit(role);
  const onOpenTask = (id: string) => {
    const p = new URLSearchParams(search.toString());
    p.set("task", id);
    router.push(`${pathname}?${p}`, { scroll: false });
  };

  const dirty = !!active && JSON.stringify(prefs) !== JSON.stringify(initial);
  const canManageView = !!active && (active.ownerId === currentUserId || canManage(role));

  function go(id: string | null) {
    setActiveId(id);
    const p = new URLSearchParams(search.toString());
    if (id) p.set("view", id);
    else p.delete("view");
    const qs = p.toString();
    router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
  }

  const replaceView = (v: SavedView) => setViews((cur) => cur.map((x) => (x.id === v.id ? v : x)));

  async function update(patchBody: Parameters<typeof updateViewAction>[2], then?: () => void) {
    if (!active) return;
    const r = await updateViewAction(workspaceId, active.id, patchBody);
    if (!r.ok) return void toast.show({ title: r.error, tone: "error" });
    replaceView(r.view);
    then?.();
  }

  async function create(name: string, config: Record<string, unknown>, visibility: ViewVisibility = "shared") {
    const r = await createViewAction(workspaceId, listId, { name, config, visibility });
    if (!r.ok) return void toast.show({ title: r.error, tone: "error" });
    setViews((cur) => [...cur, r.view]);
    go(r.view.id);
  }

  const api: ViewsApi = {
    active,
    canManage: canManageView,
    dirty,
    rename: (name) => void update({ name }),
    setVisibility: (v) => void update({ visibility: v }),
    setPinned: (on) => void update({ isPinned: on }),
    setDefault: async (on) => {
      if (!active) return;
      const r = await setDefaultViewAction(workspaceId, active.id, on);
      if (!r.ok) return void toast.show({ title: r.error, tone: "error" });
      setViews((cur) => cur.map((x) => ({ ...x, isDefault: on && x.id === active.id })));
    },
    copyLink: () => {
      if (!active) return;
      void navigator.clipboard.writeText(`${window.location.origin}${pathname}?view=${active.id}`);
      toast.show({ title: "Link da visualização copiado", tone: "success" });
    },
    save: () => void update({ config: prefs as unknown as Record<string, unknown> }, () => clearPersisted(key)),
    discard: () => clearPersisted(key),
    saveAsNew: () => void create(active ? `${active.name} (cópia)` : "Nova visualização", prefs as unknown as Record<string, unknown>),
    remove: async () => {
      if (!active) return;
      const r = await deleteViewAction(workspaceId, active.id);
      if (!r.ok) return void toast.show({ title: r.error, tone: "error" });
      clearPersisted(key);
      setViews((cur) => cur.filter((x) => x.id !== active.id));
      go(null);
    },
  };

  const ordered = [...views].sort((a, b) => Number(b.isPinned) - Number(a.isPinned) || a.position - b.position);
  const tabs: Array<TabItem<string>> = [
    ...TYPES.map((t) => ({ id: t.id as string, label: t.label, icon: t.icon })),
    ...ordered.map((v) => ({ id: `v:${v.id}`, label: v.name, icon: v.isPinned ? <Pin size={12} /> : (TYPES.find((t) => t.id === ((v.config as Partial<ViewPrefs>).view ?? "list"))?.icon ?? <ListIcon size={14} />) })),
  ];
  const tabValue = active ? `v:${active.id}` : prefs.view;

  function onTab(id: string) {
    if (id.startsWith("v:")) return go(id.slice(2));
    if (active) go(null);
    setTimeout(() => setPrefs({ view: id as ViewId }), 0);
  }

  return (
    <TasksStoreProvider workspaceId={workspaceId} data={data}>
      <ViewsContext.Provider value={api}>
      <ToolbarSlotContext.Provider value={toolbarSlot}>
        <div className="flex flex-wrap items-center gap-2 border-b border-line bg-surface px-6 py-2">
          <div className="min-w-0 flex-1 overflow-x-auto">
            <Tabs variant="pill" tabs={tabs} value={tabValue} onChange={onTab} />
          </div>
          {dirty && (
            <div className="flex shrink-0 items-center gap-1.5" data-testid="view-dirty">
              <Button variant="ghost" size="sm" onClick={api.discard}>
                Descartar
              </Button>
              <Button variant="primary" size="sm" onClick={api.save} disabled={!canManageView}>
                Salvar visualização
              </Button>
            </div>
          )}
          {editable && (
            <Menu
              trigger={
                <button type="button" aria-label="Nova visualização" title="Nova visualização" className="inline-flex h-8 shrink-0 items-center gap-1 rounded-ui px-2 text-[13px] font-medium text-ink-2 hover:bg-surface-2 hover:text-ink">
                  <Plus size={14} />
                </button>
              }
              items={TYPES.map((t) => ({
                id: t.id,
                label: t.label,
                icon: t.icon,
                onSelect: () => void create(`${t.label} ${views.length + 1}`, { ...DEFAULT_PREFS, view: t.id }),
              }))}
            />
          )}
          <div ref={setToolbarSlot} className="ml-auto flex shrink-0 items-center" />
        </div>
        <ViewBoundary
          resetKey={`${listId}:${activeId ?? ""}:${prefs.view}`}
          onReset={() => {
            clearListPrefs(listId);
            if (active) clearPersisted(key);
            go(null);
          }}
        >
          {prefs.view === "board" ? (
            <BoardView editable={editable} currentUserId={currentUserId} onOpenTask={onOpenTask} prefs={prefs} patchPrefs={patch} />
          ) : prefs.view === "calendar" ? (
            <CalendarView editable={editable} currentUserId={currentUserId} onOpenTask={onOpenTask} prefs={prefs} patchPrefs={patch} />
          ) : prefs.view === "timeline" ? (
            <TimelineView editable={editable} currentUserId={currentUserId} onOpenTask={onOpenTask} prefs={prefs} patchPrefs={patch} />
          ) : (
            <ListView editable={editable} currentUserId={currentUserId} onOpenTask={onOpenTask} prefs={prefs} patchPrefs={patch} />
          )}
        </ViewBoundary>
        <MoveTasksDialog />
        {taskId && (
          <TaskPanel
            taskId={taskId}
            workspaceId={workspaceId}
            currentUserId={currentUserId}
            editable={editable}
            canModerate={canManage(role)}
            storageProvider={storageProvider}
            onClose={() => {
              const p = new URLSearchParams(search.toString());
              p.delete("task");
              const qs = p.toString();
              router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
            }}
            onOpenTask={onOpenTask}
            coversEnabled={prefs.boardCovers === true || views.some((v) => (v.config as Partial<ViewPrefs>).boardCovers === true)}
          />
        )}
      </ToolbarSlotContext.Provider>
      </ViewsContext.Provider>
    </TasksStoreProvider>
  );
}
