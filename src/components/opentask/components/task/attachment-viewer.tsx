import { FloatingFocusManager, FloatingNode, FloatingOverlay, FloatingPortal, useDismiss, useFloating, useFloatingNodeId, useInteractions } from "@floating-ui/react";
import { Check, CloudDownload, Crosshair, Download, ExternalLink, MapPin, MessageSquarePlus, RotateCcw, X } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent, type MouseEvent } from "react";
import { toEmbed, type EmbedInfo } from "../../lib/embed-url";
import { fileUrl, formatClock, isImage, isPdf, isVideo } from "../../lib/media";
import type { Attachment, TaskComment } from "../../lib/task-detail";
import type { Person } from "../../lib/tasks-logic";
import { Button, IconButton } from "../../ux-repositorio/button";
import { cn } from "../../ux-repositorio/cn";
import { withLayerTree } from "../../ux-repositorio/modal";
import { Select } from "../../ux-repositorio/select";
import { CommentBody } from "./comment-body";

export type PinDraft = { x?: number; y?: number; time?: number; thumb?: string };

/** Posição numerada de cada comentário-pin de um anexo (ordem de criação). */
export function pinNumbers(attachmentId: string, comments: TaskComment[]): Map<string, number> {
  const pins = comments.filter((c) => c.attachmentId === attachmentId).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  return new Map(pins.map((c, i) => [c.id, i + 1]));
}

function PinDot({ n, selected, done, onClick, style }: { n: number; selected: boolean; done?: boolean; onClick: () => void; style: React.CSSProperties }) {
  return (
    <button
      type="button"
      data-testid="pin"
      aria-label={`Pin ${n}${done ? " (feito)" : ""}`}
      data-done={done ? "true" : undefined}
      onClick={(e) => {
        e.stopPropagation();
        onClick();
      }}
      className={cn(
        "absolute z-10 grid size-7 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full border-2 border-white bg-accent text-xs font-bold text-white shadow-pop",
        done && "bg-success",
        selected && "scale-125 ring-2 ring-white",
      )}
      style={style}
    >
      {done ? <Check size={14} strokeWidth={3} /> : n}
    </button>
  );
}

/** "1:23" / "01:02:03" / "83" → segundos; null se vazio ou inválido. */
function parseClock(v: string): number | null {
  const t = v.trim();
  if (!t) return null;
  if (!/^\d{1,2}(:\d{1,2}){0,2}$/.test(t)) return null;
  return t.split(":").reduce((acc, p) => acc * 60 + Number(p), 0);
}

/**
 * Controle do player incorporado (YouTube e Vimeo) por postMessage: lê o tempo atual e a duração,
 * pausa e pula para um instante. Drive e outros não expõem o player, então ficam sem tempo automático.
 */
function useEmbedPlayer(embed: EmbedInfo | null, frame: React.RefObject<HTMLIFrameElement | null>) {
  const [now, setNow] = useState(0);
  const [duration, setDuration] = useState(0);
  const origin = embed?.kind === "youtube" ? "https://www.youtube.com" : embed?.kind === "vimeo" ? "https://player.vimeo.com" : null;

  const post = useCallback(
    (msg: unknown) => {
      if (!origin) return;
      frame.current?.contentWindow?.postMessage(typeof msg === "string" ? msg : JSON.stringify(msg), origin);
    },
    [frame, origin],
  );

  useEffect(() => {
    if (!embed?.canTime || !origin) return;
    const onMsg = (e: MessageEvent) => {
      if (e.origin !== origin || e.source !== frame.current?.contentWindow) return;
      let d: Record<string, unknown>;
      try {
        d = (typeof e.data === "string" ? JSON.parse(e.data) : e.data) as Record<string, unknown>;
      } catch {
        return;
      }
      if (embed.kind === "youtube") {
        const info = d.info as { currentTime?: number; duration?: number } | undefined;
        if (info && typeof info.currentTime === "number") setNow(info.currentTime);
        if (info && typeof info.duration === "number" && info.duration > 0) setDuration(info.duration);
      } else {
        if (d.event === "ready") {
          post({ method: "addEventListener", value: "timeupdate" });
          post({ method: "getDuration" });
        }
        const data = d.data as { seconds?: number; duration?: number } | undefined;
        if (d.event === "timeupdate" && data) {
          if (typeof data.seconds === "number") setNow(data.seconds);
          if (typeof data.duration === "number") setDuration(data.duration);
        }
        if (d.method === "getDuration" && typeof d.value === "number") setDuration(d.value);
      }
    };
    window.addEventListener("message", onMsg);
    return () => window.removeEventListener("message", onMsg);
  }, [embed, origin, frame, post]);

  /** chamado no onLoad do iframe: pede ao player para começar a mandar o tempo */
  const onLoad = useCallback(() => {
    if (!embed?.canTime) return;
    if (embed.kind === "youtube") post({ event: "listening", id: 1, channel: "widget" });
    else {
      post({ method: "addEventListener", value: "timeupdate" });
      post({ method: "getDuration" });
    }
  }, [embed, post]);

  const pause = useCallback(() => {
    if (embed?.kind === "youtube") post({ event: "command", func: "pauseVideo", args: [] });
    else if (embed?.kind === "vimeo") post({ method: "pause" });
  }, [embed, post]);

  const seek = useCallback(
    (t: number) => {
      if (embed?.kind === "youtube") {
        post({ event: "command", func: "seekTo", args: [t, true] });
        post({ event: "command", func: "pauseVideo", args: [] });
      } else if (embed?.kind === "vimeo") {
        post({ method: "setCurrentTime", value: t });
        post({ method: "pause" });
      }
      setNow(t);
    },
    [embed, post],
  );

  return { now, duration, onLoad, pause, seek };
}

