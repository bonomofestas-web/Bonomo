import { randomInt } from 'crypto';
import { db, isUuid } from './mcp-scope.js';
import { isVerified } from './fiore-access.js';
import { mediaKeyFromUrl, mediaPublicBase, putMedia, storageClient, MEDIA_BUCKET } from './storage.js';
import { BLOCKS, TEMPLATES, templatesFor, type Brand } from '../../src/components/sites/blocks.js';
import {
  cloneNode, findNode, levelOf, newBlock, newContainer, newElement, normalize, parentOf, pendingPhotos, PHOTO_PENDING, placeNode, removeNode, safeHref, videoEmbed, withWidth,
  DEFAULT_SETTINGS, type NodeType, type PageContent, type PageNode, type PageSettings, type Props, type Style,
} from '../../src/components/sites/model.js';
import { applyStep, type BuildStep } from '../../src/components/sites/steps.js';

/**
 * Fiore constrói páginas: ele só mexe no RASCUNHO, um passo por vez, e cada passo fica gravado para a tela reproduzir com o cursor.
 * Nunca usa o elemento de código, só imagens da própria conta, e publicar sempre depende da aprovação da pessoa.
 * Isolamento: a conta vem do telefone autenticado; toda leitura e gravação filtra por master_id e pelas unidades da pessoa.
 */

export class SiteError extends Error {}
const fail = (m: string): never => { throw new SiteError(m); };

export interface SiteCtx { phone: string; masterId: string; contactId: string; venueIds: string[] | null }

