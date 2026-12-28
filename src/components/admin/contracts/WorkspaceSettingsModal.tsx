// Configurações do workspace aberto: nome e contrato.
import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import { ArrowRight, FileText, MonitorSmartphone, X } from 'lucide-react';
import { toast } from 'sonner';
import { useAdminState } from '../../../context/AdminStateContext';
import { spaceService, type MySpace } from '../../../services/spaceService';
import { ContractFormSettings } from './ContractFormSettings';
import { SaleSetupWizard } from './SaleSetupWizard';
import { LoginBrandSettings } from './LoginBrandSettings';

const muted = 'var(--adm-text-muted)';
const strong = 'var(--adm-text-title)';

export const WorkspaceSettingsModal: React.FC<{ space?: MySpace; name: string; onRenamed: (name: string) => void; onClose: () => void }> = ({ space, name, onRenamed, onClose }) => {
  const { postSaleMode } = useAdminState();
  const [value, setValue] = useState(name);
  const [saving, setSaving] = useState(false);
  const [contract, setContract] = useState(false);
  const [login, setLogin] = useState(false);
  const isOwner = space?.role === 'master';
  const usesContract = postSaleMode !== 'client_only';

  const rename = async () => {
    if (!space || !value.trim()) return;
    setSaving(true);
    try {
      onRenamed(await spaceService.rename(space.spaceId, value.trim()));
      toast.success('Nome do workspace atualizado.');
    } catch (e) {
      toast.error(e instanceof Error && e.message ? e.message : 'Não foi possível salvar o nome.');
    } finally {
      setSaving(false);
    }
  };

  if (contract) return usesContract ? <ContractFormSettings onClose={() => setContract(false)} /> : <SaleSetupWizard onClose={() => setContract(false)} />;

  if (login) return <LoginBrandSettings onClose={() => setLogin(false)} />;

  return createPortal(
    <div style={{ position: 'fixed', inset: 0, zIndex: 4000, background: 'rgba(2,6,23,0.6)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 12 }}>
      <div role="dialog" aria-modal="true" aria-label="Configurar workspace" style={{ width: '100%', maxWidth: 480, maxHeight: '92vh', overflowY: 'auto', background: 'var(--adm-bg-card)', border: '1px solid var(--adm-border)', borderRadius: 16 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '14px 18px', borderBottom: '1px solid var(--adm-border)' }}>
          <strong style={{ flex: 1, color: strong }}>Configurar workspace</strong>
          <button type="button" aria-label="Fechar" onClick={onClose} style={{ background: 'none', border: 'none', cursor: 'pointer', color: muted }}><X size={16} /></button>
        </div>
        <div style={{ padding: 18, display: 'flex', flexDirection: 'column', gap: 16 }}>
          <label style={{ display: 'flex', flexDirection: 'column', gap: 5, fontSize: '0.78rem', fontWeight: 700, color: muted }}>
            Nome do workspace
            <div style={{ display: 'flex', gap: 8 }}>
              <input value={value} disabled={!isOwner} maxLength={60} onChange={e => setValue(e.target.value)} style={{ flex: 1, minWidth: 0, background: 'var(--adm-bg-input)', border: '1px solid var(--adm-border)', borderRadius: 8, color: strong, padding: '9px 10px', fontSize: '0.86rem', fontFamily: 'inherit', outline: 'none' }} />
              {isOwner && <button type="button" disabled={saving || !value.trim() || value.trim() === name} onClick={() => void rename()} style={{ border: 'none', borderRadius: 8, background: 'var(--adm-accent)', color: '#fff', fontWeight: 800, fontSize: '0.8rem', padding: '0 16px', cursor: 'pointer', opacity: saving || !value.trim() || value.trim() === name ? 0.55 : 1 }}>Salvar</button>}
            </div>
          </label>
          <button type="button" onClick={() => setLogin(true)} style={{ display: 'flex', alignItems: 'center', gap: 12, textAlign: 'left', border: '1px solid var(--adm-border)', borderRadius: 12, background: 'transparent', padding: 14, cursor: 'pointer', fontFamily: 'inherit' }}>
            <span style={{ color: 'var(--adm-accent)', display: 'inline-flex' }}><MonitorSmartphone size={20} /></span>
            <span style={{ flex: 1 }}>
              <span style={{ display: 'block', fontSize: '0.86rem', fontWeight: 800, color: strong }}>Tela de login</span>
              <span style={{ display: 'block', fontSize: '0.76rem', color: muted }}>Endereço próprio, logo, cor e fotos do seu negócio.</span>
            </span>
            <ArrowRight size={15} color="var(--adm-text-muted)" />
          </button>
          <button type="button" onClick={() => setContract(true)} style={{ display: 'flex', alignItems: 'center', gap: 12, textAlign: 'left', border: '1px solid var(--adm-border)', borderRadius: 12, background: 'transparent', padding: 14, cursor: 'pointer', fontFamily: 'inherit' }}>
            <span style={{ color: 'var(--adm-accent)', display: 'inline-flex' }}><FileText size={20} /></span>
            <span style={{ flex: 1 }}>
              <span style={{ display: 'block', fontSize: '0.86rem', fontWeight: 800, color: strong }}>Contrato</span>
              <span style={{ display: 'block', fontSize: '0.76rem', color: muted }}>{usesContract ? 'Campos, tipos, capas e anexos. Vale para todos os negócios do workspace.' : 'Este workspace não usa contrato. Toque para passar a usar.'}</span>
            </span>
            <ArrowRight size={15} color="var(--adm-text-muted)" />
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
};
