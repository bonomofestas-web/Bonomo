import { format } from "date-fns";
import { ptBR } from "date-fns/locale";
import { AlertTriangle, ExternalLink, Pause, Pencil, Play, Plus, RefreshCw, Repeat, Trash2, X } from "lucide-react";
import { useEffect, useState } from "react";
import Link from "../../shims/next-link";
import { FREQUENCY_LABEL, FREQUENCY_SHORT, countNodes, type Routine, type RoutineFrequency, type RoutineNode, type RoutineTemplate } from "../../lib/routines";
import { Button, IconButton } from "../../ux-repositorio/button";
import { Switch } from "../../ux-repositorio/checkbox";
import { cn } from "../../ux-repositorio/cn";
import { DatePicker } from "../../ux-repositorio/date-picker";
import { Badge, EmptyState, Skeleton } from "../../ux-repositorio/display";
import { Input } from "../../ux-repositorio/input";
import { ConfirmDialog, Modal } from "../../ux-repositorio/modal";
import { Select } from "../../ux-repositorio/select";
import { useToast } from "../../ux-repositorio/toast";
import { RichEditor } from "../../components/task/rich-editor";
import { deleteRoutineAction, getRoutineAction, listRoutinesAction, refreshRoutineAction, updateRoutineAction } from "./routines-actions";

const fmt = (iso: string | null) => (iso ? format(new Date(iso), "EEE, d 'de' MMM yyyy", { locale: ptBR }) : "—");
const FREQ_OPTIONS = (Object.keys(FREQUENCY_LABEL) as RoutineFrequency[]).map((f) => ({ value: f, label: FREQUENCY_LABEL[f] }));

