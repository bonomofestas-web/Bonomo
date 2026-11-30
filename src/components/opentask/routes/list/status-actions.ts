import { z } from "zod";
import { createClient } from "../../shims/supabase-server";
import { DEV_FLOW } from "../../lib/dev-flow";
import type { Status, StatusCategory } from "../../lib/tasks-logic";

type Result<T = object> = ({ ok: true } & T) | { ok: false; error: string };
const fail = (error: string) => ({ ok: false as const, error });

const id = z.guid();
const category = z.enum(["todo", "doing", "done"]);
const name = z.string().trim().min(1, "Dê um nome à etapa.").max(40, "O nome pode ter no máximo 40 caracteres.");
const color = z.string().regex(/^#[0-9a-fA-F]{6}$/, "Cor inválida.");

type Row = { id: string; list_id: string; name: string; color: string; category: StatusCategory; position: number };
const map = (r: Row): Status => ({ id: r.id, listId: r.list_id, name: r.name, color: r.color, category: r.category, position: r.position });

export async function createStatusAction(ws: string, listId: string, input: { name: string; color: string; category: StatusCategory }): Promise<Result<{ status: Status }>> {
  const p = z.object({ ws: id, listId: id, name, color, category }).safeParse({ ws, listId, ...input });
  if (!p.success) return fail(p.error.issues[0].message);
  const supabase = await createClient();
  const { data: last } = await supabase.from("ot_statuses").select("position").eq("list_id", listId).order("position", { ascending: false }).limit(1).maybeSingle();
  const { data, error } = await supabase
    .from("ot_statuses")
    .insert({ list_id: listId, name: p.data.name, color: p.data.color, category: p.data.category, position: ((last?.position as number | undefined) ?? 0) + 1000 })
    .select("id, list_id, name, color, category, position")
    .single();
  if (error || !data) return fail("Não foi possível criar a etapa.");
  return { ok: true, status: map(data as Row) };
}

export async function updateStatusAction(ws: string, statusId: string, patch: { name?: string; color?: string; category?: StatusCategory }): Promise<Result> {
  const p = z.object({ statusId: id, name: name.optional(), color: color.optional(), category: category.optional() }).safeParse({ statusId, ...patch });
  if (!p.success) return fail(p.error.issues[0].message);
  const { statusId: _s, ...cols } = p.data;
  void _s;
  if (Object.keys(cols).length === 0) return { ok: true };
  const supabase = await createClient();
  const { data, error } = await supabase.from("ot_statuses").update(cols).eq("id", statusId).eq("workspace_id", ws).select("id");
  if (error || !data?.length) return fail("Não foi possível salvar a etapa.");
  return { ok: true };
}

export async function reorderStatusesAction(ws: string, listId: string, orderedIds: string[]): Promise<Result> {
  const p = z.object({ ws: id, listId: id, orderedIds: z.array(id).min(1).max(60) }).safeParse({ ws, listId, orderedIds });
  if (!p.success) return fail("Dados inválidos.");
  const supabase = await createClient();
  for (let i = 0; i < orderedIds.length; i++) {
    const { error } = await supabase.from("ot_statuses").update({ position: (i + 1) * 1000 }).eq("id", orderedIds[i]).eq("list_id", listId);
    if (error) return fail("Não foi possível reordenar.");
  }
  return { ok: true };
}

/** Exclui a etapa e move as tarefas dela para outra. A lista mantém ao menos uma etapa "Não iniciado" e uma "Concluído". */
export async function deleteStatusAction(ws: string, statusId: string, moveToId: string): Promise<Result> {
  const p = z.object({ ws: id, statusId: id, moveToId: id }).safeParse({ ws, statusId, moveToId });
  if (!p.success) return fail("Dados inválidos.");
  const supabase = await createClient();
  const { error } = await supabase.rpc("ot_delete_status", { p_status: statusId, p_move_to: moveToId });
  if (error) return fail(/ao menos um status/i.test(error.message) ? 'A lista precisa ter ao menos uma etapa "Não iniciado" e uma "Concluído".' : "Não foi possível excluir a etapa.");
  return { ok: true };
}
/** Aplica o fluxo acima na lista, aproveitando as etapas que já existem (renomeia em vez de apagar, então nenhuma tarefa se perde). */
export async function applyDevFlowAction(ws: string, listId: string): Promise<Result<{ statuses: Status[] }>> {
  const p = z.object({ ws: id, listId: id }).safeParse({ ws, listId });
  if (!p.success) return fail("Dados inválidos.");
  const supabase = await createClient();
  const { data: cur, error: e0 } = await supabase.from("ot_statuses").select("id, list_id, name, color, category, position").eq("list_id", listId).order("position");
  if (e0 || !cur) return fail("Não foi possível ler as etapas.");
  const rows = (cur as Row[]).map((r) => ({ ...r }));
  const findName = (n: string) => rows.find((r) => r.name.toLowerCase() === n.toLowerCase());

  const ordered: string[] = [];
  for (const step of DEV_FLOW) {
    let row = findName(step.name) ?? (step.from ? findName(step.from) : undefined);
    if (row && ordered.includes(row.id)) row = undefined;
    if (row) {
      const { error } = await supabase.from("ot_statuses").update({ name: step.name, color: step.color, category: step.category }).eq("id", row.id);
      if (error) return fail("Não foi possível ajustar as etapas.");
      row.name = step.name;
      row.color = step.color;
      row.category = step.category;
      ordered.push(row.id);
    } else {
      const { data, error } = await supabase
        .from("ot_statuses")
        .insert({ list_id: listId, name: step.name, color: step.color, category: step.category, position: 100000 + ordered.length })
        .select("id, list_id, name, color, category, position")
        .single();
      if (error || !data) return fail("Não foi possível criar as etapas.");
      rows.push(data as Row);
      ordered.push((data as Row).id);
    }
  }
  // etapas personalizadas que não fazem parte do fluxo ficam no fim
  for (const r of rows) if (!ordered.includes(r.id)) ordered.push(r.id);
  for (let i = 0; i < ordered.length; i++) {
    const { error } = await supabase.from("ot_statuses").update({ position: (i + 1) * 1000 }).eq("id", ordered[i]);
    if (error) return fail("Não foi possível ordenar as etapas.");
  }
  const { data: fin } = await supabase.from("ot_statuses").select("id, list_id, name, color, category, position").eq("list_id", listId).order("position");
  return { ok: true, statuses: ((fin ?? []) as Row[]).map(map) };
}