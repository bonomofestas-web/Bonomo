import React from 'react';
import { ChevronDown } from 'lucide-react';

interface Props {
  title: string;
  /** Resumo de uma linha, para entender o que está configurado sem abrir. */
  summary: React.ReactNode;
  open: boolean;
  onToggle: () => void;
  icon?: React.ReactNode;
  badge?: React.ReactNode;
  children: React.ReactNode;
}

/** Bloco recolhível da configuração do funil. */
export const SettingsSection: React.FC<Props> = ({ title, summary, open, onToggle, icon, badge, children }) => (
  <div style={{ border: `1px solid ${open ? 'var(--adm-accent, var(--brand, #3B82F6))' : 'var(--adm-border)'}`, borderRadius: '10px', background: 'var(--adm-bg-card)', flexShrink: 0 }}>
    <button
      type="button"
      onClick={onToggle}
      aria-expanded={open}
      style={{ width: '100%', display: 'flex', alignItems: 'center', gap: '10px', padding: '11px 12px', background: 'transparent', border: 'none', cursor: 'pointer', textAlign: 'left', color: 'var(--adm-text-title)' }}
    >
      {icon && <span style={{ display: 'inline-flex', flexShrink: 0, color: 'var(--adm-accent, var(--brand, #3B82F6))' }}>{icon}</span>}
      <span style={{ display: 'flex', flexDirection: 'column', gap: '2px', flex: 1, minWidth: 0 }}>
        <span style={{ fontSize: '0.8rem', fontWeight: 800 }}>{title}</span>
        <span style={{ fontSize: '0.68rem', color: 'var(--adm-text-muted)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{summary}</span>
      </span>
      {badge}
      <ChevronDown size={15} style={{ flexShrink: 0, color: 'var(--adm-text-muted)', transform: open ? 'none' : 'rotate(-90deg)', transition: 'transform .15s' }} />
    </button>
    {open && <div style={{ padding: '0 12px 12px', display: 'flex', flexDirection: 'column', gap: '10px' }}>{children}</div>}
  </div>
);
