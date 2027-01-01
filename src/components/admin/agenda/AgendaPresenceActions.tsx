// Ações de presença no pop-up da Agenda: confirmar, compareceu, não compareceu, cancelar, remarcar, editar.
// Quem pode: SDR/closer/responsável vinculado, gerência comercial, diretoria e Master (o banco confere de novo).
import React, { useState } from 'react';
import { toast } from 'sonner';
import { useAdminState } from '../../../context/AdminStateContext';
import { appointmentService } from '../../../services/appointmentService';
import { canManageCommercial } from '../../../utils/accessPermissions';
import { isPresenceTooEarly, PRESENCE_TOO_EARLY_MESSAGE } from '../../../utils/commitmentAccess';
import { DateField } from '../../ui';
import { AdminEditCommitmentModal } from '../AdminEditCommitmentModal';
import type { AgendaItem } from './agendaTypes';

/** Sem `onOpenLead`, quem chama já mostra o botão do lead. */
interface Props { item: AgendaItem; onDone: () => void; onOpenLead?: (leadId: string) => void }

const btn = (tone: 'ok' | 'warn' | 'bad' | 'neutral'): React.CSSProperties => {
  const c = { ok: '#16A34A', warn: '#D97706', bad: '#DC2626', neutral: 'var(--adm-text-title)' }[tone];
  return { minHeight: '38px', padding: '0 12px', borderRadius: '9px', border: `1px solid ${c}`, background: 'transparent', color: c, fontWeight: 700, fontSize: '0.8rem', cursor: 'pointer' };
};
const input: React.CSSProperties = { width: '100%', boxSizing: 'border-box', padding: '8px 10px', borderRadius: '8px', border: '1px solid var(--adm-border)', background: 'var(--adm-bg-input)', color: 'var(--adm-text-title)', fontSize: '0.82rem' };

export const AgendaPresenceActions: React.FC<Props> = ({ item, onDone, onOpenLead }) => {
  const { currentUser, leads, updateAppointment, scheduleCommercialCommitment } = useAdminState() as any;
  const [mode, setMode] = useState<'' | 'cancel' | 'resched'>('');
  const [reason, setReason] = useState('');
  const [date, setDate] = useState(item.date);
  const [time, setTime] = useState(item.startTime || '');
  const [busy, setBusy] = useState(false);
  const [edit, setEdit] = useState(false);

  const isSlot = item.kind === 'tasting' || item.kind === 'visit';
  if (!isSlot || !item.apptId) return item.leadId && onOpenLead ? <OpenLead onClick={() => onOpenLead(item.leadId!)} /> : null;
  const lead = item.leadId ? (leads || []).find((l: any) => l.id === item.leadId) : undefined;
  const allowed = canManageCommercial(currentUser) || (!!currentUser?.id && [...(item.actors || []), lead?.sdrId, lead?.closerId].includes(currentUser.id));
  const closed = ['completed', 'cancelled', 'no_show', 'rescheduled'].includes(item.apptStatus || '');

  const run = async (status: 'confirmed' | 'completed' | 'no_show' | 'cancelled', why?: string) => {
    if ((status === 'completed' || status === 'no_show') && isPresenceTooEarly(item.date, item.startTime)) { toast.error(PRESENCE_TOO_EARLY_MESSAGE); return; }
    setBusy(true);
    const r = await appointmentService.setStatus(item.apptId!, status, why);
    setBusy(false);
    if (!r.ok) { toast.error(r.error || 'Não foi possível alterar'); return; }
    void updateAppointment(item.apptId!, { status } as any);
    toast.success('Status atualizado');
    onDone();
  };
  const reschedule = async () => {
    if (!date) return;
    setBusy(true);
    let ok = false;
    if (lead) {
      const c = item.kind === 'tasting' ? lead.tastingCommitment : lead.visitCommitment;
      // remarcação guarda o horário antigo (é o que o dashboard usa para contar remarcadas)
      ok = await scheduleCommercialCommitment(lead.id, item.kind, {
        date, time, pax: c?.pax || 2, durationMinutes: c?.durationMinutes, notes: c?.notes,
        responsibleCollaboratorId: c?.responsibleCollaboratorId, responsibleName: c?.responsibleName,
        venueId: lead.venueId, isReschedule: true, previousDate: item.date, previousTime: item.startTime,
      });
    } else ok = await updateAppointment(item.apptId!, { date, time } as any);
    setBusy(false);
    if (!ok) { toast.error('Não foi possível remarcar'); return; }
    toast.success('Remarcado');
    onDone();
  };

  return (
    <div style={{ marginTop: '14px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
      {allowed && !closed && !mode && (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
          {item.apptStatus !== 'confirmed' && <button type="button" disabled={busy} style={btn('neutral')} onClick={() => run('confirmed')}>Confirmou que vem</button>}
          <button type="button" disabled={busy} style={btn('ok')} onClick={() => run('completed')}>Compareceu</button>
          <button type="button" disabled={busy} style={btn('warn')} onClick={() => run('no_show')}>Não compareceu</button>
          <button type="button" disabled={busy} style={btn('neutral')} onClick={() => setMode('resched')}>Remarcar</button>
          <button type="button" disabled={busy} style={btn('bad')} onClick={() => setMode('cancel')}>Cancelar</button>
          {lead && <button type="button" style={btn('neutral')} onClick={() => setEdit(true)}>Editar</button>}
        </div>
      )}
      {allowed && closed && <div style={{ fontSize: '0.78rem', color: 'var(--adm-text-muted)' }}>Este agendamento já foi encerrado.</div>}
      {mode === 'cancel' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
          <input style={input} placeholder="Motivo do cancelamento" value={reason} onChange={e => setReason(e.target.value)} />
          <div style={{ display: 'flex', gap: '8px' }}>
            <button type="button" disabled={busy || !reason.trim()} style={btn('bad')} onClick={() => run('cancelled', reason.trim())}>Confirmar cancelamento</button>
            <button type="button" style={btn('neutral')} onClick={() => setMode('')}>Voltar</button>
          </div>
        </div>
      )}
      {mode === 'resched' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 120px', gap: '8px' }}>
            <DateField value={date} onChange={(e: any) => setDate(e.target?.value ?? e)} />
            <input type="time" style={input} value={time} onChange={e => setTime(e.target.value)} />
          </div>
          <div style={{ display: 'flex', gap: '8px' }}>
            <button type="button" disabled={busy || !date} style={btn('ok')} onClick={reschedule}>Salvar nova data</button>
            <button type="button" style={btn('neutral')} onClick={() => setMode('')}>Voltar</button>
          </div>
        </div>
      )}
      {item.leadId && onOpenLead && <OpenLead onClick={() => onOpenLead(item.leadId!)} />}
      {edit && lead && <AdminEditCommitmentModal lead={lead} type={item.kind as 'visit' | 'tasting'} onClose={() => { setEdit(false); onDone(); }} />}
    </div>
  );
};

const OpenLead: React.FC<{ onClick: () => void }> = ({ onClick }) => (
  <button type="button" onClick={onClick} style={{ minHeight: '44px', borderRadius: '10px', border: 'none', background: 'var(--adm-accent)', color: '#fff', fontWeight: 700, fontSize: '0.9rem', cursor: 'pointer' }}>Abrir lead</button>
);
