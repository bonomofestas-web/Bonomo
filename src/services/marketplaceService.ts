import { supabase } from '../lib/supabase';

/** Item do catálogo do Marketplace (avatar de IA à venda). O catálogo é da plataforma; a Gestão edita. */
export interface MarketplaceItem {
  id: string; name: string; role_title: string; tagline: string; description: string; photo_url: string | null;
  price_cents: number; period_label: string; schedule_text: string; limits_text: string;
  what_it_does: string[]; impacts: string[]; active: boolean; sort_order: number;
  /** 'addon' = extra que soma ao limite do plano (addon_limit += addon_qty) em vez de um avatar. */
  kind: 'avatar' | 'addon'; addon_limit: string | null; addon_qty: number;
}
export type OrderStatus = 'pending' | 'contacted' | 'done' | 'canceled';
export interface MarketplaceOrder {
  id: string; item_id: string; item_name: string; note: string | null; status: OrderStatus; created_at: string; handled_at: string | null;
}
export interface PlatformOrder extends MarketplaceOrder { master_id: string; requested_by_name: string | null; account_name: string | null; email: string | null }

const ITEM_COLS = 'id, name, role_title, tagline, description, photo_url, price_cents, period_label, schedule_text, limits_text, what_it_does, impacts, active, sort_order, kind, addon_limit, addon_qty';
const strings = (v: unknown): string[] => (Array.isArray(v) ? v.map(String) : []);
const clean = (r: any): MarketplaceItem => ({ ...r, kind: r.kind === 'addon' ? 'addon' : 'avatar', addon_qty: r.addon_qty || 1, what_it_does: strings(r.what_it_does), impacts: strings(r.impacts) });

export const priceText = (cents: number) => (cents / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', minimumFractionDigits: cents % 100 ? 2 : 0 });

export const marketplaceService = {
  async items(): Promise<MarketplaceItem[]> {
    const { data, error } = await supabase.from('marketplace_items').select(ITEM_COLS).order('sort_order').order('created_at');
    if (error) throw new Error('Não foi possível carregar a loja.');
    return (data || []).map(clean);
  },
  async myOrders(): Promise<MarketplaceOrder[]> {
    const { data, error } = await supabase.from('marketplace_orders').select('id, item_id, item_name, note, status, created_at, handled_at').order('created_at', { ascending: false }).limit(50);
    if (error) throw new Error('Não foi possível carregar seus pedidos.');
    return (data || []) as MarketplaceOrder[];
  },
  async request(item: MarketplaceItem, note: string): Promise<void> {
    const { error } = await supabase.rpc('marketplace_request', { p_item_id: item.id, p_item_name: item.name, p_note: note.trim() || null });
    if (error) throw new Error(error.message || 'Não foi possível enviar o pedido.');
  },
  // Central de Gestão
  async platformItems(): Promise<MarketplaceItem[]> {
    const { data, error } = await supabase.rpc('platform_marketplace_items');
    if (error) throw new Error(error.message);
    return ((data as any[]) || []).map(clean);
  },
  async saveItem(item: MarketplaceItem): Promise<void> {
    const { error } = await supabase.rpc('platform_marketplace_item_save', { p: item });
    if (error) throw new Error(error.message);
  },
  async deleteItem(id: string): Promise<void> {
    const { error } = await supabase.rpc('platform_marketplace_item_delete', { p_id: id });
    if (error) throw new Error(error.message);
  },
  async platformOrders(): Promise<PlatformOrder[]> {
    const { data, error } = await supabase.rpc('platform_marketplace_orders');
    if (error) throw new Error(error.message);
    return (data as PlatformOrder[]) || [];
  },
  async setOrderStatus(id: string, status: OrderStatus): Promise<void> {
    const { error } = await supabase.rpc('platform_marketplace_set_status', { p_id: id, p_status: status });
    if (error) throw new Error(error.message);
  },
};
