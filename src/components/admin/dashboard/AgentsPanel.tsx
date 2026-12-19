import React from 'react';
import { Bot } from 'lucide-react';
import { EmptyHint, Panel, formatBRL } from './DashboardKpi';
import { DrillTarget } from './DrillDown';
import { Avatar } from './TeamPodiums';
import { BOT_COLOR } from '../aiAgents/AgentStatus';
import type { AgentRow } from '../../../hooks/useCommercialDashboardData';

const big: React.CSSProperties = { fontSize: '1.3rem', fontWeight: 800, color: 'var(--adm-text-title)', fontVariantNumeric: 'tabular-nums' };
const muted: React.CSSProperties = { fontSize: '0.7rem', fontWeight: 600, color: 'var(--adm-text-muted)' };

/** Agentes de IA no mesmo formato dos cartões da equipe (agente não tem meta). */
export const AgentsPanel: React.FC<{ agents: AgentRow[] }> = ({ agents }) => {
  const rows = agents.filter(a => a.messages > 0 || a.leadsTalked > 0 || a.apptsIn > 0 || a.sales > 0);
  if (rows.length === 0) return <Panel><EmptyHint>Nenhuma atuação de agente de IA neste período.</EmptyHint></Panel>;
  const share = (part: number, total: number) => (total ? `de ${total.toLocaleString('pt-BR')} · ${Math.round((part / total) * 100)}%` : 'nenhum no período');
  const figure = (label: string, value: string, extra?: string, k?: string) => (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '2px', minWidth: 0 }}>
      <span style={muted}>{label}</span>
      <span style={big}><DrillTarget k={k}>{value}</DrillTarget></span>
      {extra && <span style={muted}>{extra}</span>}
    </div>
  );
  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 420px), 1fr))', gap: '16px' }}>
      {rows.map(a => (
        <Panel key={a.id} style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <Avatar name={a.name} url={a.avatarUrl} size={40} ring={BOT_COLOR} />
            <div>
              <div style={{ fontSize: '0.92rem', fontWeight: 800, color: 'var(--adm-text-title)' }}>{a.name}</div>
              <div style={{ ...muted, display: 'flex', alignItems: 'center', gap: '4px' }}><Bot size={13} color={BOT_COLOR} /> Agente de IA</div>
            </div>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '12px' }}>
            {figure('Mensagens enviadas', a.messages.toLocaleString('pt-BR'))}
            {figure('Leads conversados', a.leadsTalked.toLocaleString('pt-BR'))}
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: '12px', paddingTop: '12px', borderTop: '1px solid var(--adm-border)' }}>
            {figure('Participou de agendamentos', a.apptsIn.toLocaleString('pt-BR'), share(a.apptsIn, a.apptsTotal), a.apptsIn ? `agent|${a.id}|appts` : undefined)}
            {figure('Participou de vendas', a.sales.toLocaleString('pt-BR'), share(a.sales, a.salesTotal), a.sales ? `agent|${a.id}|sales` : undefined)}
            {figure('Faturamento dessas vendas', formatBRL(a.revenue), undefined, a.sales ? `agent|${a.id}|revenue` : undefined)}
          </div>
        </Panel>
      ))}
    </div>
  );
};
