import React from 'react';
import { Check, Globe } from 'lucide-react';
import type { CallShare } from '../../../utils/callSharing';

/** Negócios em que o número pode ligar além do próprio funil, marcados um a um. */
export const CallSharePicker: React.FC<{
  venues: Array<{ id: string; name: string }>;
  value: CallShare;
  onChange: (venueIds: string[]) => void;
  disabled?: boolean;
  /** Número só de ligação: a lista é o alcance inteiro dele. */
  callsOnly?: boolean;
}> = ({ venues, value, onChange, disabled, callsOnly }) => {
  const selected = value === 'all' ? venues.map(v => v.id) : value;
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 7 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: '0.76rem', fontWeight: 800, color: 'var(--adm-text-title)' }}>
        <Globe size={13} /> {callsOnly ? 'Negócios que ligam por este número' : 'Também liga pelos negócios'}
      </div>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
        {venues.map(v => {
          const on = selected.includes(v.id);
          return (
            <button key={v.id} type="button" aria-pressed={on} disabled={disabled}
              onClick={() => onChange(on ? selected.filter(id => id !== v.id) : [...selected, v.id])}
              style={{ display: 'inline-flex', alignItems: 'center', gap: 5, padding: '6px 11px', borderRadius: 999, fontSize: '0.74rem', fontWeight: 700, cursor: 'pointer', border: `1px solid ${on ? '#10B981' : 'var(--adm-border)'}`, background: on ? 'rgba(16,185,129,0.12)' : 'transparent', color: on ? '#10B981' : 'var(--adm-text-muted)' }}>
              {on && <Check size={12} />}{v.name}
            </button>
          );
        })}
      </div>
      <div style={{ fontSize: '0.72rem', color: 'var(--adm-text-muted)', lineHeight: 1.45 }}>
        {selected.length === 0 ? 'Nenhum marcado: liga só para os contatos do funil dele.' : 'As equipes dos negócios marcados ligam e recebem por este número. Mensagens e origem não mudam.'}
      </div>
    </div>
  );
};
