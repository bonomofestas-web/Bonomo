// Evolução de uma pipeline: etapas na horizontal, usando as mesmas visualizações do Kanban.
import { Cfg } from './DashEdit';
import { CallStatsPanel } from './CallStatsPanel';
import { AdsPanel } from './AdsPanel';
import React, { useEffect, useState } from 'react';
import { useAdminState } from '../../../context/AdminStateContext';
import { leadService } from '../../../services/leadService';
import type { CommercialFunnel, Lead } from '../../../types/admin';
import type { TodayData } from '../../../utils/dashboardToday';
import type { CommercialDashboardData } from '../../../hooks/useCommercialDashboardData';
import { isUserDirector, isUserManager } from '../../../utils/accessPermissions';
import { useFunnelViews, applyFunnelView } from '../funnelViews/useFunnelViews';
import { FunnelViewTabs } from '../funnelViews/FunnelViewTabs';
import { commitmentMatches, periodMatches, viewFiltersOf } from '../funnelViews/viewFilters';
import { EmptyHint, Panel, SectionTitle } from './DashboardKpi';
import { DrillProvider, DrillTarget } from './DrillDown';
import { DailyChart, KpiRow } from './TodayBlocks';
import { Segmented } from './AnalysisBlocks';
import { span } from './JourneyMap';
import { MultiSelect } from '../../ui/MultiSelect';

const muted: React.CSSProperties = { fontSize: '0.72rem', color: 'var(--adm-text-muted)', fontVariantNumeric: 'tabular-nums' };
const title: React.CSSProperties = { color: 'var(--adm-text-title)', fontVariantNumeric: 'tabular-nums' };

const SHADES = ['#0A1F6B', '#12359B', '#0B5CB8', '#0284C7', '#0EA5E9', '#22B8E6'];

interface Step { id: string; name: string; count: number; drill: string; time: React.ReactNode }

