import { z } from "zod";
import { createClient } from "../../shims/supabase-server";
import {
  mapActivity,
  mapAttachment,
  mapComment,
  mapObjective,
  type AppNotification,
  type Attachment,
  type TaskComment,
  type TaskDetail,
} from "../../lib/task-detail";
import type { FieldDef, FieldOption, FieldValue } from "../../lib/tasks-logic";
import { resolveStorageProvider } from "../../lib/tasks";
import { driveApi } from "../../shims/drive-api";

type Result<T = object> = ({ ok: true } & T) | { ok: false; error: string };
const fail = (error: string) => ({ ok: false as const, error });
const id = z.guid();

/* ───────────── Detalhe ───────────── */
export async function loadTaskDetailAction(ws: string, taskId: string): Promise<Result<{ detail: TaskDetail }>> {
  if (!id.safeParse(taskId).success) return fail("Tarefa inválida.");
  const supabase = await createClient();
  const [task, comments, activity, attachments, objectives] = await Promise.all([
    supabase.from("ot_tasks").select("description, code, lists:ot_lists(code, spaces:ot_spaces(code))").eq("id", taskId).eq("workspace_id", ws).maybeSingle(),
    supabase.from("ot_comments").select("*").eq("task_id", taskId).order("created_at"),
    // F5: só a atividade mais recente (tarefas antigas acumulam milhares de eventos)
    supabase.from("ot_activity").select("*").eq("task_id", taskId).order("created_at", { ascending: false }).limit(300),
    supabase.from("ot_attachments").select("*").eq("task_id", taskId).order("created_at"),
    supabase.from("ot_task_objectives").select("*").eq("task_id", taskId).order("position").order("created_at"),
  ]);
  const failed = [task, comments, activity, attachments, objectives].find((r) => r.error);
  if (failed?.error) return fail("Não foi possível carregar a tarefa. Verifique a conexão e tente de novo.");
  if (!task.data) return fail("Tarefa não encontrada.");
  const l = (Array.isArray(task.data.lists) ? task.data.lists[0] : task.data.lists) as { code: number; spaces: { code: number } | { code: number }[] } | null;
  const sp = l ? (Array.isArray(l.spaces) ? l.spaces[0] : l.spaces) : null;
  return {
    ok: true,
    detail: {
      codes: { space: sp?.code ?? 0, list: l?.code ?? 0, task: task.data.code as number },
      description: (task.data.description as string) ?? "",
      objectives: (objectives.data ?? []).map(mapObjective),
      comments: (comments.data ?? []).map(mapComment),
      activity: (activity.data ?? []).slice().reverse().map(mapActivity),
      attachments: (attachments.data ?? []).map(mapAttachment),
    },
  };
}

/* ───────────── Comentários ───────────── */
export type PinInput = { attachmentId: string; x?: number | null; y?: number | null; time?: number | null; thumb?: string | null };

export async function addCommentAction(
  ws: string,
  taskId: string,
  body: string,
  mentionIds: string[],
  pin?: PinInput,
  action?: { assigneeId: string },
): Promise<Result<{ comment: TaskComment }>> {
  const p = z
    .object({
      ws: id,
      taskId: id,
      body: z.string().trim().min(1, "Escreva algo antes de enviar.").max(10_000),
      mentionIds: z.array(id).max(30),
      pin: z
        .object({ attachmentId: id, x: z.number().min(0).max(1).nullish(), y: z.number().min(0).max(1).nullish(), time: z.number().min(0).max(86_400).nullish(), thumb: z.string().regex(/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/).max(60_000).nullish() })
        .optional(),
      action: z.object({ assigneeId: id }).optional(),
    })
    .safeParse({ ws, taskId, body, mentionIds, pin, action });
  if (!p.success) return fail(p.error.issues[0].message);

  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  const me = auth.user?.id;
  if (!me) return fail("Sessão expirada. Entre novamente.");

  if (p.data.pin) {
    const { data: att } = await supabase.from("ot_attachments").select("id").eq("id", p.data.pin.attachmentId).eq("task_id", taskId).maybeSingle();
    if (!att) return fail("Anexo não encontrado nesta tarefa.");
  }
  const { data, error } = await supabase
    .from("ot_comments")
    .insert({
      task_id: taskId,
      body: p.data.body,
      ...(p.data.action ? { needs_action: true, action_assignee: p.data.action.assigneeId } : {}),
      ...(p.data.pin ? { attachment_id: p.data.pin.attachmentId, pin_x: p.data.pin.x ?? null, pin_y: p.data.pin.y ?? null, pin_time_seconds: p.data.pin.time ?? null, pin_thumb: p.data.pin.thumb ?? null } : {}),
    })
    .select("*")
    .single();
  if (error || !data) return fail("Não foi possível enviar o comentário.");

  // menções (só pessoas do workspace) + aviso de comentário para os responsáveis
  const { data: members } = await supabase.from("ot_workspace_members").select("user_id").eq("workspace_id", ws);
  const valid = new Set((members ?? []).map((m) => m.user_id as string));
  // quem recebeu um pedido de ação também é avisado como mencionado
  const mentioned = [...new Set([...p.data.mentionIds, ...(p.data.action ? [p.data.action.assigneeId] : [])])].filter((u) => valid.has(u) && u !== me);

  const { data: assignees } = await supabase.from("ot_task_assignees").select("user_id").eq("task_id", taskId);
  const commentTargets = (assignees ?? []).map((a) => a.user_id as string).filter((u) => u !== me && !mentioned.includes(u));

  const rows = [
    ...mentioned.map((u) => ({ workspace_id: ws, user_id: u, actor_id: me, type: "mention", task_id: taskId, comment_id: data.id })),
    ...commentTargets.map((u) => ({ workspace_id: ws, user_id: u, actor_id: me, type: "comment", task_id: taskId, comment_id: data.id })),
  ];
  if (rows.length) await supabase.from("ot_notifications").insert(rows);

  return { ok: true, comment: mapComment(data) };
}

