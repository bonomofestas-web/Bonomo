// Financeiro: o que entra e o que sai (hoje e na semana), recebido no mês, atrasos e aprovações pendentes.
// Só aparece para quem tem acesso ao financeiro (checado no montador).
import React, { useMemo } from 'react';
import { Wallet, ArrowDownCircle, ArrowUpCircle } from 'lucide-react';
import type { HomeFinanceData } from '../../../hooks/useHomeFinance';
import { HomeCard, HomeEmpty, HomeLoading, HomeMetric, addDays, brl, dayLabel, isoDay } from './HomeCard';

/** O módulo financeiro ainda não está pronto: o Início mostra só o aviso "em breve" (e não consulta valores). */
export const HOME_FINANCE_READY = false;

export const HomeFinanceSoon: React.FC<{ tall?: boolean }> = ({ tall }) => (
  <HomeCard title="Financeiro" icon={<Wallet size={15} />} subtitle="Entradas, saídas e atrasos" style={tall ? { height: '100%' } : undefined}>
    <div style={{ padding: '22px 10px', textAlign: 'center', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6 }}>
      <span style={{ fontSize: '0.7rem', fontWeight: 800, padding: '3px 10px', borderRadius: 999, background: 'rgba(139,92,246,0.14)', color: '#8B5CF6', textTransform: 'uppercase', letterSpacing: '0.05em' }}>Em breve</span>
      <div style={{ fontSize: '0.84rem', fontWeight: 700, color: 'var(--adm-text-title)' }}>Financeiro em breve</div>
      <div style={{ fontSize: '0.74rem', color: 'var(--adm-text-muted)', maxWidth: 320 }}>Aqui vão aparecer o que entra e o que sai no dia e na semana, os atrasos e as aprovações pendentes.</div>
    </div>
  </HomeCard>
);

export const summarizeFinance = (data: HomeFinanceData | null) => {
  if (!data) return null;
  const today = isoDay(new Date());
  const weekEnd = isoDay(addDays(new Date(), 6));
  const monthPrefix = today.slice(0, 7);
  const open = (i: { amount: number; paid: number }) => Math.max(0, Number(i.amount || 0) - Number(i.paid || 0));
  const inToday = data.calendar.inflows.filter(i => i.date === today);
  const inWeek = data.calendar.inflows.filter(i => i.date >= today && i.date <= weekEnd);
  const outToday = data.calendar.outflows.filter(o => o.date === today);
  const outWeek = data.calendar.outflows.filter(o => o.date >= today && o.date <= weekEnd);
  const receivedMonth = data.calendar.inflows.filter(i => i.date.startsWith(monthPrefix)).reduce((a, i) => a + Number(i.paid || 0), 0);
  const overdue = data.summaries.filter(s => Number(s.overdueAmount || 0) > 0);
  return {
    receivableToday: inToday.reduce((a, i) => a + open(i), 0),
    receivableWeek: inWeek.reduce((a, i) => a + open(i), 0),
    payableToday: outToday.reduce((a, o) => a + Number(o.amount || 0), 0),
    payableWeek: outWeek.reduce((a, o) => a + Number(o.amount || 0), 0),
    receivedMonth,
    overdueAmount: overdue.reduce((a, s) => a + Number(s.overdueAmount || 0), 0),
    overdueContracts: overdue.length,
    maxOverdueDays: Math.max(0, ...overdue.map(s => s.maxOverdueDays || 0)),
    pendingReviews: data.pendingReviews,
    upcoming: [
      ...inWeek.filter(i => open(i) > 0).map(i => ({ id: `in-${i.id}`, date: i.date, label: i.title || 'Parcela', value: open(i), kind: 'in' as const })),
      ...outWeek.map(o => ({ id: `out-${o.id}`, date: o.date, label: o.description || 'Conta a pagar', value: Number(o.amount || 0), kind: 'out' as const })),
    ].sort((a, b) => a.date.localeCompare(b.date)).slice(0, 12),
  };
};

export const HomeFinance: React.FC<{ data: HomeFinanceData | null; loading: boolean; onNavigateTab: (tab: any) => void; tall?: boolean }> = ({ data, loading, onNavigateTab, tall }) => {
  const s = useMemo(() => summarizeFinance(data), [data]);
  return (
    <HomeCard
      title="Financeiro"
      icon={<Wallet size={15} />}
      subtitle="Entradas e saídas de hoje e dos próximos 7 dias"
      action={{ label: 'Calendário', onClick: () => onNavigateTab('finance-calendar') }}
      style={tall ? { height: '100%' } : undefined}
      bodyStyle={tall ? { flex: 1, overflowY: 'auto' } : undefined}
    >
      {loading && !s && <HomeLoading />}
      {s && (
        <>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <HomeMetric label="A receber hoje" value={brl(s.receivableToday)} tone="#10B981" />
            <HomeMetric label="A pagar hoje" value={brl(s.payableToday)} tone="#EF4444" />
            <HomeMetric label="Recebido no mês" value={brl(s.receivedMonth)} />
          </div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <HomeMetric label="A receber 7 dias" value={brl(s.receivableWeek)} />
            <HomeMetric label="A pagar 7 dias" value={brl(s.payableWeek)} />
            <HomeMetric label="Em atraso" value={brl(s.overdueAmount)} tone={s.overdueAmount ? '#EF4444' : undefined}
              hint={s.overdueContracts ? `${s.overdueContracts} contrato(s), maior atraso ${s.maxOverdueDays} dias` : undefined} onClick={() => onNavigateTab('finance')} />
            <HomeMetric label="Aguardando aprovação" value={s.pendingReviews} tone={s.pendingReviews ? '#F59E0B' : undefined} onClick={() => onNavigateTab('finance-approval')} />
          </div>
          <div style={{ fontSize: '0.68rem', fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.05em', color: 'var(--adm-text-muted)' }}>Próximos vencimentos</div>
          {s.upcoming.length === 0 && <HomeEmpty text="Nada a receber ou pagar nos próximos 7 dias." />}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            {s.upcoming.map(u => (
              <div key={u.id} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '7px 10px', borderRadius: 10, background: 'var(--adm-bg-input)', fontSize: '0.78rem' }}>
                {u.kind === 'in' ? <ArrowDownCircle size={14} color="#10B981" /> : <ArrowUpCircle size={14} color="#EF4444" />}
                <span style={{ width: 70, color: 'var(--adm-text-muted)', fontSize: '0.72rem' }}>{dayLabel(u.date)}</span>
                <span style={{ flex: 1, minWidth: 0, color: 'var(--adm-text-title)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{u.label}</span>
                <strong style={{ color: u.kind === 'in' ? '#10B981' : '#EF4444' }}>{u.kind === 'in' ? '+' : '-'}{brl(u.value)}</strong>
              </div>
            ))}
          </div>
        </>
      )}
      {!loading && !s && <HomeEmpty text="Não foi possível carregar o financeiro agora." />}
    </HomeCard>
  );
};
