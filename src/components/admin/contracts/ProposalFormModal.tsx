// Proposta comercial: um pré-contrato. Só o valor e a validade são obrigatórios; nome e telefone são os do lead.
import React, { useEffect, useMemo, useState } from 'react';
import { ChevronDown, ChevronRight, FileText, Loader2, Paperclip, Save, X } from 'lucide-react';
import { toast } from 'sonner';
import { useAdminState } from '../../../context/AdminStateContext';
import { proposalService } from '../../../services/proposalService';
import { cloudflareR2Service } from '../../../lib/cloudflareR2';
import { supabase } from '../../../lib/supabase';
import { Checkbox, DateField, Select } from '../../ui';
import { PaymentPlanEditor, type CardTerminalOption } from '../finance/PaymentPlanEditor';
import { collaboratorsOfVenues } from '../../../utils/accessPermissions';
import { maskPhoneInput } from '../../../utils/phoneFormatter';
import { eventTypeKey } from '../../../utils/roleLabels';
import { eventTypeOf, useContractForm } from '../../../utils/contractForm';
import { EMPTY_PLAN, parsePlan, type PaymentPlan } from '../../../utils/paymentPlan';
import type { EventShift, Proposal } from '../../../types/admin';
import { CatalogField, catalogValue } from '../catalog/CatalogField';

interface Props {
  masterId: string;
  proposal?: Proposal | null;
  /** Gerar nova proposta a partir de uma vencida: copia os dados e a antiga fica no histórico */
  renewFrom?: Proposal | null;
  leadRef?: { leadId?: string | null; contactId?: string | null; name?: string; phone?: string; venueId?: string | null };
  onClose: () => void;
  onSavedProposal?: (proposal: Proposal) => void;
}

const money = (n?: number) => (n && n > 0 ? n.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : '');
const parseMoney = (v: string) => Number(v.replace(/[^\d,]/g, '').replace(',', '.')) || 0;
const plusDays = (n: number) => { const d = new Date(); d.setDate(d.getDate() + n); return d.toLocaleDateString('en-CA'); };
const shiftOf = (time: string): EventShift => (!time ? 'noite' : time < '12:00' ? 'manha' : time < '18:00' ? 'tarde' : 'noite');

const labelStyle: React.CSSProperties = { display: 'block', fontSize: '0.7rem', fontWeight: 800, color: 'var(--adm-text-muted)', textTransform: 'uppercase', letterSpacing: '0.4px', marginBottom: 5 };
const inputStyle: React.CSSProperties = { width: '100%', boxSizing: 'border-box', padding: '9px 11px', borderRadius: 8, border: '1px solid var(--adm-border, #CBD5E1)', background: 'var(--adm-bg-input, #fff)', color: 'var(--adm-text-title)', fontSize: '0.84rem', outline: 'none' };
const grid: React.CSSProperties = { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 12 };
const linkButton: React.CSSProperties = { display: 'inline-flex', alignItems: 'center', gap: 6, padding: 0, border: 'none', background: 'none', cursor: 'pointer', fontSize: '0.8rem', fontWeight: 800, color: 'var(--adm-text-title)' };

const Field: React.FC<{ label: string; required?: boolean; error?: string; children: React.ReactNode }> = ({ label, required, error, children }) => (
  <div style={{ minWidth: 0 }}>
    <label style={labelStyle}>{label}{required && <span style={{ color: '#EF4444' }}> *</span>}</label>
    {children}
    {error && <div style={{ fontSize: '0.7rem', color: '#DC2626', marginTop: 4, fontWeight: 600 }}>{error}</div>}
  </div>
);

