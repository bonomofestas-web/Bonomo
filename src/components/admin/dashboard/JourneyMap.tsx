// Jornada média desenhada como na ficha do lead: geral (cinco passos) ou pelas etapas de um funil.
import React, { useEffect, useMemo, useState } from 'react';
import { CornerUpLeft, ArrowRight } from 'lucide-react';
import { leadService } from '../../../services/leadService';
import type { CommercialFunnel } from '../../../types/admin';
import type { JourneyPoint } from '../../../utils/dashboardToday';
import type { CloseTimes } from '../../../hooks/useCommercialDashboardData';
import { EmptyHint, Panel, SectionTitle } from './DashboardKpi';
import { DrillTarget } from './DrillDown';

const BLUE = 'var(--brand, #0284C7)';
const muted: React.CSSProperties = { fontSize: '0.72rem', color: 'var(--adm-text-muted)', fontVariantNumeric: 'tabular-nums' };
const title: React.CSSProperties = { color: 'var(--adm-text-title)', fontVariantNumeric: 'tabular-nums' };
const num = (v: number) => (Math.round(v * 10) / 10).toLocaleString('pt-BR');
export const span = (ms: number | null) => {
  if (ms === null) return '—';
  if (ms >= 86_400_000) return `${num(ms / 86_400_000)} ${Math.round(ms / 8_640_000) === 10 ? 'dia' : 'dias'}`;
  if (ms >= 3_600_000) return `${Math.round(ms / 3_600_000)} h`;
  return `${Math.max(1, Math.round(ms / 60_000))} min`;
};
const average = (a: number[]) => (a.length ? a.reduce((s, x) => s + x, 0) / a.length : null);

interface Node { id: string; name: string; color: string; count: number; lead: string; time: string; next: { name: string; pct: number; back: boolean }[] }

const Line: React.FC<{ node: Node; last: boolean; share: number }> = ({ node, last, share }) => (
  <div style={{ display: 'flex', gap: '12px' }}>
    <div style={{ width: 16, display: 'flex', flexDirection: 'column', alignItems: 'center', flexShrink: 0 }}>
      <span style={{ width: 12, height: 12, marginTop: 4, borderRadius: '50%', background: node.color }} />
      {!last && <span style={{ flex: 1, width: 2, background: 'var(--adm-border)' }} />}
    </div>
    <div style={{ flex: 1, minWidth: 0, paddingBottom: last ? 0 : '18px' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: '12px', flexWrap: 'wrap', alignItems: 'baseline' }}>
        <span style={{ ...title, fontSize: '0.86rem', fontWeight: 800 }}>{node.name}</span>
        <span style={muted}>{node.lead} <strong style={{ ...title, fontSize: '0.92rem' }}>{node.time}</strong></span>
      </div>
      <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginTop: '5px' }}>
        <div style={{ flex: 1, height: 7, borderRadius: 4, background: 'var(--adm-bg-input)' }}>
          <div style={{ height: '100%', width: `${share}%`, borderRadius: 4, background: node.color }} />
        </div>
        <span style={{ ...title, fontSize: '0.8rem', fontWeight: 800, minWidth: 74, textAlign: 'right' }}>{node.count.toLocaleString('pt-BR')} {node.count === 1 ? 'lead' : 'leads'}</span>
      </div>
      {node.next.length > 0 && (
        <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', marginTop: '7px' }}>
          {node.next.map(n => (
            <span key={n.name} style={{ display: 'inline-flex', alignItems: 'center', gap: '5px', padding: '2px 8px', borderRadius: '6px', fontSize: '0.7rem', fontWeight: 700, background: n.back ? 'rgba(217,119,6,0.14)' : 'var(--adm-bg-input)', color: n.back ? '#D97706' : 'var(--adm-text-muted)' }}>
              {n.back ? <CornerUpLeft size={11} /> : <ArrowRight size={11} />}{n.back ? 'volta para' : 'vai para'} {n.name} · {n.pct}%
            </span>
          ))}
        </div>
      )}
    </div>
  </div>
);

