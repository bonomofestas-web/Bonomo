import { AsyncRender } from "../shims/async-render";
import { FolderClosed } from "lucide-react";
import Link from "../shims/next-link";
import { notFound } from "../shims/next-navigation";
import { Suspense } from "react";
import { formatPeriod } from "../lib/period";
import { getSpaceStats, type ListStat } from "../lib/scope";
import { getWorkspacePeople } from "../lib/tasks";
import { getTree } from "../lib/tree";
import { byPosition, KIND_LABEL } from "../lib/tree-utils";
import { requireWorkspace } from "../lib/workspace";
import { Avatar, Badge, EmptyState, Skeleton } from "../ux-repositorio/display";
import { tagColor } from "../ux-repositorio/tag-colors";

type Props = { params: Promise<{ workspaceId: string; spaceId: string }> };

const ZERO = (listId: string): ListStat => ({ listId, todo: 0, doing: 0, done: 0, overdue: 0 });
const sum = (a: ListStat, b: ListStat): ListStat => ({ listId: a.listId, todo: a.todo + b.todo, doing: a.doing + b.doing, done: a.done + b.done, overdue: a.overdue + b.overdue });

/** Barra empilhada: não iniciado (cinza), em andamento (azul), concluído (verde). */
function StackBar({ s }: { s: ListStat }) {
  const total = s.todo + s.doing + s.done;
  if (total === 0) return <div className="h-2 rounded-full bg-surface-3" aria-hidden />;
  const w = (n: number) => `${(n / total) * 100}%`;
  return (
    <div className="flex h-2 overflow-hidden rounded-full bg-surface-3" role="img" aria-label={`${s.todo} não iniciadas, ${s.doing} em andamento, ${s.done} concluídas`}>
      <span style={{ width: w(s.todo) }} className="bg-ink-3/40" />
      <span style={{ width: w(s.doing) }} className="bg-accent" />
      <span style={{ width: w(s.done) }} className="bg-success" />
    </div>
  );
}

function Numbers({ s }: { s: ListStat }) {
  return (
    <p className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-ink-2">
      <span>
        Não iniciado <b className="text-ink">{s.todo}</b>
      </span>
      <span>
        Em andamento <b className="text-ink">{s.doing}</b>
      </span>
      <span>
        Concluído <b className="text-ink">{s.done}</b>
      </span>
      {s.overdue > 0 && <span className="font-medium text-danger">{s.overdue} atrasada{s.overdue > 1 ? "s" : ""}</span>}
    </p>
  );
}

