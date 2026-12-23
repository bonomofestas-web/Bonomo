// Página de upgrade: plano atual, uso x limites, planos disponíveis e extras. Sem gateway: a contratação passa pelo suporte.
import React, { useEffect, useState } from 'react';
import { Check, LifeBuoy, Loader2, Package, Rocket } from 'lucide-react';
import { upgradeService, contactSupport, type UpgradeOptions } from '../../services/billingService';
import { LIMIT_NAMES, useLimitState } from '../../services/limitService';
import { LIMITS } from '../../utils/entitlements';

const card: React.CSSProperties = { background: 'var(--adm-bg-card)', border: '1px solid var(--adm-border)', borderRadius: 16, padding: 22, boxShadow: 'var(--adm-shadow)' };
const muted: React.CSSProperties = { color: 'var(--adm-text-muted)', fontSize: '0.82rem', lineHeight: 1.55 };
const money = (n: number) => n.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

export const AdminUpgradeView: React.FC = () => {
  const [opts, setOpts] = useState<UpgradeOptions | null>(null);
  const [error, setError] = useState('');
  const usage = useLimitState();
  useEffect(() => { void upgradeService.options().then(setOpts).catch(e => setError(e instanceof Error ? e.message : 'Não foi possível carregar.')); }, []);

  const ask = (what: string) => void contactSupport(`Olá! Quero fazer o upgrade: ${what}.`).then(ok => {
    if (!ok) window.dispatchEvent(new CustomEvent('admin_switch_tab', { detail: { tab: 'dev-support' } }));
  });
  const goMarketplace = () => window.dispatchEvent(new CustomEvent('admin_switch_tab', { detail: { tab: 'marketplace' } }));
  const limitText = (v: number | null | undefined) => (v === null || v === undefined ? 'Ilimitado' : v.toLocaleString('pt-BR'));

  if (error) return <div style={{ padding: 32 }}><div style={card}><p style={muted}>{error}</p></div></div>;
  if (!opts) return <div style={{ padding: 32 }}><Loader2 size={20} className="animate-spin" /></div>;

  const used = Object.entries(usage || {});
  return (
    <div style={{ maxWidth: 1100, margin: '0 auto', padding: '28px 24px 60px', display: 'flex', flexDirection: 'column', gap: 18 }}>
      <div>
        <h1 style={{ margin: 0, fontSize: '1.35rem', fontWeight: 800, color: 'var(--adm-text-title)' }}>Upgrade</h1>
        <p style={{ ...muted, margin: '4px 0 0' }}>Veja o que sua conta usa hoje, compare os planos e fale com a equipe para ampliar.</p>
      </div>

      {used.length > 0 && (
        <div style={card}>
          <h3 style={{ margin: '0 0 12px', fontSize: '1rem', fontWeight: 800, color: 'var(--adm-text-title)' }}>Uso do seu plano</h3>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))', gap: 12 }}>
            {used.map(([k, v]) => {
              const pct = v.limit > 0 ? Math.min(100, Math.round((v.used / v.limit) * 100)) : 100;
              const full = v.used >= v.limit;
              return (
                <div key={k} style={{ border: '1px solid var(--adm-border)', borderRadius: 12, padding: '12px 14px' }}>
                  <div style={{ ...muted, fontSize: '0.76rem', textTransform: 'capitalize' }}>{LIMIT_NAMES[k] || k}</div>
                  <div style={{ fontWeight: 800, color: full ? '#DC2626' : 'var(--adm-text-title)' }}>{v.used.toLocaleString('pt-BR')} de {v.limit.toLocaleString('pt-BR')}</div>
                  <div style={{ height: 6, borderRadius: 4, background: 'var(--adm-border)', marginTop: 8 }}>
                    <div style={{ width: `${pct}%`, height: '100%', borderRadius: 4, background: full ? '#DC2626' : 'var(--adm-accent)' }} />
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))', gap: 14 }}>
        {opts.plans.map(p => {
          const current = p.id === opts.current_plan_id;
          return (
            <div key={p.id} style={{ ...card, borderColor: current ? 'var(--adm-accent)' : 'var(--adm-border)', display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <strong style={{ fontSize: '1.05rem', color: 'var(--adm-text-title)' }}>{p.name}</strong>
                {current && <span style={{ fontSize: '0.7rem', fontWeight: 800, color: 'var(--adm-accent)' }}>PLANO ATUAL</span>}
              </div>
              <div style={{ fontSize: '1.4rem', fontWeight: 800, color: 'var(--adm-text-title)' }}>{p.price_monthly > 0 ? `${money(p.price_monthly)}/mês` : 'Sob consulta'}</div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6, flex: 1 }}>
                {LIMITS.filter(l => l.id in p.limits).map(l => (
                  <div key={l.id} style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: '0.82rem', color: 'var(--adm-text-title)' }}>
                    <Check size={14} color="#16A34A" /> {l.label}: <strong>{limitText(p.limits[l.id])}</strong>
                  </div>
                ))}
              </div>
              {!current && <button type="button" onClick={() => ask(`plano ${p.name}`)} style={{ padding: '10px 14px', borderRadius: 11, border: 'none', background: 'var(--adm-accent)', color: '#fff', fontWeight: 800, cursor: 'pointer', fontFamily: 'inherit' }}>Quero este plano</button>}
            </div>
          );
        })}
      </div>

      <div style={{ ...card, display: 'flex', flexWrap: 'wrap', gap: 14, alignItems: 'center', justifyContent: 'space-between' }}>
        <div>
          <h3 style={{ margin: 0, fontSize: '1rem', fontWeight: 800, color: 'var(--adm-text-title)' }}><Package size={16} style={{ verticalAlign: -3 }} /> Precisa só de um pouco mais?</h3>
          <p style={{ ...muted, margin: '4px 0 0' }}>Contrate extras avulsos: número de WhatsApp, número para ligação, usuário ou espaço de trabalho.</p>
        </div>
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
          <button type="button" onClick={goMarketplace} style={{ padding: '10px 14px', borderRadius: 11, border: '1px solid var(--adm-border)', background: 'var(--adm-bg-card)', color: 'var(--adm-text-title)', fontWeight: 800, cursor: 'pointer', fontFamily: 'inherit' }}><Rocket size={14} style={{ verticalAlign: -2 }} /> Ver extras</button>
          <button type="button" onClick={() => ask('ampliar meu plano')} style={{ padding: '10px 14px', borderRadius: 11, border: 'none', background: 'var(--adm-accent)', color: '#fff', fontWeight: 800, cursor: 'pointer', fontFamily: 'inherit' }}><LifeBuoy size={14} style={{ verticalAlign: -2 }} /> Falar com a equipe</button>
        </div>
      </div>
    </div>
  );
};
