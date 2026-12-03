import { format } from "date-fns";
import { ptBR } from "date-fns/locale";
import { AlertTriangle, Building2, CalendarClock, CheckSquare, ChevronDown, ChevronRight, ExternalLink, FolderTree, ListTree, Pause, Play, Plus, RefreshCw, Repeat, Target, Trash2, X } from "lucide-react";
import { useEffect, useState } from "react";
import Link from "../../shims/next-link";
import { FREQUENCY_LABEL, FREQUENCY_SHORT, countNodes, type Routine, type RoutineFrequency, type RoutineNode, type RoutineTemplate } from "../../lib/routines";
import { Button, IconButton } from "../../ux-repositorio/button";
import { Switch } from "../../ux-repositorio/checkbox";
import { cn } from "../../ux-repositorio/cn";
import { DatePicker } from "../../ux-repositorio/date-picker";
import { AvatarGroup, Badge, EmptyState, Skeleton } from "../../ux-repositorio/display";
import { PriorityPicker, UserPicker } from "../../ux-repositorio/pickers";
import { getWorkspacePeople } from "../../lib/tasks";
import type { Person, Priority } from "../../lib/tasks-logic";
import { useOtVenues } from "../../lib/venue-context";
import { formatDuration, parseDuration } from "../../lib/duration";
import { Input } from "../../ux-repositorio/input";
import { ConfirmDialog, Modal } from "../../ux-repositorio/modal";
import { Select } from "../../ux-repositorio/select";
import { useToast } from "../../ux-repositorio/toast";
import { RichEditor } from "../../components/task/rich-editor";
import { deleteRoutineAction, getRoutineAction, listRoutinesAction, refreshRoutineAction, updateRoutineAction } from "./routines-actions";

const fmt = (iso: string | null) => (iso ? format(new Date(iso), "EEE, d 'de' MMM yyyy", { locale: ptBR }) : "—");
const ORANGE = "#F97316";
const FREQ_OPTIONS = (Object.keys(FREQUENCY_LABEL) as RoutineFrequency[]).map((f) => ({ value: f, label: FREQUENCY_LABEL[f] }));