export async function editCommentAction(ws: string, commentId: string, body: string): Promise<Result<{ comment: TaskComment }>> {
  const p = z.object({ commentId: id, body: z.string().trim().min(1).max(10_000) }).safeParse({ commentId, body });
  if (!p.success) return fail("Comentário vazio.");
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("ot_comments")
    .update({ body: p.data.body, edited_at: new Date().toISOString() })
    .eq("id", commentId)
    .eq("workspace_id", ws)
    .select("*");
  if (error || !data?.length) return fail("Só o autor pode editar o comentário.");
  return { ok: true, comment: mapComment(data[0]) };
}

export async function deleteCommentAction(ws: string, commentId: string): Promise<Result> {
  if (!id.safeParse(commentId).success) return fail("Comentário inválido.");
  const supabase = await createClient();
  const { data, error } = await supabase.from("ot_comments").delete().eq("id", commentId).eq("workspace_id", ws).select("id");
  if (error || !data?.length) return fail("Você não pode apagar este comentário.");
  return { ok: true };
}

/* ───────────── Anexos (links) ───────────── */
function providerOf(url: string): Attachment["provider"] {
  try {
    const h = new URL(url).hostname;
    if (h === "drive.google.com" || h === "docs.google.com") return "google-drive";
  } catch {
    /* ignora */
  }
  return null;
}

