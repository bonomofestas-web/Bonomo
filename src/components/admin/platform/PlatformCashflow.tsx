// Central de Gestão > Entradas e saídas: o mês dia a dia, entradas de um lado e saídas do outro, tudo em reais.
// Os dados são os do Financeiro (mesmas funções do banco): assinaturas, receitas avulsas, gastos fixos e variáveis.
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ArrowDownCircle, ArrowUpCircle, CalendarDays, Check, ChevronDown, ChevronLeft, ChevronRight, Loader2, Pencil, Plus, Repeat, Table2, X } from 'lucide-react';
import { toast } from 'sonner';
import { platformService, type SaasEntry, type SaasFinanceSheet } from '../../../services/platformService';
import { MonthYearSwitcher } from '../../ui';
import { AMBER, GREEN, Pill, RED, Tabs, card, iconBtn, label, muted } from './platformUi';
import { EntryDialog, inBrl, money, newDraft, shortDay, today, toDraft, type Draft, type Run } from './PlatformFinance';

type Flow = 'in' | 'out';
interface Item {
  key: string; flow: Flow; date: string | null; name: string; category: string; amount: number;
  done: boolean; doneAt: string | null; entry?: SaasEntry; source: 'assinatura' | 'lançamento';
}
interface Selection { date: string; flow?: Flow }

const IN = '#059669';
const OUT = '#DC2626';
const NO_DAY = 'sem-dia';
const sum = (l: Item[]) => l.reduce((a, i) => a + i.amount, 0);
const title: React.CSSProperties = { color: 'var(--adm-text-title)', fontWeight: 800 };
const smallBtn: React.CSSProperties = { ...iconBtn, width: 'auto', padding: '0 12px', gap: 6, fontSize: '0.78rem', fontWeight: 700 };
const primary: React.CSSProperties = { ...smallBtn, background: 'var(--adm-accent)', color: '#fff', borderColor: 'var(--adm-accent)' };

