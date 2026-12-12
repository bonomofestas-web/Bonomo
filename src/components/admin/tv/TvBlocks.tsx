import React from 'react';
import { SafeAvatar } from '../SafeAvatar';
import { Chart, Podium } from './TvCharts';
import { TV_COLS, TV_ROWS, tvScopeKey, type TvChart, type TvBlock, type TvBlockType, type TvData, type TvPeriod, type TvRules, type TvWaiting } from '../../../types/tv';

export const BLOCK_LABEL: Record<TvBlockType, string> = {
  goal: 'Meta do período',
  ranking: 'Pódio',
  team: 'Desempenho do time',
  numbers: 'Números',
  evolution: 'Evolução diária',
  funnel: 'Funil',
  opportunities: 'Oportunidades em aberto',
  agenda: 'Agenda de hoje',
  waiting: 'Aguardando resposta',
  text: 'Mural',
  image: 'Imagem',
  clock: 'Relógio',
  intake: 'Entrada comercial',
  journey: 'Funil de qualificação',
  tastingDates: 'Próximas degustações',
};

const CHART_LABEL: Record<TvChart, string> = {
  podium: 'Pódio', list: 'Lista', bars: 'Barras', columns: 'Colunas', donut: 'Rosca (pizza)', funnel: 'Funil', lines: 'Linhas', numbers: 'Números grandes',
};
/** Tipos de gráfico que cada conteúdo aceita; o primeiro é o padrão. */
const CHARTS: Partial<Record<TvBlockType, TvChart[]>> = {
  goal: ['bars', 'donut'],
  ranking: ['podium', 'list', 'bars'],
  intake: ['bars', 'columns', 'donut'],
  journey: ['funnel', 'bars', 'columns'],
  funnel: ['bars', 'funnel', 'columns', 'donut'],
  opportunities: ['bars', 'columns', 'donut'],
  evolution: ['columns', 'lines'],
  numbers: ['numbers', 'bars', 'columns'],
};
export const chartOptions = (type: TvBlockType) => (CHARTS[type] || []).map(value => ({ value, label: CHART_LABEL[value] }));
const chartOf = (block: TvBlock): TvChart => {
  const allowed = CHARTS[block.type] || [];
  return block.config.chart && allowed.includes(block.config.chart) ? block.config.chart : allowed[0] || 'bars';
};

export const money = (v: number) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 });

export const formatWait = (ms: number) => {
  const min = Math.floor(ms / 60_000);
  return min < 60 ? `${min} min` : `${Math.floor(min / 60)}h${String(min % 60).padStart(2, '0')}`;
};

const periodText = (p: TvPeriod, data: TvData) =>
  p === 'today' ? 'hoje' : p === 'week' ? 'na semana atual' : p === 'quarter' ? 'nos últimos 90 dias' : `em ${data.periodLabel}`.replace('em semana', 'na semana');

const Empty: React.FC<{ text: string }> = ({ text }) => <div className="tv-small" style={{ textAlign: 'center' }}>{text}</div>;

const Stats: React.FC<{ items: Array<{ label: string; value: number; color?: string }> }> = ({ items }) => (
  <div style={{ display: 'grid', gridTemplateColumns: `repeat(${items.length}, 1fr)`, gap: '2cqmin', textAlign: 'center' }}>
    {items.map(i => (
      <div key={i.label} style={{ minWidth: 0 }}>
        <div style={{ fontSize: 'min(16cqh, 7cqw)', fontWeight: 800, lineHeight: 1.1, color: i.color }}>{i.value}</div>
        <div style={{ fontSize: 'min(6cqh, 2.2cqw)', color: 'var(--tv-muted)' }}>{i.label}</div>
      </div>
    ))}
  </div>
);