/** Lista de rotinas: nome, frequência, local, duração e próxima criação; pausar, editar o modelo e excluir. */
export function RoutinesView({ workspaceId, canEdit }: { workspaceId: string; canEdit: boolean }) {
  const toast = useToast();
  const [items, setItems] = useState<Routine[] | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [removing, setRemoving] = useState<Routine | null>(null);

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
        <div className="space-y-2">
          <Skeleton className="h-14 w-full" />
          <Skeleton className="h-14 w-full" />
        </div>
      ) : items.length === 0 ? (
        <EmptyState icon={<Repeat size={22} />} title="Nenhuma rotina ainda" description='Abra uma tarefa principal e, em Campos extras > Repetir, escolha "Toda semana" (ou dia/mês).' />
      ) : (
        <div className="overflow-hidden rounded-xl border border-line bg-surface">
          <div className="grid grid-cols-[minmax(200px,2fr)_110px_minmax(160px,1.5fr)_140px_150px_auto] items-center gap-3 border-b border-line bg-surface-2/60 px-4 py-2 text-[11px] font-semibold tracking-wide text-ink-3 uppercase">
            <span>Rotina</span>
            <span>Frequência</span>
            <span>Local</span>
            <span>Duração</span>
            <span>Próxima criação</span>
            <span />
          </div>
          {items.map((r) => (
            <div key={r.id} data-testid="routine-row" className={cn("grid grid-cols-[minmax(200px,2fr)_110px_minmax(160px,1.5fr)_140px_150px_auto] items-center gap-3 border-b border-line/70 px-4 py-3 text-sm last:border-b-0", r.paused && "opacity-60")}>
              <div className="min-w-0">
                <p className="truncate font-semibold" title={r.title}>{r.title}</p>
                <p className="text-xs text-ink-3">
                  {r.subtaskCount > 0 ? `${r.subtaskCount} subtarefa${r.subtaskCount > 1 ? "s" : ""} · ` : ""}
                  {r.runsCount} criada{r.runsCount === 1 ? "" : "s"}
                  {r.paused && " · pausada"}
                </p>
                {r.lastError && (
                  <p className="mt-0.5 flex items-center gap-1 text-xs text-danger" title={r.lastError}>
                    <AlertTriangle size={11} /> Falha na última criação
                  </p>
                )}
              </div>
              <span><Badge tone="accent">{FREQUENCY_SHORT[r.frequency]}</Badge></span>
              <span className="truncate text-ink-2" title={r.location}>{r.location}</span>
              <span className="text-ink-2">{r.endsAt ? `Até ${format(new Date(r.endsAt), "d MMM yyyy", { locale: ptBR })}` : "Sem fim"}</span>
              <span className="text-ink-2">{r.paused ? "Pausada" : r.endsAt && new Date(r.nextRunAt) > new Date(r.endsAt) ? "Encerrada" : fmt(r.nextRunAt)}</span>
              <div className="flex items-center justify-end gap-0.5">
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
                    <IconButton label="Editar rotina e modelo" onClick={() => setEditing(r.id)}>
                      <Pencil size={15} />
                    </IconButton>
                    <IconButton label="Excluir rotina" onClick={() => setRemoving(r)}>
                      <Trash2 size={15} />
                    </IconButton>
                  </>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {editing && (
        <RoutineEditor
          routineId={editing}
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

function RoutineEditor({ routineId, onClose, onSaved }: { routineId: string; onClose: () => void; onSaved: () => void }) {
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
  const [newObj, setNewObj] = useState("");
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

  return (
    <Modal open onClose={onClose} size="xl" title="Editar rotina" description="Mudanças no modelo valem para as próximas cópias; as tarefas já criadas não mudam.">
      {!routine || !root ? (
        <div className="space-y-2 py-4">
          <Skeleton className="h-9 w-full" />
          <Skeleton className="h-32 w-full" />
        </div>
      ) : (
        <div className="space-y-5 pb-2">
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="space-y-1 sm:col-span-2">
              <span className="text-xs font-semibold text-ink-3">Nome da tarefa</span>
              <Input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={300} />
            </label>
            <div className="space-y-1">
              <span className="text-xs font-semibold text-ink-3">Repetir</span>
              <Select value={frequency} onChange={(v) => v && setFrequency(v as RoutineFrequency)} options={FREQ_OPTIONS} ariaLabel="Frequência" />
            </div>
            <div className="space-y-1">
              <span className="text-xs font-semibold text-ink-3">Próxima criação</span>
              <DatePicker value={nextRun} onChange={setNextRun} clearable={false} />
            </div>
            <div className="space-y-1">
              <span className="text-xs font-semibold text-ink-3">Repetir até (opcional)</span>
              <DatePicker value={endsAt} onChange={setEndsAt} placeholder="Sem fim" />
            </div>
            <label className="flex items-center justify-between gap-3 self-end rounded-ui border border-line px-3 py-2 text-sm">
              <span>Pausada</span>
              <Switch checked={paused} onChange={setPaused} label="Pausada" />
            </label>
          </div>

          <section className="space-y-1.5">
            <h3 className="text-sm font-semibold">Descrição do modelo</h3>
            <div className="rounded-xl border border-line">
              <RichEditor key={editorKey} value={root.description ?? ""} editable onChange={(html) => setRoot({ description: html })} />
            </div>
          </section>

          <section className="space-y-1.5">
            <h3 className="text-sm font-semibold">Subtarefas do modelo</h3>
            <div className="divide-y divide-line rounded-xl border border-line">
              {(root.children ?? []).map((c, i) => (
                <div key={c.key} className="flex items-center gap-2 px-3 py-1.5">
                  <Input
                    size="sm"
                    value={c.title}
                    aria-label={`Subtarefa ${i + 1}`}
                    onChange={(e) => setRoot({ children: (root.children ?? []).map((x) => (x.key === c.key ? { ...x, title: e.target.value } : x)) })}
                    className="border-transparent bg-transparent hover:border-line"
                  />
                  {countNodes(c) > 0 && <span className="shrink-0 text-xs text-ink-3">+{countNodes(c)} dentro</span>}
                  {(c.objectives?.length ?? 0) > 0 && <span className="shrink-0 text-xs text-ink-3">{c.objectives!.length} objetivo{c.objectives!.length > 1 ? "s" : ""}</span>}
                  <IconButton label="Remover do modelo" size="sm" onClick={() => setRoot({ children: (root.children ?? []).filter((x) => x.key !== c.key) })}>
                    <X size={14} />
                  </IconButton>
                </div>
              ))}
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
                <input value={newSub} onChange={(e) => setNewSub(e.target.value)} placeholder="Adicionar subtarefa ao modelo (Enter)" className="h-8 min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-ink-3" />
              </form>
            </div>
          </section>

          <section className="space-y-1.5">
            <h3 className="text-sm font-semibold">Objetivos da tarefa principal</h3>
            <div className="divide-y divide-line rounded-xl border border-line">
              {(root.objectives ?? []).map((o, i) => (
                <div key={i} className="flex items-center gap-2 px-3 py-1.5">
                  <Input
                    size="sm"
                    value={o.title}
                    aria-label={`Objetivo ${i + 1}`}
                    onChange={(e) => setRoot({ objectives: (root.objectives ?? []).map((x, j) => (j === i ? { ...x, title: e.target.value } : x)) })}
                    className="border-transparent bg-transparent hover:border-line"
                  />
                  <IconButton label="Remover objetivo" size="sm" onClick={() => setRoot({ objectives: (root.objectives ?? []).filter((_, j) => j !== i) })}>
                    <X size={14} />
                  </IconButton>
                </div>
              ))}
              <form
                className="flex items-center gap-2 px-3 py-1.5"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!newObj.trim()) return;
                  setRoot({ objectives: [...(root.objectives ?? []), { title: newObj.trim(), assignee_id: null, position: Date.now() }] });
                  setNewObj("");
                }}
              >
                <Plus size={14} className="text-ink-3" />
                <input value={newObj} onChange={(e) => setNewObj(e.target.value)} placeholder="Adicionar objetivo (Enter)" className="h-8 min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-ink-3" />
              </form>
            </div>
          </section>

          <div className="flex flex-wrap items-center gap-2 border-t border-line pt-4">
            {routine.sourceTaskId && (
              <Button
                variant="ghost"
                size="sm"
                leftIcon={<RefreshCw size={13} />}
                loading={refreshing}
                title="Copia de novo a estrutura da tarefa de origem como ela está agora (substitui o modelo)"
                onClick={async () => {
                  setRefreshing(true);
                  const r = await refreshRoutineAction(routineId);
                  setRefreshing(false);
                  if (!r.ok) return void toast.show({ title: r.error, tone: "error" });
                  await load();
                  toast.show({ title: "Modelo atualizado pela tarefa de origem", tone: "success" });
                }}
              >
                Atualizar modelo pela tarefa de origem
              </Button>
            )}
            <div className="ml-auto flex gap-2">
              <Button variant="ghost" onClick={onClose}>Cancelar</Button>
              <Button variant="primary" loading={saving} disabled={!title.trim()} onClick={() => void save()}>Salvar rotina</Button>
            </div>
          </div>
        </div>
      )}
    </Modal>
  );
}
