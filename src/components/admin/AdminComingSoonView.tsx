// Em breve: o que está chegando ao F5. A lista vem da tabela coming_soon_items (editada na Central de Gestão).
import React, { useEffect, useState } from 'react';
import {
  Bell, Calendar, CreditCard, Globe, Camera, Loader2, Mail, Megaphone, MessageSquare, Music, Phone, Rocket, Search, Send, Share2, ShoppingBag, Sparkles, Workflow, Zap, BarChart3, Bot,
} from 'lucide-react';
import { comingSoonService, type ComingSoonItem } from '../../services/comingSoonService';
import { fx } from './fiore/FioreShared';
import { brandLogoFor } from './BrandLogos';

export const COMING_SOON_ICONS: Record<string, React.ComponentType<{ size?: number }>> = {
  instagram: Camera, music: Music, search: Search, megaphone: Megaphone, 'message-square': MessageSquare, mail: Mail, workflow: Workflow,
  sparkles: Sparkles, phone: Phone, globe: Globe, bell: Bell, calendar: Calendar, zap: Zap, bot: Bot, 'share-2': Share2, send: Send,
  'shopping-bag': ShoppingBag, 'credit-card': CreditCard, 'bar-chart': BarChart3, rocket: Rocket,
};
/** Imagem do item; sem imagem, o logo da marca (ou um ícone) sobre um fundo suave na cor de destaque. */
export const ComingSoonArt: React.FC<{ item: Pick<ComingSoonItem, 'image_url' | 'icon' | 'color' | 'title'>; height?: number }> = ({ item, height = 120 }) => {
  const Icon = COMING_SOON_ICONS[item.icon] || Sparkles;
  const Brand = brandLogoFor(item.title);
  const color = item.color || 'var(--adm-accent)';
  if (item.image_url) return <img src={item.image_url} alt={item.title} style={{ width: '100%', height, objectFit: 'cover', borderRadius: 14, display: 'block' }} />;
  const tile = Math.round(height * 0.62);
  return (
    <div aria-hidden="true" style={{ width: '100%', height, borderRadius: 14, display: 'grid', placeItems: 'center', position: 'relative', overflow: 'hidden',
      background: `radial-gradient(circle at 30% 20%, color-mix(in srgb, ${color} 26%, transparent), transparent 60%), linear-gradient(135deg, color-mix(in srgb, ${color} 14%, var(--adm-bg-card)), color-mix(in srgb, ${color} 6%, var(--adm-bg-card)))` }}>
      <div style={{ width: tile, height: tile, borderRadius: Math.round(tile * 0.28), background: '#fff', display: 'grid', placeItems: 'center', boxShadow: '0 10px 24px rgba(15,23,42,.16)', color }}>
        {Brand ? <Brand size={Math.round(tile * 0.62)} /> : <Icon size={Math.round(tile * 0.5)} />}
      </div>
    </div>
  );
};
export const STATUS_TEXT: Record<ComingSoonItem['status'], string> = { em_breve: 'Em breve', em_teste: 'Em teste' };

export const AdminComingSoonView: React.FC = () => {
  const [items, setItems] = useState<ComingSoonItem[] | null>(null);
  const [error, setError] = useState('');
  useEffect(() => { comingSoonService.items().then(setItems).catch(e => { setError(e.message); setItems([]); }); }, []);
  if (!items) return <div style={{ padding: 32 }}><Loader2 size={18} className="spin" /></div>;
  return (
    <div style={{ padding: '24px 32px 60px', display: 'flex', flexDirection: 'column', gap: 22, overflowY: 'auto', height: '100%', boxSizing: 'border-box' }}>
      <div style={{ ...fx.card, padding: '22px 26px', display: 'flex', alignItems: 'center', gap: 18, flexWrap: 'wrap' }}>
        <div style={{ width: 54, height: 54, borderRadius: 16, display: 'grid', placeItems: 'center', background: 'var(--adm-accent)', color: '#fff' }}><Rocket size={26} /></div>
        <div style={{ flex: 1, minWidth: 220 }}>
          <div style={{ fontWeight: 800, fontSize: '1.3rem', color: 'var(--adm-text-title)' }}>Em breve</div>
          <p style={fx.hint}>O que estamos construindo para o F5. Ainda não está disponível.</p>
        </div>
      </div>
      {error && <div style={fx.error}>{error}</div>}
      {!error && items.length === 0 && <p style={fx.hint}>Nenhuma novidade anunciada no momento.</p>}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))', gap: 18 }}>
        {items.map(it => {
          return (
            <div key={it.id} style={{ ...fx.card, padding: 16, display: 'flex', flexDirection: 'column', gap: 12 }}>
              <ComingSoonArt item={it} height={150} />
              <div style={{ fontWeight: 800, fontSize: '1.05rem', color: 'var(--adm-text-title)' }}>{it.title}</div>
              <p style={fx.hint}>{it.description}</p>
              <span style={{ alignSelf: 'flex-start', fontSize: '0.72rem', fontWeight: 800, padding: '3px 10px', borderRadius: 999, background: `color-mix(in srgb, ${it.color || 'var(--adm-accent)'} 16%, transparent)`, color: it.color || 'var(--adm-accent)' }}>{STATUS_TEXT[it.status]}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
};
export default AdminComingSoonView;
