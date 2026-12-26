import React, { useEffect, useState } from 'react';
import { SmartVenueLogo } from '../common/SmartVenueLogo';
import { Building2, Layers } from 'lucide-react';
import { spaceService, type MySpace } from '../../services/spaceService';

/** Workspaces da pessoa (para resumo e uso da conta). Sem resposta, lista vazia. */
export const useMySpaces = () => {
  const [spaces, setSpaces] = useState<MySpace[] | null>(null);
  useEffect(() => {
    let alive = true;
    spaceService.mySpaces().then(s => { if (alive) setSpaces(s); }).catch(() => { if (alive) setSpaces([]); });
    return () => { alive = false; };
  }, []);
  return spaces;
};

interface Unit { id: string; name: string; logoUrl?: string; logoBackground?: 'auto' | 'dark' | 'light' }

/**
 * Cada workspace com os negócios dentro. No workspace aberto valem os negócios que a pessoa enxerga;
 * nos outros, o banco só lista para o responsável principal.
 */
export const AccountWorkspaces: React.FC<{ spaces: MySpace[] | null; venues: Unit[]; avatarFor: (url?: string, name?: string) => string }> = ({ spaces, venues, avatarFor }) => {
  const [others, setOthers] = useState<Record<string, Unit[]>>({});
  useEffect(() => {
    let alive = true;
    (spaces || []).filter(s => !s.isActive && s.role === 'master').forEach(s => {
      spaceService.units(s.spaceId).then(u => { if (alive) setOthers(prev => ({ ...prev, [s.spaceId]: u })); }).catch(() => {});
    });
    return () => { alive = false; };
  }, [spaces]);

  if (!spaces) return <div style={{ fontSize: '0.8rem', color: 'var(--adm-text-muted)' }}>Carregando workspaces...</div>;
  // sem lista de workspaces (conta demo ou falha): mostra o atual com os negócios
  const list = spaces.length ? spaces : [{ spaceId: 'atual', name: 'Workspace atual', isActive: true, role: '' } as MySpace];
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      {list.map(s => {
        const units: Unit[] | undefined = s.isActive ? venues : others[s.spaceId];
        return (
          <div key={s.spaceId} style={{ border: '1px solid var(--adm-border)', borderRadius: 14, overflow: 'hidden' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '10px 14px', background: 'var(--adm-bg-input)', flexWrap: 'wrap' }}>
              <Layers size={16} color="var(--adm-accent)" />
              <strong style={{ fontSize: '0.9rem', color: 'var(--adm-text-title)' }}>{s.name}</strong>
              {s.isActive && <span style={{ fontSize: '0.62rem', fontWeight: 800, textTransform: 'uppercase', color: '#059669', border: '1px solid rgba(5,150,105,0.4)', borderRadius: 999, padding: '1px 7px' }}>Em uso</span>}
              <span style={{ marginLeft: 'auto', fontSize: '0.72rem', fontWeight: 700, color: 'var(--adm-text-muted)' }}>{units ? `${units.length} ${units.length === 1 ? 'negócio' : 'negócios'}` : ''}</span>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(200px, 1fr))', gap: 10, padding: 12 }}>
              {(units || []).map(v => (
                <div key={v.id} style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
                  {v.logoUrl ? <SmartVenueLogo src={v.logoUrl} alt={v.name} background={v.logoBackground} size={40} borderRadius={10} />
                    : <img src={avatarFor(undefined, v.name)} alt="" style={{ width: 40, height: 40, borderRadius: 10, flexShrink: 0 }} />}
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontSize: '0.82rem', fontWeight: 800, color: 'var(--adm-text-title)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }} title={v.name}>{v.name}</div>
                    <div style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: '0.68rem', color: 'var(--adm-text-muted)', fontWeight: 600 }}><Building2 size={11} /> Negócio</div>
                  </div>
                </div>
              ))}
              {!units?.length && <span style={{ fontSize: '0.76rem', color: 'var(--adm-text-muted)' }}>{units ? 'Nenhum negócio.' : 'Entre neste workspace para ver os negócios.'}</span>}
            </div>
          </div>
        );
      })}
    </div>
  );
};
