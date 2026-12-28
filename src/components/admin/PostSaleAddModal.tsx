import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import { Briefcase, FileText, HardHat, UserPlus, X } from 'lucide-react';
import { toast } from 'sonner';
import { useAdminState } from '../../context/AdminStateContext';
import { useColdLeadSearch } from '../../hooks/useColdLeadSearch';
import { contactService } from '../../services/contactService';
import { contractService } from '../../services/contractService';
import { ContractFormModal } from './contracts/ContractFormModal';
import { maskPhoneInput } from '../../utils/phoneFormatter';
import { linkedClientIdOf } from '../../utils/contractContactLink';
import type { CommercialFunnel, Contract } from '../../types/admin';

interface Props {
  /** Funil de pós-venda aberto: define a unidade do cadastro */
  funnel: CommercialFunnel | null;
  postSaleFunnels: CommercialFunnel[];
  onPickClient: () => void;
  onClose: () => void;
  /** Card criado (ou já existente) para abrir */
  onOpenCard: (funnelId: string, cardId: string) => void;
}

type Kind = 'supplier' | 'collaborator';
const KINDS: Record<Kind, { label: string; column: RegExp }> = {
  supplier: { label: 'Fornecedor', column: /fornecedor/i },
  collaborator: { label: 'Colaborador', column: /colaborador/i },
};
const tail = (p?: string | null) => String(p || '').replace(/\D/g, '').slice(-8);
const input: React.CSSProperties = { width: '100%', boxSizing: 'border-box', fontSize: '0.84rem' };
const option: React.CSSProperties = { display: 'flex', alignItems: 'center', gap: 12, padding: 12, borderRadius: 10, border: '1px solid var(--adm-border)', background: 'transparent', cursor: 'pointer', textAlign: 'left', width: '100%', color: 'var(--adm-text-title)' };