const MAX_OPS = 20;
const MAX_DRAFT = 500_000;
const ICONS = 'check star heart calendar clock users gift music food camera pin phone mail shield award spark bolt home'.split(' ');
const ELEMENTS: NodeType[] = ['heading', 'text', 'button', 'image', 'video', 'icon', 'list', 'divider', 'spacer', 'carousel', 'map', 'form', 'faq', 'menu'];
const HEX = /^(#[0-9a-f]{3,8}|rgba?\([0-9.,\s%]+\)|transparent)$/i;
const PENDING_TOKEN = 'pending';

const str = (v: unknown, max: number) => String(v ?? '').replace(/[ \t]+/g, ' ').trim().slice(0, max);
const arr = (v: unknown): any[] => (Array.isArray(v) ? v : []);
const norm = (v: unknown) => String(v ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').trim().toLowerCase();

/* ───────────── acesso ───────────── */

/** Nível Construtor, plano com o construtor e com sites, identidade confirmada e pessoa que pode editar sites. */
export async function siteBlock(ctx: SiteCtx): Promise<string | null> {
  const [{ data: contact }, { data: ent }, { data: locked }] = await Promise.all([
    db().from('fiore_contacts').select('level, verified_until, active, phone, collaborator_id').eq('id', ctx.contactId).eq('master_id', ctx.masterId).maybeSingle(),
    db().rpc('f5_entitlements', { p_master: ctx.masterId }),
    db().rpc('f5_account_locked', { p_master: ctx.masterId }),
  ]);
  if (!contact?.active || contact.phone !== ctx.phone) return 'Este número não tem mais acesso ao Fiore.';
  const modules = (ent as any)?.modules;
  if (modules?.assistente === false || modules?.fiore_construtor !== true) return 'O plano desta conta não inclui o Fiore Construtor.';
  if (modules?.sites !== true) return 'O plano desta conta não inclui Site e páginas.';
  if (contact.level !== 'construtor') return 'Esta pessoa não tem o nível Construtor. O Master define isso em Configurações, Fiore.';
  if (locked) return String(locked);
  if (!isVerified(contact.verified_until)) return 'Antes de criar ou alterar páginas, a pessoa precisa confirmar a identidade (send_identity_code, ou senha no F5, aba Fiore).';
  if (contact.collaborator_id && contact.collaborator_id !== ctx.masterId) {
    const { data: c } = await db().from('collaborators').select('role, active').eq('id', contact.collaborator_id).maybeSingle();
    if (!c || c.active === false || !['master', 'diretor', 'diretoria', 'admin'].includes(String(c.role))) return 'Só o responsável ou um Master/Administrador pode criar e editar páginas.';
  } else if (!contact.collaborator_id) return 'Este número não está ligado a um usuário do F5. O Master vincula em Configurações, Fiore.';
  return null;
}

const guard = async (ctx: SiteCtx) => { const b = await siteBlock(ctx); if (b) fail(b); };

async function venuesOf(ctx: SiteCtx): Promise<any[]> {
  let q = db().from('venues').select('id, name, logo_url, address, phone').eq('master_id', ctx.masterId);
  if (ctx.venueIds) q = q.in('id', ctx.venueIds);
  const { data, error } = await q.order('name');
  if (error) fail('Não consegui ler os negócios da conta agora.');
  return data || [];
}

async function formsOf(ctx: SiteCtx, venueId: string): Promise<Array<{ slug: string; name: string }>> {
  const { data } = await db().from('sources').select('slug, name').eq('master_id', ctx.masterId).eq('venue_id', venueId).eq('type', 'form').eq('status', 'active');
  return (data || []).filter((s: any) => s.slug).map((s: any) => ({ slug: s.slug, name: s.name }));
}

async function isEvents(masterId: string) {
  const { data } = await db().rpc('f5_entitlements', { p_master: masterId });
  const segment = norm((data as any)?.segment);
  return !segment || /event|festa|casa/.test(segment);
}

const PAGE_COLS = 'id, venue_id, name, path, draft, published_at, builder, builder_contact_id, updated_at';

async function loadPage(ctx: SiteCtx, id: unknown): Promise<any> {
  if (!isUuid(id)) fail('page_id inválido. Use list_pages.');
  const { data } = await db().from('landing_pages').select(PAGE_COLS).eq('id', id as string).eq('master_id', ctx.masterId).maybeSingle();
  if (!data || (ctx.venueIds && !ctx.venueIds.includes(data.venue_id))) fail('Página não encontrada.');
  return data;
}

/** A construção longa não pode ser encerrada pelo limite de tempo da fila. */
async function keepTurn(phone: string) {
  await db().from('fiore_queue').update({ started_at: new Date().toISOString() }).eq('phone', phone).eq('status', 'active');
}

/* ───────────── validação do que o Fiore manda ───────────── */

/** Imagem: fundo de reserva ou arquivo da própria conta. */
function photoUrl(ctx: SiteCtx, value: unknown): string {
  const url = String(value ?? '').trim();
  if (!url || url === PENDING_TOKEN || url === PHOTO_PENDING) return PHOTO_PENDING;
  const bases = [mediaPublicBase(), (process.env.CLOUDFLARE_R2_PUBLIC_URL || process.env.VITE_CLOUDFLARE_R2_PUBLIC_URL || '').replace(/\/$/, '')].filter(Boolean);
  if (bases.some(b => url.startsWith(`${b}/`)) && url.includes(`/sites/${ctx.masterId}/`) && !url.includes('..')) return url;
  return fail('Imagem não aceita. Use "pending" (fundo de reserva) ou uma url devolvida por save_photo.');
}

const NUMBERS: Array<[keyof Style, number, number]> = [
  ['gap', 0, 120], ['minHeight', 0, 1200], ['maxWidth', 320, 1600], ['width', 10, 100], ['paddingY', 0, 240], ['paddingX', 0, 120], ['paddingTop', 0, 240], ['paddingBottom', 0, 240],
  ['paddingLeft', 0, 240], ['paddingRight', 0, 240], ['marginTop', -200, 240], ['marginBottom', -200, 240], ['marginLeft', -200, 240], ['marginRight', -200, 240], ['fontSize', 10, 96],
  ['fontWeight', 100, 900], ['height', 0, 1200], ['offsetX', -300, 300], ['offsetY', -300, 300], ['radius', 0, 200], ['overlay', 0, 90], ['lineHeight', 0.8, 2.4], ['letterSpacing', -4, 20], ['borderWidth', 0, 12],
];
const ENUMS: Array<[keyof Style, string[]]> = [
  ['direction', ['row', 'column']], ['justify', ['flex-start', 'center', 'flex-end', 'space-between']], ['align', ['stretch', 'flex-start', 'center', 'flex-end']],
  ['textAlign', ['left', 'center', 'right', 'justify']], ['transform', ['uppercase', 'lowercase', 'capitalize']],
];
const COLORS: Array<keyof Style> = ['color', 'background', 'background2', 'borderColor'];
const FLAGS: Array<keyof Style> = ['boxed', 'wrap', 'italic', 'underline', 'shadow', 'hidden', 'animate', 'sticky'];
const FONT = /^[A-Za-z0-9 ]{2,40}$/;

/** null apaga o ajuste (volta ao padrão). */
function cleanStyle(input: any): Record<string, unknown> {
  if (!input || typeof input !== 'object') return {};
  const out: Record<string, unknown> = {};
  const known = new Set<string>([...NUMBERS.map(n => n[0]), ...ENUMS.map(e => e[0]), ...COLORS, ...FLAGS, 'font']);
  for (const [k, v] of Object.entries(input)) {
    if (!known.has(k)) fail(`Ajuste de estilo desconhecido: ${k}. Veja site_catalog.`);
    if (v === null || v === '') { out[k] = undefined; continue; }
    const num = NUMBERS.find(n => n[0] === k);
    const en = ENUMS.find(e => e[0] === k);
    if (num) { const x = Number(v); if (!Number.isFinite(x)) fail(`${k} é um número.`); out[k] = Math.min(num[2], Math.max(num[1], x)); }
    else if (en) { if (!en[1].includes(String(v))) fail(`${k}: use ${en[1].join(', ')}.`); out[k] = v; }
    else if (COLORS.includes(k as keyof Style)) { if (!HEX.test(String(v))) fail(`${k} é uma cor, ex.: #0F172A.`); out[k] = v; }
    else if (k === 'font') { if (!FONT.test(String(v))) fail('Fonte inválida.'); out[k] = v; }
    else out[k] = v === true;
  }
  return out;
}

async function cleanProps(ctx: SiteCtx, venueId: string, input: any, items?: unknown): Promise<Props> {
  const p: any = {};
  const src = input && typeof input === 'object' ? input : {};
  for (const [k, v] of Object.entries(src)) {
    if (k === 'text') p.text = String(v ?? '').slice(0, 2000);
    else if (k === 'href') { const h = safeHref(String(v ?? '')); p.href = h === '#' && String(v) !== '#' ? fail('Link inválido: use https://, #ancora, mailto: ou tel:.') : h; }
    else if (k === 'alt' || k === 'address' || k === 'photoWanted') p[k] = str(v, 200);
    else if (k === 'icon') p.icon = ICONS.includes(String(v)) ? String(v) : fail(`Ícone inválido. Opções: ${ICONS.join(', ')}.`);
    else if (k === 'variant') p.variant = v === 'outline' ? 'outline' : 'solid';
    else if (k === 'size') p.size = ['sm', 'md', 'lg'].includes(String(v)) ? v : fail('size: sm, md ou lg.');
    else if (k === 'fit') p.fit = v === 'contain' ? 'contain' : undefined;
    else if (k === 'full' || k === 'newTab') p[k] = v === true;
    else if (k === 'height') p.height = Math.min(900, Math.max(0, Number(v) || 0));
    else if (k === 'anchor') p.anchor = /^[a-z0-9-]{1,40}$/.test(String(v)) ? String(v) : fail('anchor: letras minúsculas, números e hífen.');
    else if (k === 'url') { if (v && !videoEmbed(String(v)).embed && !videoEmbed(String(v)).file) fail('Vídeo: use um link do YouTube ou Vimeo.'); p.url = str(v, 300); }
    else if (k === 'formSlug') {
      const forms = await formsOf(ctx, venueId);
      p.formSlug = !v || forms.some(f => f.slug === v) ? String(v || '') : fail(`Formulário não encontrado neste negócio. Existem: ${forms.map(f => f.slug).join(', ') || 'nenhum (a pessoa cria em Origens)'}.`);
    } else if (k === 'src') p.src = photoUrl(ctx, v);
    else fail(`Propriedade desconhecida ou não permitida: ${k}.`);
  }
  if (items !== undefined) {
    p.items = arr(items).slice(0, 12).map((it: any) => (typeof it === 'string' ? { title: str(it, 300) } : {
      ...(it?.title !== undefined ? { title: str(it.title, 300) } : {}),
      ...(it?.text !== undefined ? { text: str(it.text, 600) } : {}),
      ...(it?.src !== undefined ? { src: photoUrl(ctx, it.src) } : {}),
    }));
  }
  return p as Props;
}

/** Fotos prontas do F5 viram fundo de reserva: a página do cliente só mostra fotos dele. */
function stripStock(n: PageNode): PageNode {
  const stock = (s?: string) => !!s && s.startsWith('/sites/');
  const props: Props = { ...n.props };
  const style: Style = { ...n.style };
  if (n.type === 'image' && (!props.src || stock(props.src))) props.src = PHOTO_PENDING;
  if (stock(style.bgImage)) style.bgImage = PHOTO_PENDING;
  if (props.bgImages?.some(stock)) props.bgImages = props.bgImages.map(s => (stock(s) ? PHOTO_PENDING : s));
  if (props.items?.some(i => stock(i.src))) props.items = props.items.map(i => (stock(i.src) ? { ...i, src: PHOTO_PENDING } : i));
  return { ...n, props, style, ...(n.children ? { children: n.children.map(stripStock) } : {}) };
}

/* ───────────── catálogo e leitura ───────────── */

export async function siteCatalog(ctx: SiteCtx) {
  await guard(ctx);
  const events = await isEvents(ctx.masterId);
  const venues = await venuesOf(ctx);
  const models = templatesFor(events).filter(t => t.id !== 'branco').map(t => ({
    id: t.id, name: t.label, style: t.hint, colors: t.colors,
    sections: t.make(t.colors[0], { name: 'Empresa' }).nodes.map(n => n.name).filter(Boolean),
  }));
  return {
    interview: [
      'Para qual negócio é a página e qual o objetivo (receber contato, agendar visita, vender algo)?',
      'Como é o ambiente hoje? O que a pessoa oferece, como funciona, para quem é?',
      'O que diferencia o negócio? Há números, depoimentos reais, perguntas que os clientes sempre fazem?',
      'Que cores e que clima a pessoa quer (sofisticado, delicado, alegre, direto)?',
      'Fotos: peça UMA por vez, dizendo onde vai e o que deve mostrar (ex.: "uma foto do salão montado, deitada, para a capa").',
    ],
    rules: 'Nunca invente preço, depoimento, número, endereço ou promessa: pergunte. Onde faltar foto use "pending" (fundo de reserva) com photoWanted. Construa de cima para baixo, poucas operações por chamada (até 3 seções), para a pessoa acompanhar. Você só mexe no rascunho.',
    venues: await Promise.all(venues.map(async v => ({ id: v.id, name: v.name, address: v.address, phone: v.phone, logo: !!v.logo_url, forms: await formsOf(ctx, v.id) }))),
    models,
    sections: BLOCKS.map(b => ({ id: b.id, name: b.label })),
    elements: ELEMENTS,
    icons: ICONS,
    style_keys: { numbers: NUMBERS.map(n => n[0]), enums: Object.fromEntries(ENUMS), colors: COLORS, flags: FLAGS, font: 'nome de fonte do Google' },
    operations: {
      add_section: '{op, section: nome ou id da seção, model?: id do modelo, position?: "start"|"end", after?: id de um container}',
      add_container: '{op, columns?: 1|2, after?: id de um container}',
      add_element: '{op, type, parent: id de um bloco ou container, text?, items?, props?, style?}',
      update: '{op, id, text?, items?, props?, style?, tablet?, mobile?, name?}',
      set_background: '{op, id (container ou bloco), color?, color2? (degradê), photo?: url|"pending", photo_wanted?, overlay?: 0-90}',
      set_photo: '{op, id (imagem ou carrossel), url: url de save_photo ou "pending", photo_wanted?}',
      move: '{op, id, before?: id, after?: id}',
      remove: '{op, id}',
      set_page: '{op, primary?, textColor?, background?, font?, title?, description?, whatsapp?}',
    },
  };
}

export async function listPages(ctx: SiteCtx) {
  await guard(ctx);
  const venues = await venuesOf(ctx);
  const { data } = await db().from('landing_pages').select('id, venue_id, name, path, published_at, builder').eq('master_id', ctx.masterId).in('venue_id', venues.map(v => v.id)).order('created_at');
  return { pages: (data || []).map((p: any) => ({ page_id: p.id, name: p.name, venue: venues.find(v => v.id === p.venue_id)?.name, path: p.path, published: !!p.published_at, with: p.builder === 'fiore' ? 'você' : p.builder === 'person' ? 'a pessoa assumiu' : null })) };
}

const outline = (list: PageNode[], depth = 0): any[] => list.map(n => ({
  id: n.id, type: n.type === 'container' ? (depth === 0 ? 'container' : 'block') : n.type, ...(n.name ? { name: n.name } : {}),
  ...(n.props.text ? { text: n.props.text.slice(0, 160) } : {}), ...(n.props.items ? { items: n.props.items.length } : {}),
  ...(n.props.photoWanted ? { photo_wanted: n.props.photoWanted } : {}),
  ...(n.children ? { children: outline(n.children, depth + 1) } : {}),
}));

export async function getPage(ctx: SiteCtx, args: any) {
  await guard(ctx);
  const page = await loadPage(ctx, args.page_id);
  const content = normalize(page.draft);
  return { page_id: page.id, name: page.name, taken_over: page.builder === 'person', settings: content.settings, outline: outline(content.nodes), missing_photos: pendingPhotos(content.nodes) };
}

/* ───────────── criar e editar ───────────── */

export async function createPage(ctx: SiteCtx, args: any) {
  await guard(ctx);
  const venues = await venuesOf(ctx);
  const wanted = norm(args.venue);
  const venue = venues.find(v => v.id === args.venue || norm(v.name) === wanted) || (venues.length === 1 && !wanted ? venues[0] : null)
    || fail(`Informe o negócio. Existem: ${venues.map(v => v.name).join(', ') || 'nenhum'}.`);
  const name = str(args.name, 80) || fail('Dê um nome à página.');
  const { count } = await db().from('landing_pages').select('id', { count: 'exact', head: true }).eq('master_id', ctx.masterId);
  // endereço: a primeira página do workspace é a inicial; as outras usam o nome
  const base = norm(args.path ?? name).replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 50) || 'pagina';
  const path = !count && args.path === undefined ? '' : base;
  const events = await isEvents(ctx.masterId);
  const model = args.model ? templatesFor(events).find(t => t.id === args.model) || fail('Modelo não encontrado (site_catalog).') : null;
  const brand: Brand = { name: venue.name };
  const settings: PageSettings = model ? model.make(model.colors[0], brand).settings : { ...DEFAULT_SETTINGS };
  if (args.primary) { if (!HEX.test(String(args.primary))) fail('primary é uma cor, ex.: #C9973F.'); settings.primary = String(args.primary); }
  const draft: PageContent = { version: 1, settings: { ...settings, title: name.slice(0, 70) }, nodes: [] };
  const row = { master_id: ctx.masterId, venue_id: venue.id, name, path, draft, builder: 'fiore', builder_contact_id: ctx.contactId, builder_seen_at: new Date().toISOString() };
  let { data, error } = await db().from('landing_pages').insert(row).select('id').single();
  if (error?.code === '23505') ({ data, error } = await db().from('landing_pages').insert({ ...row, path: `${base.slice(0, 45)}-${randomInt(100, 999)}` }).select('id').single());
  if (error || !data) fail(error?.message || 'Não consegui criar a página.');
  await keepTurn(ctx.phone);
  return { page_id: data!.id, venue: venue.name, note: 'Página criada em rascunho. Avise a pessoa que ela pode acompanhar ao vivo em Site e páginas. Agora monte com edit_page.' };
}

const needNode = (c: PageContent, id: unknown) => findNode(c.nodes, String(id || '')) || fail(`Item ${id} não existe na página. Use get_page.`);

/** O que entrou na árvore desde antes: o item novo mais de cima, com o que veio junto dele. */
function inserted(before: PageContent, after: PageNode[]): BuildStep {
  const walk = (list: PageNode[]): PageNode | null => {
    for (const n of list) {
      if (!findNode(before.nodes, n.id)) return n;
      const deep = walk(n.children || []);
      if (deep) return deep;
    }
    return null;
  };
  const node = walk(after) || fail('Não consegui colocar o item ali.');
  const at = parentOf(after, node.id)!;
  return { op: 'insert', parentId: at.parentId, index: at.index, node };
}

/** Transforma uma operação do Fiore em um ou mais passos. */
async function stepsFor(ctx: SiteCtx, page: any, content: PageContent, op: any, events: boolean, brand: Brand): Promise<BuildStep[]> {
  switch (String(op?.op || '')) {
    case 'add_section': {
      const wanted = norm(op.section);
      const known = BLOCKS.find(b => b.id === op.section || norm(b.label) === wanted);
      const models = templatesFor(events);
      const model = op.model ? models.find(t => t.id === op.model) || TEMPLATES.find(t => t.id === op.model) || fail('Modelo não encontrado.') : null;
      let section: PageNode | undefined;
      if (model) section = model.make(content.settings.primary, brand).nodes.find(n => norm(n.name) === wanted || (known && norm(n.name) === norm(known.label)));
      if (!section) section = (known || fail(`Seção "${op.section}" não existe. Veja site_catalog.`)).make();
      section = stripStock(cloneNode(section));
      // os blocos genéricos nascem com um nome de exemplo
      section = JSON.parse(JSON.stringify(section).split('Sua empresa').join(brand.name.replace(/["\\]/g, ''))) as PageNode;
      let index = content.nodes.length;
      if (op.position === 'start') index = 0;
      if (op.after) index = content.nodes.findIndex(n => n.id === op.after) + 1 || fail('after deve ser o id de um container.');
      return [{ op: 'insert', parentId: null, index, node: section }];
    }
    case 'add_container': {
      const two = Number(op.columns) === 2;
      const node = newContainer(two ? [withWidth(newBlock(), 50), withWidth(newBlock(), 50)] : [newBlock()]);
      const index = op.after ? content.nodes.findIndex(n => n.id === op.after) + 1 || fail('after deve ser o id de um container.') : content.nodes.length;
      return [{ op: 'insert', parentId: null, index, node }];
    }
    case 'add_element': {
      const type = ELEMENTS.includes(op.type) ? (op.type as NodeType) : fail(`Elemento não permitido. Use: ${ELEMENTS.join(', ')}.`);
      const parent = needNode(content, op.parent);
      if (parent.type !== 'container') fail('parent é o id de um container ou bloco.');
      const node = newElement(type);
      node.props = { ...node.props, ...(await cleanProps(ctx, page.venue_id, { ...(op.props || {}), ...(op.text !== undefined ? { text: op.text } : {}) }, op.items)) };
      node.style = JSON.parse(JSON.stringify({ ...node.style, ...cleanStyle(op.style) }));
      if (type === 'image' && !node.props.src) node.props.src = PHOTO_PENDING;
      if (type === 'carousel' && !node.props.items?.length) node.props.items = [{ src: PHOTO_PENDING }];
      if (type === 'form' && !node.props.formSlug) node.props.formSlug = (await formsOf(ctx, page.venue_id))[0]?.slug || '';
      return [inserted(content, placeNode(content.nodes, node, 'element', parent.id, 'inside'))];
    }
    case 'update': {
      const current = needNode(content, op.id);
      if (current.type === 'code') fail('O código colado pelo cliente não é alterado pelo Fiore.');
      const props = await cleanProps(ctx, page.venue_id, { ...(op.props || {}), ...(op.text !== undefined ? { text: op.text } : {}) }, op.items);
      const node: PageNode = JSON.parse(JSON.stringify({
        ...current, ...(op.name !== undefined ? { name: str(op.name, 40) || undefined } : {}),
        props: { ...current.props, ...props }, style: { ...current.style, ...cleanStyle(op.style) },
        ...(op.tablet ? { tablet: { ...current.tablet, ...cleanStyle(op.tablet) } } : {}), ...(op.mobile ? { mobile: { ...current.mobile, ...cleanStyle(op.mobile) } } : {}),
      }));
      // cleanStyle devolve undefined para apagar: o JSON tira a chave
      for (const [k, v] of Object.entries(cleanStyle(op.style))) if (v === undefined) delete (node.style as any)[k];
      return [{ op: 'replace', node }];
    }
    case 'set_background': {
      const current = needNode(content, op.id);
      if (current.type !== 'container') fail('set_background vale para containers e blocos.');
      const style: any = { ...current.style, ...cleanStyle({ ...(op.color !== undefined ? { background: op.color } : {}), ...(op.color2 !== undefined ? { background2: op.color2 } : {}), ...(op.overlay !== undefined ? { overlay: op.overlay } : {}) }) };
      const props = { ...current.props };
      if (op.photo !== undefined) {
        if (op.photo) { style.bgImage = photoUrl(ctx, op.photo); if (op.overlay === undefined && style.overlay === undefined) style.overlay = 55; }
        else delete style.bgImage;
      } else if (op.color !== undefined) delete style.bgImage;
      if (op.photo_wanted !== undefined) props.photoWanted = str(op.photo_wanted, 200);
      if (style.bgImage && style.bgImage !== PHOTO_PENDING) delete props.photoWanted;
      return [{ op: 'replace', node: JSON.parse(JSON.stringify({ ...current, style, props })) }];
    }
    case 'set_photo': {
      const current = needNode(content, op.id);
      const url = photoUrl(ctx, op.url);
      const props: any = { ...current.props };
      if (op.photo_wanted !== undefined) props.photoWanted = str(op.photo_wanted, 200);
      if (current.type === 'image') props.src = url;
      else if (current.type === 'carousel') {
        const items = [...(props.items || [])];
        const free = items.findIndex((i: any) => i.src === PHOTO_PENDING);
        if (url !== PHOTO_PENDING && free >= 0) items[free] = { ...items[free], src: url }; else items.push({ src: url });
        props.items = items.slice(0, 12);
      } else fail('set_photo vale para imagem e carrossel. Para fundo use set_background.');
      if (url !== PHOTO_PENDING && !(props.items || []).some((i: any) => i.src === PHOTO_PENDING)) delete props.photoWanted;
      return [{ op: 'replace', node: { ...current, props } }];
    }
    case 'move': {
      const item = needNode(content, op.id);
      const target = needNode(content, op.before || op.after);
      const kind = levelOf(content.nodes, item.id);
      const list = placeNode(removeNode(content.nodes, item.id), item, kind, target.id, op.before ? 'before' : 'after');
      const at = parentOf(list, item.id) || fail('Não consegui mover para lá.');
      // mudou de nível (ganhou um container em volta): sai de um lugar e entra no outro
      if (at!.parentId && !findNode(content.nodes, at!.parentId)) return [{ op: 'remove', id: item.id }, inserted({ ...content, nodes: removeNode(content.nodes, item.id) }, list)];
      return [{ op: 'move', id: item.id, parentId: at!.parentId, index: at!.index }];
    }
    case 'remove': return [{ op: 'remove', id: needNode(content, op.id).id }];
    case 'set_page': {
      const s: any = { ...content.settings };
      for (const k of ['primary', 'textColor', 'background'] as const) if (op[k]) s[k] = HEX.test(String(op[k])) ? String(op[k]) : fail(`${k} é uma cor, ex.: #0F172A.`);
      if (op.font) s.font = FONT.test(String(op.font)) ? String(op.font) : fail('Fonte inválida.');
      if (op.title !== undefined) s.title = str(op.title, 70);
      if (op.description !== undefined) s.description = str(op.description, 160);
      if (op.whatsapp !== undefined) s.whatsapp = str(op.whatsapp, 20).replace(/[^\d+() -]/g, '');
      return [{ op: 'settings', settings: s }];
    }
    default: return fail(`A operação "${op?.op}" não existe. Veja site_catalog.`);
  }
}

export async function editPage(ctx: SiteCtx, args: any) {
  await guard(ctx);
  const page = await loadPage(ctx, args.page_id);
  if (page.builder === 'person') fail('A pessoa assumiu a construção desta página. Não altere: espere ela clicar em "Devolver ao Fiore".');
  const ops = arr(args.operations);
  if (!ops.length || ops.length > MAX_OPS) fail(`Mande de 1 a ${MAX_OPS} operações por vez.`);
  const events = await isEvents(ctx.masterId);
  const venue = (await venuesOf(ctx)).find(v => v.id === page.venue_id) || fail('Negócio não encontrado.');
  const forms = await formsOf(ctx, page.venue_id);
  const brand: Brand = { name: venue.name, logoUrl: venue.logo_url || undefined, address: venue.address || undefined, phone: venue.phone || undefined, formSlug: forms[0]?.slug };

  const original: PageContent = normalize(page.draft);
  let content = original;
  const steps: BuildStep[] = [];
  for (let i = 0; i < ops.length; i++) {
    try {
      for (const step of await stepsFor(ctx, page, content, ops[i], events, brand)) { content = applyStep(content, step); steps.push(step); }
    } catch (e) { throw e instanceof SiteError ? new SiteError(`Operação ${i + 1}: ${e.message} Nada desta chamada foi aplicado.`) : e; }
  }
  if (JSON.stringify(content).length > MAX_DRAFT) fail('A página ficou grande demais.');

  // primeira alteração numa página que já tinha conteúdo: guarda como estava
  if (page.builder !== 'fiore' && original.nodes.length) {
    await db().from('landing_versions').insert({ master_id: ctx.masterId, page_id: page.id, content: page.draft });
  }
  // grava só se ninguém mexeu nem assumiu no meio do caminho
  const { data: saved, error } = await db().from('landing_pages')
    .update({ draft: content, builder: 'fiore', builder_contact_id: ctx.contactId, builder_seen_at: new Date().toISOString() })
    .eq('id', page.id).eq('master_id', ctx.masterId).eq('updated_at', page.updated_at).select('id');
  if (error) fail(error.message);
  if (!saved?.length) fail('A página mudou enquanto você editava (ou a pessoa assumiu). Leia com get_page e tente de novo.');
  const { error: stepError } = await db().from('landing_build_steps').insert(steps.map(step => ({ master_id: ctx.masterId, page_id: page.id, step })));
  if (stepError) console.error('[fiore] passos da página', stepError.message);
  await keepTurn(ctx.phone);
  const added = steps.filter(s => s.op === 'insert').map(s => outline([(s as any).node], (s as any).parentId ? 1 : 0)[0]);
  return { applied: ops.length, added, missing_photos: pendingPhotos(content.nodes) };
}

/* ───────────── fotos ───────────── */

/** Copia a foto que a pessoa mandou (some em 30 dias) para a pasta permanente das páginas da conta. */
export async function savePhoto(ctx: SiteCtx, args: any) {
  await guard(ctx);
  const url = String(args.media_url || '').trim();
  const { data: media } = await db().from('fiore_media').select('mime, kind, url, storage_key').eq('phone', ctx.phone).eq('url', url).maybeSingle();
  if (!media) fail('Foto não encontrada entre as mídias deste telefone (use list_media).');
  if (media!.kind !== 'image' || !/^image\/(jpe?g|png|webp)$/i.test(media!.mime || '')) fail('Só foto JPG, PNG ou WebP.');
  const sb = storageClient() || fail('Armazenamento indisponível.');
  const key = media!.storage_key || mediaKeyFromUrl(url);
  const { data: blob, error } = await sb!.storage.from(MEDIA_BUCKET).download(key!);
  if (error || !blob) fail('Não consegui ler a foto.');
  const ext = media!.mime.split('/')[1].replace('jpeg', 'jpg');
  const saved = await putMedia(`sites/${ctx.masterId}/fiore_${Date.now()}_${randomInt(1000, 9999)}.${ext}`, Buffer.from(await blob!.arrayBuffer()), media!.mime);
  await keepTurn(ctx.phone);
  return { url: saved, note: 'Use esta url em set_background (photo) ou set_photo (url).' };
}

/* ───────────── conferir, concluir e publicar ───────────── */

function problems(content: PageContent): string[] {
  const out: string[] = [];
  const all: PageNode[] = [];
  const walk = (list: PageNode[]) => list.forEach(n => { all.push(n); walk(n.children || []); });
  walk(content.nodes);
  if (!content.nodes.length) out.push('A página está vazia.');
  const photos = pendingPhotos(content.nodes);
  if (photos.length) out.push(`Faltam ${photos.length} foto(s): ${photos.map(p => p.wanted).join('; ')}.`);
  if (all.some(n => n.type === 'button' && n.props.href === '#formulario') && !all.some(n => n.type === 'form')) out.push('Há botão que leva ao formulário, mas a página não tem formulário.');
  if (all.some(n => n.type === 'form' && !n.props.formSlug)) out.push('O formulário não está ligado a um funil: a pessoa precisa criar um formulário em Origens.');
  if (all.some(n => n.type === 'map' && !n.props.address)) out.push('O mapa está sem endereço.');
  if (!content.settings.description) out.push('Falta a descrição para o Google.');
  return out;
}

export async function checkPage(ctx: SiteCtx, args: any) {
  await guard(ctx);
  const page = await loadPage(ctx, args.page_id);
  return { problems: problems(normalize(page.draft)) };
}

export async function finishPage(ctx: SiteCtx, args: any) {
  await guard(ctx);
  const page = await loadPage(ctx, args.page_id);
  if (page.builder === 'fiore') await db().from('landing_pages').update({ builder: null }).eq('id', page.id).eq('master_id', ctx.masterId).eq('builder', 'fiore');
  return { released: true, problems: problems(normalize(page.draft)), note: 'A página segue em rascunho. Peça para a pessoa revisar em Site e páginas. Para publicar pelo WhatsApp use request_publish.' };
}

export interface PublishPlan { publish: { page_id: string; updated_at: string; name: string } }

/** Monta o pedido de publicação; o código de aprovação é enviado pelo fluxo do construtor. */
export async function publishRequest(ctx: SiteCtx, args: any): Promise<{ plan: PublishPlan; summary: string }> {
  await guard(ctx);
  const page = await loadPage(ctx, args.page_id);
  const content = normalize(page.draft);
  if (!content.nodes.length) fail('A página está vazia.');
  const photos = pendingPhotos(content.nodes);
  const { data: site } = await db().from('landing_sites').select('slug').eq('venue_id', page.venue_id).eq('master_id', ctx.masterId).maybeSingle();
  if (!site?.slug) fail('Este negócio ainda não tem endereço. A pessoa escolhe em Site e páginas antes de publicar.');
  const summary = `*Publicar página*\n\n"${page.name}" em ${site!.slug}.sistemaf5.com.br${page.path ? `/${page.path}` : ''}${photos.length ? `\n\nAtenção: ${photos.length} foto(s) ainda não chegaram e vão aparecer com o fundo cinza:\n- ${photos.map(p => p.wanted).join('\n- ')}` : ''}\n\nRevise em Site e páginas antes de aprovar.`;
  return { plan: { publish: { page_id: page.id, updated_at: page.updated_at, name: page.name } }, summary };
}

/** Publica depois da aprovação. Se a página mudou desde o pedido, nada é publicado. */
export async function applyPublish(masterId: string, plan: PublishPlan['publish']) {
  const { data: page } = await db().from('landing_pages').select('id, draft, updated_at').eq('id', plan.page_id).eq('master_id', masterId).maybeSingle();
  if (!page) fail('A página não existe mais.');
  if (page!.updated_at !== plan.updated_at) fail('A página foi alterada depois do pedido. Peça de novo para publicar a versão atual.');
  const { data: ent } = await db().rpc('f5_entitlements', { p_master: masterId });
  if ((ent as any)?.modules?.sites !== true) fail('O plano desta conta não inclui Site e páginas.');
  const { error } = await db().from('landing_pages').update({ published: page!.draft, published_at: new Date().toISOString(), builder: null }).eq('id', page!.id).eq('master_id', masterId);
  if (error) fail(error.message);
  await db().from('landing_versions').insert({ master_id: masterId, page_id: page!.id, content: page!.draft });
}

