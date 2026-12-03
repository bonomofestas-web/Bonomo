import { format } from "date-fns";
import { ptBR } from "date-fns/locale";
import { AlertTriangle, Building2, CalendarClock, CalendarPlus, CheckSquare, Copy, ExternalLink, FolderTree, ListTree, Pause, Play, RefreshCw, Repeat, Target, Trash2, X } from "lucide-react";
import { useEffect, useState } from "react";
import Link from "../../shims/next-link";
import { FREQUENCY_LABEL, FREQUENCY_SHORT, type Routine, type RoutineFrequency } from "../../lib/routines";
import { Button, IconButton } from "../../ux-repositorio/button";
import { Switch } from "../../ux-repositorio/checkbox";
import { cn } from "../../ux-repositorio/cn";
import { DatePicker } from "../../ux-repositorio/date-picker";
import { AvatarGroup, Badge, EmptyState, Skeleton } from "../../ux-repositorio/display";
import { ConfirmDialog, Modal } from "../../ux-repositorio/modal";
import { BoardView } from "../../components/views/board/board-view";
import { ListView } from "../../components/views/list/list-view";
import { TimelineView } from "../../components/views/timeline/timeline-view";
import { DEFAULT_PREFS, type ViewPrefs } from "../../components/views/list/prefs";
import { Select } from "../../ux-repositorio/select";
import { useToast } from "../../ux-repositorio/toast";
import { getListData, getStorageProvider, getWorkspacePeople } from "../../lib/tasks";
import type { ListData } from "../../lib/tasks";
import type { Person } from "../../lib/tasks-logic";
import { useOtVenues } from "../../lib/venue-context";
import { requireUser } from "../../lib/auth";
import { setRoutineScope } from "../../shims/routine-scope";
import { TaskPanel } from "../../components/task/task-panel";
import { UnitBadge } from "../../components/unit-badge";
import { TasksStoreProvider } from "../../components/views/tasks-store";
import { deleteRoutineAction, duplicateRoutineAction, listDestinationsAction, listRoutinesAction, runRoutineNowAction, refreshRoutineAction, syncRoutineAction, updateRoutineAction } from "./routines-actions";

const fmt = (iso: string | null) => (iso ? format(new Date(iso), "EEE, d 'de' MMM yyyy", { locale: ptBR }) : "—");
const ORANGE = "#F97316";
const FREQ_OPTIONS = (Object.keys(FREQUENCY_LABEL) as RoutineFrequency[]).map((f) => ({ value: f, label: FREQUENCY_LABEL[f] }));

