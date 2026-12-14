import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { CalendarDays, ChevronLeft, ChevronRight, ArrowDownCircle, ListOrdered, FileClock } from 'lucide-react';
import { Select, MonthYearSwitcher } from '../../ui';
import { useAdminState } from '../../../context/AdminStateContext';
import { financeService } from '../../../services/financeService';
import { expandPlan } from '../../../utils/paymentPlan';
import { FinanceContractModal } from './FinanceContractModal';

type PendingReview = Awaited<ReturnType<typeof financeService.getPendingReviews>>[number];
interface Entry { id: string; date: string | null; amount: number; title: string; kind: string; seq: number; totalSeq: number; review: PendingReview }

const WEEKDAYS = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
const money = (v: number) => new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 }).format(v || 0);
const money2 = (v: number) => new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(v || 0);
const iso = (y: number, m: number, d: number) => `${y}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
const KIND: Record<string, string> = { sinal: 'Sinal', entrada: 'Entrada', parcela: 'Parcela', saldo: 'Saldo final', cartao: 'Cartão', pos_evento: 'Pós-evento' };

/**
 * Calendario do financeiro: as entradas previstas dos contratos que aguardam aprovacao, pelo vencimento de cada
 * parcela do plano. Ainda nao ha consolidado nem saidas registradas.
 */
export const FinanceCalendarView: React.FC = () => {
  const { currentUser, venues } = useAdminState();
  const masterId = currentUser?.masterId || currentUser?.id || '';
  const now = new Date();
  const [year, setYear] = useState(now.getFullYear());
  const [month, setMonth] = useState(now.getMonth());
  const [venueFilter, setVenueFilter] = useState('all');
  const [reviews, setReviews] = useState<PendingReview[]>([]);
  const [loading, setLoading] = useState(true);
  const [openReview, setOpenReview] = useState<PendingReview | null>(null);
  const [selected, setSelected] = useState<string | null>(iso(now.getFullYear(), now.getMonth(), now.getDate()));
  // Numero clicado fora do calendario: mostra de quais contratos ele vem
  const [detail, setDetail] = useState<'day' | 'month' | 'acc' | 'all'>('day');

  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const firstWeekday = new Date(year, month, 1).getDay();

  const load = useCallback(async () => {
    setLoading(true);
    const venueIds = venueFilter === 'all' ? venues.map(v => v.id) : [venueFilter];
    setReviews(venueIds.length ? await financeService.getPendingReviews(masterId, venueIds) : []);
    setLoading(false);
  }, [masterId, venueFilter, venues]);
  useEffect(() => { void load(); }, [load]);

  const entries = useMemo<Entry[]>(() => reviews.flatMap(review => {
    if (!review.plan) return [];
    const c = review.contract;
    return expandPlan(review.plan, { eventDate: c.event_date, totalAmount: Number(c.total_amount || 0) }).map((p, i) => ({
      id: `${review.id}:${i}`, date: p.dueDate ? p.dueDate.slice(0, 10) : null, amount: p.amount,
      title: c.contract_title || c.contract_code || 'Contrato', kind: p.kind, seq: p.seq, totalSeq: p.totalSeq, review,
    }));
  }), [reviews]);
  const inflows = useMemo(() => {
    const prefix = iso(year, month, 1).slice(0, 7);
    return entries.filter(e => e.date?.startsWith(prefix));
  }, [entries, year, month]);
  const undated = entries.filter(e => !e.date).length;

  // totais por dia e acumulado desde o inicio do mes
  const byDay = useMemo(() => {
    const map = new Map<string, number>();
    inflows.forEach(i => map.set(i.date!, (map.get(i.date!) || 0) + i.amount));
    let acc = 0;
    const out = new Map<string, { in: number; acc: number }>();
    for (let d = 1; d <= daysInMonth; d++) {
      const k = iso(year, month, d);
      const v = map.get(k) || 0;
      acc += v;
      out.set(k, { in: v, acc });
    }
    return out;
  }, [inflows, daysInMonth, year, month]);

  const totalIn = inflows.reduce((a, i) => a + i.amount, 0);
  const goMonth = (delta: number) => {
    const d = new Date(year, month + delta, 1);
    setYear(d.getFullYear()); setMonth(d.getMonth()); setSelected(null); setDetail('day');
  };

  const dayInflows = selected ? inflows.filter(i => i.date === selected) : [];
  const venueName = (id?: string | null) => venues.find(v => v.id === id)?.name || '';
  const listed = detail === 'month' ? inflows
    : detail === 'all' ? entries
    : detail === 'acc' && selected ? inflows.filter(i => i.date! <= selected)
    : dayInflows;
  // um bloco por contrato, com a soma e as parcelas que a formam
  const groups = (() => {
    const map = new Map<string, { review: PendingReview; title: string; total: number; items: Entry[] }>();
    listed.forEach(i => {
      const g = map.get(i.review.id) || { review: i.review, title: i.title, total: 0, items: [] };
      g.total += i.amount;
      g.items.push(i);
      map.set(i.review.id, g);
    });
    return [...map.values()].sort((a, b) => b.total - a.total);
  })();
  const listedTotal = listed.reduce((a, i) => a + i.amount, 0);
  const monthLabel = new Date(year, month, 1).toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' });
  const shortDate = (d: string | null) => (d ? d.split('-').reverse().join('/') : 'sem data');
  const openDay = (k: string) => { setSelected(k); setDetail('day'); };
  const today = iso(now.getFullYear(), now.getMonth(), now.getDate());

  const cells: Array<number | null> = [...Array(firstWeekday).fill(null), ...Array.from({ length: daysInMonth }, (_, i) => i + 1)];
  while (cells.length < 42) cells.push(null); // sempre 6 semanas

  const kpi = (label: string, value: string, color: string, Icon: React.ElementType, target: 'month' | 'all') => (
    <button type="button" onClick={() => setDetail(target)} title="Ver os contratos deste número" style={{ textAlign: 'left', cursor: 'pointer', outline: detail === target ? `2px solid ${color}` : 'none', outlineOffset: -2,  flex: '1 1 170px', border: '1px solid var(--adm-border)', borderRadius: 12, padding: '10px 14px', background: 'var(--adm-bg-card, #fff)', display: 'flex', flexDirection: 'column', gap: 2 }}>
      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: '0.68rem', fontWeight: 800, textTransform: 'uppercase', color: 'var(--adm-text-muted)' }}><Icon size={13} color={color} /> {label}</span>
      <strong style={{ fontSize: '1.25rem', color }}>{value}</strong>
    </button>
  );

  if (openReview) {
    return (
      <div style={{ height: 'calc(100vh - 64px)', padding: 10, boxSizing: 'border-box' }}>
        <FinanceContractModal key={openReview.id} embedded review={openReview} onClose={() => setOpenReview(null)} onChanged={() => { setOpenReview(null); void load(); }} />
      </div>
    );
  }

  return (
    <div style={{ height: 'calc(100vh - 64px)', padding: '16px 20px', display: 'flex', flexDirection: 'column', gap: 12, width: '100%', boxSizing: 'border-box', overflow: 'hidden' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap', flexShrink: 0 }}>
        <span style={{ width: 40, height: 40, borderRadius: 10, background: 'rgba(2,132,199,0.12)', color: '#0284C7', display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}><CalendarDays size={20} /></span>
        <div style={{ flex: 1, minWidth: 200 }}>
          <div style={{ fontSize: '1.1rem', fontWeight: 800, color: 'var(--adm-text-title)' }}>Calendário financeiro</div>
          <div style={{ fontSize: '0.76rem', color: 'var(--adm-text-muted)' }}>{loading ? 'Carregando...' : 'Entradas previstas dos contratos em aprovação, pelo vencimento de cada parcela.'}</div>
        </div>
        {venues.length > 1 && (
          <Select className="adm-input" value={venueFilter} onChange={e => setVenueFilter(e.target.value)} style={{ width: 220 }}>
            <option value="all">Todas as unidades</option>
            {venues.map(v => <option key={v.id} value={v.id}>{v.name}</option>)}
          </Select>
        )}
        <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
          <button type="button" onClick={() => goMonth(-1)} aria-label="Mês anterior" style={{ width: 32, height: 32, borderRadius: 8, border: '1px solid var(--adm-border)', background: 'transparent', cursor: 'pointer', color: 'var(--adm-text-title)', display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}><ChevronLeft size={16} /></button>
          <MonthYearSwitcher year={year} month={month} onChange={(y, m) => { setYear(y); setMonth(m); setSelected(null); setDetail('day'); }} style={{ minWidth: 150, fontSize: '0.92rem', color: 'var(--adm-text-title)' }} />
          <button type="button" onClick={() => goMonth(1)} aria-label="Próximo mês" style={{ width: 32, height: 32, borderRadius: 8, border: '1px solid var(--adm-border)', background: 'transparent', cursor: 'pointer', color: 'var(--adm-text-title)', display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}><ChevronRight size={16} /></button>
          <button type="button" onClick={() => { setYear(now.getFullYear()); setMonth(now.getMonth()); openDay(today); }} style={{ padding: '6px 12px', borderRadius: 8, border: '1px solid var(--adm-border)', background: 'transparent', cursor: 'pointer', fontSize: '0.76rem', fontWeight: 700, color: 'var(--adm-text-title)' }}>Hoje</button>
        </div>
      </div>

      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', flexShrink: 0 }}>
        {kpi('Em aprovação no mês', money2(totalIn), '#059669', ArrowDownCircle, 'month')}
        {kpi('Parcelas no mês', String(inflows.length), '#0369A1', ListOrdered, 'month')}
        {kpi('Contratos em aprovação', String(reviews.length), '#B45309', FileClock, 'all')}
      </div>

      <div style={{ flex: 1, minHeight: 0, display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) 360px', gap: 14 }}>
        <div style={{ minHeight: 0, display: 'flex', flexDirection: 'column', border: '1px solid var(--adm-border)', borderRadius: 12, overflow: 'hidden', background: 'var(--adm-bg-card, #fff)' }}>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)', background: 'rgba(100,116,139,0.08)', flexShrink: 0 }}>
            {WEEKDAYS.map(w => <div key={w} style={{ padding: '8px 6px', fontSize: '0.68rem', fontWeight: 800, textTransform: 'uppercase', textAlign: 'center', color: 'var(--adm-text-muted)' }}>{w}</div>)}
          </div>
          <div style={{ flex: 1, minHeight: 0, display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)', gridTemplateRows: `repeat(${cells.length / 7}, minmax(0, 1fr))` }}>
            {cells.map((d, idx) => {
              if (d === null) return <div key={idx} style={{ minHeight: 0, overflow: 'hidden', borderTop: '1px solid var(--adm-border)', borderLeft: idx % 7 ? '1px solid var(--adm-border)' : 'none', background: 'rgba(100,116,139,0.04)' }} />;
              const k = iso(year, month, d);
              const e = byDay.get(k)!;
              const isSel = selected === k;
              const has = e.in > 0 || e.acc !== 0;
              return (
                <div key={idx} onClick={() => openDay(k)}
                  style={{ minHeight: 0, overflow: 'hidden', padding: '6px 8px', borderTop: '1px solid var(--adm-border)', borderLeft: idx % 7 ? '1px solid var(--adm-border)' : 'none', cursor: 'pointer', display: 'flex', flexDirection: 'column', gap: 2, background: isSel ? 'rgba(2,132,199,0.10)' : 'transparent', outline: isSel ? '2px solid #0284C7' : 'none', outlineOffset: -2 }}>
                  <span style={{ fontSize: '0.74rem', fontWeight: 800, color: k === today ? '#fff' : 'var(--adm-text-title)', background: k === today ? '#0284C7' : 'transparent', borderRadius: 999, width: 22, height: 22, display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}>{d}</span>
                  {e.in > 0 && <span style={{ fontSize: '0.7rem', fontWeight: 800, color: '#059669' }}>+ {money(e.in)}</span>}
                  {has && <span style={{ marginTop: 'auto', fontSize: '0.62rem', color: 'var(--adm-text-muted)' }}>acum. {money(e.acc)}</span>}
                </div>
              );
            })}
          </div>
        </div>

        {/* Dia selecionado */}
        <div style={{ minHeight: 0, overflowY: 'auto', border: '1px solid var(--adm-border)', borderRadius: 12, padding: 14, background: 'var(--adm-bg-card, #fff)', display: 'flex', flexDirection: 'column', gap: 10 }}>
          {!selected && (detail === 'day' || detail === 'acc') ? (
            <div style={{ fontSize: '0.8rem', color: 'var(--adm-text-muted)' }}>Clique em um dia ou em um dos números para ver os contratos.</div>
          ) : (
            <>
              <div>
                <div style={{ fontSize: '1.05rem', fontWeight: 800, color: 'var(--adm-text-title)' }}>
                  {detail === 'month' ? `Mês de ${monthLabel}`
                    : detail === 'all' ? 'Todos em aprovação'
                    : detail === 'acc' ? `Acumulado até ${shortDate(selected)}`
                    : (() => { const d = new Date(`${selected}T12:00:00`).toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' }); return d.charAt(0).toUpperCase() + d.slice(1); })()}
                </div>
                <div style={{ fontSize: '0.7rem', color: 'var(--adm-text-muted)' }}>{groups.length} contrato(s) · {listed.length} parcela(s)</div>
              </div>
              {(detail === 'day' || detail === 'acc') && selected && (
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                  {([['day', 'Previsto no dia', byDay.get(selected)?.in || 0, '#059669', 'rgba(5,150,105,0.10)'], ['acc', 'Acumulado no mês', byDay.get(selected)?.acc || 0, '#0369A1', 'rgba(2,132,199,0.09)']] as Array<['day' | 'acc', string, number, string, string]>).map(([key, l, v, c, bg]) => (
                    <button key={key} type="button" onClick={() => setDetail(key)} title="Ver os contratos deste número"
                      style={{ background: bg, border: 'none', outline: detail === key ? `2px solid ${c}` : 'none', borderRadius: 10, padding: '8px 10px', display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0, textAlign: 'left', cursor: 'pointer' }}>
                      <span style={{ fontSize: '0.6rem', fontWeight: 800, textTransform: 'uppercase', color: 'var(--adm-text-muted)' }}>{l}</span>
                      <strong style={{ fontSize: '0.8rem', color: c, whiteSpace: 'nowrap' }}>{money2(v)}</strong>
                    </button>
                  ))}
                </div>
              )}
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.7rem', fontWeight: 800, textTransform: 'uppercase', color: '#059669' }}>
                <span>Em aprovação</span><span>{money2(listedTotal)}</span>
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {groups.map(g => (
                  <div key={g.review.id} onClick={() => setOpenReview(g.review)} title="Abrir contrato em aprovação"
                    style={{ border: '1px solid var(--adm-border)', borderRadius: 8, padding: '8px 10px', cursor: 'pointer', display: 'flex', flexDirection: 'column', gap: 4 }}
                    onMouseEnter={e => (e.currentTarget.style.background = 'rgba(2,132,199,0.07)')} onMouseLeave={e => (e.currentTarget.style.background = 'transparent')}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, fontSize: '0.78rem' }}>
                      <span style={{ fontWeight: 700, color: '#0369A1', minWidth: 0 }}>{g.title}</span>
                      <strong style={{ color: '#059669', whiteSpace: 'nowrap' }}>{money2(g.total)}</strong>
                    </div>
                    <div style={{ fontSize: '0.66rem', color: 'var(--adm-text-muted)' }}>
                      {[g.review.contract.contract_code, venueName(g.review.contract.venue_id), g.review.contract.event_date ? `festa ${shortDate(g.review.contract.event_date.slice(0, 10))}` : '', `contrato ${money2(Number(g.review.contract.total_amount || 0))}`].filter(Boolean).join(' · ')}
                    </div>
                    {detail !== 'all' && g.items.map(i => (
                      <div key={i.id} style={{ display: 'flex', justifyContent: 'space-between', gap: 8, fontSize: '0.68rem', color: 'var(--adm-text-muted)' }}>
                        <span>{KIND[i.kind] || i.kind}{i.totalSeq > 1 ? ` ${i.seq}/${i.totalSeq}` : ''} · {shortDate(i.date)}</span>
                        <span>{money2(i.amount)}</span>
                      </div>
                    ))}
                  </div>
                ))}
                {groups.length === 0 && <span style={{ fontSize: '0.76rem', color: 'var(--adm-text-muted)' }}>Nenhuma parcela neste período.</span>}
              </div>
              {undated > 0 && <div style={{ fontSize: '0.7rem', color: 'var(--adm-text-muted)' }}>{undated} parcela(s) sem data no plano não entram no calendário.</div>}
            </>
          )}
        </div>
      </div>
    </div>
  );
};
