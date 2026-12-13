import React from 'react';
import { Panel, SectionTitle, EmptyHint } from './DashboardKpi';
import { DrillTarget } from './DrillDown';
import type { OriginSplit } from '../../../hooks/useCommercialDashboardData';

const money = (v: number) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 });
const th: React.CSSProperties = { textAlign: 'right', padding: '8px 10px', fontSize: '0.66rem', fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.04em', color: 'var(--adm-text-muted)', borderBottom: '1px solid var(--adm-border)', whiteSpace: 'nowrap' };
const td: React.CSSProperties = { padding: '10px', fontSize: '0.8rem', color: 'var(--adm-text-title)', borderBottom: '1px solid var(--adm-border)', textAlign: 'right', fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' };

/** O que aconteceu no período, separado pela origem do lead, e a base antiga que foi trabalhada. */
export const OriginSplitPanel: React.FC<{ split: OriginSplit }> = ({ split }) => (
  <Panel>
    <SectionTitle hint="Do período = lead criado dentro do período. De meses anteriores = lead que já existia (remanescente)">O que aconteceu no período, por origem do lead</SectionTitle>
    <div style={{ overflowX: 'auto' }}>
      <table style={{ width: '100%', borderCollapse: 'collapse', minWidth: '560px' }}>
        <thead>
          <tr><th style={{ ...th, textAlign: 'left' }}>Número</th><th style={th}>Leads do período</th><th style={th}>Leads de meses anteriores</th><th style={th}>Total</th></tr>
        </thead>
        <tbody>
          {split.rows.map(r => {
            const fmt = (n: number, m?: number) => r.money ? money(m || 0) : n.toLocaleString('pt-BR');
            const key = (which: 'in' | 'before') => `org|${r.id}|${which}`;
            return (
              <tr key={r.id}>
                <td style={{ ...td, textAlign: 'left', fontWeight: 700 }}>{r.label}</td>
                <td style={td}><DrillTarget k={r.fromPeriod > 0 ? key('in') : undefined}><strong>{fmt(r.fromPeriod, r.moneyPeriod)}</strong></DrillTarget>{r.money && <span style={{ color: 'var(--adm-text-muted)', fontSize: '0.7rem' }}> · {r.fromPeriod}</span>}</td>
                <td style={td}><DrillTarget k={r.fromBefore > 0 ? key('before') : undefined}><strong>{fmt(r.fromBefore, r.moneyBefore)}</strong></DrillTarget>{r.money && <span style={{ color: 'var(--adm-text-muted)', fontSize: '0.7rem' }}> · {r.fromBefore}</span>}</td>
                <td style={td}>{r.money ? money((r.moneyPeriod || 0) + (r.moneyBefore || 0)) : (r.fromPeriod + r.fromBefore).toLocaleString('pt-BR')}{r.noLead > 0 && <div style={{ fontSize: '0.64rem', color: 'var(--adm-text-muted)' }}>{r.noLead} sem lead ligado</div>}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
    <div style={{ marginTop: '16px', paddingTop: '12px', borderTop: '1px solid var(--adm-border)' }}>
      <div style={{ fontSize: '0.66rem', fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.04em', color: 'var(--adm-text-muted)', marginBottom: '6px' }}>Base trabalhada</div>
      {split.base.total === 0 ? <EmptyHint>Nenhum lead de meses anteriores teve movimento neste período.</EmptyHint> : (
        <>
          <div style={{ fontSize: '0.84rem', color: 'var(--adm-text-title)', marginBottom: '8px' }}>
            <DrillTarget k="base|all"><strong>{split.base.total.toLocaleString('pt-BR')}</strong></DrillTarget> leads de meses anteriores tiveram conversa, agendamento ou venda no período.
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
            {split.base.byMonth.map(m => (
              <span key={m.label} style={{ padding: '4px 10px', borderRadius: '999px', border: '1px solid var(--adm-border)', fontSize: '0.74rem', color: 'var(--adm-text-muted)' }}>
                <strong style={{ color: 'var(--adm-text-title)' }}>{m.count}</strong> de {m.label}
              </span>
            ))}
          </div>
        </>
      )}
    </div>
  </Panel>
);
