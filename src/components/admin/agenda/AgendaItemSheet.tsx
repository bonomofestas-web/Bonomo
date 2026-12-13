// Detalhe de um item da Agenda (somente leitura) com o botão "Abrir" que leva ao card existente.
import React from 'react';
import { X } from 'lucide-react';
import { MobileSheet } from '../../ui/MobileSheet';
import { fromLocalDateStr } from '../../../utils/dateUtils';
import { KIND_LABEL, type AgendaItem } from './agendaTypes';
import { AgendaPresenceActions } from './AgendaPresenceActions';
import { MONTHS, WEEKDAYS_SHORT, iconFor } from './AgendaViews';

interface Props {
  item: AgendaItem | null;
  mobile: boolean;
  venueName?: string;
  ownerNames: string[];
  onClose: () => void;
  onOpenSource: (it: AgendaItem) => void;
  onOpenLead?: (leadId: string) => void;
}

const OPEN_LABEL: Record<string, string> = { lead: 'Abrir lead', task: 'Abrir tarefa', event: 'Abrir agenda de eventos', appointment: 'Abrir agendamentos', project: 'Abrir projeto' };

const Detail: React.FC<{ label: string; value: string }> = ({ label, value }) => (
  <div style={{ minWidth: 0 }}>
    <div style={{ fontSize: '0.66rem', fontWeight: 700, letterSpacing: '0.04em', textTransform: 'uppercase', color: 'var(--adm-text-muted)', marginBottom: '2px' }}>{label}</div>
    <div style={{ fontSize: '0.88rem', color: 'var(--adm-text-title)', overflowWrap: 'anywhere' }}>{value}</div>
  </div>
);

export const AgendaItemSheet: React.FC<Props> = ({ item, mobile, venueName, ownerNames, onClose, onOpenSource, onOpenLead }) => {
  if (!item) return null;
  const Icon = iconFor(item);
  const d = fromLocalDateStr(item.date);
  const when = `${d ? `${WEEKDAYS_SHORT[d.getDay()].toLowerCase()}, ${d.getDate()} de ${MONTHS[d.getMonth()]} de ${d.getFullYear()}` : item.date}`;
  const time = item.allDay ? 'Dia todo' : `${item.startTime}${item.endTime ? ` – ${item.endTime}` : ''}`;
  const have = new Set((item.details || []).map(x => x.label));
  const rows = [
    { label: 'Data', value: when },
    { label: 'Horário', value: time },
    ...(venueName && !have.has('Unidade') ? [{ label: 'Unidade', value: venueName }] : []),
    ...(ownerNames.length && !have.has('Responsável') ? [{ label: 'Responsável', value: ownerNames.join(', ') }] : []),
    ...(item.statusLabel ? [{ label: 'Status', value: item.statusLabel }] : item.done ? [{ label: 'Status', value: 'Concluído' }] : []),
    ...(item.details || []),
  ];
  const presence = !!onOpenLead && !!item.apptId && (item.kind === 'tasting' || item.kind === 'visit');
  const wide = (label: string) => label === 'Observações' || label === 'Descrição';

  const content = (
    <div>
      {!mobile && (
        <div style={{ height: '6px', background: item.venueColor || item.color, borderRadius: '14px 14px 0 0' }} />
      )}
      <div style={{ padding: mobile ? '0' : '18px 20px 20px' }}>
        <div style={{ display: 'flex', alignItems: 'flex-start', gap: '12px', marginBottom: '14px' }}>
          <span style={{ width: '40px', height: '40px', borderRadius: '12px', background: `${item.color}26`, color: item.color, borderLeft: `4px solid ${item.venueColor || item.color}`, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}><Icon size={20} /></span>
          <div style={{ flex: 1, minWidth: 0 }}>
            <h3 style={{ margin: 0, fontSize: '1.1rem', fontWeight: 800, color: 'var(--adm-text-title)', overflowWrap: 'anywhere' }}>{item.title}</h3>
            <span style={{ display: 'inline-block', marginTop: '6px', padding: '2px 10px', borderRadius: '999px', fontSize: '0.72rem', fontWeight: 700, background: `${item.color}26`, color: item.color }}>{item.kind === 'party' && item.subtitle ? item.subtitle : item.personal ? 'Tarefa pessoal' : KIND_LABEL[item.kind]}</span>
          </div>
          {!mobile && <button type="button" aria-label="Fechar" onClick={onClose} style={{ background: 'transparent', border: 'none', color: 'var(--adm-text-muted)', cursor: 'pointer' }}><X size={18} /></button>}
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '14px 16px', padding: '14px', borderRadius: '12px', background: 'var(--adm-bg-input)', border: '1px solid var(--adm-border)' }}>
          {rows.map(r => <div key={r.label} style={{ gridColumn: wide(r.label) ? '1 / -1' : 'auto' }}><Detail label={r.label} value={r.value} /></div>)}
        </div>
        {presence ? <AgendaPresenceActions item={item} onDone={onClose} onOpenLead={id => { onClose(); onOpenLead!(id); }} /> : (
        <button type="button" onClick={() => onOpenSource(item)} style={{ marginTop: '16px', width: '100%', minHeight: '44px', borderRadius: '10px', border: 'none', background: 'var(--adm-accent)', color: '#fff', fontWeight: 700, fontSize: '0.9rem', cursor: 'pointer' }}>{OPEN_LABEL[item.source.type] || 'Abrir'}</button>
        )}
      </div>
    </div>
  );
  if (mobile) return <MobileSheet open onClose={onClose}>{content}</MobileSheet>;
  return (
    <div onClick={onClose} style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.55)', zIndex: 1200, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
      <div onClick={e => e.stopPropagation()} style={{ width: 'min(520px, 92vw)', maxHeight: '88vh', overflowY: 'auto', background: 'var(--adm-bg-card)', border: '1px solid var(--adm-border)', borderRadius: '14px', boxShadow: '0 20px 50px rgba(0,0,0,0.45)' }}>{content}</div>
    </div>
  );
};
