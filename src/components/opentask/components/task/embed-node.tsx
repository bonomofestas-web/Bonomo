import { mergeAttributes, Node } from "@tiptap/react";
import { NodeViewWrapper, ReactNodeViewRenderer, type ReactNodeViewProps } from "@tiptap/react";
import { ExternalLink, Link2, MessageSquarePlus, Trash2 } from "lucide-react";
import { useRef, useState } from "react";
import { isAllowedEmbedSrc, toEmbed } from "../../lib/embed-url";

export type EmbedNodeOptions = {
  /** "Comentar": anexa o link à tarefa e abre no visualizador do F5 */
  onComment?: (url: string) => void;
};

/**
 * Bloco de incorporação (Drive, YouTube, Figma...). No HTML salvo vira um `div[data-embed]` com o link
 * original; o iframe só existe na tela e só para domínios da lista fechada (lib/embed-url.ts).
 */
export const EmbedNode = Node.create<EmbedNodeOptions>({
  name: "embed",
  group: "block",
  atom: true,
  draggable: true,
  selectable: true,

  addOptions() {
    return { onComment: undefined };
  },

  addAttributes() {
    return {
      url: { default: null },
      src: { default: null },
      height: { default: null },
    };
  },

  parseHTML() {
    return [
      {
        tag: "div[data-embed]",
        getAttrs: (el) => {
          const node = el as HTMLElement;
          const url = node.getAttribute("data-url") ?? "";
          const info = toEmbed(url);
          // só aceita o que a lista fechada reconhece; o src é sempre recalculado a partir do link
          if (!info || !isAllowedEmbedSrc(info.src)) return false;
          const h = Number(node.getAttribute("data-height"));
          return { url: info.url, src: info.src, height: Number.isFinite(h) && h >= 160 && h <= 1600 ? h : null };
        },
      },
    ];
  },

  renderHTML({ HTMLAttributes }) {
    const { url, height } = HTMLAttributes as { url?: string; height?: number | null };
    return ["div", mergeAttributes({ "data-embed": "", "data-url": url ?? "", ...(height ? { "data-height": String(height) } : {}) }), url ?? ""];
  },

  addNodeView() {
    return ReactNodeViewRenderer(EmbedView);
  },
});

function EmbedView({ node, updateAttributes, deleteNode, editor, extension, selected, getPos }: ReactNodeViewProps) {
  const url = String(node.attrs.url ?? "");
  const info = toEmbed(url);
  const box = useRef<HTMLDivElement>(null);
  const [dragging, setDragging] = useState(false);
  const editable = editor.isEditable;
  const onComment = (extension.options as EmbedNodeOptions).onComment;

  if (!info || !isAllowedEmbedSrc(info.src)) {
    return (
      <NodeViewWrapper className="my-2">
        <a href={url} target="_blank" rel="noopener noreferrer" className="text-accent underline">
          {url}
        </a>
      </NodeViewWrapper>
    );
  }

  const height: number | null = node.attrs.height ? Number(node.attrs.height) : null;
  const videoAspect = info.isVideo && !height;

  const startResize = (e: React.PointerEvent) => {
    if (!editable) return;
    e.preventDefault();
    const startY = e.clientY;
    const startH = box.current?.getBoundingClientRect().height ?? info.height;
    setDragging(true);
    const move = (ev: PointerEvent) => {
      const h = Math.round(Math.max(160, Math.min(1600, startH + ev.clientY - startY)));
      if (box.current) {
        box.current.style.height = `${h}px`;
        box.current.style.aspectRatio = "auto";
      }
    };
    const up = (ev: PointerEvent) => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      setDragging(false);
      updateAttributes({ height: Math.round(Math.max(160, Math.min(1600, startH + ev.clientY - startY))) });
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };

  const toLink = () => {
    const pos = typeof getPos === "function" ? getPos() : null;
    if (typeof pos !== "number") return;
    editor
      .chain()
      .focus()
      .deleteRange({ from: pos, to: pos + node.nodeSize })
      .insertContentAt(pos, { type: "paragraph", content: [{ type: "text", text: url, marks: [{ type: "link", attrs: { href: url } }] }] })
      .run();
  };

  return (
    <NodeViewWrapper className="my-3" data-drag-handle>
      <div className={`overflow-hidden rounded-xl border bg-surface-2 ${selected ? "border-accent" : "border-line"}`} contentEditable={false}>
        <div className="flex items-center gap-2 border-b border-line bg-surface px-3 py-1.5 text-xs text-ink-3">
          <span className="font-semibold text-ink-2">{info.provider}</span>
          <span className="min-w-0 flex-1 truncate">{url}</span>
          {onComment && (
            <button type="button" onClick={() => onComment(url)} className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 hover:bg-surface-2 hover:text-ink" title="Anexar à tarefa e comentar em cima">
              <MessageSquarePlus size={13} /> Comentar
            </button>
          )}
          <a href={url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 hover:bg-surface-2 hover:text-ink" title="Abrir original">
            <ExternalLink size={13} /> Abrir
          </a>
          {editable && (
            <>
              <button type="button" onClick={toLink} className="grid size-6 place-items-center rounded hover:bg-surface-2 hover:text-ink" title="Manter só como link" aria-label="Manter só como link">
                <Link2 size={13} />
              </button>
              <button type="button" onClick={() => deleteNode()} className="grid size-6 place-items-center rounded hover:bg-danger-soft hover:text-danger" title="Remover incorporação" aria-label="Remover incorporação">
                <Trash2 size={13} />
              </button>
            </>
          )}
        </div>
        <div ref={box} className="relative w-full bg-black/5" style={videoAspect ? { aspectRatio: "16 / 9" } : { height: height ?? info.height }}>
          <iframe
            title={info.provider}
            src={info.src}
            loading="lazy"
            referrerPolicy="strict-origin-when-cross-origin"
            sandbox="allow-scripts allow-same-origin allow-popups allow-presentation allow-forms"
            allow="autoplay; fullscreen; picture-in-picture; clipboard-write; encrypted-media"
            allowFullScreen
            className="absolute inset-0 size-full border-0"
            style={{ pointerEvents: dragging ? "none" : undefined }}
          />
        </div>
        {editable && (
          <div
            role="separator"
            aria-label="Ajustar altura"
            title="Arraste para ajustar a altura"
            onPointerDown={startResize}
            className="h-2.5 cursor-row-resize bg-surface hover:bg-surface-3"
          />
        )}
      </div>
      {info.kind === "drive" || info.kind === "docs" || info.kind === "sheets" || info.kind === "slides" || info.kind === "drive-folder" ? (
        <p className="mt-1 text-[11px] text-ink-3" contentEditable={false}>
          Se não aparecer, compartilhe o arquivo no Google como "Qualquer pessoa com o link".
        </p>
      ) : null}
    </NodeViewWrapper>
  );
}