const Goal: React.FC<{ block: TvBlock; data: TvData }> = ({ block, data }) => {
  const revenue = block.config.metric === 'revenue';
  const closings = data.goal.closings;
  const pct = revenue ? data.goal.revenue?.pct : closings.target ? Math.round((closings.actual / closings.target) * 100) : undefined;
  if (pct === undefined) return <Empty text="Nenhuma meta ativa para as unidades desta tela." />;
  const values = data.goal.revenue;
  return (
    <>
      {chartOf(block) === 'donut' ? (
        <svg viewBox="0 0 42 42" style={{ flex: 1, minHeight: 0, width: '100%' }}>
          <circle cx="21" cy="21" r="15.915" fill="none" stroke="var(--tv-track)" strokeWidth="5" />
          <circle cx="21" cy="21" r="15.915" fill="none" stroke={pct >= 100 ? '#10b981' : 'var(--tv-accent)'} strokeWidth="5" strokeDasharray={`${Math.min(100, pct)} ${100 - Math.min(100, pct)}`} strokeDashoffset="25" />
          <text x="21" y="23.5" textAnchor="middle" fontSize="8" fontWeight="800" fill="var(--tv-text)">{pct}%</text>
        </svg>
      ) : (
        <>
          <div className="tv-big" style={{ textAlign: 'center' }}>{pct}%</div>
          <div className="tv-track"><div className="tv-fill" style={{ width: `${Math.min(100, pct)}%`, background: pct >= 100 ? '#10b981' : undefined }} /></div>
        </>
      )}
      <div className="tv-small" style={{ textAlign: 'center' }}>
        {!revenue && `${closings.actual} de ${closings.target} fechamentos`}
        {revenue && values?.target !== undefined && `${money(values.actual || 0)} de ${money(values.target)}`}
      </div>
    </>
  );
};

const Intake: React.FC<{ block: TvBlock; data: TvData }> = ({ block, data }) => {
  const period = block.config.period || 'month';
  const i = data.intake[period];
  return (
    <>
      <div className="tv-big" style={{ textAlign: 'center' }}>{i.total}</div>
      <div className="tv-small" style={{ textAlign: 'center' }}>leads que entraram {periodText(period, data)}, por origem</div>
      <Chart rows={i.sources} kind={chartOf(block)} />
    </>
  );
};

const Journey: React.FC<{ block: TvBlock; data: TvData }> = ({ block, data }) => {
  const period = block.config.period || 'month';
  const j = data.journey[period];
  const steps = [
    { name: 'Entraram', count: j.captured, color: 'var(--tv-accent)' },
    { name: j.mqlInUse ? 'Qualificados' : 'Em qualificação', count: j.qualified, color: '#8b5cf6' },
    { name: 'Agendaram', count: j.scheduled, color: '#f59e0b' },
    { name: 'Fecharam', count: j.won, color: '#10b981' },
  ];
  const rows = steps.map((s, i) => ({
    ...s, note: i > 0 && steps[i - 1].count ? `${Math.round((s.count / steps[i - 1].count) * 100)}%` : undefined,
  }));
  return (
    <>
      <Chart rows={rows} kind={chartOf(block)} />
      <div className="tv-note" style={{ textAlign: 'center' }}>Leads que entraram {periodText(period, data)}{chartOf(block) === 'columns' ? '' : ' · % sobre a etapa anterior'}</div>
    </>
  );
};

const TastingDates: React.FC<{ block: TvBlock; data: TvData }> = ({ block, data }) => {
  const units = data.tastingDates;
  if (!units.some(u => u.dates.length)) return <Empty text="Nenhuma data de degustação configurada ou marcada." />;
  return (
    <div style={{ display: 'grid', gridTemplateColumns: `repeat(${units.length}, minmax(0, 1fr))`, gap: '3cqw', flex: 1, minHeight: 0, alignContent: 'center' }}>
      {units.map(u => (
        <div key={u.venueId} style={{ display: 'flex', flexDirection: 'column', gap: '4cqh', minWidth: 0 }}>
          {units.length > 1 && <div className="tv-mid" style={{ color: 'var(--tv-accent)', textAlign: 'center' }}>{u.venue}</div>}
          {!u.dates.length && <Empty text="Sem datas." />}
          {u.dates.map(d => {
            const capacity = block.config.capacity || d.capacity;
            const ratio = capacity
              ? Math.max(d.families / capacity, !block.config.capacity && d.paxCapacity ? d.pax / d.paxCapacity : 0)
              : undefined;
            const color = ratio === undefined ? 'var(--tv-accent)' : ratio >= 1 ? '#10b981' : ratio >= 0.75 ? '#f59e0b' : 'var(--tv-accent)';
            const status = ratio === undefined ? '' : ratio >= 1 ? 'Lotado' : ratio >= 0.75 ? 'Quase lotando' : `Faltam ${Math.max(0, capacity! - d.families)} vagas`;
            const date = new Date(`${d.date}T12:00:00`);
            return (
              <div key={d.date} style={{ display: 'flex', flexDirection: 'column', gap: '1cqh' }}>
                <div className="tv-row" style={{ justifyContent: 'space-between' }}>
                  <span className="tv-mid" style={{ textTransform: 'capitalize' }}>{date.toLocaleDateString('pt-BR', { weekday: 'short', day: '2-digit', month: '2-digit' })}</span>
                  <span className="tv-mid" style={{ color }}>{d.families}{capacity ? ` de ${capacity}` : ''}</span>
                </div>
                {ratio !== undefined && <div className="tv-track" style={{ height: '4cqh' }}><div className="tv-fill" style={{ width: `${Math.min(100, ratio * 100)}%`, background: color }} /></div>}
                <div className="tv-small">{[status, d.pax ? `${d.pax} pessoas` : ''].filter(Boolean).join(' · ')}</div>
              </div>
            );
          })}
        </div>
      ))}
    </div>
  );
};