function AttachmentViewerInner({
  attachment,
  comments,
  people,
  initialPinId,
  currentUserId,
  editable,
  defaultAssigneeId,
  onAddPin,
  onResolve,
  onReopen,
  onClose,
  onImportCopy,
}: {
  attachment: Attachment;
  comments: TaskComment[];
  people: Person[];
  initialPinId?: string | null;
  currentUserId: string;
  editable: boolean;
  /** responsável sugerido para os ajustes (o da tarefa, se houver) */
  defaultAssigneeId: string | null;
  onAddPin: (pin: PinDraft, body: string, assigneeId: string | null) => Promise<boolean>;
  onResolve: (id: string, text: string, url: string) => Promise<boolean>;
  onReopen: (id: string) => Promise<boolean>;
  onClose: () => void;
  /** Drive por link: traz uma cópia para o F5 (o visualizador passa a mostrar a cópia) */
  onImportCopy?: () => Promise<boolean>;
}) {
  const nodeId = useFloatingNodeId();
  const { refs, context } = useFloating({ nodeId, open: true, onOpenChange: (o) => !o && onClose() });
  // Esc fecha só este visualizador (janela filha); com um comentário em rascunho, o Esc cancela o rascunho primeiro
  const dismiss = useDismiss(context, { outsidePress: false });
  const { getFloatingProps } = useInteractions([dismiss]);
  // anexo de link reconhecido (Drive, YouTube...): mostrado dentro do F5, com comentários em cima
  const embed = useMemo(() => (attachment.kind === "link" ? toEmbed(attachment.url ?? "") : null), [attachment.kind, attachment.url]);
  const synced = !!embed?.canTime;
  const image = !embed && isImage(attachment.mime);
  const video = !embed && isVideo(attachment.mime);
  const videoRef = useRef<HTMLVideoElement>(null);
  const frameRef = useRef<HTMLIFrameElement>(null);
  const player = useEmbedPlayer(embed, frameRef);
  const [fileDuration, setDuration] = useState(0);
  const [fileNow, setNow] = useState(0);
  const duration = synced ? player.duration : fileDuration;
  const now = synced ? player.now : fileNow;
  const [manualTime, setManualTime] = useState("");
  const [importing, setImporting] = useState(false);
  const [markMode, setMarkMode] = useState(false);
  const [draft, setDraft] = useState<PinDraft | null>(null);
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const [selected, setSelected] = useState<string | null>(initialPinId ?? null);
  const [assignee, setAssignee] = useState<string>(defaultAssigneeId ?? "none");
  const [filter, setFilter] = useState<"all" | "open" | "done">("all");
  const [resolving, setResolving] = useState<string | null>(null);
  const [resText, setResText] = useState("");

  const numbers = useMemo(() => pinNumbers(attachment.id, comments), [attachment.id, comments]);
  const pins = useMemo(
    () =>
      comments
        .filter((c) => c.attachmentId === attachment.id)
        .sort((a, b) => (a.pinTimeSeconds ?? 0) - (b.pinTimeSeconds ?? 0) || a.createdAt.localeCompare(b.createdAt)),
    [comments, attachment.id],
  );
  const nextNumber = numbers.size + 1;
  const openCount = pins.filter((c) => c.needsAction && !c.resolvedAt).length;
  const shownPins = pins.filter((c) => filter === "all" || (filter === "open" ? !c.resolvedAt && c.needsAction : !!c.resolvedAt));

  function seek(t: number | null) {
    if (synced && t !== null) return player.seek(t);
    const v = videoRef.current;
    if (!v || t === null) return;
    v.pause();
    v.currentTime = t;
  }

  function selectPin(c: TaskComment) {
    setSelected(c.id);
    if (video || synced) seek(c.pinTimeSeconds);
  }

  /** miniatura do quadro atual do vídeo (JPEG pequeno); vazio se o navegador não deixar */
  function captureFrame(): string | undefined {
    const v = videoRef.current;
    if (!v || !v.videoWidth) return undefined;
    try {
      const w = 320;
      const c = document.createElement("canvas");
      c.width = w;
      c.height = Math.round((v.videoHeight / v.videoWidth) * w);
      c.getContext("2d")?.drawImage(v, 0, 0, c.width, c.height);
      const url = c.toDataURL("image/jpeg", 0.7);
      return url.length <= 60_000 ? url : undefined;
    } catch {
      return undefined;
    }
  }

  function startDraft(d: PinDraft) {
    if (video) {
      videoRef.current?.pause();
      d = { ...d, thumb: captureFrame() };
    }
    if (synced) player.pause();
    setDraft(d);
    setSelected(null);
  }

  function onImageClick(e: MouseEvent<HTMLElement>) {
    const r = e.currentTarget.getBoundingClientRect();
    startDraft({ x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height });
  }

  function onVideoClick(e: MouseEvent<HTMLElement>) {
    const r = e.currentTarget.getBoundingClientRect();
    const time = synced ? player.now : embed ? undefined : (videoRef.current?.currentTime ?? 0);
    startDraft({ x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height, ...(time !== undefined ? { time } : {}) });
    setMarkMode(false);
  }

  async function send() {
    if (!draft || !text.trim() || sending) return;
    // link sem player controlável (ex.: vídeo do Drive): o instante é digitado
    const typed = embed && !synced ? parseClock(manualTime) : null;
    const pin = typed !== null ? { ...draft, time: typed } : draft;
    setSending(true);
    const ok = await onAddPin(pin, text.trim(), assignee === "none" ? null : assignee);
    setSending(false);
    if (ok) {
      setDraft(null);
      setText("");
    }
  }

  function onKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    if (e.key !== "Escape") return;
    if (draft) {
      e.stopPropagation(); // consome o Esc: só cancela o rascunho
      setDraft(null);
      setText("");
    }
  }

  const visiblePins = shownPins.filter(
    (c) => c.pinX !== null && c.pinY !== null && (image || (embed && !synced) || (c.pinTimeSeconds !== null && Math.abs(c.pinTimeSeconds - now) <= 2.5)),
  );
  const frameSrc = embed ? (embed.kind === "youtube" && typeof window !== "undefined" ? `${embed.src}&origin=${encodeURIComponent(window.location.origin)}` : embed.src) : "";

  return (
    <FloatingNode id={nodeId}>
    <FloatingPortal>
      <FloatingOverlay lockScroll className="z-[2065] flex bg-black/85 animate-fade">
        <FloatingFocusManager context={context}>
        <div
          role="dialog"
          aria-label={`Visualizar ${attachment.name}`}
          aria-modal="true"
          tabIndex={-1}
          ref={refs.setFloating}
          {...getFloatingProps({ onKeyDown })}
          className="flex h-full w-full outline-none"
        >
          {/* palco */}
          <div className="flex min-w-0 flex-1 flex-col">
            <header className="flex items-center gap-3 px-5 py-3 text-white">
              <p className="min-w-0 flex-1 truncate text-sm font-semibold">{attachment.name}</p>
              {embed && embed.driveId && embed.kind === "drive" && onImportCopy && editable && (
                <button
                  type="button"
                  disabled={importing}
                  onClick={async () => {
                    setImporting(true);
                    await onImportCopy();
                    setImporting(false);
                  }}
                  title="Copia o arquivo para o F5 e libera comentários com o tempo exato do vídeo"
                  className="inline-flex h-8 items-center gap-1.5 rounded-ui px-2.5 text-sm hover:bg-white/10 disabled:opacity-60"
                >
                  <CloudDownload size={15} /> {importing ? "Trazendo cópia…" : "Trazer cópia para o F5"}
                </button>
              )}
              {attachment.kind === "link" ? (
                <a href={attachment.url ?? "#"} target="_blank" rel="noopener noreferrer" className="inline-flex h-8 items-center gap-1.5 rounded-ui px-2.5 text-sm hover:bg-white/10">
                  <ExternalLink size={15} /> Abrir original
                </a>
              ) : (
                <a href={fileUrl(attachment.id, true)} aria-label="Baixar arquivo" className="inline-flex h-8 items-center gap-1.5 rounded-ui px-2.5 text-sm hover:bg-white/10">
                  <Download size={15} /> Baixar
                </a>
              )}
              <IconButton label="Fechar visualizador" onClick={onClose} className="text-white hover:bg-white/10 hover:text-white">
                <X size={18} />
              </IconButton>
            </header>

            <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-3 px-5 pb-5">
              {image && (
                <div data-testid="pin-stage" className="relative inline-block max-h-full max-w-full cursor-crosshair" onClick={onImageClick}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={fileUrl(attachment.id)} alt={attachment.name} draggable={false} className="block max-h-[calc(100vh-6.5rem)] max-w-full rounded-lg object-contain select-none" />
                  {visiblePins.map((c) => (
                    <PinDot key={c.id} n={numbers.get(c.id) ?? 0} selected={selected === c.id} done={!!c.resolvedAt} onClick={() => selectPin(c)} style={{ left: `${(c.pinX ?? 0) * 100}%`, top: `${(c.pinY ?? 0) * 100}%` }} />
                  ))}
                  {draft && draft.x !== undefined && draft.y !== undefined && (
                    <span className="absolute z-10 grid size-7 -translate-x-1/2 -translate-y-1/2 animate-pulse place-items-center rounded-full border-2 border-white bg-danger text-xs font-bold text-white" style={{ left: `${draft.x * 100}%`, top: `${draft.y * 100}%` }}>
                      {nextNumber}
                    </span>
                  )}
                </div>
              )}

              {embed && (
                <>
                  <div data-testid="pin-stage" className={cn("relative w-full", embed.isVideo ? "max-w-5xl" : "h-full max-w-6xl")} style={embed.isVideo ? { aspectRatio: "16 / 9", maxHeight: "calc(100vh - 12rem)" } : undefined}>
                    <iframe
                      ref={frameRef}
                      title={attachment.name}
                      src={frameSrc}
                      onLoad={player.onLoad}
                      referrerPolicy="strict-origin-when-cross-origin"
                      sandbox="allow-scripts allow-same-origin allow-popups allow-presentation allow-forms"
                      allow="autoplay; fullscreen; picture-in-picture; clipboard-write; encrypted-media"
                      allowFullScreen
                      className="absolute inset-0 size-full rounded-lg border-0 bg-white"
                    />
                    {markMode && <div data-testid="mark-layer" className={cn("absolute inset-x-0 top-0 cursor-crosshair rounded-lg bg-accent/10 ring-2 ring-accent", embed.isVideo ? "bottom-12" : "bottom-0")} onClick={onVideoClick} />}
                    {visiblePins.map((c) => (
                      <PinDot key={c.id} n={numbers.get(c.id) ?? 0} selected={selected === c.id} done={!!c.resolvedAt} onClick={() => selectPin(c)} style={{ left: `${(c.pinX ?? 0) * 100}%`, top: `${(c.pinY ?? 0) * 100}%` }} />
                    ))}
                    {draft && draft.x !== undefined && draft.y !== undefined && (
                      <span className="absolute z-10 grid size-7 -translate-x-1/2 -translate-y-1/2 animate-pulse place-items-center rounded-full border-2 border-white bg-danger text-xs font-bold text-white" style={{ left: `${draft.x * 100}%`, top: `${draft.y * 100}%` }}>
                        {nextNumber}
                      </span>
                    )}
                  </div>
                  {embed.kind === "drive" && (
                    <p className="text-center text-xs text-white/70">
                      Se não aparecer, compartilhe o arquivo no Google como "Qualquer pessoa com o link". Para comentar com o tempo exato do vídeo, use "Trazer cópia para o F5".
                    </p>
                  )}
                </>
              )}

              {isPdf(attachment.mime) && (
                <iframe title={attachment.name} src={fileUrl(attachment.id)} data-testid="pdf-preview" className="h-full w-full max-w-5xl rounded-lg bg-white" />
              )}

              {video && (
                <>
                  <div data-testid="pin-stage" className="relative inline-block max-h-full max-w-full">
                    <video
                      ref={videoRef}
                      src={fileUrl(attachment.id)}
                      controls
                      preload="metadata"
                      data-testid="video"
                      className="block max-h-[calc(100vh-12rem)] max-w-full rounded-lg bg-black"
                      onLoadedMetadata={(e) => setDuration(Number.isFinite(e.currentTarget.duration) ? e.currentTarget.duration : 0)}
                      onTimeUpdate={(e) => setNow(e.currentTarget.currentTime)}
                      onSeeked={(e) => setNow(e.currentTarget.currentTime)}
                    />
                    {markMode && <div data-testid="mark-layer" className="absolute inset-x-0 top-0 bottom-14 cursor-crosshair rounded-lg bg-accent/10 ring-2 ring-accent" onClick={onVideoClick} />}
                    {visiblePins.map((c) => (
                      <PinDot key={c.id} n={numbers.get(c.id) ?? 0} selected={selected === c.id} done={!!c.resolvedAt} onClick={() => selectPin(c)} style={{ left: `${(c.pinX ?? 0) * 100}%`, top: `${(c.pinY ?? 0) * 100}%` }} />
                    ))}
                    {draft && draft.x !== undefined && draft.y !== undefined && (
                      <span className="absolute z-10 grid size-7 -translate-x-1/2 -translate-y-1/2 animate-pulse place-items-center rounded-full border-2 border-white bg-danger text-xs font-bold text-white" style={{ left: `${draft.x * 100}%`, top: `${draft.y * 100}%` }}>
                        {nextNumber}
                      </span>
                    )}
                  </div>

                  {/* linha do tempo com os instantes comentados */}
                  {/* (a mesma faixa aparece para YouTube/Vimeo, logo abaixo) */}
                  <div className="relative h-6 w-full max-w-3xl rounded-full bg-white/15" aria-label="Instantes comentados" data-testid="pin-track">
                    {duration > 0 &&
                      pins
                        .filter((c) => c.pinTimeSeconds !== null)
                        .map((c) => (
                          <button
                            key={c.id}
                            type="button"
                            aria-label={`Ir para ${formatClock(c.pinTimeSeconds ?? 0)} (pin ${numbers.get(c.id)})`}
                            onClick={() => selectPin(c)}
                            className={cn("absolute top-1/2 grid size-5 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full border border-white bg-accent text-[10px] font-bold text-white", c.resolvedAt && "bg-success", selected === c.id && "ring-2 ring-white")}
                            style={{ left: `${((c.pinTimeSeconds ?? 0) / duration) * 100}%` }}
                          >
                            {numbers.get(c.id)}
                          </button>
                        ))}
                  </div>
                </>
              )}

              {synced && (
                <div className="relative h-6 w-full max-w-5xl rounded-full bg-white/15" aria-label="Instantes comentados" data-testid="pin-track">
                  {duration > 0 &&
                    pins
                      .filter((c) => c.pinTimeSeconds !== null)
                      .map((c) => (
                        <button
                          key={c.id}
                          type="button"
                          aria-label={`Ir para ${formatClock(c.pinTimeSeconds ?? 0)} (pin ${numbers.get(c.id)})`}
                          onClick={() => selectPin(c)}
                          className={cn("absolute top-1/2 grid size-5 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full border border-white bg-accent text-[10px] font-bold text-white", c.resolvedAt && "bg-success", selected === c.id && "ring-2 ring-white")}
                          style={{ left: `${((c.pinTimeSeconds ?? 0) / duration) * 100}%` }}
                        >
                          {numbers.get(c.id)}
                        </button>
                      ))}
                </div>
              )}
            </div>
          </div>

          {/* comentários do arquivo */}
          <aside className="flex w-[340px] shrink-0 flex-col bg-surface" aria-label="Comentários no arquivo">
            <div className="border-b border-line px-4 py-3">
              <h3 className="text-sm font-semibold">
                Comentários no arquivo ({pins.length})
                {openCount > 0 && <span className="ml-2 rounded-full bg-accent-soft px-2 py-0.5 text-xs font-medium text-accent" data-testid="open-adjustments">{openCount} {openCount === 1 ? "ajuste pendente" : "ajustes pendentes"}</span>}
              </h3>
              {pins.length > 0 && (
                <div className="mt-2 flex gap-1" role="group" aria-label="Filtrar ajustes">
                  {(
                    [
                      ["all", "Todos"],
                      ["open", "Pendentes"],
                      ["done", "Feitos"],
                    ] as const
                  ).map(([k, l]) => (
                    <button key={k} type="button" aria-pressed={filter === k} onClick={() => setFilter(k)} className={cn("rounded-full px-2.5 py-0.5 text-xs font-medium", filter === k ? "bg-accent text-accent-ink" : "bg-surface-3 text-ink-2 hover:text-ink")}>
                      {l}
                    </button>
                  ))}
                </div>
              )}
              <p className="mt-0.5 text-xs text-ink-3">
                {image
                  ? "Clique na imagem para comentar em um ponto."
                  : embed && !synced
                    ? "Comente o material ou marque um ponto da tela. Em vídeo, informe o instante."
                    : "Comente em um instante ou marque um ponto do quadro."}
              </p>
            </div>

            {embed && !synced && (
              <div className="flex flex-wrap gap-2 border-b border-line px-4 py-3">
                <Button size="sm" variant="primary" leftIcon={<MessageSquarePlus size={13} />} onClick={() => startDraft({})}>
                  Comentar
                </Button>
                <Button size="sm" variant={markMode ? "primary" : "secondary"} leftIcon={<Crosshair size={13} />} onClick={() => setMarkMode((m) => !m)} aria-pressed={markMode}>
                  Marcar ponto
                </Button>
              </div>
            )}

            {(video || synced) && (
              <div className="flex flex-wrap gap-2 border-b border-line px-4 py-3">
                <Button size="sm" variant="primary" leftIcon={<MapPin size={13} />} onClick={() => startDraft({ time: synced ? player.now : (videoRef.current?.currentTime ?? 0) })}>
                  Comentar em {formatClock(now)}
                </Button>
                <Button size="sm" variant={markMode ? "primary" : "secondary"} leftIcon={<Crosshair size={13} />} onClick={() => setMarkMode((m) => !m)} aria-pressed={markMode}>
                  Marcar no quadro
                </Button>
              </div>
            )}

            {draft && (
              <form
                className="space-y-2 border-b border-line bg-accent-soft/40 px-4 py-3"
                onSubmit={(e) => {
                  e.preventDefault();
                  void send();
                }}
              >
                <p className="text-xs font-semibold text-accent">
                  Novo comentário {draft.x !== undefined ? `(pin ${nextNumber})` : ""}
                  {draft.time !== undefined ? ` em ${formatClock(draft.time)}` : ""}
                </p>
                <textarea
                  autoFocus
                  aria-label="Comentário do pin"
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && !e.shiftKey) {
                      e.preventDefault();
                      void send();
                    }
                  }}
                  rows={3}
                  maxLength={10_000}
                  placeholder="O que precisa ser ajustado aqui?"
                  className="w-full resize-none rounded-ui border border-line-strong bg-surface px-3 py-2 text-sm outline-none focus:border-accent focus:ring-4 focus:ring-accent-soft"
                />
                {embed && !synced && (embed.kind === "drive" || embed.isVideo) && (
                  <label className="flex items-center gap-2 text-xs text-ink-2">
                    <span className="shrink-0">Instante do vídeo</span>
                    <input
                      value={manualTime}
                      onChange={(e) => setManualTime(e.target.value)}
                      placeholder="ex.: 1:23 (opcional)"
                      aria-label="Instante do vídeo"
                      className={cn("h-7 w-32 rounded-ui border bg-surface px-2 text-sm outline-none focus:border-accent", manualTime && parseClock(manualTime) === null ? "border-danger" : "border-line-strong")}
                    />
                  </label>
                )}
                <div className="flex items-center gap-2 text-xs text-ink-2">
                  <span className="shrink-0">Ajuste para</span>
                  <Select
                    value={assignee}
                    onChange={(v) => v && setAssignee(v)}
                    options={[{ value: "none", label: "Só comentário (sem ajuste)" }, ...people.map((p) => ({ value: p.id, label: p.name }))]}
                    ariaLabel="Responsável pelo ajuste"
                    searchable
                  />
                </div>
                <div className="flex gap-2">
                  <Button type="submit" size="sm" variant="primary" loading={sending} disabled={!text.trim()}>
                    Enviar
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => {
                      setDraft(null);
                      setText("");
                    }}
                  >
                    Cancelar
                  </Button>
                </div>
              </form>
            )}

            <ul className="min-h-0 flex-1 space-y-2 overflow-y-auto p-3">
              {pins.length === 0 && !draft && <li className="px-3 py-8 text-center text-sm text-ink-3">Ainda não há comentários neste arquivo.</li>}
              {pins.length > 0 && shownPins.length === 0 && <li className="px-3 py-6 text-center text-sm text-ink-3">Nada neste filtro.</li>}
              {shownPins.map((c) => {
                const author = people.find((p) => p.id === c.authorId);
                const who = people.find((p) => p.id === c.actionAssignee);
                return (
                  <li key={c.id}>
                    <button
                      type="button"
                      data-testid="pin-comment"
                      onClick={() => selectPin(c)}
                      className={cn("w-full rounded-xl border p-3 text-left transition-colors", selected === c.id ? "border-accent bg-accent-soft/50" : "border-line hover:bg-surface-2")}
                    >
                      <div className="mb-1 flex items-center gap-2 text-xs">
                        <span className="grid size-5 place-items-center rounded-full bg-accent text-[10px] font-bold text-white">{numbers.get(c.id)}</span>
                        <span className="font-semibold">{author?.name ?? "Alguém"}</span>
                        {c.pinTimeSeconds !== null && <span className="rounded bg-surface-3 px-1.5 py-px font-mono text-ink-2">{formatClock(c.pinTimeSeconds)}</span>}
                      </div>
                      <CommentBody body={c.body} people={people} />
                    </button>
                    {c.needsAction && (
                      <div className="mt-1 px-1 text-xs" data-testid="pin-action">
                        {c.resolvedAt ? (
                          <p className="flex flex-wrap items-center gap-1.5 text-success">
                            <Check size={12} /> Feito{c.resolutionText ? `: ${c.resolutionText}` : ""}
                            {editable && (
                              <button type="button" onClick={() => void onReopen(c.id)} className="ml-auto inline-flex items-center gap-1 text-ink-2 hover:underline">
                                <RotateCcw size={11} /> Reabrir
                              </button>
                            )}
                          </p>
                        ) : resolving === c.id ? (
                          <form
                            className="space-y-1.5"
                            onSubmit={async (e) => {
                              e.preventDefault();
                              if (await onResolve(c.id, resText.trim(), "")) {
                                setResolving(null);
                                setResText("");
                              }
                            }}
                          >
                            <input autoFocus aria-label="O que foi feito" value={resText} onChange={(e) => setResText(e.target.value)} placeholder="O que foi feito? (opcional)" maxLength={500} className="h-8 w-full rounded-ui border border-line-strong bg-surface px-2 text-sm outline-none focus:border-accent" />
                            <div className="flex gap-1.5">
                              <Button type="submit" size="sm" variant="primary">Confirmar</Button>
                              <Button size="sm" variant="ghost" onClick={() => setResolving(null)}>Cancelar</Button>
                            </div>
                          </form>
                        ) : (
                          <p className="flex flex-wrap items-center gap-1.5 text-ink-2">
                            <span>Ajuste para <b className="font-semibold">{who?.name ?? "alguém"}</b>{c.actionAssignee === currentUserId ? " (você)" : ""}</span>
                            {editable && (
                              <Button size="sm" variant="secondary" className="ml-auto" leftIcon={<Check size={12} />} onClick={() => { setResolving(c.id); setResText(""); }}>
                                Marcar como feito
                              </Button>
                            )}
                          </p>
                        )}
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          </aside>
        </div>
        </FloatingFocusManager>
      </FloatingOverlay>
    </FloatingPortal>
    </FloatingNode>
  );
}

export const AttachmentViewer = withLayerTree(AttachmentViewerInner);
