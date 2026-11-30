import { z } from "zod";
import { createClient } from "../shims/supabase-server";

export type SearchHit = { id: string; title: string; listId: string; listName: string; spaceName: string; done: boolean };

/** Busca tarefas do workspace pelo título (respeita as regras de acesso). */
export async function searchTasksAction(ws: string, query: string): Promise<SearchHit[]> {
  const p = z.object({ ws: z.guid(), q: z.string().trim().min(2).max(80) }).safeParse({ ws, q: query });
  if (!p.success) return [];
  const like = p.data.q.replace(/[\\%_]/g, (c) => `\\${c}`);

  const supabase = await createClient();
  const { data } = await supabase
    .from("ot_tasks")
    .select("id, title, list_id, completed_at, lists:ot_lists!inner(name, archived_at, spaces:ot_spaces!inner(name))")
    .eq("workspace_id", ws)
    .is("lists.archived_at", null)
    .ilike("title", `%${like}%`)
    .order("updated_at", { ascending: false })
    .limit(8);

  return (data ?? []).map((t) => {
    const list = (Array.isArray(t.lists) ? t.lists[0] : t.lists) as { name: string; spaces: { name: string } | { name: string }[] };
    const space = Array.isArray(list.spaces) ? list.spaces[0] : list.spaces;
    return { id: t.id as string, title: t.title as string, listId: t.list_id as string, listName: list.name, spaceName: space.name, done: !!t.completed_at };
  });
}

export type StructureHit = { kind: "space" | "folder" | "list"; id: string; name: string; context: string };

/** F5: busca espaços, pastas e listas pelo nome (RLS: só as unidades do usuário). */
export async function searchStructureAction(ws: string, query: string): Promise<StructureHit[]> {
  const p = z.object({ ws: z.guid(), q: z.string().trim().min(2).max(80) }).safeParse({ ws, q: query });
  if (!p.success) return [];
  const like = `%${p.data.q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
  const supabase = await createClient();
  const one = <T,>(v: T | T[] | null | undefined): T | null => (Array.isArray(v) ? (v[0] ?? null) : (v ?? null));
  const [spaces, folders, lists] = await Promise.all([
    supabase.from("ot_spaces").select("id, name").eq("workspace_id", ws).is("archived_at", null).ilike("name", like).limit(5),
    supabase.from("ot_folders").select("id, name, spaces:ot_spaces(name)").eq("workspace_id", ws).is("archived_at", null).ilike("name", like).limit(5),
    supabase.from("ot_lists").select("id, name, spaces:ot_spaces(name), folders:ot_folders(name)").eq("workspace_id", ws).is("archived_at", null).ilike("name", like).limit(5),
  ]);
  return [
    ...(lists.data ?? []).map((l) => {
      const sp = one(l.spaces as { name: string } | { name: string }[] | null);
      const fo = one(l.folders as { name: string } | { name: string }[] | null);
      return { kind: "list" as const, id: l.id as string, name: l.name as string, context: [sp?.name, fo?.name].filter(Boolean).join(" / ") };
    }),
    ...(folders.data ?? []).map((f) => ({ kind: "folder" as const, id: f.id as string, name: f.name as string, context: one(f.spaces as { name: string } | { name: string }[] | null)?.name ?? "" })),
    ...(spaces.data ?? []).map((s) => ({ kind: "space" as const, id: s.id as string, name: s.name as string, context: "Espaço" })),
  ];
}
