// Numeros extras da MESMA pessoa (2º, 3º...). Nao e outro contato nem dependente: a conversa fica junta.
import React, { useEffect, useState } from 'react';
import { Check, MessageSquare, Plus, Send, X } from 'lucide-react';
import type { LeadContact } from '../../types/admin';
import { formatPhone, maskPhoneInput, isPhoneHidden } from '../../utils/phoneFormatter';
import { samePhone } from '../../utils/phoneDuplicates';

export interface PhoneRowStyles {
  row: React.CSSProperties;
  label: React.CSSProperties;
  value: React.CSSProperties;
  input: React.CSSProperties;
}

interface Props {
  /** Numeros extras desta pessoa */
  phones: LeadContact[];
  readOnly?: boolean;
  styles: PhoneRowStyles;
  /** Numero escolhido para enviar na conversa */
  selectedPhone?: string;
  onSelect?: (phone: string) => void;
  onDirect: (phone: string) => void;
  /** Devolve true quando o numero foi aceito */
  onAdd: (phone: string) => boolean;
  /** Valor vazio = apagar. Devolve false quando a mudanca foi recusada */
  onChange: (contactId: string, phone: string) => boolean;
}

const iconBtn: React.CSSProperties = { border: 'none', background: 'transparent', cursor: 'pointer', color: 'var(--adm-text-muted)', display: 'inline-flex', padding: 2 };

/** Botao "Enviar" / "Ativo": escolhe por qual numero do cliente a conversa segue. */
export const SendToPhoneButton: React.FC<{ active: boolean; onClick: () => void }> = ({ active, onClick }) => (
  <button
    type="button"
    onClick={onClick}
    title={active ? 'Destinatário ativo no chat' : 'Definir este número como destinatário para envio'}
    style={{
      background: active ? 'rgba(16, 185, 129, 0.2)' : 'var(--adm-bg-input)',
      border: `1px solid ${active ? '#10B981' : 'var(--adm-border)'}`,
      color: active ? '#10B981' : 'var(--adm-text-muted)',
      borderRadius: 6, padding: '3px 7px', cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 4,
      fontSize: '0.64rem', fontWeight: 700, flexShrink: 0,
    }}
  >
    <Send size={10} />
    <span>{active ? 'Ativo' : 'Enviar'}</span>
  </button>
);

const ExtraRow: React.FC<{ item: LeadContact; index: number } & Omit<Props, 'phones' | 'onAdd'>> = ({ item, index, readOnly, styles, selectedPhone, onSelect, onDirect, onChange }) => {
  const [draft, setDraft] = useState(formatPhone(item.phone));
  useEffect(() => { setDraft(formatPhone(item.phone)); }, [item.phone]);
  const commit = () => {
    if (draft === formatPhone(item.phone)) return;
    if (!onChange(item.id, draft)) setDraft(formatPhone(item.phone));
  };
  return (
    <div style={styles.row}>
      <span style={styles.label}>WhatsApp {index}</span>
      <div style={styles.value}>
        <input
          type="text"
          inputMode="tel"
          value={draft}
          disabled={readOnly || isPhoneHidden()}
          onChange={e => setDraft(maskPhoneInput(e.target.value))}
          onBlur={commit}
          onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); }}
          style={styles.input}
        />
        {onSelect && <SendToPhoneButton active={samePhone(selectedPhone, item.phone)} onClick={() => onSelect(item.phone)} />}
        <button type="button" title="Abrir WhatsApp Externo" onClick={() => onDirect(item.phone)} style={{ ...iconBtn, color: '#25D366' }}>
          <MessageSquare size={13} fill="#25D366" />
        </button>
      </div>
    </div>
  );
};

export const ContactExtraPhones: React.FC<Props> = ({ phones, onAdd, ...rest }) => {
  const { readOnly, styles } = rest;
  const [adding, setAdding] = useState(false);
  const [draft, setDraft] = useState('');
  const close = () => { setAdding(false); setDraft(''); };
  const save = () => { if (onAdd(draft)) close(); };

  if (readOnly && phones.length === 0) return null;
  return (
    <>
      {phones.map((p, i) => <ExtraRow key={p.id} item={p} index={i + 2} {...rest} />)}
      {!readOnly && (adding ? (
        <div style={styles.row}>
          <span style={styles.label}>WhatsApp {phones.length + 2}</span>
          <div style={styles.value}>
            <input
              autoFocus
              inputMode="tel"
              value={draft}
              onChange={e => setDraft(maskPhoneInput(e.target.value))}
              onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); save(); } if (e.key === 'Escape') close(); }}
              placeholder="(00) 00000-0000"
              style={{ ...styles.input, borderBottomColor: 'var(--adm-accent)' }}
            />
            <button type="button" aria-label="Salvar WhatsApp" style={{ ...iconBtn, color: 'var(--adm-accent)' }} onClick={save}><Check size={16} /></button>
            <button type="button" aria-label="Cancelar" style={iconBtn} onClick={close}><X size={16} /></button>
          </div>
        </div>
      ) : (
        <button type="button" onClick={() => setAdding(true)}
          style={{ ...iconBtn, alignSelf: 'flex-start', alignItems: 'center', gap: 4, color: 'var(--adm-accent)', fontSize: '0.72rem', fontWeight: 700, fontFamily: 'inherit' }}>
          <Plus size={12} /> Adicionar WhatsApp
        </button>
      ))}
    </>
  );
};
