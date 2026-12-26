// Uso da conta (só o Master): o que o plano libera e quanto já foi usado.
import React, { useEffect, useState } from 'react';
import { BarChart3, Loader2 } from 'lucide-react';
import { fetchAccountStatus, type AccountStatus } from '../../services/accountService';
import { LIMITS } from '../../utils/entitlements';
import { useMySpaces } from './AccountWorkspaces';
import { fx } from './fiore/FioreShared';

const nf = (n: number) => Number(n || 0).toLocaleString('pt-BR');

const Meter: React.FC<{ label: string; unit: string; used: number; limit: number | null }> = ({ label, unit, used, limit }) => {
  const pct = limit ? Math.min(100, (used / limit) * 100) : 0;
  const tone = !limit ? 'var(--adm-accent)' : pct >= 100 ? '#DC2626' : pct >= 80 ? '#F59E0B' : 'var(--adm-accent)';
  return (
    <div style={{ ...fx.card, padding: 18, display: 'flex', flexDirection: 'column', gap: 10 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 8 }}>
        <span style={{ fontWeight: 800, color: 'var(--adm-text-title)' }}>{label}</span>
        <span style={fx.hint}>{limit == null ? 'Sem limite' : `${nf(Math.max(0, limit - used))} restantes`}</span>
      </div>
      <div style={{ fontSize: '1.5rem', fontWeight: 800, color: 'var(--adm-text-title)' }}>{nf(used)}{limit != null && <span style={{ fontSize: '0.95rem', color: 'var(--adm-text-muted)', fontWeight: 700 }}> de {nf(limit)}</span>}</div>
      {limit != null && <div role="progressbar" aria-valuenow={Math.round(pct)} aria-valuemin={0} aria-valuemax={100} style={{ height: 8, borderRadius: 99, background: 'var(--adm-border)', overflow: 'hidden' }}><div style={{ width: `${pct}%`, height: '100%', background: tone }} /></div>}
      <span style={fx.hint}>{unit}</span>
    </div>
  );
};

const Total: React.FC<{ label: string; value: number; unit?: string }> = ({ label, value, unit }) => (
  <div style={{ ...fx.card, padding: 18 }}>
    <div style={fx.label}>{label}</div>
    <div style={{ fontSize: '1.5rem', fontWeight: 800, color: 'var(--adm-text-title)', marginTop: 6 }}>{nf(value)}{unit && <span style={{ ...fx.hint, fontWeight: 700 }}> {unit}</span>}</div>
  </div>
);

export const AdminUsageView: React.FC = () => {
  const [status, setStatus] = useState<AccountStatus | null | undefined>(undefined);
  const mySpaces = useMySpaces();
  useEffect(() => { void fetchAccountStatus().then(setStatus); }, []);
  if (status === undefined) return <div style={{ padding: 32 }}><Loader2 size={18} className="spin" /></div>;
  if (!status?.usage) return <div style={{ padding: 32 }}><p style={fx.hint}>O uso da conta só aparece para o dono da conta.</p></div>;
  const u = status.usage;
  const limits = status.limits || {};
  return (
    <div style={{ padding: '24px 32px 60px', display: 'flex', flexDirection: 'column', gap: 22, overflowY: 'auto', height: '100%', boxSizing: 'border-box' }}>
      <div style={{ ...fx.card, padding: '22px 26px', display: 'flex', alignItems: 'center', gap: 18, flexWrap: 'wrap' }}>
        <div style={{ width: 54, height: 54, borderRadius: 16, display: 'grid', placeItems: 'center', background: 'var(--adm-accent)', color: '#fff' }}><BarChart3 size={26} /></div>
        <div style={{ flex: 1, minWidth: 220 }}>
          <div style={{ fontWeight: 800, fontSize: '1.3rem', color: 'var(--adm-text-title)' }}>Uso</div>
          <p style={fx.hint}>Tudo o que a sua conta está usando e o quanto ainda resta do que o seu plano libera.{status.test && !status.test.expired ? ` Seu teste termina em ${status.test.until.split('-').reverse().join('/')}.` : ''}</p>
        </div>
      </div>

      {/* Só o que tem limite no plano: o que é ilimitado não precisa de medidor */}
      {LIMITS.some(l => limits[l.id] != null) && (
        <>
          <h2 style={{ margin: 0, fontSize: '1.05rem', color: 'var(--adm-text-title)' }}>Limites do plano</h2>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))', gap: 16 }}>
            {LIMITS.filter(l => limits[l.id] != null).map(l => <Meter key={l.id} label={l.label} unit={l.unit} used={Number(u[l.id] || 0)} limit={limits[l.id] ?? null} />)}
          </div>
        </>
      )}

      <h2 style={{ margin: 0, fontSize: '1.05rem', color: 'var(--adm-text-title)' }}>Na sua conta</h2>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(200px, 1fr))', gap: 16 }}>
        <Total label="Workspaces" value={Math.max(1, mySpaces?.length || 0)} />
        <Total label="Leads" value={Number(u.leads)} />
        <Total label="Contatos" value={Number(u.contacts)} />
        <Total label="Contratos" value={Number(u.contracts)} />
        <Total label="Mensagens no mês" value={Number(u.messages_month)} />
        <Total label="Ligações no mês" value={Number(u.calls_month)} />
        <Total label="Minutos de ligação no mês" value={Number(u.call_minutes_month)} unit="min" />
      </div>
    </div>
  );
};
export default AdminUsageView;
