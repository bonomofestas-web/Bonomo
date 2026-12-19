// Aba Análise: o detalhe dividido por assunto, no mesmo visual da tela principal.
import React, { useState } from 'react';
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import type { ApptKind, CommercialDashboardData } from '../../../hooks/useCommercialDashboardData';
import { pctDelta } from '../../../utils/dashboardPeriod';
import { isServices } from '../../../utils/segment';
import { DeltaBadge, EmptyHint, Panel, SectionTitle, formatBRL, formatMinutes } from './DashboardKpi';
import { DrillTarget, anchorOf, useDrill } from './DrillDown';
import { ClosingPipelineCard } from './ClosingPipelineCard';
import { JourneyMap } from './JourneyMap';
import type { TodayData } from '../../../utils/dashboardToday';
import type { CommercialFunnel } from '../../../types/admin';
import { RecoveryPanel } from './RecoveryPanel';
import { Avatar } from './TeamPodiums';
import { AgentsPanel } from './AgentsPanel';

const BLUE = '#0284C7';
const ORANGE = '#D97706';
const GRAY = '#94A3B8';
const BAD = '#EF4444';

const muted: React.CSSProperties = { fontSize: '0.72rem', color: 'var(--adm-text-muted)', fontVariantNumeric: 'tabular-nums' };
const title: React.CSSProperties = { color: 'var(--adm-text-title)', fontVariantNumeric: 'tabular-nums' };
const th: React.CSSProperties = { fontSize: '0.68rem', fontWeight: 700, color: 'var(--adm-text-muted)', textAlign: 'right', padding: '0 8px 8px', whiteSpace: 'nowrap' };
const td: React.CSSProperties = { ...title, fontSize: '0.8rem', textAlign: 'right', padding: '10px 8px', borderTop: '1px solid var(--adm-border)', whiteSpace: 'nowrap' };
const first: React.CSSProperties = { textAlign: 'left', paddingLeft: 0 };
const two: React.CSSProperties = { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 520px), 1fr))', gap: '16px', alignItems: 'stretch' };
const tiles: React.CSSProperties = { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 180px), 1fr))', gap: '12px' };
const axis = { tick: { fontSize: 11, fill: '#64748B' }, tickLine: false, axisLine: false } as const;
const tooltipStyle = {
  contentStyle: { background: 'var(--adm-bg-card)', border: '1px solid var(--adm-border)', borderRadius: 8, fontSize: 12 },
  labelStyle: { color: 'var(--adm-text-title)', fontWeight: 800 },
  itemStyle: { color: 'var(--adm-text-title)' },
  cursor: { fill: 'rgba(148,163,184,0.12)' },
} as const;
const legendText = (value: string) => <span style={muted}>{value}</span>;
const num = (v: number) => (Math.round(v * 10) / 10).toLocaleString('pt-BR');
const compact = (v: number) => (v >= 1000 ? `${num(v / 1000)} mil` : num(v));

