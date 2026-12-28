import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import { toast } from 'sonner';
import { Switch } from '../../ui';
import { supabase } from '../../../lib/supabase';
import { announceAgendaChange, type AgendaSections, type SectionKey } from './agendaSections';

const ROWS: Array<{ key: SectionKey; hint: string }> = [
  { key: 'events', hint: 'As datas dos eventos vendidos (bloqueiam o dia como hoje).' },
  { key: 'deadlines', hint: 'Datas dos campos do contrato marcados "mostrar na agenda": entrega, execução...' },
  { key: 'closings', hint: 'O dia em que cada contrato foi fechado.' },
];

/** Nome e presença das seções da agenda de um negócio. Visita, degustação e outros tipos se editam em Disponibilidade. */
export const AgendaSectionsModal: React.FC<{ venueId: string; venueName: string; value: AgendaSections; onClose: () => void }> = ({ venueId, venueName, value, onClose }) => {
  const [form, setForm] = useState<AgendaSections>(value);
  const [saving, setSaving] = useState(false);
  const set = (key: SectionKey, p: Partial<AgendaSections[SectionKey]>) => setForm(f => ({ ...f, [key]: { ...f[key], ...p } }));
  const save = async () => {
    if (ROWS.some(r => form[r.key].on && !form[r.key].label.trim())) { toast.error('Dê um nome às seções ligadas.'); return; }
    setSaving(true);
    const { error } = await supabase.rpc('venue_set_agenda_sections', { p_venue: venueId, p_sections: form });
    setSaving(false);
    if (error) { toast.error(error.message || 'Não foi possível salvar.'); return; }
    announceAgendaChange();
    toast.success('Seções da agenda salvas.');
    onClose();
  };
  const input: React.CSSProperties = { flex: 1, minWidth: 0, background: 'var(--adm-bg-input)', border: '1px solid var(--adm-border)', borderRadius: 8, color: 'var(--adm-text-title)', padding: '7px 10px', fontSize: '0.82rem' };
  return createPortal(
    <div onClick={onClose} style={{ position: 'fixed', inset: 0, zIndex: 4000, background: 'rgba(2,6,23,0.6)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 12 }}>
      <div role="dialog" aria-modal="true" onClick={e => e.stopPropagation()} style={{ width: '100%', maxWidth: 460, background: 'var(--adm-bg-card)', border: '1px solid var(--adm-border)', borderRadius: 16, padding: 18, display: 'flex', flexDirection: 'column', gap: 14 }}>
        <div>
          <div style={{ fontSize: '1rem', fontWeight: 800, color: 'var(--adm-text-title)' }}>Seções da agenda</div>
          <div style={{ fontSize: '0.76rem', color: 'var(--adm-text-muted)' }}>{venueName}. Visita, degustação e outros tipos se criam, renomeiam e removem em Configurar agenda.</div>
        </div>
        {ROWS.map(r => (
          <div key={r.key} style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <Switch size="sm" checked={form[r.key].on} onChange={() => set(r.key, { on: !form[r.key].on })} />
              <input style={input} value={form[r.key].label} disabled={!form[r.key].on} maxLength={30} onChange={e => set(r.key, { label: e.target.value })} />
            </div>
            <span style={{ fontSize: '0.72rem', color: 'var(--adm-text-muted)' }}>{r.hint}</span>
          </div>
        ))}
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
          <button type="button" onClick={onClose} style={{ ...input, flex: 'none', cursor: 'pointer', fontWeight: 700 }}>Cancelar</button>
          <button type="button" disabled={saving} onClick={() => void save()} style={{ border: 'none', borderRadius: 8, background: 'var(--adm-accent)', color: '#fff', fontWeight: 800, fontSize: '0.82rem', padding: '8px 18px', cursor: 'pointer' }}>{saving ? 'Salvando...' : 'Salvar'}</button>
        </div>
      </div>
    </div>,
    document.body,
  );
};
