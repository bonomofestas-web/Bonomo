import { AsyncRender } from "../shims/async-render";
import { Suspense } from "react";
import { HomeDashboard } from "../components/home/home-dashboard";
import { requireUser } from "../lib/auth";
import { getHomeStats } from "../lib/home-stats";
import { requireWorkspace } from "../lib/workspace";
import { Skeleton } from "../ux-repositorio/display";

export const metadata = { title: "Início · OpenTask" };
type Props = { params: Promise<{ workspaceId: string }> };

async function Content({ params }: Props) {
  const { workspaceId } = await params;
  const [user, ws] = await Promise.all([requireUser(), requireWorkspace(workspaceId)]);
  const stats = await getHomeStats(workspaceId);
  return <HomeDashboard workspaceId={workspaceId} workspaceName={ws.name} userName={user.name} stats={stats} />;
}

export default function WorkspaceHome({ params }: Props) {
  return (
    <Suspense
      fallback={
        <div className="mx-auto max-w-6xl space-y-4 px-8 py-8">
          <Skeleton className="h-8 w-56" />
          <div className="grid gap-4 sm:grid-cols-4">
            {Array.from({ length: 4 }, (_, i) => (
              <Skeleton key={i} className="h-28" />
            ))}
          </div>
          <Skeleton className="h-40 w-full" />
        </div>
      }
    >
      <AsyncRender id="routes/home-page.tsx" load={() => Content({ params })} />
    </Suspense>
  );
}
