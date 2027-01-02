import { randomUUID } from 'node:crypto';
import { AgentError, db, isUuid, type AgentCtx } from './mcp-scope.js';
import { download, mimeOf, safeName, MediaError } from './agent-files.js';
import { MEDIA_BUCKET, mediaKeyFromUrl, mediaPublicBase, signedMediaUpload } from './storage.js';
import { deliverCatalogNotices } from './catalog-notify.js';

/**
 * Cadastro do catálogo pelo avatar, a pedido da equipe. Conta, negócio e área vêm do contexto, nunca do agente.
 * Provisório: quando o Fiore passar a cadastrar produtos, é só desligar AGENT_CATALOG_WRITE.
 */
export const AGENT_CATALOG_WRITE = true;

const ROLES = ['capa', 'galeria', 'tabela', 'material'];
const STATUS = ['rascunho', 'publicado', 'arquivado'];
const MAX_BASE64 = 3 * 1024 * 1024;
const MAX_VIDEO = 100 * 1024 * 1024;

const venueOf = (ctx: AgentCtx) => {
  if (!ctx.funnel.venueId) throw new AgentError('Seu funil não está ligado a um negócio.');
  return ctx.funnel.venueId;
};
const clean = (v: unknown, max = 8000) => (v == null ? null : String(v).trim().slice(0, max) || null);
const list = (v: unknown) => (Array.isArray(v) ? v.map(x => String(x).trim().slice(0, 500)).filter(Boolean).slice(0, 100) : []);

/** Item do negócio e da área do avatar, em qualquer situação, dentro das pipelines dele. */
async function ownItem(ctx: AgentCtx, id: unknown) {
  if (!isUuid(String(id || ''))) throw new AgentError('catalog_item_id inválido (use list_catalog com include_drafts).');
  const { data } = await db().from('product_items').select('*').eq('id', String(id)).eq('master_id', ctx.masterId)
    .eq('venue_id', venueOf(ctx)).eq('area', ctx.mode).maybeSingle();
  const item = data as any;
  if (!item || (item.funnel_ids?.length && !(ctx.funnels || []).some(f => item.funnel_ids.includes(f.parentId || f.id)))) {
    throw new AgentError('Item não encontrado no seu catálogo.');
  }
  return item;
}

const author = (ctx: AgentCtx) => ({ updated_by: ctx.agentId, updated_by_name: ctx.agentName, updated_at: new Date().toISOString() });

/** Nova versão do item (o banco marca o aviso aos avatares). */
async function bump(ctx: AgentCtx, item: any, patch: Record<string, unknown> = {}) {
  const { data, error } = await db().from('product_items').update({ ...patch, ...author(ctx), version: item.version + 1 })
    .eq('id', item.id).eq('master_id', ctx.masterId).eq('version', item.version).select('id');
  if (error || !data?.length) throw new AgentError('O item mudou enquanto você editava. Leia de novo e repita.');
  await deliverCatalogNotices({ masterId: ctx.masterId, itemId: item.id }).catch(() => 0);
}

