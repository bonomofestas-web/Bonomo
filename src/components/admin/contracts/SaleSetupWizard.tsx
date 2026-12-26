import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { toast } from 'sonner';
import { useAdminState } from '../../../context/AdminStateContext';
import { supabase } from '../../../lib/supabase';
import { postSaleModeService, type PostSaleMode } from '../../../services/postSaleModeService';
import { isServices } from '../../../utils/segment';
import { CONTRACT_MODELS, contractModel, getContractForm, setContractForm, type ContractForm, type ContractModelId } from '../../../utils/contractForm';
import { announceAgendaChange } from '../agenda/agendaSections';
import { ContractFormSettings } from './ContractFormSettings';

/** Passo a passo do primeiro acesso: a venda pede contrato? Se sim, qual modelo e quando o cliente chega ao pós-venda. */
export const SaleSetupWizard: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const { currentUser, postSaleMode, setPostSaleMode } = useAdminState();
  const party = !isServices();
  const [needs, setNeeds] = useState<boolean | null>(null);
  // quem já tem a configuração de festa pode manter a que está
  const [model, setModel] = useState<ContractModelId | 'keep'>(party ? 'keep' : 'services');
  const [when, setWhen] = useState<PostSaleMode>(postSaleMode === 'contract_first' ? 'contract_first' : 'parallel');
  const [saving, setSaving] = useState(false);
  const [adjust, setAdjust] = useState(false);

  const finish = async () => {
    const spaceId = currentUser?.masterId || currentUser?.id;
    if (needs === null || !spaceId) return;
    const current = getContractForm();
    const losesFields = !needs ? current.fields.length > 0 : model !== 'keep' && current.fields.length > 0;
    if (losesFields && !window.confirm('Os campos adicionais configurados hoje serão substituídos. Continuar?')) return;
    const base: ContractForm = !needs ? contractModel('blank') : model === 'keep' ? current : contractModel(model);
    const form: ContractForm = { ...base, setupAt: new Date().toISOString() };
    setSaving(true);
    try {
      const mode = await postSaleModeService.setOfSpace(spaceId, needs ? when : 'client_only');
      const { error } = await supabase.rpc('space_set_contract_form', { p_form: form });
      if (error) throw new Error(error.message);
      setPostSaleMode(mode);
      setContractForm(form);
      announceAgendaChange();
      if (needs) { setAdjust(true); return; }
      toast.success('Pronto: ao marcar Ganho, o cliente vai direto para o pós-venda.');
      onClose();
    } catch (e) {
      toast.error(e instanceof Error && e.message ? e.message : 'Não foi possível salvar.');
    } finally {
      setSaving(false);
    }
  };

  if (adjust) return <ContractFormSettings onClose={onClose} />;

  const option = (selected: boolean, name: string, hint: string, onClick: () => void) => (
    <button key={name} type="button" aria-pressed={selected} onClick={onClick}
      style={{ textAlign: 'left', padding: '10px 12px', borderRadius: 10, cursor: 'pointer', fontFamily: 'inherit', border: `1.5px solid ${selected ? 'var(--adm-accent)' : 'var(--adm-border)'}`, background: selected ? 'var(--adm-accent-bg)' : 'transparent' }}>
      <span style={{ display: 'block', fontSize: '0.86rem', fontWeight: 800, color: 'var(--adm-text-title)' }}>{name}</span>
      <span style={{ display: 'block', fontSize: '0.76rem', color: 'var(--adm-text-muted)', lineHeight: 1.45 }}>{hint}</span>
    </button>
  );
  const question = (text: string) => <span style={{ fontSize: '0.86rem', fontWeight: 800, color: 'var(--adm-text-title)', marginTop: 6 }}>{text}</span>;

  return createPortal(
    <div style={{ position: 'fixed', inset: 0, zIndex: 4000, background: 'rgba(2,6,23,0.6)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 12 }}>
      <div role="dialog" aria-modal="true" aria-label="Venda e contrato" style={{ width: '100%', maxWidth: 520, maxHeight: '92vh', display: 'flex', flexDirection: 'column', background: 'var(--adm-bg-card)', border: '1px solid var(--adm-border)', borderRadius: 16, overflow: 'hidden' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '14px 18px', borderBottom: '1px solid var(--adm-border)' }}>
          <strong style={{ flex: 1, color: 'var(--adm-text-title)' }}>Venda e contrato</strong>
          <button type="button" aria-label="Fechar" onClick={onClose} style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--adm-text-muted)' }}><X size={16} /></button>
        </div>
        <div style={{ flex: 1, overflowY: 'auto', padding: 18, display: 'flex', flexDirection: 'column', gap: 8 }}>
          {question('Sua venda precisa de contrato?')}
          {option(needs === true, 'Sim, precisa', 'Há prazo, período ou condições para formalizar.', () => setNeeds(true))}
          {option(needs === false, 'Não precisa', 'Ao marcar Ganho, o cliente vai direto para o pós-venda, sem contrato.', () => setNeeds(false))}
          {needs && <>
            {question('Qual modelo de contrato?')}
            {party && option(model === 'keep', 'Manter o atual', 'Fica como está hoje.', () => setModel('keep'))}
            {CONTRACT_MODELS.map(m => option(model === m.id, m.name, m.hint, () => setModel(m.id)))}
            {question('Quando o cliente chega ao pós-venda?')}
            {option(when === 'parallel', 'Na hora do Ganho', 'O contrato e o pós-venda andam ao mesmo tempo.', () => setWhen('parallel'))}
            {option(when === 'contract_first', 'Depois do contrato finalizado', 'O pós-venda só recebe o cliente com o contrato pronto.', () => setWhen('contract_first'))}
          </>}
        </div>
        <div style={{ display: 'flex', justifyContent: 'flex-end', padding: 14, borderTop: '1px solid var(--adm-border)' }}>
          <button type="button" className="adm-btn-primary" disabled={needs === null || saving} onClick={() => void finish()}
            style={{ border: 'none', borderRadius: 8, fontWeight: 800, fontSize: '0.82rem', padding: '9px 20px', cursor: needs === null ? 'not-allowed' : 'pointer', opacity: needs === null ? 0.55 : 1 }}>
            {saving ? 'Salvando...' : needs ? 'Continuar' : 'Concluir'}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
};
