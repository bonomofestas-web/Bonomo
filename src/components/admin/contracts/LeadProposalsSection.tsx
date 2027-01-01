import React, { useCallback, useEffect, useState } from 'react';
import { FileText, Plus, ExternalLink, FileSignature, CalendarClock, Copy, XCircle } from 'lucide-react';
import { toast } from 'sonner';
import { useAdminState } from '../../../context/AdminStateContext';
import { proposalService } from '../../../services/proposalService';
import { ContractFormModal } from './ContractFormModal';
import type { Proposal } from '../../../types/admin';

const plusDays = (n: number) => { const d = new Date(); d.setDate(d.getDate() + n); return d.toLocaleDateString('en-CA'); };
const money = (v: number) => new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(v || 0);
const fmtDate = (d?: string | null) => { if (!d) return ''; const [y, m, day] = d.split('T')[0].split('-'); return `${day}/${m}/${y}`; };
const STATUS: Record<Proposal['status'], { label: string; color: string }> = {
  active: { label: 'Ativa', color: '#0284C7' },
  expired: { label: 'Vencida', color: '#D97706' },
  converted: { label: 'Virou contrato', color: '#059669' },
  lost: { label: 'Perdida', color: '#DC2626' },
};

interface Props {
  lead: { id: string; name?: string; phone?: string; venueId?: string | null; contactId?: string | null };
  onOpenContract?: (contractId: string) => void;
  openNewSignal?: number;
  compactWhenEmpty?: boolean;
}

/**
 * Propostas do lead (ativo documental do comercial, ligado ao lead e, por ele, ao contato). Ao evoluir, a proposta vira contrato
 * e deixa de ficar ativa. Proposta nao conta como contrato fechado.
 */
