// Escolha do formato de venda e pós-venda (um por espaço de trabalho). Usado nas Configurações do Master e na ficha da conta da Gestão.
import React from 'react';
import { Check, FileCheck2, ListChecks, UserCheck } from 'lucide-react';
import { POST_SALE_MODES, type PostSaleMode } from '../../services/postSaleModeService';

const ICONS: Record<PostSaleMode, React.ReactNode> = { parallel: <ListChecks size={20} />, contract_first: <FileCheck2 size={20} />, client_only: <UserCheck size={20} /> };

export const PostSaleModePicker: React.FC<{ value: PostSaleMode; onChange: (mode: PostSaleMode) => void; disabled?: boolean }> = ({ value, onChange, disabled }) => (
  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 12 }}>
    {POST_SALE_MODES.map(m => {
      const on = m.id === value;
      return (
        <button key={m.id} type="button" disabled={disabled || on} onClick={() => onChange(m.id)} aria-pressed={on}
          style={{ display: 'flex', flexDirection: 'column', gap: 8, textAlign: 'left', padding: 16, borderRadius: 14, cursor: on ? 'default' : 'pointer', fontFamily: 'inherit',
            border: `2px solid ${on ? 'var(--adm-accent)' : 'var(--adm-border)'}`, background: on ? 'var(--adm-accent-bg)' : 'var(--adm-bg-card)', color: 'var(--adm-text-body)', opacity: disabled && !on ? 0.6 : 1 }}>
          <span style={{ display: 'flex', alignItems: 'center', gap: 8, color: 'var(--adm-accent)' }}>{ICONS[m.id]}{on && <Check size={16} style={{ marginLeft: 'auto' }} />}</span>
          <span style={{ fontWeight: 800, color: 'var(--adm-text-title)', fontSize: '0.95rem' }}>{m.name}</span>
          <span style={{ fontSize: '0.8rem', lineHeight: 1.5, color: 'var(--adm-text-muted)' }}>{m.when}</span>
          <span style={{ fontSize: '0.76rem', fontWeight: 700, color: 'var(--adm-text-title)' }}>{m.sale}</span>
        </button>
      );
    })}
  </div>
);
