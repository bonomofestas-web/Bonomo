import { EntryCashCard } from './dashboard/EntryCashCard';
import { ClosingPipelineCard } from './dashboard/ClosingPipelineCard';
import { Select } from '../ui';
import React, { useState } from 'react';
import { Award, Building2, CalendarCheck, Clock, Percent, Timer } from 'lucide-react';
import { useAdminState } from '../../context/AdminStateContext';
import { useCommercialDashboardData } from '../../hooks/useCommercialDashboardData';
import { DEFAULT_PERIOD, type PeriodSelection } from '../../utils/dashboardPeriod';
import { DashboardPeriodSelector } from './dashboard/DashboardPeriodSelector';
import { KpiCard, formatMinutes } from './dashboard/DashboardKpi';
import { DrillProvider, DrillTarget } from './dashboard/DrillDown';
import { PacingThermometer } from './dashboard/PacingThermometer';
import { FunnelStrip } from './dashboard/FunnelStrip';
import { EvolutionChart } from './dashboard/EvolutionChart';
import { TopSources } from './dashboard/TopSources';
import { ClosersPodium, SdrsPodium } from './dashboard/TeamPodiums';
import { RecoveryPanel } from './dashboard/RecoveryPanel';
import { AgentsPanel } from './dashboard/AgentsPanel';
import { LeadJourneyTimes } from './dashboard/LeadJourneyTimes';
import { OriginSplitPanel } from './dashboard/OriginSplitPanel';
import { CollaboratorRadar } from './dashboard/CollaboratorRadar';
import { UsagePanel } from './dashboard/UsagePanel';
import { RioMap } from './dashboard/RioMap';
import { bairroInText } from '../../utils/rioNeighborhoods';
import { AppointmentKpis } from './dashboard/AppointmentKpis';
import { GoalTrack } from './dashboard/GoalTrack';
import { AlertsPanel } from './dashboard/AlertsPanel';
import { AppointmentsChart } from './dashboard/AppointmentsChart';
import {
  DeepKpiRow, LeadJourneyPanel, PipelinePanel, LossReasons, LeadHeatmap, SourceEfficiencyTable, VenueComparison,
} from './dashboard/DeepInsights';
import type { AdminTabType } from './AdminSidebar';
import { isServices } from '../../utils/segment';

interface AdminDashboardViewProps {
  onNavigateTab?: (tab: AdminTabType) => void;
  /** Abre a ficha do lead (clique no nome dentro do detalhe de um numero). */
  onOpenLead?: (leadId: string) => void;
}

const SkeletonBlock: React.FC<{ height: number }> = ({ height }) => (
  <div className="animate-pulse" style={{
    height, borderRadius: '14px', background: 'var(--adm-bg-card)', border: '1px solid var(--adm-border)',
  }} />
);

const GroupTitle: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <h2 style={{
    margin: '8px 0 -6px', paddingBottom: '8px', borderBottom: '1px solid var(--adm-border)', fontSize: '0.78rem',
    fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.08em', color: 'var(--adm-text-muted)',
  }}>
    {children}
  </h2>
);

const BLOCKS = [
  { id: 'kpis', label: 'Indicadores' }, { id: 'origin', label: 'Período x origem' }, { id: 'money', label: 'Dinheiro' }, { id: 'feedback', label: 'Feedback' }, { id: 'team', label: 'Equipe' },
  { id: 'journey', label: 'Jornada e funil' }, { id: 'sources', label: 'Origens e evolução' }, { id: 'response', label: 'Tempo de resposta' },
  { id: 'recovery', label: 'Recuperações' }, { id: 'quality', label: 'Perdas e unidades' }, { id: 'map', label: 'Mapa' },
];
const BLOCK_PRESETS = [
  { label: 'Só KPIs', ids: ['kpis'] },
  { label: 'Só tempo de resposta', ids: ['response'] },
  { label: 'Só jornada', ids: ['journey'] },
];
const pillStyle = (active: boolean): React.CSSProperties => ({
  padding: '5px 12px', borderRadius: '999px', fontSize: '0.74rem', fontWeight: 700, cursor: 'pointer',
  border: `1px solid ${active ? 'var(--adm-accent)' : 'var(--adm-border)'}`,
  background: active ? 'var(--adm-accent)' : 'transparent', color: active ? '#fff' : 'var(--adm-text-muted)',
});

