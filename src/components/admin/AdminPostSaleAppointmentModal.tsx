import React, { useState } from 'react';
import { X } from 'lucide-react';
import { useAdminState } from '../../context/AdminStateContext';
import { Select, DateField } from '../ui';
import { categoryForType } from '../../utils/commitmentAccess';

interface Props {
  /** Cliente do pos-venda (id do cliente) */
  clientId: string;
  clientName: string;
  venueId?: string;
  leadId?: string;
  onClose: () => void;
}

const field: React.CSSProperties = {
  width: '100%', boxSizing: 'border-box', padding: '8px 10px', borderRadius: '8px', border: '1px solid var(--adm-border)',
  background: 'var(--adm-bg-input)', color: 'var(--adm-text-title)', fontSize: '0.82rem',
};
const label: React.CSSProperties = { display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '0.72rem', fontWeight: 700, color: 'var(--adm-text-muted)' };
const FREE = '__free__';

/** Agendamento do pos-venda: entra na mesma agenda dos demais, com a equipe envolvida como participantes. */
export const AdminPostSaleAppointmentModal: React.FC<Props> = ({ clientId, clientName, venueId, leadId, onClose }) => {
  const { typesForVenue, collaborators, addAppointment, currentUser } = useAdminState();
  const types = typesForVenue(venueId).filter(t => t.area === 'pos_venda');
  const [typeKey, setTypeKey] = useState(types[0]?.key || FREE);
  const [title, setTitle] = useState('');
  const [date, setDate] = useState('');
  const [time, setTime] = useState('');
  const [people, setPeople] = useState<string[]>([]);
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const team = collaborators.filter(c => c.active !== false && !(c as any).isDev &&
    (!venueId || !c.venueIds?.length || c.venueIds.includes(venueId)));
  const chosenType = types.find(t => t.key === typeKey);

  const toggle = (id: string) => setPeople(p => p.includes(id) ? p.filter(x => x !== id) : [...p, id]);

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!date || !time) { setError('Informe a data e o horário.'); return; }
    const finalTitle = (title.trim() || chosenType?.label || 'Compromisso');
    setSaving(true);
    const first = team.find(c => c.id === people[0]);
    const created = await addAppointment({
      title: finalTitle,
      category: chosenType ? categoryForType(chosenType.key) : 'Compromisso',
      date, time,
      location: '',
      status: 'scheduled',
      notes: notes.trim() || undefined,
      debutanteId: clientId,
      leadId,
      venueId,
      targetType: 'client',
      participantIds: people,
      responsibleCollaboratorId: first?.id,
      responsibleName: first?.name,
      scheduledById: currentUser?.id,
      scheduledByName: currentUser?.name,
    } as any);
    setSaving(false);
    if (created) onClose(); else setError('Não foi possível salvar.');
  };

  return (
    <div style={{ position: 'fixed', inset: 0, zIndex: 100000, background: 'rgba(0,0,0,0.55)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '16px' }} onClick={onClose}>
      <form onSubmit={save} onClick={e => e.stopPropagation()} style={{ width: '100%', maxWidth: '400px', maxHeight: '90vh', overflowY: 'auto', background: 'var(--adm-bg-card)', border: '1px solid var(--adm-border)', borderRadius: '14px', padding: '18px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <strong style={{ color: 'var(--adm-text-title)', fontSize: '0.9rem' }}>Novo agendamento de {clientName}</strong>
          <button type="button" onClick={onClose} aria-label="Fechar" style={{ background: 'none', border: 'none', color: 'var(--adm-text-muted)', cursor: 'pointer' }}><X size={16} /></button>
        </div>
        <div style={label}>Tipo
          <Select value={typeKey} onChange={e => setTypeKey(e.target.value)} aria-label="Tipo">
            {types.map(t => <option key={t.key} value={t.key}>{t.label}</option>)}
            <option value={FREE}>Compromisso livre</option>
          </Select>
        </div>
        {typeKey === FREE && (
          <label style={label}>Título<input value={title} onChange={e => setTitle(e.target.value)} style={field} placeholder="Ex.: Reunião de alinhamento" /></label>
        )}
        <label style={label}>Data<DateField value={date} onChange={e => setDate(e.target.value)} /></label>
        <label style={label}>Horário<input type="time" value={time} onChange={e => setTime(e.target.value)} style={field} /></label>
        <div style={label}>Equipe envolvida
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
            {team.length === 0 && <span style={{ fontWeight: 500 }}>Nenhum colaborador na unidade.</span>}
            {team.map(c => {
              const on = people.includes(c.id);
              return (
                <button key={c.id} type="button" onClick={() => toggle(c.id)} style={{ padding: '5px 10px', borderRadius: '999px', fontSize: '0.74rem', fontWeight: 700, cursor: 'pointer', border: `1px solid ${on ? 'var(--adm-accent)' : 'var(--adm-border)'}`, background: on ? 'var(--adm-accent)' : 'transparent', color: on ? '#FFFFFF' : 'var(--adm-text-title)' }}>
                  {c.name}
                </button>
              );
            })}
          </div>
        </div>
        <label style={label}>Observações<textarea value={notes} onChange={e => setNotes(e.target.value)} rows={3} style={{ ...field, resize: 'vertical' }} /></label>
        {error && <span style={{ color: '#EF4444', fontSize: '0.74rem' }}>{error}</span>}
        <button type="submit" disabled={saving} style={{ padding: '9px', borderRadius: '8px', border: 'none', background: 'var(--adm-accent)', color: '#FFFFFF', fontWeight: 800, cursor: 'pointer', opacity: saving ? 0.7 : 1 }}>
          {saving ? 'Salvando...' : 'Agendar'}
        </button>
      </form>
    </div>
  );
};
