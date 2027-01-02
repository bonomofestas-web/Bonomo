import { AgentError, db, isUuid, sendWhatsAppMedia, type AgentCtx } from './mcp-scope.js';

/**
 * Catálogo visto pelo avatar: só itens PUBLICADOS, da área dele (comercial ou pós-venda) e do negócio do funil dele.
 * Negócio, área e conta vêm do contexto, nunca do agente.
 */

const scoped = (ctx: AgentCtx, cols: string, anyStatus = false) => {
  const q = db().from('product_items').select(cols)
    .eq('master_id', ctx.masterId).eq('venue_id', ctx.funnel.venueId || '00000000-0000-0000-0000-000000000000').eq('area', ctx.mode);
  return anyStatus ? q : q.eq('status', 'publicado');
};

const LIST = 'id, status, kind, name, category, summary, price_mode, price, valid_until, stock_qty, funnel_ids, version, updated_at';

/** Item sem pipeline marcada vale para todas; senão, precisa incluir um funil do avatar (ou o principal do subfunil dele). */
const forMyFunnels = (ctx: AgentCtx, i: any) => !i.funnel_ids?.length || (ctx.funnels || []).some(f => i.funnel_ids.includes(f.parentId || f.id));

const shape = (i: any) => ({
  catalog_item_id: i.id,
  type: i.kind,
  name: i.name,
  category: i.category,
  summary: i.summary,
  price: i.price_mode === 'fixo' ? Number(i.price) : null,
  price_mode: i.price_mode,
  ...(i.valid_until ? { price_valid_until: i.valid_until } : {}),
  ...(i.kind === 'produto' ? { in_stock: i.stock_qty > 0, stock: i.stock_qty } : {}),
  ...(i.status && i.status !== 'publicado' ? { status: i.status, warning: 'Não publicado: não ofereça ao cliente.' } : {}),
  version: i.version,
  updated_at: i.updated_at,
});

export async function listCatalog(ctx: AgentCtx, includeDrafts = false) {
  const { data, error } = await scoped(ctx, LIST, includeDrafts).order('name').limit(200);
  if (error) throw new AgentError('Não consegui ler o catálogo.');
  return { items: (data || []).filter((i: any) => forMyFunnels(ctx, i)).map(shape), tip: 'Use get_catalog_item para ver o que inclui, a tabela de preço e os materiais.' };
}

async function loadItem(ctx: AgentCtx, id: string, anyStatus = false) {
  if (!isUuid(id)) throw new AgentError('catalog_item_id inválido (use list_catalog).');
  const { data } = await scoped(ctx, '*', anyStatus).eq('id', id).maybeSingle();
  if (!data || !forMyFunnels(ctx, data)) throw new AgentError('Item não encontrado no seu catálogo.');
  return data as any;
}

export async function getCatalogItem(ctx: AgentCtx, id: string) {
  const item = await loadItem(ctx, id, true);
  const { data: files } = await db().from('product_item_files').select('id, role, title, how_to_use, sendable, url, mime_type, file_name, extracted_text')
    .eq('item_id', item.id).eq('master_id', ctx.masterId).order('position');
  return {
    ...shape(item),
    description: item.description,
    includes: item.includes,
    does_not_include: item.excludes,
    price_explanation: item.price_text,
    payment_terms: item.payment_terms,
    faq: item.faq,
    files: (files || []).map((f: any) => ({
      file_id: f.id,
      kind: f.role === 'tabela' ? 'price_table' : f.role === 'material' ? 'support_material' : String(f.mime_type || '').startsWith('video/') ? 'video' : 'photo',
      title: f.title || f.file_name,
      how_to_use: f.how_to_use,
      ...(f.role === 'capa' || f.role === 'galeria' ? { description: f.how_to_use } : {}),
      can_send_to_client: f.role === 'capa' || f.role === 'galeria' ? true : Boolean(f.sendable),
      url: f.url,
      mime_type: f.mime_type,
      ...(f.extracted_text ? { text_content: f.extracted_text } : {}),
    })),
  };
}

export async function sendCatalogFile(ctx: AgentCtx, leadRef: string, itemId: string, fileId: string, caption?: string) {
  const item = await loadItem(ctx, itemId);
  if (!isUuid(fileId)) throw new AgentError('file_id inválido (use get_catalog_item).');
  const { data: f } = await db().from('product_item_files').select('role, title, sendable, url, mime_type, file_name, size_bytes')
    .eq('id', fileId).eq('item_id', item.id).eq('master_id', ctx.masterId).maybeSingle();
  if (!f) throw new AgentError('Arquivo não encontrado neste item.');
  const photo = f.role === 'capa' || f.role === 'galeria';
  if (!photo && !f.sendable) throw new AgentError('Este material é de uso interno: não pode ser enviado ao cliente.');
  const mime = String(f.mime_type || '');
  // vídeo só toca no WhatsApp como MP4 leve; o resto vai como arquivo
  const type = mime.startsWith('video/') ? (mime === 'video/mp4' && Number(f.size_bytes || 0) <= 16 * 1024 * 1024 ? 'video' : 'document')
    : photo || mime.startsWith('image/') ? 'image' : 'document';
  return sendWhatsAppMedia(ctx, leadRef, { type, url: f.url, caption, fileName: f.file_name || f.title || undefined, contentType: mime || undefined }, true);
}