export const LeadProposalsSection: React.FC<Props> = ({ lead, onOpenContract, openNewSignal, compactWhenEmpty }) => {
  const { scopedMasterId, currentUser } = useAdminState();
  const [items, setItems] = useState<Proposal[]>([]);
  const [form, setForm] = useState<{ kind: 'new' | 'convert' | 'renew'; proposal?: Proposal } | null>(null);
  const [extending, setExtending] = useState<string | null>(null);
  const extend = async (p: Proposal, days: number) => {
    try { await proposalService.extend(p.id, scopedMasterId || '', plusDays(days)); toast.success('Oferta estendida.'); setExtending(null); void load(); }
    catch (e: any) { toast.error(e.message); }
  };
  const cancel = async (p: Proposal) => {
    const reason = window.prompt('Cancelar a proposta? Informe o motivo (opcional).');
    if (reason === null) return;
    try { await proposalService.markLost(p.id, scopedMasterId || '', reason.trim() || 'Cancelada'); toast.success('Proposta cancelada.'); void load(); }
    catch (e: any) { toast.error(e.message); }
  };
  const canEdit = (currentUser?.role || '').toLowerCase() !== 'financeiro';

  useEffect(() => {
    if (openNewSignal && openNewSignal > 0 && canEdit) {
      setForm({ kind: 'new' });
    }
  }, [openNewSignal, canEdit]);

  const load = useCallback(async () => {
    if (!scopedMasterId || !lead.id) return;
    setItems(await proposalService.list({ masterId: scopedMasterId, leadId: lead.id }));
  }, [scopedMasterId, lead.id]);
  useEffect(() => { void load(); }, [load]);

  if (compactWhenEmpty && items.length === 0 && !form) {
    return null;
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      {!compactWhenEmpty && (
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: '0.70rem', fontWeight: 800, color: 'var(--adm-text-muted)', textTransform: 'uppercase', letterSpacing: '0.4px' }}>
            <FileText size={13} color="var(--adm-accent)" /> <span>Propostas</span>
          </div>
          {canEdit && (
            <button type="button" onClick={() => setForm({ kind: 'new' })} style={{ display: 'inline-flex', alignItems: 'center', gap: 5, padding: '4px 10px', borderRadius: 6, border: '1px solid var(--adm-border)', background: 'transparent', color: 'var(--adm-text-title)', fontSize: '0.7rem', fontWeight: 700, cursor: 'pointer' }}>
              <Plus size={12} /> Nova proposta
            </button>
          )}
        </div>
      )}

      {items.length === 0 ? (
        <div style={{ fontSize: '0.74rem', color: 'var(--adm-text-muted)' }}>Nenhuma proposta neste lead. A proposta gerada na degustação fica aqui e, se fechar, vira contrato.</div>
      ) : items.map(p => (
        <div key={p.id} style={{ display: 'flex', flexDirection: 'column', gap: 4, padding: '9px 11px', borderRadius: 8, border: '1px solid var(--adm-border)', background: 'var(--adm-bg-surface, transparent)' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
            <span style={{ fontSize: '0.8rem', fontWeight: 800, color: 'var(--adm-text-title)' }}>{p.title}</span>
            <span style={{ fontSize: '0.62rem', fontWeight: 800, padding: '2px 8px', borderRadius: 999, color: '#fff', background: STATUS[p.status].color }}>{STATUS[p.status].label}</span>
          </div>
          <div style={{ fontSize: '0.7rem', color: 'var(--adm-text-muted)' }}>
            {p.proposalCode} · {money(p.totalAmount)} · gerada em {fmtDate(p.proposalDate || p.createdAt)}{p.eventDate ? ` · data ${fmtDate(p.eventDate)}${p.eventTime ? ` às ${p.eventTime}` : ''}` : ''}
            {p.validUntil && p.status === 'active' ? ` · ${p.holdDate && p.eventDate ? 'data pré-reservada' : 'válida'} até ${fmtDate(p.validUntil)}` : ''}
            {p.status === 'expired' ? ` · oferta venceu em ${fmtDate(p.validUntil)}` : ''}
          </div>
          <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
            {(p.attachments.length ? p.attachments : p.fileUrl ? [{ name: 'Arquivo', url: p.fileUrl }] : []).map(a => <a key={a.url} href={a.url} target="_blank" rel="noreferrer" style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: '0.72rem', fontWeight: 700, color: 'var(--brand, #0284C7)', textDecoration: 'none', maxWidth: 180, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}><ExternalLink size={12} /> {a.name}</a>)}
            {p.status === 'active' && canEdit && (
              <button type="button" onClick={() => setForm({ kind: 'convert', proposal: p })} style={{ display: 'inline-flex', alignItems: 'center', gap: 4, padding: 0, border: 'none', background: 'none', fontSize: '0.72rem', fontWeight: 800, color: 'var(--brand, #0284C7)', cursor: 'pointer' }}>
                <FileSignature size={12} /> Virar contrato
              </button>
            )}
            {p.status === 'converted' && p.convertedContractId && onOpenContract && (
              <button type="button" onClick={() => onOpenContract(p.convertedContractId!)} style={{ padding: 0, border: 'none', background: 'none', fontSize: '0.72rem', fontWeight: 800, color: '#059669', cursor: 'pointer' }}>Abrir contrato</button>
            )}
            {(p.status === 'expired' || p.status === 'active') && canEdit && (
              <button type="button" onClick={() => setExtending(extending === p.id ? null : p.id)} style={{ display: 'inline-flex', alignItems: 'center', gap: 4, padding: 0, border: 'none', background: 'none', fontSize: '0.72rem', fontWeight: 800, color: '#D97706', cursor: 'pointer' }}>
                <CalendarClock size={12} /> Estender oferta
              </button>
            )}
            {p.status === 'expired' && canEdit && (
              <>
                <button type="button" onClick={() => setForm({ kind: 'renew', proposal: p })} style={{ display: 'inline-flex', alignItems: 'center', gap: 4, padding: 0, border: 'none', background: 'none', fontSize: '0.72rem', fontWeight: 800, color: 'var(--brand, #0284C7)', cursor: 'pointer' }}>
                  <Copy size={12} /> Gerar nova proposta
                </button>
                <button type="button" onClick={() => void cancel(p)} style={{ display: 'inline-flex', alignItems: 'center', gap: 4, padding: 0, border: 'none', background: 'none', fontSize: '0.72rem', fontWeight: 800, color: '#DC2626', cursor: 'pointer' }}>
                  <XCircle size={12} /> Cancelar
                </button>
              </>
            )}
            {p.status === 'lost' && p.lostReason && <span style={{ fontSize: '0.7rem', color: 'var(--adm-text-muted)' }}>Motivo: {p.lostReason}</span>}
          </div>
          {extending === p.id && (
            <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
              <span style={{ fontSize: '0.7rem', color: 'var(--adm-text-muted)' }}>Nova validade a partir de hoje:</span>
              {[7, 14, 21, 30].map(n => (
                <button key={n} type="button" onClick={() => void extend(p, n)} style={{ padding: '3px 9px', borderRadius: 999, border: '1px solid var(--adm-border)', background: 'transparent', color: 'var(--adm-text-title)', fontSize: '0.68rem', fontWeight: 700, cursor: 'pointer' }}>
                  {n === 7 ? '1 semana' : n === 14 ? '2 semanas' : n === 21 ? '3 semanas' : '30 dias'}
                </button>
              ))}
            </div>
          )}
        </div>
      ))}

      {form && (
        <ContractFormModal
          mode="create"
          masterId={scopedMasterId || ''}
          proposalMode={form.kind === 'new' || form.kind === 'renew'}
          proposal={form.kind === 'renew' ? null : form.proposal}
          renewFrom={form.kind === 'renew' ? form.proposal : null}
          leadRef={{ leadId: lead.id, contactId: lead.contactId, name: lead.name, phone: lead.phone, venueId: lead.venueId }}
          onClose={() => setForm(null)}
          onSavedProposal={() => { setForm(null); void load(); }}
          onSaved={(created) => { setForm(null); void load(); onOpenContract?.(created.id); }}
        />
      )}
    </div>
  );
};
