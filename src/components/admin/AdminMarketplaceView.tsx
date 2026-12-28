// Marketplace: loja interna de avatares de IA (só o dono da conta). Cada avatar tem a sua mini página de venda.
import React, { useCallback, useEffect, useState } from 'react';
import { ArrowLeft, Check, Clock, Gauge, Loader2, ShoppingBag, TrendingUp } from 'lucide-react';
import { toast } from 'sonner';
import { marketplaceService, priceText, type MarketplaceItem, type MarketplaceOrder } from '../../services/marketplaceService';
import { fx } from './fiore/FioreShared';

const ORDER_TEXT: Record<MarketplaceOrder['status'], string> = { pending: 'Aguardando contato', contacted: 'Em contato', done: 'Concluído', canceled: 'Cancelado' };

const Photo: React.FC<{ item: MarketplaceItem; size: number; radius?: number }> = ({ item, size, radius = 20 }) => (
  item.photo_url
    ? <img loading="lazy" decoding="async" src={item.photo_url} alt={item.name} style={{ width: size, height: size, borderRadius: radius, objectFit: 'cover', flex: 'none', display: 'block' }} />
    : <div aria-hidden="true" style={{ width: size, height: size, borderRadius: radius, flex: 'none', display: 'grid', placeItems: 'center', background: 'var(--adm-accent)', color: '#fff', fontWeight: 800, fontSize: size * 0.4 }}>{item.name.trim().charAt(0).toUpperCase()}</div>
);

const Detail: React.FC<{ item: MarketplaceItem; orders: MarketplaceOrder[]; onBack: () => void; onOrdered: () => void }> = ({ item, orders, onBack, onOrdered }) => {
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const open = orders.find(o => o.item_id === item.id && (o.status === 'pending' || o.status === 'contacted'));
  const order = async () => {
    setBusy(true);
    try { await marketplaceService.request(item, note); toast.success('Pedido enviado. Nossa equipe entra em contato para ativar.'); setNote(''); onOrdered(); }
    catch (e: any) { toast.error(e.message); } finally { setBusy(false); }
  };
  return (
    <div style={{ padding: '24px 32px 60px', display: 'flex', flexDirection: 'column', gap: 22, overflowY: 'auto', height: '100%', boxSizing: 'border-box' }}>
      <div><button type="button" style={fx.btnGhost} onClick={onBack}><ArrowLeft size={16} /> Voltar à loja</button></div>
      <div style={{ ...fx.card, padding: 28, display: 'flex', gap: 28, flexWrap: 'wrap', alignItems: 'center', background: 'linear-gradient(135deg, color-mix(in srgb, var(--adm-accent) 14%, var(--adm-bg-card)), var(--adm-bg-card))' }}>
        <Photo item={item} size={150} radius={28} />
        <div style={{ flex: 1, minWidth: 260, display: 'flex', flexDirection: 'column', gap: 8 }}>
          <span style={fx.label}>Avatar de IA</span>
          <h1 style={{ margin: 0, fontSize: '1.7rem', color: 'var(--adm-text-title)' }}>{item.name}</h1>
          <div style={{ fontWeight: 800, color: 'var(--adm-accent)' }}>{item.role_title}</div>
          <p style={{ ...fx.hint, fontSize: '0.98rem' }}>{item.tagline}</p>
        </div>
        <div style={{ ...fx.card, padding: 20, minWidth: 250, display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div><span style={{ fontSize: '1.9rem', fontWeight: 800, color: 'var(--adm-text-title)' }}>{priceText(item.price_cents)}</span> <span style={fx.hint}>{item.period_label}</span></div>
          {open ? (
            <div style={{ ...fx.hint, display: 'flex', gap: 6, alignItems: 'center' }}><Check size={15} /> Pedido enviado: {ORDER_TEXT[open.status].toLowerCase()}.</div>
          ) : (
            <>
              <textarea value={note} onChange={e => setNote(e.target.value)} maxLength={500} rows={2} placeholder="Observação para a nossa equipe (opcional)" style={{ ...fx.input, resize: 'vertical' }} />
              <button type="button" style={fx.btn} disabled={busy} onClick={() => void order()}>{busy ? <Loader2 size={16} className="spin" /> : <ShoppingBag size={16} />} Quero contratar</button>
              <span style={fx.hint}>Sem cobrança agora: a equipe do F5 entra em contato para combinar e ativar.</span>
            </>
          )}
        </div>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: 18 }}>
        <section style={{ ...fx.card, padding: 22, display: 'flex', flexDirection: 'column', gap: 12 }}>
          <h2 style={{ margin: 0, fontSize: '1.05rem', color: 'var(--adm-text-title)' }}>Sobre {item.name.split(' ')[0]}</h2>
          <p style={{ ...fx.hint, whiteSpace: 'pre-wrap' }}>{item.description}</p>
          {(item.schedule_text || item.limits_text) && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 4 }}>
              {item.schedule_text && <div style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: '0.86rem', color: 'var(--adm-text-title)' }}><Clock size={16} color="var(--adm-accent)" /> {item.schedule_text}</div>}
              {item.limits_text && <div style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: '0.86rem', color: 'var(--adm-text-title)' }}><Gauge size={16} color="var(--adm-accent)" /> {item.limits_text}</div>}
            </div>
          )}
        </section>
        {item.what_it_does.length > 0 && (
          <section style={{ ...fx.card, padding: 22, display: 'flex', flexDirection: 'column', gap: 12 }}>
            <h2 style={{ margin: 0, fontSize: '1.05rem', color: 'var(--adm-text-title)' }}>O que ela faz</h2>
            {item.what_it_does.map(t => <div key={t} style={{ display: 'flex', gap: 9, fontSize: '0.88rem', color: 'var(--adm-text-title)' }}><Check size={16} color="var(--adm-green, #10B981)" style={{ flex: 'none', marginTop: 2 }} /> {t}</div>)}
          </section>
        )}
        {item.impacts.length > 0 && (
          <section style={{ ...fx.card, padding: 22, display: 'flex', flexDirection: 'column', gap: 12 }}>
            <h2 style={{ margin: 0, fontSize: '1.05rem', color: 'var(--adm-text-title)' }}>O que muda na sua operação</h2>
            {item.impacts.map(t => <div key={t} style={{ display: 'flex', gap: 9, fontSize: '0.88rem', color: 'var(--adm-text-title)' }}><TrendingUp size={16} color="var(--adm-accent)" style={{ flex: 'none', marginTop: 2 }} /> {t}</div>)}
          </section>
        )}
      </div>
    </div>
  );
};

