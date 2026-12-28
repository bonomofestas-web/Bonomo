import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CalendarDays, ChevronLeft, ChevronRight, ArrowDownCircle, ArrowUpCircle, FileClock, FileText, Plus, Scale, TriangleAlert, X, AlertCircle, CheckCircle2, Handshake, LogIn, Repeat, Flag, CreditCard, CalendarClock } from 'lucide-react';
import { toast } from 'sonner';
import { Select, DateField, Checkbox, MonthYearSwitcher, MultiSelect } from '../../ui';
import { buildVenueAccentMap } from '../../../utils/venueColors';
import { useAdminState } from '../../../context/AdminStateContext';
import { useUnitScope } from '../../../hooks/useUnitScope';
import { financeService, type CalendarMovements } from '../../../services/financeService';
import { expandPlan, toCents, fromCents } from '../../../utils/paymentPlan';
import { FinanceContractModal } from './FinanceContractModal';
import { FinanceReceivablesModal } from './FinanceReceivablesModal';
import { EmbeddedDocViewer } from '../EmbeddedDocViewer';
import { getContractDocuments } from '../../../utils/contractDocuments';
import type { FinContractSummary } from '../../../types/finance';

type PendingReview = Awaited<ReturnType<typeof financeService.getPendingReviews>>[number];
/** Camada do lancamento: o que ja aconteceu, o previsto de contrato aprovado e o previsto de contrato em aprovacao. */
type Layer = 'real' | 'approved' | 'pending';
type Flow = 'in' | 'out';
interface Entry {
  id: string; flow: Flow; layer: Layer; date: string | null; amount: number; title: string; detail: string;
  /** Parcela vencida ainda não conferida (paga ou não). */
  check?: boolean;
  venueId: string | null; contractId?: string | null; review?: PendingReview; payableId?: string;
  /** sinal | entrada | parcela | saldo | cartao | pos_evento (so nas entradas de contrato) */
  kind?: string | null;
}
type Scope = 'all' | 'approved' | 'pending';
type Detail = 'day' | 'month' | 'in-check' | 'check-all' | 'in-prev' | 'in-late' | 'late-all' | 'in-real' | 'out-prev' | 'out-real' | 'all' | 'flag';

