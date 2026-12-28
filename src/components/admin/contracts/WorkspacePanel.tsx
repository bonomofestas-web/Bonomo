// Aba "Workspace" das configurações: resumo do workspace aberto. Nome e contrato ficam em "Configurar workspace".
import React, { useEffect, useRef, useState } from 'react';
import { ArrowRight, Bot, Building2, ChevronLeft, ChevronRight, Plus, Settings, FileText, Filter, MapPin, UserCheck, UserPlus, Users } from 'lucide-react';
import { useAdminState } from '../../../context/AdminStateContext';
import { useAvatars } from '../../../hooks/useAvatars';
import { supabase } from '../../../lib/supabase';
import { SmartVenueLogo } from '../../common/SmartVenueLogo';
import { useMySpaces } from '../AccountWorkspaces';
import { WorkspaceSettingsModal } from './WorkspaceSettingsModal';

interface Counts { leads: number; recent: number; clients: number; contracts: number }

/** Contagens por negócio, sempre dentro do Master aberto; só o número, sem trazer registros. */
const useVenueCounts = (masterId: string, venueIds: string) => {
  const [counts, setCounts] = useState<Record<string, Counts> | null>(null);
  useEffect(() => {
    if (!masterId || !venueIds) return;
    let alive = true;
    const since = new Date(Date.now() - 30 * 86400000).toISOString();
    const count = (table: string, venueId: string) => supabase.from(table).select('id', { count: 'exact', head: true }).eq('master_id', masterId).eq('venue_id', venueId);
    void Promise.all(venueIds.split(',').map(async id => {
      const [leads, recent, clients, contracts] = await Promise.all([
        count('leads', id), count('leads', id).gte('created_at', since), count('clients', id), count('contracts', id).neq('approval_status', 'rejected'),
      ]);
      return [id, { leads: leads.count || 0, recent: recent.count || 0, clients: clients.count || 0, contracts: contracts.count || 0 }] as const;
    })).then(rows => { if (alive) setCounts(Object.fromEntries(rows)); }).catch(() => { if (alive) setCounts({}); });
    return () => { alive = false; };
  }, [masterId, venueIds]);
  return counts;
};

const muted = 'var(--adm-text-muted)';
const strong = 'var(--adm-text-title)';
const card: React.CSSProperties = { border: '1px solid var(--adm-border)', borderRadius: 16, background: 'var(--adm-bg-card)' };
const sectionTitle: React.CSSProperties = { fontSize: '0.92rem', fontWeight: 800, color: strong, margin: 0 };
const number = (n?: number) => (n === undefined ? '–' : n.toLocaleString('pt-BR'));

const Link: React.FC<{ onClick: () => void; children: React.ReactNode }> = ({ onClick, children }) => (
  <button type="button" onClick={onClick} style={{ display: 'inline-flex', alignItems: 'center', gap: 5, border: 'none', background: 'none', padding: 0, cursor: 'pointer', fontFamily: 'inherit', fontSize: '0.78rem', fontWeight: 800, color: 'var(--adm-accent)' }}>{children} <ArrowRight size={13} /></button>
);

const arrow: React.CSSProperties = { width: 32, height: 32, borderRadius: 9, border: '1px solid var(--adm-border)', background: 'var(--adm-bg-card)', color: strong, display: 'grid', placeItems: 'center', cursor: 'pointer' };
const action: React.CSSProperties = { flex: 1, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 6, borderRadius: 9, border: '1px solid var(--adm-border)', background: 'transparent', color: strong, fontWeight: 800, fontSize: '0.78rem', padding: '9px 10px', cursor: 'pointer', fontFamily: 'inherit' };

/** Carrossel que anda sozinho quando os negócios não cabem; para com o mouse ou o foco em cima. */
const useCarousel = (items: number) => {
  const ref = useRef<HTMLDivElement>(null);
  const [paused, setPaused] = useState(false);
  const [overflow, setOverflow] = useState(false);
  const [roomForMore, setRoomForMore] = useState(true);
  const move = (direction: 1 | -1) => {
    const el = ref.current;
    if (!el) return;
    const step = (el.firstElementChild?.clientWidth || 300) + 14;
    const end = el.scrollWidth - el.clientWidth - 4;
    if (direction === 1 && el.scrollLeft >= end) el.scrollTo({ left: 0, behavior: 'smooth' });
    else if (direction === -1 && el.scrollLeft <= 4) el.scrollTo({ left: end, behavior: 'smooth' });
    else el.scrollBy({ left: direction * step, behavior: 'smooth' });
  };
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    // mede pela largura dos cartões, sem contar o "+", para o estado não ficar alternando (o círculo pede 64px)
    const measure = () => {
      const width = Math.min(310, el.clientWidth * 0.86);
      const needed = (n: number) => n * width + Math.max(0, n - 1) * 14;
      setOverflow(needed(items) > el.clientWidth + 4);
      setRoomForMore(needed(items) + 78 <= el.clientWidth);
    };
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    measure();
    return () => observer.disconnect();
  }, [items]);
  useEffect(() => {
    if (!overflow || paused || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const timer = window.setInterval(() => move(1), 4500);
    return () => window.clearInterval(timer);
  }, [overflow, paused]);
  return { ref, overflow, roomForMore, move, hold: { onMouseEnter: () => setPaused(true), onMouseLeave: () => setPaused(false), onFocus: () => setPaused(true), onBlur: () => setPaused(false), onTouchStart: () => setPaused(true) } };
};