const responseColor = (current: number | null, target: number | null): string | undefined => {
  if (current === null || !target) return undefined;
  if (current <= target) return '#10B981';
  if (current <= target * 1.5) return '#F59E0B';
  return '#EF4444';
};

export const AdminDashboardView: React.FC<AdminDashboardViewProps> = ({ onNavigateTab, onOpenLead }) => {
  const { venues, currentUser, collaborators } = useAdminState();
  const [period, setPeriod] = useState<PeriodSelection>(DEFAULT_PERIOD);
  const [venueScope, setVenueScope] = useState<string>('all');
  const [neighborhood, setNeighborhood] = useState<string | null>(null);
  const data = useCommercialDashboardData(period, venueScope, neighborhood);
  // Blocos visiveis: por usuario, guardado no navegador. null = tudo.
  const blocksKey = `f5_dash_blocks_${currentUser?.id || 'anon'}`;
  const [blocks, setBlocks] = useState<string[] | null>(() => {
    try { const v = JSON.parse(localStorage.getItem(blocksKey) || 'null'); return Array.isArray(v) ? v : null; } catch { return null; }
  });
  const chooseBlocks = (next: string[] | null) => { setBlocks(next); try { localStorage.setItem(blocksKey, JSON.stringify(next)); } catch { /* sem armazenamento */ } };
  const show = (id: string) => blocks === null || blocks.includes(id);
  const { kpis, resolved } = data;

  const iconProps = { size: 15 } as const;

  return (
    <DrillProvider drill={data.loading ? null : data.drill} onOpenLead={onOpenLead}>
    <div style={{
      display: 'flex', flexDirection: 'column', gap: '20px', padding: '16px 28px 60px', width: '100%',
      boxSizing: 'border-box',
    }}>
      {/* Titulo fica no cabecalho do portal; aqui so os filtros (periodo e comparacao a esquerda, unidade a direita) */}
      <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: '16px', flexWrap: 'wrap' }}>
        <DashboardPeriodSelector value={period} resolved={resolved} onChange={setPeriod} />
        {venues.length > 1 && (
          <label style={{ display: 'inline-flex', alignItems: 'center', gap: '8px' }}>
            <Building2 size={15} color="var(--adm-text-muted)" />
            <Select
              className="adm-input"
              value={venueScope}
              onChange={e => setVenueScope(e.target.value)}
              aria-label="Filtrar por unidade"
              style={{ height: '34px', borderRadius: '8px', fontSize: '0.78rem', fontWeight: 700, padding: '0 10px', minWidth: '180px' }}
            >
              <option value="all">Todas as unidades</option>
              {venues.map(v => <option key={v.id} value={v.id}>{v.name}</option>)}
            </Select>
          </label>
        )}
      </div>

      <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
        <span style={{ fontSize: '0.72rem', fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.05em', color: 'var(--adm-text-muted)', marginRight: '4px' }}>Blocos</span>
        {[{ label: 'Tudo', value: null as string[] | null }, ...BLOCK_PRESETS.map(p => ({ label: p.label, value: p.ids as string[] | null }))].map(p => {
          const active = p.value === null ? blocks === null : blocks !== null && blocks.length === p.value.length && p.value.every(x => blocks.includes(x));
          return <button key={p.label} type="button" onClick={() => chooseBlocks(p.value)} style={{ ...pillStyle(active), fontWeight: 800 }}>{p.label}</button>;
        })}
        <span style={{ width: '1px', height: '18px', background: 'var(--adm-border)', margin: '0 4px' }} />
        {BLOCKS.map(b => {
          const on = show(b.id);
          return <button key={b.id} type="button" aria-pressed={on} onClick={() => {
            const current = blocks === null ? BLOCKS.map(x => x.id) : blocks;
            const next = on ? current.filter(x => x !== b.id) : [...current, b.id];
            chooseBlocks(next.length === BLOCKS.length ? null : next);
          }} style={pillStyle(on)}>{b.label}</button>;
        })}
      </div>

      {neighborhood && (
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', padding: '8px 12px', borderRadius: '10px', border: '1px solid #D4AF37', background: 'rgba(212,175,55,0.10)', fontSize: '0.8rem', color: 'var(--adm-text-title)' }}>
          <span>Dashboard filtrado pelo bairro <strong>{neighborhood}</strong></span>
          <button type="button" onClick={() => setNeighborhood(null)} style={{ marginLeft: 'auto', border: 0, background: 'transparent', cursor: 'pointer', fontWeight: 800, color: 'var(--adm-text-title)', fontFamily: 'inherit' }}>Limpar filtro</button>
        </div>
      )}

      {period.compareMode === 'baseline' && data.baselineMissing && !data.loading && (
        <div style={{
          fontSize: '0.76rem', color: 'var(--adm-text-muted)', padding: '8px 12px', borderRadius: '10px',
          border: '1px dashed var(--adm-border)',
        }}>
          Sem base cadastrada para {venueScope === 'all' ? 'as unidades' : 'esta unidade'}. Preencha em Casas de Festa, seção Métricas base, para comparar.
        </div>
      )}

      {data.loading ? (
        <>
          <div role="status" style={{ fontSize: '0.8rem', fontWeight: 700, color: 'var(--adm-text-muted)' }}>Carregando os números...</div>
          <SkeletonBlock height={170} />
          <SkeletonBlock height={120} />
          <SkeletonBlock height={320} />
        </>
      ) : (
        <>
{show('kpis') && (<>
          {/* 1. Indicadores principais */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: '12px' }}>
            <KpiCard
              label="Contratos fechados"
              icon={<Award {...iconProps} />}
              value={kpis.closings.current.toLocaleString('pt-BR')}
              pct={kpis.closings.pct}
              hasCurrent={kpis.closings.current > 0}
              previousLabel={String(kpis.closings.previous)}
              spark={data.evolution.map(e => e.closings)}
              sparkColor="#D4AF37" drill="closings"
              detail={data.targets.closings !== null ? <>Meta: <strong>{Math.round(data.targets.closings * 10) / 10}</strong></> : undefined}
            />
            <KpiCard
              label="Agendamentos realizados"
              icon={<CalendarCheck {...iconProps} />}
              value={kpis.appointments.current.toLocaleString('pt-BR')}
              pct={kpis.appointments.pct}
              hasCurrent={kpis.appointments.current > 0}
              previousLabel={String(kpis.appointments.previous)}
              spark={data.evolution.map(e => e.visits + e.tastings)}
              sparkColor="#14A9D7" drill="appointments"
              detail={
                <>
                  {isServices() ? 'Reunião ou visita' : 'Visita comercial'} <DrillTarget k="visits"><strong>{kpis.visits.current}</strong></DrillTarget>
                  {!isServices() && <>{' · '}Degustação <DrillTarget k="tastings"><strong>{kpis.tastings.current}</strong></DrillTarget></>}
                  {data.targets.appointments !== null && <>{' · '}Meta <strong>{Math.round(data.targets.appointments * 10) / 10}</strong></>}
                  <br />Marcados no período <DrillTarget k="booked"><strong>{kpis.booked.current}</strong></DrillTarget>
                </>
              }
            />
            <DeepKpiRow deep={data.deep} targets={data.targets} show={['leads']} />
            <KpiCard
              label="Conversão lead → contrato"
              icon={<Percent {...iconProps} />}
              value={`${(Math.round(kpis.conversion.current * 10) / 10).toLocaleString('pt-BR')}%`}
              pct={kpis.conversion.pct}
              hasCurrent={kpis.conversion.current > 0}
              previousLabel={`${(Math.round(kpis.conversion.previous * 10) / 10).toLocaleString('pt-BR')}%`}
              drill="conversion"
            />
            <DeepKpiRow deep={data.deep} targets={data.targets} show={['ticket']} />
            <KpiCard
              label="Tempo médio 1ª resposta"
              icon={<Clock {...iconProps} />}
              value={formatMinutes(kpis.response.current)}
              valueColor={responseColor(kpis.response.current, kpis.response.target)}
              pct={kpis.response.pct}
              hasCurrent={kpis.response.current !== null}
              lowerIsBetter
              previousLabel={formatMinutes(kpis.response.previous)} drill="response"
              detail={kpis.response.target ? <>Meta: <strong>{formatMinutes(kpis.response.target)}</strong></> : 'Sem meta de tempo definida'}
            />
          </div>

          <AppointmentKpis appts={data.appts} />
</>)}

{show('origin') && <OriginSplitPanel split={data.originSplit} />}
{show('money') && (<>
          {/* 2. Dinheiro: faturamento vs meta ao lado da entrada e do que esta em fechamento */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 420px), 1fr))', gap: '16px', alignItems: 'start' }}>
            <PacingThermometer
              pacing={data.pacing}
              revenuePct={kpis.revenue.pct}
              comparedLabel={resolved.comparedLabel}
              onConfigureGoals={onNavigateTab ? () => onNavigateTab('venue-goals') : undefined}
              venueRows={data.venueRows}
            />
            <div style={{ display: 'flex', flexDirection: 'column', gap: '16px', minWidth: 0 }}>
              <EntryCashCard revenue={data.kpis.revenue} entry={data.entry} comparedLabel={resolved.comparedLabel} />
              <ClosingPipelineCard masterId={currentUser?.masterId || currentUser?.id || ''} venueIds={venueScope !== 'all' ? [venueScope] : venues.map(v => v.id)} />
            </div>
          </div>

</>)}
{show('feedback') && (<>
          {/* 3. Feedback do periodo (caixa unica, fechada por padrao) */}
          <AlertsPanel data={data} />
</>)}

{show('team') && (<>
          <GroupTitle>Equipe</GroupTitle>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(340px, 1fr))', gap: '16px' }}>
            <ClosersPodium closers={data.closers} />
            <SdrsPodium sdrs={data.sdrs} />
          </div>
          <AgentsPanel agents={data.agents} />
          <GoalTrack rows={data.collaborators} expectedPct={data.pacing.expectedPct} />
          <CollaboratorRadar rows={data.collaborators} loadingPresence={data.loadingPresence} truncated={data.presenceTruncated} usageStartDay={data.usageStartDay} />
          <UsagePanel
            masterId={currentUser?.masterId || currentUser?.id || ''}
            start={resolved.current.start}
            end={resolved.current.end}
            people={collaborators
              .filter(c => c.active !== false && !(c as { isAgent?: boolean }).isAgent && (venueScope === 'all' || !c.venueId || c.venueId === 'all' || c.venueId === venueScope || (c.venueIds || []).includes(venueScope)))
              .map(c => ({ id: c.id, name: c.name, avatarUrl: c.avatarUrl }))}
          />
</>)}

