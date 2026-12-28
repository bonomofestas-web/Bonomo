// Blocos da tela principal do Dashboard. Visual plano: borda fina, sem sombra, degradê ou animação.
import React from 'react';
import { AlertTriangle, ArrowDownRight, ArrowUpRight, CalendarCheck, CalendarX, Clock, FileText, MessageCircle, Percent, TrendingUp, Trophy, UserPlus, Star, Target, Flame, DollarSign, MapPin, Phone } from 'lucide-react';
import { Bar, BarChart, CartesianGrid, ComposedChart, Legend, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { DEFAULT_SLOTS, type KpiFocus, type KpiSlot, type KpiStyle } from '../../../utils/dashboardViews';
import type { AlertItem, TodayData, TodayKpi } from '../../../utils/dashboardToday';
import { EmptyHint, Panel, SectionTitle, formatBRL, formatMinutes, sourceLabel } from './DashboardKpi';
import { DrillTarget } from './DrillDown';
import { Avatar } from './TeamPodiums';
import { AiTag } from './AiTag';
import { BOT_COLOR } from '../aiAgents/AgentStatus';

const BLUE = 'var(--brand, #0284C7)';
const ORANGE = '#D97706';
const GRAY = '#94A3B8';
const GOOD = '#10B981';
const BAD = '#EF4444';
const muted: React.CSSProperties = { fontSize: '0.72rem', color: 'var(--adm-text-muted)', fontVariantNumeric: 'tabular-nums' };
const title: React.CSSProperties = { color: 'var(--adm-text-title)', fontVariantNumeric: 'tabular-nums' };
const num = (v: number) => (Math.round(v * 10) / 10).toLocaleString('pt-BR');
const compact = (v: number) => (v >= 1000 ? `${num(v / 1000)} mil` : num(v));
const axis = { tick: { fontSize: 11, fill: '#64748B' }, tickLine: false, axisLine: false } as const;
const tooltipStyle = {
  contentStyle: { background: 'var(--adm-bg-card)', border: '1px solid var(--adm-border)', borderRadius: 8, fontSize: 12 },
  labelStyle: { color: 'var(--adm-text-title)', fontWeight: 800 },
  itemStyle: { color: 'var(--adm-text-title)' },
  cursor: { fill: 'rgba(148,163,184,0.12)' },
} as const;
const legendText = (value: string) => <span style={muted}>{value}</span>;

const Chip: React.FC<{ pct: number | null; empty?: string }> = ({ pct, empty = '—' }) => {
  if (pct === null) return <span style={muted}>{empty}</span>;
  const v = Math.round(pct);
  const color = v === 0 ? '#64748B' : v > 0 ? GOOD : BAD;
  const Icon = v < 0 ? ArrowDownRight : ArrowUpRight;
  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: '3px', padding: '2px 7px', borderRadius: '6px', background: `color-mix(in srgb, ${color} 12%, transparent)`, color, fontSize: '0.72rem', fontWeight: 800 }}>
      <Icon size={12} />{v > 0 ? '+' : ''}{v.toLocaleString('pt-BR')}%
    </span>
  );
};

/** Ícones que a pessoa pode escolher para um número. */
export const ICONS: Record<string, { label: string; Icon: React.ElementType }> = {
  lead: { label: 'Pessoa', Icon: UserPlus }, calendar: { label: 'Agenda', Icon: CalendarCheck }, percent: { label: 'Porcentagem', Icon: Percent },
  file: { label: 'Documento', Icon: FileText }, trophy: { label: 'Troféu', Icon: Trophy }, star: { label: 'Estrela', Icon: Star },
  target: { label: 'Alvo', Icon: Target }, flame: { label: 'Fogo', Icon: Flame }, money: { label: 'Dinheiro', Icon: DollarSign }, pin: { label: 'Local', Icon: MapPin }, phone: { label: 'Telefone', Icon: Phone }, clock: { label: 'Relógio', Icon: Clock },
};
export const DEFAULT_ICON: Record<string, string> = { leads: 'lead', booked: 'calendar', attendance: 'percent', quotes: 'file', sales: 'trophy', attended: 'calendar', noshow: 'flame', revenue: 'money', ticket: 'money', conversion: 'percent', bookrate: 'calendar', closing: 'trophy', calls: 'phone', callMinutes: 'clock', callAnswerRate: 'percent' };
const kpiValue = (k: TodayKpi, v: number | null) => (v === null ? '—' : ['attendance', 'conversion', 'bookrate', 'closing', 'callAnswerRate'].includes(k.id) ? `${Math.round(v)}%` : k.id === 'revenue' || k.id === 'ticket' ? formatBRL(v) : num(v));

