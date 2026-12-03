// F5: propriedades exibidas nos cartões das visões Calendário, Cronograma e Quadro (além do título),
// a cor do cartão ("Cor por") e o painel para configurar as duas coisas. Salvas na visão (ViewPrefs).
import { format } from "date-fns";
import { ptBR } from "date-fns/locale";
import { ArrowDown, ArrowUp, CalendarDays, ListChecks, Palette, SlidersHorizontal } from "lucide-react";
import { createContext, useContext, useMemo, type ReactNode } from "react";
import { formatDuration } from "../../lib/duration";
import { childrenMap, isOverdue, subtaskProgress, type Task } from "../../lib/tasks-logic";
import { Checkbox } from "../../ux-repositorio/checkbox";
import { cn } from "../../ux-repositorio/cn";
import { formatRelativeDate } from "../../ux-repositorio/date-utils";
import { AvatarGroup } from "../../ux-repositorio/display";
import { formatFieldValue } from "../../ux-repositorio/field-value";
import { PriorityFlag } from "../../ux-repositorio/pickers";
import { Popover } from "../../ux-repositorio/popover";
import { priorityInfo } from "../../ux-repositorio/priorities";
import { Select } from "../../ux-repositorio/select";
import { tagColor } from "../../ux-repositorio/tag-colors";
import { TagPill } from "../../ux-repositorio/tags";
import { COLUMN_ORDER, COLUMNS, isFieldColumn, type ColumnId, type ViewId, type ViewPrefs } from "./list/prefs";
import { useTasksStore } from "./tasks-store";

/** Propriedade do cartão: as colunas da lista + o progresso das subtarefas. */
export type CardFieldId = ColumnId | "subtasks";
export type ColorBy = "status" | "priority" | "tag" | `f:${string}`;

/** Padrão de cada visão: o quadro mantém o cartão de antes; calendário só o título; cronograma mostra o responsável. */
export const DEFAULT_CARD_FIELDS: Record<"board" | "calendar" | "timeline", CardFieldId[]> = {
  board: ["tags", "due", "priority", "subtasks", "assignees"],
  calendar: [],
  timeline: ["assignees"],
};

export function cardFieldsOf(prefs: ViewPrefs, view: "board" | "calendar" | "timeline"): CardFieldId[] {
  return prefs.cardFieldsByView?.[view] ?? DEFAULT_CARD_FIELDS[view];
}

const CARD_LABEL = (id: CardFieldId, fieldName?: string) => (id === "subtasks" ? "Subtarefas" : isFieldColumn(id as ColumnId) ? (fieldName ?? "Campo") : COLUMNS[id as Exclude<ColumnId, `f:${string}`>].label);

/* ───────────── Cor do cartão ───────────── */
export function useCardColor(colorByIn: ColorBy | string | undefined): (task: Task) => string {
  const colorBy = colorByIn as ColorBy | undefined;
  const store = useTasksStore();
  return useMemo(() => {
    const statusColor = (t: Task) => store.statuses.find((s) => s.id === t.statusId)?.color ?? "#64748B";
    if (!colorBy || colorBy === "status") return statusColor;
    if (colorBy === "priority") return (t: Task) => (t.priority === "none" ? statusColor(t) : priorityInfo(t.priority).color);
    if (colorBy === "tag") {
      return (t: Task) => {
        const tag = store.tags.find((g) => t.tagIds.includes(g.id));
        return tag ? tagColor(tag.color).dot : statusColor(t);
      };
    }
    const field = store.fields.find((f) => f.id === colorBy.slice(2));
    if (!field) return statusColor;
    return (t: Task) => {
      const v = t.fields[field.id];
      const optId = Array.isArray(v) ? v[0] : v;
      const opt = field.options.find((o) => o.id === optId);
      return opt ? tagColor(opt.color).dot : statusColor(t);
    };
  }, [colorBy, store.statuses, store.tags, store.fields]);
}

