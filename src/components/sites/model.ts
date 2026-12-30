// A página é uma árvore de containers e elementos, gravada como dados. Nada de HTML ou código do cliente.
export type Device = 'desktop' | 'tablet' | 'mobile';
export type NodeType = 'container' | 'heading' | 'text' | 'image' | 'video' | 'button' | 'icon' | 'list' | 'divider' | 'spacer' | 'carousel' | 'map' | 'form' | 'faq' | 'menu' | 'code';

export interface Style {
  direction?: 'row' | 'column'; justify?: 'flex-start' | 'center' | 'flex-end' | 'space-between'; align?: 'stretch' | 'flex-start' | 'center' | 'flex-end';
  gap?: number; wrap?: boolean; boxed?: boolean; maxWidth?: number; minHeight?: number; width?: number;
  paddingY?: number; paddingX?: number; marginTop?: number; marginBottom?: number;
  background?: string; background2?: string; bgImage?: string; overlay?: number;
  color?: string; fontSize?: number; fontWeight?: number; parts?: Record<string, Style>; textAlign?: 'left' | 'center' | 'right' | 'justify';
  height?: number; offsetX?: number; offsetY?: number; font?: string; radius?: number;
  italic?: boolean; underline?: boolean; strike?: boolean; transform?: 'uppercase' | 'lowercase' | 'capitalize'; lineHeight?: number; letterSpacing?: number;
  paddingTop?: number; paddingRight?: number; paddingBottom?: number; paddingLeft?: number; marginLeft?: number; marginRight?: number; borderWidth?: number; borderColor?: string; shadow?: boolean; hidden?: boolean; animate?: boolean; sticky?: boolean;
}

export interface Item { title?: string; text?: string; src?: string }
export interface Props {
  text?: string; src?: string; alt?: string; href?: string; newTab?: boolean; variant?: 'solid' | 'outline'; fit?: 'contain'; code?: string; size?: 'sm' | 'md' | 'lg'; full?: boolean;
  icon?: string; items?: Item[]; url?: string; address?: string; formSlug?: string; height?: number; anchor?: string; bgImages?: string[];
  /** Foto que falta: o que ela deve mostrar (só aparece no editor). */
  photoWanted?: string;
}

export interface PageNode { id: string; type: NodeType; name?: string; props: Props; style: Style; tablet?: Style; mobile?: Style; children?: PageNode[] }
export interface PageSettings { primary: string; textColor: string; background: string; font: string; title: string; description: string; whatsapp: string }
export interface PageContent { version: 1; settings: PageSettings; nodes: PageNode[] }

export const DEFAULT_SETTINGS: PageSettings = { primary: '#0284C7', textColor: '#0F172A', background: '#FFFFFF', font: 'Poppins', title: '', description: '', whatsapp: '' };

export const TYPE_LABEL: Record<NodeType, string> = {
  container: 'Container', heading: 'Título', text: 'Texto', image: 'Imagem', video: 'Vídeo', button: 'Botão', icon: 'Ícone',
  list: 'Lista', divider: 'Divisor', spacer: 'Espaço', carousel: 'Carrossel', map: 'Mapa', form: 'Formulário', faq: 'Perguntas', menu: 'Menu âncora', code: 'Código HTML',
};

export const uid = () => Math.random().toString(36).slice(2, 10);
export const node = (type: NodeType, props: Props = {}, style: Style = {}, children?: PageNode[]): PageNode =>
  ({ id: uid(), type, props, style, ...(type === 'container' ? { children: children || [] } : {}) });

export const newElement = (type: NodeType): PageNode => {
  switch (type) {
    case 'container': return node('container', {}, { direction: 'column', gap: 16, paddingY: 32, paddingX: 24, boxed: true });
    case 'heading': return node('heading', { text: 'Seu título aqui' }, { fontSize: 36, fontWeight: 800 });
    case 'text': return node('text', { text: 'Escreva aqui o seu texto.' }, { fontSize: 16 });
    case 'button': return node('button', { text: 'Fale com a gente', href: '#formulario', variant: 'solid' }, { fontSize: 15, radius: 10 });
    case 'image': return node('image', {}, { width: 100, radius: 12 });
    case 'video': return node('video', {}, { width: 100, radius: 12 });
    case 'icon': return node('icon', { icon: 'star' }, { fontSize: 40 });
    case 'list': return node('list', { icon: 'check', items: [{ title: 'Primeiro item' }, { title: 'Segundo item' }, { title: 'Terceiro item' }] }, { fontSize: 16, gap: 10 });
    case 'divider': return node('divider', {}, { borderWidth: 1, borderColor: '#E2E8F0', width: 100 });
    case 'spacer': return node('spacer', { height: 40 });
    case 'carousel': return node('carousel', { items: [], height: 380 }, { width: 100, radius: 12 });
    case 'map': return node('map', { address: '', height: 320 }, { width: 100, radius: 12 });
    case 'form': return node('form', { formSlug: '', height: 620, anchor: 'formulario' }, { width: 100, radius: 12 });
    case 'code': return node('code', { code: '' });
    case 'menu': return node('menu', {}, { fontSize: 15, fontWeight: 700, gap: 22, textAlign: 'center' });
    case 'faq': return node('faq', { items: [{ title: 'Primeira pergunta?', text: 'Resposta.' }, { title: 'Segunda pergunta?', text: 'Resposta.' }] }, { width: 100 });
  }
};

