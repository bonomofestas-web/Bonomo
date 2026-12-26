import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import { ScrollText } from 'lucide-react';
import { useAdminState } from '../../../context/AdminStateContext';
import { useAgentSnapshot } from './agentStore';
import { FunnelRulesSheet } from './FunnelRulesSheet';
import type { CommercialFunnel } from '../../../types/admin';

/**
 * Botão "Regras" do funil: a folha visual, para toda a equipe, de como o avatar trabalha nele
 * (montada a partir de commercial_funnels.agent_rules, então acompanha a configuração). Dá para imprimir.
 */
const Sheet: React.FC<{ funnel: CommercialFunnel; agents: Array<{ id: string; name: string; avatarUrl: string }>; onClose: () => void }> = ({ funnel, agents, onClose }) => {
  const { collaborators } = useAdminState() as any;
  const releasedNames = (funnel.agentRules?.intervener_ids || []).map(id => (collaborators || []).find((c: any) => c.id === id)?.name).filter(Boolean) as string[];
  const print = () => {
    document.body.classList.add('f5-printing-rules');
    window.addEventListener('afterprint', () => document.body.classList.remove('f5-printing-rules'), { once: true });
    window.print();
  };
  return createPortal(
    <div className="f5-rules-root" onClick={onClose} style={{ position: 'fixed', inset: 0, zIndex: 100200, background: 'rgba(2,6,23,0.7)', display: 'flex', justifyContent: 'center', alignItems: 'flex-start', padding: 16, overflowY: 'auto' }}>
      <style>{`@media print {
        @page { size: A4; margin: 8mm; }
        body.f5-printing-rules > *:not(.f5-rules-root) { display: none !important; }
        body.f5-printing-rules, body.f5-printing-rules .f5-rules-root { position: static !important; overflow: visible !important; background: #fff !important; padding: 0 !important; height: auto !important; }
        body.f5-printing-rules .f5-rules-sheet { box-shadow: none !important; zoom: 0.84; }
        body.f5-printing-rules .f5-rules-actions { display: none !important; }
        .f5-rules-root * { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
      }`}</style>
      <div role="dialog" aria-modal="true" aria-label="Regras do avatar" onClick={e => e.stopPropagation()} style={{ width: '100%', maxWidth: 760 }}>
        <FunnelRulesSheet funnel={funnel} agents={agents} releasedNames={releasedNames} onClose={onClose} onPrint={print} />
      </div>
    </div>,
    document.body,
  );
};

/** Aparece para todos, em funil que tem avatar. */
export const FunnelRulesButton: React.FC<{ funnelId?: string | null; style?: React.CSSProperties }> = ({ funnelId, style }) => {
  const { funnels } = useAdminState() as any;
  const { agents } = useAgentSnapshot();
  const [open, setOpen] = useState(false);
  const funnel = (funnels || []).find((f: CommercialFunnel) => f.id === funnelId);
  const linked = agents.filter(a => a.active && a.funnelIds.includes(funnelId || ''));
  if (!funnel || !linked.length) return null;
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} title="Como o avatar trabalha neste funil" style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 6, height: 32, padding: '0 12px', borderRadius: 8, border: '1px solid rgba(124,58,237,0.45)', background: 'rgba(124,58,237,0.10)', color: '#7C3AED', fontSize: '0.76rem', fontWeight: 800, cursor: 'pointer', fontFamily: 'inherit', whiteSpace: 'nowrap', flexShrink: 0, ...style }}>
        <ScrollText size={14} /> Regras
      </button>
      {open && <Sheet funnel={funnel} agents={linked} onClose={() => setOpen(false)} />}
    </>
  );
};
