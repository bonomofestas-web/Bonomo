// Troca de espaço de trabalho: a mesma lista no seletor de negócios e dentro da Gestão.
// Um clique leva direto ao destino. Quem tem a Gestão vê o sistema da F5 e a Gestão agrupados.
import React, { useState } from 'react';
import { ArrowLeftRight, Check } from 'lucide-react';
import { toast } from 'sonner';
import { spaceService, type MySpace } from '../../../services/spaceService';
import { purgeAllTenantStorage } from '../../../context/AdminStateContext';

export const workspaceHeading: React.CSSProperties = { fontSize: '0.58rem', textTransform: 'uppercase', color: '#94A3B8', fontWeight: 800, letterSpacing: '0.5px', padding: '2px 6px' };

interface Props {
  spaces: MySpace[];
  isPlatformAdmin: boolean;
  /** Espaço da conta F5 (o da Gestão) */
  platformSpaceId?: string | null;
  inGestao?: boolean;
  onGestao?: () => void;
  /** Abrir o sistema do espaço que já está ativo */
  onActiveSpace: () => void;
}

export const WorkspaceList: React.FC<Props> = ({ spaces, isPlatformAdmin, platformSpaceId, inGestao, onGestao, onActiveSpace }) => {
  const [switching, setSwitching] = useState<string | null>(null);
  const f5 = isPlatformAdmin ? spaces.find(s => s.spaceId === platformSpaceId) : undefined;
  const others = spaces.filter(s => s.spaceId !== f5?.spaceId && (inGestao || !s.isActive));

  const open = (s: MySpace) => {
    if (s.isActive) { onActiveSpace(); return; }
    setSwitching(s.spaceId);
    void spaceService.switchTo(s.spaceId, purgeAllTenantStorage, true)
      .catch((e: any) => { toast.error(e?.message || 'Não foi possível trocar de espaço.'); setSwitching(null); });
  };

  const row = (key: string, label: string, icon: React.ReactNode, current: boolean, onClick: () => void) => (
    <button key={key} type="button" disabled={switching !== null} onClick={onClick} aria-current={current || undefined}
      style={{ width: '100%', padding: '8px 10px', borderRadius: '8px', background: current ? 'rgba(var(--brand-rgb, 20, 169, 215), 0.2)' : 'transparent', border: current ? '1px solid var(--brand, #14A9D7)' : '1px solid transparent', color: current ? 'var(--brand, #14A9D7)' : '#FFFFFF', fontSize: '0.85rem', fontWeight: current ? 700 : 500, textAlign: 'left', cursor: switching ? 'wait' : 'pointer', display: 'flex', alignItems: 'center', gap: '8px', opacity: switching && switching !== key ? 0.5 : 1, flexShrink: 0 }}>
      {icon}<span style={{ flex: 1, minWidth: 0, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{label}</span>
      {current && <Check size={14} />}
    </button>
  );
  const logo = <img src="/f5_mark.webp" alt="" style={{ width: 20, height: 20, objectFit: 'contain', flexShrink: 0 }} />;
  const gestao = isPlatformAdmin && onGestao && row('gestao', 'Gestão', logo, Boolean(inGestao), onGestao);

  return (
    <>
      {f5 ? (
        <>
          <div style={workspaceHeading}>{f5.name}</div>
          {row(f5.spaceId, f5.name, logo, f5.isActive && !inGestao, () => open(f5))}
          {gestao}
          {others.length > 0 && <div style={{ ...workspaceHeading, marginTop: 4 }}>Outros espaços</div>}
        </>
      ) : (
        <>
          <div style={workspaceHeading}>Mudar de espaço de trabalho</div>
          {gestao}
        </>
      )}
      {others.map(s => row(s.spaceId, s.name, <ArrowLeftRight size={14} />, false, () => open(s)))}
    </>
  );
};
