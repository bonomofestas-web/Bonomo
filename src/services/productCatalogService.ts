import { supabase, isSupabaseConfigured } from '../lib/supabase';
import { cloudflareR2Service } from '../lib/cloudflareR2';
import type { CatalogArea } from '../utils/accessPermissions';
import { publishProblem, MAX_VIDEO_MB } from '../components/admin/catalog/catalogFormat';

/** Catálogo de Produtos e Serviços. Leitura direta (RLS por conta, setor e negócio); gravação só pelas funções do banco. */

export type CatalogKind = 'servico' | 'produto';
export type CatalogStatus = 'rascunho' | 'publicado' | 'arquivado';
export type CatalogFileRole = 'capa' | 'galeria' | 'tabela' | 'material';

export interface CatalogFile {
  role: CatalogFileRole;
  url: string;
  title?: string | null;
  how_to_use?: string | null;
  sendable?: boolean;
  mime_type?: string | null;
  file_name?: string | null;
  size_bytes?: number | null;
  extracted_text?: string | null;
}

export interface CatalogItem {
  id: string;
  venue_id: string;
  area: CatalogArea;
  kind: CatalogKind;
  name: string;
  category: string | null;
  summary: string | null;
  description: string | null;
  includes: string[];
  excludes: string[];
  faq: Array<{ q: string; a: string }>;
  price_mode: 'fixo' | 'variavel';
  price: number | null;
  price_text: string | null;
  payment_terms: string | null;
  valid_until: string | null;
  status: CatalogStatus;
  stock_qty: number;
  /** pipelines com acesso (vazio = todas do negócio) */
  funnel_ids?: string[];
  cover_url: string | null;
  created_by?: string | null;
  created_by_name: string | null;
  created_at: string;
  updated_by?: string | null;
  updated_by_name: string | null;
  updated_at: string;
}

export interface StockMovement {
  id: string;
  quantity: number;
  reason: 'entrada' | 'ajuste' | 'venda' | 'estorno';
  note: string | null;
  author_name: string | null;
  created_at: string;
}

const LIST_COLS = 'id, venue_id, area, kind, name, category, summary, price_mode, price, status, stock_qty, funnel_ids, cover_url, created_by, created_by_name, created_at, updated_by, updated_by_name, updated_at';

const fail = (error: { message: string } | null) => { if (error) throw new Error(error.message); };

/** Avisa os avatares logo após salvar. Se falhar, o agendador do servidor repete: não atrapalha o salvamento. */
async function announce(itemId: string) {
  if (!isSupabaseConfigured) return;
  try {
    const { data } = await supabase.auth.getSession();
    const token = data.session?.access_token;
    if (!token) return;
    await fetch('/api/mcp?action=admin', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', authorization: `Bearer ${token}` },
      body: JSON.stringify({ op: 'catalog_notify', item_id: itemId }),
    });
  } catch { /* repetido pelo agendador */ }
}

/** Planilha vira texto, para o avatar ler a tabela sem depender de abrir Excel. */
async function spreadsheetText(file: File): Promise<string | null> {
  if (/\.(csv|txt)$/i.test(file.name)) return (await file.text()).slice(0, 20000);
  if (!/\.xlsx$/i.test(file.name)) return null;
  try {
    const { default: readXlsxFile } = await import('read-excel-file/browser');
    const sheets = await readXlsxFile(file);
    const cell = (v: unknown) => (v == null ? '' : v instanceof Date ? v.toLocaleDateString('pt-BR', { timeZone: 'UTC' }) : String(v));
    return sheets.map(s => `## ${s.sheet}\n${s.data.map(r => r.map(cell).join(' | ')).join('\n')}`).join('\n\n').slice(0, 20000);
  } catch {
    return null; // planilha protegida ou inválida: o arquivo segue anexado
  }
}

export const productCatalogService = {
  async list(masterId: string, area: CatalogArea, venueIds: string[]): Promise<CatalogItem[]> {
    if (!masterId || venueIds.length === 0) return [];
    const { data, error } = await supabase.from('product_items').select(LIST_COLS)
      .eq('master_id', masterId).eq('area', area).in('venue_id', venueIds).order('name');
    fail(error);
    return (data || []) as unknown as CatalogItem[];
  },

  async get(masterId: string, id: string): Promise<{ item: CatalogItem; files: CatalogFile[] }> {
    const [item, files] = await Promise.all([
      supabase.from('product_items').select('*').eq('master_id', masterId).eq('id', id).single(),
      supabase.from('product_item_files').select('role, url, title, how_to_use, sendable, mime_type, file_name, size_bytes, extracted_text')
        .eq('master_id', masterId).eq('item_id', id).order('position'),
    ]);
    fail(item.error); fail(files.error);
    return { item: item.data as CatalogItem, files: (files.data || []) as CatalogFile[] };
  },

  /** Um salvamento = uma versão nova do item. */
  async save(item: Partial<CatalogItem>, files: CatalogFile[]): Promise<string> {
    const { data, error } = await supabase.rpc('f5_catalog_save', { p_item: item, p_files: files });
    fail(error);
    void announce(data as string);
    return data as string;
  },

  /** Publica um rascunho sem abrir o cadastro. Devolve o que falta quando não dá para publicar. */
  async approve(masterId: string, id: string): Promise<string> {
    const { item, files } = await this.get(masterId, id);
    const problem = publishProblem(item, files);
    if (!problem) await this.save({ ...item, status: 'publicado' }, files);
    return problem;
  },

  /** Apaga de vez. Item publicado é arquivado antes, para os avatares serem avisados. */
  async remove(masterId: string, id: string): Promise<void> {
    const { item, files } = await this.get(masterId, id);
    if (item.status === 'publicado') {
      const { error } = await supabase.rpc('f5_catalog_save', { p_item: { ...item, status: 'arquivado' }, p_files: files });
      fail(error);
      await announce(id);
    }
    const { error } = await supabase.rpc('f5_catalog_delete', { p_item: id });
    fail(error);
  },

  async moveStock(id: string, quantity: number, reason: 'entrada' | 'ajuste', note: string): Promise<number> {
    const { data, error } = await supabase.rpc('f5_catalog_stock_move', { p_item: id, p_quantity: quantity, p_reason: reason, p_note: note });
    fail(error);
    void announce(id);
    return data as number;
  },

  async movements(masterId: string, itemId: string): Promise<StockMovement[]> {
    const { data, error } = await supabase.from('product_stock_movements').select('id, quantity, reason, note, author_name, created_at')
      .eq('master_id', masterId).eq('item_id', itemId).order('created_at', { ascending: false }).limit(50);
    fail(error);
    return (data || []) as StockMovement[];
  },

  /** Materiais vão para ".../documentos" (foto continua JPEG, que o WhatsApp aceita); capa e galeria podem virar WebP. */
  async upload(masterId: string, file: File, role: CatalogFileRole): Promise<CatalogFile> {
    if (file.type.startsWith('video/') && file.size > MAX_VIDEO_MB * 1024 * 1024) throw new Error(`Vídeo acima de ${MAX_VIDEO_MB} MB.`);
    const folder = `catalog/${masterId}/${role === 'material' || role === 'tabela' ? 'documentos' : 'fotos'}`;
    const url = await cloudflareR2Service.uploadFile(file, folder);
    return {
      role, url, file_name: file.name, mime_type: file.type || null, size_bytes: file.size,
      title: role === 'material' || role === 'tabela' ? file.name.replace(/\.[^.]+$/, '') : null,
      sendable: false,
      extracted_text: await spreadsheetText(file),
    };
  },
};
