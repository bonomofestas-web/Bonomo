// Metas (Workspace): a pessoa acompanha as PRÓPRIAS metas e a previsão de ganhos. Nada de valores de outras pessoas.
import React, { useMemo } from 'react';
import { Award, CalendarRange, CheckCircle2, Flame, Gauge, Loader2, Target, Trophy, TrendingUp, Wallet } from 'lucide-react';
import { useAdminState } from '../../context/AdminStateContext';
import { useSupportCredit } from '../../hooks/useSupportCredit';
import { useUnitScope } from '../../hooks/useUnitScope';
import { useMyGoals } from '../../hooks/useMyGoals';
import { computeGoalActuals, collaboratorActual, goalMet, goalPct, LOWER_IS_BETTER } from '../../utils/goalActuals';
import { GOAL_METRICS, GOAL_METRIC_LABEL, goalMetricDef, periodTarget, todayISO } from '../../services/goalPlanService';
import { computeEarningActuals, evaluateAll, EARNING_METRIC_LABELS, MONEY_METRICS, type RewardOutcome } from '../../utils/goalEarnings';

const brl = (v: number) => Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 });
const card: React.CSSProperties = { background: 'var(--adm-bg-card)', border: '1px solid var(--adm-border)', borderRadius: 18, padding: 18, boxShadow: '0 1px 3px rgba(0,0,0,0.04)' };
const label: React.CSSProperties = { fontSize: '0.68rem', fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.05em', color: 'var(--adm-text-muted)' };

const fmtMetric = (metric: string, v: number | null) => {
  if (v === null || v === undefined) return '—';
  const def = goalMetricDef(metric as any);
  if (!def) return String(v);
  if (def.unit === 'money') return brl(v);
  if (def.unit === 'percent') return `${Math.round(v)}%`;
  if (def.unit === 'minutes') return `${Math.round(v)} min`;
  return Math.round(v).toLocaleString('pt-BR');
};
const fmtEarning = (metric: string, v: number) => (MONEY_METRICS.includes(metric as any) ? brl(v) : Math.round(v).toLocaleString('pt-BR'));

const Bar: React.FC<{ value: number; color?: string }> = ({ value, color = 'var(--adm-accent)' }) => (
  <div style={{ height: 8, borderRadius: 999, background: 'var(--adm-bg-input)', overflow: 'hidden' }}>
    <div style={{ width: `${Math.max(2, Math.min(100, value * 100))}%`, height: '100%', borderRadius: 999, background: color, transition: 'width .4s ease' }} />
  </div>
);

export const AdminMyGoalsView: React.FC = () => {
  const { currentUser, viewingAsCollaborator, leads = [], clients = [], funnels = [], collaborators = [], appointments = [] } = useAdminState();
  const { resolve: credit } = useSupportCredit();
  const { unitId, unitVenues: venues } = useUnitScope();
  const me: any = viewingAsCollaborator || currentUser;
  const masterId = me?.masterId || currentUser?.masterId || currentUser?.id;
  const { data, loading } = useMyGoals(masterId, me?.id);

  // Janela: período ativo (o primeiro) ou o mês atual
  const today = todayISO();
  const period = data?.periods[0];
  const startsOn = period?.startsOn || `${today.slice(0, 7)}-01`;
  const endsOn = period?.endsOn || (() => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth() + 1, 0).toISOString().slice(0, 10); })();
  const totalDays = Math.max(1, Math.round((new Date(`${endsOn}T12:00:00`).getTime() - new Date(`${startsOn}T12:00:00`).getTime()) / 86400000) + 1);
  const elapsed = Math.max(1, Math.min(totalDays, Math.round((new Date(`${today}T12:00:00`).getTime() - new Date(`${startsOn}T12:00:00`).getTime()) / 86400000) + 1));
  const daysLeft = Math.max(0, totalDays - elapsed);

  const myVenueIds: string[] = useMemo(() => {
    const own = (me?.venueIds && me.venueIds.length ? me.venueIds : venues.map(v => v.id)) as string[];
    return own.filter((id: string) => venues.some(v => v.id === id));
  }, [me, venues]);

  const goalActuals = useMemo(() => computeGoalActuals({ leads, clients, funnels, collaborators, appointments, credit }, myVenueIds, startsOn, endsOn), [leads, clients, funnels, collaborators, appointments, myVenueIds, startsOn, endsOn, credit]);
  const earningActuals = useMemo(() => computeEarningActuals({ leads, clients, funnels, credit }, me?.id, myVenueIds, startsOn, endsOn), [leads, clients, funnels, me?.id, myVenueIds, startsOn, endsOn, credit]);
  const earnings = useMemo(() => evaluateAll(data?.rules || [], earningActuals), [data?.rules, earningActuals]);
  const levelOutcome = earnings.outcomes.find(o => o.rule.kind === 'levels');
  const projectedEarnings = earnings.total * (totalDays / elapsed);

  // Histórico: períodos anteriores (metas batidas por período)
  const history = useMemo(() => {
    const byPeriod = new Map<string, { label: string; met: number; total: number; ends: string }>();
    (data?.results || []).forEach(r => {
      const k = `${r.startsOn}|${r.endsOn}`;
      const row = byPeriod.get(k) || { label: new Date(`${r.startsOn}T12:00:00`).toLocaleDateString('pt-BR', { month: 'short', year: '2-digit' }), met: 0, total: 0, ends: r.endsOn };
      row.total += 1; if (r.outcome === 'met') row.met += 1;
      byPeriod.set(k, row);
    });
    return [...byPeriod.values()].sort((a, b) => b.ends.localeCompare(a.ends)).slice(0, 6);
  }, [data?.results]);

  if (loading && !data) return <div style={{ padding: 40, display: 'flex', justifyContent: 'center', color: 'var(--adm-text-muted)' }}><Loader2 className="animate-spin" /></div>;

  // Metas da pessoa = volumes individuais + taxas da unidade herdadas pelo cargo (mesma régua para todo SDR/Closer)
  const jobs: string[] = (me?.jobRoles as string[]) || [];
  const isSdr = jobs.includes('comercial:sdr') || ['sdr'].includes(String(me?.role));
  const isCloser = jobs.includes('comercial:closer') || ['closer'].includes(String(me?.role));
  // Metas próprias (volume e taxas individuais) + taxas da unidade para o que não tiver meta própria
  const volumeGoals = (data?.goals || []).filter(g => !unitId || !g.venueId || g.venueId === unitId).map(g => ({ ...g, inherited: false }));
  const ownMetrics = new Set(volumeGoals.map(g => g.metric));
  const inherited = period ? GOAL_METRICS.filter(m => !m.additive && !ownMetrics.has(m.key) && (m.group === 'service' ? (isSdr || isCloser) : (m.group === 'sdr' && isSdr) || (m.group === 'closer' && isCloser)))
    .map(m => ({ id: `unit-${m.key}`, metric: m.key, targetValue: periodTarget(period, m.key), venueId: period.venueId, inherited: true }))
    .filter(g => g.targetValue > 0) : [];
  const goals = [...volumeGoals, ...inherited];
  const firstName = String(me?.name || '').split(' ')[0];

  return (
    <div style={{ padding: '24px 28px 60px', display: 'flex', flexDirection: 'column', gap: 20, maxWidth: 1280, margin: '0 auto' }}>
      {/* Topo */}
      <div style={{ ...card, display: 'flex', gap: 24, flexWrap: 'wrap', alignItems: 'center', background: 'linear-gradient(135deg, var(--adm-bg-card) 0%, var(--adm-accent-bg) 100%)' }}>
        <div style={{ flex: '1 1 280px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, color: 'var(--adm-accent)', fontWeight: 800, fontSize: '0.78rem' }}><Target size={15} /> MINHAS METAS</div>
          <h1 style={{ margin: '6px 0 4px', fontSize: '1.5rem', fontWeight: 800, color: 'var(--adm-text-title)' }}>{firstName ? `Bora, ${firstName}!` : 'Minhas metas'}</h1>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: '0.8rem', color: 'var(--adm-text-muted)' }}>
            <CalendarRange size={13} /> {new Date(`${startsOn}T12:00:00`).toLocaleDateString('pt-BR')} a {new Date(`${endsOn}T12:00:00`).toLocaleDateString('pt-BR')} · {daysLeft} dia(s) restante(s)
          </div>
          <div style={{ marginTop: 10 }}><Bar value={elapsed / totalDays} color="var(--adm-text-muted)" /></div>
        </div>
        {earnings.outcomes.length > 0 && (
          <div style={{ flex: '0 1 auto', textAlign: 'right' }}>
            <div style={label}>Ganho previsto até agora</div>
            <div style={{ fontSize: '2rem', fontWeight: 900, color: '#10B981' }}>{brl(earnings.total)}</div>
            <div style={{ fontSize: '0.76rem', color: 'var(--adm-text-muted)' }}>No ritmo atual, fecha o período em ~{brl(projectedEarnings)}</div>
          </div>
        )}
      </div>

      {/* Nível (modelo gamificado) */}
      {levelOutcome && <LevelCard outcome={levelOutcome} />}

      {/* Metas */}
      {goals.length > 0 && (
        <div>
          <div style={{ ...label, marginBottom: 10 }}>Metas do período</div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))', gap: 14 }}>
            {goals.map(g => {
              const actual = collaboratorActual(goalActuals, me.id, g.metric);
              const pct = goalPct(g.metric, g.targetValue, actual);
              const met = goalMet(g.metric, g.targetValue, actual);
              const lower = LOWER_IS_BETTER.includes(g.metric);
              const pace = !lower && actual !== null ? actual * (totalDays / elapsed) : null;
              const missing = !lower && actual !== null ? Math.max(0, g.targetValue - actual) : null;
              const venueName = venues.find(v => v.id === g.venueId)?.name;
              return (
                <div key={g.id} style={{ ...card, display: 'flex', flexDirection: 'column', gap: 10, borderColor: met ? 'rgba(16,185,129,0.5)' : 'var(--adm-border)' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <span style={{ flex: 1, fontWeight: 800, color: 'var(--adm-text-title)', fontSize: '0.9rem' }}>{GOAL_METRIC_LABEL[g.metric] || g.metric}</span>
                    {(g as any).inherited && <span style={{ fontSize: '0.6rem', fontWeight: 800, padding: '2px 7px', borderRadius: 999, background: 'var(--adm-bg-input)', color: 'var(--adm-text-muted)', textTransform: 'uppercase' }}>meta do negócio</span>}
                    {met && <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: '0.68rem', fontWeight: 800, color: '#10B981' }}><CheckCircle2 size={13} /> Batida</span>}
                  </div>
                  <div style={{ display: 'flex', alignItems: 'baseline', gap: 6 }}>
                    <span style={{ fontSize: '1.5rem', fontWeight: 900, color: 'var(--adm-text-title)' }}>{fmtMetric(g.metric, actual)}</span>
                    <span style={{ fontSize: '0.8rem', color: 'var(--adm-text-muted)' }}>de {fmtMetric(g.metric, g.targetValue)}{lower ? ' (máx.)' : ''}</span>
                  </div>
                  <Bar value={pct === null ? 0 : pct / 100} color={met ? '#10B981' : 'var(--adm-accent)'} />
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.72rem', color: 'var(--adm-text-muted)' }}>
                    <span>{pct === null ? 'Sem dados ainda' : `${Math.round(pct)}%`}</span>
                    {missing !== null && missing > 0 && <span>Faltam {fmtMetric(g.metric, missing)}</span>}
                  </div>
                  {pace !== null && !met && <div style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: '0.72rem', color: pace >= g.targetValue ? '#10B981' : '#F59E0B' }}><TrendingUp size={12} /> No ritmo atual: {fmtMetric(g.metric, pace)}</div>}
                  {venueName && myVenueIds.length > 1 && <div style={{ fontSize: '0.68rem', color: 'var(--adm-text-muted)' }}>{venueName}</div>}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Ganhos */}
      {earnings.outcomes.length > 0 && (
        <div>
          <div style={{ ...label, marginBottom: 10 }}>Como você está ganhando</div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(320px, 1fr))', gap: 14 }}>
            {earnings.outcomes.filter(o => o.rule.kind !== 'levels').map(o => <EarningCard key={o.rule.id} outcome={o} venueName={venues.find(v => v.id === o.rule.venueId)?.name} />)}
          </div>
        </div>
      )}

      {/* Resultado por casa (base das faixas) */}
      {earningActuals.byVenue.size > 1 && earnings.outcomes.some(o => ['revenue', 'entries'].includes(o.rule.metric)) && (
        <div style={card}>
          <div style={{ ...label, marginBottom: 10 }}>Seu resultado por casa</div>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.82rem' }}>
            <thead><tr>{['Casa', 'Faturamento', 'Entradas', 'Contratos'].map((h, i) => <th key={h} style={{ textAlign: i ? 'right' : 'left', padding: '6px 8px', ...label, borderBottom: '1px solid var(--adm-border)' }}>{h}</th>)}</tr></thead>
            <tbody>
              {[...earningActuals.byVenue.entries()].map(([vid, r]) => (
                <tr key={vid} style={{ borderBottom: '1px solid var(--adm-border)' }}>
                  <td style={{ padding: 8, fontWeight: 700, color: 'var(--adm-text-title)' }}>{venues.find(v => v.id === vid)?.name || 'Negócio'}</td>
                  <td style={{ padding: 8, textAlign: 'right' }}>{brl(r.revenue)}</td>
                  <td style={{ padding: 8, textAlign: 'right' }}>{brl(r.entries)}</td>
                  <td style={{ padding: 8, textAlign: 'right' }}>{r.closings}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Histórico */}
      {history.length > 0 && (
        <div style={card}>
          <div style={{ ...label, marginBottom: 10, display: 'flex', alignItems: 'center', gap: 6 }}><Trophy size={13} /> Seu histórico</div>
          <div style={{ display: 'grid', gridTemplateColumns: `repeat(${history.length}, minmax(0, 1fr))`, gap: 10 }}>
            {history.map(h => (
              <div key={h.ends} style={{ textAlign: 'center', padding: 10, borderRadius: 12, background: 'var(--adm-bg-input)' }}>
                <div style={{ fontSize: '0.7rem', color: 'var(--adm-text-muted)', textTransform: 'capitalize' }}>{h.label}</div>
                <div style={{ fontSize: '1.1rem', fontWeight: 900, color: h.met === h.total ? '#10B981' : 'var(--adm-text-title)' }}>{h.met}/{h.total}</div>
                <div style={{ fontSize: '0.64rem', color: 'var(--adm-text-muted)' }}>metas batidas</div>
              </div>
            ))}
          </div>
        </div>
      )}

      {goals.length === 0 && earnings.outcomes.length === 0 && (
        <div style={{ ...card, textAlign: 'center', color: 'var(--adm-text-muted)' }}>Você ainda não tem metas ativas neste período.</div>
      )}
      <div style={{ fontSize: '0.72rem', color: 'var(--adm-text-muted)' }}>Valores de ganho são previsão com base nos contratos aprovados e nas regras definidas pela diretoria. O valor final é confirmado no fechamento do período.</div>
    </div>
  );
};

const LevelCard: React.FC<{ outcome: RewardOutcome }> = ({ outcome }) => {
  const levels = outcome.rule.config.levels || [];
  return (
    <div style={{ ...card, display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
        <Flame size={18} color="#F97316" />
        <span style={{ fontWeight: 900, fontSize: '1.1rem', color: 'var(--adm-text-title)' }}>Nível {outcome.label}</span>
        <span style={{ fontSize: '0.78rem', color: 'var(--adm-text-muted)' }}>{outcome.rule.name} · {EARNING_METRIC_LABELS[outcome.rule.metric]}: {fmtEarning(outcome.rule.metric, outcome.base)}</span>
        <span style={{ marginLeft: 'auto', fontWeight: 800, color: '#10B981' }}>{brl(outcome.earned)}</span>
      </div>
      <div style={{ display: 'flex', gap: 4 }}>
        {levels.map(l => {
          const reached = outcome.base >= l.from;
          return (
            <div key={l.name} style={{ flex: 1, textAlign: 'center' }}>
              <div style={{ height: 8, borderRadius: 999, background: reached ? '#F97316' : 'var(--adm-bg-input)' }} />
              <div style={{ fontSize: '0.66rem', fontWeight: 800, marginTop: 4, color: reached ? 'var(--adm-text-title)' : 'var(--adm-text-muted)' }}>{l.name}</div>
              <div style={{ fontSize: '0.6rem', color: 'var(--adm-text-muted)' }}>{(l.rate * 100).toLocaleString('pt-BR')}%</div>
            </div>
          );
        })}
      </div>
      {outcome.next && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          <Bar value={outcome.progress || 0} color="#F97316" />
          <div style={{ fontSize: '0.78rem', color: 'var(--adm-text-body)' }}>
            Rumo ao <strong>{outcome.next.label}</strong>: faltam <strong>{fmtEarning(outcome.rule.metric, outcome.next.missing)}</strong>. Ao chegar, o ganho vai para {brl(outcome.next.earnedAt)} (<span style={{ color: '#10B981', fontWeight: 700 }}>+{brl(outcome.next.extra)}</span>).
          </div>
        </div>
      )}
    </div>
  );
};

const EarningCard: React.FC<{ outcome: RewardOutcome; venueName?: string }> = ({ outcome, venueName }) => {
  const icon = outcome.rule.kind === 'per_unit' ? <Gauge size={15} /> : outcome.rule.kind === 'goal_bonus' ? <Award size={15} /> : outcome.rule.kind === 'trigger_bonus' ? <Trophy size={15} /> : <Wallet size={15} />;
  return (
    <div style={{ ...card, display: 'flex', flexDirection: 'column', gap: 10 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <span style={{ width: 28, height: 28, borderRadius: 8, display: 'grid', placeItems: 'center', background: 'rgba(16,185,129,0.12)', color: '#10B981' }}>{icon}</span>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontWeight: 800, color: 'var(--adm-text-title)', fontSize: '0.88rem' }}>{outcome.rule.name}</div>
          <div style={{ fontSize: '0.7rem', color: 'var(--adm-text-muted)' }}>{EARNING_METRIC_LABELS[outcome.rule.metric]}{venueName ? ` · ${venueName}` : ''}</div>
        </div>
        <span style={{ fontWeight: 900, color: '#10B981', fontSize: '1.05rem' }}>{brl(outcome.earned)}</span>
      </div>
      <div style={{ fontSize: '0.78rem', color: 'var(--adm-text-body)' }}>
        {EARNING_METRIC_LABELS[outcome.rule.metric]}: <strong>{fmtEarning(outcome.rule.metric, outcome.base)}</strong> · {outcome.label}
      </div>
      {outcome.rule.kind === 'unit_tiers' && (outcome.rule.config.unitTiers || []).length > 0 && (
        <div style={{ display: 'flex', gap: 6 }}>
          {[...(outcome.rule.config.unitTiers || [])].sort((a, b) => a.from - b.from).map(t => {
            const reached = outcome.base >= t.from;
            return (
              <div key={t.from} style={{ flex: 1, textAlign: 'center', padding: '6px 4px', borderRadius: 10, border: `1px solid ${reached ? '#10B981' : 'var(--adm-border)'}`, background: reached ? 'rgba(16,185,129,0.1)' : 'var(--adm-bg-input)' }}>
                <div style={{ fontSize: '0.66rem', color: 'var(--adm-text-muted)' }}>a partir de {t.from}</div>
                <div style={{ fontSize: '0.82rem', fontWeight: 800, color: reached ? '#10B981' : 'var(--adm-text-title)' }}>{Number(t.amount).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', minimumFractionDigits: Number(t.amount) % 1 ? 2 : 0 })} cada</div>
              </div>
            );
          })}
        </div>
      )}
      {outcome.next && (
        <>
          <Bar value={outcome.progress || 0} color="#10B981" />
          <div style={{ fontSize: '0.74rem', color: 'var(--adm-text-muted)' }}>
            Próximo: {outcome.next.label}: faltam {fmtEarning(outcome.rule.metric, outcome.next.missing)} para ganhar <span style={{ color: '#10B981', fontWeight: 700 }}>+{brl(outcome.next.extra)}</span>
          </div>
        </>
      )}
    </div>
  );
};
