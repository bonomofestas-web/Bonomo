// Pós-venda da conta da Gestão: o cliente fechado vira conta no sistema (abre o cadastro da Central já preenchido).
import React, { useState } from 'react';
import { Loader2, UserPlus } from 'lucide-react';
import { toast } from 'sonner';
import { platformService, type SaasPlan } from '../../../services/platformService';
import { NewClientWizard, type NewClientInitial } from './PlatformNewClient';
import { marketplaceService } from '../../../services/marketplaceService';
import { avatarService } from '../../../services/avatarService';

/** `packageText`: o que foi vendido; os avatares do Marketplace citados nele entram na conta nova como pendentes. */
export const CreateAccountFromClient: React.FC<{ initial: NewClientInitial; packageText?: string; compact?: boolean }> = ({ initial, packageText, compact }) => {
  const [plans, setPlans] = useState<SaasPlan[] | null>(null);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const start = async () => {
    setLoading(true);
    try { setPlans(plans || await platformService.plans()); setOpen(true); }
    catch { toast.error('Não foi possível abrir o cadastro.'); }
    finally { setLoading(false); }
  };
  return (
    <>
      <button type="button" onClick={() => void start()} title="Criar conta do cliente no sistema" aria-label="Criar conta do cliente"
        style={{ height: 28, padding: compact ? '0 8px' : '0 10px', borderRadius: 6, background: 'var(--adm-bg-input)', border: '1px solid var(--adm-border)', color: 'var(--adm-text-title)', cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: '0.7rem', fontWeight: 700, whiteSpace: 'nowrap' }}>
        {loading ? <Loader2 size={13} className="spin" /> : <UserPlus size={13} />}{!compact && 'Criar conta'}
      </button>
      {open && plans && <NewClientWizard plans={plans} initial={initial} onClose={() => setOpen(false)} onCreated={async (masterId) => {
        setOpen(false);
        let added = 0;
        if (packageText) {
          try {
            const items = await marketplaceService.items();
            for (const it of items.filter(i => packageText.toLowerCase().includes(i.name.toLowerCase()))) { if (await avatarService.addTemplate(masterId, it.id)) added += 1; }
          } catch { /* a conta já foi criada; os avatares podem ser adicionados na ficha dela */ }
        }
        toast.success(added ? `Conta criada com ${added} avatar(es) do Marketplace pendente(s) de configuração.` : 'Conta criada. Ela já aparece em Clientes na Central de Gestão.');
      }} />}
    </>
  );
};
