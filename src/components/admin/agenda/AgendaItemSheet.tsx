// Detalhe de um item da Agenda (somente leitura) com o botão "Abrir" que leva ao card existente.
import { toast } from 'sonner';
import { setMilestoneDone } from './agendaSections';
import React, { useMemo } from 'react';
import { useAdminState } from '../../../context/AdminStateContext';
import { X } from 'lucide-react';
import { MobileSheet } from '../../ui/MobileSheet';
import { fromLocalDateStr } from '../../../utils/dateUtils';
import { KIND_LABEL, type AgendaItem } from './agendaTypes';
import { AgendaPresenceActions } from './AgendaPresenceActions';
import { LeadHighlight } from '../LeadHighlight';
import { MONTHS, WEEKDAYS_SHORT, iconFor } from './AgendaViews';
import { PartyBanner } from './PartyBanner';

interface Props {
  item: AgendaItem | null;
  mobile: boolean;
  venueName?: string;
  ownerNames: string[];
  onClose: () => void;
  onOpenSource: (it: AgendaItem) => void;
  onOpenLead?: (leadId: string) => void;
  /** Abre outro agendamento do mesmo lead dentro do pop-up. */
  onPickAppt?: (apptId: string) => void;
}

const STATUS_TEXT: Record<string, string> = { scheduled: 'Agendada', confirmed: 'Confirmada', in_progress: 'Em andamento', completed: 'Realizada', no_show: 'Não compareceu', cancelled: 'Cancelada', rescheduled: 'Remarcada', reschedule_target: 'Agendada' };
const OPEN_LABEL: Record<string, string> = { lead: 'Abrir lead', task: 'Abrir tarefa', event: 'Abrir agenda de eventos', appointment: 'Abrir agendamentos', contract: 'Abrir contratos' };

const Detail: React.FC<{ label: string; value: string }> = ({ label, value }) => (
  <div style={{ minWidth: 0 }}>
    <div style={{ fontSize: '0.66rem', fontWeight: 700, letterSpacing: '0.04em', textTransform: 'uppercase', color: 'var(--adm-text-muted)', marginBottom: '2px' }}>{label}</div>
    <div style={{ fontSize: '0.88rem', color: 'var(--adm-text-title)', overflowWrap: 'anywhere' }}>{value}</div>
  </div>
);