const WEEKDAYS = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
const money = (v: number) => new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 }).format(v || 0);
const money2 = (v: number) => new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(v || 0);
const iso = (y: number, m: number, d: number) => `${y}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
const shortDate = (d: string | null) => (d ? d.split('-').reverse().join('/') : 'sem data');
const sum = (l: Entry[]) => fromCents(l.reduce((a, e) => a + toCents(e.amount), 0));
const KIND: Record<string, string> = { sinal: 'Sinal', entrada: 'Entrada', parcela: 'Parcela', saldo: 'Saldo final', cartao: 'Cartão', pos_evento: 'Pós-evento' };
/** Um simbolo por tipo de pagamento, igual no dia, na lista e na legenda. */
const KIND_ICON: Record<string, React.ElementType> = { sinal: Handshake, entrada: LogIn, parcela: Repeat, saldo: Flag, cartao: CreditCard, pos_evento: CalendarClock };
const KindIcon: React.FC<{ kind?: string | null; size?: number }> = ({ kind, size = 11 }) => {
  const Icon = kind ? KIND_ICON[kind] : undefined;
  return Icon ? <Icon size={size} aria-label={KIND[kind!]} style={{ flexShrink: 0 }} /> : null;
};

const GREEN = '#059669';
const RED = '#DC2626';
const AMBER = '#B45309';
const BLUE = 'var(--brand, #0284C7)';
/** Lancamentos sem unidade (saidas gerais). */
const GENERAL = 'geral';
const GENERAL_COLOR = '#64748B';
/** Linhas de unidade que cabem em um dia; o resto vira "+N unidades". */
const DAY_UNIT_LINES = 3;
const LATE = '#EA580C';
const CHECK = '#7C3AED';

/** Um visual por camada, igual no calendario, na legenda e no painel: realizado e cheio; previsto e contornado. */
const chip = (flow: Flow, layer: Layer, late = false, check = false): React.CSSProperties => {
  const c = check ? CHECK : late ? LATE : flow === 'out' ? RED : layer === 'pending' ? AMBER : GREEN;
  if (layer === 'real') return { background: c, color: '#fff', border: `1px solid ${c}` };
  return { background: `${c}14`, color: c, border: `1px ${layer === 'pending' ? 'dashed' : 'solid'} ${c}66` };
};
interface Section { flow: Flow; layer: Layer; late?: boolean; check?: boolean; label: string; legend: string }
const SECTIONS: Section[] = [
  { flow: 'in', layer: 'real', label: 'Entraram', legend: 'Entrou (recebido)' },
  { flow: 'in', layer: 'approved', late: true, label: 'Deveriam ter entrado', legend: 'Deveria ter entrado (vencido)' },
  { flow: 'in', layer: 'approved', check: true, label: 'A conferir · vencidas sem confirmação', legend: 'A conferir (pode já estar paga)' },
  { flow: 'in', layer: 'approved', label: 'Vão entrar · contratos aprovados', legend: 'Vai entrar · aprovado' },
  { flow: 'in', layer: 'pending', label: 'Vão entrar · em aprovação', legend: 'Vai entrar · em aprovação' },
  { flow: 'out', layer: 'real', label: 'Saídas realizadas', legend: 'Pago' },
  { flow: 'out', layer: 'approved', label: 'Saídas previstas', legend: 'A pagar' },
];

const box: React.CSSProperties = { border: '1px solid var(--adm-border)', borderRadius: 14, background: 'var(--adm-bg-card, #fff)' };
const navBtn: React.CSSProperties = { width: 32, height: 32, borderRadius: 8, border: '1px solid var(--adm-border)', background: 'transparent', cursor: 'pointer', color: 'var(--adm-text-title)', display: 'inline-flex', alignItems: 'center', justifyContent: 'center' };
const smallBtn: React.CSSProperties = { padding: '3px 8px', borderRadius: 6, border: '1px solid var(--adm-border)', background: 'transparent', cursor: 'pointer', fontSize: '0.66rem', fontWeight: 700, color: 'var(--adm-text-title)' };

/** Lancamento de saida (conta a pagar), ja paga ou a vencer. */
const PayableForm: React.FC<{ defaultDate: string; defaultVenue: string; onClose: () => void; onSaved: () => void }> = ({ defaultDate, defaultVenue, onClose, onSaved }) => {
  const { currentUser } = useAdminState();
  const { unitVenues: venues } = useUnitScope();
  const [description, setDescription] = useState('');
  const [supplier, setSupplier] = useState('');
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState(defaultDate);
  const [venueId, setVenueId] = useState(defaultVenue === 'all' ? '' : defaultVenue);
  const [paid, setPaid] = useState(false);
  const [saving, setSaving] = useState(false);
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    const r = await financeService.createPayable({
      masterId: currentUser?.masterId || currentUser?.id || '', venueId: venueId || null, description, supplier,
      amount: fromCents(toCents(amount)), dueDate: date, paidOn: paid ? date : null, by: { id: currentUser?.id, name: currentUser?.name },
    });
    setSaving(false);
    if (!r.success) { toast.error(r.message || 'Não foi possível lançar a saída.'); return; }
    toast.success(paid ? 'Saída registrada como paga.' : 'Saída prevista lançada.');
    onSaved();
  };
  const label: React.CSSProperties = { display: 'flex', flexDirection: 'column', gap: 4, fontSize: '0.72rem', fontWeight: 700, color: 'var(--adm-text-muted)' };
  return (
    <div style={{ position: 'fixed', inset: 0, background: 'rgba(15,23,42,0.45)', zIndex: 1000, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }} onClick={onClose}>
      <form onSubmit={save} onClick={e => e.stopPropagation()} style={{ ...box, width: 420, maxWidth: '100%', padding: 18, display: 'flex', flexDirection: 'column', gap: 12 }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <strong style={{ fontSize: '1rem', color: 'var(--adm-text-title)' }}>Nova saída</strong>
          <button type="button" onClick={onClose} aria-label="Fechar" style={navBtn}><X size={15} /></button>
        </div>
        <label style={label}>Descrição<input className="adm-input" autoFocus value={description} onChange={e => setDescription(e.target.value)} placeholder="Ex.: Buffet da festa de sábado" /></label>
        <label style={label}>Fornecedor (opcional)<input className="adm-input" value={supplier} onChange={e => setSupplier(e.target.value)} /></label>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
          <label style={label}>Valor (R$)<input className="adm-input" inputMode="decimal" value={amount} onChange={e => setAmount(e.target.value.replace(/[^\d.,]/g, ''))} placeholder="0,00" /></label>
          <label style={label}>{paid ? 'Data do pagamento' : 'Vencimento'}<DateField className="adm-input" required value={date} onChange={e => setDate(e.target.value)} /></label>
        </div>
        <label style={label}>Negócio
          <Select className="adm-input" value={venueId} onChange={e => setVenueId(e.target.value)}>
            <option value="">Geral (todos os negócios)</option>
            {venues.map(v => <option key={v.id} value={v.id}>{v.name}</option>)}
          </Select>
        </label>
        <Checkbox checked={paid} onChange={e => setPaid(e.target.checked)} label="Já foi paga" />
        <button type="submit" disabled={saving} style={{ padding: '10px 14px', borderRadius: 10, border: 'none', background: BLUE, color: 'var(--brand-on, #fff)', fontWeight: 800, cursor: 'pointer', opacity: saving ? 0.6 : 1 }}>{saving ? 'Salvando...' : 'Lançar saída'}</button>
      </form>
    </div>
  );
};

/** Previa do contrato e dos aditivos sem sair do calendario. */
const ContractPreview: React.FC<{ review: PendingReview; onClose: () => void; onAdjust: () => void }> = ({ review, onClose, onAdjust }) => {
  const c = review.contract;
  const docs = useMemo(() => getContractDocuments({ contractFileUrl: c.contract_file_url, paymentFileUrl: c.payment_file_url, attachments: c.attachments || [] } as any), [c]);
  const total = Number(c.total_amount || 0);
  const planned = review.plan ? fromCents(expandPlan(review.plan, { eventDate: c.event_date, totalAmount: total }).reduce((a, p) => a + toCents(p.amount), 0)) : 0;
  return (
    <div style={{ position: 'fixed', inset: 0, background: 'rgba(15,23,42,0.45)', zIndex: 1000, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }} onClick={onClose}>
      <div role="dialog" aria-label="Prévia do contrato" onClick={e => e.stopPropagation()} style={{ ...box, width: 940, maxWidth: '100%', height: '100%', display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '10px 14px', borderBottom: '1px solid var(--adm-border)', flexShrink: 0 }}>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontSize: '0.92rem', fontWeight: 800, color: 'var(--adm-text-title)' }}>{c.contract_title || c.contract_code}</div>
            <div style={{ fontSize: '0.7rem', color: 'var(--adm-text-muted)' }}>{c.contract_code} · contrato {money2(total)} · parcelas {money2(planned)}{toCents(planned) !== toCents(total) && ` · diferença ${money2(fromCents(toCents(planned) - toCents(total)))}`}</div>
          </div>
          <button type="button" onClick={onAdjust} style={{ ...smallBtn, padding: '6px 12px', fontSize: '0.74rem', color: BLUE }}>Ajustar plano</button>
          <button type="button" onClick={onClose} aria-label="Fechar" style={navBtn}><X size={15} /></button>
        </div>
        {review.plan?.review && <div style={{ padding: '8px 14px', fontSize: '0.74rem', color: AMBER, background: `${AMBER}14`, flexShrink: 0 }}><strong>Revisar:</strong> {review.plan.review}</div>}
        <div style={{ flex: 1, minHeight: 0 }}><EmbeddedDocViewer docs={docs} /></div>
      </div>
    </div>
  );
};

/**
 * Calendario do financeiro: entradas e saidas, separando o realizado (dinheiro que se moveu) do previsto
 * (parcelas de contratos aprovados, parcelas de contratos em aprovacao e contas a pagar).
 */
export const FinanceCalendarView: React.FC = () => {
  const { currentUser } = useAdminState();
  const { unitVenues: venues } = useUnitScope();
  const masterId = currentUser?.masterId || currentUser?.id || '';
  const now = new Date();
  const today = iso(now.getFullYear(), now.getMonth(), now.getDate());
  const [year, setYear] = useState(now.getFullYear());
  const [month, setMonth] = useState(now.getMonth());
  // unidades marcadas no filtro; lista vazia = todas
  const [venueFilter, setVenueFilter] = useState<string[]>([]);
  const accents = useMemo(() => buildVenueAccentMap(venues), [venues]);
  const shownVenues = venueFilter.length ? venues.filter(v => venueFilter.includes(v.id)) : venues;
  // com mais de uma unidade na tela, os valores sao separados e coloridos por unidade
  const split = shownVenues.length > 1;
  const [scope, setScope] = useState<Scope>('all');
  const [reviews, setReviews] = useState<PendingReview[]>([]);
  const [moves, setMoves] = useState<CalendarMovements>({ receivables: [], payables: [], transactions: [] });
  const [overdue, setOverdue] = useState<CalendarMovements['receivables']>([]);
  const [loading, setLoading] = useState(true);
  const [openReview, setOpenReview] = useState<PendingReview | null>(null);
  const [openSummary, setOpenSummary] = useState<FinContractSummary | null>(null);
  const [creating, setCreating] = useState(false);
  const [preview, setPreview] = useState<PendingReview | null>(null);
  const [selected, setSelected] = useState<string | null>(today);
  // Numero clicado fora do calendario: mostra de quais lancamentos ele vem
  const [detail, setDetail] = useState<Detail>('day');
  const request = useRef(0);

  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const firstWeekday = new Date(year, month, 1).getDay();

  const load = useCallback(async () => {
    const ticket = ++request.current;
    setLoading(true);
    const venueIds = venueFilter.length ? venueFilter : venues.map(v => v.id);
    try {
      await financeService.generateFixedPayables(masterId);
      const [pending, movements, late] = await Promise.all([
        venueIds.length ? financeService.getPendingReviews(masterId, venueIds) : Promise.resolve([]),
        financeService.getCalendarMovements(masterId, iso(year, month, 1), iso(year, month, daysInMonth), venueIds, venueFilter.length === 0),
        financeService.getOverdueReceivables(masterId, today, venueIds),
      ]);
      if (ticket !== request.current) return;
      setReviews(pending);
      setMoves(movements);
      setOverdue(late);
    } catch (e) {
      if (ticket !== request.current) return;
      console.warn('[FinanceCalendarView]', e);
      toast.error('Não foi possível carregar o calendário.');
    }
    setLoading(false);
  }, [masterId, venueFilter, venues, year, month, daysInMonth, today]);
  useEffect(() => { void load(); }, [load]);

  const entries = useMemo<Entry[]>(() => [
    ...reviews.flatMap(review => {
      if (!review.plan) return [];
      const c = review.contract;
      return expandPlan(review.plan, { eventDate: c.event_date, totalAmount: Number(c.total_amount || 0) }).map((p, i): Entry => ({
        id: `${review.id}:${i}`, flow: 'in', layer: 'pending', date: p.dueDate ? p.dueDate.slice(0, 10) : null, amount: p.amount,
        title: c.contract_title || c.contract_code || 'Contrato', detail: `${KIND[p.kind] || p.kind}${p.totalSeq > 1 ? ` ${p.seq}/${p.totalSeq}` : ''}`,
        venueId: c.venue_id, contractId: c.id, review, kind: p.kind,
      }));
    }),
    // parcelas do mes mais as vencidas de outros meses (sem repetir)
    ...[...new Map([...overdue, ...moves.receivables].map(r => [r.id, r])).values()].map((r): Entry => ({
      kind: r.kind, id: r.id, flow: 'in', layer: 'approved', date: r.date, amount: r.amount, title: r.title,
      detail: `${KIND[r.kind] || r.kind}${r.totalSeq > 1 ? ` ${r.seq}/${r.totalSeq}` : ''}`, venueId: r.venueId, contractId: r.contractId, check: r.check,
    })),
    ...moves.payables.map((p): Entry => ({
      id: p.id, flow: 'out', layer: 'approved', date: p.date, amount: p.amount, title: p.description, detail: p.supplier || 'Conta a pagar', venueId: p.venueId, payableId: p.id,
    })),
    ...moves.transactions.map((t): Entry => ({
      id: t.id, flow: t.direction, layer: 'real', date: t.date, amount: t.amount, title: t.description,
      detail: t.direction === 'in' ? (t.kind ? `${KIND[t.kind] || t.kind} recebido` : 'Recebido') : 'Pago', venueId: t.venueId, contractId: t.contractId, kind: t.kind,
    })),
  ], [reviews, moves, overdue]);

  // o filtro de aprovacao vale para as entradas; as saidas aparecem sempre
  const visible = useMemo(() => entries.filter(e => e.flow === 'out' || scope === 'all'
    || (scope === 'pending' ? e.layer === 'pending' : e.layer !== 'pending')), [entries, scope]);
  const prefix = iso(year, month, 1).slice(0, 7);
  const inMonth = useMemo(() => visible.filter(e => e.date?.startsWith(prefix)), [visible, prefix]);
  const undated = visible.filter(e => !e.date).length;

  // vencida = entrada prevista cujo dia ja passou e nao teve baixa
  const isLate = (e: Entry) => e.flow === 'in' && e.layer !== 'real' && !e.check && Boolean(e.date) && e.date! < today;
  const inSection = (e: Entry, s: Section) => e.flow === s.flow && (s.check ? Boolean(e.check) : !e.check && (s.late ? isLate(e) : e.layer === s.layer && !isLate(e)));
  const pick = (flow: Flow, real: boolean) => inMonth.filter(e => e.flow === flow && (e.layer === 'real') === real);
  const inReal = sum(pick('in', true));
  const inPrev = sum(pick('in', false));
  const lateMonth = inMonth.filter(isLate);
  const lateAll = visible.filter(isLate);
  const inLate = sum(lateMonth);
  const inAhead = sum(pick('in', false).filter(e => !isLate(e) && !e.check));
  const checkMonth = inMonth.filter(e => e.check);
  const checkAll = visible.filter(e => e.check);
  const outReal = sum(pick('out', true));
  const outPrev = sum(pick('out', false));
  const inApproved = sum(inMonth.filter(e => e.flow === 'in' && e.layer === 'approved' && !isLate(e) && !e.check));
  const inPending = sum(inMonth.filter(e => e.flow === 'in' && e.layer === 'pending' && !isLate(e)));

  const byDay = useMemo(() => {
    const map = new Map<string, Entry[]>();
    inMonth.forEach(e => map.set(e.date!, [...(map.get(e.date!) || []), e]));
    return map;
  }, [inMonth]);

  const clearSelection = () => { setSelected(null); setDetail('day'); };
  const goMonth = (delta: number) => {
    const d = new Date(year, month + delta, 1);
    setYear(d.getFullYear()); setMonth(d.getMonth()); clearSelection();
  };
  const openDay = (k: string) => { setSelected(k); setDetail('day'); };

  const flagged = reviews.filter(r => r.plan?.review).length;
  const listed = detail === 'flag' ? visible.filter(e => e.review?.plan?.review)
    : detail === 'day' ? (selected ? inMonth.filter(e => e.date === selected) : [])
    : detail === 'month' ? inMonth
    : detail === 'in-late' ? lateMonth
    : detail === 'late-all' ? lateAll
    : detail === 'in-check' ? checkMonth
    : detail === 'check-all' ? checkAll
    : detail === 'in-prev' ? pick('in', false).filter(e => !isLate(e) && !e.check)
    : detail === 'all' ? visible.filter(e => e.layer === 'pending')
    : pick(detail.startsWith('in') ? 'in' : 'out', detail.endsWith('real'));
  // dentro de cada camada, um bloco por contrato (ou por conta), com a soma e o que a forma
  const sectionsOf = (list: Entry[]) => SECTIONS.map(s => {
    const items = list.filter(e => inSection(e, s));
    const map = new Map<string, Entry[]>();
    items.forEach(e => { const k = e.contractId || e.id; map.set(k, [...(map.get(k) || []), e]); });
    return { ...s, total: sum(items), groups: [...map.values()].sort((a, b) => sum(b) - sum(a)) };
  }).filter(s => s.groups.length > 0);

  const venueName = (id?: string | null) => (id && id !== GENERAL ? venues.find(v => v.id === id)?.name || '' : 'Geral');
  const venueColor = (id?: string | null) => (id && accents.get(id)?.color) || GENERAL_COLOR;
  /** Separa lancamentos por unidade, na ordem do filtro, com "Geral" por ultimo. */
  const byVenue = (items: Entry[]) => [...shownVenues.map(v => v.id), GENERAL]
    .map(id => ({ id, items: items.filter(e => (e.venueId || GENERAL) === id) }))
    .filter(g => g.items.length > 0);
  const monthLabel = new Date(year, month, 1).toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' });
  const heading = detail === 'month' ? `Mês de ${monthLabel}`
    : detail === 'all' ? 'Todos os contratos em aprovação'
    : detail === 'flag' ? 'Contratos para revisar'
    : detail === 'in-prev' ? 'Vão entrar no mês'
    : detail === 'in-late' ? 'Deveriam ter entrado no mês'
    : detail === 'late-all' ? 'Vencido em todos os meses'
    : detail === 'in-check' ? 'A conferir no mês'
    : detail === 'check-all' ? 'A conferir em todos os meses'
    : detail === 'in-real' ? 'Entraram no mês'
    : detail === 'out-prev' ? 'Saídas previstas no mês'
    : detail === 'out-real' ? 'Saídas realizadas no mês'
    : selected ? (() => { const d = new Date(`${selected}T12:00:00`).toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' }); return d.charAt(0).toUpperCase() + d.slice(1); })()
    : '';

  const openEntry = async (e: Entry) => {
    if (e.review) { setOpenReview(e.review); return; }
    if (!e.contractId) return;
    const found = (await financeService.getContractSummaries(masterId)).find(s => s.contractId === e.contractId);
    if (found) setOpenSummary(found); else toast.error('Contrato não encontrado no financeiro.');
  };
  const by = { id: currentUser?.id, name: currentUser?.name };
  const payNow = async (payableId: string) => {
    const r = await financeService.payPayable({ masterId, payableId, date: today, by });
    if (!r.success) toast.error(r.message || 'Não foi possível registrar o pagamento.'); else { toast.success('Pagamento registrado hoje.'); void load(); }
  };
  const cancel = async (payableId: string) => {
    if (!window.confirm('Cancelar esta saída?')) return;
    const r = await financeService.cancelPayable({ masterId, payableId, by });
    if (!r.success) toast.error(r.message || 'Não foi possível cancelar.'); else void load();
  };

  const cells: Array<number | null> = [...Array(firstWeekday).fill(null), ...Array.from({ length: daysInMonth }, (_, i) => i + 1)];
  while (cells.length < 42) cells.push(null); // sempre 6 semanas

  const renderSection = (s: ReturnType<typeof sectionsOf>[number]) => (
              <div key={s.label} style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                <div style={{ ...chip(s.flow, s.layer, s.late, s.check), display: 'flex', justifyContent: 'space-between', gap: 8, borderRadius: 8, padding: '5px 10px', fontSize: '0.66rem', fontWeight: 800, textTransform: 'uppercase' }}>
                  <span>{s.label}</span><span>{money2(s.total)}</span>
                </div>
                {s.groups.map(g => {
                  const first = g[0];
                  const c = first.review?.contract;
                  const clickable = Boolean(first.review || first.contractId);
                  const info = c
                    ? [c.contract_code, venueName(c.venue_id), c.event_date ? `festa ${shortDate(c.event_date.slice(0, 10))}` : '', `contrato ${money2(Number(c.total_amount || 0))}`]
                    : [venueName(first.venueId)];
                  return (
                    <div key={first.id} onClick={clickable ? () => void openEntry(first) : undefined} title={clickable ? 'Abrir contrato' : undefined}
                      style={{ border: '1px solid var(--adm-border)', borderRadius: 8, padding: '7px 10px', cursor: clickable ? 'pointer' : 'default', display: 'flex', flexDirection: 'column', gap: 3 }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, fontSize: '0.76rem' }}>
                        <span style={{ fontWeight: 700, color: clickable ? BLUE : 'var(--adm-text-title)', minWidth: 0 }}>{first.title}</span>
                        <strong style={{ whiteSpace: 'nowrap', color: 'var(--adm-text-title)' }}>{money2(sum(g))}</strong>
                      </div>
                      <div style={{ fontSize: '0.64rem', color: 'var(--adm-text-muted)' }}>{info.filter(Boolean).join(' · ')}</div>
                      {first.review?.plan?.review && (
                        <div style={{ display: 'flex', gap: 6, fontSize: '0.66rem', color: AMBER, background: `${AMBER}14`, borderRadius: 6, padding: '4px 7px' }}>
                          <TriangleAlert size={12} style={{ flexShrink: 0, marginTop: 1 }} /><span>{first.review.plan.review}</span>
                        </div>
                      )}
                      {detail !== 'all' && detail !== 'flag' && g.map(i => (
                        <div key={i.id} style={{ display: 'flex', justifyContent: 'space-between', gap: 8, fontSize: '0.66rem', color: 'var(--adm-text-muted)' }}>
                          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}><KindIcon kind={i.kind} />{i.detail} · {shortDate(i.date)}{i.layer === 'pending' && isLate(i) && ' · em aprovação'}{i.flow === 'out' && i.layer !== 'real' && i.date && i.date < today && <strong style={{ color: RED }}> · vencida</strong>}</span>
                          <span>{money2(i.amount)}</span>
                        </div>
                      ))}
                      {first.review && (
                        <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                          <button type="button" style={{ ...smallBtn, display: 'inline-flex', alignItems: 'center', gap: 5 }} onClick={ev => { ev.stopPropagation(); setPreview(first.review!); }}><FileText size={11} /> Ver contrato</button>
                        </div>
                      )}
                      {first.payableId && (
                        <div style={{ display: 'flex', gap: 6, justifyContent: 'flex-end' }}>
                          <button type="button" style={smallBtn} onClick={() => void cancel(first.payableId!)}>Cancelar</button>
                          <button type="button" style={{ ...smallBtn, color: GREEN }} onClick={() => void payNow(first.payableId!)}>Marcar como paga</button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
  );

  const kpi = (key: Detail, label: string, value: number, color: string, Icon: React.ElementType, note: string, solid: boolean) => (
    <button key={key} type="button" onClick={() => setDetail(key)} title="Ver o que forma este número"
      style={{ ...box, flex: '1 1 180px', textAlign: 'left', cursor: 'pointer', padding: '10px 14px', display: 'flex', flexDirection: 'column', gap: 2, borderLeft: `4px ${solid ? 'solid' : 'dashed'} ${color}`, outline: detail === key ? `2px solid ${color}` : 'none', outlineOffset: -2 }}>
      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: '0.66rem', fontWeight: 800, textTransform: 'uppercase', color: 'var(--adm-text-muted)' }}><Icon size={13} color={color} /> {label}</span>
      <strong style={{ fontSize: '1.2rem', color }}>{money2(value)}</strong>
      <span style={{ fontSize: '0.64rem', color: 'var(--adm-text-muted)' }}>{note}</span>
    </button>
  );

  if (openReview || openSummary) {
    const close = () => { setOpenReview(null); setOpenSummary(null); };
    const changed = () => { close(); void load(); };
    return (
      <div style={{ height: 'calc(100vh - 64px)', padding: 10, boxSizing: 'border-box' }}>
        {openReview
          ? <FinanceContractModal key={openReview.id} embedded review={openReview} onClose={close} onChanged={changed} />
          : <FinanceReceivablesModal key={openSummary!.contractId} embedded summary={openSummary!} onClose={changed} onChanged={changed} />}
      </div>
    );
  }

  return (
    <div style={{ height: 'calc(100vh - 64px)', padding: '14px 20px', display: 'flex', flexDirection: 'column', gap: 10, width: '100%', boxSizing: 'border-box', overflow: 'hidden' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap', flexShrink: 0 }}>
        <span style={{ width: 40, height: 40, borderRadius: 10, background: 'rgba(var(--brand-rgb, 2, 132, 199),0.12)', color: BLUE, display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}><CalendarDays size={20} /></span>
        <div style={{ flex: 1, minWidth: 200 }}>
          <div style={{ fontSize: '1.1rem', fontWeight: 800, color: 'var(--adm-text-title)' }}>Calendário financeiro</div>
          <div style={{ fontSize: '0.76rem', color: 'var(--adm-text-muted)' }}>{loading ? 'Carregando...' : 'Entradas e saídas, com o realizado separado do previsto.'}</div>
        </div>
        <div role="group" aria-label="Situação dos contratos" style={{ display: 'inline-flex', padding: 3, gap: 2, borderRadius: 10, border: '1px solid var(--adm-border)', background: 'var(--adm-bg-card, #fff)' }}>
          {([['all', 'Tudo'], ['approved', 'Aprovados'], ['pending', 'Em aprovação']] as Array<[Scope, string]>).map(([k, l]) => (
            <button key={k} type="button" aria-pressed={scope === k} onClick={() => setScope(k)}
              style={{ padding: '6px 14px', borderRadius: 8, border: 'none', cursor: 'pointer', fontSize: '0.76rem', fontWeight: 800, background: scope === k ? (k === 'pending' ? AMBER : k === 'approved' ? GREEN : BLUE) : 'transparent', color: scope === k ? '#fff' : 'var(--adm-text-muted)' }}>{l}</button>
          ))}
        </div>
        {venues.length > 1 && (
          <div style={{ width: 250 }}>
            <MultiSelect label="Negócios" value={venueFilter} onChange={v => { setVenueFilter(v); clearSelection(); }}
              options={venues.map(v => ({ id: v.id, label: v.name, color: venueColor(v.id) }))} />
          </div>
        )}
        <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
          <button type="button" onClick={() => goMonth(-1)} aria-label="Mês anterior" style={navBtn}><ChevronLeft size={16} /></button>
          <MonthYearSwitcher year={year} month={month} onChange={(y, m) => { setYear(y); setMonth(m); clearSelection(); }} style={{ minWidth: 150, fontSize: '0.92rem', color: 'var(--adm-text-title)' }} />
          <button type="button" onClick={() => goMonth(1)} aria-label="Próximo mês" style={navBtn}><ChevronRight size={16} /></button>
          <button type="button" onClick={() => { setYear(now.getFullYear()); setMonth(now.getMonth()); openDay(today); }} style={{ ...smallBtn, padding: '6px 12px', fontSize: '0.76rem' }}>Hoje</button>
        </div>
        <button type="button" onClick={() => setCreating(true)} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '8px 14px', borderRadius: 10, border: 'none', background: RED, color: '#fff', fontWeight: 800, fontSize: '0.76rem', cursor: 'pointer' }}><Plus size={14} /> Nova saída</button>
      </div>

      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', flexShrink: 0 }}>
        {kpi('in-real', 'Entrou no mês', inReal, GREEN, ArrowDownCircle, 'Baixas registradas', true)}
        {kpi('in-late', 'Deveria ter entrado', inLate, LATE, AlertCircle, 'Vencido no mês, sem baixa', false)}
        {kpi('in-check', 'A conferir no mês', sum(checkMonth), CHECK, FileClock, 'Venceu: falta marcar se foi paga', false)}
        {kpi('in-prev', 'Vai entrar no mês', inAhead, scope === 'pending' ? AMBER : GREEN, ArrowDownCircle, `Aprovado ${money(inApproved)} · em aprovação ${money(inPending)}`, false)}
        {kpi('out-real', 'Pago no mês', outReal, RED, ArrowUpCircle, 'Saídas realizadas', true)}
        {kpi('out-prev', 'A pagar (previsto)', outPrev, RED, ArrowUpCircle, 'Saídas em aberto', false)}
        {kpi('month', 'Saldo previsto do mês', inReal + inPrev - outReal - outPrev, BLUE, Scale, 'Entradas menos saídas', true)}
      </div>

      <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap', alignItems: 'center', flexShrink: 0 }}>
        {SECTIONS.map(s => (
          <span key={s.label} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: '0.68rem', color: 'var(--adm-text-muted)' }}>
            <span style={{ ...chip(s.flow, s.layer, s.late, s.check), width: 14, height: 10, borderRadius: 3, display: 'inline-block' }} />{s.legend}
          </span>
        ))}
        <span style={{ width: 1, height: 14, background: 'var(--adm-border)' }} />
        {split && shownVenues.map(v => (
          <span key={v.id} style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: '0.68rem', fontWeight: 800, color: venueColor(v.id) }}>
            <span style={{ width: 9, height: 9, borderRadius: 5, background: venueColor(v.id) }} />{v.name}
          </span>
        ))}
        {split && <span style={{ width: 1, height: 14, background: 'var(--adm-border)' }} />}
        {Object.keys(KIND_ICON).map(k => (
          <span key={k} style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: '0.68rem', fontWeight: 700, color: 'var(--adm-text-title)' }}>
            <KindIcon kind={k} size={12} />{KIND[k]}
          </span>
        ))}
        <button type="button" onClick={() => setDetail('late-all')} style={{ ...smallBtn, marginLeft: 'auto', display: 'inline-flex', alignItems: 'center', gap: 6, color: LATE, borderColor: `${LATE}66` }}><AlertCircle size={12} /> Vencido no total: {money(sum(lateAll))}</button>
        {checkAll.length > 0 && <button type="button" onClick={() => setDetail('check-all')} style={{ ...smallBtn, display: 'inline-flex', alignItems: 'center', gap: 6, color: CHECK, borderColor: `${CHECK}66` }}><FileClock size={12} /> A conferir no total: {money(sum(checkAll))}</button>}
        {flagged > 0 && <button type="button" onClick={() => setDetail('flag')} style={{ ...smallBtn, display: 'inline-flex', alignItems: 'center', gap: 6, color: AMBER, borderColor: `${AMBER}66` }}><TriangleAlert size={12} /> {flagged} para revisar</button>}
        <button type="button" onClick={() => setDetail('all')} style={{ ...smallBtn, display: 'inline-flex', alignItems: 'center', gap: 6 }}><FileClock size={12} color={AMBER} /> {reviews.length} contratos em aprovação</button>
      </div>

      <div style={{ flex: 1, minHeight: 0, display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) 360px', gap: 14 }}>
        <div style={{ ...box, minHeight: 0, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)', background: 'rgba(100,116,139,0.08)', flexShrink: 0 }}>
            {WEEKDAYS.map(w => <div key={w} style={{ padding: '8px 6px', fontSize: '0.68rem', fontWeight: 800, textTransform: 'uppercase', textAlign: 'center', color: 'var(--adm-text-muted)' }}>{w}</div>)}
          </div>
          <div style={{ flex: 1, minHeight: 0, display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)', gridTemplateRows: `repeat(${cells.length / 7}, minmax(0, 1fr))` }}>
            {cells.map((d, idx) => {
              const edge: React.CSSProperties = { minHeight: 0, overflow: 'hidden', borderTop: '1px solid var(--adm-border)', borderLeft: idx % 7 ? '1px solid var(--adm-border)' : 'none' };
              if (d === null) return <div key={idx} style={{ ...edge, background: 'rgba(100,116,139,0.04)' }} />;
              const k = iso(year, month, d);
              const list = byDay.get(k) || [];
              const isSel = selected === k;
              return (
                <div key={idx} onClick={() => openDay(k)}
                  style={{ ...edge, padding: '4px 6px', cursor: 'pointer', display: 'flex', flexDirection: 'column', gap: 2, background: k === today ? 'rgba(var(--brand-rgb, 2, 132, 199), 0.15)' : isSel ? 'rgba(var(--brand-rgb, 2, 132, 199),0.10)' : 'transparent', outline: isSel ? `2px solid ${BLUE}` : 'none', outlineOffset: -2, ...(k === today ? { boxShadow: `inset 0 0 0 3px ${BLUE}` } : {}) }}>
                  <span style={{ display: 'flex', alignItems: 'center', gap: 5, flexShrink: 0 }}>
                    <span style={{ fontSize: '0.72rem', fontWeight: 900, color: k === today ? '#fff' : 'var(--adm-text-title)', background: k === today ? BLUE : 'transparent', borderRadius: 999, width: 20, height: 20, display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}>{d}</span>
                    {k === today && <span style={{ fontSize: '0.6rem', fontWeight: 900, letterSpacing: '0.06em', textTransform: 'uppercase', color: '#fff', background: BLUE, borderRadius: 4, padding: '1px 6px' }}>Hoje</span>}
                  </span>
                  {split ? (() => {
                    const units = byVenue(list);
                    return (
                      <>
                        {units.slice(0, DAY_UNIT_LINES).map(u => {
                          const color = venueColor(u.id);
                          const ins = u.items.filter(e => e.flow === 'in');
                          const outs = u.items.filter(e => e.flow === 'out');
                          const onlyPending = u.items.every(e => e.layer === 'pending');
                          const tip = sectionsOf(u.items).map(x => `${x.label}: ${money2(x.total)}`).join(' | ');
                          return (
                            <span key={u.id} title={`${venueName(u.id)} | ${tip}`} style={{ display: 'flex', alignItems: 'center', gap: 3, flexShrink: 0, fontSize: '0.64rem', fontWeight: 800, color, background: `${color}14`, borderLeft: `3px ${onlyPending ? 'dashed' : 'solid'} ${color}`, borderRadius: 4, padding: '0 4px', whiteSpace: 'nowrap', overflow: 'hidden' }}>
                              {ins.length > 0 && <span>+ {money(sum(ins))}</span>}
                              {outs.length > 0 && <span style={{ color: RED }}>− {money(sum(outs))}</span>}
                              <span style={{ marginLeft: 'auto', display: 'inline-flex', gap: 2 }}>
                                {ins.some(isLate) && <AlertCircle size={10} color={LATE} />}
                                {ins.length > 0 && ins.every(e => e.layer === 'real') && <CheckCircle2 size={10} color={GREEN} />}
                                {Object.keys(KIND_ICON).filter(x => ins.some(e => e.kind === x)).map(x => <KindIcon key={x} kind={x} size={10} />)}
                              </span>
                            </span>
                          );
                        })}
                        {units.length > DAY_UNIT_LINES && <span style={{ fontSize: '0.62rem', fontWeight: 800, flexShrink: 0, color: 'var(--adm-text-muted)' }}>+{units.length - DAY_UNIT_LINES} {units.length - DAY_UNIT_LINES === 1 ? 'negócio' : 'negócios'}</span>}
                      </>
                    );
                  })() : SECTIONS.map(s => {
                    const l = list.filter(e => inSection(e, s));
                    return l.length === 0 ? null : (
                      <span key={s.label} title={`${s.label}: ${money2(sum(l))}`} style={{ ...chip(s.flow, s.layer, s.late, s.check), display: 'flex', alignItems: 'center', gap: 3, flexShrink: 0, fontSize: '0.64rem', fontWeight: 800, borderRadius: 5, padding: '0 5px', whiteSpace: 'nowrap', overflow: 'hidden' }}>
                        {s.flow === 'in' ? '+' : '−'} {money(sum(l))}
                        <span style={{ marginLeft: 'auto', display: 'inline-flex', gap: 2 }}>{Object.keys(KIND_ICON).filter(x => l.some(e => e.kind === x)).map(x => <KindIcon key={x} kind={x} size={10} />)}</span>
                      </span>
                    );
                  })}
                </div>
              );
            })}
          </div>
        </div>

        <div style={{ ...box, minHeight: 0, overflowY: 'auto', padding: 14, display: 'flex', flexDirection: 'column', gap: 12 }}>
          {detail === 'day' && !selected ? (
            <div style={{ fontSize: '0.8rem', color: 'var(--adm-text-muted)' }}>Clique em um dia ou em um dos números para ver o que o forma.</div>
          ) : (
            <>
              <div>
                <div style={{ fontSize: '1.02rem', fontWeight: 800, color: 'var(--adm-text-title)' }}>{heading}</div>
                <div style={{ fontSize: '0.7rem', color: 'var(--adm-text-muted)' }}>{listed.length} lançamento(s)</div>
              </div>
              {split
                ? byVenue(listed).map(u => (
                  <div key={u.id} style={{ display: 'flex', flexDirection: 'column', gap: 8, borderLeft: `3px solid ${venueColor(u.id)}`, paddingLeft: 8 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, alignItems: 'baseline' }}>
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: '0.86rem', fontWeight: 900, color: venueColor(u.id) }}>
                        <span style={{ width: 9, height: 9, borderRadius: 5, background: venueColor(u.id) }} />{venueName(u.id)}
                      </span>
                      <strong style={{ fontSize: '0.78rem', whiteSpace: 'nowrap', color: venueColor(u.id) }}>
                        {u.items.some(e => e.flow === 'in') && `+ ${money2(sum(u.items.filter(e => e.flow === 'in')))}`}
                        {u.items.some(e => e.flow === 'out') && <span style={{ color: RED }}> − {money2(sum(u.items.filter(e => e.flow === 'out')))}</span>}
                      </strong>
                    </div>
                    {sectionsOf(u.items).map(renderSection)}
                  </div>
                ))
                : sectionsOf(listed).map(renderSection)}
              {listed.length === 0 && <span style={{ fontSize: '0.76rem', color: 'var(--adm-text-muted)' }}>Nenhum lançamento neste período.</span>}
              {undated > 0 && <div style={{ fontSize: '0.7rem', color: 'var(--adm-text-muted)' }}>{undated} parcela(s) sem data no plano não entram no calendário.</div>}
            </>
          )}
        </div>
      </div>

      {preview && <ContractPreview review={preview} onClose={() => setPreview(null)} onAdjust={() => { setOpenReview(preview); setPreview(null); }} />}
      {creating && <PayableForm defaultDate={selected || today} defaultVenue={venueFilter.length === 1 ? venueFilter[0] : 'all'} onClose={() => setCreating(false)} onSaved={() => { setCreating(false); void load(); }} />}
    </div>
  );
};