{show('recovery') && <RecoveryPanel data={data.recovery} />}
{show('journey') && (<>
          <GroupTitle>Funil e origens</GroupTitle>
          <LeadJourneyPanel journey={data.journey} targets={data.targets} />
          <FunnelStrip steps={data.funnel} />
          <LeadJourneyTimes masterId={currentUser?.masterId || currentUser?.id || ''} start={resolved.current.start} end={resolved.current.end} close={data.closeTimes} />
</>)}
{show('sources') && (<>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(340px, 1fr))', gap: '16px' }}>
            <EvolutionChart data={data.evolution} currentLabel={resolved.currentLabel} comparedLabel={resolved.comparedLabel} />
            <TopSources sources={data.sources} />
          </div>
          <AppointmentsChart data={data.evolution} />
          <SourceEfficiencyTable rows={data.sourceEfficiency} />
</>)}

{show('response') && (<>
          <GroupTitle>Atendimento e qualidade</GroupTitle>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '16px' }}>
            <KpiCard
              label="Tempo médio de resposta"
              icon={<Timer {...iconProps} />}
              value={formatMinutes(kpis.avgResponse.current)}
              valueColor={responseColor(kpis.avgResponse.current, kpis.avgResponse.target)}
              pct={kpis.avgResponse.pct}
              hasCurrent={kpis.avgResponse.current !== null}
              lowerIsBetter
              previousLabel={formatMinutes(kpis.avgResponse.previous)} drill="response"
              detail={kpis.avgResponse.target
                ? <>Meta: <strong>{formatMinutes(kpis.avgResponse.target)}</strong></>
                : 'Qualquer mensagem, só comercial'}
            />
            <DeepKpiRow deep={data.deep} targets={data.targets} show={['cycle', 'show', 'loss']} />
          </div>
</>)}
{show('quality') && (<>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(340px, 1fr))', gap: '16px' }}>
            <PipelinePanel pipeline={data.pipeline} />
            <LossReasons reasons={data.lossReasons} total={data.lostCount} />
            <LeadHeatmap matrix={data.heatmap} />
          </div>

          <VenueComparison rows={data.venueRows} />
</>)}

{show('map') && (<>
          <GroupTitle>Origem geográfica</GroupTitle>
          <RioMap leads={data.bairros} clients={data.bairrosClients} selected={neighborhood} onSelect={setNeighborhood}
            pins={venues.filter(v => venueScope === 'all' || v.id === venueScope).flatMap(v => { const bairro = bairroInText(v.address); return bairro ? [{ id: v.id, name: v.name, bairro }] : []; })} />
</>)}
        </>
      )}
    </div>
    </DrillProvider>
  );
};
