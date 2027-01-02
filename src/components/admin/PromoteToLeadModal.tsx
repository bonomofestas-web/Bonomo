import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { toast } from 'sonner';
import { X, AlertTriangle, Smartphone } from 'lucide-react';
import { Select, Checkbox, DateField } from '../ui';
import { useAdminState, type PartnerMessage } from '../../context/AdminStateContext';
import { contactService } from '../../services/contactService';
import { formatPhone } from '../../utils/phoneFormatter';
import { isPhoneMatch } from '../../services/leadService';
import { PARTNER_FUNNEL } from '../../utils/senderResolver';

export interface PromoteTarget { name: string; phone: string }

/** Transforma um colaborador ou fornecedor em lead, só à mão. O contato continua parceiro. */
export const PromoteToLeadModal: React.FC<{ target: PromoteTarget; onClose: () => void; onDone: (leadId: string) => void }> = ({ target, onClose, onDone }) => {
  const { currentUser, venues, funnels, sources, leads, createLead, updateLeadData, restoreLeadToFunnel, findPartnerHistory, carryPartnerHistory } = useAdminState();
  const [venueId, setVenueId] = useState(venues.length === 1 ? venues[0].id : '');
  const [funnelId, setFunnelId] = useState('');
  const [saving, setSaving] = useState(false);

  const venueFunnels = funnels.filter(f => f.venueId === venueId && !f.isPostSale && f.category !== 'Pós-Venda' && f.category !== 'pos_venda' && f.name !== PARTNER_FUNNEL);
  const numbers = sources.filter(s => s.type === 'whatsapp_api' && funnelId && s.funnelId === funnelId);

  // Conversa que a pessoa já teve neste negócio (hoje no card de parceiro): escolhe se leva, o período e os números
  const [history, setHistory] = useState<PartnerMessage[]>([]);
  const [carry, setCarry] = useState<boolean | null>(null);
  const [period, setPeriod] = useState('today');
  const [since, setSince] = useState('');
  const [picked, setPicked] = useState<string[]>([]);
  const partnerIds = leads.filter(l => {
    const f = funnels.find(x => x.id === l.funnelId);
    return f?.name === PARTNER_FUNNEL && f.venueId === venueId && isPhoneMatch(l.phone, target.phone);
  }).map(l => l.id).join(',');
  const isCommercial = (sourceId: string) => venueFunnels.some(f => f.id === sources.find(s => s.id === sourceId)?.funnelId);
  useEffect(() => {
    let alive = true;
    setHistory([]);
    setCarry(null);
    if (funnelId && partnerIds) {
      void findPartnerHistory(partnerIds.split(',')).then(list => {
        if (!alive) return;
        setHistory(list);
        // os números comerciais já vêm marcados; os do pós-venda, só se a pessoa marcar
        const ids = Array.from(new Set(list.map(m => m.sourceId)));
        const commercial = ids.filter(isCommercial);
        setPicked(commercial.length ? commercial : ids);
      });
    }
    return () => { alive = false; };
  }, [funnelId, partnerIds]); // eslint-disable-line react-hooks/exhaustive-deps

  const startOf = (daysAgo: number) => { const d = new Date(); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - daysAgo); return d.getTime(); };
  const from = period === 'all' ? 0 : period === 'date' ? (since ? new Date(`${since}T00:00:00`).getTime() : Infinity) : startOf(period === 'today' ? 0 : Number(period));
  const inPeriod = history.filter(m => new Date(m.at).getTime() >= from);
  const toCarry = inPeriod.filter(m => picked.includes(m.sourceId)).map(m => m.id);
  const numberIds = Array.from(new Set(history.map(m => m.sourceId)));
  const pending = history.length > 0 && (carry === null || (carry && !toCarry.length));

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
      if (carry && toCarry.length && !(await carryPartnerHistory(toCarry, leadId!))) toast.error('O lead foi criado, mas o histórico não veio.');
      toast.success(`${target.name} agora também é lead.`);
      onDone(leadId!);
    } catch (err: any) {
      toast.error(err?.message || 'Não foi possível transformar em lead.');
      setSaving(false);
    }
  };

  const label: React.CSSProperties = { display: 'block', fontSize: '0.72rem', fontWeight: 800, color: 'var(--adm-text-muted)', margin: '12px 0 4px' };

  const rowStyle: React.CSSProperties = { display: 'flex', alignItems: 'center', gap: 8, padding: '4px 0', cursor: 'pointer', fontSize: '0.8rem', color: 'var(--adm-text-title)' };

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

        {history.length > 0 && (
          <div style={{ marginTop: 14, padding: 12, borderRadius: 12, border: '1px solid var(--adm-border)' }}>
            <div style={{ fontSize: '0.8rem', fontWeight: 800, color: 'var(--adm-text-title)', marginBottom: 8, lineHeight: 1.5 }}>
              Já existe conversa desta pessoa neste negócio. Levar o histórico para o lead?
            </div>
            {([[true, 'Sim, levar a conversa para o lead'], [false, 'Não, começar do zero']] as Array<[boolean, string]>).map(([value, text]) => (
              <label key={text} onClick={e => { e.preventDefault(); setCarry(value); }} style={rowStyle}>
                <Checkbox checked={carry === value} /> {text}
              </label>
            ))}
            {carry && (<>
              <span style={label}>Levar as mensagens de</span>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <Select value={period} onChange={e => setPeriod(e.target.value)}>
                  <option value="today">Hoje</option>
                  <option value="6">Últimos 7 dias</option>
                  <option value="29">Últimos 30 dias</option>
                  <option value="date">A partir de uma data</option>
                  <option value="all">Toda a conversa</option>
                </Select>
                {period === 'date' && <DateField value={since} onChange={e => setSince(e.target.value)} placeholder="Escolher data" />}
              </div>
              <span style={label}>Números</span>
              {numberIds.map(id => (
                <label key={id} onClick={e => { e.preventDefault(); setPicked(prev => prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]); }} style={rowStyle}>
                  <Checkbox checked={picked.includes(id)} /> {sources.find(s => s.id === id)?.name || 'Número não identificado'}
                  <span style={{ color: 'var(--adm-text-muted)' }}>({isCommercial(id) ? 'comercial' : 'pós-venda'}, {inPeriod.filter(m => m.sourceId === id).length})</span>
                </label>
              ))}
              <div style={{ marginTop: 8, fontSize: '0.76rem', fontWeight: 700, color: toCarry.length ? 'var(--adm-text-title)' : '#EF4444' }}>
                {toCarry.length ? `${toCarry.length} ${toCarry.length === 1 ? 'mensagem vai' : 'mensagens vão'} para o lead.` : 'Nenhuma mensagem nesse período e número.'}
              </div>
            </>)}
          </div>
        )}

        <div style={{ display: 'flex', gap: 8, marginTop: 18 }}>
          <button type="button" onClick={onClose} style={{ flex: 1, height: 40, borderRadius: 10, border: '1px solid var(--adm-border)', background: 'transparent', color: 'var(--adm-text-title)', fontWeight: 700, cursor: 'pointer' }}>Cancelar</button>
          <button type="button" disabled={!funnelId || saving || pending} onClick={() => void confirm()} style={{ flex: 1, height: 40, borderRadius: 10, border: 'none', background: 'var(--adm-accent)', color: '#fff', fontWeight: 800, cursor: funnelId && !saving && !pending ? 'pointer' : 'not-allowed', opacity: funnelId && !saving && !pending ? 1 : 0.55 }}>
            {saving ? 'Salvando...' : 'Transformar em lead'}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
};
