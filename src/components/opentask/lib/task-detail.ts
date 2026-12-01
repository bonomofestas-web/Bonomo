// Tipos do painel da tarefa (comentários, atividade, anexos). Sem dependências de servidor.
export type TaskComment = {
  id: string;
  taskId: string;
  authorId: string;
  body: string;
  createdAt: string;
  editedAt: string | null;
  attachmentId: string | null;
  pinX: number | null;
  pinY: number | null;
  pinTimeSeconds: number | null;
  /** miniatura (JPEG em data URL) do quadro do vídeo no instante do pin */
  pinThumb: string | null;
  /** comentário que pede uma ação de alguém (precisa ser marcado como feito antes de fechar a tarefa) */
  needsAction: boolean;
  actionAssignee: string | null;
  resolvedAt: string | null;
  resolvedBy: string | null;
  resolutionText: string | null;
  resolutionUrl: string | null;
};

/** Objetivo da tarefa: item de checklist com responsável próprio. */
export type TaskObjective = {
  id: string;
  taskId: string;
  title: string;
  assigneeId: string | null;
  doneAt: string | null;
  doneBy: string | null;
  position: number;
};

export type ActivityItem = {
  id: string;
  taskId: string;
  actorId: string | null;
  type: string;
  payload: Record<string, unknown>;
  createdAt: string;
};

export type Attachment = {
  id: string;
  taskId: string;
  kind: "file" | "link";
  provider: "supabase" | "google-drive" | "r2" | null;
  name: string;
  url: string | null;
  storagePath: string | null;
  externalId: string | null;
  mime: string | null;
  size: number | null;
  thumbUrl: string | null;
  createdBy: string | null;
  createdAt: string;
  /** comentário em que o arquivo foi enviado (se houver) */
  commentId: string | null;
};

export type TaskDetail = {
  /** códigos imutáveis (Espaço, Lista, Tarefa), os mesmos usados nas pastas do Drive */
  codes: { space: number; list: number; task: number };
  description: string;
  objectives: TaskObjective[];
  comments: TaskComment[];
  activity: ActivityItem[];
  attachments: Attachment[];
};

export type AppNotification = {
  id: string;
  type: "mention" | "assigned" | "comment" | "due_changed";
  actorId: string | null;
  actorName: string;
  taskId: string | null;
  taskTitle: string;
  listId: string | null;
  readAt: string | null;
  createdAt: string;
};

export function mapComment(r: Record<string, unknown>): TaskComment {
  return {
    id: r.id as string,
    taskId: r.task_id as string,
    authorId: r.author_id as string,
    body: r.body as string,
    createdAt: r.created_at as string,
    editedAt: (r.edited_at as string | null) ?? null,
    attachmentId: (r.attachment_id as string | null) ?? null,
    pinX: (r.pin_x as number | null) ?? null,
    pinY: (r.pin_y as number | null) ?? null,
    pinTimeSeconds: (r.pin_time_seconds as number | null) ?? null,
    pinThumb: (r.pin_thumb as string | null) ?? null,
    needsAction: !!r.needs_action,
    actionAssignee: (r.action_assignee as string | null) ?? null,
    resolvedAt: (r.resolved_at as string | null) ?? null,
    resolvedBy: (r.resolved_by as string | null) ?? null,
    resolutionText: (r.resolution_text as string | null) ?? null,
    resolutionUrl: (r.resolution_url as string | null) ?? null,
  };
}

export function mapObjective(r: Record<string, unknown>): TaskObjective {
  return {
    id: r.id as string,
    taskId: r.task_id as string,
    title: r.title as string,
    assigneeId: (r.assignee_id as string | null) ?? null,
    doneAt: (r.done_at as string | null) ?? null,
    doneBy: (r.done_by as string | null) ?? null,
    position: (r.position as number) ?? 0,
  };
}

export function mapActivity(r: Record<string, unknown>): ActivityItem {
  return {
    id: r.id as string,
    taskId: r.task_id as string,
    actorId: (r.actor_id as string | null) ?? null,
    type: r.type as string,
    payload: (r.payload as Record<string, unknown>) ?? {},
    createdAt: r.created_at as string,
  };
}

export function mapAttachment(r: Record<string, unknown>): Attachment {
  return {
    id: r.id as string,
    taskId: r.task_id as string,
    kind: r.kind as Attachment["kind"],
    provider: (r.provider as Attachment["provider"]) ?? null,
    name: r.name as string,
    url: (r.url as string | null) ?? null,
    storagePath: (r.storage_path as string | null) ?? null,
    externalId: (r.external_id as string | null) ?? null,
    mime: (r.mime as string | null) ?? null,
    size: (r.size as number | null) ?? null,
    thumbUrl: (r.thumb_url as string | null) ?? null,
    createdBy: (r.created_by as string | null) ?? null,
    createdAt: r.created_at as string,
    commentId: (r.comment_id as string | null) ?? null,
  };
}
