import { Suspense } from "react";
import { AsyncRender } from "../../shims/async-render";
import { canEdit, canManage } from "../../lib/roles";
import { requireWorkspace } from "../../lib/workspace";
import { Skeleton } from "../../ux-repositorio/display";
import { RoutinesView } from "./routines-view";

type Props = { params: Promise<{ workspaceId: string }> };

async function Content({ params }: Props) {
  const { workspaceId } = await params;
  const ws = await requireWorkspace(workspaceId);
  return <RoutinesView workspaceId={workspaceId} canEdit={canEdit(ws.role)} canManage={canManage(ws.role)} />;
}

export default function RoutinesPage({ params }: Props) {
  return (
    <Suspense
      fallback={
        <div className="mx-auto max-w-6xl space-y-3 px-8 py-8">
          <Skeleton className="h-8 w-48" />
          <Skeleton className="h-14 w-full" />
          <Skeleton className="h-14 w-full" />
        </div>
      }
    >
      <AsyncRender id="routes/routines/page.tsx" load={() => Content({ params })} />
    </Suspense>
  );
}