/** "Adicionar" do pós-venda: cliente, fornecedor, colaborador ou contrato. */
export const PostSaleAddModal: React.FC<Props> = ({ funnel, postSaleFunnels, onPickClient, onClose, onOpenCard }) => {
  const { currentUser, leads, createLead } = useAdminState();
  const masterId = currentUser?.masterId || currentUser?.id || '';
  const venueId = funnel?.venueId && funnel.venueId !== 'all' ? funnel.venueId : '';
  const [kind, setKind] = useState<Kind | null>(null);
  const [contractOpen, setContractOpen] = useState(false);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  useColdLeadSearch(phone);
  const [saving, setSaving] = useState(false);

  const venueFunnels = postSaleFunnels.filter(f => f.venueId === venueId);
  const principal = (id: string) => postSaleFunnels.find(f => f.venueId === id && !f.parentFunnelId);

  // O fornecedor ou colaborador fica em um lugar só: a coluna com o nome do papel.
  const target = (k: Kind) => {
    const ordered = [...(funnel ? [funnel] : []), ...venueFunnels];
    for (const f of ordered) {
      const stage = (f.stages || []).find(s => KINDS[k].column.test(s.name || ''));
      if (stage) return { funnel: f, stage };
    }
    return funnel ? { funnel, stage: funnel.stages?.[0] } : null;
  };

  const savePerson = async () => {
    if (!kind || saving) return;
    if (!name.trim() || tail(phone).length < 8) { toast.warning('Informe o nome e o telefone com DDD.'); return; }
    const dest = target(kind);
    if (!dest?.stage || !venueId) { toast.error('Abra um funil de pós-venda do negócio para adicionar.'); return; }
    setSaving(true);
    try {
      const { contact } = await contactService.findOrCreateContact({ masterId, name: name.trim(), primaryPhone: phone, venueId });
      const ok = kind === 'supplier'
        ? await contactService.setSupplier(contact.id, masterId, true)
        : await contactService.setCollaborator(contact.id, masterId, true);
      if (!ok) throw new Error('flag');
      const ids = new Set(venueFunnels.map(f => f.id));
      const existing = (leads || []).find(l => l.funnelId && ids.has(l.funnelId) && !linkedClientIdOf(l) && tail(l.phone) === tail(phone));
      if (existing) {
        const where = venueFunnels.find(f => f.id === existing.funnelId);
        toast.info(`${contact.name} já tem card em ${where?.name || 'outro funil'}. Ficou marcado como ${KINDS[kind].label.toLowerCase()}.`);
        onOpenCard(existing.funnelId!, existing.id);
      } else {
        const id = await createLead({ name: name.trim(), phone, venueId, funnelId: dest.funnel.id, stage: dest.stage.id as any });
        toast.success(`${KINDS[kind].label} adicionado em ${dest.funnel.name}, coluna ${dest.stage.name}.`);
        onOpenCard(dest.funnel.id, id);
      }
      onClose();
    } catch {
      toast.error('Não foi possível adicionar. Tente novamente.');
    } finally {
      setSaving(false);
    }
  };

  const contractSaved = async (contract: Contract) => {
    // O contrato aparece no pós-venda mesmo antes da aprovação do financeiro
    const main = principal(contract.venueId);
    const clientId = await contractService.createClientFromContract({ contractId: contract.id, masterId, funnelId: main?.id });
    window.dispatchEvent(new Event('f5:contracts-changed'));
    if (clientId && main) toast.success('Contrato criado e já visível no pós-venda.');
    else toast.warning('Contrato criado, mas não consegui colocar o card no pós-venda.');
    onClose();
  };

  if (contractOpen) return <ContractFormModal mode="create" masterId={masterId} onClose={onClose} onSaved={c => void contractSaved(c)} />;

  const choices: Array<{ icon: React.ReactNode; title: string; detail: string; run: () => void }> = [
    { icon: <UserPlus size={18} color="#10B981" />, title: 'Cliente', detail: 'Pessoa sem contrato, fica neste funil.', run: onPickClient },
    { icon: <Briefcase size={18} color="#B45309" />, title: 'Fornecedor', detail: 'Para pedidos, solicitações e orçamentos.', run: () => setKind('supplier') },
    { icon: <HardHat size={18} color="var(--brand, #0EA5E9)" />, title: 'Colaborador', detail: 'Pessoa da equipe ou prestador da casa.', run: () => setKind('collaborator') },
    { icon: <FileText size={18} color="#6366F1" />, title: 'Contrato', detail: 'Cadastro completo, entra em todos os funis do pós-venda.', run: () => setContractOpen(true) },
  ];

  return createPortal(
    <div style={{ position: 'fixed', inset: 0, zIndex: 2500, background: 'rgba(0,0,0,0.6)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }} onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}>
      <div style={{ width: '100%', maxWidth: 420, maxHeight: '90vh', overflowY: 'auto', background: 'var(--adm-bg-card)', borderRadius: 14, padding: 16, display: 'flex', flexDirection: 'column', gap: 10 }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <strong style={{ color: 'var(--adm-text-title)' }}>{kind ? `Adicionar ${KINDS[kind].label.toLowerCase()}` : 'O que você quer adicionar?'}</strong>
          <button type="button" title="Fechar" onClick={onClose} style={{ border: 'none', background: 'transparent', cursor: 'pointer', color: 'var(--adm-text-muted)' }}><X size={18} /></button>
        </div>
        {!kind && choices.map(c => (
          <button key={c.title} type="button" style={option} onClick={c.run}>
            {c.icon}
            <span><span style={{ display: 'block', fontWeight: 800, fontSize: '0.86rem' }}>{c.title}</span><span style={{ fontSize: '0.72rem', color: 'var(--adm-text-muted)' }}>{c.detail}</span></span>
          </button>
        ))}
        {kind && (
          <>
            <input className="adm-input" style={input} value={name} onChange={e => setName(e.target.value)} placeholder="Nome" autoFocus />
            <input className="adm-input" style={input} value={phone} onChange={e => setPhone(maskPhoneInput(e.target.value))} placeholder="WhatsApp com DDD" inputMode="tel" />
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
              <button type="button" onClick={() => setKind(null)} style={{ ...option, width: 'auto', fontWeight: 800, fontSize: '0.78rem' }}>Voltar</button>
              <button type="button" onClick={() => void savePerson()} disabled={saving} style={{ padding: '8px 18px', borderRadius: 10, border: 'none', background: '#10B981', color: '#fff', fontWeight: 800, fontSize: '0.8rem', cursor: 'pointer' }}>{saving ? 'Salvando...' : 'Adicionar'}</button>
            </div>
          </>
        )}
      </div>
    </div>,
    document.body,
  );
};
