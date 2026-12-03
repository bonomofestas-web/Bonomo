import { Download, ExternalLink, File as FileIcon, Film, ImageIcon, Link2, Paperclip, Trash2, Upload } from "lucide-react";
import { useRef, useState } from "react";
import { addLinkAttachmentAction, deleteAttachmentAction } from "../../routes/list/panel-actions";
import { fileUrl, formatBytes, isImage, isVideo, isViewable } from "../../lib/media";
import { embedThumb, toEmbed } from "../../lib/embed-url";
import type { Attachment, TaskComment } from "../../lib/task-detail";
import { uploadToTask } from "../../lib/upload";
import { enqueueImage, isFastImage, isPendingId, pendingAttachment } from "../../lib/local-media";
import { Button } from "../../ux-repositorio/button";
import { cn } from "../../ux-repositorio/cn";
import { Input } from "../../ux-repositorio/input";
import { useToast } from "../../ux-repositorio/toast";

type Uploading = { id: string; name: string; progress: number };

const PROVIDER_LABEL: Record<string, string> = { "google-drive": "Google Drive", supabase: "Armazenamento F5", r2: "Armazenamento F5", none: "Link" };

export function AttachmentsSection({
  attachments,
  comments,
  taskId,
  workspaceId,
  provider,
  editable,
  onChange,
  onOpen,
  coverUrl,
  onSetCover,
}: {
  attachments: Attachment[];
  comments: TaskComment[];
  taskId: string;
  workspaceId: string;
  provider: "supabase" | "google-drive" | "none";
  editable: boolean;
  onChange: (update: (prev: Attachment[]) => Attachment[]) => void;
  onOpen: (a: Attachment) => void;
  /** F5: capa da tarefa (thumbnail no Kanban) */
  coverUrl?: string | null;
  onSetCover?: (url: string | null) => void;
}) {
  const toast = useToast();
  const input = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState<Uploading[]>([]);
  const [over, setOver] = useState(false);
  const [linkOpen, setLinkOpen] = useState(false);
  const [linkUrl, setLinkUrl] = useState("");

  const blocked = provider === "none";

  async function uploadAll(files: File[]) {
    if (blocked) return;
    // F5: imagens aparecem na hora (cópia local) e sobem em paralelo, em segundo plano
    const images = files.filter((f) => isFastImage(f));
    for (const file of images) {
      const q = await enqueueImage({
        file,
        workspaceId,
        taskId,
        onDone: (r) => {
          onChange((prev) => {
            const rest = prev.filter((a) => a.id !== q.localId);
            return r.ok ? (rest.some((a) => a.id === r.attachment.id) ? rest : [...rest, r.attachment]) : rest;
          });
          if (!r.ok) toast.show({ title: "Não foi possível enviar", description: r.error, tone: "error" });
        },
      });
      onChange((prev) => [...prev, pendingAttachment(q.localId, taskId, q.file, null)]);
    }
    for (const file of files.filter((f) => !images.includes(f))) {
      const uid = crypto.randomUUID();
      setUploading((u) => [...u, { id: uid, name: file.name, progress: 0 }]);
      const r = await uploadToTask({
        file,
        workspaceId,
        taskId,
        provider,
        onProgress: (f) => setUploading((u) => u.map((x) => (x.id === uid ? { ...x, progress: f } : x))),
      });
      setUploading((u) => u.filter((x) => x.id !== uid));
      if (r.ok) onChange((prev) => (prev.some((a) => a.id === r.attachment.id) ? prev : [...prev, r.attachment]));
      else toast.show({ title: "Não foi possível enviar", description: r.error, tone: "error" });
    }
  }

  async function addLink(raw = linkUrl) {
    const url = raw.trim();
    const r = await addLinkAttachmentAction(workspaceId, taskId, /^https?:\/\//i.test(url) ? url : `https://${url}`);
    if (!r.ok) return toast.show({ title: r.error, tone: "error" });
    onChange((prev) => [...prev, r.attachment]);
    setLinkUrl("");
    setLinkOpen(false);
  }

  async function remove(a: Attachment) {
    const r = await deleteAttachmentAction(workspaceId, a.id);
    if (!r.ok) return toast.show({ title: r.error, tone: "error" });
    onChange((prev) => prev.filter((x) => x.id !== a.id));
    // imagem que era a capa saiu: a tarefa fica sem capa (em vez de uma imagem quebrada no Quadro)
    if (onSetCover && coverUrl === `/api/files/${a.id}`) onSetCover(null);
  }

  const pinCount = (id: string) => comments.filter((c) => c.attachmentId === id).length;

  return (
    <section
      aria-label="Anexos"
      className={cn("space-y-2 rounded-xl border border-transparent transition-colors", over && "border-accent bg-accent-soft/40 p-2")}
      onDragOver={(e) => {
        if (!editable || !e.dataTransfer.types.includes("Files")) return;
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      // colar um link (Ctrl+V) com a área de anexos em foco já cria o anexo
      tabIndex={-1}
      onPaste={(e) => {
        if (!editable || (e.target as HTMLElement).closest("input, textarea, [contenteditable='true']")) return;
        const text = e.clipboardData.getData("text/plain").trim();
        if (!text || /\s/.test(text) || !/^(https?:\/\/|www\.)/i.test(text)) return;
        e.preventDefault();
        void addLink(text);
      }}
      onDrop={(e) => {
        if (!editable) return;
        e.preventDefault();
        setOver(false);
        void uploadAll(Array.from(e.dataTransfer.files));
      }}
    >
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-semibold">Anexos</h3>
        {editable && (
          <div className="flex gap-1">
            <Button size="sm" variant="ghost" leftIcon={<Upload size={13} />} onClick={() => input.current?.click()} disabled={blocked}>
              Enviar arquivo
            </Button>
            <Button size="sm" variant="ghost" leftIcon={<Paperclip size={13} />} onClick={() => setLinkOpen((o) => !o)}>
              Adicionar link
            </Button>
            <input
              ref={input}
              type="file"
              multiple
              hidden
              aria-label="Escolher arquivos"
              onChange={(e) => {
                void uploadAll(Array.from(e.target.files ?? []));
                e.target.value = "";
              }}
            />
          </div>
        )}
      </div>

      {editable && blocked && (
        <p className="rounded-lg bg-warning-soft px-3 py-2 text-xs text-warning" data-testid="drive-required">
          Esta unidade ainda não tem Google Drive vinculado. O Master conecta a conta em Diretoria, Aplicativos, Projetos. Você ainda pode adicionar
          links.
        </p>
      )}
      {editable && !blocked && (
        <p className="text-xs text-ink-3">
          {provider === "google-drive"
            ? "Arraste arquivos até aqui. Eles vão para o Google Drive da unidade."
            : "Arraste arquivos até aqui. Eles ficam guardados no armazenamento do F5 (até 500 MB cada). Conecte o Google Drive da unidade para guardar na sua conta."}
        </p>
      )}

      {linkOpen && (
        <form
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            void addLink();
          }}
        >
          <Input autoFocus size="sm" aria-label="Link do anexo" placeholder="Cole o link (Google Drive, Figma, etc.)" value={linkUrl} onChange={(e) => setLinkUrl(e.target.value)} />
          <Button size="sm" variant="primary" type="submit" disabled={!linkUrl.trim()}>
            Adicionar
          </Button>
        </form>
      )}

      {uploading.map((u) => (
        <div key={u.id} className="rounded-lg border border-line px-3 py-2 text-sm" data-testid="uploading">
          <div className="flex justify-between">
            <span className="truncate">{u.name}</span>
            <span className="text-xs text-ink-3">Enviando…</span>
          </div>
          <div className="mt-1.5 h-1 overflow-hidden rounded-full bg-surface-3">
            <div className="h-full rounded-full bg-accent transition-all" style={{ width: `${Math.max(8, u.progress * 100)}%` }} />
          </div>
        </div>
      ))}

      {attachments.length === 0 && uploading.length === 0 && !linkOpen && (
        <p className="rounded-xl border border-dashed border-line px-4 py-3 text-sm text-ink-3">
          {editable ? "Arraste arquivos até aqui ou adicione um link (Drive, YouTube, Figma…). Links abrem dentro do F5 e aceitam comentários." : "Nenhum anexo."}
        </p>
      )}

      <div className="space-y-1.5">
        {attachments.map((a) => {
          const embed = a.kind === "link" ? toEmbed(a.url ?? "") : null;
          const thumb = embed ? embedThumb(embed) : null;
          const viewable = isViewable(a) || !!embed;
          const pins = pinCount(a.id);
          const sending = isPendingId(a.id);
          const label = sending ? "Enviando…" : a.kind === "link" ? (embed?.provider ?? (a.provider === "google-drive" ? "Google Drive" : "Link")) : PROVIDER_LABEL[a.provider ?? "none"];
          return (
            <div key={a.id} data-testid="attachment" className="group/att flex items-center gap-3 rounded-lg border border-line px-3 py-2">
              <span className="grid size-10 shrink-0 place-items-center overflow-hidden rounded-md bg-surface-2 text-ink-3">
                {a.kind === "file" && isImage(a.mime) ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={fileUrl(a.id)} alt="" loading="lazy" className="size-full object-cover" />
                ) : a.kind === "file" && isVideo(a.mime) ? (
                  <Film size={18} />
                ) : thumb ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={thumb} alt="" loading="lazy" className="size-full object-cover" />
                ) : embed?.isVideo ? (
                  <Film size={18} />
                ) : a.kind === "link" ? (
                  <Link2 size={16} />
                ) : (
                  <FileIcon size={18} />
                )}
              </span>
              <div className="min-w-0 flex-1">
                {viewable ? (
                  <button type="button" onClick={() => onOpen(a)} className="block max-w-full truncate text-left text-sm font-medium hover:text-accent">
                    {a.name}
                  </button>
                ) : (
                  <a href={a.kind === "link" ? (a.url ?? "#") : fileUrl(a.id)} target="_blank" rel="noopener noreferrer" className="block truncate text-sm font-medium hover:text-accent">
                    {a.name}
                  </a>
                )}
                <p className="text-xs text-ink-3">
                  {label}
                  {a.size ? ` · ${formatBytes(a.size)}` : ""}
                  {pins > 0 ? ` · ${pins} ${pins === 1 ? "comentário" : "comentários"} no arquivo` : ""}
                </p>
              </div>
              {sending ? null : a.kind === "file" ? (
                <a href={fileUrl(a.id, true)} aria-label={`Baixar ${a.name}`} className="rounded p-1.5 text-ink-3 hover:bg-surface-2">
                  <Download size={14} />
                </a>
              ) : (
                <a href={a.url ?? "#"} target="_blank" rel="noopener noreferrer" aria-label={`Abrir ${a.name}`} className="rounded p-1.5 text-ink-3 hover:bg-surface-2">
                  <ExternalLink size={14} />
                </a>
              )}
              {onSetCover && !sending && (a.kind === "file" ? isImage(a.mime) : !!thumb) && (() => {
                const url = a.kind === "file" ? `/api/files/${a.id}` : (thumb as string);
                const isCover = coverUrl === url;
                return (
                  <button
                    type="button"
                    onClick={() => onSetCover(isCover ? null : url)}
                    title={isCover ? "Remover capa" : "Usar como capa no Quadro"}
                    aria-label={isCover ? "Remover capa" : "Usar como capa"}
                    className={cn("rounded p-1.5 hover:bg-surface-2", isCover ? "text-accent" : "text-ink-3 opacity-0 group-hover/att:opacity-100 focus-visible:opacity-100")}
                  >
                    <ImageIcon size={14} />
                  </button>
                );
              })()}
              {editable && !sending && (
                <button
                  type="button"
                  aria-label={`Remover ${a.name}`}
                  onClick={() => void remove(a)}
                  className="rounded p-1.5 text-ink-3 opacity-0 group-hover/att:opacity-100 hover:bg-danger-soft hover:text-danger focus-visible:opacity-100"
                >
                  <Trash2 size={14} />
                </button>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}
