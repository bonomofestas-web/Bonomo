import { Plus, X } from "lucide-react";
import Link from "../../shims/next-link";
import { useRef, useState } from "react";
import { searchLinkTargetsAction } from "../../routes/list/links-actions";
import type { FieldDef, LinkedTask, Task } from "../../lib/tasks-logic";
import { cn } from "../../ux-repositorio/cn";
import { Input } from "../../ux-repositorio/input";
import { Popover } from "../../ux-repositorio/popover";
import { useTasksStore } from "../views/tasks-store";

/** Chip de uma tarefa ligada: lista, etapa e link para abri-la na lista dela. */
export function LinkedChip({ item, workspaceId, onRemove }: { item: LinkedTask; workspaceId: string; onRemove?: () => void }) {
  return (
    <span data-testid="linked-task" className="inline-flex max-w-full items-center gap-1.5 rounded-lg border border-line bg-surface-2 py-0.5 pr-1 pl-2 text-sm">
      <span className="size-2 shrink-0 rounded-full" style={{ backgroundColor: item.statusColor }} title={item.statusName} />
      <Link href={`/w/${workspaceId}/l/${item.listId}?task=${item.id}`} className={cn("min-w-0 truncate hover:text-accent", item.done && "text-ink-3 line-through")} title={`${item.title} — ${item.listName}`}>
        {item.title}
      </Link>
      {item.parentTitle && <span className="max-w-32 shrink truncate text-[11px] text-ink-3" title={`Subtarefa de ${item.parentTitle}`}>Subtarefa de {item.parentTitle}</span>}
      <span className="shrink-0 rounded bg-surface-3 px-1 text-[11px] text-ink-2">{item.listName}</span>
      {onRemove && (
        <button type="button" aria-label={`Remover vínculo com ${item.title}`} onClick={onRemove} className="grid size-5 shrink-0 place-items-center rounded text-ink-3 hover:bg-surface-3 hover:text-ink">
          <X size={12} />
        </button>
      )}
    </span>
  );
}

/** Editor de um campo de vínculo (tarefas de outras listas do mesmo Espaço). */
export function RelationField({ field, task, editable }: { field: FieldDef; task: Task; editable: boolean }) {
  const store = useTasksStore();
  const ids = task.links?.[field.id] ?? [];
  const items = ids.map((i) => store.linkInfo[i]).filter((x): x is LinkedTask => !!x);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<LinkedTask[]>([]);
  const [loading, setLoading] = useState(false);
  const seq = useRef(0);

  async function search(q: string) {
    const mine = ++seq.current;
    setLoading(true);
    const r = await searchLinkTargetsAction(store.workspaceId, field.id, task.id, q);
    if (mine !== seq.current) return;
    setLoading(false);
    setResults(r.ok ? r.items : []);
  }

  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {items.map((it) => (
        <LinkedChip
          key={it.id}
          item={it}
          workspaceId={store.workspaceId}
          onRemove={editable ? () => store.setLinks(task.id, field.id, items.filter((x) => x.id !== it.id)) : undefined}
        />
      ))}
      {editable && (
        <Popover
          minWidth={320}
          onOpenChange={(o) => {
            if (o) {
              setQuery("");
              void search("");
            }
          }}
          trigger={
            <button type="button" aria-label={`Vincular tarefa em ${field.name}`} className="inline-flex h-7 items-center gap-1 rounded-lg border border-dashed border-line-strong px-2 text-sm text-ink-3 hover:border-accent hover:text-accent">
              <Plus size={13} /> Vincular
            </button>
          }
        >
          {({ close }) => (
            <div className="w-80 space-y-2 p-2">
              <Input
                autoFocus
                size="sm"
                aria-label="Buscar tarefa para vincular"
                placeholder="Buscar tarefa…"
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  void search(e.target.value);
                }}
              />
              <ul className="max-h-64 space-y-0.5 overflow-auto" role="listbox" aria-label="Tarefas para vincular">
                {loading && <li className="px-2 py-1 text-xs text-ink-3">Buscando…</li>}
                {!loading && results.length === 0 && <li className="px-2 py-1 text-xs text-ink-3">Nenhuma tarefa encontrada neste Espaço.</li>}
                {results
                  .filter((r) => !ids.includes(r.id))
                  .map((r) => (
                    <li key={r.id}>
                      <button
                        type="button"
                        role="option"
                        aria-selected={false}
                        onClick={() => {
                          store.setLinks(task.id, field.id, [...items, r]);
                          close();
                        }}
                        className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-surface-2"
                      >
                        <span className="size-2 shrink-0 rounded-full" style={{ backgroundColor: r.statusColor }} />
                        <span className="min-w-0 flex-1 truncate">
                          {r.title}
                          {r.parentTitle && <span className="ml-1.5 text-xs text-ink-3">subtarefa de {r.parentTitle}</span>}
                        </span>
                        <span className="shrink-0 text-xs text-ink-3">{r.listName}</span>
                      </button>
                    </li>
                  ))}
              </ul>
            </div>
          )}
        </Popover>
      )}
    </div>
  );
}