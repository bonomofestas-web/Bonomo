// Numeros extras da MESMA pessoa (2º, 3º...). Nao e outro contato nem dependente: a conversa fica junta.
import React, { useState } from 'react';
import { Check, Plus, Trash2, X } from 'lucide-react';
import type { LeadContact } from '../../types/admin';
import { formatPhone, maskPhoneInput } from '../../utils/phoneFormatter';

interface Props {
  /** Numeros extras desta pessoa */
  phones: LeadContact[];
  readOnly?: boolean;
  /** Devolve true quando o numero foi aceito */
  onAdd: (phone: string) => boolean;
  onRemove: (contactId: string) => void;
}

const iconBtn: React.CSSProperties = { border: 'none', background: 'transparent', cursor: 'pointer', color: 'var(--adm-text-muted)', display: 'inline-flex', padding: 4 };

export const ContactExtraPhones: React.FC<Props> = ({ phones, readOnly, onAdd, onRemove }) => {
  const [adding, setAdding] = useState(false);
  const [draft, setDraft] = useState('');
  const close = () => { setAdding(false); setDraft(''); };
  const save = () => { if (onAdd(draft)) close(); };

  if (readOnly && phones.length === 0) return null;
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 4, padding: '0 4px' }}>
      {phones.map((p, i) => (
        <div key={p.id} style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: '0.78rem' }}>
          <span style={{ color: 'var(--adm-text-muted)', fontWeight: 700, minWidth: 82 }}>WhatsApp {i + 2}</span>
          <span style={{ flex: 1, color: 'var(--adm-text-title)', fontWeight: 700 }}>{formatPhone(p.phone)}</span>
          {!readOnly && (
            <button type="button" title="Remover WhatsApp" aria-label="Remover WhatsApp" style={iconBtn} onClick={() => onRemove(p.id)}><Trash2 size={13} /></button>
          )}
        </div>
      ))}
      {!readOnly && (adding ? (
        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <input
            autoFocus
            inputMode="tel"
            value={draft}
            onChange={e => setDraft(maskPhoneInput(e.target.value))}
            onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); save(); } if (e.key === 'Escape') close(); }}
            placeholder="(00) 00000-0000"
            style={{ flex: 1, minWidth: 0, background: 'var(--adm-bg-input)', border: '1px solid var(--adm-border)', borderRadius: 8, padding: '6px 10px', fontSize: '0.8rem', color: 'var(--adm-text-title)', fontFamily: 'inherit', outline: 'none' }}
          />
          <button type="button" aria-label="Salvar WhatsApp" style={{ ...iconBtn, color: 'var(--adm-accent)' }} onClick={save}><Check size={16} /></button>
          <button type="button" aria-label="Cancelar" style={iconBtn} onClick={close}><X size={16} /></button>
        </div>
      ) : (
        <button type="button" onClick={() => setAdding(true)}
          style={{ ...iconBtn, alignSelf: 'flex-start', alignItems: 'center', gap: 4, color: 'var(--adm-accent)', fontSize: '0.72rem', fontWeight: 700, fontFamily: 'inherit' }}>
          <Plus size={12} /> Adicionar WhatsApp
        </button>
      ))}
    </div>
  );
};
