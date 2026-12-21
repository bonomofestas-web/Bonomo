import React, { useMemo } from 'react';
import { EmptyHint, Panel, SectionTitle } from './DashboardKpi';
import type { CommercialDashboardData } from '../../../hooks/useCommercialDashboardData';
import { inRange } from '../../../utils/dashboardPeriod';
import { wasAttended, wasScheduled } from '../../../utils/leadJourney';

const th: React.CSSProperties = { textAlign: 'left', fontSize: '0.68rem', fontWeight: 800, color: 'var(--adm-text-muted)', padding: '6px 8px', textTransform: 'uppercase' };
const td: React.CSSProperties = { fontSize: '0.8rem', padding: '7px 8px', borderTop: '1px solid var(--adm-border)', color: 'var(--adm-text-title)', fontVariantNumeric: 'tabular-nums' };
const brl = (v: number) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 });

/** Resultado por anúncio: só leads que chegaram por click-to-WhatsApp e tiveram o anúncio gravado. */
export const AdsPanel: React.FC<{ data: CommercialDashboardData }> = ({ data }) => {
  const rows = useMemo(() => {
    const range = data.resolved.current;
    const mine = data.base.leads.filter(l => l.adFirstSeenAt && inRange(l.createdAt, range));
    const saleByLead = new Map<string, number>();
    data.base.sales.filter(s => s.leadId && inRange(s.day, range)).forEach(s => saleByLead.set(s.leadId, (saleByLead.get(s.leadId) || 0) + s.total));
    const m = new Map<string, { key: string; title: string; leads: number; scheduled: number; attended: number; sold: number; revenue: number }>();
    mine.forEach(l => {
      const key = l.adSourceId || l.adHeadline || 'sem-id';
      const r = m.get(key) || { key, title: l.adHeadline || `Anúncio ${l.adSourceId || ''}`.trim(), leads: 0, scheduled: 0, attended: 0, sold: 0, revenue: 0 };
      r.leads += 1; if (wasScheduled(l)) r.scheduled += 1; if (wasAttended(l)) r.attended += 1;
      if (saleByLead.has(l.id)) { r.sold += 1; r.revenue += saleByLead.get(l.id) || 0; }
      m.set(key, r);
    });
    return [...m.values()].sort((a, b) => b.leads - a.leads);
  }, [data]);
  return (
    <Panel>
      <SectionTitle hint="Leads do período que chegaram por anúncio">Anúncios</SectionTitle>
      {rows.length === 0 ? <EmptyHint>Nenhum lead com anúncio identificado neste período.</EmptyHint> : (
        <div style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse' }}>
            <thead><tr><th style={th}>Anúncio</th><th style={th}>Leads</th><th style={th}>Agendaram</th><th style={th}>Compareceram</th><th style={th}>Compraram</th><th style={th}>Faturamento</th></tr></thead>
            <tbody>
              {rows.map(r => (
                <tr key={r.key}>
                  <td style={{ ...td, maxWidth: 280, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={r.title}>{r.title}</td>
                  <td style={td}>{r.leads}</td>
                  <td style={td}>{r.scheduled} de {r.leads}</td>
                  <td style={td}>{r.attended} de {r.leads}</td>
                  <td style={td}>{r.sold} de {r.leads}</td>
                  <td style={td}>{brl(r.revenue)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Panel>
  );
};