/** Lista de rotinas: nome, frequência, local, duração e próxima criação; pausar, editar o modelo e excluir. */
export function RoutinesView({ workspaceId, canEdit, canManage }: { workspaceId: string; canEdit: boolean; canManage: boolean }) {
  const toast = useToast();
  const [items, setItems] = useState<Routine[] | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [removing, setRemoving] = useState<Routine | null>(null);
  const { venues } = useOtVenues();
  const [duplicating, setDuplicating] = useState<Routine | null>(null);
  const [running, setRunning] = useState<string | null>(null);

  async function runNow(r: Routine) {
    setRunning(r.id);
    const res = await runRoutineNowAction(r.id);
    setRunning(null);
    if (!res.ok) return void toast.show({ title: res.error, tone: "error" });
    toast.show({ title: "Tarefa do período criada", description: `Está na lista ${r.location}.`, tone: "success" });
    void load();
  }
  const [people, setPeople] = useState<Person[]>([]);
  useEffect(() => {
    void getWorkspacePeople(workspaceId).then(setPeople, () => setPeople([]));
  }, [workspaceId]);

  async function load() {
    const r = await listRoutinesAction();
    if (r.ok) setItems(r.routines);
    else {
      setItems([]);
      toast.show({ title: r.error, tone: "error" });
    }
  }
  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function togglePause(r: Routine) {
    const res = await updateRoutineAction(r.id, { paused: !r.paused });
    if (!res.ok) return void toast.show({ title: res.error, tone: "error" });
    setItems((cur) => cur?.map((x) => (x.id === r.id ? { ...x, paused: !r.paused } : x)) ?? cur);
    toast.show({ title: r.paused ? "Rotina retomada" : "Rotina pausada", tone: "success" });
  }

  return (
    <div className="mx-auto max-w-6xl space-y-6 px-8 py-8">
      <header className="space-y-1">
        <h1 className="flex items-center gap-2 text-[1.3rem] font-extrabold tracking-[-0.02em]">
          <Repeat size={20} className="text-accent" /> Rotinas
        </h1>
        <p className="text-sm text-ink-3">
          Tarefas que se repetem. Cada rotina guarda um modelo (subtarefas, descrições, objetivos, responsáveis e campos) e cria uma cópia nova a cada período, concluída a anterior ou não. Mudar o modelo só afeta as próximas cópias.
        </p>
      </header>

      {items === null ? (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          <Skeleton className="h-52 w-full" />
          <Skeleton className="h-52 w-full" />
        </div>
      ) : items.length === 0 ? (
        <EmptyState icon={<Repeat size={22} />} title="Nenhuma rotina ainda" description='Abra uma tarefa principal e, em Campos extras > Repetir, escolha "Toda semana" (ou dia/mês).' />
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {items.map((r) => {
            const venue = venues.find((v) => v.id === r.venueId)?.name ?? "Sem unidade";
            const who = people.filter((p) => r.assigneeIds.includes(p.id));
            const ended = !!r.endsAt && new Date(r.nextRunAt) > new Date(r.endsAt);
            return (
              <article
                key={r.id}
                data-testid="routine-card"
                role="button"
                tabIndex={0}
                onClick={() => setEditing(r.id)}
                onKeyDown={(e) => e.key === "Enter" && e.target === e.currentTarget && setEditing(r.id)}
                className={cn("flex cursor-pointer flex-col gap-3 rounded-2xl border border-line bg-surface p-4 shadow-card transition-shadow hover:shadow-pop", r.paused && "opacity-65")}
                style={{ borderTop: `3px solid ${ORANGE}` }}
              >
                <div className="flex items-start justify-between gap-2">
                  <h2 className="line-clamp-2 min-w-0 text-[15px] leading-snug font-extrabold" title={r.title}>{r.title}</h2>
                  <span className="shrink-0"><Badge tone="accent">{r.paused ? "Pausada" : FREQUENCY_SHORT[r.frequency]}</Badge></span>
                </div>
                <dl className="space-y-1.5 text-[13px] text-ink-2">
                  <div className="flex items-center gap-2"><Building2 size={14} className="shrink-0 text-ink-3" /><dd className="truncate font-semibold">{venue}</dd></div>
                  <div className="flex items-center gap-2"><FolderTree size={14} className="shrink-0 text-ink-3" /><dd className="truncate" title={r.location}>{r.location}</dd></div>
                  <div className="flex items-center gap-2">
                    <CalendarClock size={14} className="shrink-0 text-ink-3" />
                    <dd className="truncate">{r.paused ? "Sem próximas criações" : ended ? "Encerrada" : `Próxima: ${fmt(r.nextRunAt)}`}</dd>
                  </div>
                </dl>
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-ink-3">
                  <span className="inline-flex items-center gap-1"><ListTree size={13} /> {r.subtaskCount} subtarefa{r.subtaskCount === 1 ? "" : "s"}</span>
                  <span className="inline-flex items-center gap-1"><Target size={13} /> {r.objectiveCount} objetivo{r.objectiveCount === 1 ? "" : "s"}</span>
                  <span className="inline-flex items-center gap-1"><CheckSquare size={13} /> {r.runsCount} criada{r.runsCount === 1 ? "" : "s"}</span>
                  <span>{r.endsAt ? `Até ${format(new Date(r.endsAt), "d MMM yyyy", { locale: ptBR })}` : "Sem fim"}</span>
                </div>
                {r.lastError && (
                  <p className="flex items-center gap-1 text-xs text-danger" title={r.lastError}><AlertTriangle size={12} /> Falha na última criação</p>
                )}
                <div className="mt-auto flex items-center gap-2 border-t border-line pt-3" onClick={(e) => e.stopPropagation()}>
                  {who.length > 0 ? (
                    <>
                      <AvatarGroup people={who} max={4} size="xs" />
                      <span className="min-w-0 flex-1 truncate text-xs text-ink-2">{who.map((p) => p.name).join(", ")}</span>
                    </>
                  ) : (
                    <span className="flex-1 text-xs text-ink-3">Sem responsável</span>
                  )}
                  {r.sourceTaskId && (
                    <Link href={`/w/${workspaceId}/l/${r.listId}?task=${r.sourceTaskId}`} title="Abrir a tarefa de origem" className="grid size-8 place-items-center rounded-ui text-ink-3 hover:bg-surface-2 hover:text-ink">
                      <ExternalLink size={15} />
                    </Link>
                  )}
                  {canEdit && (
                    <>
                      <IconButton label={r.paused ? "Retomar" : "Pausar"} onClick={() => void togglePause(r)}>
                        {r.paused ? <Play size={15} /> : <Pause size={15} />}
                      </IconButton>
                      <IconButton label="Criar agora a tarefa do período atual" disabled={running === r.id} onClick={() => void runNow(r)}>
                        <CalendarPlus size={15} />
                      </IconButton>
                      {canManage && (
                        <IconButton label="Duplicar para outra unidade" onClick={() => setDuplicating(r)}>
                          <Copy size={15} />
                        </IconButton>
                      )}
                      <IconButton label="Excluir rotina" onClick={() => setRemoving(r)}>
                        <Trash2 size={15} />
                      </IconButton>
                    </>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}

      {editing && items?.find((x) => x.id === editing) && (
        <RoutineTaskModal
          key={editing}
          routine={items.find((x) => x.id === editing)!}
          workspaceId={workspaceId}
          canEdit={canEdit}
          onClose={() => {
            setEditing(null);
            void load();
          }}
        />
      )}

      {duplicating && (
        <DuplicateDialog
          routine={duplicating}
          venues={venues}
          onClose={() => setDuplicating(null)}
          onDone={() => {
            setDuplicating(null);
            void load();
          }}
        />
      )}

      <ConfirmDialog
        open={!!removing}
        onClose={() => setRemoving(null)}
        title="Excluir esta rotina?"
        description="Novas cópias deixam de ser criadas. As tarefas que já foram criadas continuam na lista."
        confirmLabel="Excluir rotina"
        danger
        onConfirm={async () => {
          const r = removing;
          setRemoving(null);
          if (!r) return;
          const res = await deleteRoutineAction(r.id);
          if (!res.ok) return void toast.show({ title: res.error, tone: "error" });
          setItems((cur) => cur?.filter((x) => x.id !== r.id) ?? cur);
        }}
      />
    </div>
  );
}

function DuplicateDialog({ routine, venues, onClose, onDone }: { routine: Routine; venues: Array<{ id: string; name: string }>; onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const [lists, setLists] = useState<Array<{ id: string; label: string; venueId: string }>>([]);
  const [venueId, setVenueId] = useState("");
  const [listId, setListId] = useState("");
  const [keep, setKeep] = useState(true);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    void listDestinationsAction().then((r) => (r.ok ? setLists(r.lists) : toast.show({ title: r.error, tone: "error" })));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const options = lists.filter((l) => l.venueId === venueId && l.id !== routine.listId);
  return (
    <Modal open onClose={onClose} size="md" title="Duplicar rotina" description={`Cria uma rotina nova a partir de "${routine.title}".`}>
      <div className="space-y-3 pb-2">
        <div className="space-y-1">
          <span className="text-xs font-semibold text-ink-3">Unidade de destino</span>
          <Select value={venueId || null} placeholder="Escolha a unidade" onChange={(v) => { setVenueId(v ?? ""); setListId(""); }} options={venues.map((v) => ({ value: v.id, label: v.name }))} ariaLabel="Unidade de destino" />
        </div>
        <div className="space-y-1">
          <span className="text-xs font-semibold text-ink-3">Lista onde as tarefas serão criadas</span>
          <Select value={listId || null} disabled={!venueId} placeholder={venueId && options.length === 0 ? "Esta unidade não tem lista: crie uma em Projetos" : "Escolha a lista"} onChange={(v) => setListId(v ?? "")} options={options.map((l) => ({ value: l.id, label: l.label }))} ariaLabel="Lista de destino" />
        </div>
        <label className="flex items-center justify-between gap-3 rounded-ui border border-line px-3 py-2 text-sm">
          <span>
            Manter os responsáveis
            <span className="block text-xs text-ink-3">Desligue se a equipe da outra unidade for diferente.</span>
          </span>
          <Switch checked={keep} onChange={setKeep} label="Manter os responsáveis" />
        </label>
        <p className="text-xs text-ink-3">Etiquetas são recriadas na lista de destino. Campos personalizados só vão se a lista tiver um campo com o mesmo nome e tipo.</p>
        <div className="flex justify-end gap-2 pt-1">
          <Button variant="ghost" onClick={onClose}>Cancelar</Button>
          <Button
            variant="primary"
            loading={busy}
            disabled={!listId}
            onClick={async () => {
              setBusy(true);
              const r = await duplicateRoutineAction(routine.id, listId, keep);
              setBusy(false);
              if (!r.ok) return void toast.show({ title: r.error, tone: "error" });
              toast.show({ title: "Rotina duplicada", tone: "success" });
              onDone();
            }}
          >
            Duplicar
          </Button>
        </div>
      </div>
    </Modal>
  );
}

/* ───────────── Edição do modelo: o MESMO painel das tarefas ───────────── */
function RoutineTaskModal({ routine, workspaceId, canEdit, onClose }: { routine: Routine; workspaceId: string; canEdit: boolean; onClose: () => void }) {
  const toast = useToast();
  const rootId = routine.templateTaskId;
  const [data, setData] = useState<{ list: ListData; userId: string; storage: "supabase" | "google-drive" | "none" } | null>(null);
  const [taskId, setTaskId] = useState(rootId ?? "");
  const [cfg, setCfg] = useState(routine);
  const [view, setView] = useState<"task" | "list" | "timeline" | "board">("task");
  const [prefs, setPrefs] = useState<ViewPrefs>({ ...DEFAULT_PREFS, subtasks: "expanded", showClosed: true });

  useEffect(() => {
    let alive = true;
    if (!rootId) {
      toast.show({ title: "Esta rotina ainda não tem modelo.", tone: "error" });
      onClose();
      return;
    }
    setRoutineScope(routine.id);
    void (async () => {
      const [list, user, storage] = await Promise.all([getListData(workspaceId, routine.listId), requireUser(), getStorageProvider(workspaceId, routine.listId)]);
      if (!alive || !list) return;
      // só as tarefas do modelo (a tarefa escondida e o que está dentro dela)
      const ids = new Set([rootId]);
      for (let grew = true; grew; ) {
        grew = false;
        for (const t of list.tasks) if (t.parentId && ids.has(t.parentId) && !ids.has(t.id)) { ids.add(t.id); grew = true; }
      }
      const tasks = list.tasks.filter((t) => ids.has(t.id));
      if (!tasks.length) {
        toast.show({ title: "Não foi possível abrir o modelo.", tone: "error" });
        return onClose();
      }
      setData({ list: { ...list, tasks, deps: list.deps.filter((d) => ids.has(d.predecessorId) && ids.has(d.successorId)), relations: list.relations.filter((d) => ids.has(d.predecessorId) && ids.has(d.successorId)) }, userId: user.id, storage });
    })().catch(() => {
      toast.show({ title: "Não foi possível abrir o modelo.", tone: "error" });
      onClose();
    });
    return () => {
      alive = false;
      // atualiza o resumo (nome e contagens) e só então esconde o modelo de novo
      void syncRoutineAction(routine.id).finally(() => setRoutineScope(null));
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [routine.id]);

  async function patch(p: Parameters<typeof updateRoutineAction>[1], local: Partial<Routine>) {
    const r = await updateRoutineAction(routine.id, p);
    if (!r.ok) return void toast.show({ title: r.error, tone: "error" });
    setCfg((c) => ({ ...c, ...local }));
  }

  const close = () => {
    void syncRoutineAction(routine.id).finally(onClose);
  };

  if (!data) return null;
  const viewTabs = (
    <div className="flex items-center gap-1" role="tablist" aria-label="Modo de visualização">
      {(
        [
          ["task", "Tarefa"],
          ["list", "Lista"],
          ["timeline", "Cronograma"],
          ["board", "Quadro"],
        ] as const
      ).map(([id, label]) => (
        <button key={id} type="button" role="tab" aria-selected={view === id} onClick={() => setView(id)} className={cn("h-7 rounded-md px-3 text-xs font-semibold", view === id ? "text-white" : "text-ink-2 hover:bg-surface-2")} style={view === id ? { background: "#F97316" } : undefined}>
          {label}
        </button>
      ))}
    </div>
  );
  const viewProps = { editable: canEdit, currentUserId: data.userId, prefs, patchPrefs: (p: Partial<ViewPrefs>) => setPrefs((c) => ({ ...c, ...p })), onOpenTask: (id: string) => { setTaskId(id); setView("task"); } };
  const toolbar = (
    <div className="flex flex-wrap items-center gap-x-5 gap-y-2 border-b border-line px-6 py-2 text-xs" style={{ background: "color-mix(in srgb, #F97316 9%, transparent)" }}>
      {viewTabs}
      <label className="flex items-center gap-2">
        <span className="font-semibold text-ink-3">Repetir</span>
        <span className="w-36">
          <Select value={cfg.frequency} disabled={!canEdit} onChange={(v) => v && void patch({ frequency: v as RoutineFrequency }, { frequency: v as RoutineFrequency })} options={FREQ_OPTIONS} ariaLabel="Frequência" />
        </span>
      </label>
      <span className="flex items-center gap-2">
        <span className="font-semibold text-ink-3">Próxima criação</span>
        <DatePicker
          value={new Date(cfg.nextRunAt)}
          disabled={!canEdit}
          clearable={false}
          onChange={(d) => {
            if (!d) return;
            const prev = new Date(cfg.nextRunAt);
            d.setHours(prev.getHours(), prev.getMinutes(), 0, 0);
            void patch({ nextRunAt: d.toISOString() }, { nextRunAt: d.toISOString() });
          }}
        />
      </span>
      <span className="flex items-center gap-2">
        <span className="font-semibold text-ink-3">Até</span>
        <DatePicker
          value={cfg.endsAt ? new Date(cfg.endsAt) : null}
          disabled={!canEdit}
          placeholder="Sem fim"
          onChange={(d) => {
            const iso = d ? new Date(d.getFullYear(), d.getMonth(), d.getDate(), 23, 59, 59).toISOString() : null;
            void patch({ endsAt: iso }, { endsAt: iso });
          }}
        />
      </span>
      <label className="flex items-center gap-2">
        <span className="font-semibold text-ink-3">Pausada</span>
        <Switch checked={cfg.paused} disabled={!canEdit} onChange={(v) => void patch({ paused: v }, { paused: v })} label="Pausada" />
      </label>
      {canEdit && routine.sourceTaskId && (
        <Button
          size="sm"
          variant="ghost"
          leftIcon={<RefreshCw size={13} />}
          title="Substitui o modelo pela tarefa de origem como ela está agora"
          onClick={async () => {
            const r = await refreshRoutineAction(routine.id);
            if (!r.ok) return void toast.show({ title: r.error, tone: "error" });
            toast.show({ title: "Modelo refeito pela tarefa de origem. Abra a rotina de novo.", tone: "success" });
            onClose();
          }}
        >
          Puxar da tarefa de origem
        </Button>
      )}
      <span className="ml-auto text-ink-3">Salva sozinho · vale para as próximas cópias</span>
    </div>
  );

  return (
    <TasksStoreProvider workspaceId={workspaceId} data={data.list} rootParentId={rootId as string}>
      {view !== "task" ? (
        <Modal open onClose={close} size="taskFull" bare title="Rotina">
          <div className="flex h-full min-h-0 flex-col" style={{ border: "3px solid #F97316", borderRadius: 16 }}>
            <header className="flex flex-wrap items-center gap-3 border-b border-line px-5 py-2.5">
              <span className="rounded px-1.5 py-0.5 text-[11px] font-extrabold text-white" style={{ background: "#F97316" }}>Editando rotina</span>
              <UnitBadge spaceId={data.list.list.spaceId} />
              <p className="min-w-0 flex-1 truncate text-xs text-ink-3">Rotinas / <span className="text-ink-2">{cfg.title}</span></p>
              {viewTabs}
              <IconButton label="Fechar" onClick={close}>
                <X size={16} />
              </IconButton>
            </header>
            <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
              {view === "timeline" ? <TimelineView {...viewProps} /> : view === "board" ? <BoardView {...viewProps} /> : <ListView {...viewProps} />}
            </div>
          </div>
        </Modal>
      ) : (
      <TaskPanel
        taskId={taskId}
        workspaceId={workspaceId}
        currentUserId={data.userId}
        editable={canEdit}
        canModerate={false}
        storageProvider={data.storage}
        onClose={close}
        onOpenTask={setTaskId}
        routine={{ rootId: rootId as string, toolbar }}
      />
      )}
    </TasksStoreProvider>
  );
}