export const KpiCard: React.FC<{ data: TodayData; metric: string; style?: KpiStyle; icon?: string; focus?: KpiFocus }> = ({ data, metric, style = 'bars', icon, focus = 'rate' }) => {
  const base = data.kpis.find(x => x.id === metric) || data.extraKpis.find(x => x.id === metric);
  if (!base) return null;
  const r = base.rate;
  const rateTxt = base.value === null ? '—' : `${Math.round(base.value)}%`;
  // com o número inteiro em destaque, a taxa vai pequena embaixo; com a taxa em destaque, quem vai embaixo é o "N de M"
  const k: TodayKpi = r && focus === 'count'
    ? { ...base, id: `${base.id}#n`, label: r.countLabel, value: r.count, previous: r.countPrev, pct: r.countPct, spark: r.countSpark }
    : base;
  const refTxt = r ? (focus === 'count' ? `${rateTxt} de ${r.rateLabel.toLowerCase().replace(/^taxa de /, '')}: ${r.count.toLocaleString('pt-BR')} de ${r.total.toLocaleString('pt-BR')}` : `${r.count.toLocaleString('pt-BR')} ${r.countLabel.toLowerCase()} de ${r.total.toLocaleString('pt-BR')}`) : undefined;
  const max = Math.max(1, ...k.spark);
  const { Icon } = ICONS[icon || DEFAULT_ICON[k.id]] || ICONS.lead;
  const step = k.spark.length > 1 ? 100 / (k.spark.length - 1) : 100;
  return (
    <Panel style={{ padding: '16px 18px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <span style={{ fontSize: '0.8rem', fontWeight: 700, color: 'var(--adm-text-muted)' }}>{k.label}</span>
        <span style={{ color: BLUE, display: 'inline-flex' }}><Icon size={18} /></span>
      </div>
      <div style={{ display: 'flex', alignItems: 'baseline', gap: '10px', flexWrap: 'wrap' }}>
        <span style={{ ...title, fontSize: '2.2rem', fontWeight: 800, lineHeight: 1 }}><DrillTarget k={`d|${base.id}`}>{kpiValue(k, k.value)}</DrillTarget></span>
        {k.money !== undefined && <span style={{ ...title, fontSize: '0.95rem', fontWeight: 700 }}>{formatBRL(k.money)}</span>}
      </div>
      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
        <Chip pct={k.pct} />
        <span style={muted}>{data.dailyAverage ? 'média/dia' : 'antes'} {kpiValue(k, k.previous)}</span>
      </div>
      {refTxt && <span style={muted}>{refTxt}</span>}
      {style === 'bars' && (
        <div title="Últimos 14 dias" style={{ display: 'flex', alignItems: 'flex-end', gap: '2px', height: '28px' }}>
          {k.spark.map((v, i) => <span key={i} style={{ flex: 1, height: `${Math.max(6, (v / max) * 100)}%`, borderRadius: '2px 2px 0 0', background: i === k.spark.length - 1 ? BLUE : 'rgba(var(--brand-rgb, 2, 132, 199),0.3)' }} />)}
        </div>
      )}
      {style === 'line' && (
        <svg viewBox="0 0 100 28" preserveAspectRatio="none" width="100%" height="28" aria-label="Últimos 14 dias">
          <polyline fill="none" stroke={BLUE} strokeWidth="2" vectorEffect="non-scaling-stroke" points={k.spark.map((v, i) => `${i * step},${26 - (v / max) * 24}`).join(' ')} />
        </svg>
      )}
    </Panel>
  );
};

export const KpiRow: React.FC<{ data: TodayData; style?: KpiStyle; slots?: KpiSlot[]; onPick?: (n: number, rect: DOMRect) => void }> = ({ data, style, slots, onPick }) => (
  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 200px), 1fr))', gap: '12px' }}>
    {(slots || DEFAULT_SLOTS).map((s, i) => onPick ? (
      <div key={`${i}-${s.metric}`} style={{ position: 'relative', borderRadius: 14, outline: '2px dashed var(--adm-border)', outlineOffset: 2 }}>
        <div inert><KpiCard data={data} metric={s.metric} style={style} icon={s.icon} focus={s.focus} /></div>
        <button type="button" aria-label={`Configurar o número ${i + 1}`} title="Clique para configurar" onClick={e => onPick(i, e.currentTarget.getBoundingClientRect())}
          style={{ position: 'absolute', inset: 0, border: 0, background: 'transparent', cursor: 'pointer', borderRadius: 14 }} />
      </div>
    ) : <KpiCard key={`${i}-${s.metric}`} data={data} metric={s.metric} style={style} icon={s.icon} focus={s.focus} />)}
  </div>
);