export const AgendaItemSheet: React.FC<Props> = ({ item, mobile, venueName, ownerNames, onClose, onOpenSource, onOpenLead, onPickAppt }) => {
  const { appointments } = useAdminState() as any;
  // Outros agendamentos do mesmo lead (do mais novo ao mais antigo), com a situacao de cada um
  const others = useMemo(() => {
    if (!item?.leadId) return [];
    return (appointments || [])
      .filter((a: any) => a.leadId === item.leadId && a.id !== item.apptId && a.date && (a.commitmentType || /degust|visit/i.test(a.category || '')))
      .sort((a: any, b: any) => `${b.date} ${b.time || ''}`.localeCompare(`${a.date} ${a.time || ''}`));
  }, [appointments, item?.leadId, item?.apptId]);
  if (!item) return null;
  // tarefas guardam o lead na origem; agendamentos, no próprio item
  const leadId: string | undefined = item.leadId || (item.source as any).leadId || (item.source.type === 'lead' ? item.source.id : undefined);
  const Icon = iconFor(item);
  const d = fromLocalDateStr(item.date);
  const when = `${d ? `${WEEKDAYS_SHORT[d.getDay()].toLowerCase()}, ${d.getDate()} de ${MONTHS[d.getMonth()]} de ${d.getFullYear()}` : item.date}`;
  const time = item.allDay ? 'Dia todo' : `${item.startTime}${item.endTime ? ` – ${item.endTime}` : ''}`;
  const have = new Set((item.details || []).map(x => x.label));
  const rows = [
    { label: 'Data', value: when },
    { label: 'Horário', value: time },
    ...(venueName && !have.has('Negócio') ? [{ label: 'Negócio', value: venueName }] : []),
    ...(ownerNames.length && !have.has('Responsável') ? [{ label: 'Responsável', value: ownerNames.join(', ') }] : []),
    ...(item.statusLabel ? [{ label: 'Status', value: item.statusLabel }] : item.done ? [{ label: 'Status', value: 'Concluído' }] : []),
    // o lead aparece em destaque acima: não repete na lista
    ...(item.details || []).filter(x => !(leadId && onOpenLead && x.label === 'Lead')),
  ];
  const presence = !!onOpenLead && !!item.apptId && (item.kind === 'tasting' || item.kind === 'visit');
  const wide = (label: string) => label === 'Observações' || label === 'Descrição';

  const content = (
    <div>
      {(item.markKey || item.kind === 'party') && !item.inactive ? (
        <PartyBanner title={item.title} type={item.subtitle} date={item.date} auto={item.coverAuto} cover={item.cover} look={item.look} height={160} style={{ borderRadius: mobile ? '12px' : '14px 14px 0 0', marginBottom: mobile ? '12px' : 0 }} />
      ) : !mobile && (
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
        {leadId && onOpenLead && (
          <LeadHighlight leadId={leadId} fallbackName={String((item.details || []).find(x => x.label === 'Lead')?.value || '')} onOpen={() => { onClose(); onOpenLead(leadId); }} style={{ marginBottom: 12 }} />
        )}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '14px 16px', padding: '14px', borderRadius: '12px', background: 'var(--adm-bg-input)', border: '1px solid var(--adm-border)' }}>
          {rows.map(r => <div key={r.label} style={{ gridColumn: wide(r.label) ? '1 / -1' : 'auto' }}><Detail label={r.label} value={r.value} /></div>)}
        </div>
        {others.length > 0 && (
          <div style={{ marginTop: '14px' }}>
            <div style={{ fontSize: '0.66rem', fontWeight: 700, letterSpacing: '0.04em', textTransform: 'uppercase', color: 'var(--adm-text-muted)', marginBottom: '6px' }}>Outros agendamentos deste lead ({others.length})</div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', maxHeight: '170px', overflowY: 'auto' }}>
              {others.map((a: any) => {
                const d = fromLocalDateStr(a.date);
                const dText = d ? `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}` : a.date;
                const st = STATUS_TEXT[a.status] || a.status;
                const tone = a.status === 'cancelled' ? '#DC2626' : a.status === 'rescheduled' ? '#D97706' : a.status === 'no_show' ? '#7C3AED' : a.status === 'completed' ? '#16A34A' : 'var(--adm-text-title)';
                const kind = /visit/i.test(`${a.commitmentType || ''} ${a.category || ''}`) ? 'Visita' : 'Degustação';
                return (
                  <button key={a.id} type="button" onClick={() => onPickAppt?.(a.id)} style={{ display: 'flex', alignItems: 'center', gap: '10px', width: '100%', textAlign: 'left', padding: '8px 10px', borderRadius: '8px', border: '1px solid var(--adm-border)', background: 'transparent', cursor: onPickAppt ? 'pointer' : 'default', color: 'var(--adm-text-title)', fontFamily: 'inherit' }}>
                    <span style={{ fontSize: '0.8rem', fontWeight: 700, minWidth: '118px' }}>{dText}{a.time ? ` às ${String(a.time).slice(0, 5)}` : ''}</span>
                    <span style={{ fontSize: '0.76rem', color: 'var(--adm-text-muted)', flex: 1 }}>{kind}{a.responsibleName ? ` · ${a.responsibleName}` : ''}</span>
                    <span style={{ fontSize: '0.72rem', fontWeight: 800, color: tone }}>{st}</span>
                  </button>
                );
              })}
            </div>
          </div>
        )}
        {item.kind === 'deadline' && (
          <button type="button" onClick={() => void setMilestoneDone(item.id.slice(5), !item.done).then(() => toast.success(item.done ? 'Prazo reaberto.' : 'Prazo concluído.')).catch((e: any) => toast.error(e.message))}
            style={{ marginTop: '16px', width: '100%', minHeight: '44px', borderRadius: '10px', border: '1px solid var(--adm-border)', background: 'transparent', color: 'var(--adm-text-title)', fontWeight: 700, fontSize: '0.9rem', cursor: 'pointer' }}>{item.done ? 'Reabrir prazo' : 'Concluir prazo'}</button>
        )}
        {presence ? <AgendaPresenceActions item={item} onDone={onClose} /> : !(leadId && onOpenLead && item.source.type === 'lead') && (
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