const Tile: React.FC<{ label: string; value: string; drill?: string; pct?: number | null; previous?: string; lowerIsBetter?: boolean; hint?: string }> = ({ label, value, drill, pct, previous, lowerIsBetter, hint }) => (
  <Panel style={{ padding: '16px 18px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
    <span style={{ fontSize: '0.8rem', fontWeight: 700, color: 'var(--adm-text-muted)' }}>{label}</span>
    <span style={{ ...title, fontSize: '1.8rem', fontWeight: 800, lineHeight: 1.1 }}><DrillTarget k={drill}>{value}</DrillTarget></span>
    {pct !== undefined && (
      <span style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
        <DeltaBadge pct={pct} lowerIsBetter={lowerIsBetter} />
        {previous !== undefined && <span style={muted}>antes {previous}</span>}
      </span>
    )}
    {hint && <span style={muted}>{hint}</span>}
  </Panel>
);

/** Barras por dia, semana ou mês; o clique abre a lista daquele ponto. */
const BucketChart: React.FC<{
  title: string; hint: string; data: CommercialDashboardData['evolution'];
  series: { key: string; name: string; color: string; drill?: string }[]; money?: boolean; stacked?: boolean;
}> = ({ title: heading, hint, data, series, money, stacked }) => {
  const { open } = useDrill();
  const has = data.some(d => series.some(s => Number(d[s.key as keyof typeof d]) > 0));
  return (
    <Panel>
      <SectionTitle hint={hint}>{heading}</SectionTitle>
      {!has ? <EmptyHint>Nada no período.</EmptyHint> : (
        <div style={{ height: 250 }}>
          <ResponsiveContainer>
            <BarChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: money ? 0 : -20 }} barGap={2}>
              <CartesianGrid stroke="rgba(148,163,184,0.18)" vertical={false} />
              <XAxis dataKey="label" {...axis} minTickGap={14} />
              <YAxis {...axis} allowDecimals={false} width={money ? 56 : 60} tickFormatter={compact} />
              <Tooltip {...tooltipStyle} formatter={(v: number) => (money ? formatBRL(v) : v)} />
              <Legend iconType="square" formatter={legendText} />
              {series.map(s => (
                <Bar key={s.key} dataKey={s.key} name={s.name} fill={s.color} stackId={stacked ? 'all' : undefined} radius={stacked ? 0 : [3, 3, 0, 0]}
                  isAnimationActive={false} cursor={s.drill ? 'pointer' : undefined}
                  onClick={(_: unknown, i: number, e: React.MouseEvent) => { if (s.drill) open(`evo|${i}|${s.drill}`, anchorOf(e)); }} />
              ))}
            </BarChart>
          </ResponsiveContainer>
        </div>
      )}
    </Panel>
  );
};