export const ProposalFormModal: React.FC<Props> = ({ masterId, proposal, renewFrom, leadRef, onClose, onSavedProposal }) => {
  const { venues, collaborators, currentUser, addTask, leads } = useAdminState();
  const source = proposal ?? renewFrom ?? null;
  const lead = (leads || []).find(l => l.id === (leadRef?.leadId || source?.leadId)) as any;
  const snap = (source?.clientSnapshot || {}) as Record<string, any>;
  const fromLead = Boolean(leadRef?.leadId || source?.leadId);
  const form = useContractForm();

  const allowedVenues = useMemo(() => {
    const real = venues.filter(v => v.id && v.id !== 'all');
    if (!currentUser || currentUser.role === 'master' || !currentUser.venueIds?.length) return real;
    return real.filter(v => currentUser.venueIds!.includes(v.id));
  }, [venues, currentUser]);
  const people = useMemo(() => {
    const active = collaborators.filter(c => c.active !== false);
    const commercial = active.filter(c => (c.sectors || []).includes('comercial') || (c.jobRoles || []).some(j => j.startsWith('comercial:')));
    return (commercial.length ? commercial : active).sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
  }, [collaborators]);

  const leadVenue = leadRef?.venueId && leadRef.venueId !== 'all' ? leadRef.venueId : '';
  const [venueId, setVenueId] = useState(source?.venueId || leadVenue || (allowedVenues.length === 1 ? allowedVenues[0].id : ''));
  const [total, setTotal] = useState(money(source?.totalAmount));
  const [validUntil, setValidUntil] = useState(proposal?.validUntil?.split('T')[0] || '');
  const [eventDate, setEventDate] = useState(source?.eventDate?.split('T')[0] || '');
  const [eventTime, setEventTime] = useState(source?.eventTime || '');
  const [holdDate, setHoldDate] = useState(source ? Boolean(source.holdDate && source.eventDate) : false);
  const [dateTaken, setDateTaken] = useState(false);
  const [plan, setPlan] = useState<PaymentPlan>(() => parsePlan(source?.paymentPlan) || EMPTY_PLAN);
  const [showPlan, setShowPlan] = useState(plan.items.length > 0);
  const [terminals, setTerminals] = useState<CardTerminalOption[]>([]);
  const [saved, setSaved] = useState<Proposal['attachments']>(() => (source?.attachments.length ? source.attachments : source?.fileUrl ? [{ name: 'Arquivo da proposta', url: source.fileUrl }] : []));
  const [files, setFiles] = useState<File[]>([]);
  const [notes, setNotes] = useState(source?.notes || '');
  const [showMore, setShowMore] = useState(false);
  const [name, setName] = useState<string>(snap.payerName || snap.name || leadRef?.name || lead?.name || '');
  const [phone] = useState<string>(snap.phone || leadRef?.phone || lead?.phone || '');
  const [manualPhone, setManualPhone] = useState('');
  const [eventType, setEventType] = useState(eventTypeKey(source?.eventType || lead?.eventType));
  const [guestCount, setGuestCount] = useState(String(source?.guestCount || lead?.estimatedGuests || ''));
  const [packageName, setPackageName] = useState(source?.packageName || '');
  const [productItemId, setProductItemId] = useState<string | null>(source?.productItemId || null);
  const [productQty, setProductQty] = useState(1);
  const [closerId, setCloserId] = useState(source?.closerId || lead?.closerId || (people.some(p => p.id === currentUser?.id) ? currentUser!.id : ''));
  const [sdrId, setSdrId] = useState(source?.sdrId || lead?.sdrId || '');
  const [reminderDays, setReminderDays] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);

  const value = parseMoney(total);

  useEffect(() => {
    void supabase.from('finance_accounts').select('id, name, fee_table').eq('master_id', masterId).eq('type', 'maquininha').eq('active', true)
      .then(({ data }) => setTerminals((data || []) as CardTerminalOption[]));
  }, [masterId]);

  useEffect(() => {
    if (!holdDate || !venueId || !eventDate) { setDateTaken(false); return; }
    let alive = true;
    const shifts = [shiftOf(eventTime), 'dia_inteiro'];
    let q = supabase.from('event_schedules').select('id').eq('master_id', masterId).eq('venue_id', venueId).eq('event_date', eventDate)
      .in('status', ['pre_reserva', 'confirmado', 'em_andamento']).in('shift', shifts).limit(1);
    if (proposal?.id) q = q.or(`proposal_id.is.null,proposal_id.neq.${proposal.id}`);
    void q.then(({ data }) => { if (alive) setDateTaken(Boolean(data?.length)); });
    return () => { alive = false; };
  }, [holdDate, venueId, eventDate, eventTime, masterId, proposal?.id]);

  const submit = async () => {
    const e: Record<string, string> = {};
    if (!(value > 0)) e.total = 'Informe o valor da proposta.';
    if (!validUntil || validUntil < plusDays(0)) e.validUntil = 'Informe até quando vale a proposta.';
    if (!venueId) e.venueId = 'Escolha o negócio.';
    if (!fromLead && !name.trim()) e.name = 'Informe para quem é a proposta.';
    if (holdDate && !eventDate) e.eventDate = 'Informe a data que será segurada.';
    setErrors(e);
    if (Object.keys(e).length) { toast.warning('Preencha o que falta na proposta.'); return; }
    setSaving(true);
    try {
      const uploaded = await Promise.all(files.map(async f => ({ name: f.name, type: f.type, url: await cloudflareR2Service.uploadFile(f, 'propostas') })));
      const attachments = [...saved, ...uploaded];
      const client = name.trim() || 'Cliente';
      const title = `${client} · ${eventTypeOf(form, eventType)?.label || 'Proposta'}`;
      const nameOf = (id: string) => people.find(p => p.id === id)?.name || null;
      const common = {
        title, eventType, eventDate: eventDate || null, eventTime: eventTime || null, eventShift: shiftOf(eventTime), holdDate: holdDate && Boolean(eventDate),
        guestCount: Number(guestCount) || null, packageName: packageName.trim() || null, productItemId, totalAmount: value, validUntil,
        paymentPlan: plan.items.length ? plan : null, attachments, fileUrl: attachments[0]?.url || null, notes: notes.trim() || null,
        clientSnapshot: { ...snap, name: client, payerName: client, phone: phone || manualPhone },
        closerId: closerId || null, closerName: nameOf(closerId), sdrId: sdrId || null, sdrName: nameOf(sdrId),
      };
      const result = proposal
        ? await proposalService.update(proposal.id, masterId, { ...common, venueId })
        : await proposalService.create({
          ...common, masterId, venueId, leadId: leadRef?.leadId, contactId: leadRef?.contactId, source: leadRef?.leadId ? 'lead' : 'manual',
          createdByName: currentUser?.name, createdById: currentUser?.id, replacesProposalId: renewFrom?.id || null,
        });
      if (!proposal && Number(reminderDays) > 0) {
        addTask({
          title: `Retomar proposta: ${title}`,
          description: `Proposta ${result.proposalCode} de ${client}. Retomar o contato e saber se vai fechar.`,
          dueDate: plusDays(Number(reminderDays)), venueId,
          assignedToIds: [closerId || currentUser?.id || ''].filter(Boolean),
          databaseId: 'db_follow_ups', leadId: leadRef?.leadId || undefined, leadName: client,
          createdById: currentUser?.id || 'admin', createdByName: currentUser?.name || 'Administrador',
          type: 'followup', status: 'todo', priority: 'medium',
          customProperties: { isFollowUp: true, proposalId: result.id, proposalCode: result.proposalCode, leadPhone: phone || manualPhone },
        } as any);
      }
      toast.success(proposal ? 'Proposta atualizada.' : 'Proposta registrada.');
      onSavedProposal?.(result);
    } catch (err: any) {
      console.error('[ProposalFormModal]', err);
      toast.error(err?.message || 'Não foi possível salvar a proposta.');
    } finally {
      setSaving(false);
    }
  };

  const personSelect = (id: string, set: (v: string) => void) => (
    <Select value={id} onChange={e => set(e.target.value)} style={inputStyle}>
      <option value="">Ninguém</option>
      {collaboratorsOfVenues(people, venueId).map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
    </Select>
  );

  return (
    <div style={{ position: 'fixed', inset: 0, zIndex: 1200, background: 'rgba(15,23,42,0.7)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 12 }}
      onMouseDown={e => { if (e.target === e.currentTarget && !saving) onClose(); }}>
      <div role="dialog" aria-label="Proposta" style={{ width: '100%', maxWidth: 640, maxHeight: '92vh', display: 'flex', flexDirection: 'column', borderRadius: 16, overflow: 'hidden', background: 'var(--adm-bg-card, #fff)', border: '1px solid var(--adm-border)' }}>
        <header style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '14px 20px', borderBottom: '1px solid var(--adm-border)' }}>
          <FileText size={20} color="var(--brand, #0284C7)" />
          <div style={{ flex: 1, minWidth: 0 }}>
            <h2 style={{ margin: 0, fontSize: '1.02rem', fontWeight: 800, color: 'var(--adm-text-title)' }}>{proposal ? 'Editar proposta' : 'Nova proposta'}</h2>
            {fromLead && <p style={{ margin: '2px 0 0', fontSize: '0.74rem', color: 'var(--adm-text-muted)' }}>{[name, phone && maskPhoneInput(phone)].filter(Boolean).join(' · ')}</p>}
          </div>
          <button type="button" onClick={onClose} disabled={saving} aria-label="Fechar" style={{ background: 'none', border: '1px solid var(--adm-border)', borderRadius: 8, padding: 6, cursor: 'pointer', color: 'var(--adm-text-muted)', display: 'inline-flex' }}><X size={18} /></button>
        </header>

        <div style={{ flex: 1, overflowY: 'auto', padding: 20, display: 'flex', flexDirection: 'column', gap: 18 }}>
          {!fromLead && (
            <div style={grid}>
              <Field label="Para quem" required error={errors.name}><input value={name} onChange={e => setName(e.target.value)} placeholder="Nome do cliente" style={inputStyle} /></Field>
              <Field label="Telefone"><input value={manualPhone} onChange={e => setManualPhone(maskPhoneInput(e.target.value))} inputMode="tel" style={inputStyle} /></Field>
            </div>
          )}
          {!leadVenue && allowedVenues.length > 1 && (
            <Field label="Negócio" required error={errors.venueId}>
              <Select value={venueId} onChange={e => setVenueId(e.target.value)} style={inputStyle}>
                <option value="">Selecione o negócio</option>
                {allowedVenues.map(v => <option key={v.id} value={v.id}>{v.name}</option>)}
              </Select>
            </Field>
          )}

          <div style={grid}>
            <Field label="Valor da proposta" required error={errors.total}>
              <input value={total} onChange={e => setTotal(e.target.value)} onBlur={() => setTotal(money(parseMoney(total)))} placeholder="0,00" inputMode="decimal" autoFocus style={{ ...inputStyle, fontSize: '1.05rem', fontWeight: 800 }} />
            </Field>
            <Field label="Proposta válida até" required error={errors.validUntil}>
              <DateField value={validUntil} onChange={e => setValidUntil(e.target.value)} className="adm-input" style={inputStyle} />
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 6 }}>
                {[3, 7, 15, 30].map(n => (
                  <button key={n} type="button" onClick={() => setValidUntil(plusDays(n))}
                    style={{ padding: '3px 10px', borderRadius: 999, border: '1px solid var(--adm-border)', background: validUntil === plusDays(n) ? 'var(--adm-accent-bg, #E0F2FE)' : 'transparent', color: 'var(--adm-text-title)', fontSize: '0.68rem', fontWeight: 700, cursor: 'pointer' }}>
                    {n} dias
                  </button>
                ))}
              </div>
            </Field>
          </div>

          <div>
            <div style={grid}>
              <Field label="Data prometida (opcional)" error={errors.eventDate}><DateField value={eventDate} onChange={e => setEventDate(e.target.value)} className="adm-input" style={inputStyle} /></Field>
              <Field label="Horário (opcional)"><input type="time" value={eventTime} onChange={e => setEventTime(e.target.value)} style={inputStyle} /></Field>
            </div>
            {eventDate && <Checkbox checked={holdDate} onChange={e => setHoldDate(e.target.checked)} label="Segurar a data (pré-reserva até a proposta vencer)" style={{ marginTop: 10, fontSize: '0.8rem', fontWeight: 700, color: 'var(--adm-text-title)' }} />}
            {dateTaken && <div style={{ marginTop: 6, fontSize: '0.74rem', color: '#D97706', fontWeight: 700 }}>Esta data já tem agendamento ou pré-reserva neste turno.</div>}
          </div>

          <Field label="Arquivos da proposta (fotos, PDF, documentos)">
            <label style={{ ...inputStyle, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8, padding: 14, borderStyle: 'dashed', cursor: 'pointer' }}>
              <Paperclip size={15} /> Anexar arquivos
              <input type="file" multiple accept="image/*,application/pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx" style={{ display: 'none' }}
                onChange={e => { const list = Array.from(e.target.files || []); setFiles(prev => [...prev, ...list]); e.target.value = ''; }} />
            </label>
            {[...saved.map((a, i) => ({ name: a.name, remove: () => setSaved(prev => prev.filter((_, k) => k !== i)) })),
              ...files.map((f, i) => ({ name: f.name, remove: () => setFiles(prev => prev.filter((_, k) => k !== i)) }))].map((a, i) => (
              <div key={`${a.name}-${i}`} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '6px 2px', fontSize: '0.78rem', color: 'var(--adm-text-title)' }}>
                <span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{a.name}</span>
                <button type="button" onClick={a.remove} aria-label={`Remover ${a.name}`} style={{ ...linkButton, color: 'var(--adm-text-muted)' }}><X size={14} /></button>
              </div>
            ))}
          </Field>

          <div>
            <button type="button" onClick={() => setShowPlan(v => !v)} style={linkButton}>{showPlan ? <ChevronDown size={15} /> : <ChevronRight size={15} />} Plano de pagamento (opcional)</button>
            {showPlan && (
              <div style={{ marginTop: 10 }}>
                {value > 0
                  ? <PaymentPlanEditor value={plan} onChange={setPlan} total={value} terminals={terminals} hasEventDate={Boolean(eventDate)} eventDate={eventDate || null} />
                  : <div style={{ fontSize: '0.76rem', color: 'var(--adm-text-muted)' }}>Informe o valor da proposta para montar o plano.</div>}
              </div>
            )}
          </div>

          <div>
            <button type="button" onClick={() => setShowMore(v => !v)} style={linkButton}>{showMore ? <ChevronDown size={15} /> : <ChevronRight size={15} />} Mais detalhes (opcional)</button>
            {showMore && (
              <div style={{ marginTop: 10, display: 'flex', flexDirection: 'column', gap: 12 }}>
                <div style={grid}>
                  <Field label="Tipo"><Select value={eventType} onChange={e => setEventType(e.target.value)} style={inputStyle}>{form.eventTypes.map(t => <option key={t.value} value={t.value}>{t.label}</option>)}</Select></Field>
                  <Field label="Pessoas"><input type="number" min={0} value={guestCount} onChange={e => setGuestCount(e.target.value)} style={inputStyle} /></Field>
                  {form.packageField.on && <Field label={form.packageField.label}><CatalogField live area="comercial" venueId={venueId} value={packageName} itemId={productItemId} qty={productQty} style={inputStyle}
                    onText={text => { setPackageName(text); setProductItemId(null); }}
                    onPick={(item, qty) => { setPackageName(item.name); setProductItemId(item.id); setProductQty(qty); setTotal(catalogValue(item, qty) ? money(catalogValue(item, qty)) : ''); }} /></Field>}
                  <Field label="Especialista">{personSelect(closerId, setCloserId)}</Field>
                  <Field label="SDR">{personSelect(sdrId, setSdrId)}</Field>
                  {!proposal && (
                    <Field label="Lembrar de retomar">
                      <Select value={reminderDays} onChange={e => setReminderDays(e.target.value)} style={inputStyle}>
                        <option value="">Sem lembrete</option>
                        {[1, 2, 3, 5, 7, 10, 15, 30].map(d => <option key={d} value={String(d)}>{d === 1 ? 'Em 1 dia' : `Em ${d} dias`}</option>)}
                      </Select>
                    </Field>
                  )}
                </div>
                <Field label="Observações"><textarea value={notes} onChange={e => setNotes(e.target.value)} rows={3} style={{ ...inputStyle, resize: 'vertical', fontFamily: 'inherit' }} /></Field>
              </div>
            )}
          </div>
        </div>

        <footer style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, padding: '12px 20px', borderTop: '1px solid var(--adm-border)' }}>
          <button type="button" onClick={onClose} disabled={saving} style={{ padding: '9px 16px', borderRadius: 9, border: '1px solid var(--adm-border)', background: 'transparent', color: 'var(--adm-text-title)', fontWeight: 700, fontSize: '0.82rem', cursor: 'pointer' }}>Cancelar</button>
          <button type="button" onClick={() => void submit()} disabled={saving} style={{ display: 'inline-flex', alignItems: 'center', gap: 8, padding: '9px 20px', borderRadius: 9, border: 'none', background: 'var(--brand, #0284C7)', color: 'var(--brand-on, #fff)', fontWeight: 800, fontSize: '0.84rem', cursor: saving ? 'wait' : 'pointer' }}>
            {saving ? <Loader2 size={16} className="animate-spin" /> : <Save size={16} />} Salvar proposta
          </button>
        </footer>
      </div>
    </div>
  );
};
