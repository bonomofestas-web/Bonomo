// Aba Análise: o detalhe dividido por assunto, no mesmo visual da tela principal.
import { CallStatsPanel } from './CallStatsPanel';
import { formatClock } from '../../../services/callService';
import React, { useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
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
import { Cfg, useDashEdit } from './DashEdit';

const BLUE = 'var(--brand, #0284C7)';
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
          <SectionTitle>Negócio por negócio</SectionTitle>
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse' }}>
              <thead><tr>{['Negócio', 'Leads', 'Contratos', 'Faturamento', 'Variação', 'Conversão', 'Ticket médio'].map((h, i) => <th key={h} style={i ? th : { ...th, ...first }}>{h}</th>)}</tr></thead>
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
  const s = a.split;
  const cards = [
    ['Marcados no período', 'booked', a.booked, false, `${s.bookedHere} para este período · ${s.bookedLater} para depois`],
    ['Agendados para o período', 'scheduled', a.scheduled, false, 'O que está na agenda deste período'],
    ['Comparecimentos', 'done', a.done, false, `${a.done.current - s.doneAfterResched} na primeira data · ${s.doneAfterResched} após remarcação`],
    ['Não compareceram', 'noshow', a.noShow, true, `${a.noShow.current - s.noShowAfterResched} na primeira data · ${s.noShowAfterResched} após remarcação${a.noShowRate.current === null ? '' : ` · ${num(a.noShowRate.current)}% dos finalizados`}`],
    ['Remarcados', 'resched', a.resched, true, `${s.movedHere} para este período · ${s.movedLater} para depois${s.movedNoDate ? ` · ${s.movedNoDate} sem nova data` : ''} · ${s.movedAttended} já compareceram`],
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


const Heading: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <h3 style={{ ...title, margin: '10px 0 0', fontSize: '1rem', fontWeight: 800 }}>{children}</h3>
);

type Person = CommercialDashboardData['collaborators'][number];
const dmy = (iso: string) => iso.split('-').reverse().slice(0, 2).join('/');

/** Números de cada pessoa do comercial, com a média do time ao lado. Metas ficam na tela de Metas. */
const CALL_FIGS = ['Ligações feitas', 'Ligações atendidas', 'Tempo médio de ligação'];
const USE_FIGS = ['Dias online', 'Produtivo por dia', 'Aproveitamento'];
const SDR_FIGS = [...USE_FIGS, '1ª resposta', 'Tempo de resposta', 'Mensagens enviadas', 'Leads atendidos', 'Agendamentos feitos', 'Compareceram', 'Não compareceram', 'Taxa de comparecimento', 'Faltas remarcadas', 'Taxa de remarcação', 'Leads assumidos pelo avatar', ...CALL_FIGS];
const CLOSER_FIGS = [...USE_FIGS, '1ª resposta', 'Tempo de resposta', 'Mensagens enviadas', 'Leads atendidos', 'Atendidos que compareceram', 'Desses, compraram', 'Conversão', 'Vendas no período', 'Faturamento', 'Ticket médio', ...CALL_FIGS];
const figOptions = (list: string[]) => list.map(l => ({ key: `team:${l}`, label: l }));

const Team: React.FC<{ people: Person[]; usage: CommercialDashboardData['usageWindow']; calls: TodayData['callStats']['byPerson'] }> = ({ people, usage, calls }) => {
  const { editing, hidden } = useDashEdit();
  if (!people.length) return <Panel><EmptyHint>Nenhum SDR ou Closer definido nos funis.</EmptyHint></Panel>;
  const num = (v: number) => (Math.round(v * 10) / 10).toLocaleString('pt-BR');
  const pct = (part: number, total: number) => (total ? `${Math.round((part / total) * 100)}%` : '—');
  const avg = (list: Person[], get: (c: Person) => number | null) => {
    const values = list.map(get).filter((v): v is number => v !== null);
    return values.length ? values.reduce((a, b) => a + b, 0) / values.length : null;
  };
  const figure = (label: string, value: React.ReactNode, team?: string, own?: string) => (!editing && hidden.includes(`team:${label}`)) ? null : (
    <div key={label} style={{ display: 'flex', flexDirection: 'column', gap: '2px', minWidth: 0 }}>
      <span style={muted}>{label}</span>
      <span style={{ ...title, fontSize: '1.05rem', fontWeight: 800 }}>{value}</span>
      {own ? <span style={{ ...muted, fontSize: '0.66rem' }}>{own}</span> : team && <span style={{ ...muted, fontSize: '0.66rem' }}>time: {team}</span>}
    </div>
  );
  // Porcentagem sempre com o número equivalente embaixo ("5 de 20"); clicar abre a lista do numerador
  const rateFig = (label: string, c: Person, what: string, part: number, base: number) => figure(label, <DrillTarget k={part ? `tm|${c.id}|${what}` : undefined}>{pct(part, base)}</DrillTarget>, undefined, `${part.toLocaleString('pt-BR')} de ${base.toLocaleString('pt-BR')}`);
  const link = (c: Person, what: string, v: number) => <DrillTarget k={v ? `tm|${c.id}|${what}` : undefined}>{v.toLocaleString('pt-BR')}</DrillTarget>;
  // gerente tambem atende, mas lidera o time: fica no fim da lista
  const ordered = [...people].sort((a, b) => Number(a.isManager) - Number(b.isManager));
  const sdrs = ordered.filter(c => c.isSdr);
  const closers = ordered.filter(c => c.isCloser);
  const mean = (list: Person[], get: (c: Person) => number) => num(avg(list, get) || 0);
  const minutes = (list: Person[], get: (c: Person) => number | null) => { const v = avg(list, get); return formatMinutes(v === null ? null : Math.round(v)); };
  const grid: React.CSSProperties = { display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: '12px' };
  const card = (c: Person, rowsRaw: React.ReactNode[][], figs: string[]) => {
    const rows = rowsRaw.map(r => r.filter(Boolean)).filter(r => r.length);
    return (
    <Cfg key={c.id} id={`person:${c.id}`} label={c.name} options={figOptions(figs)}>
    <Panel style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
        <Avatar name={c.name} url={c.avatarUrl} size={36} />
        <span style={{ flex: 1, minWidth: 0 }}>
          <span style={{ ...title, display: 'block', fontSize: '0.92rem', fontWeight: 800 }}>{c.name}</span>
          {c.cargo && <span style={muted}>{c.cargo}</span>}
        </span>
        {(c.activeMinutes !== null || c.productiveMinutes !== null || usage.onlineUndefined || usage.productiveUndefined) && (
          <span style={{ ...muted, textAlign: 'right' }}>
            online {c.activeMinutes !== null ? formatMinutes(Math.round(c.activeMinutes)) : usage.onlineUndefined ? 'indefinido' : '—'}<br />
            produtivo {c.productiveMinutes !== null ? formatMinutes(Math.round(c.productiveMinutes)) : usage.productiveUndefined ? 'indefinido' : '—'}
          </span>
        )}
      </div>
      {rows.map((row, i) => <div key={i} style={{ ...grid, ...(i ? { paddingTop: '12px', borderTop: '1px solid var(--adm-border)' } : null) }}>{row}</div>)}
    </Panel>
    </Cfg>
    );
  };
  // Produtividade do período pela média dos dias em que a pessoa esteve online
  const useRow = (c: Person, list: Person[]) => {
    const share = avg(list, x => x.productiveShare);
    return [
      figure('Dias online', c.activeDays ? c.activeDays.toLocaleString('pt-BR') : '—', mean(list.filter(x => x.activeDays), x => x.activeDays)),
      figure('Produtivo por dia', c.productivePerDay === null ? '—' : formatMinutes(Math.round(c.productivePerDay)), minutes(list, x => x.productivePerDay)),
      figure('Aproveitamento', c.productiveShare === null ? '—' : `${Math.round(c.productiveShare)}%`, share === null ? '—' : `${Math.round(share)}%`),
    ];
  };
  const service = (c: Person, list: Person[]) => [useRow(c, list), [
    figure('1ª resposta', formatMinutes(c.avgResponseMinutes), minutes(list, x => x.avgResponseMinutes)),
    figure('Tempo de resposta', formatMinutes(c.avgReplyMinutes), minutes(list, x => x.avgReplyMinutes)),
  ], [
    figure('Mensagens enviadas', <DrillTarget k={c.messages ? `msgs|${c.id}` : undefined}>{c.messages.toLocaleString('pt-BR')}</DrillTarget>, mean(list, x => x.messages)),
    figure('Leads atendidos', <DrillTarget k={c.conversations ? `conv|${c.id}` : undefined}>{c.conversations.toLocaleString('pt-BR')}</DrillTarget>, mean(list, x => x.conversations)),
  ], callRow(c)];
  // Uma linha só de ligações em cada ficha: feitas, atendidas e tempo médio de conversa
  const callRow = (c: Person) => {
    const r = calls.find(x => x.id === c.id);
    return [
      figure('Ligações feitas', (r?.count || 0).toLocaleString('pt-BR')),
      figure('Ligações atendidas', r ? `${r.answered} de ${r.count}` : '0'),
      figure('Tempo médio de ligação', r?.answered ? formatClock(Math.round(r.seconds / r.answered)) : '—'),
    ];
  };
  const columns: React.CSSProperties = { display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 420px), 1fr))', gap: '16px', alignItems: 'stretch' };
  return (
    <>
      <span style={muted}>
        Tempo de resposta: típico (mediana), das 8h às 20h. Online: sistema aberto, para após 15 min parado.
        {(usage.onlineUndefined || usage.onlinePartial || usage.productiveUndefined || usage.productivePartial) && (
          <> Tempo online só é contado a partir de {dmy(usage.onlineFrom)} e o produtivo a partir de {dmy(usage.productiveFrom)}; antes disso a medição não era confiável e fica indefinido.</>
        )}
      </span>
      {sdrs.length > 0 && <>
        <Heading>SDRs</Heading>
        <div style={columns}>
          {sdrs.map(c => card(c, [
            ...service(c, sdrs),
            [
              figure('Agendamentos feitos', link(c, 'booked', c.stats.booked), mean(sdrs, x => x.stats.booked)),
              figure('Compareceram', link(c, 'attended', c.stats.attended), mean(sdrs, x => x.stats.attended)),
              figure('Não compareceram', link(c, 'noShow', c.stats.noShow), mean(sdrs, x => x.stats.noShow)),
            ],
            [
              rateFig('Taxa de comparecimento', c, 'attended', c.stats.attended, c.stats.attended + c.stats.noShow),
              figure('Faltas remarcadas', link(c, 'rebooked', c.stats.rebooked), mean(sdrs, x => x.stats.rebooked)),
              rateFig('Taxa de remarcação', c, 'rebooked', c.stats.rebooked, c.stats.noShow),
            ],
            [figure('Leads assumidos pelo avatar', link(c, 'lost', c.stats.lostToAgent), mean(sdrs, x => x.stats.lostToAgent))],
          ], SDR_FIGS))}
        </div>
      </>}
      {closers.length > 0 && <>
        <Heading>Vendas</Heading>
        <div style={columns}>
          {closers.map(c => card(c, [
            ...service(c, closers),
            [
              figure('Atendidos que compareceram', link(c, 'closerAttended', c.stats.closerAttended), mean(closers, x => x.stats.closerAttended)),
              figure('Desses, compraram', link(c, 'closerSold', c.stats.closerSold), mean(closers, x => x.stats.closerSold)),
              rateFig('Conversão', c, 'closerSold', c.stats.closerSold, c.stats.closerAttended),
            ],
            [
              figure('Vendas no período', c.stats.sales.toLocaleString('pt-BR'), mean(closers, x => x.stats.sales)),
              figure('Faturamento', formatBRL(c.stats.revenue), formatBRL(Math.round(avg(closers, x => x.stats.revenue) || 0))),
              figure('Ticket médio', c.stats.sales ? formatBRL(Math.round(c.stats.revenue / c.stats.sales)) : '—'),
            ],
          ], CLOSER_FIGS))}
        </div>
      </>}
    </>
  );
};