const Result: React.FC<{ data: CommercialDashboardData; masterId: string; venueIds: string[] }> = ({ data, masterId, venueIds }) => {
  const { deep, kpis, entry, resolved } = data;
  const cash = entry.hasCashData ? entry.cash : entry.contracted;
  return (
    <>
      <div style={tiles}>
        <Tile label="Faturamento" value={formatBRL(kpis.revenue.current)} drill="revenue" pct={kpis.revenue.pct} previous={formatBRL(kpis.revenue.previous)} />
        <Tile label="Ticket médio" value={formatBRL(deep.avgTicket.current)} drill="avgTicket" pct={deep.avgTicket.pct} previous={formatBRL(deep.avgTicket.previous)} />
        {cash.current || cash.previous
          ? <Tile label={entry.hasCashData ? 'Entrada recebida' : 'Entrada contratada'} value={formatBRL(cash.current)} pct={cash.pct} previous={formatBRL(cash.previous)} />
          : <Tile label="Conversão lead → contrato" value={`${num(kpis.conversion.current)}%`} drill="conversion" pct={kpis.conversion.pct} previous={`${num(kpis.conversion.previous)}%`} />}
        <Tile label="Tempo para fechar" value={deep.salesCycleDays.current === null ? '—' : `${num(deep.salesCycleDays.current)} dias`} drill="cycle" pct={deep.salesCycleDays.pct} lowerIsBetter
          previous={deep.salesCycleDays.previous === null ? '—' : `${num(deep.salesCycleDays.previous)} dias`} />
      </div>
      <div style={two}>
        <BucketChart title="Faturamento" hint={`${resolved.currentLabel} contra ${resolved.comparedLabel}`} data={data.evolution} money
          series={[{ key: 'revenuePrev', name: 'Comparado', color: GRAY }, { key: 'revenue', name: 'Período', color: BLUE, drill: 'revenue' }]} />
        <BucketChart title="Contratos fechados" hint={`${resolved.currentLabel} contra ${resolved.comparedLabel}`} data={data.evolution}
          series={[{ key: 'closingsPrev', name: 'Comparado', color: GRAY }, { key: 'closings', name: 'Período', color: BLUE, drill: 'closings' }]} />
      </div>
      <div style={two}>
        <Panel>
          <SectionTitle hint="Lead que entrou agora ou que já estava na base">De onde veio o resultado</SectionTitle>
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse' }}>
              <thead><tr>{['', 'Leads do período', 'Leads antigos', 'Total'].map((h, i) => <th key={h || 'n'} style={i ? th : { ...th, ...first }}>{h}</th>)}</tr></thead>
              <tbody>
                {data.originSplit.rows.map(r => {
                  const fmt = (count: number, money?: number) => (r.money ? formatBRL(money || 0) : count.toLocaleString('pt-BR'));
                  return (
                    <tr key={r.id}>
                      <td style={{ ...td, ...first, fontWeight: 700 }}>{r.label}</td>
                      <td style={td}><DrillTarget k={r.fromPeriod ? `org|${r.id}|in` : undefined}>{fmt(r.fromPeriod, r.moneyPeriod)}</DrillTarget></td>
                      <td style={td}><DrillTarget k={r.fromBefore ? `org|${r.id}|before` : undefined}>{fmt(r.fromBefore, r.moneyBefore)}</DrillTarget></td>
                      <td style={{ ...td, fontWeight: 800 }}>{r.money ? formatBRL((r.moneyPeriod || 0) + (r.moneyBefore || 0)) : (r.fromPeriod + r.fromBefore + r.noLead).toLocaleString('pt-BR')}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Panel>
        <ClosingPipelineCard masterId={masterId} venueIds={venueIds} />
      </div>
      {data.venueRows.length > 1 && (
        <Panel>
          <SectionTitle>Unidade por unidade</SectionTitle>
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse' }}>
              <thead><tr>{['Unidade', 'Leads', 'Contratos', 'Faturamento', 'Variação', 'Conversão', 'Ticket médio'].map((h, i) => <th key={h} style={i ? th : { ...th, ...first }}>{h}</th>)}</tr></thead>
              <tbody>
                {data.venueRows.map(v => (
                  <tr key={v.id}>
                    <td style={{ ...td, ...first, fontWeight: 700 }}>{v.name}</td>
                    <td style={td}><DrillTarget k={v.leads ? `venue|${v.id}|leads` : undefined}>{v.leads}</DrillTarget></td>
                    <td style={td}><DrillTarget k={v.closings ? `venue|${v.id}|closings` : undefined}>{v.closings}</DrillTarget></td>
                    <td style={td}>{formatBRL(v.revenue)}</td>
                    <td style={td}><DeltaBadge pct={pctDelta(v.revenue, v.revenuePrev)} /></td>
                    <td style={td}>{num(v.conversion)}%</td>
                    <td style={td}>{formatBRL(v.avgTicket)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Panel>
      )}
    </>
  );
};

const Appointments: React.FC<{ data: CommercialDashboardData }> = ({ data }) => {
  const [kind, setKind] = useState<ApptKind>('all');
  const a = data.appts[kind];
  const cards = [
    ['Marcados no período', 'booked', a.booked, false, 'O que o time marcou agora, para qualquer data'],
    ['Agendados para o período', 'scheduled', a.scheduled, false, 'O que está na agenda deste período'],
    ['Realizados', 'done', a.done, false, ''],
    ['Faltas', 'noshow', a.noShow, true, a.noShowRate.current === null ? '' : `${num(a.noShowRate.current)}% dos finalizados`],
    ['Remarcados', 'resched', a.resched, true, ''],
    ['Cancelados', 'canceled', a.canceled, true, ''],
  ] as const;
  return (
    <>
      {!isServices() && (
        <Segmented value={kind} onChange={v => setKind(v as ApptKind)} options={[['all', 'Todos'], ['tasting', 'Degustações'], ['visit', 'Visitas']]} />
      )}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 190px), 1fr))', gap: '12px' }}>
        {cards.map(([label, key, d, lower, hint]) => (
          <Tile key={key} label={label} value={d.current.toLocaleString('pt-BR')} drill={d.current ? `ev|${kind}|${key}|period` : undefined}
            pct={d.pct} previous={String(d.previous)} lowerIsBetter={lower} hint={hint || undefined} />
        ))}
      </div>
    </>
  );
};

const Journey: React.FC<{ data: CommercialDashboardData; masterId: string; today: TodayData; funnel?: CommercialFunnel }> = ({ data, masterId, today, funnel }) => {
  const { kpis, deep, lossReasons, resolved } = data;
  const maxLoss = lossReasons[0]?.count || 0;
  return (
    <>
      <div style={two}>
        <JourneyMap masterId={masterId} start={resolved.current.start} end={resolved.current.end} funnel={funnel} general={today.journey} close={data.closeTimes}
          response={kpis.avgResponse.current} lossRate={deep.lossRate.current} />
        <Panel>
          <SectionTitle hint={`${data.lostCount} ${data.lostCount === 1 ? 'lead perdido' : 'leads perdidos'} no período`}>Por que perdemos</SectionTitle>
          {!lossReasons.length ? <EmptyHint>Nenhuma perda no período.</EmptyHint> : lossReasons.map(r => (
            <div key={r.reason} style={{ padding: '7px 0' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.8rem', marginBottom: '5px' }}>
                <span style={{ ...title, fontWeight: 700 }}>{r.reason}</span>
                <span style={{ ...title, fontWeight: 800 }}><DrillTarget k={`lossReason|${r.reason}`}>{r.count}</DrillTarget></span>
              </div>
              <div style={{ height: 8, borderRadius: 4, background: 'var(--adm-bg-input)' }}>
                <div style={{ height: '100%', width: `${(r.count / maxLoss) * 100}%`, borderRadius: 4, background: BAD }} />
              </div>
            </div>
          ))}
        </Panel>
      </div>
      {data.recovery.total > 0 && <RecoveryPanel data={data.recovery} />}
    </>
  );
};

const amount = (v: number, money: boolean) => (money ? formatBRL(Math.round(v)) : (Math.round(v * 10) / 10).toLocaleString('pt-BR'));
const Change: React.FC<{ now: number | null; before: number | null; lowerIsBetter?: boolean; format: (v: number) => string }> = ({ now, before, lowerIsBetter, format }) => {
  if (now === null || before === null || (!now && !before)) return null;
  const good = lowerIsBetter ? now <= before : now >= before;
  return <span style={{ fontSize: '0.68rem', fontWeight: 800, color: now === before ? 'var(--adm-text-muted)' : good ? '#10B981' : BAD }}>antes {format(before)}</span>;
};

/** Um cartão por pessoa do comercial: meta do mês, o que falta, comparação e atendimento. */
const Team: React.FC<{ people: CommercialDashboardData['collaborators']; goals: TodayData['personGoals'] }> = ({ people, goals }) => {
  if (!people.length) return <Panel><EmptyHint>Nenhum SDR ou Closer definido nos funis.</EmptyHint></Panel>;
  const figure = (label: string, value: React.ReactNode, extra?: React.ReactNode) => (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '2px', minWidth: 0 }}>
      <span style={muted}>{label}</span>
      <span style={{ ...title, fontSize: '1rem', fontWeight: 800 }}>{value}</span>
      {extra}
    </div>
  );
  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 420px), 1fr))', gap: '16px', alignItems: 'stretch' }}>
      {people.map(c => (
        <Panel key={c.id} style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <Avatar name={c.name} url={c.avatarUrl} size={36} />
            <span style={{ ...title, fontSize: '0.92rem', fontWeight: 800, flex: 1 }}>{c.name}</span>
            <span style={{ textAlign: 'right' }}>
              <span style={{ ...title, fontSize: '1.1rem', fontWeight: 800 }}>{c.deliveries}</span> <span style={muted}>{c.deliveriesLabel}</span>
              <div><Change now={c.deliveries} before={c.deliveriesPrev} format={v => String(v)} /></div>
            </span>
          </div>
          <div style={{ flex: 1 }}>
            {!(goals[c.id] || []).length ? <div style={muted}>Sem meta individual neste mês.</div> : goals[c.id].map(g => (
              <div key={g.id} style={{ padding: '6px 0' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: '8px', fontSize: '0.78rem', marginBottom: '5px' }}>
                  <span style={{ ...title, fontWeight: 700 }}>Meta de {g.label.toLowerCase()}</span>
                  <span style={{ ...title, fontWeight: 800 }}>{amount(g.done, g.money)} <span style={muted}>de {amount(g.target, g.money)} · {Math.round(g.pct)}%</span></span>
                </div>
                <div style={{ position: 'relative', height: 8, borderRadius: 4, background: 'var(--adm-bg-input)' }}>
                  <div style={{ height: '100%', width: `${Math.min(100, g.pct)}%`, borderRadius: 4, background: g.pct >= g.expected ? '#10B981' : ORANGE }} />
                  <span style={{ position: 'absolute', left: `${Math.min(100, g.expected)}%`, top: -2, bottom: -2, width: 2, background: 'var(--adm-text-title)' }} />
                </div>
                <div style={{ ...muted, marginTop: '5px' }}>
                  {g.done >= g.target ? 'Meta batida.' : <>Falta <strong style={title}>{amount(g.target - g.done, g.money)}</strong> · {amount(g.perDay, g.money)} por dia</>}
                </div>
              </div>
            ))}
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: '10px', paddingTop: '12px', borderTop: '1px solid var(--adm-border)' }}>
            {figure('Mensagens', <DrillTarget k={c.messages ? `msgs|${c.id}` : undefined}>{c.messages.toLocaleString('pt-BR')}</DrillTarget>)}
            {figure('1ª resposta', formatMinutes(c.avgResponseMinutes), <Change now={c.avgResponseMinutes} before={c.avgResponsePrev} lowerIsBetter format={v => formatMinutes(Math.round(v))} />)}
            {figure('Tempo online', c.activeMinutes === null ? '—' : formatMinutes(Math.round(c.activeMinutes)))}
          </div>
        </Panel>
      ))}
    </div>
  );
};

