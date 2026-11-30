import { revalidatePath } from "../shims/next-cache";
import { z } from "zod";
import { createClient } from "../shims/supabase-server";

type Result<T = object> = ({ ok: true } & T) | { ok: false; error: string };
type Node = "space" | "folder" | "list";

const TABLE = { space: "ot_spaces", folder: "ot_folders", list: "ot_lists" } as const;
// F5: z.guid aceita qualquer UUID no formato 8-4-4-4-12 (z.uuid do zod 4 recusa ids legados/de teste)
const id = z.guid();
const name = z.string().trim().min(1, "Dê um nome.").max(80, "O nome pode ter no máximo 80 caracteres.");
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable();
const kind = z.enum(["normal", "perpetua", "sazonal"]);
const nodeSchema = z.enum(["space", "folder", "list"]);

const fail = (error: string) => ({ ok: false as const, error });
const refresh = (ws: string) => revalidatePath(`/w/${ws}`, "layout");

async function nextPosition(table: "spaces" | "folders" | "lists", filter: Record<string, string | null>, ws: string) {
  const supabase = await createClient();
  let q = supabase.from(`ot_${table}`).select("position").eq("workspace_id", ws).order("position", { ascending: false }).limit(1);
  for (const [k, v] of Object.entries(filter)) q = v === null ? q.is(k, null) : q.eq(k, v);
  const { data } = await q;
  return ((data?.[0]?.position as number | undefined) ?? 0) + 1000;
}

export async function createSpaceAction(ws: string, input: { name: string; color: string; venueId: string }): Promise<Result<{ id: string }>> {
  const p = z.object({ ws: id, name, color: z.string().min(1).max(20), venueId: z.guid("Escolha a unidade.") }).safeParse({ ws, ...input });
  if (!p.success) return fail(p.error.issues[0].message);
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("ot_spaces")
    .insert({ workspace_id: ws, venue_id: p.data.venueId, name: p.data.name, color: p.data.color, position: await nextPosition("spaces", {}, ws) })
    .select("id")
    .single();
  if (error || !data) return fail("Não foi possível criar o espaço.");
  refresh(ws);
  return { ok: true, id: data.id as string };
}

export async function createFolderAction(ws: string, input: { spaceId: string; name: string }): Promise<Result<{ id: string }>> {
  const p = z.object({ ws: id, spaceId: id, name }).safeParse({ ws, ...input });
  if (!p.success) return fail(p.error.issues[0].message);
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("ot_folders")
    .insert({ space_id: p.data.spaceId, name: p.data.name, position: await nextPosition("folders", { space_id: p.data.spaceId }, ws) })
    .select("id")
    .single();
  if (error || !data) return fail("Não foi possível criar a pasta.");
  refresh(ws);
  return { ok: true, id: data.id as string };
}

const listInput = z.object({
  name,
  kind,
  startsOn: date,
  endsOn: date,
});

function checkPeriod(v: { kind: string; startsOn: string | null; endsOn: string | null }) {
  if (v.startsOn && v.endsOn && v.endsOn < v.startsOn) return "A data final precisa ser depois da inicial.";
  return null;
}

export async function createListAction(
  ws: string,
  input: { spaceId: string; folderId: string | null; name: string; kind: string; startsOn: string | null; endsOn: string | null },
): Promise<Result<{ id: string }>> {
  const p = listInput.extend({ ws: id, spaceId: id, folderId: id.nullable() }).safeParse({ ws, ...input });
  if (!p.success) return fail(p.error.issues[0].message);
  const bad = checkPeriod(p.data);
  if (bad) return fail(bad);

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("ot_lists")
    .insert({
      space_id: p.data.spaceId,
      folder_id: p.data.folderId,
      name: p.data.name,
      kind: p.data.kind,
      starts_on: p.data.kind === "normal" ? null : p.data.startsOn,
      ends_on: p.data.kind === "sazonal" ? p.data.endsOn : null,
      position: await nextPosition("lists", { space_id: p.data.spaceId, folder_id: p.data.folderId }, ws),
    })
    .select("id")
    .single();
  if (error || !data) return fail("Não foi possível criar a lista.");
  refresh(ws);
  return { ok: true, id: data.id as string };
}

