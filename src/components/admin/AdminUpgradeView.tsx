// Página de upgrade: o que a conta tem hoje, o que ganha ao ampliar (planos, avatares de IA, extras). Sem gateway: a contratação passa pelo suporte.
import React, { useEffect, useState } from 'react';
import { ArrowRight, Bot, Briefcase, Check, Crown, LifeBuoy, Loader2, MessageCircle, Phone, Rocket, ShoppingBag, Sparkles, TrendingUp, Users } from 'lucide-react';
import { upgradeService, contactSupport, type UpgradeOptions } from '../../services/billingService';
import { marketplaceService, priceText, type MarketplaceItem } from '../../services/marketplaceService';
import { LIMIT_NAMES, useLimitState } from '../../services/limitService';
import { LIMITS } from '../../utils/entitlements';
import { useAdminState } from '../../context/AdminStateContext';

const PURPLE = '#7C3AED';
const card: React.CSSProperties = { background: 'var(--adm-bg-card)', border: '1px solid var(--adm-border)', borderRadius: 18, padding: 22, boxShadow: 'var(--adm-shadow)' };
const muted: React.CSSProperties = { color: 'var(--adm-text-muted)', fontSize: '0.84rem', lineHeight: 1.55 };
const h2: React.CSSProperties = { margin: 0, fontSize: '1.15rem', fontWeight: 800, color: 'var(--adm-text-title)' };
const cta: React.CSSProperties = { display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 8, padding: '11px 18px', borderRadius: 12, border: 'none', background: 'var(--adm-accent)', color: '#fff', fontWeight: 800, cursor: 'pointer', fontFamily: 'inherit', fontSize: '0.88rem' };
const money = (n: number) => n.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', minimumFractionDigits: n % 1 ? 2 : 0 });
const goMarketplace = () => window.dispatchEvent(new CustomEvent('admin_switch_tab', { detail: { tab: 'marketplace' } }));

const ADDON_ICON: Record<string, React.ComponentType<{ size?: number }>> = { whatsapp: MessageCircle, call_numbers: Phone, users: Users, workspaces: Briefcase };