const Segmented: React.FC<{ value: string; onChange: (v: string) => void; options: readonly (readonly [string, string])[] }> = ({ value, onChange, options }) => (
  <div style={{ display: 'inline-flex', flexWrap: 'wrap', alignSelf: 'flex-start', padding: '3px', gap: '2px', borderRadius: '10px', background: 'var(--adm-bg-input)', border: '1px solid var(--adm-border)' }}>
    {options.map(([id, label]) => {
      const on = value === id;
      return (
        <button key={id} type="button" aria-pressed={on} onClick={() => onChange(id)} style={{
          border: `1px solid ${on ? 'var(--adm-border)' : 'transparent'}`, borderRadius: '8px', padding: '5px 14px', cursor: 'pointer', fontFamily: 'inherit',
          fontSize: '0.78rem', fontWeight: 800, background: on ? 'var(--adm-bg-card)' : 'transparent', color: on ? 'var(--adm-text-title)' : 'var(--adm-text-muted)',
        }}>{label}</button>
      );
    })}
  </div>
);
export { Segmented };

const Heading: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <h3 style={{ ...title, margin: '10px 0 0', fontSize: '1rem', fontWeight: 800 }}>{children}</h3>
);

export const AnalysisTab: React.FC<{
  view: 'analysis' | 'team'; data: CommercialDashboardData; masterId: string; venueIds: string[];
  sellerId?: string; today: TodayData; funnel?: CommercialFunnel;
}> = ({ view, data, masterId, venueIds, sellerId, today, funnel }) => {
  // só o comercial (SDR e Closer); com o filtro de vendedor, só a pessoa escolhida
  const team = data.collaborators.filter(c => !c.isAgent && (!sellerId || c.id === sellerId));
  if (view === 'team') {
    return (
      <>
        <Team people={team} goals={today.personGoals} />
        {data.agents.length > 0 && <AgentsPanel agents={data.agents} />}
      </>
    );
  }
  return (
    <>
      <Heading>Agendamentos</Heading>
      <Appointments data={data} />
      <Heading>Jornada e perdas</Heading>
      <Journey data={data} masterId={masterId} today={today} funnel={funnel} />
      <Heading>Resultado</Heading>
      <Result data={data} masterId={masterId} venueIds={venueIds} />
    </>
  );
};