export async function saveCatalogItem(ctx: AgentCtx, a: any) {
  const old = a.catalog_item_id ? await ownItem(ctx, a.catalog_item_id) : null;
  const patch: Record<string, unknown> = {};
  const has = (k: string) => a[k] !== undefined;

  if (has('name')) patch.name = clean(a.name, 200);
  if (has('type')) {
    if (!['servico', 'produto'].includes(a.type)) throw new AgentError('type deve ser "servico" ou "produto".');
    patch.kind = a.type;
  }
  for (const [arg, col] of [['category', 'category'], ['summary', 'summary'], ['description', 'description'], ['price_explanation', 'price_text'], ['payment_terms', 'payment_terms']]) {
    if (has(arg)) patch[col] = clean(a[arg]);
  }
  if (has('includes')) patch.includes = list(a.includes);
  if (has('does_not_include')) patch.excludes = list(a.does_not_include);
  if (has('faq')) patch.faq = (Array.isArray(a.faq) ? a.faq : []).map((f: any) => ({ q: clean(f?.q, 500), a: clean(f?.a, 4000) })).filter((f: any) => f.q && f.a).slice(0, 50);
  if (has('price_mode')) {
    if (!['fixo', 'variavel'].includes(a.price_mode)) throw new AgentError('price_mode deve ser "fixo" ou "variavel".');
    patch.price_mode = a.price_mode;
  }
  if (has('price')) {
    const price = a.price === null ? null : Number(a.price);
    if (price !== null && !(price >= 0 && price < 1e12)) throw new AgentError('price inválido.');
    patch.price = price;
  }
  if (has('price_valid_until')) {
    const day = clean(a.price_valid_until, 10);
    if (day && !/^\d{4}-\d{2}-\d{2}$/.test(day)) throw new AgentError('price_valid_until: use AAAA-MM-DD.');
    patch.valid_until = day;
  }
  if (has('status')) {
    if (!STATUS.includes(a.status)) throw new AgentError('status deve ser rascunho, publicado ou arquivado.');
    patch.status = a.status;
  }

  const next = { kind: 'servico', price_mode: 'fixo', status: 'rascunho', ...old, ...patch } as any;
  if (!next.name) throw new AgentError('Informe o nome (name).');
  if (next.price_mode === 'variavel') patch.price = null;
  else if (next.status === 'publicado' && next.price == null) throw new AgentError('Para publicar com preço fixo, informe price (ou use price_mode "variavel").');

  const stock = has('stock') ? Math.trunc(Number(a.stock)) : null;
  if (stock !== null && (next.kind !== 'produto' || !(stock >= 0 && stock <= 1e6))) throw new AgentError('stock só vale para produto, com número a partir de zero.');

  let id = old?.id as string | undefined;
  if (old) await bump(ctx, old, patch);
  else {
    const { data, error } = await db().from('product_items').insert({
      ...patch, kind: next.kind, master_id: ctx.masterId, venue_id: venueOf(ctx), area: ctx.mode,
      created_by: ctx.agentId, created_by_name: ctx.agentName, ...author(ctx),
    }).select('id').single();
    if (error || !data) throw new AgentError('Não consegui criar o item.');
    id = (data as any).id;
    await deliverCatalogNotices({ masterId: ctx.masterId, itemId: id }).catch(() => 0);
  }

  const diff = stock === null ? 0 : stock - Number(old?.stock_qty || 0);
  if (diff) {
    const { error } = await db().from('product_stock_movements').insert({ master_id: ctx.masterId, item_id: id, quantity: diff, reason: 'ajuste', note: 'Informado pelo avatar', author_id: ctx.agentId, author_name: ctx.agentName });
    if (error) throw new AgentError('Item salvo, mas não consegui ajustar o estoque.');
    await db().from('product_items').update({ stock_qty: stock }).eq('id', id!).eq('master_id', ctx.masterId);
    await deliverCatalogNotices({ masterId: ctx.masterId, itemId: id }).catch(() => 0);
  }

  return { catalog_item_id: id, status: next.status, ...(next.status === 'rascunho' ? { tip: 'Rascunho: clientes e avatares ainda não veem. Publique com status "publicado" quando a equipe pedir.' } : {}) };
}

const folder = (ctx: AgentCtx, role: string) => `catalog/${ctx.masterId}/${role === 'capa' || role === 'galeria' ? 'fotos' : 'documentos'}`;
/** Arquivo que já está no nosso armazenamento só vale se estiver na pasta de catálogo desta conta. */
const ownKey = (ctx: AgentCtx, key: string) => new RegExp(`^(local_dev/)?catalog/${ctx.masterId}/`).test(key) && !key.includes('..');

export async function catalogUploadLink(ctx: AgentCtx, a: any) {
  const mime = mimeOf(a.content_type, String(a.file_name || ''));
  if (mime === 'application/octet-stream') throw new AgentError('Informe content_type (ex.: application/pdf) ou um file_name com extensão.');
  const { uploadUrl, publicUrl } = await signedMediaUpload(`${folder(ctx, String(a.role || 'material'))}/agent_${randomUUID()}_${safeName(String(a.file_name || ''), mime)}`);
  return { upload_url: uploadUrl, method: 'PUT', headers: { 'Content-Type': mime }, expires_in_seconds: 7200, url: publicUrl, next: 'Depois do PUT, chame save_catalog_file com esta url.' };
}