export const WorkLine: React.FC<{ data: TodayData; isToday: boolean; dayLabel?: string; appts: { done: number; pending: number; noShow: number }; show?: string[] }> = ({ data, isToday, dayLabel = 'Hoje', appts, show }) => {
  const on = (id: string) => !show || show.includes(id);
  const all: [string, React.ReactNode, string, React.ReactNode][] = [
    ['messages', <MessageCircle size={15} key="m" />, 'Mensagens enviadas', data.work.messages.toLocaleString('pt-BR')],
    ['conversations', <UserPlus size={15} key="c" />, 'Conversas atendidas', data.work.conversations.toLocaleString('pt-BR')],
    ['response', <Clock size={15} key="r" />, '1ª resposta', <DrillTarget key="d" k={data.work.responseMinutes === null ? undefined : 'response'}>{formatMinutes(data.work.responseMinutes)}</DrillTarget>],
    ['reply', <Clock size={15} key="t" />, 'Tempo de resposta', <DrillTarget key="t" k={data.work.replyMinutes === null ? undefined : 'response'}>{formatMinutes(data.work.replyMinutes)}</DrillTarget>],
    ['appointments', <CalendarCheck size={15} key="a" />, `Compromissos ${dayLabel.match(/^\d/) ? `de ${dayLabel}` : `de ${dayLabel.toLowerCase()}`}`, `${appts.done} feitos · ${appts.pending} por vir · ${appts.noShow} ${appts.noShow === 1 ? 'falta' : 'faltas'}`],
  ];
  const items = all.filter(([id]) => on(id)).map(([, icon, label, value]) => [icon, label, value] as [React.ReactNode, string, React.ReactNode]);
  return (
    <Panel style={{ padding: '12px 18px', display: 'flex', gap: '12px 32px', flexWrap: 'wrap', alignItems: 'center' }}>
      <strong style={{ ...title, fontSize: '0.84rem' }}>{!isToday ? 'O time trabalhou no período' : dayLabel === 'Amanhã' ? 'Programado para amanhã' : dayLabel.match(/^\d/) ? `Em ${dayLabel} o time trabalhou` : `${dayLabel} o time trabalhou`}</strong>
      {items.map(([icon, label, value]) => (
        <span key={label} style={{ ...muted, display: 'inline-flex', alignItems: 'center', gap: '7px' }}>
          {icon}{label} <strong style={{ ...title, fontSize: '0.9rem' }}>{value}</strong>
        </span>
      ))}
      {on('agent') && data.agentBooked > 0 && <span style={muted}>Avatar de IA marcou {data.agentBooked}</span>}
    </Panel>
  );
};