export async function updateListAction(
  ws: string,
  listId: string,
  input: { name: string; kind: string; startsOn: string | null; endsOn: string | null },
): Promise<Result> {
  const p = listInput.extend({ ws: id, listId: id }).safeParse({ ws, listId, ...input });
  if (!p.success) return fail(p.error.issues[0].message);
  const bad = checkPeriod(p.data);
  if (bad) return fail(bad);
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("ot_lists")
    .update({
      name: p.data.name,
      kind: p.data.kind,
      starts_on: p.data.kind === "normal" ? null : p.data.startsOn,
      ends_on: p.data.kind === "sazonal" ? p.data.endsOn : null,
    })
    .eq("id", listId)
    .select("id");
  if (error || !data?.length) return fail("Não foi possível salvar a lista.");
  refresh(ws);
  return { ok: true };
}

export async function renameNodeAction(ws: string, node: Node, nodeId: string, newName: string): Promise<Result> {
  const p = z.object({ ws: id, node: nodeSchema, nodeId: id, name }).safeParse({ ws, node, nodeId, name: newName });
  if (!p.success) return fail(p.error.issues[0].message);
  const supabase = await createClient();
  const { data, error } = await supabase.from(TABLE[node]).update({ name: p.data.name }).eq("id", nodeId).select("id");
  if (error || !data?.length) return fail("Não foi possível renomear.");
  refresh(ws);
  return { ok: true };
}

/** Cor e ícone de espaço, pasta ou lista (null = padrão). */
export async function setNodeAppearanceAction(ws: string, node: Node, nodeId: string, input: { color: string | null; icon: string | null }): Promise<Result> {
  const p = z.object({ ws: id, node: nodeSchema, nodeId: id, color: z.string().min(1).max(20).nullable(), icon: z.string().min(1).max(40).nullable() }).safeParse({ ws, node, nodeId, ...input });
  if (!p.success) return fail("Dados inválidos.");
  const patch: Record<string, string | null> = { icon: p.data.icon };
  if (node === "space") {
    if (p.data.color) patch.color = p.data.color;
  } else patch.color = p.data.color;
  const supabase = await createClient();
  const { data, error } = await supabase.from(TABLE[node]).update(patch).eq("id", nodeId).select("id");
  if (error || !data?.length) return fail("Não foi possível salvar a aparência.");
  refresh(ws);
  return { ok: true };
}

export async function setSpaceColorAction(ws: string, spaceId: string, color: string): Promise<Result> {
  const p = z.object({ ws: id, spaceId: id, color: z.string().min(1).max(20) }).safeParse({ ws, spaceId, color });
  if (!p.success) return fail("Dados inválidos.");
  const supabase = await createClient();
  const { data, error } = await supabase.from("ot_spaces").update({ color }).eq("id", spaceId).select("id");
  if (error || !data?.length) return fail("Não foi possível mudar a cor.");
  refresh(ws);
  return { ok: true };
}

export async function archiveNodeAction(ws: string, node: Node, nodeId: string, archived: boolean): Promise<Result> {
  const p = z.object({ ws: id, node: nodeSchema, nodeId: id }).safeParse({ ws, node, nodeId });
  if (!p.success) return fail("Dados inválidos.");
  const supabase = await createClient();
  const { data, error } = await supabase
    .from(TABLE[node])
    .update({ archived_at: archived ? new Date().toISOString() : null })
    .eq("id", nodeId)
    .select("id");
  if (error || !data?.length) return fail(archived ? "Não foi possível arquivar." : "Não foi possível restaurar.");
  refresh(ws);
  return { ok: true };
}

/** Restaurar também traz de volta os "pais" arquivados (uma lista não aparece dentro de um espaço arquivado). */
export async function restoreNodeAction(ws: string, node: Node, nodeId: string): Promise<Result> {
  const p = z.object({ ws: id, node: nodeSchema, nodeId: id }).safeParse({ ws, node, nodeId });
  if (!p.success) return fail("Dados inválidos.");
  const supabase = await createClient();
  const { data, error } = await supabase.from(TABLE[node]).update({ archived_at: null }).eq("id", nodeId).select("id");
  if (error || !data?.length) return fail("Não foi possível restaurar.");

  if (node === "list") {
    const { data: l } = await supabase.from("ot_lists").select("space_id, folder_id").eq("id", nodeId).maybeSingle();
    if (l?.folder_id) await supabase.from("ot_folders").update({ archived_at: null }).eq("id", l.folder_id as string);
    if (l?.space_id) await supabase.from("ot_spaces").update({ archived_at: null }).eq("id", l.space_id as string);
  } else if (node === "folder") {
    const { data: f } = await supabase.from("ot_folders").select("space_id").eq("id", nodeId).maybeSingle();
    if (f?.space_id) await supabase.from("ot_spaces").update({ archived_at: null }).eq("id", f.space_id as string);
  }
  refresh(ws);
  revalidatePath(`/w/${ws}/archive`);
  return { ok: true };
}