const stepButton: React.CSSProperties = { border: 0, background: 'transparent', cursor: 'pointer', display: 'inline-flex', alignItems: 'center', padding: '0 3px', borderRadius: 7, color: 'var(--adm-text-title)', fontFamily: 'inherit' };

const Segmented: React.FC<{
  value: string; onChange: (v: string) => void; options: readonly (readonly [string, string])[];
  /** Setas em volta da opção marcada (ex.: andar dia a dia em "Hoje"). */
  stepper?: { id: string; onStep: (delta: number) => void };
}> = ({ value, onChange, options, stepper }) => (
  <div style={{ display: 'inline-flex', flexWrap: 'wrap', alignSelf: 'flex-start', padding: '3px', gap: '2px', borderRadius: '10px', background: 'var(--adm-bg-input)', border: '1px solid var(--adm-border)' }}>
    {options.map(([id, label]) => {
      const on = value === id;
      const button = (
        <button key={id} type="button" aria-pressed={on} onClick={() => onChange(id)} style={{
          border: `1px solid ${on ? 'var(--adm-border)' : 'transparent'}`, borderRadius: '8px', padding: '5px 14px', cursor: 'pointer', fontFamily: 'inherit',
          fontSize: '0.78rem', fontWeight: 800, background: on ? 'var(--adm-bg-card)' : 'transparent', color: on ? 'var(--adm-text-title)' : 'var(--adm-text-muted)',
        }}>{label}</button>
      );
      if (!on || stepper?.id !== id) return button;
      return (
        <span key={id} style={{ display: 'inline-flex', alignItems: 'stretch', gap: '1px' }}>
          <button type="button" aria-label="Dia anterior" title="Dia anterior" onClick={() => stepper.onStep(-1)} style={stepButton}><ChevronLeft size={15} /></button>
          {button}
          <button type="button" aria-label="Próximo dia" title="Próximo dia" onClick={() => stepper.onStep(1)} style={stepButton}><ChevronRight size={15} /></button>
        </span>
      );
    })}
  </div>
);
export { Segmented };