export const MonthGoals: React.FC<{ data: TodayData; onConfigure?: () => void }> = ({ data, onConfigure }) => (
  <Panel>
    <SectionTitle hint="A marca vertical é onde deveria estar hoje">Meta do mês</SectionTitle>
    {!data.goals.length && (
      <EmptyHint>
        Nenhuma meta cadastrada para este mês.
        {onConfigure && <><br /><button type="button" onClick={onConfigure} style={{ marginTop: '8px', border: `1px solid ${BLUE}`, borderRadius: '8px', background: 'transparent', padding: '6px 14px', cursor: 'pointer', color: BLUE, fontWeight: 800, fontFamily: 'inherit' }}>Cadastrar meta</button></>}
      </EmptyHint>
    )}
    {data.goals.map(g => {
      const fmt = g.money ? formatBRL : num;
      const hit = g.done >= g.target;
      const color = hit || g.pct >= g.expected ? GOOD : BAD;
      return (
        <div key={g.id} style={{ padding: '12px 0', borderTop: '1px solid var(--adm-border)' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: '10px' }}>
            <span style={{ ...title, fontSize: '0.84rem', fontWeight: 700 }}>{g.label}</span>
            <span style={{ fontSize: '1.15rem', fontWeight: 800, color }}>{Math.round(g.pct)}%</span>
          </div>
          <div style={{ position: 'relative', height: '10px', margin: '8px 0', background: 'var(--adm-bg-input)', borderRadius: '4px' }}>
            <div style={{ position: 'absolute', inset: 0, width: `${Math.min(100, g.pct)}%`, background: color, borderRadius: '4px' }} />
            <div style={{ position: 'absolute', top: '-3px', bottom: '-3px', left: `${Math.min(100, g.expected)}%`, width: '2px', background: 'var(--adm-text-title)' }} />
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: '8px', flexWrap: 'wrap' }}>
            <span style={muted}><DrillTarget k={g.drill}>{fmt(g.done)}</DrillTarget> de {fmt(g.target)}</span>
            <span style={{ ...muted, ...title, fontWeight: 800 }}>{hit ? 'Meta batida' : `Precisa de ${g.money ? formatBRL(g.perDay) : num(g.perDay)} por dia`}</span>
          </div>
        </div>
      );
    })}
  </Panel>
);

export const PaceChart: React.FC<{ data: TodayData }> = ({ data }) => {
  const { pace } = data;
  const growth = pace.previousSameDay > 0 ? ((pace.current - pace.previousSameDay) / pace.previousSameDay) * 100 : null;
  return (
    <Panel>
      <SectionTitle hint="Faturamento acumulado dia a dia, no período escolhido (em Hoje, o mês)">Quanto a empresa avançou</SectionTitle>
      <div style={{ display: 'flex', alignItems: 'baseline', gap: '10px', flexWrap: 'wrap', marginBottom: '8px' }}>
        <span style={{ ...title, fontSize: '1.9rem', fontWeight: 800 }}>{formatBRL(pace.current)}</span>
        <Chip pct={growth} empty="sem vendas antes para comparar" />
        <span style={muted}>período anterior até este ponto: {formatBRL(pace.previousSameDay)}</span>
      </div>
      <div style={{ height: 250 }}>
        <ResponsiveContainer>
          <ComposedChart data={pace.points} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
            <CartesianGrid stroke="rgba(148,163,184,0.18)" vertical={false} />
            <XAxis dataKey="day" {...axis} minTickGap={16} />
            <YAxis {...axis} width={56} tickFormatter={compact} />
            <Tooltip {...tooltipStyle} formatter={(v: number) => formatBRL(v)} labelFormatter={d => `Dia ${d}`} />
            <Legend iconType="plainline" formatter={legendText} />
            {pace.target > 0 && <Line name="Ritmo da meta" dataKey="meta" stroke={GRAY} strokeDasharray="5 5" strokeWidth={2} dot={false} isAnimationActive={false} />}
            <Line name="Período anterior" dataKey="anterior" stroke={ORANGE} strokeWidth={2} dot={pace.points.length < 3} isAnimationActive={false} />
            <Line name="Período" dataKey="atual" stroke={BLUE} strokeWidth={3} dot={pace.points.length < 3} isAnimationActive={false} />
          </ComposedChart>
        </ResponsiveContainer>
      </div>
    </Panel>
  );
};

export const DailyChart: React.FC<{ data: TodayData }> = ({ data }) => (
  <Panel>
    <SectionTitle hint="Leads que entraram e agendamentos marcados em cada dia">Movimento por dia</SectionTitle>
    <div style={{ height: 250 }}>
      <ResponsiveContainer>
        <BarChart data={data.daily} margin={{ top: 8, right: 8, bottom: 0, left: -20 }} barGap={2}>
          <CartesianGrid stroke="rgba(148,163,184,0.18)" vertical={false} />
          <XAxis dataKey="label" {...axis} minTickGap={14} />
          <YAxis {...axis} allowDecimals={false} />
          <Tooltip {...tooltipStyle} />
          <Legend iconType="square" formatter={legendText} />
          <Bar name="Leads" dataKey="leads" fill={BLUE} radius={[3, 3, 0, 0]} isAnimationActive={false} />
          <Bar name="Agendamentos" dataKey="booked" fill={ORANGE} radius={[3, 3, 0, 0]} isAnimationActive={false} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  </Panel>
);