/** Estilo que vale no aparelho: o celular herda do tablet, que herda do computador. */
export const styleFor = (n: PageNode, device: Device): Style => {
  if (device === 'desktop') return n.style;
  const s: Style = { ...n.style, ...n.tablet, ...(device === 'mobile' ? n.mobile : {}) };
  if (device === 'mobile') {
    const own = { ...n.tablet, ...n.mobile };
    // sem ajuste próprio, o celular empilha as colunas e reduz o que é grande demais
    // deslocamentos feitos no computador não se repetem no celular
    for (const k of ['paddingLeft', 'paddingRight'] as const) if (own[k] === undefined && (s[k] || 0) > 20) s[k] = 20;
    if (own.offsetX === undefined) delete s.offsetX;
    if (own.offsetY === undefined) delete s.offsetY;
    if (own.direction === undefined && s.direction === 'row') s.direction = 'column';
    if (own.width === undefined && s.width && s.width < 100 && n.type !== 'image') s.width = 100;
    if (own.fontSize === undefined && s.fontSize && s.fontSize > 24) s.fontSize = Math.round(s.fontSize * 0.72);
    if (own.paddingX === undefined && s.paddingX && s.paddingX > 20) s.paddingX = 20;
    if (own.minHeight === undefined && s.minHeight && s.minHeight > 560) s.minHeight = 560;
  }
  return s;
};

export const findNode = (list: PageNode[], id: string | null): PageNode | null => {
  if (!id) return null;
  for (const n of list) {
    if (n.id === id) return n;
    const found = findNode(n.children || [], id);
    if (found) return found;
  }
  return null;
};
export const parentOf = (list: PageNode[], id: string, parent: string | null = null): { parentId: string | null; index: number } | null => {
  for (let i = 0; i < list.length; i++) {
    if (list[i].id === id) return { parentId: parent, index: i };
    const found = parentOf(list[i].children || [], id, list[i].id);
    if (found) return found;
  }
  return null;
};
export const updateNode = (list: PageNode[], id: string, fn: (n: PageNode) => PageNode): PageNode[] =>
  list.map(n => (n.id === id ? fn(n) : n.children ? { ...n, children: updateNode(n.children, id, fn) } : n));
export const removeNode = (list: PageNode[], id: string): PageNode[] =>
  list.filter(n => n.id !== id).map(n => (n.children ? { ...n, children: removeNode(n.children, id) } : n));
export const insertNode = (list: PageNode[], parentId: string | null, index: number, item: PageNode): PageNode[] => {
  if (!parentId) return [...list.slice(0, index), item, ...list.slice(index)];
  return updateNode(list, parentId, n => ({ ...n, children: [...(n.children || []).slice(0, index), item, ...(n.children || []).slice(index)] }));
};
export const moveNode = (list: PageNode[], id: string, parentId: string | null, index: number): PageNode[] => {
  const item = findNode(list, id);
  const from = parentOf(list, id);
  // não dá para colocar um container dentro dele mesmo
  if (!item || !from || parentId === id || (parentId && findNode(item.children || [], parentId))) return list;
  const target = from.parentId === parentId && from.index < index ? index - 1 : index;
  return insertNode(removeNode(list, id), parentId, target, item);
};
export const cloneNode = (n: PageNode): PageNode => ({ ...JSON.parse(JSON.stringify(n)), id: uid(), ...(n.children ? { children: n.children.map(cloneNode) } : {}) });