export const AnalysisTab: React.FC<{
  view: 'analysis' | 'team'; data: CommercialDashboardData; masterId: string; venueIds: string[];
  sellerId?: string; today: TodayData; funnel?: CommercialFunnel;
}> = ({ view, data, masterId, venueIds, sellerId, today, funnel }) => {
  // só o comercial (SDR e Closer); com o filtro de vendedor, só a pessoa escolhida
  const team = data.collaborators.filter(c => !c.isAgent && (!sellerId || c.id === sellerId));
  if (view === 'team') {
    return (
      <>
        <Team people={team} usage={data.usageWindow} calls={today.callStats.byPerson} />
        <Cfg id="block:calls" label="Ligações">
          <Heading>Ligações</Heading>
          <CallStatsPanel stats={today.callStats} by="person" nameOf={id => data.collaborators.find(c => c.id === id)?.name || data.base.nameOf(id)} />
        </Cfg>
        {data.agents.length > 0 && <Cfg id="block:agents" label="Avatares de IA"><Heading>Avatares</Heading><AgentsPanel agents={data.agents} /></Cfg>}
      </>
    );
  }
  return (
    <>
      <Cfg id="block:appts" label="Agendamentos"><Heading>Agendamentos</Heading><Appointments data={data} /></Cfg>
      <Cfg id="block:journey" label="Jornada e perdas"><Heading>Jornada e perdas</Heading><Journey data={data} masterId={masterId} today={today} funnel={funnel} /></Cfg>
      <Cfg id="block:result" label="Resultado"><Heading>Resultado</Heading><Result data={data} masterId={masterId} venueIds={venueIds} /></Cfg>
    </>
  );
};