const pctText = (v: number | null) => (v === null ? '—' : `${Math.round(v)}%`);

const Ranking: React.FC<{ block: TvBlock; data: TvData }> = ({ block, data }) => {
  const sdr = block.config.role === 'sdr';
  const places = sdr
    ? data.ranking.sdr.map(r => ({
        name: r.name, avatar: r.avatar, count: r.count, main: `${r.count} ${r.count === 1 ? 'marcado' : 'marcados'}`,
        lines: [`${r.done ?? 0} ${r.done === 1 ? 'realizado' : 'realizados'}`, `Comparecimento ${pctText(r.attendRate)}`],
      }))
    : data.ranking.closer.map(r => ({
        name: r.name, avatar: r.avatar, count: r.total ?? r.count,
        main: r.total !== undefined ? money(r.total) : `${r.count} ${r.count === 1 ? 'venda' : 'vendas'}`,
        lines: [
          ...(r.total !== undefined ? [`${r.count} ${r.count === 1 ? 'contrato' : 'contratos'}`] : []),
          ...(r.partner ? [`SDR ${r.partner.split(' ')[0]} (${r.partnerCount})`] : []),
        ],
      }));
  if (!places.length) return <Empty text={sdr ? 'Ainda sem atividade de SDR no período.' : 'Ainda sem venda de Closer no período.'} />;
  const footnote = sdr ? 'Ordem pelos agendamentos marcados no período' : 'Ordem pelo valor vendido no período';
  const chart = chartOf(block);
  if (chart === 'podium') return <Podium places={places.slice(0, 5)} footnote={footnote} />;
  return (
    <>
      {chart === 'bars' ? (
        <Chart kind="bars" rows={places.slice(0, 5).map((p, i) => ({ name: `${i + 1}º ${p.name}`, count: sdr ? data.ranking.sdr[i].count : data.ranking.closer[i].count }))} />
      ) : places.slice(0, 5).map((p, i) => (
        <div className="tv-row" key={`${p.name}-${i}`}>
          <span className="tv-small" style={{ width: '1.8em' }}>{i + 1}º</span>
          <SafeAvatar src={p.avatar} name={p.name} size={32} />
          <span className="tv-grow tv-small" style={{ color: 'var(--tv-text)' }}>{p.name}</span>
          <span className="tv-note">{p.lines.join(' · ')}</span>
          <span className="tv-mid">{p.main}</span>
        </div>
      ))}
      <div className="tv-note" style={{ textAlign: 'center' }}>{footnote}</div>
    </>
  );
};

const Team: React.FC<{ data: TvData }> = ({ data }) => {
  if (!data.team.length) return <Empty text="Ainda sem resultados no período." />;
  const cols = 'minmax(0, 1fr) repeat(4, 11cqw)';
  return (
    <>
      <div style={{ display: 'grid', gridTemplateColumns: cols, gap: '1cqw' }} className="tv-small">
        <span>No período</span>{['Leads', 'Visitas', 'Degust.', 'Vendas'].map(h => <span key={h} style={{ textAlign: 'center' }}>{h}</span>)}
      </div>
      {data.team.map((p, i) => (
        <div key={`${p.name}-${i}`} style={{ display: 'grid', gridTemplateColumns: cols, gap: '1cqw', alignItems: 'center' }}>
          <span className="tv-row"><SafeAvatar src={p.avatar} name={p.name} size={36} /><span className="tv-grow tv-mid">{p.name}</span></span>
          {[p.leads, p.visits, p.tastings, p.sales].map((v, k) => (
            <span key={k} className="tv-mid" style={{ textAlign: 'center', color: k === 3 && v ? '#10b981' : undefined }}>{v}</span>
          ))}
        </div>
      ))}
    </>
  );
};

