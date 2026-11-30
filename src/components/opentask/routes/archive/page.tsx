import { AsyncRender } from "../../shims/async-render";
import { Suspense } from "react";
import { canManage } from "../../lib/roles";
import { getArchived } from "../../lib/tree";
import { requireWorkspace } from "../../lib/workspace";
import { Skeleton } from "../../ux-repositorio/display";
import { ArchiveView } from "./archive-view";

export const metadata = { title: "Arquivados · OpenTask" };
type Props = { params: Promise<{ workspaceId: string }> };

async function Content({ params }: Props) {
  const { workspaceId } = await params;
  const ws = await requireWorkspace(workspaceId);
  const items = await getArchived(workspaceId);
  return <ArchiveView workspaceId={workspaceId} items={items} canDelete={canManage(ws.role)} />;
}

export default function ArchivePage({ params }: Props) {
  return (
    <Suspense
      fallback={
        <div className="mx-auto max-w-3xl space-y-3 px-8 py-10">
          <Skeleton className="h-8 w-48" />
          <Skeleton className="h-14 w-full" />
          <Skeleton className="h-14 w-full" />
        </div>
      }
    >
      <AsyncRender id="routes/archive/page.tsx" load={() => Content({ params })} />
    </Suspense>
  );
}
