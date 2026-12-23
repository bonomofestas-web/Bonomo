import React from 'react';
import { EmptyHint, Panel, SectionTitle } from './DashboardKpi';
import type { CallStats } from '../../../utils/dashboardToday';
import { formatClock } from '../../../services/callService';
import { DrillTarget } from './DrillDown';

const th: React.CSSProperties = { textAlign: 'left', fontSize: '0.68rem', fontWeight: 800, color: 'var(--adm-text-muted)', padding: '6px 8px', textTransform: 'uppercase' };
const td: React.CSSProperties = { fontSize: '0.8rem', padding: '7px 8px', borderTop: '1px solid var(--adm-border)', color: 'var(--adm-text-title)', fontVariantNumeric: 'tabular-nums' };

const Big: React.FC<{ label: string; value: string; sub?: string; k?: string }> = ({ label, value, sub, k }) => (
  <div style={{ flex: '1 1 130px', minWidth: 120 }}>
    <div style={{ fontSize: '0.68rem', fontWeight: 800, color: 'var(--adm-text-muted)', textTransform: 'uppercase' }}>{label}</div>
    <div style={{ fontSize: '1.5rem', fontWeight: 800, color: 'var(--adm-text-title)', fontVariantNumeric: 'tabular-nums' }}><DrillTarget k={k && value !== '0' ? k : undefined}>{value}</DrillTarget></div>
    {sub && <div style={{ fontSize: '0.7rem', color: 'var(--adm-text-muted)' }}>{sub}</div>}
  </div>
);

/** Ligações pelo F5 no período: números gerais e, conforme a aba, por funil ou por pessoa. */
export const CallStatsPanel: React.FC<{ stats: CallStats; by: 'funnel' | 'person'; nameOf: (id: string) => string }> = ({ stats, by, nameOf }) => {
  const rows = by === 'funnel' ? stats.byFunnel : stats.byPerson;
  return (
    <Panel>
      <SectionTitle hint="Ligações feitas pelo F5 no período">Ligações</SectionTitle>
      {stats.total === 0 ? <EmptyHint>Nenhuma ligação pelo F5 neste período.</EmptyHint> : (
        <>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 16, marginBottom: 14 }}>
            <Big label="Feitas" value={String(stats.made)} k="d|calls|made" />
            <Big label="Recebidas" value={String(stats.received)} k="d|calls|received" />
            <Big label="Atendidas" value={String(stats.answered)} k="d|calls|answered" sub={`${stats.answered} de ${stats.total} ligações`} />
            <Big label="Tempo falado" value={formatClock(stats.seconds)} />
            <Big label="Média por ligação" value={formatClock(stats.avgSeconds)} />
          </div>
          {rows.length > 0 && (
            <div style={{ overflowX: 'auto' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                <thead><tr><th style={th}>{by === 'funnel' ? 'Funil' : 'Pessoa'}</th><th style={th}>Ligações</th><th style={th}>Atendidas</th><th style={th}>Tempo falado</th><th style={th}>Média</th></tr></thead>
                <tbody>
                  {rows.map(r => (
                    <tr key={r.id}>
                      <td style={td}>{nameOf(r.id)}</td>
                      <td style={td}><DrillTarget k={`d|calls|${by === 'funnel' ? 'funnel' : 'person'}:${r.id}`}>{r.count}</DrillTarget></td>
                      <td style={td}>{r.answered} de {r.count}</td>
                      <td style={td}>{formatClock(r.seconds)}</td>
                      <td style={td}>{r.answered ? formatClock(Math.round(r.seconds / r.answered)) : '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </Panel>
  );
};
