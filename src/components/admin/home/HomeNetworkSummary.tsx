// Resumo da rede: uma linha por unidade com festas da semana, leads novos, contratos do mês e a receber na semana.
import React, { useMemo } from 'react';
import { Building2 } from 'lucide-react';
import { useAdminState } from '../../../context/AdminStateContext';
import type { HomeFinanceData } from '../../../hooks/useHomeFinance';
import { HomeCard, addDays, brl, isoDay } from './HomeCard';

export const HomeNetworkSummary: React.FC<{ venueIds: string[]; finance: HomeFinanceData | null; showFinance: boolean }> = ({ venueIds, finance, showFinance }) => {
  const { venues = [], leads = [], clients = [], venueEvents = [] } = useAdminState() as any;
  const rows = useMemo(() => {
    const today = isoDay(new Date());
    const weekEnd = isoDay(addDays(new Date(), 6));
    const monthPrefix = today.slice(0, 7);
    const scope = (venues as any[]).filter(v => !venueIds.length || venueIds.includes(v.id));
    return scope.map(v => ({
      v,
      parties: (venueEvents as any[]).filter(e => e.venueId === v.id && e.status !== 'cancelled' && e.eventDate >= today && e.eventDate <= weekEnd).length,
      newLeads: (leads as any[]).filter(l => l.venueId === v.id && !l.isClient && String(l.createdAt || '').slice(0, 10) === today).length,
      contracts: (clients as any[]).filter(c => c.venueId === v.id && String(c.contractSignedAt || c.createdAt || '').slice(0, 7) === monthPrefix).length,
      receivable: finance ? finance.calendar.inflows.filter(i => i.venueId === v.id && i.date >= today && i.date <= weekEnd).reduce((a, i) => a + Math.max(0, Number(i.amount || 0) - Number(i.paid || 0)), 0) : 0,
    }));
  }, [venues, leads, clients, venueEvents, finance, venueIds.join(',')]); // eslint-disable-line react-hooks/exhaustive-deps

  const head = ['Negócio', 'Festas 7 dias', 'Leads hoje', 'Contratos no mês', ...(showFinance ? ['A receber 7 dias'] : [])];
  return (
    <HomeCard title="Resumo da rede" icon={<Building2 size={15} />} subtitle={`${rows.length} negócio(s)`}>
      <div style={{ overflowX: 'auto' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.8rem' }}>
          <thead>
            <tr>{head.map((h, i) => <th key={h} style={{ textAlign: i ? 'right' : 'left', padding: '6px 8px', fontSize: '0.66rem', fontWeight: 800, textTransform: 'uppercase', color: 'var(--adm-text-muted)', borderBottom: '1px solid var(--adm-border)', whiteSpace: 'nowrap' }}>{h}</th>)}</tr>
          </thead>
          <tbody>
            {rows.map(r => (
              <tr key={r.v.id} style={{ borderBottom: '1px solid var(--adm-border)' }}>
                <td style={{ padding: '8px', fontWeight: 700, color: 'var(--adm-text-title)' }}>{r.v.name}</td>
                <td style={{ padding: '8px', textAlign: 'right' }}>{r.parties}</td>
                <td style={{ padding: '8px', textAlign: 'right', color: r.newLeads ? 'var(--brand, #14A9D7)' : undefined, fontWeight: r.newLeads ? 700 : 400 }}>{r.newLeads}</td>
                <td style={{ padding: '8px', textAlign: 'right' }}>{r.contracts}</td>
                {showFinance && <td style={{ padding: '8px', textAlign: 'right', fontWeight: 700 }}>{brl(r.receivable)}</td>}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </HomeCard>
  );
};