/** Exclusão definitiva (só proprietário/administrador; apaga tudo que está dentro). */
export async function deleteNodeAction(ws: string, node: Node, nodeId: string): Promise<Result> {
  const p = z.object({ ws: id, node: nodeSchema, nodeId: id }).safeParse({ ws, node, nodeId });
  if (!p.success) return fail("Dados inválidos.");
  const supabase = await createClient();
  const { data, error } = await supabase.from(TABLE[node]).delete().eq("id", nodeId).select("id");
  if (error || !data?.length) return fail("Só proprietários e administradores podem excluir definitivamente.");
  refresh(ws);
  revalidatePath(`/w/${ws}/archive`);
  return { ok: true };
}

/** Tarefas arquivadas: restaurar (com subtarefas e pais) e excluir de vez. */
export async function restoreTaskAction(ws: string, taskId: string): Promise<Result> {
  const p = z.object({ ws: id, taskId: id }).safeParse({ ws, taskId });
  if (!p.success) return fail("Dados inválidos.");
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("ot_restore_tasks", { p_tasks: [taskId] });
  if (error || !data) return fail("Não foi possível restaurar.");
  refresh(ws);
  revalidatePath(`/w/${ws}/archive`);
  return { ok: true };
}

export async function deleteArchivedTaskAction(ws: string, taskId: string): Promise<Result> {
  const p = z.object({ ws: id, taskId: id }).safeParse({ ws, taskId });
  if (!p.success) return fail("Dados inválidos.");
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("ot_delete_archived_tasks", { p_tasks: [taskId] });
  if (error || !data) return fail("Não foi possível excluir definitivamente.");
  revalidatePath(`/w/${ws}/archive`);
  return { ok: true };
}

export async function reorderNodeAction(ws: string, node: Node, nodeId: string, position: number): Promise<Result> {
  const p = z.object({ ws: id, node: nodeSchema, nodeId: id, position: z.number().finite() }).safeParse({ ws, node, nodeId, position });
  if (!p.success) return fail("Dados inválidos.");
  const supabase = await createClient();
  const { data, error } = await supabase.from(TABLE[node]).update({ position }).eq("id", nodeId).select("id");
  if (error || !data?.length) return fail("Não foi possível reordenar.");
  refresh(ws);
  return { ok: true };
}

/** Move uma pasta para outro espaço, ou uma lista para outro espaço/pasta (vai para o fim). */
export async function moveNodeAction(
  ws: string,
  node: "folder" | "list",
  nodeId: string,
  dest: { spaceId: string; folderId?: string | null },
): Promise<Result> {
  const p = z
    .object({ ws: id, nodeId: id, spaceId: id, folderId: id.nullable().optional() })
    .safeParse({ ws, nodeId, spaceId: dest.spaceId, folderId: dest.folderId ?? null });
  if (!p.success) return fail("Dados inválidos.");
  const supabase = await createClient();

  if (node === "folder") {
    const position = await nextPosition("folders", { space_id: p.data.spaceId }, ws);
    const { data, error } = await supabase.from("ot_folders").update({ space_id: p.data.spaceId, position }).eq("id", nodeId).select("id");
    if (error || !data?.length) return fail("Não foi possível mover a pasta.");
  } else {
    const position = await nextPosition("lists", { space_id: p.data.spaceId, folder_id: p.data.folderId ?? null }, ws);
    const { data, error } = await supabase
      .from("ot_lists")
      .update({ space_id: p.data.spaceId, folder_id: p.data.folderId ?? null, position })
      .eq("id", nodeId)
      .select("id");
    if (error || !data?.length) return fail("Não foi possível mover a lista.");
  }
  refresh(ws);
  return { ok: true };
}

/** Duplica uma pasta com as listas (status, tags e campos). Sem tarefas por padrão: serve de modelo de estrutura. */
export async function duplicateFolderAction(ws: string, folderId: string, withTasks: boolean): Promise<Result<{ id: string }>> {
  if (!id.safeParse(folderId).success) return fail("Dados inválidos.");
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("ot_duplicate_folder", { p_folder: folderId, p_with_tasks: withTasks });
  if (error || !data) return fail("Não foi possível duplicar a pasta.");
  refresh(ws);
  return { ok: true, id: data as string };
}

export async function duplicateListAction(ws: string, listId: string): Promise<Result<{ id: string }>> {
  if (!id.safeParse(listId).success) return fail("Dados inválidos.");
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("ot_duplicate_list", { p_list: listId });
  if (error || !data) return fail("Não foi possível duplicar a lista.");
  refresh(ws);
  return { ok: true, id: data as string };
}