async function storeFile(ctx: AgentCtx, role: string, a: any) {
  const url = String(a.url || '').trim();
  const name = String(a.file_name || '');
  if (url && a.base64) throw new AgentError('Mande url OU base64, não os dois.');
  if (url.startsWith(`${mediaPublicBase()}/`)) {
    const key = mediaKeyFromUrl(url);
    if (!key || !ownKey(ctx, key)) throw new AgentError('Este link é de outro arquivo do sistema. Use get_catalog_upload_link.');
    const fileName = name || key.split('/').pop()!;
    const { data: info, error } = await db().storage.from(MEDIA_BUCKET).info(key);
    if (error || !info) throw new AgentError('O arquivo ainda não chegou. Faça o PUT no upload_url e tente de novo.');
    const mime = mimeOf(a.content_type || info.contentType, key);
    const size = Number(info.size) || null;
    if (mime.startsWith('video/') && Number(size) > MAX_VIDEO) throw new AgentError('Vídeo acima de 100 MB: envie um menor.');
    return { url, file_name: fileName, mime_type: mime, size_bytes: size };
  }
  let buf: Buffer;
  let mime: string;
  let base = name;
  if (url) {
    if (!/^https:\/\//i.test(url) || url.length > 2000) throw new AgentError('url deve ser um link https público do arquivo.');
    const got = await download(url).catch(e => { throw new AgentError(e instanceof MediaError ? e.message.replace('get_media_upload_link', 'get_catalog_upload_link') : 'Não consegui baixar o arquivo.'); });
    buf = got.buf;
    if (!base) { try { base = decodeURIComponent(new URL(url).pathname.split('/').pop() || ''); } catch { base = ''; } }
    mime = mimeOf(a.content_type || got.mime, base);
  } else if (a.base64) {
    buf = Buffer.from(String(a.base64).replace(/^data:[^;]+;base64,/, ''), 'base64');
    if (buf.length > MAX_BASE64) throw new AgentError('Arquivo acima de 3 MB em base64: use get_catalog_upload_link.');
    mime = mimeOf(a.content_type, base);
  } else throw new AgentError('Mande o arquivo em url (link https) ou base64.');
  if (!buf.length) throw new AgentError('Arquivo vazio.');
  if (!/^(image\/(jpeg|png|webp|gif)|video\/|audio\/|application\/pdf|application\/vnd\.openxmlformats|text\/(plain|csv))/.test(mime)) {
    throw new AgentError('Tipo de arquivo não aceito. Use foto, PDF, documento, planilha, texto, áudio ou vídeo.');
  }
  const fileName = safeName(base, mime);
  const key = `${folder(ctx, role)}/agent_${randomUUID()}_${fileName}`;
  const { error } = await db().storage.from(MEDIA_BUCKET).upload(key, buf, { contentType: mime, cacheControl: '31536000', upsert: false });
  if (error) throw new AgentError('Não consegui guardar o arquivo agora.');
  return { url: db().storage.from(MEDIA_BUCKET).getPublicUrl(key).data.publicUrl, file_name: fileName, mime_type: mime, size_bytes: buf.length };
}

/** Anexa um arquivo novo ou, com file_id, muda título, "como usar", liberação de envio, ou remove. */
export async function saveCatalogFile(ctx: AgentCtx, a: any) {
  const item = await ownItem(ctx, a.catalog_item_id);
  const meta: Record<string, unknown> = {};
  if (a.title !== undefined) meta.title = clean(a.title, 200);
  if (a.how_to_use !== undefined) meta.how_to_use = clean(a.how_to_use, 2000);
  if (a.can_send_to_client !== undefined) meta.sendable = a.can_send_to_client === true;
  if (a.text_content !== undefined) meta.extracted_text = clean(a.text_content, 20000);
  if (a.role !== undefined && !ROLES.includes(a.role)) throw new AgentError('role deve ser capa, galeria, tabela ou material.');

  const files = () => db().from('product_item_files');
  let fileId: string | undefined = a.file_id ? String(a.file_id) : undefined;

  if (fileId) {
    if (!isUuid(fileId)) throw new AgentError('file_id inválido.');
    const q = a.remove === true ? files().delete() : files().update(a.role ? { ...meta, role: a.role } : meta);
    if (a.remove !== true && !a.role && !Object.keys(meta).length) throw new AgentError('Nada para mudar neste arquivo.');
    const { data, error } = await q.eq('id', fileId).eq('item_id', item.id).eq('master_id', ctx.masterId).select('id');
    if (error || !data?.length) throw new AgentError('Arquivo não encontrado neste item.');
  } else {
    const role = String(a.role || 'material');
    const stored = await storeFile(ctx, role, a);
    const { data: current } = await files().select('position').eq('item_id', item.id).eq('master_id', ctx.masterId).order('position', { ascending: false }).limit(1);
    // só há uma capa: a anterior passa para a galeria
    if (role === 'capa') await files().update({ role: 'galeria' }).eq('item_id', item.id).eq('master_id', ctx.masterId).eq('role', 'capa');
    const { data, error } = await files().insert({
      ...stored, ...meta, role, title: meta.title ?? (role === 'material' || role === 'tabela' ? stored.file_name.replace(/\.[^.]+$/, '') : null),
      sendable: meta.sendable ?? false, item_id: item.id, master_id: ctx.masterId, position: ((current as any)?.[0]?.position ?? -1) + 1,
    }).select('id').single();
    if (error || !data) throw new AgentError('Não consegui anexar o arquivo.');
    fileId = (data as any).id;
  }

  const { data: cover } = await files().select('url').eq('item_id', item.id).eq('master_id', ctx.masterId).eq('role', 'capa').limit(1);
  await bump(ctx, item, { cover_url: (cover as any)?.[0]?.url || null });
  return { catalog_item_id: item.id, file_id: fileId, ...(a.remove === true ? { removed: true } : {}) };
}
