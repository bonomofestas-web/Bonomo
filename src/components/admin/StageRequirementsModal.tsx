import React, { useEffect, useState } from 'react';
import { AlertTriangle, X } from 'lucide-react';

interface Blocked { leadId: string; leadName: string; stageName: string; missing: Array<{ key: string; label: string }>; mode?: 'leave' }

/**
 * Janela "Faltam dados para avançar": aparece quando a etapa de destino exige dados que o lead ainda não tem.
 * "Preencher" abre a ficha do lead com os campos pendentes em vermelho.
 */
export const StageRequirementsModal: React.FC<{ onFill: (leadId: string) => void }> = ({ onFill }) => {
  const [blocked, setBlocked] = useState<Blocked | null>(null);
  useEffect(() => {
    const onBlocked = (e: Event) => setBlocked((e as CustomEvent<Blocked>).detail);
    window.addEventListener('f5:stage-blocked', onBlocked);
    return () => window.removeEventListener('f5:stage-blocked', onBlocked);
  }, []);
  if (!blocked) return null;

  const fill = () => {
    const b = blocked;
    setBlocked(null);
    onFill(b.leadId);
    // a ficha ainda está abrindo: repete o aviso por um instante para ela pegar os campos pendentes
    [150, 600, 1500].forEach(ms => setTimeout(() => window.dispatchEvent(new CustomEvent('f5:highlight-lead-fields', { detail: { leadId: b.leadId, keys: b.missing.map(m => m.key) } })), ms));
  };

  return (
    <div onClick={() => setBlocked(null)} style={{ position: 'fixed', inset: 0, zIndex: 10050, background: 'rgba(15,23,42,0.5)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }}>
      <div role="dialog" aria-modal="true" onClick={e => e.stopPropagation()} style={{ width: '100%', maxWidth: 420, background: 'var(--adm-bg-card, #fff)', border: '1px solid var(--adm-border, #E2E8F0)', borderRadius: 16, boxShadow: '0 24px 60px rgba(0,0,0,0.3)', padding: 20, display: 'flex', flexDirection: 'column', gap: 14 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <span style={{ width: 34, height: 34, borderRadius: 10, display: 'grid', placeItems: 'center', background: 'rgba(239,68,68,0.12)', color: '#EF4444' }}><AlertTriangle size={18} /></span>
          <div style={{ flex: 1, fontWeight: 800, fontSize: '0.95rem', color: 'var(--adm-text-title)' }}>Faltam dados para avançar</div>
          <button type="button" aria-label="Fechar" onClick={() => setBlocked(null)} style={{ background: 'transparent', border: 'none', cursor: 'pointer', color: 'var(--adm-text-muted)' }}><X size={16} /></button>
        </div>
        <div style={{ fontSize: '0.82rem', color: 'var(--adm-text-body)', lineHeight: 1.45 }}>
          <strong>{blocked.leadName}</strong> não pode {blocked.mode === 'leave' ? 'sair de' : 'ir para'} <strong>{blocked.stageName}</strong> enquanto estes dados não forem preenchidos:
        </div>
        <ul style={{ margin: 0, paddingLeft: 18, display: 'flex', flexDirection: 'column', gap: 4, fontSize: '0.82rem', fontWeight: 700, color: '#EF4444' }}>
          {blocked.missing.map(m => <li key={m.key}>{m.label}</li>)}
        </ul>
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
          <button type="button" onClick={() => setBlocked(null)} style={{ padding: '8px 14px', borderRadius: 10, border: '1px solid var(--adm-border)', background: 'transparent', color: 'var(--adm-text-body)', fontWeight: 600, cursor: 'pointer' }}>Cancelar</button>
          <button type="button" className="adm-btn-primary" onClick={fill} style={{ padding: '8px 16px', borderRadius: 10, border: 'none', background: 'var(--adm-accent, #6366F1)', color: '#fff', fontWeight: 800, cursor: 'pointer' }}>Preencher</button>
        </div>
      </div>
    </div>
  );
};
