import React from 'react';
import { DeltaBadge, EmptyHint, Panel, SectionTitle, formatMinutes } from './DashboardKpi';
import { pctDelta } from '../../../utils/dashboardPeriod';
import { getGoalStatus } from '../../../utils/goalStatus';
import type { CollaboratorRow } from '../../../hooks/useCommercialDashboardData';
import { CollaboratorIdentity } from './CollaboratorIdentity';
import { DrillTarget } from './DrillDown';

const formatHours = (minutes: number | null): string => {
  if (minutes === null) return '—';
  const h = Math.floor(minutes / 60);
  const m = Math.round(minutes % 60);
  return h > 0 ? `${h}h ${String(m).padStart(2, '0')}min` : `${m}min`;
};

const tmaColor = (value: number | null, target: number | null): string => {
  if (value === null || !target) return '#64748B';
  if (value <= target) return '#10B981';
  if (value <= target * 1.5) return '#F59E0B';
  return '#EF4444';
};

const th: React.CSSProperties = {
  textAlign: 'left', padding: '8px 10px', fontSize: '0.66rem', fontWeight: 800, textTransform: 'uppercase',
  letterSpacing: '0.04em', color: 'var(--adm-text-muted)', borderBottom: '1px solid var(--adm-border)', whiteSpace: 'nowrap',
};
const td: React.CSSProperties = {
  padding: '10px', fontSize: '0.78rem', color: 'var(--adm-text-title)', borderBottom: '1px solid var(--adm-border)',
  fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap',
};

// Quem não tem nenhum dado no período não aparece (enquanto a presença carrega, mostra todos).
const hasData = (r: CollaboratorRow) => r.conversations > 0 || r.messages > 0 || r.avgResponseMinutes !== null || (r.activeMinutes ?? 0) > 0 || r.deliveries > 0 || r.goalPct !== null;

export const CollaboratorRadar: React.FC<{ rows: CollaboratorRow[]; loadingPresence: boolean; truncated?: boolean; usageStartDay?: string | null }> = ({ rows: allRows, loadingPresence, usageStartDay }) => {
  const rows = loadingPresence ? allRows : allRows.filter(hasData);
  return (

  <Panel>
    <SectionTitle hint={usageStartDay ? `Tempo online = sistema aberto, medido desde ${usageStartDay.split('-').reverse().join('/')}. Antes disso é indefinido.` : 'Tempo online ainda não começou a ser medido. Antes da medição é indefinido.'}>Radar da equipe</SectionTitle>
    {rows.length === 0 ? (
      <EmptyHint>Nenhum SDR ou Closer ativo no escopo.</EmptyHint>
    ) : (
      <div style={{ overflowX: 'auto' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse', minWidth: '820px' }}>
          <thead>
            <tr>
              <th style={th}>Colaborador</th>
              <th style={th}>Conversas</th>
              <th style={th}>Mensagens</th>
              <th style={th}>TMA</th>
              <th style={th}>Tempo online</th>
              <th style={th}>Entregas</th>
              <th style={{ ...th, width: '28%' }}>Meta individual</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(r => {
              const status = getGoalStatus(r.goalPct);
              const color = tmaColor(r.avgResponseMinutes, r.responseTarget);
              return (
                <tr key={r.id}>
                  <td style={td}>
                    <CollaboratorIdentity name={r.name} role={r.role} />
                  </td>
                  <td style={td}>
                    {loadingPresence ? '...' : <DrillTarget k={r.conversations > 0 && !r.isAgent ? `conv|${r.id}` : undefined}><strong>{r.conversations}</strong></DrillTarget>}
                    {!loadingPresence && r.activeDays > 0 && (
                      <div style={{ fontSize: '0.66rem', color: 'var(--adm-text-muted)' }}>
                        {(Math.round((r.conversations / r.activeDays) * 10) / 10).toLocaleString('pt-BR')}/dia
                      </div>
                    )}
                  </td>
                  <td style={td}>
                    {loadingPresence ? '...' : <DrillTarget k={r.messages > 0 && !r.isAgent ? `msgs|${r.id}` : undefined}><strong>{r.messages}</strong></DrillTarget>}
                    {!loadingPresence && r.activeDays > 0 && (
                      <div style={{ fontSize: '0.66rem', color: 'var(--adm-text-muted)' }}>
                        {(Math.round((r.messages / r.activeDays) * 10) / 10).toLocaleString('pt-BR')}/dia
                      </div>
                    )}
                  </td>
                  <td style={td}>
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontWeight: 700 }}>
                      <span style={{ width: '8px', height: '8px', borderRadius: '50%', background: color }} />
                      <DrillTarget k={r.avgResponseMinutes !== null ? `resp|${r.id}` : undefined}>{formatMinutes(r.avgResponseMinutes)}</DrillTarget>
                    </span>
                    {r.responseTarget ? (
                      <div style={{ fontSize: '0.66rem', color: 'var(--adm-text-muted)' }}>meta {formatMinutes(r.responseTarget)}</div>
                    ) : null}
                    <div title="Média de qualquer mensagem respondida (só comercial)" style={{ fontSize: '0.66rem', color: 'var(--adm-text-muted)' }}>
                      média geral {formatMinutes(r.avgReplyMinutes)}
                    </div>
                    {r.avgResponseMinutes !== null && r.avgResponsePrev !== null && (
                      <DeltaBadge pct={pctDelta(r.avgResponseMinutes, r.avgResponsePrev)} lowerIsBetter />
                    )}
                  </td>
                  <td style={td}>
                    {loadingPresence ? '...' : r.isAgent ? <span style={{ color: 'var(--adm-text-muted)' }}>—</span> : r.activeMinutes === null ? <span title="Sem medição neste período" style={{ color: 'var(--adm-text-muted)' }}>indefinido</span> : formatHours(r.activeMinutes)}
                    {!loadingPresence && r.activeDays > 0 && (
                      <div style={{ fontSize: '0.66rem', color: 'var(--adm-text-muted)' }}>
                        {r.activeDays} {r.activeDays === 1 ? 'dia' : 'dias'} com atividade
                      </div>
                    )}
                  </td>
                  <td style={td}>
                    <DrillTarget k={r.deliveries > 0 ? (r.deliveriesLabel === 'fechamentos' ? `closer|${r.id}` : `sdr|${r.id}|booked`) : undefined}><strong>{r.deliveries}</strong></DrillTarget>{' '}
                    <span style={{ color: 'var(--adm-text-muted)', fontSize: '0.7rem' }}>{r.deliveriesLabel}</span>
                    <div><DeltaBadge pct={pctDelta(r.deliveries, r.deliveriesPrev)} hasCurrent={r.deliveries > 0} /></div>
                  </td>
                  <td style={td}>
                    {r.goalPct === null ? (
                      <span style={{ fontSize: '0.72rem', color: 'var(--adm-text-muted)' }}>Sem meta individual</span>
                    ) : (
                      <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                        <div style={{ flex: 1, height: '8px', borderRadius: '4px', background: 'var(--adm-bg-input)' }}>
                          <div style={{
                            width: `${Math.min(100, Math.max(0, r.goalPct))}%`, height: '100%', borderRadius: '4px',
                            background: status.color, transition: 'width 0.4s ease',
                          }} />
                        </div>
                        <span style={{ fontWeight: 800, color: status.color, minWidth: '40px', textAlign: 'right' }}>{r.goalPct}%</span>
                      </div>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    )}
  </Panel>
  );
};
