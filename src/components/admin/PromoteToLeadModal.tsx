import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import { toast } from 'sonner';
import { X, AlertTriangle, Smartphone } from 'lucide-react';
import { Select } from '../ui';
import { useAdminState } from '../../context/AdminStateContext';
import { contactService } from '../../services/contactService';
import { formatPhone } from '../../utils/phoneFormatter';
import { isPhoneMatch } from '../../services/leadService';
import { PARTNER_FUNNEL } from '../../utils/senderResolver';

export interface PromoteTarget { name: string; phone: string }

/** Transforma um colaborador ou fornecedor em lead, só à mão. O contato continua parceiro. */
export const PromoteToLeadModal: React.FC<{ target: PromoteTarget; onClose: () => void; onDone: (leadId: string) => void }> = ({ target, onClose, onDone }) => {
  const { currentUser, venues, funnels, sources, leads, createLead, updateLeadData, restoreLeadToFunnel } = useAdminState();
  const [venueId, setVenueId] = useState(venues.length === 1 ? venues[0].id : '');
  const [funnelId, setFunnelId] = useState('');
  const [saving, setSaving] = useState(false);

  const venueFunnels = funnels.filter(f => f.venueId === venueId && !f.isPostSale && f.category !== 'Pós-Venda' && f.category !== 'pos_venda' && f.name !== PARTNER_FUNNEL);
  const numbers = sources.filter(s => s.type === 'whatsapp_api' && funnelId && s.funnelId === funnelId);

  const confirm = async () => {
    const masterId = currentUser?.masterId || currentUser?.id || '';
    if (!venueId || !funnelId || !masterId) return;
    setSaving(true);
    try {
      const mark = { partnerPromoted: true, promotedFunnelId: funnelId };
      const existing = leads.find(l => l.funnelId === funnelId && isPhoneMatch(l.phone, target.phone));
      let leadId = existing?.id;
      if (existing?.isRemovedFromFunnel) await restoreLeadToFunnel(existing.id);
      if (existing) updateLeadData(existing.id, { customFieldValues: { ...(existing.customFieldValues || {}), ...mark } });
      else leadId = await createLead({
        name: target.name, phone: target.phone.replace(/\D/g, ''), venueId, funnelId,
        source: 'cadastro_interno', sourceName: 'Parceiro transformado em lead', customFieldValues: mark,
      });
      await contactService.markPromotedLead(masterId, target.phone);
      toast.success(`${target.name} agora também é lead.`);
      onDone(leadId!);
    } catch (err: any) {
      toast.error(err?.message || 'Não foi possível transformar em lead.');
      setSaving(false);
    }
  };

  const label: React.CSSProperties = { display: 'block', fontSize: '0.72rem', fontWeight: 800, color: 'var(--adm-text-muted)', margin: '12px 0 4px' };

  return createPortal(
    <div role="dialog" aria-modal="true" onClick={onClose}
      style={{ position: 'fixed', inset: 0, zIndex: 100400, background: 'rgba(2, 6, 23, 0.55)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }}>
      <div onClick={e => e.stopPropagation()} style={{ width: 'min(460px, 100%)', maxHeight: '90vh', overflowY: 'auto', background: 'var(--adm-bg-card)', border: '1px solid var(--adm-border)', borderRadius: 16, padding: 20, boxShadow: '0 24px 60px rgba(0,0,0,0.4)' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <div style={{ flex: 1, fontSize: '1rem', fontWeight: 800, color: 'var(--adm-text-title)' }}>Transformar {target.name} em lead</div>
          <button type="button" onClick={onClose} aria-label="Fechar" style={{ background: 'none', border: 'none', color: 'var(--adm-text-muted)', cursor: 'pointer' }}><X size={18} /></button>
        </div>

        <span style={label}>Negócio</span>
        <Select value={venueId} onChange={e => { setVenueId(e.target.value); setFunnelId(''); }}>
          <option value="">Escolha o negócio</option>
          {venues.map(v => <option key={v.id} value={v.id}>{v.name}</option>)}
        </Select>

        <span style={label}>Funil</span>
        <Select value={funnelId} onChange={e => setFunnelId(e.target.value)} disabled={!venueId}>
          <option value="">{venueId ? 'Escolha o funil' : 'Escolha o negócio primeiro'}</option>
          {venueFunnels.map(f => <option key={f.id} value={f.id}>{f.name}</option>)}
        </Select>

        {funnelId && (
          <div style={{ marginTop: 14, padding: 12, borderRadius: 12, border: '1px solid rgba(245, 158, 11, 0.45)', background: 'rgba(245, 158, 11, 0.08)' }}>
            <div style={{ fontSize: '0.74rem', fontWeight: 800, color: 'var(--adm-text-title)', marginBottom: 6 }}>Números deste funil</div>
            {numbers.length === 0 && <div style={{ fontSize: '0.76rem', color: 'var(--adm-text-muted)' }}>Este funil não tem número de origem.</div>}
            {numbers.map(s => (
              <div key={s.id} style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: '0.8rem', color: 'var(--adm-text-title)', padding: '2px 0' }}>
                <Smartphone size={13} /> {s.name} <span style={{ color: 'var(--adm-text-muted)' }}>{formatPhone((s.configuration as any)?.connectedPhone) || ''}</span>
              </div>
            ))}
            <div style={{ display: 'flex', gap: 8, marginTop: 10, fontSize: '0.76rem', lineHeight: 1.5, color: 'var(--adm-text-title)' }}>
              <AlertTriangle size={15} color="#F59E0B" style={{ flexShrink: 0, marginTop: 2 }} />
              <span>A partir de agora, mensagens desta pessoa para estes números não aparecem mais em Parceiros. Oriente o seu parceiro: estes canais são apenas para fins comerciais.</span>
            </div>
          </div>
        )}

        <div style={{ display: 'flex', gap: 8, marginTop: 18 }}>
          <button type="button" onClick={onClose} style={{ flex: 1, height: 40, borderRadius: 10, border: '1px solid var(--adm-border)', background: 'transparent', color: 'var(--adm-text-title)', fontWeight: 700, cursor: 'pointer' }}>Cancelar</button>
          <button type="button" disabled={!funnelId || saving} onClick={() => void confirm()} style={{ flex: 1, height: 40, borderRadius: 10, border: 'none', background: 'var(--adm-accent)', color: '#fff', fontWeight: 800, cursor: funnelId && !saving ? 'pointer' : 'not-allowed', opacity: funnelId && !saving ? 1 : 0.55 }}>
            {saving ? 'Salvando...' : 'Transformar em lead'}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
};