export const JourneyMap: React.FC<{
  masterId: string; start: Date; end: Date; funnel?: CommercialFunnel; general: JourneyPoint[]; close: CloseTimes; response: number | null; lossRate: number;
}> = ({ masterId, start, end, funnel, general, close, response, lossRate }) => {
  const [hist, setHist] = useState<Awaited<ReturnType<typeof leadService.getStageDurations>> | null>(null);
  const from = start.toISOString();
  const to = end.toISOString();
  useEffect(() => {
    if (!funnel) return;
    let off = false;
    setHist(null);
    leadService.getStageDurations(masterId, from, to).then(r => { if (!off) setHist(r); });
    return () => { off = true; };
  }, [masterId, from, to, funnel]);

  const stageNodes = useMemo((): Node[] => {
    if (!funnel || !hist) return [];
    const scoped = new Set(close.scopedLeadIds);
    const config = funnel.stages || [];
    const info = new Map<string, { name: string; color: string; order: number }>(config.map((s, i) => [s.id, { name: s.name, color: s.color || BLUE, order: i }]));
    const byLead = new Map<string, typeof hist.rows>();
    hist.rows.filter(r => scoped.has(r.leadId)).forEach(r => {
      if (!info.has(r.stageId)) info.set(r.stageId, { name: r.stageName, color: '#94A3B8', order: info.size });
      byLead.set(r.leadId, [...(byLead.get(r.leadId) || []), r]);
    });
    const acc = new Map<string, { leads: Set<string>; times: number[]; next: Map<string, number> }>();
    byLead.forEach((rows, leadId) => {
      rows.sort((a, b) => a.enteredAt.localeCompare(b.enteredAt)).forEach((r, i) => {
        const cur = acc.get(r.stageId) || { leads: new Set<string>(), times: [], next: new Map<string, number>() };
        cur.leads.add(leadId);
        if (r.leftAt) cur.times.push(Math.max(0, Date.parse(r.leftAt) - Date.parse(r.enteredAt)));
        const after = rows[i + 1];
        if (after && after.stageId !== r.stageId) cur.next.set(after.stageId, (cur.next.get(after.stageId) || 0) + 1);
        acc.set(r.stageId, cur);
      });
    });
    return [...acc.entries()].sort((a, b) => info.get(a[0])!.order - info.get(b[0])!.order).map(([id, v]) => {
      const moves = [...v.next.values()].reduce((s, x) => s + x, 0);
      return {
        id, name: info.get(id)!.name, color: info.get(id)!.color, count: v.leads.size, lead: 'fica em média', time: span(average(v.times)),
        next: [...v.next.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3)
          .map(([to_, n]) => ({ name: info.get(to_)!.name, pct: Math.round((n / moves) * 100), back: info.get(to_)!.order < info.get(id)!.order })),
      };
    });
  }, [funnel, hist, close.scopedLeadIds]);

  const nodes: Node[] = funnel ? stageNodes : general.map((p, i) => ({
    id: p.id, name: p.label, color: p.id === 'sale' ? '#10B981' : BLUE, count: p.count,
    lead: i ? `em média, ${general[i - 1].label.toLowerCase() === 'lead' ? 'depois de entrar' : 'depois do passo anterior'}` : 'início',
    time: i ? span(p.avgMs) : '', next: [],
  }));
  const max = Math.max(1, ...nodes.map(n => n.count));
  const figure = (label: string, value: React.ReactNode) => (
    <div style={{ display: 'flex', flexDirection: 'column' }}>
      <span style={{ ...title, fontSize: '1.3rem', fontWeight: 800 }}>{value}</span><span style={muted}>{label}</span>
    </div>
  );
  return (
    <Panel>
      <SectionTitle hint={funnel ? 'Passagens por etapa que começaram no período' : 'Leads do período. Para ver etapa por etapa, escolha um funil no filtro'}>
        {funnel ? `Jornada média no funil ${funnel.name}` : 'Jornada média do lead'}
      </SectionTitle>
      <div style={{ display: 'flex', gap: '28px', flexWrap: 'wrap', marginBottom: '18px' }}>
        {figure('1ª resposta', <DrillTarget k="response">{span(response === null ? null : response * 60_000)}</DrillTarget>)}
        {figure('média até comprar', close.n ? <DrillTarget k="jt|all">{span((close.mean ?? 0) * 86_400_000)}</DrillTarget> : '—')}
        {figure('dos leads se perderam', <DrillTarget k="loss">{num(lossRate)}%</DrillTarget>)}
      </div>
      {funnel && hist === null ? <EmptyHint>Carregando...</EmptyHint>
        : !nodes.length || !nodes[0].count ? <EmptyHint>{funnel ? 'Sem passagens por etapa neste período (o histórico começa em 19/11/2026).' : 'Nenhum lead no período.'}</EmptyHint>
          : nodes.map((n, i) => <Line key={n.id} node={n} last={i === nodes.length - 1} share={(n.count / max) * 100} />)}
      {hist?.truncated && <div style={muted}>Período muito longo: lista parcial.</div>}
    </Panel>
  );
};