export const LossFunnel: React.FC<{ data: TodayData }> = ({ data }) => {
  const top = data.funnel[0]?.count || 0;
  const worst = data.funnel.find(f => f.worst);
  return (
    <Panel>
      <SectionTitle hint={data.funnelUsesLast30 ? 'Leads dos últimos 30 dias' : 'Leads do período'}>Funil de vendas: onde perdemos</SectionTitle>
      {top === 0 ? <EmptyHint>Nenhum lead entrou no período.</EmptyHint> : (
        <>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
            {data.funnel.map((f, i) => {
              // largura em degraus iguais (desenho de funil); os números dentro dizem o tamanho real
              const step = 56 / data.funnel.length;
              const upper = 100 - i * step;
              const inset = ((upper - (upper - step)) / upper) * 50;
              return (
                <div key={f.id} style={{ width: `${upper}%`, margin: '0 auto', padding: '9px 0', display: 'flex', flexDirection: 'column', alignItems: 'center', color: '#fff',
                  background: f.worst ? '#DC2626' : ['var(--brand, #0EA5E9)', '#0C93D4', 'var(--brand, #0284C7)', '#0374B0', '#075985', '#0C4A6E'][i % 6], clipPath: `polygon(0 0, 100% 0, ${100 - inset}% 100%, ${inset}% 100%)` }}>
                  <span style={{ fontSize: '0.8rem', fontWeight: 800 }}>{f.label}</span>
                  <span style={{ fontSize: '0.78rem', fontVariantNumeric: 'tabular-nums' }}>
                    <DrillTarget k={`d|funnel|${f.id}`}><strong style={{ fontSize: '1rem' }}>{f.count.toLocaleString('pt-BR')}</strong></DrillTarget>
                    {' · '}{i === 0 ? '100%' : f.passRate === null ? '—' : `${num(f.passRate)}% (${f.count.toLocaleString('pt-BR')} de ${data.funnel[i - 1].count.toLocaleString('pt-BR')} do passo anterior)`}
                  </span>
                </div>
              );
            })}
          </div>
          {worst && (
            <div style={{ display: 'flex', gap: '8px', alignItems: 'center', marginTop: '12px', padding: '10px 12px', borderRadius: '8px', background: `${BAD}14`, fontSize: '0.8rem', fontWeight: 700, color: 'var(--adm-text-title)' }}>
              <AlertTriangle size={15} color={BAD} style={{ flexShrink: 0 }} />
              Maior perda em {worst.label}. {worst.action}
            </div>
          )}
        </>
      )}
    </Panel>
  );
};

const ALERT_ICON: Record<AlertItem['kind'], [React.ReactNode, string]> = {
  noshow: [<CalendarX size={16} key="n" />, BAD], quote: [<FileText size={16} key="q" />, ORANGE],
  waiting: [<MessageCircle size={16} key="w" />, BLUE], stalled: [<TrendingUp size={16} key="s" />, GRAY],
};

