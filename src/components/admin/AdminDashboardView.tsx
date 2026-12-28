import { supabase } from '../../lib/supabase';
import type { DashCall } from '../../utils/dashboardToday';
import { fetchAllRows } from '../../utils/fetchAllRows';
import React, { useEffect, useMemo, useState } from 'react';
import { Check, Download, LayoutGrid, Pencil, SlidersHorizontal } from 'lucide-react';
import { DateRangeField, MultiSelect, Select } from '../ui';
import { useAdminState } from '../../context/AdminStateContext';
import { useUnitScope, useVenuePick } from '../../hooks/useUnitScope';
import { useCommercialDashboardData } from '../../hooks/useCommercialDashboardData';
import { SkeletonDashboard } from '../ui/Skeleton';
import { dayStepLabel, type PeriodSelection } from '../../utils/dashboardPeriod';
import { buildToday } from '../../utils/dashboardToday';
import { proposalService, type DashboardProposal } from '../../services/proposalService';
import { isUserManager } from '../../utils/accessPermissions';
import { sourceLabel } from './dashboard/DashboardKpi';
import { DrillProvider } from './dashboard/DrillDown';
import { ActionAlerts, DailyChart, HeatMap, HourChart, KpiRow, LossFunnel, MonthGoals, OriginTable, PaceChart, TeamRanking, WorkLine } from './dashboard/TodayBlocks';
import { ClosersPodium, SdrsPodium } from './dashboard/TeamPodiums';
import { AnalysisTab, Segmented } from './dashboard/AnalysisBlocks';
import { CustomDashboard } from './dashboard/CustomDashboard';
import { PipelineTab } from './dashboard/PipelineTab';
import { CompareTab } from './dashboard/CompareTab';
import { defaultBlocks, viewDrill, BUILTIN_BLOCKS, type DashBlock } from '../../utils/dashboardViews';
import { useDashPref } from '../../hooks/useDashPref';
import { DashEditProvider } from './dashboard/DashEdit';
import type { AdminTabType } from './AdminSidebar';

interface AdminDashboardViewProps {
  onNavigateTab?: (tab: AdminTabType) => void;
  /** Abre a ficha do lead (clique no nome dentro do detalhe de um numero). */
  onOpenLead?: (leadId: string) => void;
}

type Tab = 'main' | 'analysis' | 'team' | 'compare' | 'pipeline';

const PRESETS = [['today', 'Hoje'], ['7d', '7 dias'], ['30d', '30 dias'], ['this_month', 'Este mês'], ['this_year', 'Este ano'], ['custom', 'Personalizado']] as const;
const COMPARE = [['auto', 'Contra o período anterior'], ['custom', 'Contra outro período'], ['baseline', 'Contra a base do negócio']] as const;

const filterStyle: React.CSSProperties = { height: '34px', borderRadius: '8px', fontSize: '0.78rem', fontWeight: 700, padding: '0 10px', minWidth: '170px' };
const ghostButton: React.CSSProperties = { ...filterStyle, minWidth: 0, display: 'inline-flex', alignItems: 'center', gap: '7px', cursor: 'pointer', fontFamily: 'inherit', background: 'transparent', border: '1px solid var(--adm-border)', color: 'var(--adm-text-title)' };

