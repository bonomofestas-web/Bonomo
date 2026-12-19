// Evolução de uma pipeline: etapas na horizontal, usando as mesmas visualizações do Kanban.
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
                </div>
              </div>
              <span style={muted}>{i === 0 ? 'entrada' : before ? <><strong style={title}>{Math.round((x.count / before) * 100)}%</strong> passaram da anterior</> : '—'}</span>
              <span style={muted}>{x.time}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
};

const MACRO: Record<string, string> = { lead: 'Entrada', scheduled: 'Agendamento', attended: 'Comparecimento', quote: 'Orçamento', sale: 'Ganho' };

export const PipelineTab: React.FC<{
  funnel?: CommercialFunnel; pipelines: { id: string; name: string }[]; onPick: (id: string) => void;
  data: CommercialDashboardData; today: TodayData; masterId: string; onOpenLead?: (leadId: string) => void;
}> = ({ funnel, pipelines, onPick, data, today, masterId, onOpenLead }) => {
  const { currentUser, collaborators } = useAdminState();
  const views = useFunnelViews(funnel?.id, currentUser?.id, masterId,
    Boolean(currentUser && (isUserDirector(currentUser as any) || isUserManager(currentUser as any))));
  const stages = funnel?.stages || [];
  const columns = applyFunnelView(stages, views.active);
  const filters = viewFiltersOf(views.active);
  const [hist, setHist] = useState<Awaited<ReturnType<typeof leadService.getStageDurations>>['rows']>([]);
  const from = data.resolved.current.start.toISOString();
  const to = data.resolved.current.end.toISOString();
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

  // Quem PASSOU por cada etapa: conta a etapa mais avançada que o lead alcançou (e todas antes dela),
  // então mover para Ganho não esvazia as anteriores. Perda não é degrau.
  const isLossStage = (x: (typeof stages)[number]) => x.isLoss || x.id === 'lost';
  const path = stages.filter(x => !isLossStage(x));
  const order = new Map(path.map((x, i) => [x.id, i]));
  const wonAt = path.findIndex(x => x.isWon);
  const start = data.resolved.current.start.getTime();
  const end = data.resolved.current.end.getTime();
  const reached = new Map<string, number>();
  const moved = new Set<string>();
  const known = new Set(inView.map(l => l.id));
  hist.forEach(r => {
    if (!known.has(r.leadId)) return;
    moved.add(r.leadId);
    const i = order.get(r.stageId);
    if (i !== undefined) reached.set(r.leadId, Math.max(i, reached.get(r.leadId) ?? 0));
  });
  const leads = inView.filter(l => { const t = Date.parse(l.createdAt); return moved.has(l.id) || (t >= start && t <= end); });
  leads.forEach(l => {
    const now = data.base.isClosed(l) && wonAt >= 0 ? wonAt : order.get(String(l.stage)) ?? 0;
    reached.set(l.id, Math.max(now, reached.get(l.id) ?? 0));
  });
  const passed = new Map(path.map((x, i) => [x.id, leads.filter(l => reached.get(l.id)! >= i)]));
  const shown = columns.filter(x => !isLossStage(x));
  const ids = new Set(leads.map(l => l.id));
  const stageDrill = (key: string) => {
    const stage = path.find(x => x.id === key.split('|')[1]);
    return { title: `Passaram por ${stage?.name || ''}`, items: (passed.get(stage?.id || '') || []).map(l => data.base.leadItem(l)) };
  };
  const averageIn = (stageId: string) => {
    const t = hist.filter(r => r.stageId === stageId && r.leftAt && ids.has(r.leadId)).map(r => Date.parse(r.leftAt!) - Date.parse(r.enteredAt));
    return t.length ? t.reduce((a, b) => a + b, 0) / t.length : null;
  };

  return (
    <>
      <KpiRow data={today} />
      <Panel style={{ padding: 0, overflow: 'hidden' }}>
        <div style={{ padding: '16px 20px 10px', display: 'flex', flexDirection: 'column', gap: '10px' }}>
          <SectionTitle hint={funnel ? 'Quantos leads passaram por cada etapa no período' : 'Visão geral, somando todas as pipelines'}>Evolução da pipeline</SectionTitle>
          <Segmented value={funnel?.id || ''} onChange={onPick} options={[['', 'Todas as pipelines'], ...pipelines.map(p => [p.id, p.name] as const)]} />
        </div>
        {!funnel ? (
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
            {!shown.length || !leads.length ? <EmptyHint>{shown.length ? 'Nenhum lead passou por esta pipeline no período.' : 'Esta visualização não tem etapas.'}</EmptyHint> : (
              <DrillProvider drill={stageDrill} onOpenLead={onOpenLead}>
                <Flow total={leads.length} steps={shown.map(x => ({
                  id: x.id, name: x.name, count: passed.get(x.id)!.length, drill: `p|${x.id}`,
                  time: <>fica em média <strong style={title}>{span(averageIn(x.id))}</strong></>,
                }))} />
              </DrillProvider>
            )}
          </>
        )}
      </Panel>
      <DailyChart data={today} />
    </>
  );
};