export async function addLinkAttachmentAction(_ws: string, taskId: string, url: string, name?: string): Promise<Result<{ attachment: Attachment }>> {
  const p = z
    .object({
      taskId: id,
      url: z.string().trim().url("Cole um link válido (começando com https://).").refine((u) => /^https?:\/\//i.test(u), "O link precisa começar com http:// ou https://"),
      name: z.string().trim().max(300).optional(),
    })
    .safeParse({ taskId, url, name });
  if (!p.success) return fail(p.error.issues[0].message);

  const host = new URL(p.data.url).hostname.replace(/^www\./, "");
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("ot_attachments")
    .insert({ task_id: taskId, kind: "link", provider: providerOf(p.data.url), name: p.data.name || host, url: p.data.url })
    .select("*")
    .single();
  if (error || !data) return fail("Não foi possível adicionar o link.");
  return { ok: true, attachment: mapAttachment(data) };
}

/** Liga arquivos já enviados a um comentário (aparecem nele e continuam nos arquivos da tarefa). */
export async function linkCommentAttachmentsAction(ws: string, commentId: string, attachmentIds: string[]): Promise<Result> {
  const p = z.object({ ws: id, commentId: id, attachmentIds: z.array(id).min(1).max(20) }).safeParse({ ws, commentId, attachmentIds });
  if (!p.success) return fail("Dados inválidos.");
  const supabase = await createClient();
  const { error } = await supabase.rpc("ot_link_comment_attachments", { p_comment: commentId, p_attachments: attachmentIds });
  if (error) return fail("Não foi possível ligar os arquivos ao comentário.");
  return { ok: true };
}

export async function deleteAttachmentAction(ws: string, attachmentId: string): Promise<Result> {
  if (!id.safeParse(attachmentId).success) return fail("Anexo inválido.");
  const supabase = await createClient();
  const { data: att } = await supabase.from("ot_attachments").select("kind, provider").eq("id", attachmentId).eq("workspace_id", ws).maybeSingle();
  // F5: arquivo do Drive é removido pelo servidor (o token do Google não vai ao navegador)
  if (att?.kind === "file" && (att.provider === "google-drive" || att.provider === "r2" || att.provider === "supabase")) {
    const r = await driveApi<{ ok?: boolean; error?: string }>("delete-attachment", { body: { ws, attachmentId } });
    return r.data.ok ? { ok: true } : fail(r.data.error ?? "Não foi possível remover o anexo.");
  }
  const { data, error } = await supabase.from("ot_attachments").delete().eq("id", attachmentId).eq("workspace_id", ws).select("id");
  if (error || !data?.length) return fail("Não foi possível remover o anexo.");
  return { ok: true };
}

export async function getStorageProviderAction(ws: string): Promise<"supabase" | "google-drive" | "none"> {
  const supabase = await createClient();
  const { data } = await supabase.rpc("ot_workspace_storage_provider", { p_ws: ws });
  return resolveStorageProvider(data === "google-drive");
}

/* ───────────── Campos personalizados ───────────── */
const fieldValueSchema = z.union([z.string().max(5000), z.number().finite(), z.boolean(), z.array(z.string().max(80)).max(200)]);

export async function setFieldValueAction(ws: string, taskId: string, fieldId: string, value: FieldValue | null): Promise<Result> {
  const p = z.object({ taskId: id, fieldId: id, value: fieldValueSchema.nullable() }).safeParse({ taskId, fieldId, value });
  if (!p.success) return fail("Dados inválidos.");
  const supabase = await createClient();
  const empty = value === null || value === "" || (Array.isArray(value) && value.length === 0);
  if (empty) {
    const { error } = await supabase.from("ot_task_field_values").delete().eq("task_id", taskId).eq("field_id", fieldId);
    return error ? fail("Não foi possível limpar o campo.") : { ok: true };
  }
  const { data: field } = await supabase.from("ot_custom_fields").select("type").eq("id", fieldId).eq("workspace_id", ws).maybeSingle();
  if (!field) return fail("Campo não encontrado.");
  const row = field.type === "select" ? { option_id: String(value), value: null } : { option_id: null, value };
  const { error } = await supabase.from("ot_task_field_values").upsert({ task_id: taskId, field_id: fieldId, ...row }, { onConflict: "task_id,field_id" });
  if (error) return fail(/inválid|limite|vazio|texto|outra lista|inexistente|fora/i.test(error.message) ? error.message : "Não foi possível salvar o campo.");
  return { ok: true };
}

const FIELD_TYPES = ["text", "longtext", "number", "money", "select", "multiselect", "checkbox", "date", "people", "email", "phone", "url", "rating", "progress", "relation"] as const;
const optionsSchema = z.array(z.object({ id: z.string().min(1).max(60), name: z.string().trim().min(1).max(40), color: z.string().min(1).max(20) })).max(60);
const configSchema = z.object({
  max: z.number().int().min(3).max(10).optional(),
  unit: z.string().trim().max(12).optional(),
  targetListIds: z.array(z.guid()).max(100).optional(),
  reverseName: z.string().trim().max(40).optional(),
});

export async function createFieldAction(
  ws: string,
  listId: string,
  input: { name: string; type: FieldDef["type"]; options?: FieldOption[]; config?: FieldDef["config"] },
): Promise<Result<{ field: FieldDef }>> {
  const p = z
    .object({ ws: id, listId: id, name: z.string().trim().min(1, "Dê um nome ao campo.").max(40), type: z.enum(FIELD_TYPES), options: optionsSchema.optional(), config: configSchema.optional() })
    .safeParse({ ws, listId, ...input });
  if (!p.success) return fail(p.error.issues[0].message);
  const supabase = await createClient();
  const { data: last } = await supabase.from("ot_custom_fields").select("position").eq("list_id", listId).order("position", { ascending: false }).limit(1).maybeSingle();
  const { data, error } = await supabase
    .from("ot_custom_fields")
    .insert({ list_id: listId, name: p.data.name, type: p.data.type, options: p.data.options ?? [], config: p.data.config ?? {}, position: ((last?.position as number | undefined) ?? 0) + 1000 })
    .select("id, name, type, config, options")
    .single();
  if (error || !data) return fail(/duplicate|unique/i.test(error?.message ?? "") ? "Já existe um campo com esse nome nesta lista." : "Não foi possível criar o campo.");
  return { ok: true, field: { id: data.id as string, name: data.name as string, type: data.type as FieldDef["type"], config: (data.config as FieldDef["config"]) ?? {}, options: (data.options as FieldOption[]) ?? [] } };
}

export async function updateFieldAction(
  ws: string,
  fieldId: string,
  patch: { name?: string; options?: FieldOption[]; config?: FieldDef["config"] },
): Promise<Result> {
  const p = z.object({ fieldId: id, name: z.string().trim().min(1, "Dê um nome ao campo.").max(40).optional(), options: optionsSchema.optional(), config: configSchema.optional() }).safeParse({ fieldId, ...patch });
  if (!p.success) return fail(p.error.issues[0].message);
  const { fieldId: _f, ...cols } = p.data;
  void _f;
  const supabase = await createClient();
  const { data, error } = await supabase.from("ot_custom_fields").update(cols).eq("id", fieldId).eq("workspace_id", ws).select("id");
  if (error || !data?.length) return fail(/duplicate|unique/i.test(error?.message ?? "") ? "Já existe um campo com esse nome nesta lista." : "Não foi possível salvar o campo.");
  return { ok: true };
}

export async function deleteFieldAction(ws: string, fieldId: string): Promise<Result> {
  if (!id.safeParse(fieldId).success) return fail("Campo inválido.");
  const supabase = await createClient();
  const { data, error } = await supabase.from("ot_custom_fields").delete().eq("id", fieldId).eq("workspace_id", ws).select("id");
  if (error || !data?.length) return fail("Não foi possível excluir o campo.");
  return { ok: true };
}

export async function addFieldOptionAction(ws: string, fieldId: string, name: string, color: string): Promise<Result<{ option: FieldOption }>> {
  const p = z.object({ fieldId: id, name: z.string().trim().min(1, "Dê um nome à opção.").max(40), color: z.string().min(1).max(20) }).safeParse({ fieldId, name, color });
  if (!p.success) return fail(p.error.issues[0].message);
  const supabase = await createClient();
  const { data: field } = await supabase.from("ot_custom_fields").select("options").eq("id", fieldId).eq("workspace_id", ws).maybeSingle();
  if (!field) return fail("Campo não encontrado.");
  const options = (field.options as FieldOption[]) ?? [];
  const existing = options.find((o) => o.name.toLowerCase() === p.data.name.toLowerCase());
  if (existing) return { ok: true, option: existing };
  const option: FieldOption = { id: crypto.randomUUID().slice(0, 8), name: p.data.name, color: p.data.color };
  const { error } = await supabase.from("ot_custom_fields").update({ options: [...options, option] }).eq("id", fieldId);
  if (error) return fail("Não foi possível criar a opção.");
  return { ok: true, option };
}

/* ───────────── Notificações ───────────── */
export async function loadNotificationsAction(ws: string): Promise<Result<{ items: AppNotification[]; unread: number }>> {
  const supabase = await createClient();
  const { data } = await supabase
    .from("ot_notifications")
    .select("id, type, actor_id, task_id, read_at, created_at, profiles:ot_profiles!notifications_actor_id_fkey(name), tasks:ot_tasks(title, list_id)")
    .eq("workspace_id", ws)
    .order("created_at", { ascending: false })
    .limit(40);

  const items: AppNotification[] = (data ?? []).map((r) => {
    const actor = (Array.isArray(r.profiles) ? r.profiles[0] : r.profiles) as { name: string } | null;
    const task = (Array.isArray(r.tasks) ? r.tasks[0] : r.tasks) as { title: string; list_id: string } | null;
    return {
      id: r.id as string,
      type: r.type as AppNotification["type"],
      actorId: (r.actor_id as string | null) ?? null,
      actorName: actor?.name ?? "Alguém",
      taskId: (r.task_id as string | null) ?? null,
      taskTitle: task?.title ?? "uma tarefa",
      listId: task?.list_id ?? null,
      readAt: (r.read_at as string | null) ?? null,
      createdAt: r.created_at as string,
    };
  });
  const { count } = await supabase.from("ot_notifications").select("id", { count: "exact", head: true }).eq("workspace_id", ws).is("read_at", null);
  return { ok: true, items, unread: count ?? 0 };
}

export async function markNotificationsReadAction(ws: string, ids: string[] | "all"): Promise<Result> {
  const supabase = await createClient();
  let q = supabase.from("ot_notifications").update({ read_at: new Date().toISOString() }).eq("workspace_id", ws).is("read_at", null);
  if (ids !== "all") {
    if (!ids.every((i) => id.safeParse(i).success)) return fail("Dados inválidos.");
    q = q.in("id", ids);
  }
  const { error } = await q;
  return error ? fail("Não foi possível marcar como lidas.") : { ok: true };
}
