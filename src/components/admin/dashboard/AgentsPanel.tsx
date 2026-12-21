import React, { useRef, useState } from 'react';
import { Bot, ChevronRight, CircleHelp } from 'lucide-react';
import { EmptyHint, Panel, formatBRL, formatMinutes } from './DashboardKpi';
import { DrillTarget } from './DrillDown';
import { Avatar } from './TeamPodiums';
import { BOT_COLOR } from '../aiAgents/AgentStatus';
import { PopoverPanel } from '../../ui/Popover';
import { Cfg, useDashEdit } from './DashEdit';
import type { AgentRow } from '../../../hooks/useCommercialDashboardData';

const big: React.CSSProperties = { fontSize: '1.3rem', fontWeight: 800, color: 'var(--adm-text-title)', fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' };
const muted: React.CSSProperties = { fontSize: '0.7rem', fontWeight: 600, color: 'var(--adm-text-muted)', whiteSpace: 'nowrap' };
const section: React.CSSProperties = { paddingTop: '12px', borderTop: '1px solid var(--adm-border)' };
const two: React.CSSProperties = { display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '12px' };
const table: React.CSSProperties = { display: 'grid', gridTemplateColumns: 'minmax(0, 1.5fr) repeat(4, minmax(0, 1fr))', alignItems: 'center' };
const cell: React.CSSProperties = { textAlign: 'right', padding: '9px 0', borderTop: '1px solid var(--adm-border)' };

/** Círculo com "?" que explica como o número é calculado. */
const Help: React.FC<{ title: string; text: string; color?: string }> = ({ title, text, color = 'var(--adm-text-muted)' }) => {
  const ref = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  return (
    <>
      <button ref={ref} type="button" aria-label={`Como é calculado: ${title}`} onClick={e => { e.stopPropagation(); setOpen(o => !o); }}
        style={{ display: 'inline-flex', background: 'transparent', border: 0, padding: 2, cursor: 'pointer', color, verticalAlign: 'middle' }}>
        <CircleHelp size={14} />
      </button>
      <PopoverPanel anchorRef={ref} open={open} onClose={() => setOpen(false)} width={280} sheetTitle={title}>
        <div style={{ padding: '12px 14px', fontSize: '0.76rem', lineHeight: 1.55, color: 'var(--adm-text-body)' }}>
          <strong style={{ display: 'block', marginBottom: 4, color: 'var(--adm-text-title)' }}>{title}</strong>
          {text}
        </div>
      </PopoverPanel>
    </>
  );
};

const HELP = {
  share: 'Agendamentos do período em que a IA atuou (os que ela marcou mais os que outra pessoa marcou depois de ela conversar com o cliente), divididos por todos os agendamentos marcados no período.',
  rows: 'Só dela: a própria IA marcou. Ajudou: o crédito é de outra pessoa, mas a IA mandou mensagem ao cliente antes da marcação. Geral: a soma das duas. Sem resultado: ainda não foi registrado se o cliente compareceu.',
  first: 'Do primeiro recado de um lead novo até a primeira resposta da IA, em tempo real (24 horas). Usamos o valor do meio (mediana), para um caso fora da curva não distorcer. Vale para leads criados no período.',
  reply: 'Das demais mensagens do cliente até a resposta da IA, em tempo real (24 horas). Usamos o valor do meio (mediana). Um "ok" ou "obrigado" depois da conversa encerrada não conta.',
  sales: 'Vendas do período de clientes com quem a IA conversou ou agendou, mesmo que o fechamento seja de outra pessoa.',
};

/** Agentes de IA: primeiro a participação nos agendamentos (é o que mostra se a IA vale a pena). */
const AGENT_OPTIONS = ['Participação nos agendamentos', 'Tabela de agendamentos', '1ª resposta', 'Tempo de resposta', 'Mensagens enviadas', 'Leads conversados', 'Participou de vendas', 'Faturamento'].map(l => ({ key: `agent:${l}`, label: l }));

export const AgentsPanel: React.FC<{ agents: AgentRow[] }> = ({ agents }) => {
  const { editing, hidden } = useDashEdit();
  const shown = (l: string) => editing || !hidden.includes(`agent:${l}`);
  const rows = agents.filter(a => a.messages > 0 || a.leadsTalked > 0 || a.all.total > 0 || a.sales > 0);
  if (rows.length === 0) return <Panel><EmptyHint>Nenhuma atuação de Avatar de IA neste período.</EmptyHint></Panel>;
  const pct = (part: number, total: number) => (total ? Math.round((part / total) * 100) : 0);
  const drill = (a: AgentRow, what: string, n: number) => (n ? `agent|${a.id}|${what}` : undefined);
  const num = (n: number) => n.toLocaleString('pt-BR');
  const label = (text: string, help?: string) => (
    <span style={{ ...muted, display: 'inline-flex', alignItems: 'center', gap: '3px' }}>{text}{help && <Help title={text} text={help} />}</span>
  );
  const figure = (title: string, value: string, extra?: string, k?: string, help?: string) => !shown(title) ? null : (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '2px', minWidth: 0, alignItems: 'flex-start' }}>
      {label(title, help)}
      <span style={big}><DrillTarget k={k}>{value}{k && <ChevronRight size={15} color="var(--adm-text-muted)" style={{ verticalAlign: '-2px' }} />}</DrillTarget></span>
      {extra && <span style={muted}>{extra}</span>}
    </div>
  );
  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 420px), 1fr))', gap: '16px' }}>
      {rows.map(a => (
        <Cfg key={a.id} id={`agentcard:${a.id}`} label={a.name} options={AGENT_OPTIONS}>
        <Panel style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <Avatar name={a.name} url={a.avatarUrl} size={40} ring={BOT_COLOR} />
            <div>
              <div style={{ fontSize: '0.92rem', fontWeight: 800, color: 'var(--adm-text-title)' }}>{a.name}</div>
              <div style={{ ...muted, display: 'flex', alignItems: 'center', gap: '4px' }}><Bot size={13} color={BOT_COLOR} /> Avatar de IA</div>
            </div>
            {/* No mesmo lugar do online/produtivo das pessoas: o Avatar não para */}
            <span style={{ ...muted, marginLeft: 'auto', textAlign: 'right' }}>online 24 horas por dia<br />7 dias por semana</span>
          </div>

          {shown('Participação nos agendamentos') && <div style={{ borderRadius: '16px', padding: '18px', color: '#FFFFFF', background: 'linear-gradient(135deg, #5B21B6 0%, #8B5CF6 100%)' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '4px', fontSize: '0.8rem', fontWeight: 700 }}>
              Participação da IA nos agendamentos <Help title="Participação da IA" text={HELP.share} color="rgba(255,255,255,0.85)" />
            </div>
            <div style={{ display: 'flex', alignItems: 'baseline', gap: '12px', flexWrap: 'wrap' }}>
              <DrillTarget k={drill(a, 'all', a.all.total)}>
                <span style={{ fontSize: '3.6rem', lineHeight: 1.1, fontWeight: 800, letterSpacing: '-0.03em', fontVariantNumeric: 'tabular-nums' }}>{pct(a.all.total, a.apptsTotal)}%</span>
              </DrillTarget>
              <span style={{ fontSize: '0.95rem', fontWeight: 700 }}>{num(a.all.total)} de {num(a.apptsTotal)}</span>
            </div>
            <div style={{ display: 'flex', height: '10px', borderRadius: '10px', overflow: 'hidden', background: 'rgba(255,255,255,0.2)', margin: '10px 0 8px' }}>
              <div style={{ width: `${pct(a.own.total, a.apptsTotal)}%`, background: '#FFFFFF' }} />
              <div style={{ width: `${pct(a.part.total, a.apptsTotal)}%`, background: '#C4B5FD', marginLeft: a.own.total && a.part.total ? 2 : 0 }} />
            </div>
            <div style={{ display: 'flex', gap: '16px', flexWrap: 'wrap', fontSize: '0.74rem', fontWeight: 700 }}>
              {([['Só dela', a.own.total, '#FFFFFF'], ['Ajudou', a.part.total, '#C4B5FD']] as const).map(([name, n, dot]) => (
                <span key={name} style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                  <i style={{ width: 9, height: 9, borderRadius: '50%', background: dot }} /> {name}: {num(n)}
                </span>
              ))}
            </div>
          </div>}

          {shown('Tabela de agendamentos') && <div style={table}>
            <span style={{ ...muted, display: 'inline-flex', alignItems: 'center', gap: '3px' }}>Agendamentos<Help title="Agendamentos" text={HELP.rows} /></span>
            {['Total', 'Vieram', 'Faltaram', 'Em aberto'].map(h => <span key={h} style={{ ...muted, textAlign: 'right' }}>{h}</span>)}
            {([['all', 'Geral'], ['own', 'Só dela'], ['part', 'Ajudou']] as const).map(([key, name]) => {
              const o = a[key];
              return (
                <React.Fragment key={key}>
                  <span style={{ ...cell, textAlign: 'left', fontSize: '0.8rem', fontWeight: 800, color: 'var(--adm-text-title)', whiteSpace: 'nowrap' }}>{name}</span>
                  {([['', o.total], ['-done', o.done], ['-noshow', o.noShow], ['-pending', o.pending]] as const).map(([suffix, n]) => (
                    <span key={suffix} style={{ ...cell, ...big, fontSize: '1.05rem' }}><DrillTarget k={drill(a, `${key}${suffix}`, n)}>{num(n)}</DrillTarget></span>
                  ))}
                </React.Fragment>
              );
            })}
          </div>}

          <div style={{ ...section, ...two }}>
            {figure('1ª resposta', formatMinutes(a.firstMinutes), undefined, a.firstMinutes !== null ? `agent|${a.id}|first` : undefined, HELP.first)}
            {figure('Tempo de resposta', formatMinutes(a.replyMinutes), undefined, a.replyMinutes !== null ? `agent|${a.id}|reply` : undefined, HELP.reply)}
          </div>
          <div style={{ ...section, ...two }}>
            {figure('Mensagens enviadas', num(a.messages))}
            {figure('Leads conversados', num(a.leadsTalked))}
          </div>
          <div style={{ ...section, ...two }}>
            {figure('Participou de vendas', num(a.sales), a.salesTotal ? `de ${num(a.salesTotal)} · ${pct(a.sales, a.salesTotal)}%` : 'nenhuma no período', drill(a, 'sales', a.sales), HELP.sales)}
            {figure('Faturamento', formatBRL(a.revenue), 'dessas vendas', drill(a, 'revenue', a.sales))}
          </div>
        </Panel>
        </Cfg>
      ))}
    </div>
  );
};
