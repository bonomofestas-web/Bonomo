import type { RealtimePostgresChangesPayload } from "@supabase/supabase-js";
import { Archive, CalendarDays, Check, ImageIcon, Pin, ChevronDown, FolderInput, ChevronUp, CircleDot, Copy, Expand, Flag, Link2, Maximize2, MessageSquare, Minimize2, MoreHorizontal, PanelRight, PanelRightClose, Plus, Repeat, Settings2, SquareDashed, Tag as TagIcon, Timer, Users, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import {
  addCommentAction,
  addLinkAttachmentAction,
  deleteCommentAction,
  editCommentAction,
  linkCommentAttachmentsAction,
  loadTaskDetailAction,
} from "../../routes/list/panel-actions";
import { reopenCommentAction, resolveCommentAction } from "../../routes/list/objective-actions";
import { updateTaskAction } from "../../routes/list/task-actions";
import { mapActivity, mapComment, type ActivityItem, type Attachment, type TaskComment, type TaskDetail } from "../../lib/task-detail";
import { formatDuration, parseDuration } from "../../lib/duration";
import { subtaskProgress, childrenMap, type Dependency, type Task } from "../../lib/tasks-logic";
import { subscribeAuthed } from "../../shims/supabase-client";
import { Button, IconButton } from "../../ux-repositorio/button";
import { cn } from "../../ux-repositorio/cn";
import { SchedulePicker, type Schedule } from "../../ux-repositorio/schedule-picker";
import { fieldTypeMeta } from "../../ux-repositorio/field-types";
import { FieldValueEditor } from "../../ux-repositorio/field-value";
import { formatRelativeDate } from "../../ux-repositorio/date-utils";
import { AvatarGroup, Skeleton } from "../../ux-repositorio/display";
import { Input, Textarea } from "../../ux-repositorio/input";
import { Menu } from "../../ux-repositorio/menu";
import { ConfirmDialog, Drawer, Modal } from "../../ux-repositorio/modal";
import { PriorityPicker, StatusPicker, UserPicker } from "../../ux-repositorio/pickers";
import { Select } from "../../ux-repositorio/select";
import { TAG_COLORS } from "../../ux-repositorio/tag-colors";
import { TagPicker, TagPill } from "../../ux-repositorio/tags";
import { useToast } from "../../ux-repositorio/toast";
import { StatusCircle } from "../views/list/cells";
import { useTasksStore } from "../views/tasks-store";
import { formatCode } from "../../lib/codes";
import { usePersistedState } from "../../lib/use-persisted-state";
import { AttachmentsSection } from "./attachments-section";
import { FieldManagerDialog } from "./field-manager";
import { ObjectivesSection } from "./objectives-section";
import { RichEditor, type EditorActions } from "./rich-editor";
import { UnitBadge } from "../unit-badge";
import { importDriveLink, uploadToTask } from "../../lib/upload";
import { embedThumb, toEmbed } from "../../lib/embed-url";
import { FREQUENCY_LABEL, type Routine, type RoutineFrequency } from "../../lib/routines";
import { createRoutineAction, getRoutineAction } from "../../routes/routines/routines-actions";
import { useOtRouter } from "../../shims/router";
import { format } from "date-fns";
import { ptBR } from "date-fns/locale";
import { isImage } from "../../lib/media";
import { isPendingId } from "../../lib/local-media";
import { Popover } from "../../ux-repositorio/popover";
import { useOtVenues } from "../../lib/venue-context";
import { compressImage, enqueueImage, isFastImage, pendingAttachment, rememberLocal } from "../../lib/local-media";
import { LinkedChip, RelationField } from "./relation-field";
import { AttachmentViewer, type PinDraft } from "./attachment-viewer";
import { CommentComposer } from "./comment-composer";
import { Feed } from "./feed";

/** Edição do modelo de uma rotina: mesmo painel, sem atividade/comentários, caminho "Rotinas / …" e borda laranja. */
export type RoutinePanel = { rootId: string; toolbar: React.ReactNode };

type Change = RealtimePostgresChangesPayload<Record<string, unknown>>;

type PanelMode = "side" | "center" | "full";
type PanelPrefs = { mode: PanelMode; showEmpty: boolean; sideOpen?: boolean; detailsOpen?: boolean };
const PANEL_PREFS: PanelPrefs = { mode: "center", showEmpty: false, sideOpen: true, detailsOpen: false };
const PINNED_DEFAULT: { ids: string[] } = { ids: [] };
const MODE_LABEL: Record<PanelMode, string> = { side: "Painel lateral", center: "Janela no centro", full: "Página inteira" };
const PANEL_KEY = "opentask:task-panel-v2";

/** "Repetir": tarefa principal vira rotina (modelo com toda a estrutura; cópia nova a cada período). */
function RoutineControl({ task, workspaceId, editable }: { task: Task; workspaceId: string; editable: boolean }) {
  const toast = useToast();
  const router = useOtRouter();
  const [info, setInfo] = useState<Routine | null>(null);
  const [busy, setBusy] = useState(false);
  const routineId = task.routineId ?? null;
  useEffect(() => {
    let alive = true;
    if (!routineId) return void setInfo(null);
    void getRoutineAction(routineId).then((r) => alive && setInfo(r.ok ? r.routine : null));
    return () => {
      alive = false;
    };
  }, [routineId]);

  const goRoutines = () => router.navigate(`/w/${workspaceId}/routines`);

  if (routineId && info) {
    const isSource = info.sourceTaskId === task.id;
    return (
      <div className="flex min-w-0 flex-wrap items-center gap-2 py-1 text-sm">
        <span className="rounded-md bg-accent-soft px-2 py-0.5 text-xs font-semibold text-accent">{FREQUENCY_LABEL[info.frequency]}</span>
        <span className="truncate text-xs text-ink-3">
          {isSource ? "Modelo desta rotina" : "Criada pela rotina"}
          {info.paused ? " · pausada" : ` · próxima em ${format(new Date(info.nextRunAt), "d MMM", { locale: ptBR })}`}
        </span>
        <button type="button" onClick={goRoutines} className="text-xs font-medium text-accent hover:underline">
          Gerenciar
        </button>
      </div>
    );
  }
  if (task.parentId) return <span className="py-1 text-xs text-ink-3">A subtarefa repete junto com a tarefa principal.</span>;
  return (
    <div className="w-48">
      <Select
        value="none"
        disabled={!editable || busy}
        ariaLabel="Repetir"
        onChange={async (v) => {
          if (!v || v === "none") return;
          setBusy(true);
          const r = await createRoutineAction(task.id, v as RoutineFrequency);
          setBusy(false);
          if (!r.ok) return void toast.show({ title: r.error, tone: "error" });
          const g = await getRoutineAction(r.routineId);
          if (g.ok) setInfo(g.routine);
          toast.show({
            title: "Tarefa virou rotina",
            description: "A estrutura (subtarefas, descrições, objetivos) foi guardada como modelo. Veja em Rotinas.",
            tone: "success",
          });
        }}
        options={[
          { value: "none", label: "Não repete" },
          { value: "daily", label: "Todo dia", description: "Cria uma cópia nova todo dia" },
          { value: "weekly", label: "Toda semana", description: "Cria uma cópia nova a cada 7 dias" },
          { value: "monthly", label: "Todo mês", description: "Cria uma cópia nova a cada mês" },
        ]}
      />
    </div>
  );
}

/** Propriedade da faixa compacta: rótulo pequeno em cima, valor editável embaixo. */
function PropChip({ icon, label, children }: { icon?: React.ReactNode; label: string; children: React.ReactNode }) {
  return (
    <div className="min-w-0 space-y-0.5">
      <span className="flex items-center gap-1 text-[10.5px] font-semibold tracking-wide text-ink-3 uppercase">
        {icon}
        {label}
      </span>
      <div className="min-w-0">{children}</div>
    </div>
  );
}

export function TaskPanel({
  taskId,
  workspaceId,
  currentUserId,
  editable,
  canModerate,
  storageProvider,
  onClose,
  onOpenTask,
  coversEnabled,
  routine,
  headerExtra,
}: {
  headerExtra?: React.ReactNode;
  routine?: RoutinePanel;
  taskId: string;
  workspaceId: string;
  currentUserId: string;
  editable: boolean;
  canModerate: boolean;
  storageProvider: "supabase" | "google-drive" | "none";
  onClose: () => void;
  onOpenTask: (id: string) => void;
  /** F5: capa só existe quando o Quadro desta lista está com "Mostrar capas" ligado */
  coversEnabled?: boolean;
}) {
  const store = useTasksStore();
  const [prefs, setPrefs] = usePersistedState<PanelPrefs>(PANEL_KEY, PANEL_PREFS);
  const task = store.tasks.find((t) => t.id === taskId);
  const Shell = routine ? CenterShell : prefs.mode === "side" ? SideShell : prefs.mode === "full" ? FullShell : CenterShell;

  return (
    <Shell onClose={onClose} title={task?.title ?? "Tarefa"}>
      {task ? (
        <PanelContent
          key={task.id}
          mode={prefs.mode}
          onChangeMode={(m) => setPrefs({ mode: m })}
          coversEnabled={coversEnabled}
          routine={routine}
          headerExtra={headerExtra}
          task={task}
          workspaceId={workspaceId}
          currentUserId={currentUserId}
          editable={editable}
          canModerate={canModerate}
          storageProvider={storageProvider}
          onClose={onClose}
          onOpenTask={onOpenTask}
        />
      ) : (
        <div className="grid flex-1 place-items-center p-10 text-center">
          <div className="space-y-3">
            <p className="font-semibold">Tarefa não encontrada</p>
            <p className="text-sm text-ink-2">Ela pode ter sido excluída ou movida para outra lista.</p>
            <Button onClick={onClose}>Fechar</Button>
          </div>
        </div>
      )}
    </Shell>
  );
}

type ShellProps = { onClose: () => void; title: string; children: React.ReactNode };
function SideShell({ onClose, title, children }: ShellProps) {
  return (
    <Drawer open onClose={onClose} width={1200} title={title}>
      {children}
    </Drawer>
  );
}
function CenterShell({ onClose, title, children }: ShellProps) {
  return (
    <Modal open onClose={onClose} size="task" bare title={title}>
      {children}
    </Modal>
  );
}
function FullShell({ onClose, title, children }: ShellProps) {
  return (
    <Modal open onClose={onClose} size="taskFull" bare title={title}>
      {children}
    </Modal>
  );
}

function PanelContent({
  task,
  workspaceId,
  currentUserId,
  editable,
  canModerate,
  storageProvider,
  onClose,
  onOpenTask,
  mode,
  onChangeMode,
  coversEnabled = false,
  routine,
  headerExtra,
}: {
  headerExtra?: React.ReactNode;
  routine?: RoutinePanel;
  coversEnabled?: boolean;
  mode: PanelMode;
  onChangeMode: (m: PanelMode) => void;
  task: Task;
  workspaceId: string;
  currentUserId: string;
  editable: boolean;
  canModerate: boolean;
  storageProvider: "supabase" | "google-drive" | "none";
  onClose: () => void;
  onOpenTask: (id: string) => void;
}) {
  // F5: arquivar/excluir depende da permissão do membro (Aplicativos > Projetos > Equipe)
  const canDeleteTasks = useOtVenues().perms?.tasks_delete ?? false;
  const store = useTasksStore();
  const toast = useToast();
  const [detail, setDetail] = useState<TaskDetail | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [desc, setDesc] = useState("");
  const [descSaved, setDescSaved] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [viewer, setViewer] = useState<{ attachmentId: string; pinId: string | null } | null>(null);
  const [subTitle, setSubTitle] = useState("");
  const subInput = useRef<HTMLInputElement>(null);
  const [prefs, setPrefs] = usePersistedState<PanelPrefs>(PANEL_KEY, PANEL_PREFS);
  // campos extras fixados (aparecem mesmo com o bloco fechado), por lista
  const [pinState, setPinState] = usePersistedState<{ ids: string[] }>(`opentask:extras-pinned:${task.listId}`, PINNED_DEFAULT);
  const sideOpen = !routine && prefs.sideOpen !== false;
  const detailsOpen = prefs.detailsOpen === true;
  const setDetailsOpen = (v: boolean) => setPrefs({ detailsOpen: v });
  // modo foco: a descrição ocupa a tela inteira, como uma folha de documento
  const [focus, setFocus] = useState(false);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.shiftKey && (e.key === "F" || e.key === "f")) {
        e.preventDefault();
        setFocus((f) => !f);
      } else if (e.key === "Escape" && focus) {
        // não deixa o Esc fechar a tarefa inteira: só sai da tela cheia
        e.preventDefault();
        e.stopImmediatePropagation();
        setFocus(false);
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [focus]);
  const [fieldsDialog, setFieldsDialog] = useState<null | "new" | "manage">(null);
  const [linkType, setLinkType] = useState<"related" | "depends" | "blocks" | "startsAfter" | "endsAfter">("related");
  const [sideTab, setSideTab] = useState<"activity" | "comments">("activity");
  const descTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const descRef = useRef("");
  const lastSaved = useRef("");

  /* ── carga + tempo real ── */
  useEffect(() => {
    let alive = true;
    void loadTaskDetailAction(workspaceId, task.id).then((r) => {
      if (!alive) return;
      if (r.ok) {
        setDetail(r.detail);
        setDesc(r.detail.description);
        descRef.current = r.detail.description;
        lastSaved.current = r.detail.description;
      } else setLoadError(r.error);
    });

    const stop = subscribeAuthed((supabase) =>
      supabase
      .channel(`task-${task.id}-${crypto.randomUUID()}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "ot_comments", filter: `task_id=eq.${task.id}` }, (p: Change) => {
        setDetail((d) => {
          if (!d) return d;
          if (p.eventType === "DELETE") return { ...d, comments: d.comments.filter((c) => c.id !== (p.old as { id: string }).id) };
          const c = mapComment(p.new as Record<string, unknown>);
          const rest = d.comments.filter((x) => x.id !== c.id);
          return { ...d, comments: [...rest, c].sort((a, b) => a.createdAt.localeCompare(b.createdAt)) };
        });
      })
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "ot_activity", filter: `task_id=eq.${task.id}` }, (p: Change) => {
        const a = mapActivity(p.new as Record<string, unknown>);
        setDetail((d) => (d && !d.activity.some((x) => x.id === a.id) ? { ...d, activity: [...d.activity, a] } : d));
      })
      .subscribe(),
    );

    return () => {
      alive = false;
      stop();
    };
  }, [task.id, workspaceId]);

  // atividade por mudanças feitas aqui: recarrega o histórico depois de editar
  useEffect(() => {
    const t = setTimeout(() => {
      void loadTaskDetailAction(workspaceId, task.id).then((r) => {
        if (r.ok) setDetail((d) => (d ? { ...d, activity: r.detail.activity, attachments: r.detail.attachments } : d));
      });
    }, 700);
    return () => clearTimeout(t);
  }, [task.statusId, task.priority, task.dueAt, task.startAt, task.title, task.assigneeIds, task.tagIds, task.id, workspaceId]);

  const status = store.statuses.find((s) => s.id === task.statusId);
  const sortedStatuses = [...store.statuses].sort((a, b) => a.position - b.position);
  const done = status?.category === "done" || !!task.completedAt;
  const parent = task.parentId ? store.tasks.find((t) => t.id === task.parentId) : undefined;
  const kids = childrenMap(store.tasks);
  const subtasks = kids.get(task.id) ?? [];
  const [doneN, totalN] = subtaskProgress(task.id, kids);
  const dueTone = (() => {
    if (!task.dueAt || done) return null;
    const due = new Date(task.dueAt);
    const now = new Date();
    const sameDay = due.toDateString() === now.toDateString();
    if (sameDay) return { label: "Vence hoje", cls: "bg-warning-soft text-warning" };
    if (due.getTime() < now.getTime()) return { label: "Atrasada", cls: "bg-danger-soft text-danger" };
    return null;
  })();
  const byId = new Map(store.tasks.map((x) => [x.id, x]));
  const links = [
    ...store.deps.flatMap((d) =>
      d.successorId === task.id
        ? [{ dep: d, label: d.type === "SS" ? "Começa após" : d.type === "FF" ? "Termina após" : "Depende de", other: byId.get(d.predecessorId) }]
        : d.predecessorId === task.id
          ? [{ dep: d, label: d.type === "SS" ? "Libera início" : d.type === "FF" ? "Libera fim" : "Bloqueia", other: byId.get(d.successorId) }]
          : [],
    ),
    ...store.relations.flatMap((d) =>
      d.successorId === task.id || d.predecessorId === task.id ? [{ dep: d, label: "Relacionada", other: byId.get(d.successorId === task.id ? d.predecessorId : d.successorId) }] : [],
    ),
  ].filter((l): l is { dep: Dependency; label: string; other: Task } => !!l.other);
  const linkedIds = new Set(links.map((l) => l.other.id));
  // F5: tarefa e subtarefa também podem ser vinculadas (o tipo certo é escolhido sozinho: começa→começa / termina→termina)
  const linkable = store.tasks.filter((x) => x.id !== task.id && !linkedIds.has(x.id));
  const detailsFilled =
    (task.estimateMinutes !== null ? 1 : 0) +
    (task.routineId ? 1 : 0) +
    store.fields.filter((f) => {
      const v = task.fields[f.id];
      return v !== null && v !== undefined && v !== "" && !(Array.isArray(v) && v.length === 0);
    }).length +
    new Set((store.incoming[task.id] ?? []).map((l) => l.reverseName ?? l.fieldName)).size;
  // imagens da tarefa que podem virar capa (anexos de imagem, miniaturas de vídeos e imagens da descrição)
  const coverOptions = (() => {
    const out: Array<{ url: string; label: string }> = [];
    for (const a of detail?.attachments ?? []) {
      if (a.kind === "file" && isImage(a.mime) && !isPendingId(a.id)) out.push({ url: `/api/files/${a.id}`, label: a.name });
      if (a.kind === "link") {
        const e = toEmbed(a.url ?? "");
        const th = e ? embedThumb(e) : null;
        if (th) out.push({ url: th, label: a.name });
      }
    }
    for (const m of desc.matchAll(/<img[^>]+src="([^"]+)"/gi)) {
      const src = m[1].replace(/&amp;/g, "&");
      if ((src.startsWith("/api/files/") || src.startsWith("https://")) && !out.some((o) => o.url === src)) out.push({ url: src, label: "Imagem da descrição" });
    }
    return out;
  })();
  const setCover = (url: string | null) => store.update(task.id, { coverUrl: url });

  // campos extras: estimativa, repetição, campos personalizados da lista e vínculos recebidos
  const allExtraItems: Array<{ key: string; label: string; icon: React.ReactNode; node: React.ReactNode; hidden?: boolean }> = [
    {
      key: "estimate",
      label: "Tempo estimado",
      icon: <Timer size={13} />,
      node: (
        <div className="w-40">
          <Input
            key={task.estimateMinutes ?? "none"}
            size="sm"
            aria-label="Estimativa"
            placeholder="Vazio"
            defaultValue={formatDuration(task.estimateMinutes)}
            readOnly={!editable}
            className="h-8! rounded-md! border-transparent bg-transparent px-2 hover:border-line focus:border-line-strong! focus:bg-surface"
            onBlur={(e) => {
              const r = parseDuration(e.target.value);
              if (!r.ok) {
                toast.show({ title: "Não entendi a estimativa", description: "Use formatos como 90, 1h30, 2h ou 45m.", tone: "error" });
                e.target.value = formatDuration(task.estimateMinutes);
              } else if (r.minutes !== task.estimateMinutes) store.update(task.id, { estimateMinutes: r.minutes });
            }}
            onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
          />
        </div>
      ),
    },
    {
      key: "recurrence",
      hidden: !!routine,
      label: "Repetir",
      icon: <Repeat size={13} />,
      node: <RoutineControl task={task} workspaceId={workspaceId} editable={editable} />,
    },
    ...store.fields.map((f) => ({
      key: `f:${f.id}`,
      label: f.name,
      icon: (() => {
        const I = fieldTypeMeta(f.type).icon;
        return <I size={13} />;
      })(),
      node:
        f.type === "relation" ? (
          <RelationField field={f} task={task} editable={editable} />
        ) : (
          <FieldValueEditor
            field={f}
            value={task.fields[f.id]}
            people={store.people}
            disabled={!editable}
            fill
            onChange={(v) => store.setField(task.id, f.id, v)}
            onCreateOption={
              editable
                ? async (name) => {
                    const color = TAG_COLORS[(f.options.length + 1) % TAG_COLORS.length].key;
                    const opt = await store.addFieldOption(f.id, name, color);
                    return opt?.id ?? null;
                  }
                : undefined
            }
          />
        ),
    })),
    ...Object.entries(
      (store.incoming[task.id] ?? []).reduce<Record<string, (typeof store.incoming)[string]>>((acc, l) => {
        const key = l.reverseName ?? `Vinculada em “${l.fieldName}”`;
        (acc[key] ??= []).push(l);
        return acc;
      }, {}),
    ).map(([label, list]) => ({
      key: `in:${label}`,
      label,
      icon: <Link2 size={13} />,
      node: (
        <div className="flex flex-wrap gap-1.5 py-1" data-testid="incoming-links">
          {list.map((l) => (
            <LinkedChip key={`${l.fieldId}-${l.task.id}`} item={l.task} workspaceId={workspaceId} />
          ))}
        </div>
      ),
    })),
  ];
  const extraItems = allExtraItems.filter((x) => !x.hidden);
  const pinnedIds = pinState.ids;
  const togglePin = (key: string) => setPinState({ ids: pinnedIds.includes(key) ? pinnedIds.filter((k) => k !== key) : [...pinnedIds, key] });

  const sectionsNav = [
    { id: "sec-desc", label: "Descrição", count: 0 },
    { id: "sec-objectives", label: "Objetivos", count: detail?.objectives.length ?? 0 },
    { id: "sec-subtasks", label: "Subtarefas", count: totalN },
    { id: "sec-relations", label: "Relacionamentos", count: links.length },
    { id: "sec-files", label: "Anexos", count: detail?.attachments.length ?? 0 },
  ];

  /* ── ações ── */
  function toggleDone() {
    const target = done ? sortedStatuses.find((s) => s.category === "todo") : sortedStatuses.find((s) => s.category === "done");
    if (target) store.update(task.id, { statusId: target.id });
  }

  // F5: "Salvo" só depois da confirmação do banco; em falha avisa e tenta de novo na próxima edição/saída
  const descSeq = useRef(0);
  async function saveDescription(value: string) {
    if (value === lastSaved.current) return;
    const seq = ++descSeq.current;
    setDescSaved("saving");
    const r = await updateTaskAction(store.workspaceId, task.id, { description: value }).catch(() => ({ ok: false as const, error: "Sem conexão." }));
    if (seq !== descSeq.current) return; // uma gravação mais nova já está a caminho
    if (r.ok) {
      lastSaved.current = value;
      setDescSaved("saved");
    } else {
      setDescSaved("error");
      toast.show({ title: "A descrição não foi salva. Verifique a conexão.", tone: "error" });
    }
  }

  function applySchedule(s: Schedule) {
    const startAt = s.start ? s.start.toISOString() : null;
    const dueAt = s.end ? s.end.toISOString() : null;
    if (s.allDay !== task.allDay) store.update(task.id, { allDay: s.allDay, startAt, dueAt });
    else store.update(task.id, { startAt, dueAt });
  }

  function addSubtasks(titles: string[]) {
    for (const title of titles.map((x) => x.trim()).filter(Boolean)) store.create({ title, parentId: task.id });
    setSubTitle("");
    requestAnimationFrame(() => subInput.current?.focus());
  }

  const editorActions: EditorActions = editable
    ? [
        { id: "me", label: "Atribuir a mim", keywords: "atribuir responsavel mim", icon: <Users size={16} />, run: () => store.setAssignees(task.id, [...new Set([...task.assigneeIds, currentUserId])]) },
        { id: "close", label: "Fechar tarefa", keywords: "fechar concluir finalizar", icon: <Check size={16} />, run: () => !done && toggleDone() },
        { id: "sub", label: "Subtarefa", hint: "usa a linha", keywords: "subtarefa criar", icon: <Plus size={16} />, consumesLine: true, run: (line) => line && addSubtasks([line]) },
        ...(["urgent", "high", "normal", "low"] as const).map((p) => ({
          id: `prio-${p}`,
          label: `Prioridade ${{ urgent: "urgente", high: "alta", normal: "normal", low: "baixa" }[p]}`,
          keywords: "prioridade",
          icon: <Flag size={16} />,
          run: () => store.update(task.id, { priority: p }),
        })),
        ...([
          ["hoje", 0],
          ["amanhã", 1],
        ] as const).map(([label, add]) => ({
          id: `due-${add}`,
          label: `Data final: ${label}`,
          keywords: "data final prazo vencimento",
          icon: <CalendarDays size={16} />,
          run: () => {
            const d = new Date();
            d.setDate(d.getDate() + add);
            d.setHours(0, 0, 0, 0);
            applySchedule({ start: task.startAt ? new Date(task.startAt) : null, end: d, allDay: true });
          },
        })),
      ]
    : [];

  function addLink(otherId: string) {
    if (linkType === "related") void store.addDependency(task.id, otherId, 0, "related");
    else if (linkType === "depends") void store.addDependency(otherId, task.id, 0, "FS");
    else if (linkType === "startsAfter") void store.addDependency(otherId, task.id, 0, "SS");
    else if (linkType === "endsAfter") void store.addDependency(otherId, task.id, 0, "FF");
    else void store.addDependency(task.id, otherId, 0, "FS");
  }

  async function sendComment(body: string, mentionIds: string[], action?: { assigneeId: string }, files: File[] = []) {
    const text = body || (files.length === 1 ? `Enviou ${files[0].name}` : `Enviou ${files.length} arquivos`);
    const r = await addCommentAction(workspaceId, task.id, text, mentionIds, undefined, action);
    if (!r.ok) {
      toast.show({ title: r.error, tone: "error" });
      return false;
    }
    const commentId = r.comment.id;
    // F5: imagens aparecem na hora (cópia local) e sobem ao Drive em segundo plano; o comentário não espera
    const images = files.filter((f) => isFastImage(f));
    const others = files.filter((f) => !images.includes(f));
    const pending: Attachment[] = [];
    for (const file of images) {
      const q = await enqueueImage({
        file,
        workspaceId,
        taskId: task.id,
        commentId,
        link: linkCommentAttachmentsAction,
        onDone: (u) => {
          setDetail((d) => {
            if (!d) return d;
            const rest = d.attachments.filter((a) => a.id !== q.localId);
            return { ...d, attachments: u.ok ? (rest.some((a) => a.id === u.attachment.id) ? rest : [...rest, u.attachment]) : rest };
          });
          if (!u.ok) toast.show({ title: `Não foi possível enviar ${file.name}`, description: u.error, tone: "error" });
        },
      });
      pending.push(pendingAttachment(q.localId, task.id, q.file, commentId));
    }
    setDetail((d) =>
      d
        ? {
            ...d,
            comments: d.comments.some((c) => c.id === commentId) ? d.comments : [...d.comments, r.comment],
            attachments: [...d.attachments, ...pending],
          }
        : d,
    );
    const sent: Attachment[] = [];
    for (const file of others) {
      const u = await uploadToTask({ file, workspaceId, taskId: task.id, provider: storageProvider, onProgress: () => {} });
      if (u.ok) sent.push({ ...u.attachment, commentId });
      else toast.show({ title: `Não foi possível enviar ${file.name}`, description: u.error, tone: "error" });
    }
    if (sent.length) {
      await linkCommentAttachmentsAction(workspaceId, commentId, sent.map((a) => a.id));
      setDetail((d) => (d ? { ...d, attachments: [...d.attachments.filter((a) => !sent.some((x) => x.id === a.id)), ...sent] } : d));
    }
    return true;
  }

  async function resolveComment(id: string, text: string, url: string) {
    const r = await resolveCommentAction(workspaceId, id, text, url);
    if (!r.ok) {
      toast.show({ title: r.error, tone: "error" });
      return false;
    }
    setDetail((d) => (d ? { ...d, comments: d.comments.map((c) => (c.id === id ? r.comment : c)) } : d));
    return true;
  }

  async function reopenComment(id: string) {
    const r = await reopenCommentAction(workspaceId, id);
    if (!r.ok) {
      toast.show({ title: r.error, tone: "error" });
      return false;
    }
    setDetail((d) => (d ? { ...d, comments: d.comments.map((c) => (c.id === id ? r.comment : c)) } : d));
    return true;
  }

  async function editComment(id: string, body: string) {
    const r = await editCommentAction(workspaceId, id, body);
    if (!r.ok) {
      toast.show({ title: r.error, tone: "error" });
      return false;
    }
    setDetail((d) => (d ? { ...d, comments: d.comments.map((c) => (c.id === id ? r.comment : c)) } : d));
    return true;
  }

  async function deleteComment(id: string) {
    const before = detail?.comments ?? [];
    setDetail((d) => (d ? { ...d, comments: d.comments.filter((c) => c.id !== id) } : d));
    const r = await deleteCommentAction(workspaceId, id);
    if (!r.ok) {
      setDetail((d) => (d ? { ...d, comments: before } : d));
      toast.show({ title: r.error, tone: "error" });
    }
  }

  async function addPin(attachmentId: string, pin: PinDraft, body: string, assigneeId: string | null) {
    const r = await addCommentAction(workspaceId, task.id, body, [], { attachmentId, x: pin.x ?? null, y: pin.y ?? null, time: pin.time ?? null, thumb: pin.thumb ?? null }, assigneeId ? { assigneeId } : undefined);
    if (!r.ok) {
      toast.show({ title: r.error, tone: "error" });
      return false;
    }
    setDetail((d) => (d && !d.comments.some((c) => c.id === r.comment.id) ? { ...d, comments: [...d.comments, r.comment] } : d));
    return true;
  }
  /** Imagem colada na descrição: vai para o armazenamento da tarefa (Google Drive quando conectado). */
  async function uploadDescriptionImage(file: File): Promise<string | null> {
    if (storageProvider === "none") {
      toast.show({ title: "Esta unidade não tem Google Drive vinculado. O Master conecta a conta em Diretoria > Aplicativos > Projetos.", tone: "error" });
      return null;
    }
    const ext = (file.type.split("/")[1] ?? "png").replace(/[^a-z0-9]/gi, "").slice(0, 5) || "png";
    const named = !file.name || /^image\.\w+$/i.test(file.name) ? new File([file], `imagem-${Date.now()}.${ext}`, { type: file.type }) : file;
    // F5: comprime antes de enviar (o editor já mostra a cópia local enquanto isso)
    const small = await compressImage(named);
    const r = await uploadToTask({ file: small, workspaceId, taskId: task.id, provider: storageProvider, onProgress: () => {} });
    if (!r.ok) {
      toast.show({ title: "Não foi possível enviar a imagem", description: r.error, tone: "error" });
      return null;
    }
    rememberLocal(r.attachment.id, small);
    setDetail((d) => (d ? { ...d, attachments: [...d.attachments, r.attachment] } : d));
    return `/api/files/${r.attachment.id}`;
  }

  /** "Comentar" numa incorporação da descrição: usa o anexo do mesmo link (ou cria) e abre no visualizador. */
  async function commentOnEmbed(url: string) {
    const info = toEmbed(url);
    const same = (a: Attachment) => a.kind === "link" && !!a.url && (a.url === url || (info && toEmbed(a.url)?.src === info.src));
    const existing = detail?.attachments.find(same);
    if (existing) return setViewer({ attachmentId: existing.id, pinId: null });
    if (!editable) return;
    const r = await addLinkAttachmentAction(workspaceId, task.id, url);
    if (!r.ok) return void toast.show({ title: r.error, tone: "error" });
    setDetail((d) => (d ? { ...d, attachments: [...d.attachments, r.attachment] } : d));
    setViewer({ attachmentId: r.attachment.id, pinId: null });
  }

  /** Drive por link: traz cópia para o F5 e passa a mostrar a cópia (comentários com tempo exato). */
  async function importCopy(a: Attachment): Promise<boolean> {
    const info = toEmbed(a.url ?? "");
    if (!info?.driveId) return false;
    const r = await importDriveLink({ workspaceId, taskId: task.id, driveId: info.driveId, url: a.url ?? "" });
    if (!r.ok) {
      toast.show({ title: "Não foi possível trazer a cópia", description: r.error, tone: "error" });
      return false;
    }
    setDetail((d) => (d ? { ...d, attachments: [...d.attachments, r.attachment] } : d));
    setViewer({ attachmentId: r.attachment.id, pinId: null });
    toast.show({ title: "Cópia trazida para o F5", description: "Agora dá para comentar com o tempo exato do vídeo.", tone: "success" });
    return true;
  }

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(`${window.location.origin}${window.location.pathname}?task=${task.id}`);
      toast.show({ title: "Link da tarefa copiado", tone: "success" });
    } catch {
      toast.show({ title: "Não foi possível copiar o link", tone: "error" });
    }
  }

  const comments: TaskComment[] = detail?.comments ?? [];
  const activity: ActivityItem[] = detail?.activity ?? [];

  return (
    <div className="flex h-full min-h-0" style={routine ? { border: "3px solid #F97316", borderRadius: 16 } : undefined}>
      {/* ───────── Esquerda: propriedades ───────── */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex items-center gap-2 border-b border-line px-6 py-3">
          <UnitBadge spaceId={store.list.spaceId} />
          <div className="min-w-0 flex-1 text-xs text-ink-3">
            {routine ? (
              <>
                <span className="mr-2 rounded px-1.5 py-0.5 text-[11px] font-extrabold text-white" style={{ background: "#F97316" }}>Editando rotina</span>
                <button type="button" onClick={onClose} className="hover:underline">Rotinas</button>
                {(() => {
                  const chain: Task[] = [];
                  for (let t: Task | undefined = task; t; t = t.id === routine.rootId ? undefined : store.tasks.find((x) => x.id === t!.parentId)) chain.unshift(t);
                  return chain.map((t, i) => (
                    <span key={t.id}>
                      {" / "}
                      {i === chain.length - 1 ? <span className="text-ink-2">{t.title}</span> : <button type="button" onClick={() => onOpenTask(t.id)} className="text-accent hover:underline">{t.title}</button>}
                    </span>
                  ));
                })()}
              </>
            ) : (
              <>
            <span>{store.list.spaceName}</span>
            {store.list.folderName && (
              <>
                {" / "}
                <span>{store.list.folderName}</span>
              </>
            )}
            {" / "}
            <span className="text-ink-2">{store.list.name}</span>
            {parent && (
              <>
                {" / "}
                <button type="button" onClick={() => onOpenTask(parent.id)} className="text-accent hover:underline">
                  {parent.title}
                </button>
              </>
            )}
              </>
            )}
          </div>
          {detail && (
            <span
              className="hidden shrink-0 font-mono text-[11px] text-ink-3 sm:inline"
              data-testid="task-code"
              title={`Códigos imutáveis (pastas no Drive): ${formatCode("S", detail.codes.space)} / ${formatCode("L", detail.codes.list)} / ${formatCode("T", detail.codes.task)}`}
            >
              {formatCode("T", detail.codes.task)}
            </span>
          )}
          <Menu
            items={(["center", "side", "full"] as const).map((m) => ({
              id: m,
              label: MODE_LABEL[m] + (m === mode ? " (atual)" : ""),
              icon: m === "center" ? <SquareDashed size={14} /> : m === "side" ? <PanelRight size={14} /> : <Expand size={14} />,
              onSelect: () => onChangeMode(m),
            }))}
            trigger={
              <IconButton label={`Tamanho da janela: ${MODE_LABEL[mode]}`}>
                {mode === "side" ? <PanelRight size={15} /> : mode === "full" ? <Expand size={15} /> : <Maximize2 size={15} />}
              </IconButton>
            }
          />
          {headerExtra}
          {!routine && (
            <>
          <IconButton label={sideOpen ? "Esconder atividade e comentários" : "Mostrar atividade e comentários"} onClick={() => setPrefs({ sideOpen: !sideOpen })}>
            {sideOpen ? <PanelRightClose size={15} /> : <MessageSquare size={15} />}
          </IconButton>
          <Button size="sm" variant="ghost" leftIcon={<Link2 size={13} />} onClick={copyLink}>
            Copiar link
          </Button>
            </>
          )}
          {editable && (
            <Menu
              items={[
                ...(routine ? [] : [{ id: "move", label: "Mover para lista…", icon: <FolderInput size={14} />, onSelect: () => store.requestMove([task.id]) }]),
                ...(routine?.rootId === task.id ? [] : [{ id: "dup", label: "Duplicar tarefa", icon: <Copy size={14} />, onSelect: () => void store.duplicate(task.id).then((nid) => nid && onOpenTask(nid)) }]),
                ...(canDeleteTasks && routine?.rootId !== task.id ? [{ id: "del", label: "Arquivar tarefa", icon: <Archive size={14} />, onSelect: () => setConfirmDelete(true) }] : []),
              ]}
              trigger={
                <IconButton label="Mais ações">
                  <MoreHorizontal size={16} />
                </IconButton>
              }
            />
          )}
          <IconButton label="Fechar painel" onClick={onClose}>
            <X size={16} />
          </IconButton>
        </header>

        {routine && routine.toolbar}
        <div className="min-h-0 flex-1 space-y-7 overflow-y-auto px-6 py-5">
          {/* título + status */}
          <div className="flex items-start gap-3">
            <span className="mt-2">
              <StatusCircle done={done} color={status?.color ?? "#64748B"} label={task.title} disabled={!editable} onToggle={toggleDone} />
            </span>
            <Textarea
              key={task.title}
              autoGrow
              defaultValue={task.title}
              readOnly={!editable}
              aria-label="Título da tarefa"
              maxLength={300}
              onBlur={(e) => {
                const v = e.target.value.trim();
                if (v && v !== task.title) store.update(task.id, { title: v });
                else e.target.value = task.title;
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  e.currentTarget.blur();
                }
              }}
              className="border-transparent bg-transparent px-2 py-1 text-2xl leading-tight font-semibold hover:border-line"
            />
          </div>

          {/* propriedades principais: uma faixa compacta (o resto fica em "Detalhes") */}
          <section aria-label="Propriedades" className="flex flex-wrap items-start gap-x-7 gap-y-3 rounded-xl border border-line bg-surface-2/40 px-4 py-3">
            <PropChip icon={<CircleDot size={12} />} label="Etapa">
              <StatusPicker statuses={store.statuses} value={task.statusId} onChange={(id) => store.update(task.id, { statusId: id })} disabled={!editable} />
            </PropChip>
            <PropChip icon={<Users size={12} />} label="Responsáveis">
              <div className="flex items-center gap-2">
                <UserPicker users={store.people} values={task.assigneeIds} onChange={(ids) => store.setAssignees(task.id, ids)} disabled={!editable} />
                <span className="max-w-44 truncate text-sm text-ink-2">{store.people.filter((p) => task.assigneeIds.includes(p.id)).map((p) => p.name).join(", ")}</span>
              </div>
            </PropChip>
            <PropChip icon={<CalendarDays size={12} />} label="Datas">
              <div className="flex items-center gap-2">
                <SchedulePicker
                  value={{ start: task.startAt ? new Date(task.startAt) : null, end: task.dueAt ? new Date(task.dueAt) : null, allDay: task.allDay }}
                  onChange={applySchedule}
                  disabled={!editable}
                />
                {dueTone && <span className={cn("rounded-md px-1.5 py-0.5 text-[11px] font-semibold", dueTone.cls)}>{dueTone.label}</span>}
              </div>
            </PropChip>
            <PropChip icon={<Flag size={12} />} label="Prioridade">
              <PriorityPicker value={task.priority} onChange={(p) => store.update(task.id, { priority: p })} disabled={!editable} />
            </PropChip>
            {(editable || task.tagIds.length > 0) && (
              <PropChip icon={<TagIcon size={12} />} label="Etiquetas">
                <div className="flex flex-wrap items-center gap-1">
                  {store.tags
                    .filter((t) => task.tagIds.includes(t.id))
                    .map((t) => (
                      <TagPill key={t.id} name={t.name} color={t.color} onRemove={editable ? () => store.setTags(task.id, task.tagIds.filter((x) => x !== t.id)) : undefined} />
                    ))}
                  {editable && (
                    <TagPicker
                      tags={store.tags}
                      selectedIds={task.tagIds}
                      onChange={(ids) => store.setTags(task.id, ids)}
                      onCreate={async (name, color) => {
                        const tag = await store.createTag(name, color);
                        if (tag) store.setTags(task.id, [...new Set([...task.tagIds, tag.id])]);
                      }}
                    />
                  )}
                </div>
              </PropChip>
            )}
            {coversEnabled && (editable || task.coverUrl) && (
              <PropChip icon={<ImageIcon size={12} />} label="Capa">
                <Popover
                  placement="bottom-start"
                  minWidth={300}
                  disabled={!editable}
                  trigger={
                    <button type="button" className="inline-flex h-8 items-center gap-2 rounded-md px-1.5 text-sm text-ink-2 hover:bg-surface-2 hover:text-ink">
                      {task.coverUrl ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={task.coverUrl} alt="" className="h-7 max-w-14 rounded object-cover" />
                      ) : (
                        <span>{coverOptions.length ? "Escolher" : "Sem imagens"}</span>
                      )}
                    </button>
                  }
                >
                  {({ close }) => (
                    <div className="w-80 space-y-2 p-3">
                      <p className="text-xs text-ink-3">A capa aparece no Quadro (Exibir &gt; Mostrar capas), no tamanho original da imagem.</p>
                      {coverOptions.length === 0 ? (
                        <p className="rounded-lg border border-dashed border-line px-3 py-4 text-center text-sm text-ink-3">Anexe uma imagem ou coloque uma na descrição.</p>
                      ) : (
                        <div className="grid max-h-72 grid-cols-3 gap-2 overflow-auto">
                          {coverOptions.map((o) => (
                            <button
                              key={o.url}
                              type="button"
                              title={o.label}
                              onClick={() => {
                                setCover(o.url);
                                close();
                              }}
                              className={cn("overflow-hidden rounded-lg border-2 bg-surface-2", task.coverUrl === o.url ? "border-accent" : "border-transparent hover:border-line-strong")}
                            >
                              {/* eslint-disable-next-line @next/next/no-img-element */}
                              <img src={o.url} alt="" loading="lazy" className="block aspect-square w-full object-cover" />
                            </button>
                          ))}
                        </div>
                      )}
                      {task.coverUrl && (
                        <Button size="sm" variant="ghost" leftIcon={<X size={13} />} onClick={() => { setCover(null); close(); }}>
                          Remover capa
                        </Button>
                      )}
                    </div>
                  )}
                </Popover>
              </PropChip>
            )}
          </section>

          {/* campos extras: logo abaixo das propriedades principais. Linhas empilhadas (estilo Notion);
              fechado, mostra só os campos fixados (alfinete) — o resto abre num clique */}
          <section id="sec-extras" aria-label="Campos extras" className="scroll-mt-12 rounded-xl border border-line" data-testid="task-extras">
            <div className="flex items-center gap-2 px-3 py-2">
              <button type="button" onClick={() => setDetailsOpen(!detailsOpen)} aria-expanded={detailsOpen} className="flex min-w-0 flex-1 items-center gap-2 text-left">
                {detailsOpen ? <ChevronUp size={15} className="shrink-0 text-ink-3" /> : <ChevronDown size={15} className="shrink-0 text-ink-3" />}
                <span className="text-sm font-semibold">Campos extras</span>
                <span className="truncate text-xs text-ink-3">
                  {extraItems.length === 0
                    ? "Nenhum campo nesta lista"
                    : `${detailsFilled} de ${extraItems.length} preenchido${detailsFilled === 1 ? "" : "s"}${!detailsOpen && pinnedIds.length === 0 ? " · fixe os mais usados com o alfinete" : ""}`}
                </span>
              </button>
              {editable && (
                <>
                  <Button size="sm" variant="ghost" leftIcon={<Plus size={13} />} onClick={() => setFieldsDialog("new")}>
                    Campo
                  </Button>
                  {store.fields.length > 0 && (
                    <IconButton label="Gerenciar campos da lista" size="sm" onClick={() => setFieldsDialog("manage")}>
                      <Settings2 size={14} />
                    </IconButton>
                  )}
                </>
              )}
            </div>
            {(detailsOpen ? extraItems : extraItems.filter((it) => pinnedIds.includes(it.key))).length > 0 && (
              <div className="border-t border-line px-1.5 py-1.5">
                {(detailsOpen ? extraItems : extraItems.filter((it) => pinnedIds.includes(it.key))).map((it) => {
                  const pinned = pinnedIds.includes(it.key);
                  return (
                    <div key={it.key} className="group/extra grid min-h-9 grid-cols-[minmax(110px,170px)_1fr_auto] items-center gap-2 rounded-md px-2 hover:bg-surface-2/70">
                      <span className="flex min-w-0 items-center gap-1.5 text-[13px] text-ink-3">
                        <span className="shrink-0">{it.icon}</span>
                        <span className="truncate" title={it.label}>{it.label}</span>
                      </span>
                      <div className="min-w-0">{it.node}</div>
                      <button
                        type="button"
                        onClick={() => togglePin(it.key)}
                        title={pinned ? "Desafixar (some quando fechado)" : "Fixar: aparece mesmo com Campos extras fechado"}
                        aria-label={pinned ? `Desafixar ${it.label}` : `Fixar ${it.label}`}
                        aria-pressed={pinned}
                        className={cn("grid size-6 place-items-center rounded", pinned ? "text-accent" : "text-ink-3 opacity-0 group-hover/extra:opacity-100 focus-visible:opacity-100 hover:text-ink")}
                      >
                        {pinned ? <Pin size={13} className="fill-current" /> : <Pin size={13} />}
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* navegação interna: pula para cada seção sem rolar a tela */}
          <nav aria-label="Seções da tarefa" className="sticky -top-5 z-10 -mx-6 flex items-center gap-1 overflow-x-auto border-b border-line bg-surface/95 px-6 py-1.5 backdrop-blur">
            {sectionsNav.map((n) => (
              <button
                key={n.id}
                type="button"
                onClick={() => document.getElementById(n.id)?.scrollIntoView({ block: "start", behavior: "smooth" })}
                className="inline-flex h-7 shrink-0 items-center gap-1.5 rounded-md px-2.5 text-xs font-medium text-ink-2 hover:bg-surface-2 hover:text-ink"
              >
                {n.label}
                {n.count > 0 && <span className="rounded-full bg-surface-3 px-1.5 text-[10px] font-semibold text-ink-2">{n.count}</span>}
              </button>
            ))}
          </nav>

          {/* descrição */}
          <section id="sec-desc" aria-label="Descrição" className={cn("scroll-mt-12", focus ? "fixed inset-0 z-[2200] overflow-y-auto bg-surface" : "space-y-2")}>
            <div className={cn(focus && "mx-auto w-full max-w-[880px] space-y-4 px-10 pt-6 pb-24")}>
            <div className={cn("flex items-center justify-between gap-3", focus && "sticky top-0 z-10 -mx-10 border-b border-line bg-surface/95 px-10 py-3 backdrop-blur")}>
              <h3 className={cn("min-w-0 truncate font-semibold", focus ? "text-lg" : "text-sm")}>{focus ? task.title : "Descrição"}</h3>
              <div className="flex shrink-0 items-center gap-2">
                <span className="text-xs text-ink-3" aria-live="polite">
                  {descSaved === "saving" ? "Salvando…" : descSaved === "saved" ? "Salvo" : descSaved === "error" ? "Não salvo" : ""}
                </span>
                <Button
                  size="sm"
                  variant={focus ? "secondary" : "ghost"}
                  leftIcon={focus ? <Minimize2 size={13} /> : <Maximize2 size={13} />}
                  onClick={() => setFocus(!focus)}
                  title={focus ? "Voltar (Esc)" : "Escrever em tela cheia (Ctrl+Shift+F)"}
                >
                  {focus ? "Sair da tela cheia" : "Tela cheia"}
                </Button>
              </div>
            </div>
            <div className={cn("rte-page", focus && "rte-focus")}>
            {detail ? (
              <RichEditor
                value={desc}
                editable={editable}
                placeholder={editable ? "Escreva aqui… “/” abre as opções (título, lista, tabela, cores, imagem…) e “@” menciona pessoas e tarefas" : "Sem descrição."}
                onChange={(html) => {
                  setDesc(html);
                  descRef.current = html;
                  setDescSaved("idle");
                  if (descTimer.current) clearTimeout(descTimer.current);
                  descTimer.current = setTimeout(() => saveDescription(html), 1500);
                }}
                onBlur={() => {
                  if (descTimer.current) clearTimeout(descTimer.current);
                  saveDescription(descRef.current);
                }}
                onUploadImage={editable ? uploadDescriptionImage : undefined}
                onEmbedComment={(url) => void commentOnEmbed(url)}
                actions={editorActions}
                mentions={{
                  people: store.people.map((p) => ({ id: p.id, name: p.name })),
                  tasks: store.tasks.filter((x) => x.id !== task.id).map((x) => ({ id: x.id, title: x.title, href: `/w/${workspaceId}/l/${x.listId}?task=${x.id}` })),
                }}
              />
            ) : loadError ? (
              <p className="text-sm text-danger">{loadError}</p>
            ) : (
              <Skeleton className="h-24 w-full" />
            )}
            </div>
            </div>
          </section>

          {/* objetivos */}
          {detail && (
            <div id="sec-objectives" className="scroll-mt-12">
            <ObjectivesSection
              workspaceId={workspaceId}
              taskId={task.id}
              currentUserId={currentUserId}
              objectives={detail.objectives}
              people={store.people}
              editable={editable}
              onChange={(next) => {
                setDetail((d) => (d ? { ...d, objectives: next } : d));
                store.setObjectiveCounts(task.id, next.length, next.filter((o) => o.doneAt).length);
              }}
            />
            </div>
          )}

          {/* subtarefas */}
          <section id="sec-subtasks" aria-label="Subtarefas" className="scroll-mt-12 space-y-2">
            <div className="flex items-center gap-3">
              <h3 className="text-sm font-semibold">Subtarefas</h3>
              {totalN > 0 && (
                <>
                  <div className="h-1.5 w-32 overflow-hidden rounded-full bg-surface-3" role="progressbar" aria-valuenow={doneN} aria-valuemax={totalN}>
                    <div className="h-full rounded-full bg-success transition-all" style={{ width: `${(doneN / totalN) * 100}%` }} />
                  </div>
                  <span className="text-xs text-ink-3">
                    {doneN}/{totalN}
                  </span>
                </>
              )}
            </div>
            <div className="divide-y divide-line rounded-xl border border-line">
              {subtasks.map((s) => {
                const st = store.statuses.find((x) => x.id === s.statusId);
                const sDone = !!s.completedAt || st?.category === "done";
                return (
                  <div key={s.id} className="flex items-center gap-2.5 px-3 py-1.5" data-testid="subtask">
                    <StatusCircle
                      done={sDone}
                      color={st?.color ?? "#64748B"}
                      label={s.title}
                      disabled={!editable}
                      onToggle={() => {
                        const target = sDone ? sortedStatuses.find((x) => x.category === "todo") : sortedStatuses.find((x) => x.category === "done");
                        if (target) store.update(s.id, { statusId: target.id });
                      }}
                    />
                    <button type="button" onClick={() => onOpenTask(s.id)} className={cn("min-w-0 flex-1 truncate text-left text-sm hover:text-accent", sDone && "text-ink-3 line-through")}>
                      {s.title}
                    </button>
                    {s.assigneeIds.length > 0 && <AvatarGroup people={store.people.filter((p) => s.assigneeIds.includes(p.id))} max={2} size="xs" />}
                  </div>
                );
              })}
              {editable && (
                <div className="flex items-center gap-2 px-3 py-1.5">
                  <Plus size={14} className="text-ink-3" />
                  <input
                    ref={subInput}
                    value={subTitle}
                    aria-label="Nova subtarefa"
                    placeholder="Adicionar subtarefa… (Enter para criar, cole várias linhas de uma vez)"
                    maxLength={300}
                    onChange={(e) => setSubTitle(e.target.value)}
                    onPaste={(e) => {
                      const text = e.clipboardData.getData("text");
                      if (!text.includes("\n")) return;
                      e.preventDefault();
                      addSubtasks(text.split(/\r?\n/));
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && subTitle.trim()) {
                        e.preventDefault();
                        addSubtasks([subTitle]);
                      } else if (e.key === "Escape" && !subTitle) e.currentTarget.blur();
                    }}
                    className="h-7 min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-ink-3"
                  />
                </div>
              )}
            </div>
          </section>

          {/* adicionar à tarefa: um único menu em vez de vários botões soltos */}
          {editable && (
            <div className="flex items-center" data-testid="panel-actions">
              <Menu
                trigger={
                  <button type="button" className="inline-flex h-8 items-center gap-1.5 rounded-md border border-line bg-surface px-3 text-xs font-semibold text-ink-2 transition-colors hover:border-line-strong hover:bg-surface-2 hover:text-ink">
                    <Plus size={13} />
                    Adicionar
                    <ChevronDown size={13} />
                  </button>
                }
                items={[
                  {
                    id: "sub",
                    label: "Subtarefa",
                    icon: <Plus size={14} />,
                    onSelect: () => {
                      document.getElementById("sec-subtasks")?.scrollIntoView({ block: "center", behavior: "smooth" });
                      setTimeout(() => subInput.current?.focus(), 250);
                    },
                  },
                  {
                    id: "link",
                    label: "Vínculo com outra tarefa",
                    icon: <Link2 size={14} />,
                    onSelect: () => {
                      setLinkType("related");
                      document.getElementById("sec-relations")?.scrollIntoView({ block: "center", behavior: "smooth" });
                    },
                  },
                  {
                    id: "dep",
                    label: "Dependência",
                    icon: <Link2 size={14} />,
                    onSelect: () => {
                      setLinkType("depends");
                      document.getElementById("sec-relations")?.scrollIntoView({ block: "center", behavior: "smooth" });
                    },
                  },
                  {
                    id: "field",
                    label: "Campo personalizado",
                    icon: <Settings2 size={14} />,
                    onSelect: () => {
                      setDetailsOpen(true);
                      setFieldsDialog("new");
                    },
                  },
                  { id: "rel", label: "Vínculo entre listas", icon: <Settings2 size={14} />, onSelect: () => setFieldsDialog("new") },
                ]}
              />
            </div>
          )}

          {/* relacionamentos (só tarefas da mesma lista) */}
          <section id="sec-relations" aria-label="Relacionamentos" className="scroll-mt-12 space-y-2.5">
            <div className="flex items-end justify-between gap-3">
              <div>
                <h3 className="text-sm font-semibold">Relacionamentos</h3>
                <p className="text-xs text-ink-3">Ligue tarefas desta lista: só relacionadas, ou que uma depende da outra (o prazo acompanha).</p>
              </div>
              {links.length > 0 && <span className="rounded-full bg-surface-3 px-2 py-0.5 text-xs font-medium text-ink-2">{links.length}</span>}
            </div>

            {links.length === 0 && (
              <p className="rounded-xl border border-dashed border-line px-4 py-3 text-sm text-ink-3">Nenhum vínculo ainda.</p>
            )}
            <div className="space-y-2">
              {links.map((l) => {
                const st = store.statuses.find((s) => s.id === l.other.statusId);
                const owners = store.people.filter((p) => l.other.assigneeIds.includes(p.id));
                const tone = l.dep.type === "related" ? "bg-accent-soft text-accent" : l.dep.successorId === task.id ? "bg-warning-soft text-warning" : "bg-danger-soft text-danger";
                return (
                  <div key={l.dep.id} data-testid="relation" className="group/rel flex items-center gap-3 rounded-xl border border-line bg-surface px-3.5 py-2.5 shadow-card">
                    <span className={cn("w-24 shrink-0 rounded-md px-2 py-1 text-center text-[11px] font-semibold", tone)}>{l.label}</span>
                    <div className="min-w-0 flex-1">
                      <button type="button" onClick={() => onOpenTask(l.other.id)} className={cn("block max-w-full truncate text-left text-sm font-medium hover:text-accent", l.other.completedAt && "text-ink-3 line-through")}>
                        {l.other.title}
                      </button>
                      <p className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-ink-3">
                        <span className="inline-flex items-center gap-1">
                          <span className="size-2 rounded-full" style={{ backgroundColor: st?.color ?? "#64748B" }} />
                          {st?.name ?? "—"}
                        </span>
                        <span>{store.list.name}</span>
                        {l.other.dueAt && (
                          <span className="inline-flex items-center gap-1">
                            <CalendarDays size={11} />
                            {formatRelativeDate(new Date(l.other.dueAt))}
                          </span>
                        )}
                      </p>
                    </div>
                    {owners.length > 0 && <AvatarGroup people={owners} max={3} size="xs" />}
                    {editable && (
                      <IconButton label={`Remover vínculo com ${l.other.title}`} size="sm" className="opacity-0 group-focus-within/rel:opacity-100 group-hover/rel:opacity-100" onClick={() => store.removeDependency(l.dep.id)}>
                        <X size={14} />
                      </IconButton>
                    )}
                  </div>
                );
              })}
            </div>

            {editable && (
              <div className="flex flex-wrap items-center gap-2 rounded-xl bg-surface-2/70 p-2.5">
                <div className="w-40 shrink-0">
                  <Select
                    value={linkType}
                    onChange={(v) => v && setLinkType(v as typeof linkType)}
                    ariaLabel="Tipo de vínculo"
                    options={[
                      { value: "related", label: "Relacionada", description: "Só relação, sem mexer nas datas" },
                      { value: "depends", label: "Depende de", description: "Só começa quando a outra terminar" },
                      { value: "blocks", label: "Bloqueia", description: "A outra só começa quando esta terminar" },
                      { value: "startsAfter", label: "Começa após", description: "Só começa depois que a outra começar" },
                      { value: "endsAfter", label: "Termina após", description: "Só termina depois que a outra terminar" },
                    ]}
                  />
                </div>
                <div className="min-w-48 flex-1">
                  <Select
                    value={null}
                    onChange={(v) => v && addLink(v)}
                    ariaLabel="Vincular tarefa"
                    placeholder="Escolher a tarefa para vincular…"
                    searchable
                    searchPlaceholder="Buscar tarefa desta lista…"
                    emptyText="Nenhuma tarefa disponível nesta lista."
                    options={linkable.map((x) => ({ value: x.id, label: x.title }))}
                  />
                </div>
              </div>
            )}
          </section>
          {/* anexos */}
          <div id="sec-files" className="scroll-mt-12">
          <AttachmentsSection
            attachments={detail?.attachments ?? []}
            comments={comments}
            taskId={task.id}
            workspaceId={workspaceId}
            provider={storageProvider}
            editable={editable}
            onChange={(fn) => setDetail((d) => (d ? { ...d, attachments: fn(d.attachments) } : d))}
            onOpen={(a) => setViewer({ attachmentId: a.id, pinId: null })}
            coverUrl={task.coverUrl ?? null}
            onSetCover={editable && coversEnabled ? setCover : undefined}
          />
          </div>

        </div>
      </div>

      {/* ───────── Direita: atividade e comentários ───────── */}
      {!sideOpen && !routine && (
        <button
          type="button"
          onClick={() => setPrefs({ sideOpen: true })}
          title="Mostrar atividade e comentários"
          aria-label="Mostrar atividade e comentários"
          className="flex w-11 shrink-0 flex-col items-center gap-2 border-l border-line bg-surface-2/50 pt-4 text-ink-3 hover:bg-surface-2 hover:text-ink"
        >
          <MessageSquare size={16} />
          {comments.length > 0 && <span className="text-[11px] font-semibold">{comments.length}</span>}
          {comments.filter((c) => c.needsAction && !c.resolvedAt).length > 0 && <span className="size-2 rounded-full bg-warning" title="Comentários pendentes" />}
        </button>
      )}
      <aside className={cn("w-[360px] shrink-0 flex-col border-l border-line bg-surface-2/50", sideOpen ? "flex" : "hidden")} aria-label="Atividade e comentários" data-routine={routine ? "" : undefined}>
        <div role="tablist" aria-label="Seções laterais" className="flex items-center gap-0.5 border-b border-line px-2 pt-1.5">
          {(
            [
              ["activity", "Atividade"],
              ["comments", `Comentários${comments.length ? ` ${comments.length}` : ""}${comments.some((c) => c.needsAction && !c.resolvedAt) ? ` · ${comments.filter((c) => c.needsAction && !c.resolvedAt).length} pendente${comments.filter((c) => c.needsAction && !c.resolvedAt).length > 1 ? "s" : ""}` : ""}`],
                          ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={sideTab === id}
              onClick={() => setSideTab(id)}
              className={cn("-mb-px border-b-2 px-2.5 py-2 text-[13px] font-medium transition-colors", sideTab === id ? "border-accent text-ink" : "border-transparent text-ink-3 hover:text-ink")}
            >
              {label}
            </button>
          ))}
        </div>
        {detail ? (
          <Feed
            comments={comments}
            activity={sideTab === "comments" ? [] : activity}
            people={store.people}
            statuses={store.statuses}
            tags={store.tags}
            currentUserId={currentUserId}
            canModerate={canModerate}
            onEdit={editComment}
            onDelete={(id) => void deleteComment(id)}
            attachments={detail.attachments}
            onOpenPin={(c) => c.attachmentId && setViewer({ attachmentId: c.attachmentId, pinId: c.id })}
            onOpenAttachment={(a) => setViewer({ attachmentId: a.id, pinId: null })}
            onResolve={resolveComment}
            onReopen={reopenComment}
          />
        ) : (
          <div className="flex-1 space-y-3 p-4">
            <Skeleton className="h-10 w-full" />
            <Skeleton className="h-10 w-3/4" />
          </div>
        )}
        <div className="border-t border-line p-3">
          <CommentComposer people={store.people} onSend={sendComment} canAttach={editable && storageProvider !== "none"} />
        </div>
      </aside>

      {viewer && detail && detail.attachments.find((a) => a.id === viewer.attachmentId) && (
        <AttachmentViewer
          attachment={detail.attachments.find((a) => a.id === viewer.attachmentId)!}
          comments={comments}
          people={store.people}
          initialPinId={viewer.pinId}
          currentUserId={currentUserId}
          editable={editable}
          defaultAssigneeId={task.assigneeIds[0] ?? null}
          onAddPin={(pin, body, who) => addPin(viewer.attachmentId, pin, body, who)}
          onResolve={resolveComment}
          onReopen={reopenComment}
          onClose={() => setViewer(null)}
          onImportCopy={() => importCopy(detail.attachments.find((a) => a.id === viewer.attachmentId)!)}
        />
      )}

      <FieldManagerDialog open={fieldsDialog !== null} startNew={fieldsDialog === "new"} key={fieldsDialog ?? "closed"} onClose={() => setFieldsDialog(null)} />

      <ConfirmDialog
        open={confirmDelete}
        onClose={() => setConfirmDelete(false)}
        title="Arquivar esta tarefa?"
        description="Ela sai da lista, com as subtarefas, mas fica guardada em Arquivados (comentários e anexos incluídos)."
        confirmLabel="Arquivar"
        onConfirm={() => {
          onClose();
          void store.remove([task.id]);
        }}
      />
    </div>
  );
}