export const ActionAlerts: React.FC<{ data: TodayData; onOpenLead?: (id: string) => void }> = ({ data, onOpenLead }) => (
  <Panel style={{ display: 'flex', flexDirection: 'column' }}>
    <SectionTitle hint="Pendências do período escolhido (em Hoje, tudo o que está em aberto)">Alertas de ação rápida</SectionTitle>
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', marginBottom: '10px' }}>
      {data.queues.map(q => (
        <DrillTarget key={q.id} k={q.count ? `d|queue|${q.id}` : undefined}>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', padding: '4px 10px', borderRadius: '8px', border: '1px solid var(--adm-border)', ...muted }}>
            <strong style={{ fontSize: '0.9rem', color: q.count ? BAD : 'var(--adm-text-muted)' }}>{q.count}</strong>
            {{ waiting: 'sem resposta', noshow: 'faltas', quotes: 'orçamentos', stalled: 'parados' }[q.id]}
          </span>
        </DrillTarget>
      ))}
    </div>
    {!data.alerts.length ? <EmptyHint>Nada pendente neste período.</EmptyHint> : (
      <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', maxHeight: '330px', overflowY: 'auto' }}>
        {data.alerts.map(a => {
          const [icon, color] = ALERT_ICON[a.kind];
          return (
            <div key={a.id} style={{ display: 'flex', alignItems: 'center', gap: '12px', padding: '10px 12px', border: '1px solid var(--adm-border)', borderRadius: '10px' }}>
              <span style={{ width: 32, height: 32, borderRadius: 8, flexShrink: 0, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', background: `color-mix(in srgb, ${color} 12%, transparent)`, color }}>{icon}</span>
              <span style={{ flex: 1, minWidth: 0 }}>
                <span style={{ ...title, display: 'block', fontSize: '0.8rem', fontWeight: 800 }}>{a.title}</span>
                <span style={{ ...muted, display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{a.detail}</span>
              </span>
              {a.leadId && onOpenLead && (
                <button type="button" onClick={() => onOpenLead(a.leadId!)} style={{ border: '1px solid var(--adm-border)', borderRadius: '8px', background: 'transparent', padding: '6px 12px', cursor: 'pointer', fontFamily: 'inherit', fontSize: '0.76rem', fontWeight: 800, color: 'var(--adm-text-title)' }}>{a.action}</button>
              )}
            </div>
          );
        })}
      </div>
    )}
  </Panel>
);

const th: React.CSSProperties = { fontSize: '0.68rem', fontWeight: 700, color: 'var(--adm-text-muted)', textAlign: 'right', padding: '0 8px 8px', whiteSpace: 'nowrap' };
const td: React.CSSProperties = { ...title, fontSize: '0.8rem', textAlign: 'right', padding: '10px 8px', borderTop: '1px solid var(--adm-border)', whiteSpace: 'nowrap' };
const first: React.CSSProperties = { textAlign: 'left', paddingLeft: 0 };

export const TeamRanking: React.FC<{ data: TodayData }> = ({ data }) => (
  <Panel>
    <SectionTitle hint="SDR e Closer. Meta e progresso são do mês">Ranking e metas do time</SectionTitle>
    {!data.ranking.length ? <EmptyHint>Nenhum SDR ou Closer definido nos funis.</EmptyHint> : (
      <div style={{ overflowX: 'auto' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse' }}>
          <thead><tr>{['Pessoa', 'Agendou', 'Vieram', 'Vendas', '1ª resposta', 'Meta do mês', 'Progresso', 'Evolução'].map((h, i) => <th key={h} style={i ? th : { ...th, ...first }}>{h}</th>)}</tr></thead>
          <tbody>
            {data.ranking.map((r, i) => {
              const money = r.goalMoney ? formatBRL : num;
              const color = r.goalPct !== null && r.goalPct >= (data.goals[0]?.expected ?? 100) ? GOOD : ORANGE;
              return (
                <tr key={r.id}>
                  <td style={{ ...td, ...first }}>
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', fontWeight: 700 }}>
                      <span style={{ ...muted, width: '18px' }}>{i + 1}º</span>
                      <Avatar name={r.name} url={r.avatarUrl} size={28} ring={r.isAgent ? BOT_COLOR : undefined} />
                      {r.name}{r.isAgent && <AiTag />}
                    </span>
                  </td>
                  <td style={td}><DrillTarget k={r.booked ? `sdr|${r.id}|booked` : undefined}>{r.booked}</DrillTarget></td>
                  <td style={td}><DrillTarget k={r.attended ? `sdr|${r.id}|done` : undefined}>{r.attended}</DrillTarget></td>
                  <td style={td}><DrillTarget k={r.sales ? `d|person|${r.id}` : undefined}>{r.sales}</DrillTarget></td>
                  <td style={td}>{formatMinutes(r.responseMinutes)}</td>
                  <td style={td}>{r.goalPct === null ? '' : <>{money(r.goalDone)} <span style={muted}>/ {money(r.goalTarget)}</span></>}</td>
                  <td style={td}>
                    {r.goalPct !== null && (
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: '8px' }}>
                        <span style={{ width: 90, height: 7, borderRadius: 4, background: 'var(--adm-bg-input)', display: 'inline-block', overflow: 'hidden' }}>
                          <span style={{ display: 'block', height: '100%', width: `${Math.min(100, r.goalPct)}%`, background: color }} />
                        </span>
                        <strong>{Math.round(r.goalPct)}%</strong>
                      </span>
                    )}
                  </td>
                  <td style={td}><Chip pct={r.trend} /></td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    )}
  </Panel>
);

export const HourChart: React.FC<{ data: TodayData }> = ({ data }) => (
  <Panel>
    <SectionTitle hint={data.funnelUsesLast30 ? 'Últimos 30 dias' : 'Leads do período'}>A que horas o lead chega</SectionTitle>
    <div style={{ height: 230 }}>
      <ResponsiveContainer>
        <BarChart data={data.hours} margin={{ top: 8, right: 4, bottom: 0, left: -24 }}>
          <CartesianGrid stroke="rgba(148,163,184,0.18)" vertical={false} />
          <XAxis dataKey="hour" {...axis} minTickGap={8} />
          <YAxis {...axis} allowDecimals={false} />
          <Tooltip {...tooltipStyle} />
          <Bar name="Leads" dataKey="leads" fill={BLUE} radius={[3, 3, 0, 0]} isAnimationActive={false} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  </Panel>
);

export const HeatMap: React.FC<{ data: TodayData }> = ({ data }) => {
  const max = Math.max(1, ...data.heat.cells.flat());
  return (
    <Panel>
      <SectionTitle hint="Mais escuro, mais leads: deixe gente respondendo">Mapa de calor de chegada</SectionTitle>
      <div style={{ overflowX: 'auto' }}>
        <div style={{ display: 'grid', gridTemplateColumns: `32px repeat(${data.heat.hours.length}, minmax(12px, 1fr))`, gap: '2px', minWidth: 420 }}>
          <span />
          {data.heat.hours.map((h, i) => <span key={h} style={{ ...muted, fontSize: '0.62rem', textAlign: 'center' }}>{i % 4 ? '' : h}</span>)}
          {data.heat.days.map((d, row) => (
            <React.Fragment key={d}>
              <span style={{ ...muted, alignSelf: 'center' }}>{d}</span>
              {data.heat.cells[row].map((v, col) => (
                <span key={col} title={`${d} ${data.heat.hours[col]}: ${v} ${v === 1 ? 'lead' : 'leads'}`} style={{ height: 24, borderRadius: 3, background: v ? `rgba(var(--brand-rgb, 2, 132, 199),${0.2 + (v / max) * 0.8})` : 'var(--adm-bg-input)' }} />
              ))}
            </React.Fragment>
          ))}
        </div>
      </div>
    </Panel>
  );
};

export const OriginTable: React.FC<{ data: TodayData }> = ({ data }) => {
  const max = Math.max(1, ...data.origins.map(o => o.leads));
  return (
    <Panel>
      <SectionTitle hint={data.funnelUsesLast30 ? 'Últimos 30 dias' : 'Leads do período'}>Origens: onde investir</SectionTitle>
      {!data.origins.length ? <EmptyHint>Nenhum lead entrou no período.</EmptyHint> : (
        <div style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse' }}>
            <thead><tr>{['Origem', 'Leads', 'Agendou', 'Vendas', 'Conversão', 'Valor'].map((h, i) => <th key={h} style={i ? th : { ...th, ...first }}>{h}</th>)}</tr></thead>
            <tbody>
              {data.origins.map(o => (
                <tr key={o.source}>
                  <td style={{ ...td, ...first, fontWeight: 700 }}>
                    {sourceLabel(o.source)}
                    <span style={{ display: 'block', height: 5, marginTop: 5, width: `${(o.leads / max) * 100}%`, minWidth: 4, borderRadius: 3, background: BLUE }} />
                  </td>
                  <td style={td}><DrillTarget k={`d|origin|${o.source}`}>{o.leads}</DrillTarget></td>
                  <td style={td}>{o.scheduled}</td>
                  <td style={td}>{o.sales}</td>
                  <td style={td}>{num(o.conversion)}% <span style={muted}>({o.sales} de {o.leads})</span></td>
                  <td style={td}>{formatBRL(o.revenue)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Panel>
  );
};