/** Lista de rotinas: nome, frequência, local, duração e próxima criação; pausar, editar o modelo e excluir. */
export function RoutinesView({ workspaceId, canEdit }: { workspaceId: string; canEdit: boolean }) {
  const toast = useToast();
  const [items, setItems] = useState<Routine[] | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [removing, setRemoving] = useState<Routine | null>(null);
  const { venues } = useOtVenues();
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

      {editing && (
        <RoutineEditor
          routineId={editing}
          canEdit={canEdit}
          people={people}
          venueName={venues.find((v) => v.id === items?.find((x) => x.id === editing)?.venueId)?.name ?? "Sem unidade"}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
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

/* ───────────── Edição da rotina e do modelo ───────────── */
function newNode(title: string): RoutineNode {
  return { key: crypto.randomUUID(), title, description: "", priority: "none", kind: "task", all_day: true, position: Date.now(), assignees: [], tags: [], fields: [], objectives: [], children: [] };
}

function RoutineEditor({ routineId, canEdit, people, venueName, onClose, onSaved }: { routineId: string; canEdit: boolean; people: Person[]; venueName: string; onClose: () => void; onSaved: () => void }) {
  const toast = useToast();
  const [routine, setRoutine] = useState<Routine | null>(null);
  const [tpl, setTpl] = useState<RoutineTemplate | null>(null);
  const [title, setTitle] = useState("");
  const [frequency, setFrequency] = useState<RoutineFrequency>("weekly");
  const [nextRun, setNextRun] = useState<Date | null>(null);
  const [endsAt, setEndsAt] = useState<Date | null>(null);
  const [paused, setPaused] = useState(false);
  const [saving, setSaving] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [newSub, setNewSub] = useState("");
  const [openSub, setOpenSub] = useState<string | null>(null);
  const [editorKey, setEditorKey] = useState(0);

  async function load() {
    const r = await getRoutineAction(routineId);
    if (!r.ok) {
      toast.show({ title: r.error, tone: "error" });
      return onClose();
    }
    setRoutine(r.routine);
    setTpl(r.template);
    setTitle(r.routine.title);
    setFrequency(r.routine.frequency);
    setNextRun(new Date(r.routine.nextRunAt));
    setEndsAt(r.routine.endsAt ? new Date(r.routine.endsAt) : null);
    setPaused(r.routine.paused);
    setEditorKey((k) => k + 1);
  }
  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [routineId]);

  const root = tpl?.root;
  const setRoot = (patch: Partial<RoutineNode>) => setTpl((t) => (t ? { ...t, root: { ...t.root, ...patch } } : t));

  async function save() {
    if (!tpl || !nextRun) return;
    setSaving(true);
    const next = new Date(nextRun);
    const prev = routine ? new Date(routine.nextRunAt) : null;
    // mantém o horário original da próxima criação (o seletor escolhe só o dia)
    if (prev) next.setHours(prev.getHours(), prev.getMinutes(), 0, 0);
    const res = await updateRoutineAction(routineId, {
      title: title.trim(),
      frequency,
      nextRunAt: next.toISOString(),
      endsAt: endsAt ? new Date(endsAt.getFullYear(), endsAt.getMonth(), endsAt.getDate(), 23, 59, 59).toISOString() : null,
      paused,
      template: { ...tpl, root: { ...tpl.root, title: title.trim() || tpl.root.title } },
    });
    setSaving(false);
    if (!res.ok) return void toast.show({ title: res.error, tone: "error" });
    toast.show({ title: "Rotina salva", description: "As próximas cópias seguem o novo modelo.", tone: "success" });
    onSaved();
  }

  const setSub = (key: string, patch: Partial<RoutineNode>) => setRoot({ children: (root?.children ?? []).map((c) => (c.key === key ? { ...c, ...patch } : c)) });

  return (
    <Modal open onClose={onClose} size="task" bare title="Editar rotina">
      <div className="flex h-full min-h-0 flex-col rounded-2xl" style={{ border: `3px solid ${ORANGE}` }} data-testid="routine-editor">
        <header className="flex items-center gap-3 border-b border-line px-6 py-3" style={{ background: "color-mix(in srgb, #F97316 10%, transparent)" }}>
          <span className="inline-flex shrink-0 items-center gap-1.5 rounded-md px-2 py-1 text-xs font-extrabold text-white" style={{ background: ORANGE }}>
            <Repeat size={13} /> Editando rotina
          </span>
          <p className="min-w-0 flex-1 truncate text-xs text-ink-2">
            {venueName} · {routine?.location} · as mudanças valem para as próximas cópias
          </p>
          <IconButton label="Fechar" onClick={onClose}>
            <X size={16} />
          </IconButton>
        </header>

        {!routine || !root ? (
          <div className="space-y-3 p-6">
            <Skeleton className="h-9 w-full" />
            <Skeleton className="h-40 w-full" />
          </div>
        ) : (
          <div className="min-h-0 flex-1 overflow-y-auto">
            <div className="mx-auto max-w-[900px] space-y-6 px-6 py-5">
              <Input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={300} aria-label="Nome da tarefa" className="border-transparent bg-transparent text-2xl font-semibold hover:border-line" />

              <section className="flex flex-wrap items-start gap-x-7 gap-y-3 rounded-xl border border-line bg-surface-2/40 px-4 py-3">
                <Chip label="Responsáveis">
                  <div className="flex items-center gap-2">
                    <UserPicker users={people} values={root.assignees ?? []} onChange={(ids) => setRoot({ assignees: ids })} disabled={!canEdit} />
                    <span className="max-w-48 truncate text-sm text-ink-2">{people.filter((p) => root.assignees?.includes(p.id)).map((p) => p.name).join(", ")}</span>
                  </div>
                </Chip>
                <Chip label="Prioridade">
                  <PriorityPicker value={(root.priority ?? "none") as Priority} onChange={(p) => setRoot({ priority: p })} disabled={!canEdit} />
                </Chip>
                <Chip label="Tempo estimado">
                  <div className="w-24">
                    <Input
                      key={root.estimate_minutes ?? "none"}
                      size="sm"
                      placeholder="Ex.: 1h30"
                      defaultValue={formatDuration(root.estimate_minutes ?? null)}
                      onBlur={(e) => {
                        const d = parseDuration(e.target.value);
                        if (d.ok) setRoot({ estimate_minutes: d.minutes });
                      }}
                    />
                  </div>
                </Chip>
                <Chip label="Repetir">
                  <div className="w-40">
                    <Select value={frequency} onChange={(v) => v && setFrequency(v as RoutineFrequency)} options={FREQ_OPTIONS} ariaLabel="Frequência" />
                  </div>
                </Chip>
                <Chip label="Próxima criação">
                  <DatePicker value={nextRun} onChange={setNextRun} clearable={false} />
                </Chip>
                <Chip label="Repetir até">
                  <DatePicker value={endsAt} onChange={setEndsAt} placeholder="Sem fim" />
                </Chip>
                <Chip label="Pausada">
                  <Switch checked={paused} onChange={setPaused} label="Pausada" />
                </Chip>
              </section>

              <section className="space-y-1.5">
                <h3 className="text-sm font-semibold">Descrição</h3>
                <div className="rte-page">
                  <RichEditor key={editorKey} value={root.description ?? ""} editable={canEdit} onChange={(html) => setRoot({ description: html })} />
                </div>
              </section>

              <section className="space-y-1.5">
                <h3 className="text-sm font-semibold">Objetivos</h3>
                <ObjectiveList node={root} canEdit={canEdit} onChange={(objectives) => setRoot({ objectives })} />
              </section>

              <section className="space-y-1.5">
                <h3 className="text-sm font-semibold">Subtarefas ({root.children?.length ?? 0})</h3>
                <div className="divide-y divide-line rounded-xl border border-line">
                  {(root.children ?? []).map((c) => {
                    const open = openSub === c.key;
                    return (
                      <div key={c.key}>
                        <div className="flex items-center gap-2 px-3 py-1.5">
                          <IconButton label={open ? "Fechar subtarefa" : "Abrir subtarefa"} size="sm" onClick={() => setOpenSub(open ? null : c.key)}>
                            {open ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                          </IconButton>
                          <Input size="sm" value={c.title} aria-label="Nome da subtarefa" onChange={(e) => setSub(c.key, { title: e.target.value })} className="border-transparent bg-transparent hover:border-line" />
                          {countNodes(c) > 0 && <span className="shrink-0 text-xs text-ink-3">+{countNodes(c)} dentro</span>}
                          <UserPicker users={people} values={c.assignees ?? []} onChange={(ids) => setSub(c.key, { assignees: ids })} disabled={!canEdit} />
                          {canEdit && (
                            <IconButton label="Remover do modelo" size="sm" onClick={() => setRoot({ children: (root.children ?? []).filter((x) => x.key !== c.key) })}>
                              <Trash2 size={14} />
                            </IconButton>
                          )}
                        </div>
                        {open && (
                          <div className="space-y-3 border-t border-line bg-surface-2/40 px-4 py-3">
                            <p className="text-xs font-semibold text-ink-3">Descrição da subtarefa</p>
                            <div className="bg-surface">
                              <RichEditor key={`${c.key}-${editorKey}`} value={c.description ?? ""} editable={canEdit} onChange={(html) => setSub(c.key, { description: html })} />
                            </div>
                            <p className="text-xs font-semibold text-ink-3">Objetivos da subtarefa</p>
                            <ObjectiveList node={c} canEdit={canEdit} onChange={(objectives) => setSub(c.key, { objectives })} />
                          </div>
                        )}
                      </div>
                    );
                  })}
                  {canEdit && (
                    <form
                      className="flex items-center gap-2 px-3 py-1.5"
                      onSubmit={(e) => {
                        e.preventDefault();
                        if (!newSub.trim()) return;
                        setRoot({ children: [...(root.children ?? []), newNode(newSub.trim())] });
                        setNewSub("");
                      }}
                    >
                      <Plus size={14} className="text-ink-3" />
                      <input value={newSub} onChange={(e) => setNewSub(e.target.value)} placeholder="Adicionar subtarefa (Enter)" className="h-8 min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-ink-3" />
                    </form>
                  )}
                </div>
              </section>
            </div>
          </div>
        )}

        {routine && canEdit && (
          <footer className="flex flex-wrap items-center gap-2 border-t border-line px-6 py-3">
            {routine.sourceTaskId && (
              <Button
                variant="ghost"
                size="sm"
                leftIcon={<RefreshCw size={13} />}
                loading={refreshing}
                title="Copia de novo a estrutura da tarefa de origem como ela está agora (substitui o modelo)"
                onClick={async () => {
                  setRefreshing(true);
                  const res = await refreshRoutineAction(routineId);
                  setRefreshing(false);
                  if (!res.ok) return void toast.show({ title: res.error, tone: "error" });
                  await load();
                  toast.show({ title: "Modelo atualizado pela tarefa de origem", tone: "success" });
                }}
              >
                Atualizar pela tarefa de origem
              </Button>
            )}
            <div className="ml-auto flex gap-2">
              <Button variant="ghost" onClick={onClose}>Cancelar</Button>
              <Button variant="primary" loading={saving} disabled={!title.trim()} onClick={() => void save()}>Salvar rotina</Button>
            </div>
          </footer>
        )}
      </div>
    </Modal>
  );
}

function Chip({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="min-w-0 space-y-0.5">
      <span className="block text-[10.5px] font-semibold tracking-wide text-ink-3 uppercase">{label}</span>
      {children}
    </div>
  );
}

function ObjectiveList({ node, canEdit, onChange }: { node: RoutineNode; canEdit: boolean; onChange: (o: NonNullable<RoutineNode["objectives"]>) => void }) {
  const [text, setText] = useState("");
  const list = node.objectives ?? [];
  return (
    <div className="divide-y divide-line rounded-xl border border-line bg-surface">
      {list.map((o, i) => (
        <div key={i} className="flex items-center gap-2 px-3 py-1.5">
          <Target size={13} className="shrink-0 text-ink-3" />
          <Input size="sm" value={o.title} aria-label={`Objetivo ${i + 1}`} onChange={(e) => onChange(list.map((x, j) => (j === i ? { ...x, title: e.target.value } : x)))} className="border-transparent bg-transparent hover:border-line" />
          {canEdit && (
            <IconButton label="Remover objetivo" size="sm" onClick={() => onChange(list.filter((_, j) => j !== i))}>
              <X size={14} />
            </IconButton>
          )}
        </div>
      ))}
      {canEdit && (
        <form
          className="flex items-center gap-2 px-3 py-1.5"
          onSubmit={(e) => {
            e.preventDefault();
            if (!text.trim()) return;
            onChange([...list, { title: text.trim(), assignee_id: null, position: Date.now() }]);
            setText("");
          }}
        >
          <Plus size={14} className="text-ink-3" />
          <input value={text} onChange={(e) => setText(e.target.value)} placeholder="Adicionar objetivo (Enter)" className="h-8 min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-ink-3" />
        </form>
      )}
    </div>
  );
}