async function Content({ params }: Props) {
  const { workspaceId, spaceId } = await params;
  await requireWorkspace(workspaceId);
  const tree = await getTree(workspaceId);
  const space = tree.spaces.find((s) => s.id === spaceId);
  if (!space) notFound();

  const [{ stats, workload }, people] = await Promise.all([getSpaceStats(spaceId), getWorkspacePeople(workspaceId)]);
  const folders = byPosition(tree.folders.filter((f) => f.spaceId === spaceId));
  const rootLists = byPosition(tree.lists.filter((l) => l.spaceId === spaceId && !l.folderId));
  const statOf = (id: string) => stats.get(id) ?? ZERO(id);
  const spaceTotal = tree.lists.filter((l) => l.spaceId === spaceId).reduce((acc, l) => sum(acc, statOf(l.id)), ZERO(spaceId));
  const dot = tagColor(space.color).dot;
  const maxLoad = Math.max(1, ...workload.map((w) => w.open));

  const listLink = (l: (typeof rootLists)[number]) => (
    <Link
      key={l.id}
      href={`/w/${workspaceId}/l/${l.id}`}
      className="block space-y-2 rounded-lg border border-line bg-surface px-3 py-2.5 hover:border-line-strong hover:shadow-card"
    >
      <span className="flex items-center justify-between gap-3 text-sm">
        <span className="truncate font-medium">{l.name}</span>
        <span className="flex shrink-0 items-center gap-2">
          {formatPeriod(l.kind, l.startsOn, l.endsOn) && <span className="text-xs text-ink-3">{formatPeriod(l.kind, l.startsOn, l.endsOn)}</span>}
          {l.kind !== "normal" && <Badge tone="accent">{KIND_LABEL[l.kind]}</Badge>}
        </span>
      </span>
      <StackBar s={statOf(l.id)} />
      <Numbers s={statOf(l.id)} />
    </Link>
  );

  const nothing = folders.length === 0 && rootLists.length === 0;

  return (
    <div className="mx-auto max-w-5xl space-y-8 px-8 py-10">
      <header className="flex flex-wrap items-center gap-4">
        <span className="grid size-10 place-items-center rounded-xl text-lg font-bold text-white" style={{ backgroundColor: dot }}>
          {space.name.charAt(0).toUpperCase()}
        </span>
        <div>
          <p className="text-xs text-ink-3">Visão geral do espaço</p>
          <h1 className="text-[1.3rem] font-extrabold tracking-[-0.02em]" data-testid="space-title">
            {space.name}
          </h1>
        </div>
      </header>

      {nothing ? (
        <EmptyState title="Este espaço está vazio" description="Use o botão + ao lado do espaço, na barra lateral, para criar uma lista ou uma pasta." />
      ) : (
        <>
          <section aria-label="Totais do espaço" className="grid grid-cols-2 gap-3 md:grid-cols-4">
            {[
              { id: "todo", label: "Não iniciado", n: spaceTotal.todo },
              { id: "doing", label: "Em andamento", n: spaceTotal.doing },
              { id: "done", label: "Concluído", n: spaceTotal.done },
              { id: "overdue", label: "Atrasadas", n: spaceTotal.overdue },
            ].map((k) => (
              <div key={k.id} className="rounded-xl border border-line bg-surface p-4">
                <p className="text-xs text-ink-3">{k.label}</p>
                <p className={`mt-1 text-3xl font-semibold tabular-nums ${k.id === "overdue" && k.n > 0 ? "text-danger" : ""}`} data-testid={`space-kpi-${k.id}`}>
                  {k.n}
                </p>
              </div>
            ))}
          </section>

          {folders.map((f) => {
            const lists = byPosition(tree.lists.filter((l) => l.folderId === f.id));
            const total = lists.reduce((acc, l) => sum(acc, statOf(l.id)), ZERO(f.id));
            return (
              <section key={f.id} className="space-y-3" data-testid="space-folder">
                <Link href={`/w/${workspaceId}/f/${f.id}`} className="block space-y-2 rounded-xl border border-line bg-surface p-4 hover:border-line-strong hover:shadow-card">
                  <span className="flex items-center gap-2 text-base font-semibold">
                    <FolderClosed size={16} className="text-ink-3" /> {f.name}
                    <span className="text-xs font-normal text-ink-3">· ver todas as tarefas da pasta</span>
                  </span>
                  <StackBar s={total} />
                  <Numbers s={total} />
                </Link>
                <div className="grid gap-2 pl-4 md:grid-cols-2">
                  {lists.map(listLink)}
                  {lists.length === 0 && <p className="text-sm text-ink-3">Pasta vazia.</p>}
                </div>
              </section>
            );
          })}

          {rootLists.length > 0 && (
            <section className="space-y-3">
              <h2 className="text-[11px] font-extrabold tracking-[0.06em] text-ink-3 uppercase">Listas do espaço</h2>
              <div className="grid gap-2 md:grid-cols-2">{rootLists.map(listLink)}</div>
            </section>
          )}

          {workload.length > 0 && (
            <section aria-label="Carga por pessoa" className="space-y-3">
              <h2 className="text-[11px] font-extrabold tracking-[0.06em] text-ink-3 uppercase">Carga por pessoa (tarefas abertas)</h2>
              <div className="divide-y divide-line rounded-xl border border-line bg-surface">
                {[...workload]
                  .sort((a, b) => b.open - a.open)
                  .map((w) => {
                    const p = people.find((x) => x.id === w.userId);
                    return (
                      <div key={w.userId} className="flex items-center gap-3 px-4 py-2.5" data-testid="space-workload">
                        <Avatar name={p?.name ?? "?"} src={p?.avatarUrl ?? null} size="sm" />
                        <span className="w-44 truncate text-sm">{p?.name ?? "Pessoa removida"}</span>
                        <div className="h-2 flex-1 overflow-hidden rounded-full bg-surface-3">
                          <div className="h-full rounded-full bg-accent" style={{ width: `${(w.open / maxLoad) * 100}%` }} />
                        </div>
                        <span className="w-24 text-right text-xs text-ink-2">
                          {w.open} {w.open === 1 ? "aberta" : "abertas"}
                          {w.overdue > 0 && <span className="text-danger"> · {w.overdue} atras.</span>}
                        </span>
                      </div>
                    );
                  })}
              </div>
            </section>
          )}
        </>
      )}
    </div>
  );
}

export default function SpacePage({ params }: Props) {
  return (
    <Suspense
      fallback={
        <div className="mx-auto max-w-5xl space-y-3 px-8 py-10">
          <Skeleton className="h-10 w-56" />
          <Skeleton className="h-24 w-full" />
          <Skeleton className="h-24 w-full" />
        </div>
      }
    >
      <AsyncRender id="routes/space-page.tsx" load={() => Content({ params })} />
    </Suspense>
  );
}
