import { AsyncRender } from "../shims/async-render";
import { Suspense, type ReactNode } from "react";
import { AppShell, ShellSkeleton } from "../components/shell/app-shell";
import { CommandHost } from "../components/shell/command-host";
import { SpacesTree } from "../components/shell/spaces-tree";
import { requireUser } from "../lib/auth";
import { getTree } from "../lib/tree";
import { getMyWorkspaces, requireWorkspace } from "../lib/workspace";

type Props = { children: ReactNode; params: Promise<{ workspaceId: string }> };

async function Shell({ children, params }: Props) {
  const { workspaceId } = await params;
  const user = await requireUser();
  const workspace = await requireWorkspace(workspaceId);
  const [workspaces, tree] = await Promise.all([getMyWorkspaces(), getTree(workspaceId)]);

  return (
    <AppShell
      workspace={workspace}
      workspaces={workspaces}
      user={user}
      spaces={<SpacesTree workspaceId={workspaceId} role={workspace.role} tree={tree} />}
      overlay={<CommandHost workspaceId={workspaceId} role={workspace.role} tree={tree} />}
    >
      {children}
    </AppShell>
  );
}

export default function WorkspaceLayout({ children, params }: Props) {
  return (
    <Suspense fallback={<ShellSkeleton />}>
      <AsyncRender id="layout" scope="workspace" load={() => Shell({ params, children })} />
    </Suspense>
  );
}
