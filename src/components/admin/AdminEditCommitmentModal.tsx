import React, { useState } from 'react';
import { X } from 'lucide-react';
import { useAdminState } from '../../context/AdminStateContext';
import type { Lead } from '../../types/admin';
import { Select, DateField } from '../ui';
import { canManageCommercial, canDeleteAppointment } from '../../utils/accessPermissions';
import { getCommitment, isPresenceTooEarly, PRESENCE_TOO_EARLY_MESSAGE } from '../../utils/commitmentAccess';
import { agendaAvailabilityService } from '../../services/agendaAvailabilityService';

interface Props {
  lead: Lead;
  type: string;
  onClose: () => void;
}

const field: React.CSSProperties = {
  width: '100%', boxSizing: 'border-box', padding: '8px 10px', borderRadius: '8px', border: '1px solid var(--adm-border)',
  background: 'var(--adm-bg-input)', color: 'var(--adm-text-title)', fontSize: '0.82rem',
};
const label: React.CSSProperties = { display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '0.72rem', fontWeight: 700, color: 'var(--adm-text-muted)' };

/** Corrige um agendamento ja marcado (a data muda por "Remarcar", que guarda o historico). */
export const AdminEditCommitmentModal: React.FC<Props> = ({ lead, type, onClose }) => {
  const { appointmentTypeLabel, collaborators, updateCommercialCommitment, currentUser, appointments, venueAgendaConfigs, venueEvents } = useAdminState();
  const current = getCommitment(lead, type);
  const [time, setTime] = useState(current?.time || '');
  const [pax, setPax] = useState(String(current?.pax || 2));
  const [responsibleId, setResponsibleId] = useState(current?.responsibleCollaboratorId || '');
  const [date, setDate] = useState(current?.date || '');
  const [status, setStatus] = useState<string>(current?.status || 'scheduled');
  const [notes, setNotes] = useState(current?.notes || '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  if (!current) return null;

  // fora da gestão do comercial, só horários da grade com vaga (o atual continua valendo)
  const config = venueAgendaConfigs.find(c => c.venueId === lead.venueId);
  const avail = lead.venueId
    ? agendaAvailabilityService.getAvailableSlots(current.date, type, lead.venueId, appointments.filter(a => a.leadId !== lead.id), config, venueEvents)
    : null;
  const canAdjustAll = current.status === 'scheduled' || canManageCommercial(currentUser);
  const canPickSpecialist = canDeleteAppointment(currentUser);
  const anyTime = canManageCommercial(currentUser) || !avail || Boolean(avail.isFreeMode);
  const slotTimes = Array.from(new Set([current.time, ...(avail?.slots.filter(s => s.isAvailable).map(s => s.time) || [])].filter(Boolean))).sort();

  // so a equipe com acesso a unidade do lead (a lista ja vem escopada pelo Master)
  const team = collaborators.filter(c => c.active !== false && !(c as any).isDev &&
    (c.id === responsibleId || !lead.venueId || !c.venueIds?.length || c.venueIds.includes(lead.venueId)));

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!time || !(Number(pax) > 0)) { setError('Informe o horário e o número de pessoas.'); return; }
    if (canAdjustAll && (status === 'completed' || status === 'no_show') && status !== current.status && isPresenceTooEarly(date || current.date, time)) { setError(PRESENCE_TOO_EARLY_MESSAGE); return; }
    setSaving(true);
    const chosen = team.find(c => c.id === responsibleId);
    const ok = await updateCommercialCommitment(lead.id, type, {
      time, pax: Number(pax), ...(canAdjustAll ? { date: date || current.date, status: status as any } : {}), notes: notes.trim() || undefined,
      ...(canPickSpecialist ? { responsibleCollaboratorId: responsibleId || undefined, responsibleName: chosen?.name || current.responsibleName } : {}),
    });
    setSaving(false);
    if (ok) onClose(); else setError('Não foi possível salvar.');
  };

  return (
    <div style={{ position: 'fixed', inset: 0, zIndex: 100000, background: 'rgba(0,0,0,0.55)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '16px' }} onClick={onClose}>
      <form onSubmit={save} onClick={e => e.stopPropagation()} style={{ width: '100%', maxWidth: '380px', maxHeight: '90vh', overflowY: 'auto', background: 'var(--adm-bg-card)', border: '1px solid var(--adm-border)', borderRadius: '12px', padding: '16px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <strong style={{ color: 'var(--adm-text-title)', fontSize: '0.9rem' }}>
            Editar {type === 'visit' ? 'visita' : type === 'tasting' ? 'degustação' : appointmentTypeLabel(type, lead.venueId).toLowerCase()} de {new Date(current.date + 'T12:00:00').toLocaleDateString('pt-BR')}
          </strong>
          <button type="button" onClick={onClose} aria-label="Fechar" style={{ background: 'none', border: 'none', color: 'var(--adm-text-muted)', cursor: 'pointer' }}><X size={16} /></button>
        </div>
        {canAdjustAll && (
          <>
            <label style={label}>Data<DateField value={date} onChange={e => setDate(e.target.value)} /></label>
            <div style={label}>Status
              <Select value={status} onChange={e => setStatus(e.target.value)} aria-label="Status">
                <option value="scheduled">Agendada</option>
                <option value="completed">Realizada</option>
                <option value="no_show">Não compareceu</option>
                <option value="cancelled">Cancelada</option>
              </Select>
            </div>
          </>
        )}
        {anyTime ? (
          <label style={label}>Horário<input type="time" value={time} onChange={e => setTime(e.target.value)} style={field} /></label>
        ) : (
          <div style={label}>Horário
            <Select value={time} onChange={e => setTime(e.target.value)} aria-label="Horário">
              {slotTimes.map(t => <option key={t} value={t}>{t}</option>)}
            </Select>
          </div>
        )}
        <label style={label}>Número de pessoas<input type="number" min={1} value={pax} onChange={e => setPax(e.target.value)} style={field} /></label>
        {canPickSpecialist ? (
          <div style={label}>Especialista
            <Select value={responsibleId} onChange={e => setResponsibleId(e.target.value)} placeholder="A definir">
              {team.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
            </Select>
          </div>
        ) : (
          <div style={label}>Especialista
            <span style={{ ...field, opacity: 0.7 }} title="Só gerente geral ou diretoria troca o especialista">{current.responsibleName || 'A definir'}</span>
          </div>
        )}
        <label style={label}>Observações<textarea value={notes} onChange={e => setNotes(e.target.value)} rows={3} style={{ ...field, resize: 'vertical' }} /></label>
        {error && <span style={{ color: '#EF4444', fontSize: '0.74rem' }}>{error}</span>}
        <button type="submit" disabled={saving} style={{ padding: '9px', borderRadius: '8px', border: 'none', background: 'var(--adm-accent)', color: '#FFFFFF', fontWeight: 800, cursor: 'pointer', opacity: saving ? 0.6 : 1 }}>
          {saving ? 'Salvando...' : 'Salvar'}
        </button>
      </form>
    </div>
  );
};
