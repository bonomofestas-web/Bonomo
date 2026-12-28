// Clicou num agendamento de lead na Agenda: abre o comprovante, com as ações de presença e o botão do lead embaixo.
import React from 'react';
import { CalendarDays } from 'lucide-react';
import { useAdminState } from '../../../context/AdminStateContext';
import { scheduledByNameOf } from '../../../utils/leadUtils';
import { typeKeyOfCategory } from '../../../utils/commitmentAccess';
import { AdminAppointmentReceiptModal } from '../AdminAppointmentReceiptModal';
import { AgendaPresenceActions } from './AgendaPresenceActions';
import { LeadHighlight } from '../LeadHighlight';
import type { AgendaItem } from './agendaTypes';

/** Só agendamento de pé e com lead tem comprovante; cancelado, remarcado e falta continuam no detalhe simples. */
export const hasReceipt = (item: AgendaItem, leads: { id: string }[]) =>
  !item.inactive && (item.kind === 'tasting' || item.kind === 'visit' || item.kind === 'appointment') && !!item.leadId && leads.some(l => l.id === item.leadId);

interface Props { item: AgendaItem; onClose: () => void; onOpenLead: (leadId: string) => void; onOpenSchedule: () => void }

export const AgendaReceipt: React.FC<Props> = ({ item, onClose, onOpenLead, onOpenSchedule }) => {
  const { leads, appointments, venues, collaborators } = useAdminState() as any;
  const lead = (leads || []).find((l: any) => l.id === item.leadId);
  if (!lead) return null;
  const appt = (appointments || []).find((a: any) => a.id === item.apptId);
  const type: string = item.kind === 'appointment' ? typeKeyOfCategory(appt?.category, appt?.title) : item.kind;
  const commitment = type === 'visit' ? lead.visitCommitment : type === 'tasting' ? lead.tastingCommitment : lead.extraCommitments?.[type];
  const c = commitment && (!item.apptId || !commitment.appointmentId || commitment.appointmentId === item.apptId) ? commitment : undefined;
  const venue = (venues || []).find((v: any) => v.id === (item.venueId || lead.venueId));
  const closerId = appt?.responsibleCollaboratorId || c?.responsibleCollaboratorId || item.ownerIds[0];
  const closer = (collaborators || []).find((x: any) => x.id === closerId);
  const createdAt = c?.createdAt || appt?.createdAt;
  const openLead = () => { onClose(); onOpenLead(lead.id); };
  const openSchedule = () => {
    try { sessionStorage.setItem('f5_focus_appointment', JSON.stringify({ id: item.apptId, leadId: lead.id, date: item.date, time: item.startTime })); } catch { /* sem armazenamento: abre a tela sem destacar */ }
    onClose();
    onOpenSchedule();
    // já na tela de Agendamentos: ela só precisa do aviso
    window.dispatchEvent(new Event('f5:focus-appointment'));
  };
  const button: React.CSSProperties = { width: '100%', minHeight: 44, borderRadius: 10, fontWeight: 800, fontSize: '0.9rem', cursor: 'pointer', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 6, fontFamily: 'inherit' };

  return (
    <AdminAppointmentReceiptModal
      receipt={{
        id: c?.id || item.apptId,
        leadId: lead.id,
        type,
        code: `#AG${type === 'visit' ? 'V' : type === 'tasting' ? 'D' : 'X'}-${String(c?.id || item.apptId || lead.id).slice(0, 5).toUpperCase()}`,
        leadName: lead.name,
        leadPhone: lead.phone,
        leadEmail: lead.email,
        venueId: venue?.id,
        venueName: venue?.name || item.venueName || 'Negócio',
        venueAddress: venue?.address || '',
        venueLogoUrl: venue?.logoUrl,
        dateStr: item.date,
        timeStr: item.startTime || '',
        pax: appt?.pax ?? c?.pax ?? 0,
        closerId,
        responsibleCollaboratorId: closerId,
        closerName: closer?.name || appt?.responsibleName || c?.responsibleName || 'Equipe',
        closerRoleTitle: closer?.customJobTitle || closer?.roleTitle,
        closerPhotoUrl: closer?.avatarUrl,
        createdByName: scheduledByNameOf(appointments as any, collaborators as any, lead.id, item.date, item.startTime, item.apptId),
        createdAtStr: createdAt ? new Date(createdAt).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) : undefined,
      }}
      onClose={onClose}
      buttonsOnly
      footer={(
        <div style={{ paddingTop: 14, display: 'flex', flexDirection: 'column', gap: 8 }}>
          {item.leadId && <LeadHighlight leadId={item.leadId} onOpen={openLead} />}
          <button type="button" onClick={openSchedule} style={{ ...button, border: '1px solid var(--adm-border)', background: 'transparent', color: 'var(--adm-text-title)' }}><CalendarDays size={16} />Ver em Agendamentos</button>
          <AgendaPresenceActions item={item} onDone={onClose} />
        </div>
      )}
    />
  );
};