export const AdminDashboardView: React.FC<AdminDashboardViewProps> = ({ onNavigateTab, onOpenLead }) => {
  const { venues, currentUser, acrossVenues } = useAdminState();
  const { funnels, dashboardLeads } = acrossVenues;
  const [tab, setTab] = useState<Tab>('main');
  // um período só: escolhido no topo, vale para todas as abas
  const [period, setPeriod] = useState<PeriodSelection>({ preset: 'this_month', compareMode: 'auto' });
  const { unitId } = useUnitScope();
  // o negócio do topo vem marcado; a pessoa pode desmarcar ou somar outros, e aí vale o filtro da tela
  const [venueIdsPicked, setVenuePick] = useVenuePick(unitId);
  const manyVenues = venueIdsPicked.length !== 1 && venues.length > 1;
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [sellerId, setSellerId] = useState('');
  const [source, setSource] = useState('');
  const [funnelId, setFunnelId] = useState('');
  const [pipelineIds, setPipelineIds] = useState<string[]>([]);
  // na aba Pipeline: vazio = todas (visão geral); escolhida = detalhe das etapas. Nas outras o funil é um filtro
  const pipelines = funnels.filter(f => !f.isPostSale && !f.parentFunnelId && !f.isHidden && (!venueIdsPicked.length || venueIdsPicked.some(v => f.venueId === v || (f.sharedVenueIds || []).includes(v))));
  const chosen = pipelines.filter(f => pipelineIds.includes(f.id));
  const pipeline = chosen.length === 1 ? chosen[0] : undefined; // uma só: etapas dela; várias ou nenhuma: visão geral
  // o Comparativo não filtra por funil nem origem: valeriam só para parte das linhas
  const scopeFunnelId = tab === 'pipeline' ? chosen.map(f => f.id).join(',') : tab === 'compare' ? '' : funnelId;
  const data = useCommercialDashboardData(period, venueIdsPicked, { sellerId: tab === 'compare' ? '' : sellerId, source: tab === 'compare' ? '' : source, funnelId: scopeFunnelId, teamData: tab === 'team' || tab === 'compare' });
  const { resolved, base } = data;
  const masterId = currentUser?.masterId || currentUser?.id || '';

  // Orçamentos: em aberto de qualquer data e os criados desde o início das janelas em uso
  const [proposals, setProposals] = useState<DashboardProposal[]>([]);
  const venueKey = base.venueIds.join(',');
  const since = new Date(Math.min(resolved.compared.start.getTime(), resolved.current.start.getTime(), Date.now() - 90 * 86_400_000)).toISOString().slice(0, 10);
  useEffect(() => {
    let cancelled = false;
    proposalService.listForDashboard(masterId, venueKey ? venueKey.split(',') : [], since)
      .then(rows => { if (!cancelled) setProposals(rows); })
      .catch(() => { if (!cancelled) setProposals([]); });
    return () => { cancelled = true; };
  }, [masterId, venueKey, since]);

  // Ligações pelo F5 (só existe para Masters que usam; sem linhas, nada aparece)
  const [calls, setCalls] = useState<DashCall[]>([]);
  useEffect(() => {
    if (!masterId) return;
    let cancelled = false;
    fetchAllRows<any>((from, to) => supabase.from('lead_calls').select('id, lead_id, collaborator_id, venue_id, direction, status, started_at, duration_seconds')
      .eq('master_id', masterId).neq('status', 'ringing').neq('status', 'active').gte('started_at', new Date(Math.min(resolved.compared.start.getTime(), resolved.current.start.getTime(), Date.now() - 30 * 86_400_000)).toISOString())
      .order('started_at', { ascending: false }).order('id').range(from, to))
      .then(({ data }) => { if (!cancelled) setCalls(data.map((r: any) => ({ id: r.id, leadId: r.lead_id, collaboratorId: r.collaborator_id, venueId: r.venue_id, direction: r.direction, status: r.status, startedAt: r.started_at, durationSeconds: r.duration_seconds || 0 }))); });
    return () => { cancelled = true; };
  }, [masterId, since]);

  // as ligações seguem o filtro de negócios da tela
  const venueCalls = useMemo(() => (base.venueIds.length >= venues.length ? calls : calls.filter(c => base.venueIds.includes((c as DashCall & { venueId?: string }).venueId || ''))), [calls, venueKey, venues.length]);

  const today = useMemo(
    () => buildToday({ base, resolved, selection: period, proposals, sellerId, source, funnelId: scopeFunnelId, calls: venueCalls }),
    [base, resolved, period, proposals, sellerId, source, scopeFunnelId, venueCalls],
  );
  const userId = currentUser?.id || 'anon';
  // A personalização fica no banco (por conta, pessoa e tela)
  const [savedBlocks, saveBlocks] = useDashPref<DashBlock[]>(masterId, userId, 'main', defaultBlocks());
  const blocks = useMemo(() => (Array.isArray(savedBlocks) && savedBlocks.every(b => b && typeof b.id === 'string' && (b.view || b.kpi || BUILTIN_BLOCKS.some(x => x.id === b.id))) ? savedBlocks : defaultBlocks()), [savedBlocks]);
  const [editing, setEditing] = useState(false);
  const changeBlocks = (next: DashBlock[] | null) => saveBlocks(next);
  const [hiddenAnalysis, setHiddenAnalysis] = useDashPref<string[]>(masterId, userId, 'analysis', []);
  const [hiddenPipeline, setHiddenPipeline] = useDashPref<string[]>(masterId, userId, 'pipeline', []);
  const [hiddenTeam, setHiddenTeam] = useDashPref<string[]>(masterId, userId, 'team', []);
  const editState = {
    editing: editing && tab !== 'main' && tab !== 'compare',
    hidden: (tab === 'team' ? hiddenTeam : tab === 'pipeline' ? hiddenPipeline : hiddenAnalysis) || [],
    setHidden: (next: string[]) => (tab === 'team' ? setHiddenTeam(next) : tab === 'pipeline' ? setHiddenPipeline(next) : setHiddenAnalysis(next)),
  };
  const fieldContext = useMemo(() => ({ funnels: funnels.filter(f => !f.isPostSale), venues, sourceLabel, nameOf: base.nameOf }), [funnels, venues, base]);
  const drill = useMemo(() => (key: string) => (key.startsWith('d|') ? today.drill(key)
    : key.startsWith('v|') ? viewDrill(key, today.rows, fieldContext, l => base.leadItem(l)) : data.drill(key)), [today, data, fieldContext, base]);
  // funis comerciais das unidades em uso; o filtro escolhido some se a unidade mudar
  const funnelOptions = funnels.filter(f => !f.isPostSale && (base.venueIds.includes(f.venueId) || (f.sharedVenueIds || []).some(id => base.venueIds.includes(id))));
  const activeFunnel = funnelOptions.find(f => f.id === funnelId);
  useEffect(() => { if (funnelId && !activeFunnel) setFunnelId(''); }, [funnelId, activeFunnel]);
  const scopeKey = base.venueIds.join(',');
  const sourceOptions = useMemo(
    () => [...new Set(dashboardLeads.filter(l => !l.venueId || scopeKey.includes(l.venueId)).map(l => String(l.source || 'nao_informada')))].sort((a, b) => sourceLabel(a).localeCompare(sourceLabel(b))),
    [dashboardLeads, scopeKey],
  );
  // trocar os negócios zera o que era de outra unidade
  useEffect(() => { setSellerId(''); setSource(''); setPipelineIds([]); }, [venueIdsPicked.join(',')]);
  // Principal e Comparativo não comparam contra outro período
  const comparesPeriods = tab !== 'main' && tab !== 'compare';
  const filterCount = [tab !== 'pipeline' && tab !== 'compare' && funnelId, tab !== 'compare' && sellerId, tab !== 'compare' && source, comparesPeriods && period.compareMode !== 'auto'].filter(Boolean).length;
  const clearFilters = () => { setFunnelId(''); setSellerId(''); setSource(''); setPeriod({ ...period, compareMode: 'auto' }); };
  const canSetGoals = Boolean(currentUser && (currentUser.role === 'master' || isUserManager(currentUser as any)));

  /** Planilha com os números da tela (abre no Excel). */
  const exportCsv = () => {
    const rows: (string | number)[][] = [
      ['Indicador', 'Valor', 'Comparado', 'R$'],
      ...today.kpis.map(k => [k.label, Math.round((k.value ?? 0) * 10) / 10, Math.round((k.previous ?? 0) * 10) / 10, Math.round(k.money ?? 0) || '']),
      [],
      ['Pessoa', 'Agendou', 'Compareceram', 'Vendas', 'R$', '% da meta'],
      ...today.ranking.map(r => [r.name, r.booked, r.attended, r.sales, Math.round(r.revenue), r.goalPct === null ? '' : Math.round(r.goalPct)]),
    ];
    const csv = rows.map(r => r.map(v => `"${String(v).replace(/"/g, '""').replace(/^[=+@-]/, "'$&").replace('.', ',')}"`).join(';')).join('\n');
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8' }));
    link.download = `dashboard-${new Date().toLocaleDateString('sv-SE')}.csv`;
    link.click();
    URL.revokeObjectURL(link.href);
  };

  return (
    <DrillProvider drill={data.loading ? null : drill} onOpenLead={onOpenLead}>
      <DashEditProvider value={editState}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: '16px', padding: '16px clamp(12px, 3vw, 28px) 60px', width: '100%', boxSizing: 'border-box' }}>
        {editing ? (
          <div className="f5-dash-editbar" role="status">
            <Pencil size={18} />
            <div style={{ flex: 1, minWidth: 180 }}>
              <div style={{ fontSize: '0.95rem', fontWeight: 800 }}>Modo de edição</div>
              <div style={{ fontSize: '0.76rem', fontWeight: 600, opacity: 0.85 }}>{tab === 'main' ? 'Você está montando a tela: arraste, adicione ou esconda blocos.' : 'Clique em um elemento para escolher o que mostrar nele. A escolha fica salva na sua conta.'}</div>
            </div>
            <button type="button" onClick={() => setEditing(false)}><Check size={15} /> Concluir edição</button>
          </div>
        ) : (<>
        <div style={{ display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between', gap: '12px', flexWrap: 'wrap', borderBottom: '1px solid var(--adm-border)' }}>
        <div role="tablist" data-tour="dashboard-tabs" style={{ display: 'flex', gap: '20px' }}>
          {([['main', 'Principal'], ['analysis', 'Agendamentos'], ['pipeline', 'Pipeline'], ['team', 'Equipe'], ['compare', 'Comparativo']] as [Tab, string][]).map(([id, label]) => (
            <button key={id} type="button" role="tab" aria-selected={tab === id} onClick={() => setTab(id)} style={{
              border: 0, background: 'transparent', padding: '0 0 8px', cursor: 'pointer', fontFamily: 'inherit', fontSize: '0.86rem', fontWeight: 800,
              color: tab === id ? 'var(--adm-text-title)' : 'var(--adm-text-muted)',
              borderBottom: `2px solid ${tab === id ? 'var(--adm-accent)' : 'transparent'}`, marginBottom: '-1px',
            }}>{label}</button>
          ))}
        </div>
          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'flex-end', marginLeft: 'auto', paddingBottom: '10px' }}>
            <Segmented value={period.preset}
              options={PRESETS.map(([id, label]) => [id, id === 'today' && period.preset === 'today' ? dayStepLabel(period.dayOffset) : label] as const)}
              stepper={{ id: 'today', onStep: delta => setPeriod({ ...period, dayOffset: (period.dayOffset || 0) + delta }) }}
              onChange={id => setPeriod({ ...period, preset: id as PeriodSelection['preset'], dayOffset: 0 })} />
            {venues.length > 1 && (
              <div style={{ width: 210 }}>
                <MultiSelect label="Negócios" allLabel="Todos os negócios" value={venueIdsPicked} onChange={setVenuePick}
                  options={venues.map(v => ({ id: v.id, label: v.name }))} />
              </div>
            )}
            {period.preset === 'custom' && (
              <DateRangeField className="adm-input" style={{ ...filterStyle, width: '236px' }} start={period.customStart || ''} end={period.customEnd || ''}
                onChange={(x, z) => setPeriod({ ...period, customStart: x, customEnd: z })} aria-label="Período" />
            )}
            <button type="button" aria-expanded={filtersOpen} onClick={() => setFiltersOpen(o => !o)} style={{ ...ghostButton, borderColor: filterCount || filtersOpen ? 'var(--adm-accent)' : 'var(--adm-border)' }}>
              <SlidersHorizontal size={14} /> Filtros{filterCount ? ` (${filterCount})` : ''}
            </button>
            {filterCount > 0 && (
              <button type="button" onClick={clearFilters} style={{ ...ghostButton, border: 0, color: 'var(--adm-text-muted)', padding: '0 4px' }}>Limpar</button>
            )}
          </div>
        </div>
        {tab !== 'compare' && <div style={{ display: 'flex', gap: '8px', justifyContent: 'flex-end' }}>
          <button type="button" onClick={() => setEditing(true)} style={ghostButton}>
            <LayoutGrid size={14} /> Personalizar
          </button>
          {tab === 'main' && (
            <button type="button" onClick={exportCsv} style={ghostButton}>
              <Download size={14} /> Exportar
            </button>
          )}
        </div>}
        {filtersOpen && (
          <div role="group" aria-label="Filtros" style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center', padding: '12px', border: '1px solid var(--adm-border)', borderRadius: '10px', background: 'var(--adm-bg-card)' }}>
            {comparesPeriods && (
              <Select className="adm-input" value={period.compareMode} onChange={e => setPeriod({ ...period, compareMode: e.target.value as PeriodSelection['compareMode'] })} aria-label="Comparar com" style={filterStyle}>
                {COMPARE.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
              </Select>
            )}
            {comparesPeriods && period.compareMode === 'custom' && (
              <DateRangeField className="adm-input" style={{ ...filterStyle, width: '236px' }} start={period.compareStart || ''} end={period.compareEnd || ''}
                onChange={(x, z) => setPeriod({ ...period, compareStart: x, compareEnd: z })} aria-label="Período de comparação" />
            )}
            {tab !== 'pipeline' && tab !== 'compare' && funnelOptions.length > 0 && (
              <Select className="adm-input" value={funnelId} onChange={e => setFunnelId(e.target.value)} aria-label="Funil" style={filterStyle}>
                <option value="">Todos os funis</option>
                {funnelOptions.map(f => <option key={f.id} value={f.id}>{manyVenues ? `${f.name} · ${venues.find(v => v.id === f.venueId)?.name || ''}` : f.name}</option>)}
              </Select>
            )}
            {tab !== 'compare' && (
              <Select className="adm-input" value={sellerId} onChange={e => setSellerId(e.target.value)} aria-label="Vendedor" style={filterStyle}>
                <option value="">Todo o time</option>
                {base.people.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
              </Select>
            )}
            {tab !== 'compare' && (
              <Select className="adm-input" value={source} onChange={e => setSource(e.target.value)} aria-label="Origem" style={filterStyle}>
                <option value="">Todas as origens</option>
                {sourceOptions.map(s => <option key={s} value={s}>{sourceLabel(s)}</option>)}
              </Select>
            )}
          </div>
        )}
        </>)}
        {!data.loading && data.loadingResponses && tab !== 'compare' && (
          <div role="status" style={{ fontSize: '0.74rem', fontWeight: 700, color: 'var(--adm-text-muted)', padding: '6px 0' }}>Calculando o tempo de resposta. Os demais números já podem ser usados.</div>
        )}
        {!data.loading && data.loadingCredit && tab !== 'compare' && tab !== 'team' && (
          <div role="status" style={{ fontSize: '0.74rem', fontWeight: 700, color: 'var(--adm-text-muted)', padding: '6px 0' }}>Ajustando o crédito por pessoa. Os totais já valem.</div>
        )}
        {data.loading || (tab === 'team' && (data.loadingCredit || data.loadingTeam)) ? (
          <SkeletonDashboard />
        ) : tab === 'main' ? (
          <CustomDashboard
            blocks={blocks} editing={editing} onChange={changeBlocks} onDone={() => setEditing(false)} rows={today.rows} ctx={fieldContext} today={today}
            viewHint={today.funnelUsesLast30 ? 'Leads dos últimos 30 dias' : 'Leads do período'}
            render={block => {
              switch (block.id) {
                case 'kpis': return <KpiRow data={today} style={block.style} slots={block.slots} />;
                case 'work': return <WorkLine data={today} isToday={period.preset === 'today'} dayLabel={dayStepLabel(period.dayOffset)} appts={data.appts.all.today} show={block.items} />;
                case 'pace': return <PaceChart data={today} />;
                case 'goals': return <MonthGoals data={today} onConfigure={canSetGoals && !source && !funnelId && onNavigateTab ? () => onNavigateTab('venue-goals') : undefined} />;
                case 'funnel': return <LossFunnel data={today} />;
                case 'alerts': return <ActionAlerts data={today} onOpenLead={onOpenLead} />;
                case 'ranking': return <TeamRanking data={today} />;
                case 'closers': return <ClosersPodium closers={data.closers} />;
                case 'sdrs': return <SdrsPodium sdrs={data.sdrs} />;
                case 'daily': return <DailyChart data={today} />;
                case 'origins': return <OriginTable data={today} />;
                case 'hours': return <HourChart data={today} />;
                case 'heat': return <HeatMap data={today} />;
                default: return null;
              }
            }}
          />
        ) : tab === 'compare' ? (
          <CompareTab data={data} calls={venueCalls} proposals={proposals} masterId={masterId} onOpenLead={onOpenLead} />
        ) : (
          tab === 'pipeline' ? (
            <PipelineTab funnel={pipeline} selected={chosen.map(f => f.id)} onSelect={setPipelineIds}
              pipelines={pipelines.map(f => ({ id: f.id, name: manyVenues ? `${f.name} · ${venues.find(v => v.id === f.venueId)?.name || ''}` : f.name }))}
              data={data} today={today} masterId={masterId} onOpenLead={onOpenLead} />
          ) : <AnalysisTab view={tab === 'team' ? 'team' : 'analysis'}
            data={data} masterId={masterId} venueIds={base.venueIds} sellerId={sellerId} today={today} funnel={activeFunnel}
          />
        )}
      </div>
      </DashEditProvider>
    </DrillProvider>
  );
};
