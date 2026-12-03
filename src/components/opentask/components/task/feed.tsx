import { formatDistanceToNow } from "date-fns";
import { ptBR } from "date-fns/locale";
import { CheckCircle2, CircleDashed, ExternalLink, MoreHorizontal, Pencil, RotateCcw, Trash2 } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { File as FileIcon, Film, MapPin } from "lucide-react";
import { fileUrl, formatClock, isImage, isVideo } from "../../lib/media";
import type { ActivityItem, Attachment, TaskComment } from "../../lib/task-detail";
import type { Person, Status, Tag } from "../../lib/tasks-logic";
import { Button, IconButton } from "../../ux-repositorio/button";
import { Avatar } from "../../ux-repositorio/display";
import { Menu } from "../../ux-repositorio/menu";
import { Textarea } from "../../ux-repositorio/input";
import { describeActivity } from "./activity-format";
import { CommentBody } from "./comment-body";

const ago = (iso: string) => formatDistanceToNow(new Date(iso), { addSuffix: true, locale: ptBR });

type Entry = { kind: "comment"; at: string; comment: TaskComment } | { kind: "activity"; at: string; item: ActivityItem };

export function Feed({
  comments,
  activity,
  people,
  statuses,
  tags,
  currentUserId,
  canModerate,
  onEdit,
  onDelete,
  attachments,
  onOpenPin,
  onOpenAttachment,
  onResolve,
  onReopen,
}: {
  comments: TaskComment[];
  activity: ActivityItem[];
  people: Person[];
  statuses: Status[];
  tags: Tag[];
  currentUserId: string;
  canModerate: boolean;
  onEdit: (id: string, body: string) => Promise<boolean>;
  onDelete: (id: string) => void;
  attachments: Attachment[];
  onOpenPin: (c: TaskComment) => void;
  onOpenAttachment: (a: Attachment) => void;
  onResolve: (id: string, text: string, url: string) => Promise<boolean>;
  onReopen: (id: string) => Promise<boolean>;
}) {
  const [resolving, setResolving] = useState<string | null>(null);
  const [resText, setResText] = useState("");
  const [resUrl, setResUrl] = useState("");
  const [editing, setEditing] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const endRef = useRef<HTMLDivElement>(null);

  const entries: Entry[] = useMemo(
    () =>
      [
        ...comments.map((c) => ({ kind: "comment" as const, at: c.createdAt, comment: c })),
        ...activity.map((a) => ({ kind: "activity" as const, at: a.createdAt, item: a })),
      ].sort((a, b) => a.at.localeCompare(b.at)),
    [comments, activity],
  );

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "end" });
  }, [entries.length]);

  const person = (id: string | null) => people.find((p) => p.id === id);

  return (
    <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-4 py-4" data-testid="feed">
      {entries.length === 0 && <p className="py-8 text-center text-sm text-ink-3">Nenhuma atividade ainda.</p>}
      {entries.map((e) => {
        if (e.kind === "activity") {
          return (
            <div key={`a-${e.item.id}`} className="flex items-start gap-2 text-xs text-ink-2" data-testid="activity-item">
              <span className="mt-1.5 size-1.5 shrink-0 rounded-full bg-line-strong" />
              <span className="min-w-0 flex-1">
                {describeActivity(e.item, { statuses, people, tags })} <span className="text-ink-3">· {ago(e.at)}</span>
              </span>
            </div>
          );
        }
        const c = e.comment;
        const author = person(c.authorId);
        const mine = c.authorId === currentUserId;
        return (
          <div key={`c-${c.id}`} className="group/comment flex gap-2.5" data-testid="comment">
            <Avatar name={author?.name ?? "?"} src={author?.avatarUrl} size="sm" className="mt-0.5 ring-0" />
            <div className="min-w-0 flex-1">
              <div className="flex items-baseline gap-2">
                <span className="text-sm font-semibold">{author?.name ?? "Alguém"}</span>
                <span className="text-xs text-ink-3">{ago(c.createdAt)}{c.editedAt && " · editado"}</span>
                {(mine || canModerate) && (
                  <span className="ml-auto opacity-0 group-focus-within/comment:opacity-100 group-hover/comment:opacity-100">
                    <Menu
                      items={[
                        ...(mine
                          ? [
                              {
                                id: "edit",
                                label: "Editar",
                                icon: <Pencil size={14} />,
                                onSelect: () => {
                                  setEditing(c.id);
                                  setDraft(c.body);
                                },
                              },
                            ]
                          : []),
                        { id: "del", label: "Excluir", icon: <Trash2 size={14} />, danger: true, onSelect: () => onDelete(c.id) },
                      ]}
                      trigger={
                        <IconButton label="Ações do comentário" size="sm">
                          <MoreHorizontal size={14} />
                        </IconButton>
                      }
                    />
                  </span>
                )}
              </div>
              {editing === c.id ? (
                <div className="mt-1 space-y-2">
                  <Textarea autoGrow value={draft} onChange={(ev) => setDraft(ev.target.value)} aria-label="Editar comentário" autoFocus />
                  <div className="flex gap-2">
                    <Button
                      size="sm"
                      variant="primary"
                      onClick={async () => {
                        if (await onEdit(c.id, draft)) setEditing(null);
                      }}
                    >
                      Salvar
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => setEditing(null)}>
                      Cancelar
                    </Button>
                  </div>
                </div>
              ) : (
                <div className="mt-0.5 rounded-xl rounded-tl-sm bg-surface px-3 py-2 shadow-card">
                  {c.attachmentId && (
                    <button
                      type="button"
                      data-testid="pin-chip"
                      onClick={() => onOpenPin(c)}
                      className="mb-1.5 inline-flex max-w-full items-center gap-1 rounded-md bg-accent-soft px-1.5 py-0.5 text-xs font-medium text-accent hover:opacity-80"
                    >
                      <MapPin size={11} />
                      <span className="truncate">{attachments.find((a) => a.id === c.attachmentId)?.name ?? "arquivo"}</span>
                      {c.pinTimeSeconds !== null && <span className="font-mono">{formatClock(c.pinTimeSeconds)}</span>}
                    </button>
                  )}
                  {c.pinThumb && (
                    <button type="button" onClick={() => onOpenPin(c)} aria-label="Abrir o ponto marcado no vídeo" className="mb-1.5 block overflow-hidden rounded-lg border border-line">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={c.pinThumb} alt="Quadro do vídeo no ponto marcado" className="block max-h-32 w-full object-cover" />
                    </button>
                  )}
                  <CommentBody body={c.body} people={people} />
                  {attachments.some((a) => a.commentId === c.id) && (
                    <ul className="mt-2 flex flex-wrap gap-1.5" aria-label="Arquivos do comentário" data-testid="comment-files">
                      {attachments
                        .filter((a) => a.commentId === c.id)
                        .map((a) => (
                          <li key={a.id}>
                            <button type="button" onClick={() => onOpenAttachment(a)} className="inline-flex max-w-full items-center gap-1.5 overflow-hidden rounded-lg border border-line bg-surface-2 text-xs hover:bg-surface-3">
                              {isImage(a.mime) ? (
                                // eslint-disable-next-line @next/next/no-img-element
                                <img src={fileUrl(a.id)} alt={a.name} className="size-14 object-cover" />
                              ) : (
                                <span className="grid size-14 place-items-center bg-surface-3 text-ink-3">{isVideo(a.mime) ? <Film size={18} /> : <FileIcon size={18} />}</span>
                              )}
                              <span className="max-w-28 truncate pr-2">{a.name}</span>
                            </button>
                          </li>
                        ))}
                    </ul>
                  )}
                </div>
              )}
              {c.needsAction && (
                <div className="mt-1.5 space-y-1.5" data-testid="comment-action">
                  {c.resolvedAt ? (
                    <div className="rounded-lg bg-success-soft px-2.5 py-1.5 text-xs text-success">
                      <p className="flex flex-wrap items-center gap-1.5 font-medium">
                        <CheckCircle2 size={13} /> Feito por {person(c.resolvedBy)?.name ?? "alguém"} · {ago(c.resolvedAt)}
                        {(mine || canModerate || c.actionAssignee === currentUserId) && (
                          <button type="button" onClick={() => void onReopen(c.id)} className="ml-auto inline-flex items-center gap-1 text-ink-2 underline-offset-2 hover:underline">
                            <RotateCcw size={11} /> Reabrir
                          </button>
                        )}
                      </p>
                      {c.resolutionText && <p className="mt-0.5 whitespace-pre-wrap text-ink">{c.resolutionText}</p>}
                      {c.resolutionUrl && (
                        <a href={c.resolutionUrl} target="_blank" rel="noopener noreferrer" className="mt-0.5 inline-flex items-center gap-1 font-medium text-accent hover:underline">
                          <ExternalLink size={11} /> Ver o que foi feito
                        </a>
                      )}
                    </div>
                  ) : (
                    <div className="rounded-lg bg-warning-soft px-2.5 py-1.5 text-xs text-warning">
                      <p className="flex flex-wrap items-center gap-1.5 font-medium">
                        <CircleDashed size={13} /> Pedido de ação{c.actionAssignee ? ` para ${person(c.actionAssignee)?.name ?? "alguém"}` : ""}: precisa ser feito para fechar a tarefa
                      </p>
                      {resolving === c.id ? (
                        <div className="mt-1.5 space-y-1.5 text-ink">
                          <Textarea autoGrow value={resText} onChange={(ev) => setResText(ev.target.value)} aria-label="Resposta do que foi feito" placeholder="O que foi feito? (opcional)" maxLength={2000} />
                          <input
                            value={resUrl}
                            onChange={(ev) => setResUrl(ev.target.value)}
                            aria-label="Link do que foi feito"
                            placeholder="Link para ver o resultado (opcional)"
                            maxLength={1000}
                            className="h-8 w-full rounded-md border border-line-strong bg-surface px-2 text-sm outline-none focus:border-line-strong"
                          />
                          <div className="flex gap-2">
                            <Button
                              size="sm"
                              variant="primary"
                              onClick={async () => {
                                if (await onResolve(c.id, resText, resUrl)) {
                                  setResolving(null);
                                  setResText("");
                                  setResUrl("");
                                }
                              }}
                            >
                              Marcar como feito
                            </Button>
                            <Button size="sm" variant="ghost" onClick={() => setResolving(null)}>
                              Cancelar
                            </Button>
                          </div>
                        </div>
                      ) : (
                        (mine || canModerate || c.actionAssignee === currentUserId) && (
                          <button type="button" onClick={() => setResolving(c.id)} className="mt-1 rounded-md bg-surface px-2 py-1 font-medium text-ink shadow-card hover:bg-surface-2">
                            Marcar como feito
                          </button>
                        )
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        );
      })}
      <div ref={endRef} />
    </div>
  );
}