export const PlatformCashflow: React.FC = () => {
  const [cursor, setCursor] = useState(() => ({ y: Number(today().slice(0, 4)), m: Number(today().slice(5, 7)) - 1 }));
  const [view, setView] = useState('sheet');
  const [sheet, setSheet] = useState<SaasFinanceSheet | null>(null);
  const [failed, setFailed] = useState(false);
  const [sel, setSel] = useState<Selection | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);

  const month = `${cursor.y}-${String(cursor.m + 1).padStart(2, '0')}-01`;
  const monthLabel = `${new Date(cursor.y, cursor.m, 1).toLocaleDateString('pt-BR', { month: 'long' })}/${String(cursor.y).slice(2)}`;
  const daysInMonth = new Date(cursor.y, cursor.m + 1, 0).getDate();
  const move = (n: number) => { setSel(null); setCursor(c => { const d = new Date(c.y, c.m + n, 1); return { y: d.getFullYear(), m: d.getMonth() }; }); };
  const dayKey = (n: number) => `${month.slice(0, 8)}${String(n).padStart(2, '0')}`;

  const reload = useCallback(async () => {
    const s = await platformService.financeMonth(month);
    if (s) setSheet(s);
    setFailed(!s);
  }, [month]);
  useEffect(() => { setSheet(null); void reload(); }, [reload]);

  const run: Run = async (action, done) => {
    try {
      await action();
      await reload();
      toast.success(done);
      return true;
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Não foi possível salvar.');
      return false;
    }
  };

  const items = useMemo<Item[]>(() => {
    if (!sheet) return [];
    const list: Item[] = [];
    sheet.received.forEach(r => list.push({ key: `r-${r.id}-${r.date}`, flow: 'in', date: r.date, name: r.name, category: 'Assinatura', amount: r.amount, done: true, doneAt: r.date, source: 'assinatura' }));
    sheet.expected.forEach(r => list.push({ key: `x-${r.id}-${r.date}`, flow: 'in', date: r.date, name: r.name, category: 'Assinatura', amount: r.amount, done: false, doneAt: null, source: 'assinatura' }));
    // Gasto fixo de valor zero (plano grátis) ou sem data não vira lançamento: continua só na lista de Gastos fixos
    sheet.entries.filter(e => !(e.kind === 'fixed' && e.direction === 'out' && !e.paid_at && inBrl(e) <= 0 && (e.amount === 0 || !e.due_date))).forEach(e => list.push({
      key: e.id, flow: e.direction, date: e.due_date, name: e.name, category: e.category, amount: inBrl(e),
      done: Boolean(e.paid_at), doneAt: e.paid_at, entry: e, source: 'lançamento',
    }));
    return list;
  }, [sheet]);

  const byDay = useMemo(() => {
    const m = new Map<string, { in: Item[]; out: Item[] }>();
    for (const it of items) {
      const k = it.date && it.date.slice(0, 7) === month.slice(0, 7) ? it.date : NO_DAY;
      const cur = m.get(k) || { in: [], out: [] };
      cur[it.flow].push(it);
      m.set(k, cur);
    }
    return m;
  }, [items, month]);

  if (!sheet) {
    return (
      <div style={{ ...card, display: 'flex', alignItems: 'center', gap: 8, ...muted }}>
        {failed ? <>Não foi possível carregar as entradas e saídas.</> : <><Loader2 size={14} className="animate-spin" /> Carregando...</>}
      </div>
    );
  }

  const ins = items.filter(i => i.flow === 'in');
  const outs = items.filter(i => i.flow === 'out');
  const inDone = sum(ins.filter(i => i.done));
  const outDone = sum(outs.filter(i => i.done));
  const noValue = items.filter(i => i.entry && !i.done && i.amount <= 0).length;

  const confirm = (it: Item) => {
    const e = it.entry;
    if (!e) return;
    if (e.paid_at) { void run(() => platformService.payEntry(e.id, {}), 'Voltou para pendente.'); return; }
    if (it.amount > 0) { void run(() => platformService.payEntry(e.id, { paid_at: today(), paid_brl: it.amount }), `${it.flow === 'in' ? 'Recebido' : 'Pago'}: ${money(it.amount)}.`); return; }
    setDraft(toDraft(e));
  };

  const kpi = (name: string, planned: number, done: number, color?: string) => (
    <div style={{ minWidth: 150 }}>
      <div style={label}>{name}</div>
      <div style={{ ...title, fontSize: '1.2rem', color }}>{money(planned)}</div>
      <div style={muted}>confirmado: {money(done)}</div>
    </div>
  );

  /** Uma célula do dia: nada, um lançamento, ou vários agrupados. */
  const cell = (list: Item[], flow: Flow, date: string) => {
    if (!list.length) return <span style={{ ...muted, opacity: 0.5 }}>—</span>;
    const color = flow === 'in' ? IN : OUT;
    const all = list.every(i => i.done);
    const active = sel?.date === date && sel.flow === flow;
    return (
      <button type="button" onClick={() => setSel({ date, flow })} aria-label={`${flow === 'in' ? 'Entradas' : 'Saídas'} do dia`}
        style={{ width: '100%', display: 'flex', alignItems: 'center', gap: 8, padding: '7px 10px', borderRadius: 10, cursor: 'pointer', textAlign: 'left', fontFamily: 'inherit', fontSize: '0.8rem',
          border: `1px ${all ? 'solid' : 'dashed'} ${color}${active ? '' : '66'}`, background: `color-mix(in srgb, ${color} ${active ? 22 : 10}%, transparent)`, color: 'var(--adm-text-body)' }}>
        {all && <Check size={13} color={color} />}
        <span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontWeight: 700 }}>
          {list.length === 1 ? list[0].name : `${list.length} lançamentos`}
        </span>
        <span style={{ ...title, color }}>{money(sum(list))}</span>
        {list.length > 1 && <ChevronDown size={13} color={color} />}
      </button>
    );
  };

  const dayRows = [...Array.from({ length: daysInMonth }, (_, i) => dayKey(i + 1)), ...(byDay.has(NO_DAY) ? [NO_DAY] : [])];
  const COLS = '74px minmax(0, 1fr) minmax(0, 1fr) 110px';

  const sheetView = (
    <div style={{ ...card, padding: 0, overflowX: 'auto' }}>
      <div style={{ minWidth: 640 }}>
        <div style={{ display: 'grid', gridTemplateColumns: COLS, gap: 10, padding: '10px 14px', position: 'sticky', top: 0, background: 'var(--adm-bg-card)', borderBottom: '1px solid var(--adm-border)', zIndex: 1 }}>
          <span style={label}>Dia</span>
          <span style={{ ...label, color: IN }}>Entradas</span>
          <span style={{ ...label, color: OUT }}>Saídas</span>
          <span style={{ ...label, textAlign: 'right' }}>Saldo do dia</span>
        </div>
        {dayRows.map(date => {
          const d = byDay.get(date) || { in: [], out: [] };
          const isNoDay = date === NO_DAY;
          const n = isNoDay ? 0 : Number(date.slice(8, 10));
          const wk = isNoDay ? '' : new Date(cursor.y, cursor.m, n).toLocaleDateString('pt-BR', { weekday: 'short' }).replace('.', '');
          const net = sum(d.in) - sum(d.out);
          const empty = !d.in.length && !d.out.length;
          return (
            <div key={date} style={{ display: 'grid', gridTemplateColumns: COLS, gap: 10, alignItems: 'center', padding: empty ? '5px 14px' : '8px 14px', borderTop: '1px solid var(--adm-border)',
              background: date === today() ? 'color-mix(in srgb, var(--adm-accent) 8%, transparent)' : undefined }}>
              <button type="button" onClick={() => !empty && setSel({ date })} style={{ background: 'none', border: 'none', padding: 0, textAlign: 'left', cursor: empty ? 'default' : 'pointer', fontFamily: 'inherit' }}>
                <span style={{ ...title, fontSize: '0.86rem' }}>{isNoDay ? 'Sem dia' : String(n).padStart(2, '0')}</span>
                {wk && <span style={{ ...muted, marginLeft: 6, textTransform: 'capitalize' }}>{wk}</span>}
              </button>
              {cell(d.in, 'in', date)}
              {cell(d.out, 'out', date)}
              <span style={{ textAlign: 'right', fontSize: '0.8rem', fontWeight: 800, color: empty ? 'var(--adm-text-muted)' : net < 0 ? OUT : IN }}>{empty ? '' : money(net)}</span>
            </div>
          );
        })}
        <div style={{ display: 'grid', gridTemplateColumns: COLS, gap: 10, padding: '12px 14px', borderTop: '2px solid var(--adm-border)', background: 'var(--adm-bg-input)' }}>
          <span style={label}>Total</span>
          <span style={{ ...title, color: IN }}>{money(sum(ins))}</span>
          <span style={{ ...title, color: OUT }}>{money(sum(outs))}</span>
          <span style={{ ...title, textAlign: 'right', color: sum(ins) - sum(outs) < 0 ? OUT : IN }}>{money(sum(ins) - sum(outs))}</span>
        </div>
      </div>
    </div>
  );

  const firstWeekday = new Date(cursor.y, cursor.m, 1).getDay();
  const cells = [...Array(firstWeekday).fill(0), ...Array.from({ length: daysInMonth }, (_, i) => i + 1)];
  const chip = (list: Item[], flow: Flow, date: string) => {
    if (!list.length) return null;
    const color = flow === 'in' ? IN : OUT;
    const all = list.every(i => i.done);
    return (
      <button type="button" onClick={() => setSel({ date, flow })} title={`${list.length} ${flow === 'in' ? 'entrada(s)' : 'saída(s)'}`}
        style={{ display: 'flex', alignItems: 'center', gap: 4, border: `1px ${all ? 'solid' : 'dashed'} ${color}66`, borderRadius: 8, padding: '4px 6px', cursor: 'pointer', fontFamily: 'inherit', fontSize: '0.72rem', fontWeight: 800, color,
          background: `color-mix(in srgb, ${color} 12%, transparent)` }}>
        {all && <Check size={11} />}{flow === 'in' ? '+' : '−'}{money(sum(list))}
        {list.length > 1 && <span style={{ marginLeft: 'auto', opacity: 0.8 }}>{list.length}</span>}
      </button>
    );
  };
  const calendarView = (
    <div style={{ ...card, padding: 10, overflowX: 'auto' }}>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, minmax(112px, 1fr))', gap: 6 }}>
        {['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'].map(d => <div key={d} style={{ ...label, textAlign: 'center', padding: 4 }}>{d}</div>)}
        {cells.map((n, i) => {
          const date = n ? dayKey(n) : '';
          const d = (n && byDay.get(date)) || { in: [], out: [] };
          return (
            <div key={i} style={{ minHeight: 92, borderRadius: 12, padding: 6, display: 'flex', flexDirection: 'column', gap: 4, border: n ? `1px solid ${date === today() ? 'var(--adm-accent)' : 'var(--adm-border)'}` : 'none', background: n ? 'var(--adm-bg-card)' : 'transparent' }}>
              {n > 0 && <span style={{ ...muted, fontSize: '0.72rem', fontWeight: 800, color: date === today() ? 'var(--adm-accent)' : undefined }}>{n}</span>}
              {n > 0 && chip(d.in, 'in', date)}
              {n > 0 && chip(d.out, 'out', date)}
            </div>
          );
        })}
      </div>
      {byDay.has(NO_DAY) && (
        <div style={{ marginTop: 10, display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
          <span style={muted}>Sem dia de vencimento:</span>
          {chip(byDay.get(NO_DAY)!.in, 'in', NO_DAY)}
          {chip(byDay.get(NO_DAY)!.out, 'out', NO_DAY)}
        </div>
      )}
    </div>
  );

  const fixedEntries = sheet.entries.filter(e => e.direction === 'out' && e.kind === 'fixed');
  const fixedTotal = fixedEntries.reduce((a, e) => a + inBrl(e), 0);
  const th: React.CSSProperties = { ...label, textAlign: 'left', padding: '10px 14px', borderBottom: '1px solid var(--adm-border)', whiteSpace: 'nowrap' };
  const td: React.CSSProperties = { padding: '11px 14px', borderTop: '1px solid var(--adm-border)', fontSize: '0.82rem', color: 'var(--adm-text-body)', verticalAlign: 'top' };
  const fixedView = (
    <div style={{ ...card, padding: 0, overflowX: 'auto' }}>
      <div style={{ padding: '14px 18px', display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
        <div style={{ flex: 1, minWidth: 240 }}>
          <div style={{ ...title, fontSize: '0.95rem' }}>Gastos fixos</div>
          <div style={muted}>Cadastrou, entra em todos os meses seguintes. Ao alterar, escolha "deste mês em diante": os meses anteriores e os já pagos mantêm o valor antigo. Gasto de valor zero fica só aqui, sem aparecer na planilha.</div>
        </div>
        <button type="button" style={primary} onClick={() => setDraft({ ...newDraft('fixed', '1'), currency: 'BRL' })}><Plus size={14} /> Novo gasto fixo</button>
      </div>
      <table style={{ width: '100%', minWidth: 820, borderCollapse: 'collapse' }}>
        <thead>
          <tr>
            <th style={th}>Gasto</th><th style={th}>Categoria</th><th style={th}>Conta / e-mail</th><th style={th}>Forma de pagamento</th>
            <th style={th}>Vence</th><th style={{ ...th, textAlign: 'right' }}>Valor mensal</th>
          </tr>
        </thead>
        <tbody>
          {fixedEntries.length === 0 && <tr><td colSpan={6} style={{ ...td, ...muted }}>Nenhum gasto fixo neste mês.</td></tr>}
          {fixedEntries.map(e => {
            const v = inBrl(e);
            return (
              <tr key={e.id} onClick={() => setDraft(toDraft(e))} style={{ cursor: 'pointer' }} title="Clique para editar">
                <td style={td}>
                  <div style={{ ...title, fontSize: '0.84rem' }}>{e.name}</div>
                  {e.notes && <div style={{ ...muted, marginTop: 2 }}>{e.notes}</div>}
                </td>
                <td style={td}>{e.category}</td>
                <td style={{ ...td, wordBreak: 'break-word' }}>{e.account_label || <span style={muted}>—</span>}</td>
                <td style={td}>{e.payment_method || <span style={muted}>—</span>}</td>
                <td style={{ ...td, whiteSpace: 'nowrap' }}>{e.due_date ? `dia ${Number(e.due_date.slice(8, 10))}` : <span style={muted}>sem dia</span>}</td>
                <td style={{ ...td, textAlign: 'right', whiteSpace: 'nowrap', ...title, color: v > 0 ? undefined : 'var(--adm-text-muted)' }}>{v > 0 ? money(v) : e.amount == null ? 'definir valor' : 'Grátis'}</td>
              </tr>
            );
          })}
        </tbody>
        <tfoot>
          <tr>
            <td colSpan={5} style={{ ...td, borderTop: '2px solid var(--adm-border)', background: 'var(--adm-bg-input)', ...title }}>Total por mês ({fixedEntries.length} {fixedEntries.length === 1 ? 'gasto' : 'gastos'})</td>
            <td style={{ ...td, borderTop: '2px solid var(--adm-border)', background: 'var(--adm-bg-input)', textAlign: 'right', whiteSpace: 'nowrap', ...title, fontSize: '0.95rem', color: OUT }}>{money(fixedTotal)}</td>
          </tr>
        </tfoot>
      </table>
    </div>
  );

  // painel à direita: o que tem dentro do dia (ou do grupo) clicado
  const selItems = sel ? (byDay.get(sel.date) || { in: [], out: [] }) : null;
  const panelSection = (flow: Flow, list: Item[]) => list.length > 0 && (
    <div key={flow} style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 6, ...label, color: flow === 'in' ? IN : OUT }}>
        {flow === 'in' ? <ArrowDownCircle size={13} /> : <ArrowUpCircle size={13} />} {flow === 'in' ? 'Entradas' : 'Saídas'} · {money(sum(list))}
      </div>
      {list.map(it => (
        <div key={it.key} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '8px 10px', borderRadius: 10, border: '1px solid var(--adm-border)', background: 'var(--adm-bg-input)' }}>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ ...title, fontSize: '0.82rem', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{it.name}</div>
            <div style={muted}>{it.category}{it.entry?.expense_id ? ' · fixo' : ''}</div>
          </div>
          <div style={{ textAlign: 'right' }}>
            <div style={{ ...title, fontSize: '0.86rem', color: it.amount > 0 ? undefined : AMBER }}>{it.amount > 0 ? money(it.amount) : 'definir'}</div>
            {it.source === 'assinatura'
              ? <Pill color={it.done ? GREEN : AMBER}>{it.done ? 'Recebido' : 'Previsto'}</Pill>
              : (
                <button type="button" onClick={() => confirm(it)} title={it.done ? 'Clique para desfazer' : undefined}
                  style={{ ...smallBtn, height: 24, padding: '0 8px', fontSize: '0.7rem', borderRadius: 999, background: it.done ? (flow === 'in' ? IN : OUT) : undefined, color: it.done ? '#fff' : undefined }}>
                  {it.done ? <><Check size={11} /> {flow === 'in' ? 'Recebido' : 'Pago'} {it.doneAt ? shortDay(it.doneAt) : ''}</> : it.amount > 0 ? 'Confirmar' : 'Definir valor'}
                </button>
              )}
          </div>
          {it.entry && <button type="button" aria-label="Editar" title="Editar" style={{ ...iconBtn, width: 28, height: 28 }} onClick={() => setDraft(toDraft(it.entry!))}><Pencil size={13} /></button>}
        </div>
      ))}
    </div>
  );
  const panel = sel && selItems && (
    <aside style={{ ...card, position: 'sticky', top: 0, alignSelf: 'start', display: 'flex', flexDirection: 'column', gap: 12, maxHeight: 'calc(100vh - 80px)', overflowY: 'auto' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <div style={{ flex: 1 }}>
          <div style={{ ...title, fontSize: '1rem' }}>{sel.date === NO_DAY ? 'Sem dia de vencimento' : `Dia ${shortDay(sel.date)}`}</div>
          <div style={muted}>{sel.flow ? (sel.flow === 'in' ? 'Entradas do dia' : 'Saídas do dia') : 'Entradas e saídas do dia'}</div>
        </div>
        <button type="button" aria-label="Fechar" style={iconBtn} onClick={() => setSel(null)}><X size={15} /></button>
      </div>
      {(!sel.flow || sel.flow === 'in') && panelSection('in', selItems.in)}
      {(!sel.flow || sel.flow === 'out') && panelSection('out', selItems.out)}
      {sel.date !== NO_DAY && (
        <button type="button" style={smallBtn} onClick={() => setDraft(newDraft(sel.flow === 'in' ? 'income' : 'variable', String(Number(sel.date.slice(8, 10)))))}><Plus size={13} /> Lançar neste dia</button>
      )}
    </aside>
  );

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
          <button type="button" aria-label="Mês anterior" style={iconBtn} onClick={() => move(-1)}><ChevronLeft size={16} /></button>
          <MonthYearSwitcher year={cursor.y} month={cursor.m} onChange={(y, m) => { setSel(null); setCursor({ y, m }); }} style={{ fontSize: '1.05rem', color: 'var(--adm-text-title)', minWidth: 170 }} />
          <button type="button" aria-label="Próximo mês" style={iconBtn} onClick={() => move(1)}><ChevronRight size={16} /></button>
        </div>
        <Tabs value={view} onChange={v => { setView(v); setSel(null); }} tabs={[
          { id: 'sheet', label: <><Table2 size={14} /> Planilha</> },
          { id: 'calendar', label: <><CalendarDays size={14} /> Calendário</> },
          { id: 'fixed', label: <><Repeat size={14} /> Gastos fixos</> },
        ]} />
        <button type="button" style={{ ...primary, marginLeft: 'auto', height: 38 }} onClick={() => setDraft({ ...newDraft('variable'), currency: 'BRL' })}><Plus size={15} /> Lançar</button>
      </div>

      <div style={{ ...card, display: 'flex', flexWrap: 'wrap', gap: 24 }}>
        {kpi('Entradas', sum(ins), inDone, IN)}
        {kpi('Saídas', sum(outs), outDone, OUT)}
        {kpi('Saldo do mês', sum(ins) - sum(outs), inDone - outDone, sum(ins) - sum(outs) < 0 ? RED : GREEN)}
      </div>
      {noValue > 0 && <div style={{ fontSize: '0.78rem', fontWeight: 700, color: AMBER }}>{noValue} lançamento(s) sem valor em reais ainda não entram na soma. Clique para definir.</div>}

      <div style={{ display: 'grid', gridTemplateColumns: sel && view !== 'fixed' ? 'minmax(0, 1fr) 360px' : 'minmax(0, 1fr)', gap: 14, alignItems: 'start' }}>
        <div style={{ minWidth: 0 }}>
          {view === 'sheet' && sheetView}
          {view === 'calendar' && calendarView}
          {view === 'fixed' && fixedView}
        </div>
        {view !== 'fixed' && panel}
      </div>

      {draft && (
        <EntryDialog key={draft.id || 'novo'} draft={draft} month={month} monthLabel={monthLabel} dollar={null} brlOnly run={run}
          onClose={() => setDraft(null)} onDuplicate={d => setDraft({ ...d, id: '', paid_at: '', paid_brl: '' })} />
      )}
    </div>
  );
};
