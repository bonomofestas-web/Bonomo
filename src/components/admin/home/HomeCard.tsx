// Peças visuais comuns dos blocos do Início (mesmo cartão para todos os setores).
import React from 'react';
import { ChevronRight, Loader2 } from 'lucide-react';

export const homeCard: React.CSSProperties = {
  background: 'var(--adm-bg-card)', border: '1px solid var(--adm-border)', borderRadius: 18,
  boxShadow: '0 1px 3px rgba(0, 0, 0, 0.04)', display: 'flex', flexDirection: 'column', minWidth: 0, overflow: 'hidden',
};

export const HomeCard: React.FC<{
  title: string; icon: React.ReactNode; subtitle?: React.ReactNode; action?: { label: string; onClick: () => void };
  right?: React.ReactNode; children: React.ReactNode; style?: React.CSSProperties; bodyStyle?: React.CSSProperties;
}> = ({ title, icon, subtitle, action, right, children, style, bodyStyle }) => (
  <div style={{ ...homeCard, ...style }}>
    <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '14px 16px', borderBottom: '1px solid var(--adm-border)' }}>
      <span style={{ width: 28, height: 28, borderRadius: 8, background: 'var(--adm-accent-bg)', color: 'var(--adm-accent)', display: 'grid', placeItems: 'center', flexShrink: 0 }}>{icon}</span>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ fontSize: '0.9rem', fontWeight: 800, color: 'var(--adm-text-title)' }}>{title}</div>
        {subtitle && <div style={{ fontSize: '0.72rem', color: 'var(--adm-text-muted)', marginTop: 1 }}>{subtitle}</div>}
      </div>
      {right}
      {action && (
        <button type="button" onClick={action.onClick} style={{ display: 'inline-flex', alignItems: 'center', gap: 2, background: 'none', border: 'none', cursor: 'pointer', color: 'var(--adm-accent)', fontSize: '0.74rem', fontWeight: 700, padding: 0 }}>
          {action.label}<ChevronRight size={13} />
        </button>
      )}
    </div>
    <div style={{ padding: 14, display: 'flex', flexDirection: 'column', gap: 10, minHeight: 0, ...bodyStyle }}>{children}</div>
  </div>
);

export const HomeEmpty: React.FC<{ text: string }> = ({ text }) => (
  <div style={{ padding: '18px 8px', textAlign: 'center', fontSize: '0.78rem', color: 'var(--adm-text-muted)' }}>{text}</div>
);

export const HomeLoading: React.FC = () => (
  <div style={{ padding: 18, display: 'flex', justifyContent: 'center', color: 'var(--adm-text-muted)' }}><Loader2 size={16} className="animate-spin" /></div>
);

/** Número pequeno com rótulo (linhas de indicadores dentro dos blocos) */
export const HomeMetric: React.FC<{ label: string; value: React.ReactNode; tone?: string; onClick?: () => void; hint?: string }> = ({ label, value, tone, onClick, hint }) => (
  <div onClick={onClick} title={hint} style={{ flex: '1 1 0', minWidth: 90, padding: '10px 12px', borderRadius: 12, background: 'var(--adm-bg-input)', cursor: onClick ? 'pointer' : 'default' }}>
    <div style={{ fontSize: '0.66rem', fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.05em', color: 'var(--adm-text-muted)' }}>{label}</div>
    <div style={{ fontSize: '1.25rem', fontWeight: 800, color: tone || 'var(--adm-text-title)', marginTop: 2 }}>{value}</div>
  </div>
);

export const HomePill: React.FC<{ color: string; children: React.ReactNode }> = ({ color, children }) => (
  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: '0.64rem', fontWeight: 800, padding: '2px 7px', borderRadius: 999, background: `color-mix(in srgb, ${color} 14%, transparent)`, color, whiteSpace: 'nowrap' }}>{children}</span>
);

export const brl = (v: number | null | undefined) => Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 });
export const isoDay = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
export const addDays = (d: Date, n: number) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
export const dayLabel = (iso: string) => {
  const today = isoDay(new Date());
  const tomorrow = isoDay(addDays(new Date(), 1));
  if (iso === today) return 'Hoje';
  if (iso === tomorrow) return 'Amanhã';
  const d = new Date(`${iso}T12:00:00`);
  return d.toLocaleDateString('pt-BR', { weekday: 'short', day: '2-digit', month: '2-digit' }).replace('.', '');
};
