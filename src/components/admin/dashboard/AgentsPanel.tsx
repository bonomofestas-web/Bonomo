import React from 'react';
import { Bot } from 'lucide-react';
import { EmptyHint, Panel, SectionTitle } from './DashboardKpi';
import { DrillTarget } from './DrillDown';
import { BOT_COLOR } from '../aiAgents/AgentStatus';
import type { AgentRow } from '../../../hooks/useCommercialDashboardData';

const cell: React.CSSProperties = { display: 'flex', flexDirection: 'column', gap: '2px', minWidth: '120px' };
const big: React.CSSProperties = { fontSize: '1.3rem', fontWeight: 800, color: 'var(--adm-text-title)', fontVariantNumeric: 'tabular-nums' };
const lab: React.CSSProperties = { fontSize: '0.66rem', fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.04em', color: 'var(--adm-text-muted)' };

/** Agentes de IA, o básico do período: mensagens enviadas, leads com quem conversou e agendamentos que marcou. */
export const AgentsPanel: React.FC<{ agents: AgentRow[] }> = ({ agents }) => {
  const rows = agents.filter(a => a.messages > 0 || a.leadsTalked > 0 || a.booked > 0);
  return (
    <Panel>
      <SectionTitle hint="Mensagens enviadas, leads com quem conversou e agendamentos que o agente marcou no período">
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: '7px' }}><Bot size={16} color={BOT_COLOR} /> Agentes de IA</span>
      </SectionTitle>
      {rows.length === 0 ? <EmptyHint>Nenhuma atuação de agente de IA neste período.</EmptyHint> : (
        <div style={{ display: 'grid', gap: '14px' }}>
          {rows.map(a => (
            <div key={a.id} style={{ display: 'flex', alignItems: 'center', gap: '28px', flexWrap: 'wrap', paddingBottom: '12px', borderBottom: '1px solid var(--adm-border)' }}>
              <div style={{ minWidth: '160px', fontWeight: 800, color: 'var(--adm-text-title)', display: 'inline-flex', alignItems: 'center', gap: '8px' }}><Bot size={15} color={BOT_COLOR} />{a.name}</div>
              <div style={cell}><span style={big}>{a.messages.toLocaleString('pt-BR')}</span><span style={lab}>Mensagens enviadas</span></div>
              <div style={cell}><span style={big}>{a.leadsTalked.toLocaleString('pt-BR')}</span><span style={lab}>Leads conversados</span></div>
              <div style={cell}>
                <span style={big}><DrillTarget k={a.booked > 0 ? `sdr|${a.id}|booked` : undefined}>{a.booked.toLocaleString('pt-BR')}</DrillTarget></span>
                <span style={lab}>Agendamentos marcados</span>
              </div>
              <div style={cell}><span style={big}>{a.bookedDone.toLocaleString('pt-BR')}</span><span style={lab}>Já realizados</span></div>
            </div>
          ))}
        </div>
      )}
    </Panel>
  );
};
