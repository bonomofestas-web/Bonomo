import { Highlight } from "@tiptap/extension-highlight";
import { TaskItem, TaskList } from "@tiptap/extension-list";
import Image from "@tiptap/extension-image";
import { Table, TableCell, TableHeader, TableRow } from "@tiptap/extension-table";
import { Color, TextStyle } from "@tiptap/extension-text-style";
import { Placeholder } from "@tiptap/extensions";
import { EditorContent, useEditor, type Editor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import {
  AtSign,
  Bold,
  Code,
  Code2,
  Eraser,
  Flag,
  GitBranch,
  Heading1,
  Heading2,
  Heading3,
  Heading4,
  ImagePlus,
  Italic,
  Link2,
  List,
  ListChecks,
  ListOrdered,
  Minus,
  Palette,
  Plus,
  Quote,
  Strikethrough,
  Table2,
  Text,
  Underline as UnderlineIcon,
  type LucideIcon,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { cn } from "../../ux-repositorio/cn";
import { Input } from "../../ux-repositorio/input";
import { toEmbed } from "../../lib/embed-url";
import { EmbedNode } from "./embed-node";
import { Popover } from "../../ux-repositorio/popover";

const plain = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** Texto simples antigo vira parágrafos; HTML (do próprio editor) passa direto. */
export function toEditorHtml(value: string): string {
  const v = value ?? "";
  if (!v.trim()) return "";
  if (/^\s*<(p|h[1-6]|ul|ol|blockquote|pre|hr|img|div|table)\b/i.test(v)) return v;
  return v
    .split(/\n{2,}/)
    .map((para) => `<p>${esc(para).replace(/\n/g, "<br>")}</p>`)
    .join("");
}

/* ───────────── Catálogo de blocos do menu "/" ───────────── */
type Ctx = { askLink: (label: string) => void; pickImage: () => void };
type Cmd = { id: string; group: string; label: string; hint?: string; keywords: string; icon: ReactNode; run: (e: Editor, c: Ctx) => void };

export type EditorActions = Array<{ id: string; label: string; hint?: string; keywords?: string; icon?: ReactNode; consumesLine?: boolean; run: (lineText: string) => void }>;
export type EditorMentions = { people?: Array<{ id: string; name: string }>; tasks?: Array<{ id: string; title: string; href: string }> };

const TEXT_COLORS = [
  { id: "default", label: "Padrão", value: null as string | null },
  { id: "red", label: "Vermelho", value: "#dc3b41" },
  { id: "orange", label: "Laranja", value: "#ec7a1c" },
  { id: "yellow", label: "Amarelo", value: "#b98904" },
  { id: "blue", label: "Azul", value: "#2f6fe0" },
  { id: "purple", label: "Roxo", value: "#7c4ddb" },
  { id: "pink", label: "Rosa", value: "#d9467f" },
  { id: "green", label: "Verde", value: "#25915a" },
  { id: "gray", label: "Cinza", value: "#7a7a8c" },
];
const SOFT = [
  { id: "red", label: "vermelho", bg: "rgba(220, 59, 65, 0.24)", strong: "#dc3b41" },
  { id: "orange", label: "laranja", bg: "rgba(236, 122, 28, 0.24)", strong: "#ec7a1c" },
  { id: "yellow", label: "amarelo", bg: "rgba(217, 164, 6, 0.24)", strong: "#d9a406" },
  { id: "blue", label: "azul", bg: "rgba(47, 111, 224, 0.24)", strong: "#2f6fe0" },
  { id: "purple", label: "roxo", bg: "rgba(124, 77, 219, 0.24)", strong: "#7c4ddb" },
  { id: "pink", label: "rosa", bg: "rgba(217, 70, 127, 0.24)", strong: "#d9467f" },
  { id: "green", label: "verde", bg: "rgba(37, 145, 90, 0.24)", strong: "#25915a" },
  { id: "gray", label: "cinza", bg: "rgba(122, 122, 140, 0.24)", strong: "#7a7a8c" },
];
const SwatchA = ({ color, bg }: { color?: string; bg?: string }) => (
  <span className="grid size-4 place-items-center rounded text-[11px] font-bold leading-none" style={{ color: color ?? "inherit", backgroundColor: bg }}>
    A
  </span>
);

const EMBEDS = ["YouTube", "Vimeo", "Figma", "Loom", "Miro", "Google Drive", "Google Docs", "Google Sheets", "Apresentações Google", "GIPHY", "Site"];

function buildCommands(hasImage: boolean): Cmd[] {
  const g = (group: string, items: Array<Omit<Cmd, "group">>): Cmd[] => items.map((i) => ({ ...i, group }));
  const ic = (I: LucideIcon) => <I size={16} />;
  return [
    ...g("TEXTO", [
      { id: "p", label: "Texto normal", keywords: "texto paragrafo normal", icon: ic(Text), run: (e) => e.chain().focus().setParagraph().run() },
      { id: "ol", label: "Lista numerada", keywords: "lista numerada numeros", icon: ic(ListOrdered), run: (e) => e.chain().focus().toggleOrderedList().run() },
      { id: "h1", label: "Cabeçalho 1", keywords: "titulo h1 heading cabecalho grande", icon: ic(Heading1), run: (e) => e.chain().focus().toggleHeading({ level: 1 }).run() },
      { id: "ul", label: "Lista com marcadores", keywords: "lista marcadores bullet", icon: ic(List), run: (e) => e.chain().focus().toggleBulletList().run() },
      { id: "h2", label: "Cabeçalho 2", keywords: "titulo h2 heading cabecalho medio", icon: ic(Heading2), run: (e) => e.chain().focus().toggleHeading({ level: 2 }).run() },
      { id: "todo", label: "Lista de verificação", keywords: "lista verificação checklist tarefas todo caixinha", icon: ic(ListChecks), run: (e) => e.chain().focus().toggleTaskList().run() },
      { id: "h3", label: "Cabeçalho 3", keywords: "titulo h3 heading cabecalho pequeno", icon: ic(Heading3), run: (e) => e.chain().focus().toggleHeading({ level: 3 }).run() },
      { id: "code", label: "Bloco de código", keywords: "codigo code bloco", icon: ic(Code2), run: (e) => e.chain().focus().toggleCodeBlock().run() },
      { id: "h4", label: "Cabeçalho 4", keywords: "titulo h4 heading cabecalho", icon: ic(Heading4), run: (e) => e.chain().focus().toggleHeading({ level: 4 }).run() },
      { id: "quote", label: "Citação em bloco", keywords: "citacao quote bloco", icon: ic(Quote), run: (e) => e.chain().focus().toggleBlockquote().run() },
    ]),
    ...g("FORMATAÇÃO", [
      { id: "clear", label: "Limpar formato", keywords: "limpar formato remover", icon: ic(Eraser), run: (e) => e.chain().focus().unsetAllMarks().clearNodes().run() },
      { id: "strike", label: "Riscado", keywords: "riscado tachado", icon: ic(Strikethrough), run: (e) => e.chain().focus().toggleStrike().run() },
      { id: "bold", label: "Negrito", keywords: "negrito bold", icon: ic(Bold), run: (e) => e.chain().focus().toggleBold().run() },
      { id: "icode", label: "Código em linha", keywords: "codigo linha inline", icon: ic(Code), run: (e) => e.chain().focus().toggleCode().run() },
      { id: "italic", label: "Itálico", keywords: "italico italic", icon: ic(Italic), run: (e) => e.chain().focus().toggleItalic().run() },
      { id: "underline", label: "Sublinhado", keywords: "sublinhado underline", icon: ic(UnderlineIcon), run: (e) => e.chain().focus().toggleUnderline().run() },
      { id: "link", label: "Link do site", keywords: "link site url", icon: ic(Link2), run: (_e, c) => c.askLink("Link") },
    ]),
    ...g("BLOCOS AVANÇADOS", [
      { id: "hr", label: "Divisor", keywords: "divisor linha separador hr", icon: ic(Minus), run: (e) => e.chain().focus().setHorizontalRule().run() },
      { id: "table", label: "Tabela", keywords: "tabela table colunas linhas", icon: ic(Table2), run: (e) => e.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run() },
      ...(hasImage ? [{ id: "image", label: "Imagem", keywords: "imagem foto figura upload drive", icon: ic(ImagePlus), run: (_e: Editor, c: Ctx) => c.pickImage() }] : []),
    ]),
    ...g("INCORPORAÇÕES", EMBEDS.map((label) => ({ id: `embed-${plain(label)}`, label, keywords: `incorporar embed link ${label}`, icon: ic(Link2), run: (_e: Editor, c: Ctx) => c.askLink(label) }))),
    ...g("CORES DO TEXTO", TEXT_COLORS.map((c) => ({
      id: `color-${c.id}`,
      label: c.label,
      keywords: `cor texto ${c.label}`,
      icon: <SwatchA color={c.value ?? undefined} />,
      run: (e: Editor) => (c.value ? e.chain().focus().setColor(c.value).run() : e.chain().focus().unsetColor().run()),
    }))),
    ...g("DESTAQUES", [
      { id: "hl-none", label: "Remover destaque", keywords: "destaque realce remover", icon: <SwatchA />, run: (e: Editor) => e.chain().focus().unsetHighlight().unsetColor().run() },
      ...SOFT.map((c) => ({
        id: `hl-${c.id}`,
        label: `Realce ${c.label}`,
        keywords: `destaque realce marca-texto ${c.label}`,
        icon: <SwatchA bg={c.bg} />,
        run: (e: Editor) => e.chain().focus().setHighlight({ color: c.bg }).run(),
      })),
    ]),
    ...g("SELOS", [
      { id: "seal-none", label: "Remover selo", keywords: "selo remover", icon: <SwatchA />, run: (e: Editor) => e.chain().focus().unsetHighlight().unsetColor().run() },
      ...SOFT.map((c) => ({
        id: `seal-${c.id}`,
        label: `Selo ${c.label}`,
        keywords: `selo etiqueta ${c.label}`,
        icon: <SwatchA bg={c.strong} color="#fff" />,
        run: (e: Editor) => e.chain().focus().setHighlight({ color: c.strong }).setColor("#ffffff").run(),
      })),
    ]),
  ];
}

function ToolBtn({ label, active, onClick, children }: { label: string; active?: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-label={label}
      aria-pressed={active}
      title={label}
      // mousedown + preventDefault mantém o foco (e a seleção) no texto
      onMouseDown={(e) => e.preventDefault()}
      onClick={onClick}
      className={cn("grid size-7 place-items-center rounded-md text-ink-2 transition-colors hover:bg-surface-3 hover:text-ink", active && "bg-accent-soft text-accent")}
    >
      {children}
    </button>
  );
}

type Menu =
  | { kind: "slash"; from: number; to: number; query: string; left: number; top: number; bottom?: number; maxH: number }
  | { kind: "mention"; from: number; to: number; query: string; left: number; top: number; bottom?: number; maxH: number };
type Item = { key: string; group: string; label: string; hint?: string; icon: ReactNode; run: () => void };

const MENU_W = 560;

/** Limites visíveis (topo e base) do contêiner de rolagem que envolve o editor, para o menu não ser cortado. */
function visibleBounds(el: HTMLElement | null): { top: number; bottom: number } {
  let p = el?.parentElement ?? null;
  while (p) {
    const o = getComputedStyle(p).overflowY;
    if (o === "auto" || o === "scroll") {
      const r = p.getBoundingClientRect();
      return { top: Math.max(0, r.top), bottom: Math.min(window.innerHeight, r.bottom) };
    }
    p = p.parentElement;
  }
  return { top: 0, bottom: window.innerHeight };
}

/**
 * Bloco de notas inteligente (estilo ClickUp/Notion): títulos, listas, caixinhas, tabelas, cores, destaques, imagens
 * coladas (vão para o Google Drive) e menções. "/" abre o menu de blocos; "@" menciona pessoas e tarefas;
 * o "+" ao lado de cada linha abre o mesmo menu.
 */
export function RichEditor({
  value,
  editable,
  placeholder = "Escreva aqui… digite “/” para ver as opções (título, lista, tabela, cores, imagem…) ou “@” para mencionar",
  onChange,
  onBlur,
  onUploadImage,
  actions,
  mentions,
  onEmbedComment,
}: {
  value: string;
  editable: boolean;
  placeholder?: string;
  onChange: (html: string) => void;
  onBlur?: () => void;
  /** Envia a imagem (ex.: para o Google Drive) e devolve o endereço para exibi-la; null se falhar. */
  onUploadImage?: (file: File) => Promise<string | null>;
  /** Ações sobre a própria tarefa disponíveis no menu "/" (atribuir a mim, prioridade, subtarefa…). */
  actions?: EditorActions;
  /** Pessoas e tarefas que podem ser mencionadas com "@". */
  mentions?: EditorMentions;
  /** "Comentar" numa incorporação: anexa o link à tarefa e abre no visualizador. */
  onEmbedComment?: (url: string) => void;
}) {
  const wrap = useRef<HTMLDivElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(0);
  const [menu, setMenu] = useState<Menu | null>(null);
  const [active, setActive] = useState(0);
  const [linkValue, setLinkValue] = useState("");
  const [askLink, setAskLink] = useState<{ label: string; left: number; top: number } | null>(null);
  const [handle, setHandle] = useState<{ top: number; blockEnd: number; emptyAt: number | null } | null>(null);
  const menuRef = useRef(menu);
  const activeRef = useRef(active);
  const uploadRef = useRef(onUploadImage);
  const itemsRef = useRef<Item[]>([]);
  const editorRef = useRef<Editor | null>(null);
  const actionsRef = useRef(actions);
  const mentionsRef = useRef(mentions);
  menuRef.current = menu;
  activeRef.current = active;
  uploadRef.current = onUploadImage;
  actionsRef.current = actions;
  mentionsRef.current = mentions;
  const embedCommentRef = useRef(onEmbedComment);
  embedCommentRef.current = onEmbedComment;

  const insertImages = useCallback(async (files: File[]) => {
    const ed = editorRef.current;
    const up = uploadRef.current;
    if (!ed || !up) return;
    // F5: a imagem entra na hora com a cópia local (blob:) e é trocada pelo endereço final quando o envio termina.
    // Enquanto houver blob: no conteúdo, o onChange não é disparado (a descrição nunca é salva com endereço local).
    const swap = (from: string, to: string | null) => {
      const e = editorRef.current;
      if (!e) return;
      const { tr } = e.state;
      let changed = false;
      e.state.doc.descendants((node, pos) => {
        if (node.type.name === "image" && node.attrs.src === from) {
          if (to) tr.setNodeMarkup(pos, undefined, { ...node.attrs, src: to });
          else tr.delete(pos, pos + node.nodeSize);
          changed = true;
        }
      });
      if (changed) e.view.dispatch(tr);
    };
    for (const file of files) {
      const local = URL.createObjectURL(file);
      ed.chain().focus().setImage({ src: local, alt: file.name }).run();
      setUploading((n) => n + 1);
      void up(file).then((src) => {
        setUploading((n) => n - 1);
        if (!src) return swap(local, null);
        // pré-carrega o endereço final antes da troca (sem piscar)
        const img = new window.Image();
        const done = () => swap(local, src);
        img.onload = done;
        img.onerror = done;
        img.src = src;
      });
    }
  }, []);

  /* ── itens do menu atual ── */
  const items: Item[] = (() => {
    if (!menu) return [];
    const q = plain(menu.query.trim());
    const ed = editorRef.current;
    if (!ed) return [];
    const close = () => setMenu(null);
    const eraseTrigger = () => ed.chain().focus().deleteRange({ from: menu.from, to: menu.to }).run();

    if (menu.kind === "mention") {
      const people = (mentions?.people ?? []).filter((p) => !q || plain(p.name).includes(q)).slice(0, 6);
      const tasks = q ? (mentions?.tasks ?? []).filter((t) => plain(t.title).includes(q)).slice(0, 6) : [];
      return [
        ...people.map<Item>((p) => ({
          key: `p-${p.id}`,
          group: "PESSOAS",
          label: p.name,
          icon: <AtSign size={16} />,
          run: () => {
            eraseTrigger();
            ed.chain().focus().insertContent([{ type: "text", text: `@${p.name}`, marks: [{ type: "bold" }] }, { type: "text", text: " " }]).run();
            close();
          },
        })),
        ...tasks.map<Item>((t) => ({
          key: `t-${t.id}`,
          group: "TAREFAS",
          label: t.title,
          icon: <GitBranch size={16} />,
          run: () => {
            eraseTrigger();
            ed.chain().focus().insertContent([{ type: "text", text: t.title, marks: [{ type: "link", attrs: { href: t.href } }] }, { type: "text", text: " " }]).run();
            close();
          },
        })),
      ];
    }

    const lineText = ed.state.selection.$from.parent.textContent.replace(/(?:^|\s)\/[\p{L}\d ]{0,20}$/u, "").trim();
    const ctx: Ctx = {
      pickImage: () => fileInput.current?.click(),
      askLink: (label) => {
        const c = ed.view.coordsAtPos(ed.state.selection.from);
        const box = wrap.current?.getBoundingClientRect();
        setLinkValue("");
        setAskLink({ label, left: Math.max(0, c.left - (box?.left ?? 0)), top: c.bottom - (box?.top ?? 0) + 6 });
      },
    };
    const base = buildCommands(!!uploadRef.current)
      .filter((c) => !q || plain(`${c.keywords} ${c.label} ${c.group}`).includes(q))
      .map<Item>((c) => ({
        key: c.id,
        group: c.group,
        label: c.label,
        hint: c.hint,
        icon: c.icon,
        run: () => {
          eraseTrigger();
          c.run(ed, ctx);
          close();
        },
      }));
    const acts = (actions ?? [])
      .filter((a) => !q || plain(`${a.keywords ?? ""} ${a.label} ações da tarefa`).includes(q))
      .map<Item>((a) => ({
        key: `act-${a.id}`,
        group: "AÇÕES DA TAREFA",
        label: a.label,
        hint: a.hint,
        icon: a.icon ?? <Flag size={16} />,
        run: () => {
          const line = lineText;
          if (a.consumesLine) {
            const $from = ed.state.selection.$from;
            ed.chain().focus().deleteRange({ from: $from.start(), to: $from.end() }).run();
          } else eraseTrigger();
          a.run(line);
          close();
        },
      }));
    // ordem dos grupos: texto, ações, formatação, blocos, incorporações, cores, destaques, selos
    const order = ["TEXTO", "AÇÕES DA TAREFA", "FORMATAÇÃO", "BLOCOS AVANÇADOS", "INCORPORAÇÕES", "CORES DO TEXTO", "DESTAQUES", "SELOS"];
    return [...base, ...acts].sort((a, b) => order.indexOf(a.group) - order.indexOf(b.group));
  })();
  itemsRef.current = items;

  const editor = useEditor({
    immediatelyRender: false,
    editable,
    content: toEditorHtml(value),
    extensions: [
      StarterKit.configure({ heading: { levels: [1, 2, 3, 4] }, link: { openOnClick: false, autolink: true, HTMLAttributes: { rel: "noopener noreferrer", target: "_blank" } } }),
      Image.configure({ HTMLAttributes: { loading: "lazy" } }),
      TaskList,
      TaskItem.configure({ nested: true }),
      TextStyle,
      Color,
      Highlight.configure({ multicolor: true }),
      Table.configure({ resizable: false }),
      TableRow,
      TableHeader,
      TableCell,
      Placeholder.configure({ placeholder }),
      EmbedNode.configure({ onComment: onEmbedComment ? (url) => embedCommentRef.current?.(url) : undefined }),
    ],
    editorProps: {
      attributes: { class: "rte-content", "aria-label": "Descrição da tarefa", role: "textbox", "aria-multiline": "true" },
      handleKeyDown: (_view, event) => {
        if (!menuRef.current) return false;
        const list = itemsRef.current;
        if (event.key === "ArrowDown") {
          setActive((a) => (list.length ? (a + 1) % list.length : 0));
          return true;
        }
        if (event.key === "ArrowUp") {
          setActive((a) => (list.length ? (a - 1 + list.length) % list.length : 0));
          return true;
        }
        if (event.key === "Enter" || event.key === "Tab") {
          const it = list[activeRef.current] ?? list[0];
          if (it) {
            it.run();
            return true;
          }
          return false;
        }
        if (event.key === "Escape") {
          setMenu(null);
          return true;
        }
        return false;
      },
      handlePaste: (view, event) => {
        // link de Drive/YouTube/Figma... colado sozinho numa linha vazia vira incorporação
        const pasted = event.clipboardData?.getData("text/plain")?.trim() ?? "";
        if (pasted && !/\s/.test(pasted) && !(event.clipboardData?.files?.length)) {
          const info = toEmbed(pasted);
          const { $from, empty } = view.state.selection;
          const embedType = view.state.schema.nodes.embed;
          if (info && empty && embedType && $from.parent.type.name === "paragraph" && $from.parent.content.size === 0) {
            event.preventDefault();
            view.dispatch(view.state.tr.replaceSelectionWith(embedType.create({ url: info.url, src: info.src })).scrollIntoView());
            return true;
          }
        }
        const files = Array.from(event.clipboardData?.files ?? []).filter((f) => f.type.startsWith("image/"));
        if (!files.length || !uploadRef.current) return false;
        event.preventDefault();
        void insertImages(files);
        return true;
      },
      handleDrop: (_view, event) => {
        const files = Array.from(event.dataTransfer?.files ?? []).filter((f) => f.type.startsWith("image/"));
        if (!files.length || !uploadRef.current) return false;
        event.preventDefault();
        void insertImages(files);
        return true;
      },
    },
    onUpdate: ({ editor: ed }) => {
      const html = ed.isEmpty ? "" : ed.getHTML();
      if (html.includes('src="blob:')) return; // imagem ainda subindo: salva quando a troca acontecer
      onChange(html);
    },
    onBlur: () => onBlur?.(),
    // o menu acompanha o cursor
    onSelectionUpdate: ({ editor: ed }) => detect(ed),
  });
  editorRef.current = editor;

  function detect(ed: Editor) {
    const { selection } = ed.state;
    if (!selection.empty || !ed.isEditable) return setMenu(null);
    const $from = selection.$from;
    if ($from.parent.type.name !== "paragraph") return setMenu(null);
    const before = $from.parent.textBetween(0, $from.parentOffset, undefined, "￼");
    const slash = before.match(/(?:^|\s)\/([\p{L}\d ]{0,20})$/u);
    const at = before.match(/(?:^|\s)@([\p{L}\d ]{0,20})$/u);
    const m = slash ?? at;
    if (!m) return setMenu(null);
    if (at && !slash && !(mentionsRef.current?.people?.length || mentionsRef.current?.tasks?.length)) return setMenu(null);
    const to = selection.from;
    const from = to - m[1].length - 1;
    const c = ed.view.coordsAtPos(to);
    const box = wrap.current?.getBoundingClientRect();
    const width = box?.width ?? MENU_W;
    const left = Math.max(0, Math.min(c.left - (box?.left ?? 0), width - Math.min(MENU_W, width - 8)));
    const bounds = visibleBounds(wrap.current);
    const below = bounds.bottom - c.bottom - 16;
    const above = c.top - bounds.top - 16;
    const up = below < 280 && above > below;
    const maxH = Math.max(160, Math.min(380, up ? above : below));
    setMenu({
      kind: slash ? "slash" : "mention",
      from,
      to,
      query: m[1],
      left,
      top: c.bottom - (box?.top ?? 0) + 6,
      bottom: up ? (box?.height ?? 0) - (c.top - (box?.top ?? 0)) + 6 : undefined,
      maxH,
    });
    setActive(0);
  }

  useEffect(() => {
    if (editor) editor.setEditable(editable);
  }, [editor, editable]);

  // mantém o item ativo visível ao navegar com as setas
  useEffect(() => {
    wrap.current?.querySelector<HTMLElement>('[data-active="true"]')?.scrollIntoView({ block: "nearest" });
  }, [active, menu?.query]);

  if (!editor) return <div className="min-h-24 animate-pulse rounded-xl bg-surface-3" />;

  const setLink = (url: string) => {
    const u = url.trim();
    if (!u) editor.chain().focus().extendMarkRange("link").unsetLink().run();
    else editor.chain().focus().extendMarkRange("link").setLink({ href: /^https?:\/\//i.test(u) || u.startsWith("mailto:") ? u : `https://${u}` }).run();
  };

  /** Bloco sob o mouse → botão "+" na margem esquerda. */
  function trackHover(e: React.MouseEvent) {
    if (!editable || !editor || menu) return;
    const box = wrap.current?.getBoundingClientRect();
    const pm = editor.view.dom.getBoundingClientRect();
    const at = editor.view.posAtCoords({ left: pm.left + 24, top: e.clientY });
    if (!box || !at) return setHandle(null);
    const $pos = editor.state.doc.resolve(at.pos);
    if ($pos.depth < 1) return setHandle(null);
    const start = $pos.before(1);
    const node = editor.state.doc.nodeAt(start);
    const dom = editor.view.nodeDOM(start) as HTMLElement | null;
    if (!node || !dom) return setHandle(null);
    const r = dom.getBoundingClientRect();
    const emptyPara = node.type.name === "paragraph" && node.content.size === 0;
    setHandle({ top: r.top - box.top + 2, blockEnd: start + node.nodeSize, emptyAt: emptyPara ? start + 1 : null });
  }

  function openFromHandle() {
    if (!handle || !editor) return;
    if (handle.emptyAt !== null) editor.chain().focus().setTextSelection(handle.emptyAt).insertContent("/").run();
    else {
      editor.chain().focus().insertContentAt(handle.blockEnd, { type: "paragraph", content: [{ type: "text", text: "/" }] }).setTextSelection(handle.blockEnd + 2).run();
    }
    setHandle(null);
  }

  const inTable = editor.isActive("table");
  const groups = items.reduce<Array<{ name: string; items: Array<Item & { index: number }> }>>((acc, it, index) => {
    const last = acc[acc.length - 1];
    if (last && last.name === it.group) last.items.push({ ...it, index });
    else acc.push({ name: it.group, items: [{ ...it, index }] });
    return acc;
  }, []);

  return (
    <div
      ref={wrap}
      onMouseMove={trackHover}
      onMouseLeave={() => setHandle(null)}
      className="relative rounded-xl border border-line bg-surface focus-within:border-accent focus-within:ring-4 focus-within:ring-accent-soft"
      data-testid="rich-editor"
    >
      {editable && (
        <div className="flex flex-wrap items-center gap-0.5 border-b border-line px-2 py-1.5" role="toolbar" aria-label="Formatação do texto">
          <ToolBtn label="Título 1" active={editor.isActive("heading", { level: 1 })} onClick={() => editor.chain().focus().toggleHeading({ level: 1 }).run()}>
            <Heading1 size={15} />
          </ToolBtn>
          <ToolBtn label="Título 2" active={editor.isActive("heading", { level: 2 })} onClick={() => editor.chain().focus().toggleHeading({ level: 2 }).run()}>
            <Heading2 size={15} />
          </ToolBtn>
          <ToolBtn label="Título 3" active={editor.isActive("heading", { level: 3 })} onClick={() => editor.chain().focus().toggleHeading({ level: 3 }).run()}>
            <Heading3 size={15} />
          </ToolBtn>
          <span className="mx-1 h-4 w-px bg-line" />
          <ToolBtn label="Negrito" active={editor.isActive("bold")} onClick={() => editor.chain().focus().toggleBold().run()}>
            <Bold size={15} />
          </ToolBtn>
          <ToolBtn label="Itálico" active={editor.isActive("italic")} onClick={() => editor.chain().focus().toggleItalic().run()}>
            <Italic size={15} />
          </ToolBtn>
          <ToolBtn label="Sublinhado" active={editor.isActive("underline")} onClick={() => editor.chain().focus().toggleUnderline().run()}>
            <UnderlineIcon size={15} />
          </ToolBtn>
          <ToolBtn label="Tachado" active={editor.isActive("strike")} onClick={() => editor.chain().focus().toggleStrike().run()}>
            <Strikethrough size={15} />
          </ToolBtn>
          <Popover
            trigger={
              <button type="button" aria-label="Cores e destaques" title="Cores e destaques" onMouseDown={(e) => e.preventDefault()} className="grid size-7 place-items-center rounded-md text-ink-2 hover:bg-surface-3 hover:text-ink">
                <Palette size={15} />
              </button>
            }
          >
            {({ close }) => (
              <div className="w-64 space-y-2 p-2.5" onMouseDown={(e) => e.preventDefault()}>
                <p className="text-[11px] font-semibold tracking-wide text-ink-3 uppercase">Cor do texto</p>
                <div className="flex flex-wrap gap-1.5">
                  {TEXT_COLORS.map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      aria-label={`Texto ${c.label}`}
                      title={c.label}
                      onClick={() => {
                        if (c.value) editor.chain().focus().setColor(c.value).run();
                        else editor.chain().focus().unsetColor().run();
                        close();
                      }}
                      className="grid size-7 place-items-center rounded-md border border-line hover:bg-surface-2"
                    >
                      <SwatchA color={c.value ?? undefined} />
                    </button>
                  ))}
                </div>
                <p className="text-[11px] font-semibold tracking-wide text-ink-3 uppercase">Destaque</p>
                <div className="flex flex-wrap gap-1.5">
                  <button type="button" aria-label="Remover destaque" title="Remover destaque" onClick={() => { editor.chain().focus().unsetHighlight().unsetColor().run(); close(); }} className="grid size-7 place-items-center rounded-md border border-line hover:bg-surface-2">
                    <Eraser size={13} />
                  </button>
                  {SOFT.map((c) => (
                    <button key={c.id} type="button" aria-label={`Realce ${c.label}`} title={`Realce ${c.label}`} onClick={() => { editor.chain().focus().setHighlight({ color: c.bg }).run(); close(); }} className="grid size-7 place-items-center rounded-md border border-line hover:opacity-80" style={{ backgroundColor: c.bg }}>
                      <SwatchA />
                    </button>
                  ))}
                </div>
                <p className="text-[11px] font-semibold tracking-wide text-ink-3 uppercase">Selo</p>
                <div className="flex flex-wrap gap-1.5">
                  {SOFT.map((c) => (
                    <button key={c.id} type="button" aria-label={`Selo ${c.label}`} title={`Selo ${c.label}`} onClick={() => { editor.chain().focus().setHighlight({ color: c.strong }).setColor("#ffffff").run(); close(); }} className="grid size-7 place-items-center rounded-md hover:opacity-80" style={{ backgroundColor: c.strong }}>
                      <SwatchA color="#fff" />
                    </button>
                  ))}
                </div>
              </div>
            )}
          </Popover>
          <span className="mx-1 h-4 w-px bg-line" />
          <ToolBtn label="Lista com marcadores" active={editor.isActive("bulletList")} onClick={() => editor.chain().focus().toggleBulletList().run()}>
            <List size={15} />
          </ToolBtn>
          <ToolBtn label="Lista numerada" active={editor.isActive("orderedList")} onClick={() => editor.chain().focus().toggleOrderedList().run()}>
            <ListOrdered size={15} />
          </ToolBtn>
          <ToolBtn label="Lista de tarefas" active={editor.isActive("taskList")} onClick={() => editor.chain().focus().toggleTaskList().run()}>
            <ListChecks size={15} />
          </ToolBtn>
          <ToolBtn label="Citação" active={editor.isActive("blockquote")} onClick={() => editor.chain().focus().toggleBlockquote().run()}>
            <Quote size={15} />
          </ToolBtn>
          <ToolBtn label="Bloco de código" active={editor.isActive("codeBlock")} onClick={() => editor.chain().focus().toggleCodeBlock().run()}>
            <Code2 size={15} />
          </ToolBtn>
          <ToolBtn label="Tabela" active={inTable} onClick={() => editor.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run()}>
            <Table2 size={15} />
          </ToolBtn>
          <ToolBtn label="Divisor" onClick={() => editor.chain().focus().setHorizontalRule().run()}>
            <Minus size={15} />
          </ToolBtn>
          <Popover
            onOpenChange={(o) => o && setLinkValue((editor.getAttributes("link").href as string | undefined) ?? "")}
            trigger={
              <button
                type="button"
                aria-label="Link"
                title="Link"
                onMouseDown={(e) => e.preventDefault()}
                className={cn("grid size-7 place-items-center rounded-md text-ink-2 hover:bg-surface-3 hover:text-ink", editor.isActive("link") && "bg-accent-soft text-accent")}
              >
                <Link2 size={15} />
              </button>
            }
          >
            {({ close }) => (
              <form
                className="flex w-72 items-center gap-2 p-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  setLink(linkValue);
                  close();
                }}
              >
                <Input autoFocus size="sm" aria-label="Endereço do link" placeholder="Cole o link (https://…)" value={linkValue} onChange={(e) => setLinkValue(e.target.value)} />
                <button type="submit" className="h-8 shrink-0 rounded-md bg-accent px-3 text-[13px] font-medium text-accent-ink hover:bg-accent-hover">
                  OK
                </button>
              </form>
            )}
          </Popover>
          {onUploadImage && (
            <ToolBtn label="Inserir imagem" onClick={() => fileInput.current?.click()}>
              <ImagePlus size={15} />
            </ToolBtn>
          )}
          {inTable && (
            <>
              <span className="mx-1 h-4 w-px bg-line" />
              <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => editor.chain().focus().addRowAfter().run()} className="h-7 rounded-md px-2 text-xs text-ink-2 hover:bg-surface-3">+ Linha</button>
              <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => editor.chain().focus().addColumnAfter().run()} className="h-7 rounded-md px-2 text-xs text-ink-2 hover:bg-surface-3">+ Coluna</button>
              <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => editor.chain().focus().deleteRow().run()} className="h-7 rounded-md px-2 text-xs text-ink-2 hover:bg-surface-3">− Linha</button>
              <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => editor.chain().focus().deleteColumn().run()} className="h-7 rounded-md px-2 text-xs text-ink-2 hover:bg-surface-3">− Coluna</button>
              <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => editor.chain().focus().deleteTable().run()} className="h-7 rounded-md px-2 text-xs text-danger hover:bg-danger-soft">Excluir tabela</button>
            </>
          )}
          {uploading > 0 && (
            <span className="ml-auto text-xs text-ink-3" aria-live="polite">
              Enviando imagem…
            </span>
          )}
        </div>
      )}
      {onUploadImage && (
        <input
          ref={fileInput}
          type="file"
          accept="image/*"
          multiple
          hidden
          aria-label="Inserir imagem"
          onChange={(e) => {
            void insertImages(Array.from(e.target.files ?? []));
            e.target.value = "";
          }}
        />
      )}

      {/* "+" ao lado da linha sob o mouse: abre o mesmo menu do "/" */}
      {editable && handle && !menu && (
        <button
          type="button"
          aria-label="Adicionar bloco"
          title="Adicionar bloco (ou digite “/”)"
          onMouseDown={(e) => e.preventDefault()}
          onClick={openFromHandle}
          className="absolute left-1.5 z-20 grid size-6 place-items-center rounded-md text-ink-3 hover:bg-surface-3 hover:text-ink"
          style={{ top: handle.top + (editor.isActive("table") ? 0 : 0) }}
        >
          <Plus size={15} />
        </button>
      )}

      <EditorContent editor={editor} className="rte py-3 pr-4 pl-9" />

      {askLink && (
        <form
          className="absolute z-30 flex w-80 items-center gap-2 rounded-xl border border-line bg-surface p-2 shadow-pop"
          style={{ left: askLink.left, top: askLink.top }}
          onSubmit={(e) => {
            e.preventDefault();
            const u = linkValue.trim();
            if (u) {
              const href = /^https?:\/\//i.test(u) ? u : `https://${u}`;
              const info = askLink.label !== "Link" ? toEmbed(href) : null;
              if (info) editor.chain().focus().insertContent([{ type: "embed", attrs: { url: info.url, src: info.src } }, { type: "paragraph" }]).run();
              else editor.chain().focus().insertContent([{ type: "text", text: askLink.label === "Link" ? href : `${askLink.label}: ${href}`, marks: [{ type: "link", attrs: { href } }] }, { type: "text", text: " " }]).run();
            }
            setAskLink(null);
          }}
        >
          <Input autoFocus size="sm" aria-label={`Endereço (${askLink.label})`} placeholder={`Cole o link de ${askLink.label}…`} value={linkValue} onChange={(e) => setLinkValue(e.target.value)} onKeyDown={(e) => e.key === "Escape" && setAskLink(null)} />
          <button type="submit" className="h-8 shrink-0 rounded-md bg-accent px-3 text-[13px] font-medium text-accent-ink hover:bg-accent-hover">
            OK
          </button>
        </form>
      )}

      {menu && items.length > 0 && (
        <div
          role="listbox"
          aria-label={menu.kind === "mention" ? "Menções" : "Blocos"}
          className="absolute z-30 overflow-auto rounded-xl border border-line bg-surface p-1.5 shadow-pop"
          style={{ left: menu.left, ...(menu.bottom !== undefined ? { bottom: menu.bottom } : { top: menu.top }), maxHeight: menu.maxH, width: Math.min(MENU_W, (wrap.current?.clientWidth ?? MENU_W) - 8) }}
        >
          {groups.map((grp) => (
            <div key={grp.name} className="pb-1">
              <p className="px-2 pt-2 pb-1 text-[11px] font-semibold tracking-wide text-ink-3 uppercase">{grp.name}</p>
              <ul className="grid grid-cols-2 gap-x-1">
                {grp.items.map((it) => (
                  <li
                    key={it.key}
                    role="option"
                    aria-selected={it.index === active}
                    data-active={it.index === active}
                    onMouseDown={(e) => {
                      e.preventDefault();
                      it.run();
                    }}
                    onMouseMove={() => setActive(it.index)}
                    className={cn("flex cursor-pointer items-center gap-2.5 rounded-lg px-2 py-1.5 text-[13px]", it.index === active && "bg-surface-2")}
                  >
                    <span className="grid size-7 shrink-0 place-items-center rounded-md bg-surface-3 text-ink-2">{it.icon}</span>
                    <span className="min-w-0 flex-1 truncate">{it.label}</span>
                    {it.group === "AÇÕES DA TAREFA" && it.hint && <span className="shrink-0 text-[11px] text-ink-3">{it.hint}</span>}
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

