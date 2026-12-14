import React from 'react';
import { Switch } from '../../ui';
import { isLinkedToParent } from '../../../utils/funnelFamily';
import type { CommercialFunnel, FunnelDuplicateRuleConfig } from '../../../types/admin';

/** Ganho e perdido do subfunil: valem só nele ou também no funil principal. */
export const SubFunnelLinks: React.FC<{
  funnel: CommercialFunnel;
  parentName: string;
  onChange: (config: FunnelDuplicateRuleConfig) => void;
}> = ({ funnel, parentName, onChange }) => {
  const post = Boolean(funnel.isPostSale);
  const rows = [
    { kind: 'won' as const, key: '_linkWon', title: post ? 'Finalizado conta no principal' : 'Ganho conta no principal',
      on: post ? `Finalizar aqui também finaliza no ${parentName}, se os outros subfunis já terminaram.` : `Ganho aqui vai para o Ganho do ${parentName}.`,
      off: `Finalizar aqui vale só neste subfunil.` },
    { kind: 'lost' as const, key: '_linkLost', title: post ? 'Cancelado conta no principal' : 'Perdido conta no principal',
      on: post ? `Cancelar aqui ou no ${parentName} cancela nos dois.` : `Perdido aqui vai para o Perdido do ${parentName}.`,
      off: `Cancelar aqui vale só neste subfunil.` },
  ];
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8, borderTop: '1px solid var(--adm-border)', paddingTop: 8 }}>
      {rows.map(r => {
        const checked = isLinkedToParent(funnel, r.kind);
        return (
          <div key={r.key} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
            <span style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
              <span style={{ fontSize: '0.76rem', fontWeight: 700, color: 'var(--adm-text-title)' }}>{r.title}</span>
              <span style={{ fontSize: '0.7rem', color: 'var(--adm-text-muted)', lineHeight: 1.4 }}>{checked ? r.on : r.off}</span>
            </span>
            <Switch size="sm" checked={checked} onChange={(e) => onChange({ ...(funnel.duplicateRuleConfig as any), [r.key]: e.target.checked })} />
          </div>
        );
      })}
    </div>
  );
};