/* ───────────── Linha de propriedades ───────────── */
export function CardProps({ task, fields, className, max }: { task: Task; fields: CardFieldId[]; className?: string; max?: number }) {
  const store = useTasksStore();
  const kids = useMemo(() => (fields.includes("subtasks") ? childrenMap(store.tasks) : null), [fields, store.tasks]);
  const items: ReactNode[] = [];
  for (const f of fields) {
    const node = renderField(f);
    if (node) items.push(<span key={f} className="inline-flex min-w-0 items-center">{node}</span>);
  }
  if (!items.length) return null;
  return <div className={cn("flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-ink-2", className)}>{max ? items.slice(0, max) : items}</div>;

  function renderField(f: CardFieldId): ReactNode {
    switch (f) {
      case "status": {
        const st = store.statuses.find((s) => s.id === task.statusId);
        return st ? (
          <span className="inline-flex items-center gap-1 truncate">
            <span className="size-2 shrink-0 rounded-full" style={{ backgroundColor: st.color }} />
            {st.name}
          </span>
        ) : null;
      }
      case "assignees": {
        const people = store.people.filter((p) => task.assigneeIds.includes(p.id));
        return people.length ? <AvatarGroup people={people} max={3} size="xs" /> : null;
      }
      case "start":
        return task.startAt ? <span className="inline-flex items-center gap-1"><CalendarDays size={11} />{format(new Date(task.startAt), "d MMM", { locale: ptBR })}</span> : null;
      case "due":
        return task.dueAt ? (
          <span className={cn("inline-flex items-center gap-1", isOverdue(task) && "font-semibold text-danger")}>
            <CalendarDays size={11} />
            {formatRelativeDate(new Date(task.dueAt))}
          </span>
        ) : null;
      case "priority":
        return task.priority !== "none" ? <PriorityFlag value={task.priority} /> : null;
      case "tags": {
        const tags = store.tags.filter((t) => task.tagIds.includes(t.id));
        if (!tags.length) return null;
        return (
          <span className="inline-flex min-w-0 flex-wrap gap-1">
            {tags.slice(0, 3).map((t) => <TagPill key={t.id} name={t.name} color={t.color} size="xs" />)}
            {tags.length > 3 && <span className="text-ink-3">+{tags.length - 3}</span>}
          </span>
        );
      }
      case "estimate":
        return task.estimateMinutes ? <span>{formatDuration(task.estimateMinutes)}</span> : null;
      case "created":
        return <span>Criada {format(new Date(task.createdAt), "d MMM", { locale: ptBR })}</span>;
      case "closed":
        return task.completedAt ? <span>Concluída {format(new Date(task.completedAt), "d MMM", { locale: ptBR })}</span> : null;
      case "kind":
        return task.kind === "milestone" ? <span className="font-semibold text-warning">Marco</span> : null;
      case "subtasks": {
        const [d, t] = kids ? subtaskProgress(task.id, kids) : [0, 0];
        return t > 0 ? <span className="inline-flex items-center gap-1" title="Subtarefas concluídas"><ListChecks size={11} />{d}/{t}</span> : null;
      }
      default: {
        const field = store.fields.find((x) => x.id === f.slice(2));
        if (!field) return null;
        const v = task.fields[field.id];
        if (field.type === "select" || field.type === "multiselect") {
          const ids = Array.isArray(v) ? (v as string[]) : v ? [v as string] : [];
          const opts = ids.map((id) => field.options.find((o) => o.id === id)).filter((o): o is NonNullable<typeof o> => !!o);
          return opts.length ? (
            <span className="inline-flex min-w-0 flex-wrap gap-1" title={field.name}>
              {opts.slice(0, 2).map((o) => <TagPill key={o.id} name={o.name} color={o.color} size="xs" />)}
            </span>
          ) : null;
        }
        const text = formatFieldValue(field, v, store.people);
        return text ? <span className="truncate" title={field.name}><span className="text-ink-3">{field.name}: </span>{text}</span> : null;
      }
    }
  }
}

/* ───────────── Contexto (calendário: componentes compartilhados com "Meu dia") ───────────── */
type CardDisplay = { colorOf: (t: Task) => string; render: (t: Task) => ReactNode; hasProps: boolean };
const CardDisplayContext = createContext<CardDisplay | null>(null);
/** null fora de uma lista (ex.: "Meu dia"): o cartão fica como antes. */
export const useCardDisplay = () => useContext(CardDisplayContext);

export function CardDisplayProvider({ fields, colorBy, children }: { fields: CardFieldId[]; colorBy?: ColorBy | string; children: ReactNode }) {
  const colorOf = useCardColor(colorBy);
  const value = useMemo<CardDisplay>(
    () => ({ colorOf, hasProps: fields.length > 0, render: (t) => (fields.length ? <CardProps task={t} fields={fields} className="flex-nowrap overflow-hidden" /> : null) }),
    [colorOf, fields],
  );
  return <CardDisplayContext.Provider value={value}>{children}</CardDisplayContext.Provider>;
}

