import React, { useEffect, useMemo, useState } from 'react';
import { Panel, SectionTitle, EmptyHint } from './DashboardKpi';
import { DrillTarget } from './DrillDown';
import { leadService } from '../../../services/leadService';
import type { CloseTimes } from '../../../hooks/useCommercialDashboardData';

const days = (v: number | null) => v === null ? '—' : `${(Math.round(v * 10) / 10).toLocaleString('pt-BR')} ${Math.round(v * 10) / 10 === 1 ? 'dia' : 'dias'}`;
const hours = (ms: number) => { const d = ms / 86400000; if (d >= 1) return days(d); const h = ms / 3600000; return h >= 1 ? `${Math.round(h)} h` : `${Math.max(1, Math.round(ms / 60000))} min`; };
const median = (a: number[]) => { if (!a.length) return 0; const t = [...a].sort((x, y) => x - y); const m = Math.floor(t.length / 2); return t.length % 2 ? t[m] : (t[m - 1] + t[m]) / 2; };
const label: React.CSSProperties = { fontSize: '0.66rem', fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.04em', color: 'var(--adm-text-muted)', marginBottom: '6px' };
const cell: React.CSSProperties = { display: 'flex', flexDirection: 'column', gap: '2px', minWidth: '110px' };
const big: React.CSSProperties = { fontSize: '1.25rem', fontWeight: 800, color: 'var(--adm-text-title)', fontVariantNumeric: 'tabular-nums' };

/** Tempo da entrada do lead ao fechamento e tempo em cada etapa do funil. */
export const LeadJourneyTimes: React.FC<{ masterId: string; start: Date; end: Date; close: CloseTimes }> = ({ masterId, start, end, close }) => {
  const [hist, setHist] = useState<Awaited<ReturnType<typeof leadService.getStageDurations>> | null>(null);
  const from = start.toISOString(); const to = end.toISOString();
  useEffect(() => {
    let off = false;
    setHist(null);
    leadService.getStageDurations(masterId, from, to).then(r => { if (!off) setHist(r); });
    return () => { off = true; };
  }, [masterId, from, to]);

  const stages = useMemo(() => {
    if (!hist) return [];
    const scoped = new Set(close.scopedLeadIds);
    const now = Date.now();
    const map = new Map<string, { name: string; done: number[]; open: number }>();
    hist.rows.filter(r => scoped.has(r.leadId)).forEach(r => {
      const cur = map.get(r.stageId) || { name: r.stageName, done: [], open: 0 };
      if (r.leftAt) cur.done.push(Math.max(0, Date.parse(r.leftAt) - Date.parse(r.enteredAt)));
      else if (now - Date.parse(r.enteredAt) > 7 * 86400000) cur.open += 1;
      map.set(r.stageId, cur);
    });
    return [...map.values()].filter(x => x.done.length > 0 || x.open > 0).sort((a, b) => b.done.length - a.done.length).slice(0, 14);
  }, [hist, close.scopedLeadIds]);

  const maxBand = Math.max(1, ...close.bands.map(b => b.count));
  return (
    <Panel>
      <SectionTitle hint="Base: leads que fecharam no período. Tempo por etapa só existe a partir de 19/11/2026">Jornada do lead: tempo até fechar e tempo em cada etapa</SectionTitle>
      {close.n === 0 ? <EmptyHint>Nenhuma venda do período está ligada a um lead.</EmptyHint> : (
        <>
          <div style={{ display: 'flex', gap: '28px', flexWrap: 'wrap', marginBottom: '14px' }}>
            <div style={cell}><span style={big}><DrillTarget k="jt|all">{days(close.median)}</DrillTarget></span><span style={label}>Mediana até fechar</span></div>
            <div style={cell}><span style={big}>{days(close.mean)}</span><span style={label}>Média</span></div>
            <div style={cell}><span style={big}>{days(close.fastest)}</span><span style={label}>Mais rápido</span></div>
            <div style={cell}><span style={big}>{days(close.slowest)}</span><span style={label}>Mais lento</span></div>
            <div style={cell}><span style={big}>{close.n}</span><span style={label}>Vendas medidas</span></div>
          </div>
          <div style={{ display: 'grid', gap: '6px', marginBottom: '16px' }}>
            {close.bands.map(b => (
              <div key={b.id} style={{ display: 'flex', alignItems: 'center', gap: '10px', fontSize: '0.78rem' }}>
                <span style={{ width: '120px', color: 'var(--adm-text-muted)' }}>{b.label}</span>
                <div style={{ flex: 1, height: '8px', borderRadius: '4px', background: 'var(--adm-bg-input)' }}><div style={{ width: `${(b.count / maxBand) * 100}%`, height: '100%', borderRadius: '4px', background: 'var(--adm-accent)' }} /></div>
                <DrillTarget k={b.count > 0 ? `jt|${b.id}` : undefined}><strong style={{ minWidth: '28px', display: 'inline-block', textAlign: 'right' }}>{b.count}</strong></DrillTarget>
              </div>
            ))}
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: '16px', marginBottom: '16px' }}>
            <div>
              <div style={label}>Por closer (mediana)</div>
              {close.byCloser.map(c => <div key={c.id} style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.78rem', padding: '3px 0' }}><span>{c.name} <span style={{ color: 'var(--adm-text-muted)' }}>({c.n})</span></span><strong>{days(c.median)}</strong></div>)}
            </div>
            <div>
              <div style={label}>Por origem (mediana)</div>
              {close.bySource.map(c => <div key={c.label} style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.78rem', padding: '3px 0' }}><span>{c.label} <span style={{ color: 'var(--adm-text-muted)' }}>({c.n})</span></span><strong>{days(c.median)}</strong></div>)}
            </div>
          </div>
        </>
      )}
      <div style={label}>Tempo em cada etapa (passagens que começaram no período)</div>
      {hist === null ? <EmptyHint>Carregando...</EmptyHint> : stages.length === 0 ? <EmptyHint>Sem passagens por etapa neste período (o histórico começa em 19/11/2026).</EmptyHint> : (
        <div style={{ display: 'grid', gap: '4px' }}>
          {stages.map(st => (
            <div key={st.name} style={{ display: 'flex', alignItems: 'center', gap: '10px', fontSize: '0.78rem', padding: '4px 0', borderBottom: '1px solid var(--adm-border)' }}>
              <span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{st.name}</span>
              <span style={{ color: 'var(--adm-text-muted)' }}>{st.done.length} passagens</span>
              <strong style={{ minWidth: '70px', textAlign: 'right' }}>{st.done.length ? `mediana ${hours(median(st.done))}` : '—'}</strong>
              {st.open > 0 && <span style={{ color: '#F59E0B', fontSize: '0.72rem' }}>{st.open} parados +7 dias</span>}
            </div>
          ))}
          {hist.truncated && <div style={{ fontSize: '0.7rem', color: 'var(--adm-text-muted)' }}>Período muito longo: lista parcial.</div>}
        </div>
      )}
    </Panel>
  );
};
