import React from 'react';
import { ChevronRight } from 'lucide-react';

/* Pecas pequenas do kit mobile (ver docs/UI_KIT.md). */

interface SegmentedTabsProps<T extends string> {
  value: T;
  onChange: (v: T) => void;
  options: { value: T; label: React.ReactNode; badge?: number }[];
  /** Rola na horizontal quando nao cabe (muitas abas). */
  scrollable?: boolean;
}

/** Abas segmentadas de 40px, no padrao iOS. */
export function SegmentedTabs<T extends string>({ value, onChange, options, scrollable }: SegmentedTabsProps<T>) {
  return (
    <div
      data-no-swipe
      style={{
        display: 'flex', gap: 2, padding: 3, borderRadius: 12, background: 'var(--adm-bg-input)', border: '1px solid var(--adm-border)',
        overflowX: scrollable ? 'auto' : undefined, scrollbarWidth: 'none',
      }}
    >
      {options.map(o => {
        const active = o.value === value;
        return (
          <button
            key={o.value}
            type="button"
            onClick={() => onChange(o.value)}
            style={{
              flex: scrollable ? '0 0 auto' : 1, minHeight: 36, padding: '0 12px', borderRadius: 9, border: 'none',
              background: active ? 'var(--adm-bg-card)' : 'transparent', boxShadow: active ? '0 1px 3px rgba(0,0,0,0.12)' : 'none',
              color: active ? 'var(--adm-text-title)' : 'var(--adm-text-muted)', fontSize: '0.86rem', fontWeight: active ? 700 : 600,
              display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 6, whiteSpace: 'nowrap', cursor: 'pointer',
            }}
          >
            {o.label}
            {o.badge ? (
              <span style={{ minWidth: 18, height: 18, padding: '0 5px', borderRadius: 9, background: '#EF4444', color: '#fff', fontSize: '0.68rem', fontWeight: 800, display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}>{o.badge}</span>
            ) : null}
          </button>
        );
      })}
    </div>
  );
}

interface MobileListRowProps {
  leading?: React.ReactNode;
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  trailing?: React.ReactNode;
  onClick?: () => void;
  chevron?: boolean;
  /** Borda inferior separadora (padrao true). */
  divider?: boolean;
  style?: React.CSSProperties;
}

/** Linha de lista tocavel com no minimo 56px. */
export const MobileListRow: React.FC<MobileListRowProps> = ({ leading, title, subtitle, trailing, onClick, chevron, divider = true, style }) => (
  <div
    role={onClick ? 'button' : undefined}
    tabIndex={onClick ? 0 : undefined}
    onClick={onClick}
    onKeyDown={onClick ? (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onClick(); } } : undefined}
    className={onClick ? 'f5-tap' : undefined}
    style={{
      display: 'flex', alignItems: 'center', gap: 12, minHeight: 56, padding: '10px 16px',
      borderBottom: divider ? '1px solid var(--adm-border)' : 'none', cursor: onClick ? 'pointer' : undefined, ...style,
    }}
  >
    {leading && <div style={{ flexShrink: 0, display: 'flex', alignItems: 'center' }}>{leading}</div>}
    <div style={{ flex: 1, minWidth: 0 }}>
      <div style={{ fontSize: '0.98rem', fontWeight: 600, color: 'var(--adm-text-title)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{title}</div>
      {subtitle && <div style={{ marginTop: 2, fontSize: '0.84rem', color: 'var(--adm-text-muted)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{subtitle}</div>}
    </div>
    {trailing && <div style={{ flexShrink: 0, display: 'flex', alignItems: 'center', gap: 6 }}>{trailing}</div>}
    {chevron && <ChevronRight size={18} color="var(--adm-text-muted)" style={{ flexShrink: 0 }} />}
  </div>
);

interface MobilePageHeaderProps {
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  actions?: React.ReactNode;
  children?: React.ReactNode;
}

/** Cabecalho de pagina estilo iOS: titulo grande, acoes a direita e area abaixo (busca, abas). */
export const MobilePageHeader: React.FC<MobilePageHeaderProps> = ({ title, subtitle, actions, children }) => (
  <div style={{ padding: '10px 16px 8px', display: 'flex', flexDirection: 'column', gap: 10, background: 'var(--adm-bg-app)' }}>
    <div style={{ display: 'flex', alignItems: 'center', gap: 8, minHeight: 44 }}>
      <div style={{ flex: 1, minWidth: 0 }}>
        <h1 style={{ margin: 0, fontSize: '1.75rem', lineHeight: 1.15, fontWeight: 800, color: 'var(--adm-text-title)', letterSpacing: '-0.01em' }}>{title}</h1>
        {subtitle && <div style={{ marginTop: 2, fontSize: '0.86rem', color: 'var(--adm-text-muted)' }}>{subtitle}</div>}
      </div>
      {actions && <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>{actions}</div>}
    </div>
    {children}
  </div>
);

/** Botao redondo de icone com 44px (alvo de toque). */
export const MobileIconButton: React.FC<React.ButtonHTMLAttributes<HTMLButtonElement> & { label: string }> = ({ label, children, style, ...rest }) => (
  <button
    type="button"
    aria-label={label}
    title={label}
    {...rest}
    style={{ width: 44, height: 44, borderRadius: 22, border: 'none', background: 'var(--adm-bg-input)', color: 'var(--adm-text-title)', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0, cursor: 'pointer', ...style }}
  >
    {children}
  </button>
);
