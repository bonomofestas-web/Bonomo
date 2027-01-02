// Nome do anfitrião que vira seletor ao clicar (agendamentos: lista e tabela).
import React from 'react';
import { Select } from '../../ui';

export const HostSelect: React.FC<{ name: string; value: string; options: { id: string; name: string }[]; onChange: (id: string) => void }> = ({ name, value, options, onChange }) => (
  <span onClick={e => e.stopPropagation()} style={{ display: 'inline-block' }}>
    <Select value={value} onChange={e => onChange(e.target.value)} placeholder={name} title="Trocar anfitrião" aria-label={`Anfitrião: ${name}. Clique para trocar`} menuMinWidth={220}
      style={{ border: '1px solid transparent', background: 'transparent', padding: '2px 4px', marginLeft: -5, borderRadius: 6, gap: 4, fontWeight: 700, fontSize: '0.78rem', color: 'var(--adm-text-title)', width: 'auto', maxWidth: 220 }}>
      {options.map(o => <option key={o.id} value={o.id}>{o.name}</option>)}
    </Select>
  </span>
);
