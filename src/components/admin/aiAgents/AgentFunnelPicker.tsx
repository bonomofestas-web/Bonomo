import React from 'react';
import { Check } from 'lucide-react';

/** Funis que o agente atende (um ou vários da mesma unidade e área). */
export const AgentFunnelPicker: React.FC<{ options: Array<{ id: string; name: string }>; value: string[]; onChange: (ids: string[]) => void }> = ({ options, value, onChange }) => (
  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
    {options.length === 0 && <span style={{ fontSize: '0.74rem', color: 'var(--adm-text-muted)' }}>Nenhum funil desta área na unidade escolhida.</span>}
    {options.map(f => {
      const on = value.includes(f.id);
      return (
        <button key={f.id} type="button" aria-pressed={on} onClick={() => onChange(on ? value.filter(id => id !== f.id) : [...value, f.id])}
          style={{ display: 'inline-flex', alignItems: 'center', gap: 6, height: 32, padding: '0 12px', borderRadius: 999, cursor: 'pointer', fontFamily: 'inherit', fontSize: '0.76rem', fontWeight: 700,
            border: `1px solid ${on ? '#8B5CF6' : 'var(--adm-border)'}`, background: on ? 'rgba(139, 92, 246, 0.14)' : 'var(--adm-bg-input)', color: on ? '#8B5CF6' : 'var(--adm-text-title)' }}>
          {on && <Check size={13} />}{f.name}
        </button>
      );
    })}
  </div>
);
