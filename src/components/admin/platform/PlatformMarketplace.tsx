// Central de Gestão > Marketplace: pedidos dos Masters e catálogo de avatares à venda (editável).
import React, { useCallback, useEffect, useState } from 'react';
import { Loader2, Pencil, Plus, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { marketplaceService, priceText, type MarketplaceItem, type OrderStatus, type PlatformOrder } from '../../../services/marketplaceService';
import { AMBER, Dialog, Field, GREEN, Pill, RED, Table, Tabs, card, dateTime, field, muted, primary, secondary, textarea } from './platformUi';

const STATUS: Record<OrderStatus, { text: string; color: string }> = {
  pending: { text: 'Aguardando', color: AMBER }, contacted: { text: 'Em contato', color: '#3B82F6' }, done: { text: 'Concluído', color: GREEN }, canceled: { text: 'Cancelado', color: RED },
};
const EMPTY: MarketplaceItem = { id: '', name: '', role_title: '', tagline: '', description: '', photo_url: null, price_cents: 0, period_label: 'por mês', schedule_text: '', limits_text: '', what_it_does: [], impacts: [], active: true, sort_order: 100 };
const lines = (v: string) => v.split('\n').map(x => x.trim()).filter(Boolean);

const ItemWindow: React.FC<{ initial: MarketplaceItem; isNew: boolean; onClose: () => void; onSaved: () => void }> = ({ initial, isNew, onClose, onSaved }) => {
  const [d, setD] = useState(initial);
  const [price, setPrice] = useState(String(initial.price_cents / 100).replace('.', ','));
  const [does, setDoes] = useState(initial.what_it_does.join('\n'));
  const [impacts, setImpacts] = useState(initial.impacts.join('\n'));
  const [busy, setBusy] = useState(false);
  const set = (patch: Partial<MarketplaceItem>) => setD(x => ({ ...x, ...patch }));
  const save = async () => {
    const cents = Math.round(Number(price.replace(/\./g, '').replace(',', '.')) * 100);
    if (!Number.isFinite(cents) || cents < 0) { toast.error('Preço inválido.'); return; }
    setBusy(true);
    try {
      const id = d.id.trim() || d.name.trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
      await marketplaceService.saveItem({ ...d, id, price_cents: cents, what_it_does: lines(does), impacts: lines(impacts) });
      toast.success('Item salvo.'); onSaved();
    } catch (e: any) { toast.error(e.message); } finally { setBusy(false); }
  };
  return (
    <Dialog title={isNew ? 'Novo avatar na loja' : `Editar ${initial.name}`} onClose={onClose}
      footer={<><button type="button" style={secondary} onClick={onClose}>Cancelar</button><button type="button" style={primary} disabled={busy || !d.name.trim()} onClick={() => void save()}>{busy ? 'Salvando...' : 'Salvar'}</button></>}>
      <Field title="Nome"><input style={field} value={d.name} onChange={e => set({ name: e.target.value })} /></Field>
      <Field title="Função (ex.: Atendimento pós-expediente)"><input style={field} value={d.role_title} onChange={e => set({ role_title: e.target.value })} /></Field>
      <Field title="Frase de destaque"><input style={field} value={d.tagline} onChange={e => set({ tagline: e.target.value })} /></Field>
      <Field title="Descrição"><textarea style={textarea} rows={4} value={d.description} onChange={e => set({ description: e.target.value })} /></Field>
      <Field title="Link da foto" hint="Pode ser a foto de um avatar já existente. Em branco mostra a inicial do nome."><input style={field} value={d.photo_url || ''} onChange={e => set({ photo_url: e.target.value || null })} /></Field>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
        <Field title="Preço (R$)"><input style={field} inputMode="decimal" value={price} onChange={e => setPrice(e.target.value)} /></Field>
        <Field title="Período"><input style={field} value={d.period_label} onChange={e => set({ period_label: e.target.value })} /></Field>
      </div>
      <Field title="Horário de atuação"><input style={field} value={d.schedule_text} onChange={e => set({ schedule_text: e.target.value })} /></Field>
      <Field title="Limites (ex.: até 200 conversas por mês)"><input style={field} value={d.limits_text} onChange={e => set({ limits_text: e.target.value })} /></Field>
      <Field title="O que faz (um item por linha)"><textarea style={textarea} rows={4} value={does} onChange={e => setDoes(e.target.value)} /></Field>
      <Field title="O que muda na operação (um item por linha)"><textarea style={textarea} rows={3} value={impacts} onChange={e => setImpacts(e.target.value)} /></Field>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
        <Field title="Ordem na loja"><input style={field} inputMode="numeric" value={d.sort_order} onChange={e => set({ sort_order: Number(e.target.value.replace(/\D/g, '')) || 0 })} /></Field>
        <Field title="Aparece na loja"><label style={{ display: 'flex', gap: 8, alignItems: 'center', height: 36 }}><input type="checkbox" checked={d.active} onChange={e => set({ active: e.target.checked })} /> Ativo</label></Field>
      </div>
    </Dialog>
  );
};

export const PlatformMarketplace: React.FC = () => {
  const [tab, setTab] = useState<'orders' | 'items'>('orders');
  const [orders, setOrders] = useState<PlatformOrder[] | null>(null);
  const [items, setItems] = useState<MarketplaceItem[] | null>(null);
  const [editing, setEditing] = useState<{ item: MarketplaceItem; isNew: boolean } | null>(null);
  const load = useCallback(async () => {
    try { const [o, i] = await Promise.all([marketplaceService.platformOrders(), marketplaceService.platformItems()]); setOrders(o); setItems(i); }
    catch (e: any) { toast.error(e.message); setOrders(s => s || []); setItems(s => s || []); }
  }, []);
  useEffect(() => { void load(); }, [load]);
  if (!orders || !items) return <div style={muted}><Loader2 size={16} className="spin" /></div>;

  const setStatus = async (id: string, s: OrderStatus) => { try { await marketplaceService.setOrderStatus(id, s); await load(); } catch (e: any) { toast.error(e.message); } };
  const remove = async (it: MarketplaceItem) => { if (!window.confirm(`Apagar "${it.name}" da loja? Os pedidos já feitos continuam.`)) return; try { await marketplaceService.deleteItem(it.id); await load(); } catch (e: any) { toast.error(e.message); } };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <Tabs value={tab} onChange={id => setTab(id as 'orders' | 'items')} tabs={[{ id: 'orders', label: `Pedidos (${orders.filter(o => o.status === 'pending').length} novos)` }, { id: 'items', label: 'Catálogo' }]} />
      {tab === 'orders' ? (
        <div style={card}>
          <Table head={['Quando', 'Conta', 'Avatar', 'Observação', 'Situação']} empty="Nenhum pedido ainda."
            rows={orders.map(o => [
              dateTime(o.created_at),
              <span key="a"><b>{o.account_name || '—'}</b><br /><span style={muted}>{o.requested_by_name} {o.email ? `· ${o.email}` : ''}</span></span>,
              o.item_name,
              o.note || '—',
              <div key="s" style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                <Pill color={STATUS[o.status].color}>{STATUS[o.status].text}</Pill>
                {(['pending', 'contacted', 'done', 'canceled'] as OrderStatus[]).filter(s => s !== o.status).map(s => <button key={s} type="button" style={{ ...secondary, height: 26, padding: '0 8px', fontSize: '0.68rem' }} onClick={() => void setStatus(o.id, s)}>{STATUS[s].text}</button>)}
              </div>,
            ])} />
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div><button type="button" style={primary} onClick={() => setEditing({ item: EMPTY, isNew: true })}><Plus size={15} /> Novo avatar</button></div>
          <div style={card}>
            <Table head={['Avatar', 'Função', 'Preço', 'Limites', 'Situação', '']} empty="Catálogo vazio."
              rows={items.map(it => [
                <b key="n">{it.name}</b>, it.role_title, `${priceText(it.price_cents)} ${it.period_label}`, it.limits_text || '—',
                <Pill key="p" color={it.active ? GREEN : '#6B7280'}>{it.active ? 'Na loja' : 'Oculto'}</Pill>,
                <div key="b" style={{ display: 'flex', gap: 6 }}>
                  <button type="button" style={secondary} onClick={() => setEditing({ item: it, isNew: false })}><Pencil size={14} /> Editar</button>
                  <button type="button" style={secondary} aria-label={`Apagar ${it.name}`} onClick={() => void remove(it)}><Trash2 size={14} /></button>
                </div>,
              ])} />
          </div>
        </div>
      )}
      {editing && <ItemWindow initial={editing.item} isNew={editing.isNew} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); void load(); }} />}
    </div>
  );
};
