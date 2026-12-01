import { AsyncRender } from "../shims/async-render";
import { notFound } from "../shims/next-navigation";
import { Suspense } from "react";
import { FolderView } from "../components/folder/folder-view";
import { canEdit } from "../lib/roles";
import { getFolderData } from "../lib/scope";
import { getTree } from "../lib/tree";
import { requireWorkspace } from "../lib/workspace";
import { Skeleton } from "../ux-repositorio/display";

export const metadata = { title: "Pasta · Projetos" };
type Props = { params: Promise<{ workspaceId: string; folderId: string }> };

async function Content({ params }: Props) {
  const { workspaceId, folderId } = await params;
  const ws = await requireWorkspace(workspaceId);
  const tree = await getTree(workspaceId);
  const folder = tree.folders.find((f) => f.id === folderId);
  if (!folder) notFound();
  const space = tree.spaces.find((s) => s.id === folder.spaceId);
  const data = await getFolderData(workspaceId, folderId);
  return (
    <FolderView
      workspaceId={workspaceId}
      folder={{ id: folder.id, name: folder.name, spaceName: space?.name ?? "", icon: folder.icon, color: folder.color }}
      data={data}
      editable={canEdit(ws.role)}
    />
  );
}

export default function FolderPage({ params }: Props) {
  return (
    <Suspense
      fallback={
        <div className="space-y-3 px-6 py-8">
          <Skeleton className="h-9 w-64" />
          <Skeleton className="h-12 w-full" />
          <Skeleton className="h-12 w-full" />
        </div>
      }
    >
      <AsyncRender id="routes/folder-page.tsx" load={() => Content({ params })} />
    </Suspense>
  );
}