const Face: React.FC<{ person: { name?: string; avatarUrl?: string }; size: number }> = ({ person, size }) => (person.avatarUrl
  ? <img src={person.avatarUrl} alt={person.name} title={person.name} loading="lazy" style={{ width: size, height: size, borderRadius: '50%', objectFit: 'cover', border: '1px solid var(--adm-border)', flexShrink: 0 }} />
  : <span title={person.name} style={{ width: size, height: size, borderRadius: '50%', flexShrink: 0, display: 'grid', placeItems: 'center', background: 'var(--adm-bg-input)', border: '1px solid var(--adm-border)', fontSize: size * 0.36, fontWeight: 800, color: strong }}>{(person.name || '?').charAt(0).toUpperCase()}</span>);

interface Props {
  onOpenSection: (section: 'colaboradores' | 'agentes') => void;
  onOpenBusiness: (venueId: string) => void;
  onNewBusiness: () => void;
  onEnterBusiness: () => void;
}

export const WorkspacePanel: React.FC<Props> = ({ onOpenSection, onOpenBusiness, onNewBusiness, onEnterBusiness }) => {
  const { currentUser, venues, collaborators, funnels, setActiveVenueId } = useAdminState() as any;
  const spaces = useMySpaces();
  const avatars = useAvatars();
  const [settings, setSettings] = useState(false);
  const [renamed, setRenamed] = useState('');
  const masterId: string = currentUser?.masterId || currentUser?.id || '';
  const list: any[] = venues || [];
  const venueIds = list.map(v => v.id).join(',');
  const counts = useVenueCounts(masterId, venueIds);
  const total = (key: keyof Counts) => (counts ? Object.values(counts).reduce((sum, c) => sum + c[key], 0) : undefined);

  const avatarIds = new Set(avatars.map(a => a.id));
  const people: any[] = (collaborators || []).filter((c: any) => c.active !== false && !avatarIds.has(c.id));
  const inVenue = (c: any, id: string) => c.venueId === id || c.venueId === 'all' || (c.venueIds || []).includes(id);
  const carousel = useCarousel(list.length);
  const canCreate = currentUser?.role === 'master' || currentUser?.role === 'dev' || Boolean(currentUser?.isDev);
  const enter = (id: string) => { setActiveVenueId(id); onEnterBusiness(); };
  const space = spaces?.find(s => s.isActive);
  const name = renamed || space?.name || 'Workspace atual';

  const tiles = [
    { icon: <UserPlus size={17} />, label: 'Leads criados', value: number(total('leads')), note: counts ? `${number(total('recent'))} nos últimos 30 dias` : '', color: '#3B82F6' },
    { icon: <UserCheck size={17} />, label: 'Clientes', value: number(total('clients')), note: 'no pós-venda e na base', color: '#10B981' },
    { icon: <FileText size={17} />, label: 'Contratos', value: number(total('contracts')), note: 'sem contar os recusados', color: '#8B5CF6' },
    { icon: <Users size={17} />, label: 'Equipe', value: number(people.length), note: 'pessoas ativas', color: '#F59E0B' },
    { icon: <Bot size={17} />, label: 'Avatares', value: number(avatars.length), note: 'de IA', color: '#EC4899' },
    { icon: <Filter size={17} />, label: 'Funis', value: number((funnels || []).length), note: 'de venda e pós-venda', color: '#06B6D4' },
  ];

  return (
    <div style={{ padding: '24px 32px 60px', width: '100%', maxWidth: 1280, margin: '0 auto', boxSizing: 'border-box', display: 'flex', flexDirection: 'column', gap: 22 }}>
      <header style={{ ...card, position: 'relative', overflow: 'hidden', padding: '26px 24px', display: 'flex', alignItems: 'center', gap: 18, flexWrap: 'wrap', background: 'linear-gradient(120deg, color-mix(in srgb, var(--adm-accent) 22%, var(--adm-bg-card)), var(--adm-bg-card) 70%)' }}>
        <div style={{ display: 'flex' }}>
          {list.slice(0, 3).map((v, i) => (
            <span key={v.id} title={v.name} style={{ marginLeft: i ? -14 : 0, borderRadius: 16, border: '3px solid var(--adm-bg-card)', display: 'inline-flex' }}>
              <SmartVenueLogo src={v.logoUrl} alt={v.name} background={v.logoBackground} size={58} borderRadius={13} />
            </span>
          ))}
          {list.length > 3 && <span title={list.slice(3).map(v => v.name).join(', ')} style={{ marginLeft: -14, width: 58, height: 58, borderRadius: 16, border: '3px solid var(--adm-bg-card)', background: 'var(--adm-bg-input)', display: 'grid', placeItems: 'center', position: 'relative', fontSize: '1rem', fontWeight: 800, color: strong, boxSizing: 'content-box' }}>+{list.length - 3}</span>}
        </div>
        <div style={{ flex: '1 1 240px', minWidth: 0 }}>
          <div style={{ fontSize: '0.68rem', fontWeight: 800, letterSpacing: '0.08em', textTransform: 'uppercase', color: muted }}>Workspace</div>
          <h2 style={{ margin: '2px 0 0', fontSize: '1.5rem', fontWeight: 800, color: strong }}>{name}</h2>
          <div style={{ fontSize: '0.82rem', color: muted }}>{list.length} {list.length === 1 ? 'negócio vinculado' : 'negócios vinculados'} · {people.length} {people.length === 1 ? 'pessoa' : 'pessoas'} na equipe</div>
        </div>
        <button type="button" onClick={() => setSettings(true)} style={{ ...action, flex: 'none', background: 'var(--adm-bg-card)' }}><Settings size={14} /> Configurar workspace</button>
      </header>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(165px, 1fr))', gap: 12 }}>
        {tiles.map(t => (
          <div key={t.label} style={{ ...card, padding: 16, display: 'flex', flexDirection: 'column', gap: 6 }}>
            <span style={{ width: 34, height: 34, borderRadius: 10, display: 'grid', placeItems: 'center', color: t.color, background: `color-mix(in srgb, ${t.color} 16%, transparent)` }}>{t.icon}</span>
            <span style={{ fontSize: '1.6rem', fontWeight: 800, color: strong, lineHeight: 1.1 }}>{t.value}</span>
            <span style={{ fontSize: '0.8rem', fontWeight: 700, color: strong }}>{t.label}</span>
            <span style={{ fontSize: '0.72rem', color: muted }}>{t.note}</span>
          </div>
        ))}
      </div>

      <section style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
          <h3 style={sectionTitle}>Negócios vinculados</h3>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            {carousel.overflow && <>
              <button type="button" aria-label="Negócio anterior" style={arrow} onClick={() => carousel.move(-1)}><ChevronLeft size={16} /></button>
              <button type="button" aria-label="Próximo negócio" style={arrow} onClick={() => carousel.move(1)}><ChevronRight size={16} /></button>
            </>}
            {canCreate && !carousel.roomForMore && <button type="button" onClick={onNewBusiness} style={{ ...action, flex: 'none', background: 'var(--adm-accent)', borderColor: 'var(--adm-accent)', color: '#fff' }}><Plus size={14} /> Novo negócio</button>}
          </div>
        </div>
        <div ref={carousel.ref} {...carousel.hold} style={{ display: 'flex', gap: 14, overflowX: 'auto', scrollSnapType: 'x mandatory', scrollbarWidth: 'none', paddingBottom: 2 }}>
          {list.map(v => {
            const cover = v.bannerImageUrl || v.ballroomImageUrl;
            const stats: Array<[string, number | undefined]> = [['Leads', counts?.[v.id]?.leads], ['Contratos', counts?.[v.id]?.contracts], ['Equipe', people.filter(c => inVenue(c, v.id)).length]];
            return (
              <article key={v.id} style={{ ...card, flex: '0 0 min(310px, 86%)', scrollSnapAlign: 'start', overflow: 'hidden', display: 'flex', flexDirection: 'column' }}>
                <div style={{ height: 96, background: `linear-gradient(135deg, ${v.primaryColor || 'var(--adm-accent)'}, color-mix(in srgb, ${v.primaryColor || 'var(--adm-accent)'} 35%, #0f172a))`, position: 'relative' }}>
                  {cover && <img src={cover} alt="" loading="lazy" onError={e => { e.currentTarget.style.display = 'none'; }} style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }} />}
                </div>
                <div style={{ padding: '0 16px 16px', display: 'flex', flexDirection: 'column', gap: 10 }}>
                  <span style={{ marginTop: -26, position: 'relative', alignSelf: 'flex-start', display: 'inline-flex', borderRadius: 15, border: '3px solid var(--adm-bg-card)' }}>
                    <SmartVenueLogo src={v.logoUrl} alt={v.name} background={v.logoBackground} size={50} borderRadius={12} />
                  </span>
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontSize: '0.96rem', fontWeight: 800, color: strong }}>{v.name}</div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: '0.74rem', color: muted }}>
                      <MapPin size={12} style={{ flexShrink: 0 }} /><span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{v.address || 'Endereço não informado'}</span>
                    </div>
                  </div>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', borderTop: '1px solid var(--adm-border)', paddingTop: 10 }}>
                    {stats.map(([label, value]) => (
                      <div key={label}>
                        <div style={{ fontSize: '1.05rem', fontWeight: 800, color: strong }}>{number(value)}</div>
                        <div style={{ fontSize: '0.7rem', color: muted }}>{label}</div>
                      </div>
                    ))}
                  </div>
                  <div style={{ display: 'flex', gap: 8 }}>
                    <button type="button" onClick={() => enter(v.id)} style={{ ...action, borderColor: 'var(--adm-accent)', color: 'var(--adm-accent)' }}>Acessar <ArrowRight size={14} /></button>
                    <button type="button" onClick={() => onOpenBusiness(v.id)} style={action}><Settings size={14} /> Configurar</button>
                  </div>
                </div>
              </article>
            );
          })}
          {canCreate && carousel.roomForMore && (
            <div style={{ flex: '1 0 64px', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <button type="button" aria-label="Novo negócio" title="Novo negócio" onClick={onNewBusiness} style={{ width: 56, height: 56, borderRadius: '50%', border: '2px dashed var(--adm-accent)', background: 'var(--adm-accent-bg)', color: 'var(--adm-accent)', cursor: 'pointer', display: 'grid', placeItems: 'center' }}><Plus size={24} /></button>
            </div>
          )}
          {!list.length && !canCreate && <div style={{ ...card, padding: 24, color: muted, fontSize: '0.84rem', display: 'flex', alignItems: 'center', gap: 10 }}><Building2 size={18} /> Nenhum negócio vinculado.</div>}
        </div>
      </section>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(380px, 100%), 1fr))', gap: 14 }}>
        <section style={{ ...card, padding: 18, display: 'flex', flexDirection: 'column', gap: 14 }}>
          <h3 style={sectionTitle}>Equipe</h3>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
            {people.slice(0, 24).map((c: any) => <Face key={c.id} person={c} size={38} />)}
            {people.length > 24 && <span style={{ alignSelf: 'center', fontSize: '0.78rem', fontWeight: 800, color: muted }}>+{people.length - 24}</span>}
          </div>
          <div style={{ marginTop: 'auto' }}><Link onClick={() => onOpenSection('colaboradores')}>Gerenciar equipe</Link></div>
        </section>

        <section style={{ ...card, padding: 18, display: 'flex', flexDirection: 'column', gap: 14 }}>
          <h3 style={sectionTitle}>Avatares</h3>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10, maxHeight: 300, overflowY: 'auto' }}>
            {avatars.map(a => {
              const where = (funnels || []).filter((f: any) => a.funnelIds.includes(f.id)).map((f: any) => f.name).join(', ');
              return (
                <div key={a.id} style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
                  <Face person={a} size={38} />
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: '0.84rem', fontWeight: 800, color: strong }}>{a.name}</div>
                    <div title={where} style={{ fontSize: '0.72rem', color: muted, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{where || 'Sem funil definido'}</div>
                  </div>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: '0.7rem', fontWeight: 800, color: a.active ? '#10B981' : muted, flexShrink: 0 }}>
                    <span style={{ width: 7, height: 7, borderRadius: '50%', background: 'currentColor' }} />{a.active ? 'Ativo' : 'Desativado'}
                  </span>
                </div>
              );
            })}
            {!avatars.length && <p style={{ margin: 0, fontSize: '0.82rem', color: muted }}>Nenhum avatar neste workspace.</p>}
          </div>
          <div style={{ marginTop: 'auto' }}><Link onClick={() => onOpenSection('agentes')}>Gerenciar avatares</Link></div>
        </section>
      </div>

      {settings && <WorkspaceSettingsModal space={space} name={name} onRenamed={setRenamed} onClose={() => setSettings(false)} />}
    </div>
  );
};