export const AdminMarketplaceView: React.FC = () => {
  const [items, setItems] = useState<MarketplaceItem[] | null>(null);
  const [orders, setOrders] = useState<MarketplaceOrder[]>([]);
  const [openId, setOpenId] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [buying, setBuying] = useState<string | null>(null);
  const buy = async (it: MarketplaceItem) => {
    setBuying(it.id);
    try { await marketplaceService.request(it, ''); toast.success('Pedido enviado. Nossa equipe entra em contato para ativar.'); await load(); }
    catch (e: any) { toast.error(e.message); } finally { setBuying(null); }
  };

  const load = useCallback(async () => {
    try { const [i, o] = await Promise.all([marketplaceService.items(), marketplaceService.myOrders().catch(() => [])]); setItems(i); setOrders(o); setError(''); }
    catch (e: any) { setError(e.message); setItems(s => s || []); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  if (!items) return <div style={{ padding: 32 }}><Loader2 size={18} className="spin" /></div>;
  const open = items.find(i => i.id === openId);
  if (open) return <Detail item={open} orders={orders} onBack={() => setOpenId(null)} onOrdered={() => void load()} />;

  return (
    <div style={{ padding: '24px 32px 60px', display: 'flex', flexDirection: 'column', gap: 22, overflowY: 'auto', height: '100%', boxSizing: 'border-box' }}>
      <div style={{ ...fx.card, padding: '22px 26px', display: 'flex', alignItems: 'center', gap: 18, flexWrap: 'wrap' }}>
        <div style={{ width: 54, height: 54, borderRadius: 16, display: 'grid', placeItems: 'center', background: 'var(--adm-accent)', color: '#fff' }}><ShoppingBag size={26} /></div>
        <div style={{ flex: 1, minWidth: 220 }}>
          <div style={{ fontWeight: 800, fontSize: '1.3rem', color: 'var(--adm-text-title)' }}>Marketplace</div>
          <p style={fx.hint}>Contrate avatares de IA para situações específicas: cada um faz uma função, por um período, com limites claros.</p>
        </div>
      </div>
      {error && <div style={fx.error}>{error}</div>}
      {!error && items.filter(i => i.kind !== 'addon').length === 0 && <p style={fx.hint}>Nenhum avatar disponível no momento.</p>}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))', gap: 18 }}>
        {items.filter(i => i.kind !== 'addon').map(it => {
          const pending = orders.some(o => o.item_id === it.id && (o.status === 'pending' || o.status === 'contacted'));
          return (
            <button key={it.id} type="button" onClick={() => setOpenId(it.id)} style={{ ...fx.card, padding: 20, textAlign: 'left', cursor: 'pointer', display: 'flex', flexDirection: 'column', gap: 12, fontFamily: 'inherit' }}>
              <div style={{ display: 'flex', gap: 14, alignItems: 'center' }}>
                <Photo item={it} size={72} radius={20} />
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontWeight: 800, fontSize: '1.05rem', color: 'var(--adm-text-title)' }}>{it.name}</div>
                  <div style={{ fontSize: '0.8rem', fontWeight: 700, color: 'var(--adm-accent)' }}>{it.role_title}</div>
                </div>
              </div>
              <p style={fx.hint}>{it.tagline}</p>
              {it.limits_text && <div style={{ ...fx.hint, display: 'flex', gap: 6, alignItems: 'center' }}><Gauge size={14} /> {it.limits_text}</div>}
              <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', marginTop: 'auto' }}>
                <span><b style={{ fontSize: '1.25rem', color: 'var(--adm-text-title)' }}>{priceText(it.price_cents)}</b> <span style={fx.hint}>{it.period_label}</span></span>
                <span style={{ fontSize: '0.8rem', fontWeight: 800, color: 'var(--adm-accent)' }}>{pending ? 'Pedido enviado' : 'Ver detalhes'}</span>
              </div>
            </button>
          );
        })}
      </div>
      {items.some(i => i.kind === 'addon') && (
        <>
          <div>
            <div style={{ fontWeight: 800, fontSize: '1.1rem', color: 'var(--adm-text-title)' }}>Extras para o seu plano</div>
            <p style={fx.hint}>Precisa de mais um número, mais um colaborador ou outro recurso de um plano maior? Compre só o extra.</p>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))', gap: 18 }}>
            {items.filter(i => i.kind === 'addon').map(it => {
              const pending = orders.some(o => o.item_id === it.id && (o.status === 'pending' || o.status === 'contacted'));
              return (
                <div key={it.id} style={{ ...fx.card, padding: 20, display: 'flex', flexDirection: 'column', gap: 10 }}>
                  <div style={{ display: 'flex', gap: 12, alignItems: 'center' }}>
                    <Photo item={it} size={56} radius={16} />
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontWeight: 800, fontSize: '1.02rem', color: 'var(--adm-text-title)' }}>{it.name}</div>
                      {it.role_title && <div style={{ fontSize: '0.78rem', fontWeight: 700, color: 'var(--adm-accent)' }}>{it.role_title}</div>}
                    </div>
                  </div>
                  <p style={fx.hint}>{it.description || it.tagline}</p>
                  <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 8, marginTop: 'auto' }}>
                    <span><b style={{ fontSize: '1.25rem', color: 'var(--adm-text-title)' }}>{priceText(it.price_cents)}</b> <span style={fx.hint}>{it.period_label}</span></span>
                    {pending
                      ? <span style={{ fontSize: '0.8rem', fontWeight: 800, color: 'var(--adm-accent)' }}>Pedido enviado</span>
                      : <button type="button" style={fx.btn} disabled={buying === it.id} onClick={() => void buy(it)}>{buying === it.id ? <Loader2 size={15} className="spin" /> : <ShoppingBag size={15} />} Quero este extra</button>}
                  </div>
                </div>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
};
export default AdminMarketplaceView;
