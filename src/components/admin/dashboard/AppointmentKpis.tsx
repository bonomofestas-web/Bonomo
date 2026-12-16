import React, { useState } from 'react';
import { CalendarCheck, CalendarClock, CalendarX, CalendarSync, UserX, CalendarPlus } from 'lucide-react';
import { KpiCard, Panel, SectionTitle } from './DashboardKpi';
import { DrillTarget } from './DrillDown';
import { SegmentedControl } from '../funnelViews/FunnelToolbar';
import type { ApptKind, ApptStats } from '../../../hooks/useCommercialDashboardData';
import { isServices } from '../../../utils/segment';

const LABEL: Record<ApptKind, string> = { tasting: 'Degustações', visit: 'Visitas', all: 'Visitas e degustações' };
const pct1 = (v: number | null) => (v === null ? '—' : `${(Math.round(v * 10) / 10).toLocaleString('pt-BR')}%`);

const TodayCell: React.FC<{ label: string; value: number; color?: string; k: string }> = ({ label, value, color, k }) => (
  <div style={{ display: 'flex', flexDirection: 'column', gap: '2px', minWidth: '90px' }}>
    <span style={{ fontSize: '1.3rem', fontWeight: 800, lineHeight: 1.1, color: color || 'var(--adm-text-title)', fontVariantNumeric: 'tabular-nums' }}>
      <DrillTarget k={value > 0 ? k : undefined} style={{ padding: '0 4px', margin: '0 -4px' }}>{value}</DrillTarget>
    </span>
    <span style={{ fontSize: '0.64rem', fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.04em', color: 'var(--adm-text-muted)' }}>{label}</span>
  </div>
);

/** Degustacoes e visitas: marcadas, agendadas, realizadas, faltas, canceladas e remarcadas, mais o placar do dia. */
export const AppointmentKpis: React.FC<{ appts: Record<ApptKind, ApptStats> }> = ({ appts }) => {
  const [kind, setKind] = useState<ApptKind>(isServices() ? 'visit' : 'tasting');
  const a = appts[kind];
  const icon = { size: 15 } as const;
  const key = (what: string) => `ev|${kind}|${what}|period`;
  return (
    <Panel>
      <SectionTitle hint="Cada número abre a lista de quem entrou na conta">{isServices() ? 'Reuniões e visitas' : LABEL[kind]}: marcadas, faltas, cancelamentos e remarcações</SectionTitle>
      <div style={{ marginBottom: '12px' }}>
        {!isServices() && <SegmentedControl<ApptKind> value={kind} onChange={setKind} options={[['tasting', 'Degustações'], ['visit', 'Visitas'], ['all', 'Ambas']]} />}
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: '12px' }}>
        <KpiCard label="Marcadas no período" icon={<CalendarPlus {...icon} />} value={a.booked.current.toLocaleString('pt-BR')} pct={a.booked.pct} hasCurrent={a.booked.current > 0}
          previousLabel={String(a.booked.previous)} detail="Quando foram marcadas" drill={key('booked')} />
        <KpiCard label="Agendadas no período" icon={<CalendarClock {...icon} />} value={a.scheduled.current.toLocaleString('pt-BR')} pct={a.scheduled.pct} hasCurrent={a.scheduled.current > 0}
          previousLabel={String(a.scheduled.previous)} detail="Com data no período, sem canceladas e remarcadas" drill={key('scheduled')} />
        <KpiCard label="Realizadas" icon={<CalendarCheck {...icon} />} value={a.done.current.toLocaleString('pt-BR')} pct={a.done.pct} hasCurrent={a.done.current > 0}
          previousLabel={String(a.done.previous)} drill={key('done')} />
        <KpiCard label="Não compareceram" icon={<UserX {...icon} />} value={a.noShow.current.toLocaleString('pt-BR')} pct={a.noShow.pct} hasCurrent={a.noShow.current > 0} lowerIsBetter
          valueColor={a.noShow.current > 0 ? '#EF4444' : undefined} previousLabel={String(a.noShow.previous)}
          detail={`Taxa de falta ${pct1(a.noShowRate.current)} dos finalizados`} drill={key('noshow')} />
        <KpiCard label="Canceladas" icon={<CalendarX {...icon} />} value={a.canceled.current.toLocaleString('pt-BR')} pct={a.canceled.pct} hasCurrent={a.canceled.current > 0} lowerIsBetter
          previousLabel={String(a.canceled.previous)} drill={key('canceled')} />
        <KpiCard label="Remarcadas" icon={<CalendarSync {...icon} />} value={a.resched.current.toLocaleString('pt-BR')} pct={a.resched.pct} hasCurrent={a.resched.current > 0} lowerIsBetter
          previousLabel={String(a.resched.previous)} drill={key('resched')} />
      </div>
      <div style={{ marginTop: '14px', paddingTop: '12px', borderTop: '1px solid var(--adm-border)' }}>
        <div style={{ fontSize: '0.66rem', fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.04em', color: 'var(--adm-text-muted)', marginBottom: '8px' }}>Hoje</div>
        <div style={{ display: 'flex', gap: '24px', flexWrap: 'wrap' }}>
          <TodayCell label="Agendadas hoje" value={a.today.scheduled} k={`ev|${kind}|scheduled|today`} />
          <TodayCell label="Ainda por acontecer" value={a.today.pending} k={`ev|${kind}|pending|today`} />
          <TodayCell label="Realizadas" value={a.today.done} color="#10B981" k={`ev|${kind}|done|today`} />
          <TodayCell label="Não compareceram" value={a.today.noShow} color={a.today.noShow > 0 ? '#EF4444' : undefined} k={`ev|${kind}|noshow|today`} />
          <TodayCell label="Canceladas" value={a.today.canceled} k={`ev|${kind}|canceled|today`} />
          <TodayCell label="Remarcadas" value={a.today.resched} k={`ev|${kind}|resched|today`} />
        </div>
      </div>
    </Panel>
  );
};
