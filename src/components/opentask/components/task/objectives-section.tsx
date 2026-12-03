import { format } from "date-fns";
import { Plus, Target, Trash2 } from "lucide-react";
import { useRef, useState } from "react";
import { addObjectiveAction, deleteObjectiveAction, updateObjectiveAction } from "../../routes/list/objective-actions";
import type { TaskObjective } from "../../lib/task-detail";
import type { Person } from "../../lib/tasks-logic";
import { IconButton } from "../../ux-repositorio/button";
import { Checkbox } from "../../ux-repositorio/checkbox";
import { cn } from "../../ux-repositorio/cn";
import { Avatar } from "../../ux-repositorio/display";
import { UserPicker } from "../../ux-repositorio/pickers";
import { useToast } from "../../ux-repositorio/toast";

/**
 * Objetivos da tarefa: passos práticos que precisam ser concluídos antes de fechar a tarefa.
 * Cada objetivo pode ter uma pessoa responsável diferente da dona da tarefa.
 */
export function ObjectivesSection({
  workspaceId,
  taskId,
  currentUserId,
  objectives,
  people,
  editable,
  onChange,
}: {
  workspaceId: string;
  taskId: string;
  /** objetivo com responsável: só ele marca */
  currentUserId: string;
  objectives: TaskObjective[];
  people: Person[];
  editable: boolean;
  onChange: (next: TaskObjective[]) => void;
}) {
  const toast = useToast();
  const [title, setTitle] = useState("");
  // referência sempre atual: várias adições seguidas não podem se sobrescrever
  const latest = useRef(objectives);
  latest.current = objectives;
  const commit = (next: TaskObjective[]) => {
    latest.current = next;
    onChange(next);
  };
  const done = objectives.filter((o) => o.doneAt).length;
  const person = (id: string | null) => people.find((p) => p.id === id);

  async function add() {
    const t = title.trim();
    if (!t) return;
    setTitle("");
    const r = await addObjectiveAction(workspaceId, taskId, { title: t });
    if (!r.ok) {
      toast.show({ title: r.error, tone: "error" });
      setTitle(t);
      return;
    }
    commit([...latest.current, r.objective]);
  }

  async function patch(o: TaskObjective, p: { title?: string; assigneeId?: string | null; done?: boolean }) {
    const before = latest.current;
    const optimistic = before.map((x) =>
      x.id === o.id
        ? {
            ...x,
            ...(p.title !== undefined ? { title: p.title } : {}),
            ...(p.assigneeId !== undefined ? { assigneeId: p.assigneeId } : {}),
            ...(p.done !== undefined ? { doneAt: p.done ? new Date().toISOString() : null } : {}),
          }
        : x,
    );
    commit(optimistic);
    const r = await updateObjectiveAction(workspaceId, o.id, p);
    if (!r.ok) {
      commit(latest.current.map((x) => (x.id === o.id ? (before.find((b) => b.id === o.id) ?? x) : x)));
      toast.show({ title: r.error, tone: "error" });
      return;
    }
    commit(latest.current.map((x) => (x.id === o.id ? r.objective : x)));
  }

  async function remove(o: TaskObjective) {
    const before = latest.current;
    commit(before.filter((x) => x.id !== o.id));
    const r = await deleteObjectiveAction(workspaceId, o.id);
    if (!r.ok) {
      commit(before);
      toast.show({ title: r.error, tone: "error" });
    }
  }

  if (objectives.length === 0 && !editable) return null;

  return (
    <section aria-label="Objetivos" className="space-y-2" data-testid="objectives">
      <div className="flex items-center gap-3">
        <h3 className="flex items-center gap-1.5 text-sm font-semibold">
          <Target size={14} className="text-ink-3" /> Objetivos
        </h3>
        {objectives.length > 0 && (
          <>
            <div className="h-1.5 w-32 overflow-hidden rounded-full bg-surface-3" role="progressbar" aria-valuenow={done} aria-valuemax={objectives.length}>
              <div className="h-full rounded-full bg-success transition-all" style={{ width: `${(done / objectives.length) * 100}%` }} />
            </div>
            <span className="text-xs text-ink-3" data-testid="objectives-count">
              {done}/{objectives.length}
            </span>
          </>
        )}
      </div>
      {objectives.length > 0 && done < objectives.length && (
        <p className="text-xs text-ink-3">A tarefa só pode ser concluída quando todos os objetivos estiverem marcados.</p>
      )}

      <div className="divide-y divide-line rounded-xl border border-line">
        {objectives.map((o) => {
          const owner = person(o.assigneeId);
          const by = person(o.doneBy);
          return (
            <div key={o.id} className="group/obj flex items-center gap-2.5 px-3 py-1.5" data-testid="objective">
              <span title={o.assigneeId && o.assigneeId !== currentUserId ? `Só ${owner?.name ?? "o responsável"} pode marcar` : undefined}><Checkbox round checked={!!o.doneAt} disabled={!editable || (!!o.assigneeId && o.assigneeId !== currentUserId)} onChange={(c) => void patch(o, { done: c })} aria-label={`Objetivo: ${o.title}`} /></span>
              <input
                defaultValue={o.title}
                key={o.title}
                readOnly={!editable}
                maxLength={300}
                aria-label={`Texto do objetivo ${o.title}`}
                onBlur={(e) => {
                  const v = e.target.value.trim();
                  if (v && v !== o.title) void patch(o, { title: v });
                  else e.target.value = o.title;
                }}
                onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
                className={cn("h-7 min-w-0 flex-1 bg-transparent text-sm outline-none", o.doneAt && "text-ink-3 line-through")}
              />
              {o.doneAt && (
                <span className="hidden shrink-0 text-xs text-ink-3 sm:inline">
                  {by ? `${by.name.split(" ")[0]} · ` : ""}
                  {format(new Date(o.doneAt), "dd/MM HH:mm")}
                </span>
              )}
              <UserPicker
                users={people}
                values={o.assigneeId ? [o.assigneeId] : []}
                onChange={(ids) => void patch(o, { assigneeId: ids.length === 0 ? null : (ids.find((i) => i !== o.assigneeId) ?? ids[0]) })}
                disabled={!editable}
                placeholder="Atribuir"
                trigger={
                  <button
                    type="button"
                    disabled={!editable}
                    aria-label={owner ? `Responsável do objetivo: ${owner.name}` : "Atribuir objetivo"}
                    title={owner?.name ?? "Atribuir a alguém"}
                    className="grid size-7 shrink-0 place-items-center rounded-full hover:bg-surface-3"
                  >
                    {owner ? <Avatar name={owner.name} src={owner.avatarUrl} size="xs" className="ring-0" /> : <span className="grid size-6 place-items-center rounded-full border border-dashed border-line-strong text-ink-3"><Plus size={11} /></span>}
                  </button>
                }
              />
              {editable && (
                <IconButton label={`Remover objetivo ${o.title}`} size="sm" className="opacity-0 group-focus-within/obj:opacity-100 group-hover/obj:opacity-100" onClick={() => void remove(o)}>
                  <Trash2 size={13} />
                </IconButton>
              )}
            </div>
          );
        })}
        {editable && (
          <div className="flex items-center gap-2 px-3 py-1.5">
            <Plus size={14} className="text-ink-3" />
            <input
              value={title}
              aria-label="Novo objetivo"
              placeholder="Adicionar objetivo… (Enter para criar)"
              maxLength={300}
              onChange={(e) => setTitle(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && title.trim()) {
                  e.preventDefault();
                  void add();
                }
              }}
              className="h-7 min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-ink-3"
            />
          </div>
        )}
      </div>
    </section>
  );
}