export const AdminUpgradeView: React.FC<{ reason?: string }> = ({ reason }) => {
  const { entitlements, isPlatformAdmin } = useAdminState();
  const founder = entitlements?.plan_code === 'fundador' || isPlatformAdmin;
  const [opts, setOpts] = useState<UpgradeOptions | null>(null);
  const [items, setItems] = useState<MarketplaceItem[]>([]);
  const [error, setError] = useState('');
  const usage = useLimitState();
  useEffect(() => {
    void upgradeService.options().then(setOpts).catch(e => setError(e instanceof Error ? e.message : 'Não foi possível carregar.'));
    if (!founder) void marketplaceService.items().then(i => setItems(i.filter(x => x.active))).catch(() => undefined);
  }, [founder]);

  const ask = (what: string) => void contactSupport(`Olá! Quero fazer o upgrade: ${what}.`).then(ok => {
    if (!ok) window.dispatchEvent(new CustomEvent('admin_switch_tab', { detail: { tab: 'dev-support' } }));
  });
  const limitText = (v: number | null | undefined) => (v === null || v === undefined ? 'Ilimitado' : v.toLocaleString('pt-BR'));

  if (error) return <div style={{ padding: 32 }}><div style={card}><p style={muted}>{error}</p></div></div>;
  if (!opts) return <div style={{ padding: 32 }}><Loader2 size={20} className="spin" /></div>;

  const used = Object.entries(usage || {});
  const tight = used.filter(([, v]) => v.limit > 0 && v.used / v.limit >= 0.7).sort((a, b) => b[1].used / b[1].limit - a[1].used / a[1].limit);
  const plans = [...opts.plans].sort((a, b) => a.price_monthly - b.price_monthly);
  const currentPlan = plans.find(p => p.id === opts.current_plan_id);
  const higher = plans.filter(p => p.id !== opts.current_plan_id && p.price_monthly >= (currentPlan?.price_monthly || 0));
  // Plano de destaque: o do meio quando há três (ordem por preço), senão o próximo acima do atual.
  const recommendedId = plans.length === 3 ? plans[1].id : (higher[0] || plans.find(p => p.id !== opts.current_plan_id))?.id;
  const rank = (id: string) => plans.findIndex(p => p.id === id);
  const diffText = (p: typeof plans[number]) => {
    if (!currentPlan || p.id === currentPlan.id) return [];
    const ups: string[] = []; const downs: string[] = [];
    LIMITS.forEach(l => {
      if (!(l.id in p.limits) || !(l.id in currentPlan.limits)) return;
      const a = p.limits[l.id]; const b = currentPlan.limits[l.id];
      const av = a === null || a === undefined ? Infinity : a; const bv = b === null || b === undefined ? Infinity : b;
      if (av > bv) ups.push(`${limitText(a)} ${l.label.toLowerCase()} (hoje ${limitText(b)})`);
      else if (av < bv) downs.push(`${limitText(a)} ${l.label.toLowerCase()} (hoje ${limitText(b)})`);
    });
    return [...ups.slice(0, 4).map(t => ({ t, up: true })), ...downs.slice(0, 2).map(t => ({ t, up: false }))];
  };
  const avatars = items.filter(i => i.kind === 'avatar');
  const addons = items.filter(i => i.kind === 'addon');

  const reasonBox = reason ? (
    <div role="status" style={{ display: 'flex', gap: 12, alignItems: 'center', padding: '14px 18px', borderRadius: 14, background: 'rgba(245,158,11,.14)', border: '1px solid #F59E0B', color: 'var(--adm-text-title)', fontSize: '0.92rem', fontWeight: 700, lineHeight: 1.5 }}>
      <TrendingUp size={20} color="#D97706" style={{ flex: 'none' }} /> {reason}
    </div>
  ) : null;

  const hero = (
    <div style={{ borderRadius: 22, padding: '34px 32px', color: '#fff', position: 'relative', overflow: 'hidden',
      background: founder ? 'linear-gradient(135deg, #1E1B4B, #4C1D95 55%, #7C3AED)' : 'linear-gradient(135deg, #4C1D95, #7C3AED 55%, #A855F7)' }}>
      <div aria-hidden="true" style={{ position: 'absolute', right: -60, top: -60, width: 260, height: 260, borderRadius: '50%', background: 'rgba(255,255,255,.08)' }} />
      <div aria-hidden="true" style={{ position: 'absolute', right: 90, bottom: -90, width: 200, height: 200, borderRadius: '50%', background: 'rgba(255,255,255,.06)' }} />
      <div style={{ position: 'relative', maxWidth: 640 }}>
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: '0.74rem', fontWeight: 800, letterSpacing: '.04em', textTransform: 'uppercase', background: 'rgba(255,255,255,.16)', padding: '5px 12px', borderRadius: 999 }}>
          {founder ? <Crown size={13} /> : <Rocket size={13} />} {founder ? 'Plano Fundador' : currentPlan ? `Seu plano: ${currentPlan.name}` : 'Upgrade'}
        </span>
        <h1 style={{ margin: '14px 0 8px', fontSize: '1.9rem', lineHeight: 1.15, fontWeight: 800 }}>
          {founder ? 'Tudo liberado, sem limites' : 'Atenda mais, venda mais e deixe o F5 trabalhar por você'}
        </h1>
        <p style={{ margin: 0, fontSize: '0.98rem', lineHeight: 1.55, color: 'rgba(255,255,255,.88)' }}>
          {founder
            ? 'Você é Fundador: todos os recursos estão incluídos e nada tem limite de uso. Obrigado por construir o F5 com a gente.'
            : 'Mais leads, mais números de WhatsApp, mais equipe e avatares de IA atendendo por você. Ampliar leva poucos minutos e a nossa equipe cuida da ativação.'}
        </p>
        <div style={{ display: 'flex', gap: 10, marginTop: 20, flexWrap: 'wrap' }}>
          <button type="button" onClick={() => ask(founder ? 'tirar uma dúvida' : 'ampliar meu plano')} style={{ ...cta, background: '#fff', color: '#4C1D95' }}><LifeBuoy size={16} /> Falar com a equipe</button>
        </div>
      </div>
    </div>
  );

  if (founder) {
    return (
      <div style={{ maxWidth: 1100, margin: '0 auto', padding: '28px 24px 60px', display: 'flex', flexDirection: 'column', gap: 22 }}>
        {hero}
        <div style={card}>
          <h2 style={h2}>O que o seu plano inclui</h2>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(240px, 1fr))', gap: 10, marginTop: 14 }}>
            {['Usuários, negócios e funis sem limite', 'Números de WhatsApp e de ligação sem limite', 'Leads e contatos sem limite', 'Espaços de trabalho sem limite', 'Avatares de IA liberados', 'Novidades do F5 em primeira mão'].map(t => (
              <div key={t} style={{ display: 'flex', gap: 9, alignItems: 'center', fontSize: '0.88rem', color: 'var(--adm-text-title)' }}><Check size={16} color="#16A34A" style={{ flex: 'none' }} /> {t}</div>
            ))}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div style={{ maxWidth: 1100, margin: '0 auto', padding: '28px 24px 60px', display: 'flex', flexDirection: 'column', gap: 26 }}>
      {reasonBox}
      {hero}

      {tight.length > 0 && (
        <div style={{ ...card, borderColor: '#F59E0B', background: 'color-mix(in srgb, #F59E0B 8%, var(--adm-bg-card))' }}>
          <div style={{ display: 'flex', gap: 10, alignItems: 'center', marginBottom: 12 }}>
            <TrendingUp size={20} color="#D97706" />
            <div>
              <div style={{ fontWeight: 800, color: 'var(--adm-text-title)' }}>Sua conta está crescendo</div>
              <div style={muted}>Você já usa a maior parte do plano. Amplie antes de bater no limite.</div>
            </div>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))', gap: 12 }}>
            {tight.map(([k, v]) => {
              const pct = Math.min(100, Math.round((v.used / v.limit) * 100));
              const full = v.used >= v.limit;
              return (
                <div key={k}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.8rem', fontWeight: 700, color: 'var(--adm-text-title)' }}><span>{LIMIT_NAMES[k] || k}</span><span style={{ color: full ? '#DC2626' : '#D97706' }}>{pct}%</span></div>
                  <div style={{ height: 7, borderRadius: 4, background: 'var(--adm-border)', marginTop: 5 }}><div style={{ width: `${pct}%`, height: '100%', borderRadius: 4, background: full ? '#DC2626' : '#F59E0B' }} /></div>
                  <div style={{ ...muted, fontSize: '0.74rem', marginTop: 3 }}>{v.used.toLocaleString('pt-BR')} de {v.limit.toLocaleString('pt-BR')}</div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {plans.length > 0 && (
        <section>
          <h2 style={h2}>Escolha o plano ideal</h2>
          <p style={{ ...muted, margin: '4px 0 14px' }}>Sem fidelidade escondida: você fala com a equipe e ativamos o plano na hora.</p>
          <div style={{ display: 'grid', gridTemplateColumns: plans.length === 3 ? 'repeat(auto-fit, minmax(270px, 1fr))' : 'repeat(auto-fit, minmax(270px, 1fr))', gap: 20, alignItems: 'stretch' }}>
            {plans.map(p => {
              const current = p.id === opts.current_plan_id;
              const rec = p.id === recommendedId && !current;
              return (
                <div key={p.id} style={{ ...card, display: 'flex', flexDirection: 'column', gap: 14, position: 'relative', padding: 24,
                  borderColor: rec ? PURPLE : current ? 'var(--adm-accent)' : 'var(--adm-border)', borderWidth: rec ? 2 : 1,
                  boxShadow: rec ? '0 18px 40px rgba(124,58,237,.18)' : 'var(--adm-shadow)' }}>
                  {rec && <span style={{ position: 'absolute', top: -12, left: 22, background: PURPLE, color: '#fff', fontSize: '0.7rem', fontWeight: 800, padding: '4px 12px', borderRadius: 999, letterSpacing: '.04em' }}>MAIS POPULAR</span>}
                  {current && <span style={{ position: 'absolute', top: -12, left: 22, background: 'var(--adm-accent)', color: '#fff', fontSize: '0.7rem', fontWeight: 800, padding: '4px 12px', borderRadius: 999, letterSpacing: '.04em' }}>SEU PLANO</span>}
                  <div style={{ fontWeight: 800, fontSize: '1.1rem', color: 'var(--adm-text-title)' }}>{p.name}</div>
                  <div>
                    {p.price_monthly > 0
                      ? <><span style={{ fontSize: '2.1rem', fontWeight: 800, color: 'var(--adm-text-title)' }}>{money(p.price_monthly)}</span><span style={muted}> /mês</span></>
                      : <span style={{ fontSize: '1.5rem', fontWeight: 800, color: 'var(--adm-text-title)' }}>Sob consulta</span>}
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 9, flex: 1 }}>
                    {LIMITS.filter(l => l.id in p.limits).map(l => (
                      <div key={l.id} style={{ display: 'flex', gap: 9, alignItems: 'center', fontSize: '0.86rem', color: 'var(--adm-text-title)' }}>
                        <Check size={15} color="#16A34A" style={{ flex: 'none' }} />
                        <span><strong>{limitText(p.limits[l.id])}</strong> {l.label.toLowerCase()}</span>
                      </div>
                    ))}
                  </div>
                  {diffText(p).length > 0 && (
                    <div style={{ borderTop: '1px solid var(--adm-border)', paddingTop: 10, display: 'flex', flexDirection: 'column', gap: 6 }}>
                      <div style={{ ...muted, fontSize: '0.72rem', fontWeight: 800, textTransform: 'uppercase', letterSpacing: '.04em' }}>{rank(p.id) > rank(opts.current_plan_id || '') ? 'Em relação ao seu plano, você ganha' : 'Em relação ao seu plano'}</div>
                      {diffText(p).map(x => <div key={x.t} style={{ fontSize: '0.8rem', color: x.up ? '#15803D' : '#B45309' }}>{x.up ? '+ ' : '- '}{x.t}</div>)}
                    </div>
                  )}
                  {!current && (
                    <button type="button" onClick={() => ask(`plano ${p.name}`)} style={{ ...cta, background: rec ? `linear-gradient(135deg, ${PURPLE}, #A855F7)` : 'var(--adm-accent)' }}>
                      Quero este plano <ArrowRight size={16} />
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      )}

      {plans.length > 1 && (
        <section>
          <h2 style={h2}>Compare os planos lado a lado</h2>
          <div style={{ ...card, padding: 0, overflowX: 'auto', marginTop: 12 }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.84rem', minWidth: 520 }}>
              <thead>
                <tr>
                  <th style={{ textAlign: 'left', padding: '12px 16px', color: 'var(--adm-text-muted)', fontWeight: 700 }}>Recurso</th>
                  {plans.map(p => <th key={p.id} style={{ padding: '12px 16px', color: p.id === recommendedId ? PURPLE : 'var(--adm-text-title)', fontWeight: 800 }}>{p.name}</th>)}
                </tr>
              </thead>
              <tbody>
                {LIMITS.filter(l => plans.some(p => l.id in p.limits)).map(l => (
                  <tr key={l.id} style={{ borderTop: '1px solid var(--adm-border)' }}>
                    <td style={{ padding: '10px 16px', color: 'var(--adm-text-title)' }}>{l.label}</td>
                    {plans.map(p => <td key={p.id} style={{ padding: '10px 16px', textAlign: 'center', fontWeight: 700, color: 'var(--adm-text-title)', background: p.id === recommendedId ? 'color-mix(in srgb, #7C3AED 6%, transparent)' : undefined }}>{l.id in p.limits ? limitText(p.limits[l.id]) : '-'}</td>)}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div style={{ marginTop: 14, display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap' }}>
            <button type="button" onClick={goMarketplace} style={{ ...cta, background: 'var(--adm-bg-card)', color: 'var(--adm-text-title)', border: '1px solid var(--adm-border)' }}><ShoppingBag size={16} /> Só preciso de um extra: ir ao Marketplace</button>
            <span style={muted}>Compra pontual de avatares e extras, sem trocar de plano.</span>
          </div>
        </section>
      )}

      {avatars.length > 0 && (
        <section>
          <h2 style={h2}><Sparkles size={18} style={{ verticalAlign: -3, color: PURPLE }} /> Avatares de IA: contrate quem atende por você</h2>
          <p style={{ ...muted, margin: '4px 0 14px' }}>Cada avatar cuida de uma função, 24 horas, e você acompanha tudo dentro do F5.</p>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))', gap: 16 }}>
            {avatars.map(a => (
              <button key={a.id} type="button" onClick={goMarketplace} style={{ textAlign: 'left', cursor: 'pointer', fontFamily: 'inherit', color: '#fff', border: 'none', borderRadius: 20, padding: 20, display: 'flex', flexDirection: 'column', gap: 12, position: 'relative', overflow: 'hidden',
                background: 'linear-gradient(145deg, #4C1D95, #7C3AED 60%, #A855F7)', boxShadow: '0 16px 36px rgba(124,58,237,.28)' }}>
                <div style={{ display: 'flex', gap: 14, alignItems: 'center' }}>
                  {a.photo_url
                    ? <img src={a.photo_url} alt={a.name} style={{ width: 68, height: 68, borderRadius: 20, objectFit: 'cover', border: '2px solid rgba(255,255,255,.5)', flex: 'none' }} />
                    : <div aria-hidden="true" style={{ width: 68, height: 68, borderRadius: 20, flex: 'none', display: 'grid', placeItems: 'center', background: 'rgba(255,255,255,.18)', border: '2px solid rgba(255,255,255,.4)' }}><Bot size={30} /></div>}
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontWeight: 800, fontSize: '1.1rem' }}>{a.name}</div>
                    <div style={{ fontSize: '0.8rem', fontWeight: 700, opacity: 0.85 }}>{a.role_title}</div>
                  </div>
                </div>
                <p style={{ margin: 0, fontSize: '0.84rem', lineHeight: 1.5, opacity: 0.9 }}>{a.tagline}</p>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 'auto' }}>
                  <span><b style={{ fontSize: '1.2rem' }}>{priceText(a.price_cents)}</b> <span style={{ fontSize: '0.78rem', opacity: 0.8 }}>{a.period_label}</span></span>
                  <span style={{ fontSize: '0.8rem', fontWeight: 800, display: 'inline-flex', alignItems: 'center', gap: 4 }}>Ver avatar <ArrowRight size={14} /></span>
                </div>
              </button>
            ))}
          </div>
        </section>
      )}

      {addons.length > 0 && (
        <section>
          <h2 style={h2}><ShoppingBag size={18} style={{ verticalAlign: -3, color: 'var(--adm-accent)' }} /> Precisa só de um pouco mais?</h2>
          <p style={{ ...muted, margin: '4px 0 14px' }}>Extras avulsos que somam ao seu plano, sem trocar de plano.</p>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(230px, 1fr))', gap: 14 }}>
            {addons.map(a => {
              const Icon = ADDON_ICON[a.addon_limit || ''] || Sparkles;
              return (
                <div key={a.id} style={{ ...card, padding: 18, display: 'flex', flexDirection: 'column', gap: 10 }}>
                  <div style={{ width: 42, height: 42, borderRadius: 12, display: 'grid', placeItems: 'center', background: 'color-mix(in srgb, var(--adm-accent) 14%, transparent)', color: 'var(--adm-accent)' }}><Icon size={20} /></div>
                  <div style={{ fontWeight: 800, color: 'var(--adm-text-title)' }}>{a.name}</div>
                  <div style={{ ...muted, flex: 1 }}>{a.tagline || a.description}</div>
                  <div><b style={{ fontSize: '1.15rem', color: 'var(--adm-text-title)' }}>{priceText(a.price_cents)}</b> <span style={muted}>{a.period_label}</span></div>
                </div>
              );
            })}
          </div>
          <div style={{ marginTop: 14 }}><button type="button" onClick={goMarketplace} style={cta}><ShoppingBag size={16} /> Ver todos os extras</button></div>
        </section>
      )}

      <div style={{ ...card, display: 'flex', flexWrap: 'wrap', gap: 14, alignItems: 'center', justifyContent: 'space-between' }}>
        <div>
          <div style={{ fontWeight: 800, fontSize: '1.02rem', color: 'var(--adm-text-title)' }}>Quer conversar antes de decidir?</div>
          <p style={{ ...muted, margin: '3px 0 0' }}>Nossa equipe entende o seu momento e indica o melhor caminho.</p>
        </div>
        <button type="button" onClick={() => ask('ampliar meu plano')} style={cta}><LifeBuoy size={16} /> Falar com a equipe</button>
      </div>
    </div>
  );
};
