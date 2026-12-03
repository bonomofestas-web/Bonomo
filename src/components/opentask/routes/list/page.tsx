import { UnitBadge } from "../../components/unit-badge";
import { AsyncRender } from "../../shims/async-render";
import { notFound } from "../../shims/next-navigation";
import { Suspense } from "react";
import { ListWorkspace } from "../../components/views/list-workspace";
import { requireUser } from "../../lib/auth";
import { formatPeriod } from "../../lib/period";
import { getListData, getStorageProvider } from "../../lib/tasks";
import { getTree } from "../../lib/tree";
import { getListViews } from "../../lib/views-data";
import { breadcrumbOf, KIND_LABEL } from "../../lib/tree-utils";
import { requireWorkspace } from "../../lib/workspace";
import { Badge, Skeleton } from "../../ux-repositorio/display";

type Props = { params: Promise<{ workspaceId: string; listId: string }> };

async function Content({ params }: Props) {
  const { workspaceId, listId } = await params;
  const [ws, user] = await Promise.all([requireWorkspace(workspaceId), requireUser()]);
  const treeP = getTree(workspaceId);
  const [tree, data, storageProvider, views] = await Promise.all([treeP, getListData(workspaceId, listId, treeP), getStorageProvider(workspaceId, listId), getListViews(listId)]);
  const crumb = breadcrumbOf(tree, listId);
  if (!crumb || !data) notFound();
  const { list, space, folder } = crumb;
  const period = formatPeriod(list.kind, list.startsOn, list.endsOn);

  return (
    <div className="flex h-full flex-col">
      {/* F5: cabeçalho numa linha só (caminho + nome), para sobrar espaço para as tarefas */}
      <header className="flex min-w-0 items-center gap-3 border-b border-line bg-surface px-6 py-2.5">
        <UnitBadge spaceId={list.spaceId} />
        <p className="min-w-0 truncate text-xs text-ink-3">{[space?.name, folder?.name].filter(Boolean).join(" / ")}{(space?.name || folder?.name) ? " /" : ""}</p>
        <h1 className="min-w-0 truncate text-[1.05rem] font-extrabold tracking-[-0.02em]">{list.name}</h1>
        {list.kind !== "normal" && <Badge tone="accent">{KIND_LABEL[list.kind]}</Badge>}
        {period && <span className="shrink-0 text-sm text-ink-3">{period}</span>}
      </header>
      <ListWorkspace workspaceId={workspaceId} data={data} role={ws.role} currentUserId={user.id} storageProvider={storageProvider} views={views} />
    </div>
  );
}

export default function ListPage({ params }: Props) {
  return (
    <Suspense
      fallback={
        <div className="space-y-3 px-6 py-5">
          <Skeleton className="h-4 w-32" />
          <Skeleton className="h-7 w-72" />
          <Skeleton className="mt-6 h-9 w-full" />
          <Skeleton className="h-9 w-full" />
          <Skeleton className="h-9 w-full" />
        </div>
      }
    >
      <AsyncRender id="routes/list/page.tsx" load={() => Content({ params })} />
    </Suspense>
  );
}