const Evolution: React.FC<{ block: TvBlock; data: TvData }> = ({ block, data }) => {
  const days = data.evolution;
  if (!days.length) return <Empty text="Sem dados no período." />;
  const max = Math.max(1, ...days.map(s => Math.max(s.leads, s.sales)));
  const lines = chartOf(block) === 'lines';
  const step = Math.ceil(days.length / 10); // rótulo de dia sem amontoar
  const numbers = days.length <= 16;
  const series = [{ key: 'leads' as const, name: 'Leads', color: 'var(--tv-accent)' }, { key: 'sales' as const, name: 'Vendas', color: '#10b981' }];
  return (
    <>
      <div className="tv-row tv-small" style={{ justifyContent: 'center', color: 'var(--tv-text)' }}>
        {series.map(s => (
          <span key={s.key} style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            <span style={{ width: '0.8em', height: '0.8em', borderRadius: 3, background: s.color }} />
            {s.name}: <strong>{days.reduce((t, d) => t + d[s.key], 0)}</strong>
          </span>
        ))}
      </div>
      <div style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column', gap: '0.8cqh' }}>
        <div className="tv-note">máximo em um dia: {max}</div>
        {lines ? (
          <svg viewBox="0 0 100 100" preserveAspectRatio="none" style={{ flex: 1, minHeight: 0, width: '100%', borderBottom: '1px solid var(--tv-line)' }}>
            {series.map(s => (
              <polyline key={s.key} fill="none" stroke={s.color} strokeWidth="3" strokeLinejoin="round" vectorEffect="non-scaling-stroke"
                points={days.map((d, i) => `${days.length === 1 ? 50 : (i / (days.length - 1)) * 100},${97 - (d[s.key] / max) * 92}`).join(' ')} />
            ))}
          </svg>
        ) : (
          <div style={{ flex: 1, minHeight: 0, display: 'flex', gap: '0.8cqw', borderBottom: '1px solid var(--tv-line)' }}>
            {days.map(d => (
              <div key={d.day} style={{ flex: 1, minWidth: 0, display: 'flex', alignItems: 'flex-end', gap: 2 }}>
                {series.map(s => (
                  <div key={s.key} style={{ flex: 1, height: '100%', display: 'flex', flexDirection: 'column', justifyContent: 'flex-end', alignItems: 'center' }}>
                    {numbers && d[s.key] > 0 && <span className="tv-note">{d[s.key]}</span>}
                    <div style={{ width: '100%', height: `${(d[s.key] / max) * 86}%`, background: s.color, borderRadius: '3px 3px 0 0' }} />
                  </div>
                ))}
              </div>
            ))}
          </div>
        )}
        <div style={{ display: 'flex', justifyContent: 'space-between' }}>
          {days.filter((_, i) => i % step === 0).map(d => <span key={d.day} className="tv-note">{d.day.slice(8)}/{d.day.slice(5, 7)}</span>)}
        </div>
      </div>
    </>
  );
};

const Waiting: React.FC<{ waiting: TvWaiting[]; rules: TvRules; now: number }> = ({ waiting, rules, now }) => {
  const late = waiting.filter(w => now - Date.parse(w.since) >= rules.waitingMinutes * 60_000);
  if (!late.length) return <Empty text="Ninguém esperando. Atendimento em dia." />;
  return (
    <>
      <div className="tv-big" style={{ color: '#f59e0b', textAlign: 'center' }}>{late.length}</div>
      {late.slice(0, 4).map(w => (
        <div className="tv-row" key={w.id}>
          <span className="tv-grow tv-small" style={{ color: 'var(--tv-text)' }}>{w.name}{w.owner ? ` · ${w.owner.split(' ')[0]}` : ''}</span>
          <span className="tv-small">{formatWait(now - Date.parse(w.since))}</span>
        </div>
      ))}
    </>
  );
};

const Clock: React.FC = () => {
  const [now, setNow] = React.useState(() => new Date());
  React.useEffect(() => {
    const t = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(t);
  }, []);
  return (
    <div style={{ textAlign: 'center' }}>
      <div style={{ fontSize: 'min(36cqh, 18cqw)', fontWeight: 800, lineHeight: 1, fontVariantNumeric: 'tabular-nums' }}>
        {now.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}
      </div>
      <div style={{ fontSize: 'min(9cqh, 4.5cqw)', color: 'var(--tv-muted)' }}>
        {now.toLocaleDateString('pt-BR', { weekday: 'long', day: '2-digit', month: 'long' })}
      </div>
    </div>
  );
};