/** Fundo de reserva de onde a foto ainda não chegou: cinza liso com o ícone de imagem, sem arquivo externo. */
export const PHOTO_PENDING = `data:image/svg+xml,${encodeURIComponent("<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 1093 980' width='1093' height='980'><rect x='-1000' y='-1000' width='3093' height='2980' fill='#EEEEEE'/><rect x='392' y='382' width='336' height='222' fill='none' stroke='#666666' stroke-width='10'/><circle cx='610' cy='455' r='25' fill='#666666'/><path d='M397 599V570L500 470L590 560L652 498L723 569V599Z' fill='#666666'/></svg>")}`;

/** Fotos que ainda faltam na página, com o que cada uma deve mostrar. */
export const pendingPhotos = (list: PageNode[]): Array<{ id: string; wanted: string }> => list.flatMap(n => {
  const p = n.props;
  const missing = p.src === PHOTO_PENDING || n.style.bgImage === PHOTO_PENDING || (p.bgImages || []).includes(PHOTO_PENDING) || (p.items || []).some(i => i.src === PHOTO_PENDING);
  return [...(missing ? [{ id: n.id, wanted: p.photoWanted || n.name || TYPE_LABEL[n.type] }] : []), ...pendingPhotos(n.children || [])];
});

/** Só endereços que não executam código. */
export const safeHref = (href?: string) => (href && /^(https?:\/\/|mailto:|tel:|#|\/(?!\/))/i.test(href.trim()) ? href.trim() : '#');
export const videoEmbed = (url?: string): { embed?: string; file?: string } => {
  const u = (url || '').trim();
  const yt = u.match(/(?:youtu\.be\/|youtube\.com\/(?:watch\?v=|embed\/|shorts\/))([\w-]{11})/)?.[1];
  if (yt) return { embed: `https://www.youtube-nocookie.com/embed/${yt}` };
  const vm = u.match(/vimeo\.com\/(\d+)/)?.[1];
  if (vm) return { embed: `https://player.vimeo.com/video/${vm}` };
  return /^https:\/\/.+\.(mp4|webm)(\?|$)/i.test(u) ? { file: u } : {};
};

/* Estrutura da página: Container (a faixa inteira) > Blocos (no máximo 2 lado a lado) > Elementos. */
export type Level = 'container' | 'block' | 'element';
export const levelOf = (list: PageNode[], id: string): Level =>
  (findNode(list, id)?.type !== 'container' ? 'element' : parentOf(list, id)?.parentId ? 'block' : 'container');

export const isHalf = (n?: PageNode) => !!n && (n.style.width ?? 100) < 100;
/** Começo e fim (exclusivo) da linha em que o bloco está. */
export const rowOf = (blocks: PageNode[], index: number): [number, number] => {
  for (let i = 0; i < blocks.length;) {
    const end = isHalf(blocks[i]) && isHalf(blocks[i + 1]) ? i + 2 : i + 1;
    if (index < end) return [i, end];
    i = end;
  }
  return [blocks.length, blocks.length];
};
export const withWidth = (n: PageNode, width: number): PageNode => ({ ...n, style: { ...n.style, width } });

export const newBlock = (children: PageNode[] = []): PageNode => node('container', {}, { direction: 'column', gap: 14 }, children);
export const newContainer = (blocks: PageNode[] = [newBlock()]): PageNode =>
  node('container', {}, { direction: 'column', gap: 24, paddingY: 48, paddingX: 24, boxed: true }, blocks);

const isRow = (n: PageNode) => n.type === 'container' && n.style.direction === 'row' && !!n.children?.length && n.children.every(c => c.type === 'container');
const flatten = (list: PageNode[]): PageNode[] => list.flatMap(c => (c.type === 'container' ? flatten(c.children || []) : [c]));

/** Encaixa qualquer container na estrutura. Quem já está certo não muda. */
export const toContainer = (top: PageNode): PageNode => {
  if (top.type !== 'container') return newContainer([newBlock([top])]);
  const kids = top.children || [];
  if (kids.length && kids.every(c => c.type === 'container' && !isRow(c) && (c.children || []).every(e => e.type !== 'container'))) return top;
  const blocks: PageNode[] = [];
  let loose: PageNode[] = [];
  let gap = top.style.gap ?? 16;
  let mobile = top.mobile;
  const own = { gap: top.style.gap ?? 16, align: top.style.align, justify: top.style.justify };
  const flush = () => { if (loose.length) blocks.push(node('container', {}, { direction: 'column', ...own }, loose)); loose = []; };
  for (const c of kids) {
    if (c.type !== 'container') { loose.push(c); continue; }
    flush();
    if (isRow(c)) {
      gap = Math.max(gap, c.style.gap ?? 0);
      if (c.mobile?.direction === 'row') mobile = { ...mobile, direction: 'row' };
      const cols = c.children || [];
      cols.forEach(col => blocks.push({ ...col, style: { ...col.style, justify: col.style.justify || (c.style.align === 'center' ? 'center' : undefined), width: cols.length > 1 ? col.style.width || 50 : 100 }, children: flatten(col.children || []) }));
    } else blocks.push({ ...c, children: flatten(c.children || []) });
  }
  flush();
  return { ...top, style: { ...top.style, gap }, mobile, children: blocks.length ? blocks : [newBlock()] };
};
export const normalize = (content: PageContent): PageContent => ({ ...content, nodes: content.nodes.map(toContainer) });

/** Coloca (ou move) um item respeitando a estrutura. `side` é soltar na lateral de um bloco. */
export const placeNode = (list: PageNode[], item: PageNode, level: Level, targetId: string | null, pos: 'before' | 'after' | 'inside' | 'left' | 'right'): PageNode[] => {
  const before = pos === 'before' || pos === 'left';
  const target = targetId ? findNode(list, targetId) : null;
  const at = targetId ? parentOf(list, targetId) : null;
  const wrap = (): PageNode => (level === 'container' ? item : newContainer([level === 'block' ? withWidth(item, 100) : newBlock([item])]));
  if (!target || !at) return [...list, wrap()];
  const where = levelOf(list, target.id);
  const topIndex = (): number => {
    let id = target.id;
    for (let p = parentOf(list, id); p?.parentId; p = parentOf(list, id)) id = p.parentId;
    return parentOf(list, id)!.index;
  };
  if (level === 'container') return insertNode(list, null, topIndex() + (where === 'container' && before ? 0 : 1), item);
  if (where === 'container') {
    if (pos !== 'inside') return insertNode(list, null, at.index + (before ? 0 : 1), wrap());
    const blocks = target.children || [];
    if (level === 'block') return insertNode(list, target.id, blocks.length, withWidth(item, 100));
    return blocks.length ? insertNode(list, blocks[blocks.length - 1].id, blocks[blocks.length - 1].children?.length || 0, item) : insertNode(list, target.id, 0, newBlock([item]));
  }
  if (level === 'block') {
    const block = where === 'block' ? target : findNode(list, at.parentId)!;
    const spot = parentOf(list, block.id)!;
    const blocks = findNode(list, spot.parentId)!.children || [];
    const [start, end] = rowOf(blocks, spot.index);
    if ((pos === 'left' || pos === 'right') && end - start === 1) {
      const mine = isHalf(block) ? block.style.width! : 50;
      return insertNode(updateNode(list, block.id, n => withWidth(n, mine)), spot.parentId, spot.index + (before ? 0 : 1), withWidth(item, 100 - mine));
    }
    return insertNode(list, spot.parentId, before ? start : end, withWidth(item, 100));
  }
  if (where === 'block') return insertNode(list, target.id, before ? 0 : target.children?.length || 0, item);
  return insertNode(list, at.parentId, at.index + (before ? 0 : 1), item);
};

/** Destinos do menu âncora. Sem escolha própria, entram os containers com nome (menos topo e rodapé). */
export const menuItems = (content: PageContent, menu: PageNode): Item[] =>
  menu.props.items || content.nodes
    .filter(n => n.name && !/^(topo|rodapé|menu)/i.test(n.name) && !findNode([n], menu.id))
    .map(n => ({ title: n.name, src: n.id }));
export const sectionDomId = (n: PageNode) => n.props.anchor || `s-${n.id}`;

/** Partes de dentro de um container ou bloco, agrupadas pelo papel: todas as "Descrição" mudam juntas. */
export const textRoles = (box: PageNode): Array<{ key: string; label: string; nodes: PageNode[] }> => {
  const roles = new Map<string, { key: string; label: string; nodes: PageNode[] }>();
  const walk = (list: PageNode[]) => list.forEach(n => {
    if (n.type === 'container') return walk(n.children || []);
    if (!['heading', 'text', 'button', 'list', 'faq', 'menu', 'icon'].includes(n.type)) return;
    const key = n.name || `${n.type}-${n.style.fontSize || 0}-${n.style.fontWeight || 0}`;
    const found = roles.get(key);
    if (found) found.nodes.push(n); else roles.set(key, { key, label: n.name || TYPE_LABEL[n.type], nodes: [n] });
  });
  walk(box.children || []);
  const seen: Record<string, number> = {};
  return [...roles.values()].map(r => ((seen[r.label] = (seen[r.label] || 0) + 1) > 1 ? { ...r, label: `${r.label} ${seen[r.label]}` } : r));
};
