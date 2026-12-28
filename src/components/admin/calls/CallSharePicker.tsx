import React from 'react';
import { Check, Globe } from 'lucide-react';
import { MultiSelect, Select } from '../../ui';
import { useAdminState } from '../../../context/AdminStateContext';
import { CALL_SCOPE_LABEL, callFunnelOf, type CallScope, type CallShare } from '../../../utils/callSharing';

export interface CallReach { scope: CallScope; funnelIds: string[] }

/** Onde o número liga: negócios marcados e, no número só de ligação, também os funis. */
export const CallSharePicker: React.FC<{
  venues: Array<{ id: string; name: string }>;
  value: CallShare;
  onChange: (share: CallShare) => void;
  disabled?: boolean;
  /** Número só de ligação: a lista é o alcance inteiro dele. */
  callsOnly?: boolean;
  reach?: CallReach;
  onReachChange?: (reach: CallReach) => void;
}> = ({ venues, value, onChange, disabled, callsOnly, reach, onReachChange }) => {
  const { funnels, acrossVenues } = useAdminState() as any;
  const all = value === 'all';
  const selected = value === 'all' ? venues.map(v => v.id) : value;
  const chip = (on: boolean): React.CSSProperties => ({ display: 'inline-flex', alignItems: 'center', gap: 5, padding: '6px 11px', borderRadius: 999, fontSize: '0.74rem', fontWeight: 700, cursor: 'pointer', border: `1px solid ${on ? '#10B981' : 'var(--adm-border)'}`, background: on ? 'rgba(16,185,129,0.12)' : 'transparent', color: on ? '#10B981' : 'var(--adm-text-muted)' });
  const label: React.CSSProperties = { display: 'flex', alignItems: 'center', gap: 6, fontSize: '0.76rem', fontWeight: 800, color: 'var(--adm-text-title)' };
  const hint: React.CSSProperties = { fontSize: '0.72rem', color: 'var(--adm-text-muted)', lineHeight: 1.45 };
  const options = ((acrossVenues?.funnels || funnels || []) as any[])
    .filter(f => selected.includes(f.venueId))
    .map(f => ({ id: f.id as string, label: `${venues.find(v => v.id === f.venueId)?.name || 'Negócio'} · ${f.name}${callFunnelOf(f)?.isPostSale ? ' (Pós-venda)' : ''}` }))
    .sort((a, b) => a.label.localeCompare(b.label, 'pt-BR'));
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 7 }}>
      <div style={label}>
        <Globe size={13} /> {callsOnly ? 'Negócios que ligam por este número' : 'Também liga pelos negócios'}
      </div>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
        {callsOnly && (
          <button type="button" aria-pressed={all} disabled={disabled} onClick={() => onChange(all ? venues.map(v => v.id) : 'all')} style={chip(all)}>
            {all && <Check size={12} />}Todos, inclusive os novos
          </button>
        )}
        {venues.map(v => {
          const on = selected.includes(v.id);
          return (
            <button key={v.id} type="button" aria-pressed={on} disabled={disabled}
              onClick={() => onChange(on ? selected.filter(id => id !== v.id) : [...selected, v.id])} style={chip(on)}>
              {on && <Check size={12} />}{v.name}
            </button>
          );
        })}
      </div>
      {!callsOnly && <div style={hint}>{selected.length === 0 ? 'Nenhum marcado: liga só para os contatos do funil dele.' : 'As equipes dos negócios marcados ligam e recebem por este número. Mensagens e origem não mudam.'}</div>}
      {callsOnly && reach && onReachChange && (
        <>
          <div style={{ ...label, marginTop: 4 }}>Onde este número liga</div>
          <Select aria-label="Onde este número liga" value={reach.scope} disabled={disabled} onChange={e => onReachChange({ ...reach, scope: e.target.value as CallScope })}>
            {(Object.keys(CALL_SCOPE_LABEL) as CallScope[]).map(k => <option key={k} value={k}>{CALL_SCOPE_LABEL[k]}</option>)}
          </Select>
          {reach.scope === 'funnels' && (
            <MultiSelect label="Funis" allLabel="Nenhum escolhido" options={options} value={reach.funnelIds} onChange={funnelIds => onReachChange({ ...reach, funnelIds })} />
          )}
          <div style={{ ...hint, ...(reach.scope === 'funnels' && !reach.funnelIds.length ? { color: '#D97706', fontWeight: 700 } : {}) }}>
            {reach.scope === 'funnels' && !reach.funnelIds.length ? 'Escolha ao menos um funil: sem isso, ninguém liga por este número.' : 'Liga e recebe quem atende esses funis, nos negócios marcados. Mensagens não entram neste número.'}
          </div>
        </>
      )}
    </div>
  );
};