/** Funil deitado: entrada à esquerda, estreitando até o fim. */
const Flow: React.FC<{ steps: Step[]; total: number }> = ({ steps, total }) => {
  // degraus iguais, para o desenho ser sempre um funil (o tamanho real está no número)
  const height = (i: number) => 92 - (i * 58) / Math.max(1, steps.length);
  return (
    <div style={{ overflowX: 'auto', padding: '16px 20px 20px' }}>
      <div style={{ display: 'flex', gap: '2px', minWidth: steps.length * 150 }}>
        {steps.map((x, i) => {
          const before = i ? steps[i - 1].count : 0;
          const a = height(i) / 2;
          const b = height(i + 1) / 2;
          const mid = (a + b) / 2 - 3;
          return (
            <div key={x.id} style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '8px', textAlign: 'center' }}>
              <span style={{ ...title, fontSize: '0.78rem', fontWeight: 800, minHeight: '2.4em', display: 'flex', alignItems: 'flex-end' }}>{x.name}</span>
              <div style={{ position: 'relative', width: '100%', height: 220 }}>
                <svg viewBox="0 0 100 100" preserveAspectRatio="none" width="100%" height="100%" aria-hidden="true">
                  <path d={`M0 ${50 - a} Q50 ${50 - mid} 100 ${50 - b} L100 ${50 + b} Q50 ${50 + mid} 0 ${50 + a} Z`} fill={SHADES[Math.min(SHADES.length - 1, Math.floor((i * SHADES.length) / steps.length))]} />
                </svg>
                <div style={{ position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', color: '#fff', fontVariantNumeric: 'tabular-nums' }}>
                  <span style={{ fontSize: '1.5rem', fontWeight: 800 }}><DrillTarget k={x.count ? x.drill : undefined}>{x.count.toLocaleString('pt-BR')}</DrillTarget></span>
                  <span style={{ fontSize: '0.72rem', fontWeight: 700 }}>{total ? Math.round((x.count / total) * 100) : 0}%</span>
                  <span style={{ fontSize: '0.62rem', opacity: 0.85 }}>de {total.toLocaleString('pt-BR')}</span>
                </div>
              </div>
              <span style={muted}>{i === 0 ? 'entrada' : before && x.count <= before ? <><strong style={title}>{Math.round((x.count / before) * 100)}%</strong> passaram da anterior ({x.count.toLocaleString('pt-BR')} de {before.toLocaleString('pt-BR')})</> : '—'}</span>
              <span style={muted}>{x.time}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
};

const MACRO: Record<string, string> = { lead: 'Entrada', scheduled: 'Agendamento', attended: 'Comparecimento', quote: 'Orçamento', sale: 'Ganho' };

type Basis = 'created' | 'moved' | 'recovered';
const BASIS: [Basis, string][] = [['created', 'Criados no período'], ['moved', 'Movimentados no período'], ['recovered', 'Recuperados']];
const BASIS_NOTE: Record<Basis, string> = {
  created: 'Base: leads que entraram no período. Cada etapa conta quem passou por ela de fato, uma vez por lead.',
  moved: 'Base: leads de qualquer data que andaram no período. Cada etapa conta só o que aconteceu dentro dele.',
  recovered: 'Base: leads de antes do período que estavam há mais de 3 dias sem responder e voltaram. Cada etapa conta o que veio depois da volta.',
};
const at = (v?: string | null) => (v ? Date.parse(v.length === 10 ? `${v}T12:00:00` : v) : NaN);

export const PipelineTab: React.FC<{
  funnel?: CommercialFunnel; pipelines: { id: string; name: string }[]; selected: string[]; onSelect: (ids: string[]) => void;
  data: CommercialDashboardData; today: TodayData; masterId: string; onOpenLead?: (leadId: string) => void;
}> = ({ funnel, pipelines, selected, onSelect, data, today, masterId, onOpenLead }) => {
  const { currentUser, collaborators } = useAdminState();
  const views = useFunnelViews(funnel?.id, currentUser?.id, masterId,
    Boolean(currentUser && (isUserDirector(currentUser as any) || isUserManager(currentUser as any))));
  const stages = funnel?.stages || [];
  const columns = applyFunnelView(stages, views.active);
  const filters = viewFiltersOf(views.active);
  const [hist, setHist] = useState<Awaited<ReturnType<typeof leadService.getStageDurations>>['rows']>([]);
  const [basis, setBasis] = useState<Basis>('created');
  const from = data.resolved.current.start.toISOString();
  const to = new Date(new Date().setHours(23, 59, 59, 999)).toISOString();
  useEffect(() => {
    let off = false;
    leadService.getStageDurations(masterId, from, to).then(r => { if (!off) setHist(r.rows); });
    return () => { off = true; };
  }, [masterId, from, to]);

  const inView = data.base.leads.filter(l => {
    const f = l as Lead & { participants?: { collaboratorId?: string }[] };
    const who = filters.collaboratorId;
    return (!filters.period || periodMatches(filters.period, l.createdAt, filters.customStartDate, filters.customEndDate))
      && (!who || l.sdrId === who || l.closerId === who || (f.participants || []).some(p => p.collaboratorId === who))
      && commitmentMatches(filters.tasting, l.tastingCommitment) && commitmentMatches(filters.visit, l.visitCommitment);
  });

  // Jornada exata dos leads que ENTRARAM no período: cada etapa conta quem esteve nela de fato
  // (histórico de movimentação + etapa atual), cada lead uma vez. Nada é presumido por estar mais à frente.
  const start = data.resolved.current.start.getTime();
  const end = data.resolved.current.end.getTime();
  const own = hist.filter(r => (!r.funnelId || r.funnelId === funnel?.id) && Date.parse(r.enteredAt) <= end);
  const visited = new Map<string, Set<string>>();
  own.forEach(r => { const set = visited.get(r.leadId); if (set) set.add(r.stageId); else visited.set(r.leadId, new Set([r.stageId])); });
  const recovered = data.base.recovered;
  const leads = inView.filter(l => {
    const t = Date.parse(l.createdAt);
    if (basis === 'created') return t >= start && t <= end && (l.funnelId === funnel?.id || visited.has(l.id));
    if (basis === 'moved') return visited.has(l.id);
    return t < start && recovered.has(l.id) && l.funnelId === funnel?.id;
  });
  const afterReturn = new Set(own.filter(r => recovered.has(r.leadId) && Date.parse(r.enteredAt) >= Date.parse(recovered.get(r.leadId)!)).map(r => `${r.leadId}|${r.stageId}`));
  const wasIn = (l: Lead, x: (typeof stages)[number]) => {
    if (basis === 'moved') return Boolean(visited.get(l.id)?.has(x.id));
    if (basis === 'recovered') return l.stage === x.id || afterReturn.has(`${l.id}|${x.id}`);
    return l.stage === x.id || Boolean(visited.get(l.id)?.has(x.id)) || Boolean(x.isWon && data.base.isClosed(l));
  };
  // fora do caminho da venda: perda, temperatura, sem resposta, falta, equipe e currículo
  const isSide = (x: (typeof stages)[number]) => Boolean(x.isLoss || x.id === 'lost' || x.alwaysCollapsed
    || /sem resposta|follow|no.?show|frio|morno|quente|colaborador|curr[ií]culo|fornecedor/i.test(x.name));
  const isMeeting = (x: (typeof stages)[number]) => Boolean(x.isMeetingStage || (x.triggers || []).some(t => t.type === 'open_schedule'));
  // visita e degustação seguidas são o mesmo degrau (agendou): o lead faz uma, a outra ou as duas
  const path = columns.filter(x => !isSide(x)).reduce<{ id: string; name: string; members: typeof stages }[]>((list, x) => {
    const stage = stages.find(s => s.id === x.id) || (x as (typeof stages)[number]);
    const last = list[list.length - 1];
    if (last && isMeeting(stage) && isMeeting(last.members[0])) { last.members.push(stage); last.name = last.members.map(s => s.name.replace(/\s*AGENDADA/i, '')).join(' / ') + ' AGENDADA'; }
    else list.push({ id: stage.id, name: stage.name, members: [stage] });
    return list;
  }, []);
  const side = columns.filter(x => isSide(x));
  // o primeiro degrau é a entrada: todos os leads do período
  // fora dos criados, a entrada é a própria base (movimentados ou recuperados), antes das etapas
  if (basis !== 'created' && path.length) path.unshift({ id: '__base', name: basis === 'moved' ? 'Movimentados' : 'Recuperados', members: [] });
  const passed = new Map(path.map((step, i) => [step.id, i === 0 ? leads : leads.filter(l => step.members.some(x => wasIn(l, x)))]));
  side.forEach(x => passed.set(x.id, leads.filter(l => wasIn(l, stages.find(s => s.id === x.id) || (x as (typeof stages)[number])))));
  const ids = new Set(leads.map(l => l.id));
  const stageDrill = (key: string) => {
    const id = key.split('|')[1];
    const name = path.find(x => x.id === id)?.name || stages.find(x => x.id === id)?.name || '';
    return { title: `Passaram por ${name}`, items: (passed.get(id) || []).map(l => data.base.leadItem(l)) };
  };
  const averageIn = (stageIds: string[]) => {
    const t = own.filter(r => stageIds.includes(r.stageId) && r.leftAt && ids.has(r.leadId)).map(r => Date.parse(r.leftAt!) - Date.parse(r.enteredAt)).filter(v => v >= 0);
    return t.length ? t.reduce((a, b) => a + b, 0) / t.length : null;
  };

  // visão geral (todas ou várias pipelines) para movimentados e recuperados: o mesmo caminho, contado pelo que aconteceu no período
  const macro = (() => {
    if (funnel || basis === 'created') return null;
    const inWindow = (v: string | null | undefined, since: number) => at(v) >= since && at(v) <= end;
    const moves = new Set(hist.filter(r => Date.parse(r.enteredAt) <= end).map(r => r.leadId));
    data.base.events.forEach(e => { if ((e.booked && inWindow(e.createdAt, start)) || (e.done && inWindow(e.date, start))) moves.add(e.leadId); });
    today.proposals.forEach(q => { if (inWindow(q.createdAt, start)) moves.add(q.leadId); });
    data.base.sales.forEach(x => { if (x.leadId && inWindow(x.day, start)) moves.add(x.leadId); });
    const pool = data.base.leads.filter(l => (basis === 'moved' ? moves.has(l.id) : recovered.has(l.id) && Date.parse(l.createdAt) < start));
    const since = (id: string) => (basis === 'moved' ? start : Date.parse(recovered.get(id)!));
    const pick = (ids: (string | undefined)[]) => { const set = new Set(ids); return pool.filter(l => set.has(l.id)); };
    const day = (ms: number) => new Date(ms).setHours(0, 0, 0, 0);
    const steps: [string, string, Lead[]][] = [
      ['__base', basis === 'moved' ? 'Movimentados' : 'Recuperados', pool],
      ['scheduled', 'Agendamento', pick(data.base.events.filter(e => pool.length && ((e.booked && inWindow(e.createdAt, start) && at(e.createdAt) >= since(e.leadId)) || (e.done && inWindow(e.date, start) && at(e.date) >= day(since(e.leadId))))).map(e => e.leadId))],
      ['attended', 'Comparecimento', pick(data.base.events.filter(e => e.done && inWindow(e.date, start) && at(e.date) >= day(since(e.leadId))).map(e => e.leadId))],
      ['quote', 'Orçamento', pick(today.proposals.filter(q => inWindow(q.createdAt, start) && at(q.createdAt) >= since(q.leadId)).map(q => q.leadId))],
      ['sale', 'Ganho', pick(data.base.sales.filter(x => inWindow(x.day, start) && at(x.day) >= day(since(x.leadId || ''))).map(x => x.leadId))],
    ];
    return steps;
  })();
  const macroDrill = (key: string) => {
    const step = macro?.find(s => s[0] === key.split('|')[1]);
    return { title: step?.[1] || '', items: (step?.[2] || []).map(l => data.base.leadItem(l)) };
  };

  return (
    <>
      <Cfg id="block:kpis" label="Números do topo"><KpiRow data={today} /></Cfg>
      <Cfg id="block:ads" label="Anúncios"><AdsPanel data={data} /></Cfg>
      <Cfg id="block:calls" label="Ligações"><CallStatsPanel stats={today.callStats} by="funnel" nameOf={id => pipelines.find(p => p.id === id)?.name || 'Sem funil'} /></Cfg>
      <Cfg id="block:flow" label="Caminho dos leads"><Panel style={{ padding: 0, overflow: 'hidden' }}>
        <div style={{ padding: '16px 20px 10px', display: 'flex', flexDirection: 'column', gap: '10px' }}>
          <SectionTitle hint={funnel ? 'Quantos leads passaram por cada etapa no período' : selected.length ? `Visão geral, somando ${selected.length} pipelines` : 'Visão geral, somando todas as pipelines'}>Evolução da pipeline</SectionTitle>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '10px', alignItems: 'center' }}>
            <div style={{ width: 'min(100%, 320px)' }}>
              <MultiSelect label="Pipeline" allLabel="Todas as pipelines" value={selected} onChange={onSelect} options={pipelines.map(p => ({ id: p.id, label: p.name }))} />
            </div>
            <Segmented value={basis} onChange={v => setBasis(v as Basis)} options={BASIS} />
          </div>
          {!funnel && <span style={muted}>{BASIS_NOTE[basis]}</span>}
        </div>
        {macro ? (
          macro[0][2].length ? (
            <DrillProvider drill={macroDrill} onOpenLead={onOpenLead}>
              <Flow total={macro[0][2].length} steps={macro.map(([id, name, list]) => ({ id, name, count: list.length, drill: `m|${id}`, time: '\u00A0' }))} />
            </DrillProvider>
          ) : <EmptyHint>{basis === 'moved' ? 'Nenhum lead se movimentou no período.' : 'Nenhum lead recuperado no período.'}</EmptyHint>
        ) : !funnel ? (
          today.funnel[0]?.count ? (
            <Flow total={today.funnel[0].count} steps={today.funnel.map((f, i) => ({
              id: f.id, name: MACRO[f.id] || f.label, count: f.count, drill: `d|funnel|${f.id}`,
              time: i ? <>em média <strong style={title}>{span(today.journey[i]?.avgMs ?? null)}</strong> depois do anterior</> : '\u00A0',
            }))} />
          ) : <EmptyHint>Nenhum lead entrou no período.</EmptyHint>
        ) : (
          <>
            <FunnelViewTabs state={views} withFilters stages={stages.map(x => ({ id: x.id, title: x.name, color: x.color }))}
              collaborators={collaborators.filter(c => data.base.people.some(p => p.id === c.id)).map(c => ({ id: c.id, name: c.name }))} />
            {!path.length || !leads.length ? <EmptyHint>{path.length ? 'Nenhum lead nesta pipeline para esta visão no período.' : 'Esta visualização não tem etapas.'}</EmptyHint> : (
              <DrillProvider drill={stageDrill} onOpenLead={onOpenLead}>
                <Flow total={leads.length} steps={path.map(step => ({
                  id: step.id, name: step.name, count: passed.get(step.id)!.length, drill: `p|${step.id}`,
                  time: <>fica em média <strong style={title}>{span(averageIn(step.members.map(x => x.id)))}</strong></>,
                }))} />
                <div style={{ padding: '0 20px 18px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                  {side.length > 0 && (
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', alignItems: 'center' }}>
                      <span style={muted}>Fora do caminho da venda:</span>
                      {side.map(x => (
                        <span key={x.id} style={{ ...muted, padding: '4px 10px', borderRadius: '8px', border: '1px solid var(--adm-border)' }}>
                          <DrillTarget k={passed.get(x.id)!.length ? `p|${x.id}` : undefined}><strong style={title}>{passed.get(x.id)!.length}</strong></DrillTarget> {x.name}
                        </span>
                      ))}
                    </div>
                  )}
                  <span style={muted}>{BASIS_NOTE[basis]}</span>
                </div>
              </DrillProvider>
            )}
          </>
        )}
      </Panel></Cfg>
      <Cfg id="block:daily" label="Movimento por dia"><DailyChart data={today} /></Cfg>
    </>
  );
};
