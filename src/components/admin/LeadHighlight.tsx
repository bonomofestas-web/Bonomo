// Lead vinculado em evidência: foto, nome e um clique para abrir. Usado nos pop-ups de tarefa e de agendamento.
import React from 'react';
import { ArrowUpRight } from 'lucide-react';
import { useAdminState } from '../../context/AdminStateContext';
import { SafeAvatar } from './SafeAvatar';

interface Props { leadId: string; fallbackName?: string; onOpen: () => void; style?: React.CSSProperties }

export const LeadHighlight: React.FC<Props> = ({ leadId, fallbackName, onOpen, style }) => {
  const { leads } = useAdminState() as any;
  const lead: any = (leads || []).find((l: any) => l.id === leadId);
  const name: string = lead?.name || fallbackName || 'Lead';
  return (
    <button type="button" onClick={onOpen} title="Abrir lead"
      style={{ display: 'flex', alignItems: 'center', gap: 12, width: '100%', textAlign: 'left', padding: '10px 12px', borderRadius: 12, border: '1.5px solid var(--adm-accent)', background: 'var(--adm-bg-input)', color: 'var(--adm-text-title)', cursor: 'pointer', fontFamily: 'inherit', flexShrink: 0, ...style }}>
      <SafeAvatar src={lead?.avatarUrl || lead?.customFieldValues?.avatarUrl} name={name} size={46} />
      <span style={{ flex: 1, minWidth: 0 }}>
        <span style={{ display: 'block', fontSize: '0.64rem', fontWeight: 800, letterSpacing: '0.05em', textTransform: 'uppercase', color: 'var(--adm-text-muted)' }}>Lead</span>
        <span style={{ display: 'block', fontSize: '1rem', fontWeight: 800, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{name}</span>
        {lead?.phone && <span style={{ display: 'block', fontSize: '0.74rem', color: 'var(--adm-text-muted)' }}>{lead.phone}</span>}
      </span>
      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, padding: '7px 12px', borderRadius: 9, background: 'var(--adm-accent)', color: '#fff', fontSize: '0.78rem', fontWeight: 800, flexShrink: 0 }}>Abrir<ArrowUpRight size={14} /></span>
    </button>
  );
};
