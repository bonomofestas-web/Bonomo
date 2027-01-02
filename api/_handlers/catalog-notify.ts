import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { attempt, record, loadHooks } from './agent-webhook.js';

/**
 * Aviso (webhook) aos avatares quando um item do catálogo muda. Recebe quem é avatar da MESMA área do item
 * (comercial ou pós-venda) com funil no negócio dele. O aviso é só o sinal: o conteúdo vem de get_catalog_item.
 */

const MAX_ATTEMPTS = 5;
let client: SupabaseClient | null = null;
const db = () => (client ||= createClient(process.env.VITE_SUPABASE_URL || '', process.env.SUPABASE_SERVICE_ROLE_KEY || '', { auth: { persistSession: false, autoRefreshToken: false } }));

const ITEM_COLS = 'id, master_id, venue_id, area, kind, name, status, version, stock_qty, funnel_ids, notify_attempts';

async function deliver(item: any): Promise<number> {
  const masterId: string = item.master_id;
  const hooks = await loadHooks(masterId);
  let sent = 0;
  let failed = 0;

  if (hooks.length) {
    const [{ data: agents }, { data: funnels }, { data: venue }, { data: known }] = await Promise.all([
      db().from('collaborators').select('id, role').eq('master_id', masterId).in('id', hooks.map(h => h.collaborator_id)),
      db().from('commercial_funnels').select('id, is_post_sale, parent_funnel_id').eq('master_id', masterId).eq('venue_id', item.venue_id),
      db().from('venues').select('name').eq('id', item.venue_id).eq('master_id', masterId).maybeSingle(),
      db().from('product_notices').select('agent_id, version, published, available').eq('item_id', item.id).eq('master_id', masterId),
    ]);
    const venueFunnels = new Set((funnels || []).filter((f: any) => Boolean(f.is_post_sale) === (item.area === 'pos_venda')
      && (!item.funnel_ids?.length || item.funnel_ids.includes(f.parent_funnel_id || f.id))).map((f: any) => f.id));
    const published = item.status === 'publicado';
    const available = item.kind !== 'produto' || item.stock_qty > 0;

    for (const hook of hooks) {
      if (!hook.enabled) continue;
      if ((agents || []).find((a: any) => a.id === hook.collaborator_id)?.role !== item.area) continue;
      const seen = (known || []).find((k: any) => k.agent_id === hook.collaborator_id) as any;
      // saiu das pipelines do avatar: quem já conhecia o item precisa deixar de oferecer
      const mine = hook.funnelIds.some(id => venueFunnels.has(id));
      if (!mine && !seen?.published) continue;
      const event = !published || !mine ? (seen?.published ? 'catalog.item_removed' : null)
        : !seen?.published ? 'catalog.item_published'
        : seen.version < item.version ? 'catalog.item_updated'
        : seen.available !== available ? 'catalog.stock_changed' : null;
      if (!event) continue;

      const res = await attempt(hook, event, {
        item: { id: item.id, name: item.name, kind: item.kind, area: item.area, version: item.version, ...(item.kind === 'produto' ? { available } : {}) },
        business: { id: item.venue_id, name: (venue as any)?.name || '' },
        hint: event === 'catalog.item_removed' ? 'Deixe de oferecer este item.' : 'Atualize o que você sabe: chame get_catalog_item.',
      }, `catalog-${item.id}-${item.version}-${event}`);
      await record(hook, res);
      if (!res.ok) { failed++; continue; }
      sent++;
      await db().from('product_notices').upsert({ item_id: item.id, agent_id: hook.collaborator_id, master_id: masterId, version: item.version, published: published && mine, available, delivered_at: new Date().toISOString() });
    }
  }

  // só baixa a pendência se o item não mudou de novo no meio do caminho
  const attempts = item.notify_attempts + 1;
  await db().from('product_items').update(failed && attempts < MAX_ATTEMPTS ? { notify_attempts: attempts } : { notify_pending: false })
    .eq('id', item.id).eq('master_id', masterId).eq('version', item.version).eq('stock_qty', item.stock_qty);
  return sent;
}

/** Entrega as pendências. Com masterId/itemId = logo após salvar; sem nada = repetição do agendador. */
export async function deliverCatalogNotices(p: { masterId?: string; itemId?: string } = {}): Promise<number> {
  let q = db().from('product_items').select(ITEM_COLS).eq('notify_pending', true).order('updated_at').limit(20);
  if (p.masterId) q = q.eq('master_id', p.masterId);
  if (p.itemId) q = q.eq('id', p.itemId);
  const { data, error } = await q;
  if (error) { console.error('[catalog] pendências', error.message); return 0; }
  let sent = 0;
  for (const item of data || []) sent += await deliver(item).catch(e => { console.error('[catalog] aviso', e?.message); return 0; });
  return sent;
}
