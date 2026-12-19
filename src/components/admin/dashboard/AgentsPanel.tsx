import React from 'react';
import { Bot } from 'lucide-react';
import { EmptyHint, Panel, SectionTitle, formatBRL } from './DashboardKpi';
import { DrillTarget } from './DrillDown';
import { Avatar } from './TeamPodiums';
import { BOT_COLOR } from '../aiAgents/AgentStatus';
import type { AgentRow } from '../../../hooks/useCommercialDashboardData';

const big: React.CSSProperties = { fontSize: '1.3rem', fontWeight: 800, color: 'var(--adm-text-title)', fontVariantNumeric: 'tabular-nums' };
const lab: React.CSSProperties = { fontSize: '0.66rem', fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.04em', color: 'var(--adm-text-muted)' };

/** Time de agentes de IA: um cartão por agente, com o que ele entregou no período (agente não tem meta). */
export const AgentsPanel: React.FC<{ agents: AgentRow[] }> = ({ agents }) => {
  const rows = agents.filter(a => a.messages > 0 || a.leadsTalked > 0 || a.booked > 0 || a.participated > 0 || a.sales > 0);
  return (
    <Panel>
      <SectionTitle hint="O que cada agente entregou no período. Clique em um número para ver a lista">
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: '7px' }}><Bot size={16} color={BOT_COLOR} /> Time de agentes</span>
      </SectionTitle>
      {rows.length === 0 ? <EmptyHint>Nenhuma atuação de agente de IA neste período.</EmptyHint> : (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 340px), 1fr))', gap: '12px' }}>
          {rows.map(a => {
            const stats: [string, string, number, string?][] = [
              ['Mensagens enviadas', a.messages.toLocaleString('pt-BR'), 0],
              ['Leads conversados', a.leadsTalked.toLocaleString('pt-BR'), 0],
              ['Participações', a.participated.toLocaleString('pt-BR'), a.participated, 'participated'],
              ['Agendamentos marcados', a.booked.toLocaleString('pt-BR'), a.booked, 'booked'],
              ['Já realizados', a.bookedDone.toLocaleString('pt-BR'), a.bookedDone, 'done'],
              ['Vendas com participação', a.sales.toLocaleString('pt-BR'), a.sales, 'sales'],
              ['Faturamento dessas vendas', formatBRL(a.revenue), a.sales, 'revenue'],
            ];
            return (
              <div key={a.id} style={{ border: '1px solid var(--adm-border)', borderRadius: '12px', padding: '14px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                  <Avatar name={a.name} url={a.avatarUrl} size={40} ring={BOT_COLOR} />
                  <div>
                    <div style={{ fontWeight: 800, color: 'var(--adm-text-title)' }}>{a.name}</div>
                    <div style={lab}>Agente de IA</div>
                  </div>
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(130px, 1fr))', gap: '12px' }}>
                  {stats.map(([label, value, count, key]) => (
                    <div key={label} style={{ display: 'flex', flexDirection: 'column', gap: '2px' }}>
                      <span style={big}><DrillTarget k={key && count > 0 ? `agent|${a.id}|${key}` : undefined}>{value}</DrillTarget></span>
                      <span style={lab}>{label}</span>
                    </div>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </Panel>
  );
};
