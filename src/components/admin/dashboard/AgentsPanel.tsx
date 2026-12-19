import React from 'react';
import { Bot } from 'lucide-react';
import { EmptyHint, Panel, formatBRL, formatMinutes } from './DashboardKpi';
import { DrillTarget } from './DrillDown';
import { Avatar } from './TeamPodiums';
import { BOT_COLOR } from '../aiAgents/AgentStatus';
import type { AgentRow } from '../../../hooks/useCommercialDashboardData';

const big: React.CSSProperties = { fontSize: '1.3rem', fontWeight: 800, color: 'var(--adm-text-title)', fontVariantNumeric: 'tabular-nums' };
const muted: React.CSSProperties = { fontSize: '0.7rem', fontWeight: 600, color: 'var(--adm-text-muted)' };

const section: React.CSSProperties = { display: 'flex', flexDirection: 'column', gap: '8px', paddingTop: '12px', borderTop: '1px solid var(--adm-border)' };
const three: React.CSSProperties = { display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: '12px' };
const heading: React.CSSProperties = { fontSize: '0.78rem', fontWeight: 800, color: 'var(--adm-text-title)' };

/** Agentes de IA no mesmo formato dos cartões da equipe (agente não tem meta). */
export const AgentsPanel: React.FC<{ agents: AgentRow[] }> = ({ agents }) => {
  const rows = agents.filter(a => a.messages > 0 || a.leadsTalked > 0 || a.own.total > 0 || a.part.total > 0 || a.sales > 0);
  if (rows.length === 0) return <Panel><EmptyHint>Nenhuma atuação de agente de IA neste período.</EmptyHint></Panel>;
  const share = (total: number) => `de ${total.toLocaleString('pt-BR')} marcados no período`;
  const of = (part: number, total: number) => (total ? `de ${total.toLocaleString('pt-BR')} · ${Math.round((part / total) * 100)}%` : 'nenhum no período');
  const drill = (a: AgentRow, what: string, n: number) => (n ? `agent|${a.id}|${what}` : undefined);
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
          <div style={{ ...section, ...three }}>
            {figure('1ª resposta (típico)', formatMinutes(a.firstMinutes))}
            {figure('Tempo de resposta (típico)', formatMinutes(a.replyMinutes))}
          </div>
          {(['own', 'part'] as const).map(key => {
            const o = a[key];
            return (
              <div key={key} style={section}>
                <span style={heading}>{key === 'own' ? 'Agendamentos do agente' : 'Participação em agendamentos de outros'}</span>
                <span style={muted}><DrillTarget k={drill(a, key, o.total)}>{o.total.toLocaleString('pt-BR')}</DrillTarget> {share(a.apptsTotal)}</span>
                <div style={three}>
                  {figure('Compareceram', o.done.toLocaleString('pt-BR'), undefined, drill(a, `${key}-done`, o.done))}
                  {figure('Não compareceram', o.noShow.toLocaleString('pt-BR'), undefined, drill(a, `${key}-noshow`, o.noShow))}
                  {figure('Sem resultado', o.pending.toLocaleString('pt-BR'), undefined, drill(a, `${key}-pending`, o.pending))}
                </div>
              </div>
            );
          })}
          <div style={{ ...section, ...three }}>
            {figure('Participou de vendas', a.sales.toLocaleString('pt-BR'), of(a.sales, a.salesTotal), a.sales ? `agent|${a.id}|sales` : undefined)}
            {figure('Faturamento dessas vendas', formatBRL(a.revenue), undefined, a.sales ? `agent|${a.id}|revenue` : undefined)}
          </div>
        </Panel>
      ))}
    </div>
  );
};
