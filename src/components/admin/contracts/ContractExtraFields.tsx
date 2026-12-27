import React from 'react';
import { Checkbox, DateField, LinkField, LongTextField, MoneyField, Select } from '../../ui';
import type { ContractExtraValues, ContractForm } from '../../../utils/contractForm';

/** Campos adicionais do contrato (criados pelo Master). Cada valor é guardado com o nome, no próprio contrato. */
export const ContractExtraFields: React.FC<{ form: ContractForm; values: ContractExtraValues; onChange: (next: ContractExtraValues) => void; readOnly?: boolean; inputStyle?: React.CSSProperties }> = ({ form, values, onChange, readOnly, inputStyle }) => {
  if (!form.fields.length) return null;
  const set = (id: string, value: string | number | boolean | null) => {
    const def = form.fields.find(f => f.id === id)!;
    const next = { ...values };
    if (value === null || value === '') delete next[id]; else next[id] = { label: def.label, type: def.type, value };
    onChange(next);
  };
  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 12 }}>
      {form.fields.map(f => {
        const v = values[f.id]?.value;
        const text = v === undefined || v === null ? '' : String(v);
        return (
          <label key={f.id} style={{ display: 'flex', flexDirection: 'column', gap: 4, minWidth: 0 }}>
            <span style={{ fontSize: '0.72rem', fontWeight: 700, color: 'var(--adm-text-muted)' }}>{f.label}{f.required ? ' *' : ''}</span>
            {f.type === 'date' ? <DateField value={text} disabled={readOnly} onChange={e => set(f.id, e.target.value || '')} className="adm-input" style={inputStyle} />
              : f.type === 'money' ? <MoneyField value={v as number | string | undefined} disabled={readOnly} aria-label={f.label} style={inputStyle} onCommit={n => set(f.id, n ?? '')} />
              : f.type === 'long_text' ? <LongTextField label={f.label} value={text} disabled={readOnly} onCommit={n => set(f.id, n)} />
              : f.type === 'link' ? <LinkField value={text} disabled={readOnly} aria-label={f.label} style={inputStyle} onCommit={n => set(f.id, n)} />
              : f.type === 'select' ? (
                <Select value={text} disabled={readOnly} aria-label={f.label} onChange={e => set(f.id, e.target.value)} style={inputStyle}>
                  <option value="">Selecione</option>
                  {[...(text && !(f.options || []).includes(text) ? [text] : []), ...(f.options || [])].map(o => <option key={o} value={o}>{o}</option>)}
                </Select>
              )
              : f.type === 'todo' ? <Checkbox checked={Boolean(v)} disabled={readOnly} onChange={e => set(f.id, e.target.checked)} />
              : <input value={text} disabled={readOnly} inputMode={f.type === 'number' ? 'decimal' : undefined} onChange={e => set(f.id, e.target.value)} style={inputStyle} />}
          </label>
        );
      })}
    </div>
  );
};
