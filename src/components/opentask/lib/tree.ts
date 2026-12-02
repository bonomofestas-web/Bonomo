import { cache } from "react";
import { createClient } from "../shims/supabase-server";
import type { ListKind, Tree } from "./tree-utils";

export type ArchivedItem = { node: "space" | "folder" | "list" | "task"; id: string; name: string; parent: string; archivedAt: string };

/** Itens arquivados do workspace (espaços, pastas e listas), mais recentes primeiro. */
export async function getArchived(workspaceId: string): Promise<ArchivedItem[]> {
  const supabase = await createClient();
  const [spaces, folders, lists, tasks] = await Promise.all([
    supabase.from("ot_spaces").select("id, name, archived_at").eq("workspace_id", workspaceId).not("archived_at", "is", null),
    supabase.from("ot_folders").select("id, name, archived_at, spaces:ot_spaces(name)").eq("workspace_id", workspaceId).not("archived_at", "is", null),
    supabase.from("ot_lists").select("id, name, archived_at, spaces:ot_spaces(name), folders:ot_folders(name)").eq("workspace_id", workspaceId).not("archived_at", "is", null),
    supabase.rpc("ot_list_archived_tasks", { p_ws: workspaceId }),
  ]);
  const one = <T,>(v: T | T[] | null | undefined): T | null => (Array.isArray(v) ? (v[0] ?? null) : (v ?? null));
  const out: ArchivedItem[] = [
    ...(spaces.data ?? []).map((s) => ({ node: "space" as const, id: s.id as string, name: s.name as string, parent: "Espaço", archivedAt: s.archived_at as string })),
    ...(folders.data ?? []).map((f) => ({ node: "folder" as const, id: f.id as string, name: f.name as string, parent: `Pasta em ${one(f.spaces as { name: string } | { name: string }[])?.name ?? "—"}`, archivedAt: f.archived_at as string })),
    ...(lists.data ?? []).map((l) => {
      const sp = one(l.spaces as { name: string } | { name: string }[])?.name ?? "—";
      const fo = one(l.folders as { name: string } | { name: string }[])?.name;
      return { node: "list" as const, id: l.id as string, name: l.name as string, parent: `Lista em ${fo ? `${sp} / ${fo}` : sp}`, archivedAt: l.archived_at as string };
    }),
  ];
  for (const t of (tasks.data ?? []) as Array<{ id: string; title: string; list_name: string; space_name: string; parent_id: string | null; archived_at: string }>) {
    out.push({ node: "task", id: t.id, name: t.title, parent: `${t.parent_id ? "Subtarefa" : "Tarefa"} em ${t.space_name} / ${t.list_name}`, archivedAt: t.archived_at });
  }
  return out.sort((a, b) => b.archivedAt.localeCompare(a.archivedAt));
}

/** Árvore completa (sem itens arquivados) de um workspace. Uma consulta por requisição. */
export const getTree = cache(async (workspaceId: string): Promise<Tree> => {
  const supabase = await createClient();
  const [spaces, folders, lists] = await Promise.all([
    supabase.from("ot_spaces").select("id, name, color, icon, position, venue_id").eq("workspace_id", workspaceId).is("archived_at", null).order("position"),
    supabase.from("ot_folders").select("id, space_id, name, color, icon, position").eq("workspace_id", workspaceId).is("archived_at", null).order("position"),
    supabase
      .from("ot_lists")
      .select("id, space_id, folder_id, name, kind, starts_on, ends_on, color, icon, position")
      .eq("workspace_id", workspaceId)
      .is("archived_at", null)
      .order("position"),
  ]);
  // F5: falha na consulta vira erro (com "Tentar de novo") em vez de menu lateral vazio
  for (const r of [spaces, folders, lists]) if (r.error) throw new Error(`Falha ao carregar a estrutura: ${r.error.message}`);

  return {
    spaces: (spaces.data ?? []).map((s) => ({ id: s.id as string, name: s.name as string, color: s.color as string, icon: (s.icon as string | null) ?? null, position: s.position as number, venueId: (s.venue_id as string | null) ?? null })),
    folders: (folders.data ?? []).map((f) => ({ id: f.id as string, spaceId: f.space_id as string, name: f.name as string, color: (f.color as string | null) ?? null, icon: (f.icon as string | null) ?? null, position: f.position as number })),
    lists: (lists.data ?? []).map((l) => ({
      id: l.id as string,
      spaceId: l.space_id as string,
      folderId: (l.folder_id as string | null) ?? null,
      name: l.name as string,
      kind: l.kind as ListKind,
      startsOn: (l.starts_on as string | null) ?? null,
      endsOn: (l.ends_on as string | null) ?? null,
      color: (l.color as string | null) ?? null,
      icon: (l.icon as string | null) ?? null,
      position: l.position as number,
    })),
  };
});
