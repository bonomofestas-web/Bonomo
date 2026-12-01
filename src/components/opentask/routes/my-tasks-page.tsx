import { AsyncRender } from "../shims/async-render";
import { Suspense } from "react";
import { MyTasksPage } from "../components/my/my-tasks-page";
import { MyTasksProvider } from "../components/my/my-tasks-store";
import { requireUser } from "../lib/auth";
import { getMyTasks } from "../lib/my-tasks";
import { requireWorkspace } from "../lib/workspace";
import { Skeleton } from "../ux-repositorio/display";

export const metadata = { title: "Minhas tarefas · Projetos" };
type Props = { params: Promise<{ workspaceId: string }> };

async function Content({ params }: Props) {
  const { workspaceId } = await params;
  const [user] = await Promise.all([requireUser(), requireWorkspace(workspaceId)]);
  const data = await getMyTasks(workspaceId, user.id);
  return (
    <MyTasksProvider workspaceId={workspaceId} data={data}>
      <MyTasksPage workspaceId={workspaceId} />
    </MyTasksProvider>
  );
}

export default function MyTasksRoute({ params }: Props) {
  return (
    <Suspense
      fallback={
        <div className="space-y-3 px-6 py-5">
          <Skeleton className="h-6 w-44" />
          <Skeleton className="h-9 w-full" />
          <Skeleton className="h-9 w-full" />
          <Skeleton className="h-9 w-full" />
        </div>
      }
    >
      <AsyncRender id="routes/my-tasks-page.tsx" load={() => Content({ params })} />
    </Suspense>
  );
}