/* ───────────── Painel "Cartão" (propriedades + cor) ───────────── */
export function CardSettingsButton({ view, prefs, setPrefs }: { view: Extract<ViewId, "board" | "calendar" | "timeline">; prefs: ViewPrefs; setPrefs: (p: Partial<ViewPrefs>) => void }) {
  const store = useTasksStore();
  const current = cardFieldsOf(prefs, view);
  const all: CardFieldId[] = [...COLUMN_ORDER, "subtasks", ...store.fields.map((f) => `f:${f.id}` as const)];
  const ordered = [...current.filter((c) => all.includes(c)), ...all.filter((c) => !current.includes(c))];
  const nameOf = (id: CardFieldId) => CARD_LABEL(id, isFieldColumn(id as ColumnId) ? store.fields.find((f) => f.id === id.slice(2))?.name : undefined);
  const save = (next: CardFieldId[]) => setPrefs({ cardFieldsByView: { ...(prefs.cardFieldsByView ?? {}), [view]: next } });
  const toggle = (id: CardFieldId, on: boolean) => save(on ? [...current, id] : current.filter((c) => c !== id));
  const move = (id: CardFieldId, dir: -1 | 1) => {
    const i = current.indexOf(id);
    const j = i + dir;
    if (i < 0 || j < 0 || j >= current.length) return;
    const next = [...current];
    [next[i], next[j]] = [next[j], next[i]];
    save(next);
  };
  const colorOptions = [
    { value: "status", label: "Etapa" },
    { value: "priority", label: "Prioridade" },
    { value: "tag", label: "Etiqueta (a primeira)" },
    ...store.fields.filter((f) => f.type === "select" || f.type === "multiselect").map((f) => ({ value: `f:${f.id}`, label: f.name })),
  ];

  return (
    <Popover
      placement="bottom-end"
      minWidth={280}
      trigger={
        <button
          type="button"
          aria-label="Propriedades do cartão"
          className={cn(
            "inline-flex h-8 items-center gap-1.5 rounded-ui border px-2.5 text-[13px] font-medium transition-colors",
            current.length ? "border-accent/40 bg-accent-soft text-accent" : "border-line bg-surface text-ink-2 hover:bg-surface-2 hover:text-ink",
          )}
        >
          <SlidersHorizontal size={14} />
          Cartão{current.length ? ` (${current.length})` : ""}
        </button>
      }
    >
      <div className="w-72 space-y-3 p-3">
        <div className="space-y-1.5">
          <p className="flex items-center gap-1.5 text-xs font-semibold text-ink-2"><Palette size={13} /> Cor do cartão</p>
          <Select value={prefs.colorBy ?? "status"} onChange={(v) => v && setPrefs({ colorBy: v as ColorBy })} options={colorOptions} ariaLabel="Cor do cartão" />
        </div>
        <div className="space-y-1">
          <p className="text-xs font-semibold text-ink-2">Mostrar além do título</p>
          <div className="max-h-72 space-y-0.5 overflow-auto">
            {ordered.map((id) => {
              const on = current.includes(id);
              return (
                <div key={id} className="group flex items-center gap-2 rounded-md px-1.5 py-1 hover:bg-surface-2">
                  <Checkbox checked={on} onChange={(c) => toggle(id, c)} label={nameOf(id)} className="min-w-0 flex-1" />
                  {on && (
                    <span className="flex opacity-0 group-hover:opacity-100">
                      <button type="button" aria-label={`Subir ${nameOf(id)}`} onClick={() => move(id, -1)} className="grid size-5 place-items-center rounded text-ink-3 hover:bg-surface-3"><ArrowUp size={12} /></button>
                      <button type="button" aria-label={`Descer ${nameOf(id)}`} onClick={() => move(id, 1)} className="grid size-5 place-items-center rounded text-ink-3 hover:bg-surface-3"><ArrowDown size={12} /></button>
                    </span>
                  )}
                </div>
              );
            })}
          </div>
        </div>
        {current.length > 0 && (
          <button type="button" onClick={() => save(DEFAULT_CARD_FIELDS[view])} className="text-xs font-medium text-ink-3 hover:text-accent">
            Voltar ao padrão
          </button>
        )}
      </div>
    </Popover>
  );
}
