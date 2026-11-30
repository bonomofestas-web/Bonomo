import { z } from "zod";
import { createClient } from "../../shims/supabase-server";
import { mapView, VIEW_COLUMNS, type SavedView, type ViewRow } from "../../lib/views";

type Result<T = object> = ({ ok: true } & T) | { ok: false; error: string };
const fail = (error: string) => ({ ok: false as const, error });
const id = z.guid();
const name = z.string().trim().min(1, "Dê um nome à visualização.").max(60, "O nome pode ter no máximo 60 caracteres.");
const config = z.record(z.string(), z.unknown()).refine((c) => JSON.stringify(c).length < 60_000, "Configuração grande demais.");
const visibility = z.enum(["private", "shared"]);

export async function createViewAction(ws: string, listId: string, input: { name: string; config: Record<string, unknown>; visibility?: "private" | "shared" }): Promise<Result<{ view: SavedView }>> {
  const p = z.object({ ws: id, listId: id, name, config, visibility: visibility.optional() }).safeParse({ ws, listId, ...input });
  if (!p.success) return fail(p.error.issues[0].message);
  const supabase = await createClient();
  const { data: last } = await supabase.from("ot_list_views").select("position").eq("list_id", listId).order("position", { ascending: false }).limit(1);
  const { data, error } = await supabase
    .from("ot_list_views")
    .insert({ list_id: listId, name: p.data.name, config: p.data.config, visibility: p.data.visibility ?? "shared", position: ((last?.[0]?.position as number | undefined) ?? 0) + 1000 })
    .select(VIEW_COLUMNS)
    .single();
  if (error || !data) return fail("Não foi possível criar a visualização.");
  return { ok: true, view: mapView(data as unknown as ViewRow) };
}

export async function updateViewAction(ws: string, viewId: string, patch: { name?: string; config?: Record<string, unknown>; visibility?: "private" | "shared"; isPinned?: boolean }): Promise<Result<{ view: SavedView }>> {
  const p = z.object({ ws: id, viewId: id, patch: z.object({ name: name.optional(), config: config.optional(), visibility: visibility.optional(), isPinned: z.boolean().optional() }) }).safeParse({ ws, viewId, patch });
  if (!p.success) return fail(p.error.issues[0].message);
  const cols: Record<string, unknown> = {};
  if (p.data.patch.name !== undefined) cols.name = p.data.patch.name;
  if (p.data.patch.config !== undefined) cols.config = p.data.patch.config;
  if (p.data.patch.visibility !== undefined) cols.visibility = p.data.patch.visibility;
  if (p.data.patch.isPinned !== undefined) cols.is_pinned = p.data.patch.isPinned;
  if (!Object.keys(cols).length) return fail("Nada para atualizar.");
  const supabase = await createClient();
  const { data, error } = await supabase.from("ot_list_views").update(cols).eq("id", viewId).select(VIEW_COLUMNS);
  if (error || !data?.length) return fail("Você não pode editar esta visualização.");
  return { ok: true, view: mapView(data[0] as unknown as ViewRow) };
}

export async function deleteViewAction(ws: string, viewId: string): Promise<Result> {
  const p = z.object({ ws: id, viewId: id }).safeParse({ ws, viewId });
  if (!p.success) return fail("Dados inválidos.");
  const supabase = await createClient();
  const { data, error } = await supabase.from("ot_list_views").delete().eq("id", viewId).select("id");
  if (error || !data?.length) return fail("Você não pode excluir esta visualização.");
  return { ok: true };
}

export async function setDefaultViewAction(ws: string, viewId: string, on: boolean): Promise<Result> {
  const p = z.object({ ws: id, viewId: id, on: z.boolean() }).safeParse({ ws, viewId, on });
  if (!p.success) return fail("Dados inválidos.");
  const supabase = await createClient();
  const { error } = await supabase.rpc("ot_set_default_view", { p_view: viewId, p_on: on });
  if (error) return fail("Você não pode definir esta visualização como padrão.");
  return { ok: true };
}
