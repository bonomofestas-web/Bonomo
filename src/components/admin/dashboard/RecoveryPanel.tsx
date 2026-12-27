import React from 'react';
import { RotateCcw } from 'lucide-react';
import { EmptyHint, Panel, SectionTitle } from './DashboardKpi';
import { DrillTarget } from './DrillDown';
import { Avatar } from './TeamPodiums';
import { AiTag } from './AiTag';
import { BOT_COLOR } from '../aiAgents/AgentStatus';
import type { RecoveryData } from '../../../hooks/useCommercialDashboardData';

const cell: React.CSSProperties = { display: 'flex', flexDirection: 'column', gap: '2px', minWidth: '120px' };
const big: React.CSSProperties = { fontSize: '1.3rem', fontWeight: 800, color: 'var(--adm-text-title)', fontVariantNumeric: 'tabular-nums' };
const lab: React.CSSProperties = { fontSize: '0.66rem', fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.04em', color: 'var(--adm-text-muted)' };
const th: React.CSSProperties = { textAlign: 'right', padding: '8px 10px', fontSize: '0.66rem', fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.04em', color: 'var(--adm-text-muted)', borderBottom: '1px solid var(--adm-border)', whiteSpace: 'nowrap' };
const td: React.CSSProperties = { padding: '10px', fontSize: '0.8rem', color: 'var(--adm-text-title)', borderBottom: '1px solid var(--adm-border)', textAlign: 'right', fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' };

const Num: React.FC<{ value: number; k: string; label: string; color?: string }> = ({ value, k, label, color }) => (
  <div style={cell}>
    <span style={{ ...big, color: color || big.color }}><DrillTarget k={value > 0 ? k : undefined}>{value.toLocaleString('pt-BR')}</DrillTarget></span>
    <span style={lab}>{label}</span>
  </div>
);

/** Recuperação: lead de antes do período, parado há 7 dias ou mais, que voltou a conversar, e o que aconteceu depois. */
export const RecoveryPanel: React.FC<{ data: RecoveryData }> = ({ data }) => (
  <Panel>
    <SectionTitle hint="Recuperado = lead de antes do período, 7 dias ou mais sem escrever, que voltou a conversar. O crédito é de quem mandou a última mensagem antes da volta ou, se ninguém mandou, de quem respondeu">
      <span style={{ display: 'inline-flex', alignItems: 'center', gap: '7px' }}><RotateCcw size={16} /> Recuperações</span>
    </SectionTitle>
    {data.total === 0 ? <EmptyHint>Nenhum lead de antes do período voltou a conversar depois de 7 dias parado.</EmptyHint> : (
      <>
        <div style={{ display: 'flex', gap: '28px', flexWrap: 'wrap', marginBottom: '16px' }}>
          <Num value={data.total} k="rec|all" label="Retornos no período" />
          <Num value={data.byTeam} k="rec|team" label="Com mensagem nossa antes" />
          <Num value={data.alone} k="rec|alone" label="Voltaram por conta própria" />
        </div>
        <div style={{ ...lab, marginBottom: '8px' }}>O que aconteceu com os recuperados</div>
        <div style={{ display: 'flex', gap: '28px', flexWrap: 'wrap', marginBottom: '16px' }}>
          <Num value={data.advanced} k="rec|moved" label="Andaram no funil" />
          <Num value={data.scheduled} k="rec|sched" label="Agendaram" color="#10B981" />
          <Num value={data.won} k="rec|won" label="Fecharam" color="#10B981" />
          <Num value={data.lost} k="rec|lost" label="Foram para perdido" />
          <Num value={data.open} k="rec|open" label="Em aberto" />
        </div>
        <div style={{ fontSize: '0.72rem', color: 'var(--adm-text-muted)', marginBottom: '14px' }}>Perdido também é resposta: um não é melhor que um talvez.</div>
        <div style={{ ...lab, marginBottom: '4px' }}>Quem mais recuperou</div>
        {data.ranking.length === 0 ? <EmptyHint>Nenhuma recuperação com mensagem da equipe ou do avatar nas 24 horas antes da volta.</EmptyHint> : (
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', minWidth: '520px' }}>
              <thead><tr><th style={{ ...th, textAlign: 'left' }}>Quem</th><th style={th}>Recuperações</th><th style={th}>Agendaram</th><th style={th}>Fecharam</th><th style={th}>Perdidos</th></tr></thead>
              <tbody>
                {data.ranking.map(r => (
                  <tr key={r.id}>
                    <td style={{ ...td, textAlign: 'left', fontWeight: 700 }}><span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}><Avatar name={r.name} url={r.avatarUrl} size={26} ring={r.isAgent ? BOT_COLOR : undefined} />{r.name}{r.isAgent && <AiTag />}</span></td>
                    <td style={td}><DrillTarget k={`rec|p:${r.id}`}><strong>{r.recoveries}</strong></DrillTarget></td>
                    <td style={td}>{r.scheduled}</td><td style={td}>{r.won}</td><td style={td}>{r.lost}</td>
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
