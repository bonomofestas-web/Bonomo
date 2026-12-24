// Pós-venda hoje: festas da semana e o que falta, compromissos do dia, clientes por etapa, aniversariantes sem app.
import { isModuleEnabled } from '../../../utils/entitlements';
import React, { useMemo } from 'react';
import { HeartHandshake, AlertTriangle } from 'lucide-react';
import { useAdminState } from '../../../context/AdminStateContext';
import { HomeCard, HomeEmpty, HomeMetric, HomePill, addDays, dayLabel, isoDay } from './HomeCard';
import { usePartiesInRange } from './HomeParties';

const STAGES: Array<{ id: string; label: string }> = [
  { id: 'onboarding', label: 'Boas-vindas' }, { id: 'planning', label: 'Planejamento' }, { id: 'suppliers', label: 'Fornecedores' },
  { id: 'final_alignment', label: 'Alinhamento final' }, { id: 'party_day', label: 'Dia da festa' },
];

export const usePostSaleToday = (venueIds: string[]) => {
  const { clients = [], debutantes = [], appointments = [] } = useAdminState() as any;
  const today = isoDay(new Date());
  const weekParties = usePartiesInRange(venueIds, today, isoDay(addDays(new Date(), 6)));
  return useMemo(() => {
    const allowed = new Set(venueIds);
    const inScope = (v?: string | null) => !allowed.size || !v || allowed.has(v);
    const active = (clients as any[]).filter(c => inScope(c.venueId) && !['completed', 'lost', 'archived'].includes(String(c.stage)));
    const byStage = STAGES.map(s => ({ ...s, count: active.filter(c => c.stage === s.id).length }));
    const debById = new Map((debutantes as any[]).map(d => [d.id, d]));
    const noApp = active.filter(c => !c.debutanteId || debById.get(c.debutanteId)?.status !== 'active');
    const todayAppointments = (appointments as any[]).filter(a => a.date === today && a.status !== 'cancelled' && inScope(a.venueId))
      .sort((a, b) => String(a.time || '').localeCompare(String(b.time || '')));
    const partiesWithGaps = weekParties.map(p => {
      const c: any = p.clientId ? (clients as any[]).find(x => x.id === p.clientId) : null;
      const gaps: string[] = [];
      if (!(p.guestCount || c?.guestCount || c?.estimatedGuests)) gaps.push('sem nº de convidados');
      if (c && (!c.debutanteId || debById.get(c.debutanteId)?.status !== 'active')) gaps.push('app não ativo');
      if (p.status === 'scheduled') gaps.push('não confirmada');
      return { p, c, gaps };
    });
    return { active, byStage, noApp, todayAppointments, weekParties, partiesWithGaps };
  }, [clients, debutantes, appointments, weekParties, venueIds.join(','), today]); // eslint-disable-line react-hooks/exhaustive-deps
};

export const HomePostSaleToday: React.FC<{ venueIds: string[]; onNavigateTab: (tab: any) => void }> = ({ venueIds, onNavigateTab }) => {
  const appEnabled = isModuleEnabled((useAdminState() as any).entitlements, 'aniversariantes');
  const d = usePostSaleToday(venueIds);
  const maxStage = Math.max(1, ...d.byStage.map(s => s.count));
  const withGaps = d.partiesWithGaps.filter(x => x.gaps.length);

  return (
    <HomeCard title="Pós-venda hoje" icon={<HeartHandshake size={15} />} subtitle={`${d.active.length} clientes em andamento`} action={{ label: 'Funis de pós-venda', onClick: () => onNavigateTab('post-sale-crm') }}>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <HomeMetric label="Festas em 7 dias" value={d.weekParties.length} />
        <HomeMetric label="Compromissos hoje" value={d.todayAppointments.length} onClick={() => onNavigateTab('post-sale-appointments')} />
        {appEnabled && <HomeMetric label="Sem app ativo" value={d.noApp.length} tone={d.noApp.length ? '#F59E0B' : undefined} onClick={() => onNavigateTab('debutantes')} />}
      </div>

      <div style={{ fontSize: '0.68rem', fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.05em', color: 'var(--adm-text-muted)' }}>Clientes por etapa</div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        {d.byStage.map(s => (
          <div key={s.id} style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: '0.76rem' }}>
            <span style={{ width: 120, color: 'var(--adm-text-body)' }}>{s.label}</span>
            <div style={{ flex: 1, height: 8, borderRadius: 999, background: 'var(--adm-bg-input)', overflow: 'hidden' }}>
              <div style={{ width: `${(s.count / maxStage) * 100}%`, height: '100%', borderRadius: 999, background: '#06B6D4' }} />
            </div>
            <span style={{ width: 28, textAlign: 'right', fontWeight: 800, color: 'var(--adm-text-title)' }}>{s.count}</span>
          </div>
        ))}
      </div>

      <div style={{ fontSize: '0.68rem', fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.05em', color: 'var(--adm-text-muted)' }}>Festas da semana com pendências · {withGaps.length}</div>
      {withGaps.length === 0 && <HomeEmpty text="Nenhuma pendência nas festas dos próximos 7 dias." />}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6, maxHeight: 220, overflowY: 'auto' }}>
        {withGaps.map(({ p, c, gaps }) => (
          <div key={p.id} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '8px 10px', borderRadius: 10, background: 'var(--adm-bg-input)' }}>
            <AlertTriangle size={13} color="#F59E0B" style={{ flexShrink: 0 }} />
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontSize: '0.78rem', fontWeight: 700, color: 'var(--adm-text-title)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{c?.birthdayPersonName || p.clientName || p.title}</div>
              <div style={{ fontSize: '0.68rem', color: 'var(--adm-text-muted)' }}>{dayLabel(p.eventDate)}{p.startTime ? ` · ${p.startTime}` : ''}</div>
            </div>
            <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap', justifyContent: 'flex-end' }}>{gaps.map(g => <HomePill key={g} color="#F59E0B">{g}</HomePill>)}</div>
          </div>
        ))}
      </div>
    </HomeCard>
  );
};