export const TvBlockContent: React.FC<{ block: TvBlock; data: TvData | null; waiting: TvWaiting[]; rules: TvRules }> = ({ block, data: screenData, waiting, rules }) => {
  // bloco com unidades proprias le os numeros calculados so para elas
  const ids = block.config.venueIds || [];
  const data = (ids.length && screenData?.scoped?.[tvScopeKey(ids)]) || screenData;
  const title = block.config.title ?? BLOCK_LABEL[block.type];
  if (block.type === 'image') {
    return block.config.imageUrl
      ? <img src={block.config.imageUrl} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
      : <div className="tv-inner"><div className="tv-body"><Empty text="Envie uma imagem para este bloco." /></div></div>;
  }
  const body = () => {
    if (block.type === 'clock') return <Clock />;
    if (block.type === 'text') return <div className="tv-mid" style={{ whiteSpace: 'pre-wrap', textAlign: 'center' }}>{block.config.text || 'Escreva o recado no editor.'}</div>;
    if (block.type === 'waiting') return <Waiting waiting={waiting} rules={rules} now={Date.now()} />;
    if (!data) return <Empty text="Carregando..." />;
    switch (block.type) {
      case 'goal': return <Goal block={block} data={data} />;
      case 'ranking': return <Ranking block={block} data={data} />;
      case 'team': return <Team data={data} />;
      case 'intake': return <Intake block={block} data={data} />;
      case 'journey': return <Journey block={block} data={data} />;
      case 'tastingDates': return <TastingDates block={block} data={data} />;
      case 'evolution': return <Evolution block={block} data={data} />;
      case 'numbers': {
        const period = block.config.period || 'month';
        const n = data.numbers[period === 'quarter' ? 'month' : period];
        const items = [{ label: 'Leads', value: n.leads }, { label: 'Visitas', value: n.visits }, { label: 'Degustações', value: n.tastings }, { label: 'Vendas', value: n.sales }];
        const kind = chartOf(block);
        return (
          <>
            {kind === 'numbers' ? <Stats items={items} /> : <Chart kind={kind} rows={items.map(i => ({ name: i.label, count: i.value }))} />}
            <div className="tv-small" style={{ textAlign: 'center' }}>{periodText(period, data)}</div>
          </>
        );
      }
      case 'funnel': {
        const funnel = data.funnels.find(f => f.id === block.config.funnelId);
        return funnel ? <Chart rows={funnel.stages} kind={chartOf(block)} /> : <Empty text="Escolha um funil neste bloco." />;
      }
      case 'opportunities': {
        const o = data.opportunities;
        return (
          <>
            <Stats items={[{ label: 'Em aberto', value: o.open }, { label: 'Quentes', value: o.hot, color: '#f97316' }, { label: 'Esperando resposta', value: o.waiting, color: o.waiting ? '#f59e0b' : undefined }, { label: 'Novas na semana', value: o.newWeek, color: '#10b981' }]} />
            <Chart rows={o.stages} kind={chartOf(block)} />
          </>
        );
      }
      case 'agenda':
        return data.agenda.length ? (
          <>
            {data.agenda.map(a => (
              <div className="tv-row" key={a.id}>
                <span className="tv-mid" style={{ color: 'var(--tv-accent)' }}>{a.time}</span>
                <span className="tv-grow tv-mid">{a.name}</span>
                <span className="tv-small">{a.kind}</span>
              </div>
            ))}
          </>
        ) : <Empty text="Nada marcado para hoje." />;
      default: return null;
    }
  };
  return (
    <div className="tv-inner">
      {title && block.type !== 'clock' && <div className="tv-title">{title}</div>}
      <div className="tv-body">{body()}</div>
    </div>
  );
};

export const blockStyle = (b: TvBlock): React.CSSProperties => ({
  gridColumn: `${Math.min(b.x, TV_COLS - 1) + 1} / span ${Math.min(b.w, TV_COLS - b.x)}`,
  gridRow: `${Math.min(b.y, TV_ROWS - 1) + 1} / span ${Math.min(b.h, TV_ROWS - b.y)}`,
});
