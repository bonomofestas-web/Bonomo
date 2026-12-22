// Central de Gestão > Financeiro: a DRE da F5 mês a mês (o que entra, custos fixos e variáveis) e o resumo da Visão geral.
import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle, ArrowDownCircle, ArrowUpCircle, Building2, CalendarDays, Check, ChevronLeft, ChevronRight, Copy, Loader2, Megaphone, Plus, Repeat,
  RotateCcw, Trash2, TrendingUp, UserMinus, UserPlus, Wallet, X,
} from 'lucide-react';
import { toast } from 'sonner';
import {
  platformService, type SaasEntry, type SaasFinance, type SaasFinanceLine, type SaasFinanceMonth, type SaasFinanceSheet,
} from '../../../services/platformService';
import { DateField, MonthYearSwitcher, Select } from '../../ui';
import { AMBER, GREEN, Pill, RED, Stat, Table, Tabs, card, iconBtn, label, muted, num } from './platformUi';

const IN_COLOR = '#2563EB';
const OUT_COLOR = '#D97706';
const MONTHS = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];
const CATEGORIES = {
  fixed: ['Infraestrutura', 'Inteligência artificial', 'Comunicação', 'Domínio', 'Pessoal', 'Administrativo', 'Outros'],
  variable: ['Tráfego pago', 'Campanha', 'Comissão', 'Impostos', 'Serviços de terceiros', 'Equipamentos', 'Outros'],
  income: ['Implantação', 'Serviços', 'Outros'],
};
type Group = keyof typeof CATEGORIES;
const GROUP_NAMES: Record<Group, string> = { income: 'Receitas', fixed: 'Custos fixos', variable: 'Custos variáveis' };

export const money = (v: number | null | undefined, currency: 'BRL' | 'USD' = 'BRL') => Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency });
export const today = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' });
export const shortDay = (v: string) => `${v.slice(8, 10)}/${v.slice(5, 7)}`;
const monthName = (m: string) => new Date(`${m}T12:00:00`).toLocaleDateString('pt-BR', { month: 'short', year: '2-digit' }).replace('.', '');
const parseMoney = (v: string) => Number(v.includes(',') ? v.replace(/\./g, '').replace(',', '.') : v);
const toInput = (v: number | null | undefined) => (v == null ? '' : String(v).replace('.', ','));

const field: React.CSSProperties = {
  width: '100%', padding: '9px 12px', borderRadius: 10, border: '1px solid var(--adm-border)', background: 'var(--adm-bg-input)',
  color: 'var(--adm-text-title)', fontSize: '0.84rem', fontFamily: 'inherit', outline: 'none',
};
const primary: React.CSSProperties = { ...iconBtn, width: 'auto', padding: '0 14px', gap: 6, fontSize: '0.8rem', fontWeight: 700, background: 'var(--adm-accent)', color: '#fff', borderColor: 'var(--adm-accent)' };
const secondary: React.CSSProperties = { ...iconBtn, width: 'auto', padding: '0 12px', gap: 6, fontSize: '0.8rem', fontWeight: 700 };
const cards: React.CSSProperties = { display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(190px, 1fr))', gap: 12 };
const title: React.CSSProperties = { color: 'var(--adm-text-title)', fontWeight: 800 };

const Field: React.FC<{ title: string; children: React.ReactNode }> = ({ title: t, children }) => (
  <div style={{ display: 'flex', flexDirection: 'column', gap: 6, minWidth: 0 }}>
    <span style={label}>{t}</span>
    {children}
  </div>
);

const useFinance = () => {
  const [data, setData] = useState<SaasFinance | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    void platformService.finance().then(v => { if (v) setData(v); setFailed(!v); });
  }, []);
  return { data, failed };
};

const Loading: React.FC<{ failed: boolean }> = ({ failed }) => (
  <div style={{ ...card, display: 'flex', alignItems: 'center', gap: 8, ...muted }}>
    {failed ? <><AlertTriangle size={14} color={RED} /> Não foi possível carregar o financeiro.</> : <><Loader2 size={14} className="animate-spin" /> Carregando...</>}
  </div>
);

/** Entrou × saiu lado a lado, por mês. */
const MonthChart: React.FC<{ months: SaasFinanceMonth[] }> = ({ months }) => {
  const [hover, setHover] = useState<number | null>(null);
  const max = Math.max(1, ...months.flatMap(m => [m.income, m.expense]));
  const h = 160;
  const shown = hover == null ? months[months.length - 1] : months[hover];
  return (
    <div>
      <div style={{ display: 'flex', alignItems: 'flex-end', gap: 8, height: h, borderBottom: '1px solid var(--adm-border)' }} onMouseLeave={() => setHover(null)}>
        {months.map((m, i) => (
          <div key={m.month} onMouseEnter={() => setHover(i)} title={`${monthName(m.month)}: entrou ${money(m.income)}, saiu ${money(m.expense)}`}
            style={{ flex: 1, height: '100%', display: 'flex', alignItems: 'flex-end', justifyContent: 'center', gap: 2, opacity: hover == null || hover === i ? 1 : 0.45 }}>
            {[[m.income, IN_COLOR], [m.expense, OUT_COLOR]].map(([v, color]) => (
              <span key={String(color)} style={{ width: '38%', maxWidth: 18, height: Number(v) ? Math.max(3, (Number(v) / max) * (h - 6)) : 0, background: String(color), borderRadius: '4px 4px 0 0' }} />
            ))}
          </div>
        ))}
      </div>
      <div style={{ display: 'flex', gap: 8, marginTop: 4 }}>
        {months.map(m => <span key={m.month} style={{ flex: 1, textAlign: 'center', fontSize: '0.64rem', color: 'var(--adm-text-muted)', whiteSpace: 'nowrap', minWidth: 0 }}>{monthName(m.month).split(' ')[0]}</span>)}
      </div>
      {shown && (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 14, marginTop: 8, ...muted }}>
          <strong style={{ color: 'var(--adm-text-title)' }}>{monthName(shown.month)}</strong>
          {[['Entrou', shown.income, IN_COLOR], ['Saiu', shown.expense, OUT_COLOR]].map(([k, v, color]) => (
            <span key={String(k)} style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
              <span style={{ width: 8, height: 8, borderRadius: 2, background: String(color) }} />{k}: <strong style={{ color: 'var(--adm-text-title)' }}>{money(Number(v))}</strong>
            </span>
          ))}
        </div>
      )}
    </div>
  );
};

/** Os números principais do negócio, no topo da Visão geral. */
export const FinanceSummary: React.FC<{ onOpenFinance: () => void; onOpenClients: () => void }> = ({ onOpenFinance, onOpenClients }) => {
  const { data, failed } = useFinance();
  if (!data) return <Loading failed={failed} />;
  const now = data.months[data.months.length - 1];
  const before = data.months[data.months.length - 2];
  const growth = before.income > 0 ? ((now.income - before.income) / before.income) * 100 : null;
  const balance = now.income - now.expense;
  const c = data.clients;
  const last6 = data.months.slice(-6).reverse();
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div style={{ ...cards, gridTemplateColumns: 'repeat(auto-fill, minmax(230px, 1fr))' }}>
        <Stat title="Entrou no mês" icon={<ArrowDownCircle size={12} />} value={money(now.income)} onClick={onOpenClients}
          sub={growth == null ? 'Sem receita no mês passado para comparar' : <span><span style={{ color: growth >= 0 ? GREEN : RED, fontWeight: 700 }}>{growth >= 0 ? '+' : ''}{growth.toFixed(0)}%</span> sobre o mês passado ({money(before.income)})</span>} />
        <Stat title="Saiu no mês" icon={<ArrowUpCircle size={12} />} value={money(now.expense)} onClick={onOpenFinance} sub={`${money(before.expense)} no mês passado`} />
        <Stat title="Saldo do mês" icon={<Wallet size={12} />} value={money(balance)} tone={balance < 0 ? RED : balance > 0 ? GREEN : undefined} sub={`${money(data.balance_total)} acumulado`} />
        <Stat title="Receita mensal contratada" icon={<TrendingUp size={12} />} value={money(c.mrr)} onClick={onOpenClients} sub="Soma dos clientes ativos, por mês" />
        <Stat title="Clientes" icon={<Building2 size={12} />} value={num(c.total)} onClick={onOpenClients} sub={`${num(c.active)} ativo(s) · ${num(c.trial)} em teste`} />
        <Stat title="Novos no mês" icon={<UserPlus size={12} />} value={num(now.new_clients)} onClick={onOpenClients} sub={`${num(before.new_clients)} no mês passado`} />
        <Stat title="Cancelados no mês" icon={<UserMinus size={12} />} value={num(now.canceled)} tone={now.canceled ? RED : undefined} onClick={onOpenClients} sub={`${num(now.reactivated)} voltaram · ${num(c.canceled)} cancelado(s) no total`} />
        <Stat title="Em atraso" icon={<AlertTriangle size={12} />} value={num(c.overdue)} tone={c.overdue ? AMBER : undefined} onClick={onOpenClients} sub={`${num(c.suspended)} suspenso(s)`} />
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(420px, 1fr))', gap: 12, alignItems: 'start' }}>
        <div style={card}>
          <div style={{ ...label, marginBottom: 12 }}>Entrou e saiu por mês (12 meses)</div>
          <MonthChart months={data.months} />
        </div>
        <div style={card}>
          <div style={{ ...label, marginBottom: 10 }}>Últimos 6 meses</div>
          <Table dense head={['Mês', 'Entrou', 'Saiu', 'Saldo', 'Novos', 'Cancel.']} align={['left', 'right', 'right', 'right', 'right', 'right']}
            rows={last6.map(m => [monthName(m.month), money(m.income), money(m.expense), money(m.income - m.expense), num(m.new_clients), num(m.canceled)])} />
        </div>
      </div>
    </div>
  );
};

/** Cotação do dólar do dia (AwesomeAPI, pública). Se não responder, o valor em reais é digitado à mão. */
const useDollar = () => {
  const [rate, setRate] = useState<number | null>(null);
  useEffect(() => {
    void fetch('https://economia.awesomeapi.com.br/json/last/USD-BRL', { referrerPolicy: 'no-referrer' })
      .then(r => r.json())
      .then(d => { const v = Number(d?.USDBRL?.bid); if (v > 0) setRate(v); })
      .catch(() => undefined);
  }, []);
  return rate;
};

/** Quanto o lançamento pesa em reais: o pago vale; em dólar, o valor aproximado informado. */
export const inBrl = (e: SaasEntry) => (e.paid_at ? e.paid_brl || 0 : (e.currency === 'USD' ? e.approx_brl : e.amount) || 0);

/* ───────────── Janelas ───────────── */
const Dialog: React.FC<{ title: string; subtitle?: string; icon: React.ReactNode; color?: string; width?: number; onClose: () => void; footer?: React.ReactNode; onSubmit?: (e: React.FormEvent) => void; children: React.ReactNode }> = ({
  title: t, subtitle, icon, color = 'var(--adm-accent)', width = 540, onClose, footer, onSubmit, children,
}) => {
  useEffect(() => {
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, [onClose]);
  return (
    <div style={{ position: 'fixed', inset: 0, background: 'rgba(2,6,23,0.66)', backdropFilter: 'blur(6px)', zIndex: 60, display: 'grid', placeItems: 'center', padding: 16 }}>
      <form role="dialog" aria-label={t} onSubmit={onSubmit || (e => e.preventDefault())} style={{ width, maxWidth: '100%', maxHeight: '92vh', display: 'flex', flexDirection: 'column', overflow: 'hidden', background: 'var(--adm-bg-card)', border: '1px solid var(--adm-border)', borderRadius: 22, boxShadow: '0 30px 80px rgba(2,6,23,0.55)' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 14, padding: '20px 22px 16px', background: `linear-gradient(180deg, color-mix(in srgb, ${color} 13%, transparent), transparent)` }}>
          <span style={{ width: 42, height: 42, borderRadius: 13, flexShrink: 0, display: 'grid', placeItems: 'center', background: `color-mix(in srgb, ${color} 18%, transparent)`, color }}>{icon}</span>
          <span style={{ flex: 1, minWidth: 0 }}>
            <span style={{ ...title, display: 'block', fontSize: '1.08rem' }}>{t}</span>
            {subtitle && <span style={{ ...muted, display: 'block' }}>{subtitle}</span>}
          </span>
          <button type="button" onClick={onClose} aria-label="Fechar" style={{ ...iconBtn, border: 'none', background: 'transparent', alignSelf: 'flex-start' }}><X size={16} /></button>
        </div>
        <div style={{ padding: '6px 22px 20px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 14 }}>{children}</div>
        {footer && <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '14px 22px', borderTop: '1px solid var(--adm-border)', background: 'var(--adm-bg-input)' }}>{footer}</div>}
      </form>
    </div>
  );
};

const big: React.CSSProperties = { height: 40, width: 'auto', padding: '0 18px', fontSize: '0.84rem', borderRadius: 12 };

/** Botões lado a lado no lugar de uma lista suspensa. */
const Segmented: React.FC<{ value: string; onChange: (v: string) => void; options: Array<{ id: string; label: string; icon?: React.ReactNode }> }> = ({ value, onChange, options }) => (
  <div style={{ display: 'flex', gap: 4, padding: 4, borderRadius: 13, background: 'var(--adm-bg-input)', border: '1px solid var(--adm-border)' }}>
    {options.map(o => (
      <button key={o.id} type="button" aria-pressed={value === o.id} onClick={() => onChange(o.id)} style={{ flex: 1, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 6, padding: '8px 10px', borderRadius: 10, border: 'none', cursor: 'pointer', fontSize: '0.8rem', fontWeight: 700, fontFamily: 'inherit', whiteSpace: 'nowrap', background: value === o.id ? 'var(--adm-accent)' : 'transparent', color: value === o.id ? '#fff' : 'var(--adm-text-muted)' }}>
        {o.icon}{o.label}
      </button>
    ))}
  </div>
);

export type Draft = {
  id: string; group: Group; name: string; category: string; account_label: string; amount: string; currency: 'BRL' | 'USD'; approx_brl: string;
  due_day: string; frequency: string; payment_method: string; notes: string; recurring: boolean; paid_at: string; paid_brl: string;
};
export const newDraft = (group: Group, due_day = ''): Draft => ({
  id: '', group, name: '', category: CATEGORIES[group][0], account_label: '', amount: '', currency: 'BRL', approx_brl: '',
  due_day, frequency: 'monthly', payment_method: '', notes: '', recurring: group === 'fixed', paid_at: '', paid_brl: '',
});
export const toDraft = (e: SaasEntry): Draft => ({
  id: e.id, group: e.direction === 'in' ? 'income' : e.kind, name: e.name, category: e.category, account_label: e.account_label || '',
  amount: toInput(e.amount), currency: e.currency, approx_brl: toInput(e.approx_brl), due_day: e.due_date ? String(Number(e.due_date.slice(8, 10))) : '',
  frequency: e.frequency || 'monthly', payment_method: e.payment_method || '', notes: e.notes || '', recurring: Boolean(e.expense_id),
  paid_at: e.paid_at || '', paid_brl: toInput(e.paid_brl),
});

export type Run = (action: () => Promise<unknown>, done: string) => Promise<boolean>;

const GROUP_ICON: Record<Group, React.ReactNode> = { fixed: <Repeat size={19} />, variable: <Megaphone size={19} />, income: <ArrowDownCircle size={19} /> };
const GROUP_COLOR: Record<Group, string> = { fixed: 'var(--adm-accent)', variable: OUT_COLOR, income: '#10B981' };

export const EntryDialog: React.FC<{ draft: Draft; month: string; monthLabel: string; dollar: number | null; run: Run; onClose: () => void; onDuplicate: (d: Draft) => void; brlOnly?: boolean }> = ({ draft, month, monthLabel, dollar, run, onClose, onDuplicate, brlOnly }) => {
  const [f, setF] = useState(draft);
  const [ask, setAsk] = useState<null | 'save' | 'remove'>(null);
  const [busy, setBusy] = useState(false);
  const set = (k: keyof Draft) => (e: { target: { value: string } }) => setF(v => ({ ...v, [k]: e.target.value }));
  const editing = Boolean(f.id);
  const fixed = f.group === 'fixed';
  const usd = f.currency === 'USD';
  const suggestion = usd && dollar && parseMoney(f.amount) > 0 ? parseMoney(f.amount) * dollar : null;

  const finish = async (action: () => Promise<unknown>, done: string) => {
    setBusy(true);
    if (await run(action, done)) onClose(); else setBusy(false);
  };

  const save = (scope: 'month' | 'future') => finish(async () => {
    await platformService.saveEntry({
      ...f, month, direction: f.group === 'income' ? 'in' : 'out', kind: fixed ? 'fixed' : 'variable',
      amount: f.amount ? parseMoney(f.amount) : '',
      // sem valor em reais informado, vale a cotação do dia
      approx_brl: usd ? (f.approx_brl ? parseMoney(f.approx_brl) : suggestion ? suggestion.toFixed(2) : '') : '',
    }, scope);
    if (f.id && f.paid_at && (f.paid_brl !== draft.paid_brl || f.paid_at !== draft.paid_at)) {
      await platformService.payEntry(f.id, { paid_at: f.paid_at, paid_brl: parseMoney(f.paid_brl) });
    }
  }, scope === 'future' ? 'Salvo neste mês e nos próximos.' : 'Salvo.');

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const values = [f.amount, f.approx_brl, f.paid_brl].filter(Boolean).map(parseMoney);
    if (values.some(v => !Number.isFinite(v) || v < 0)) { toast.error('Valor inválido.'); return; }
    // custo fixo que já existe: sempre perguntar se a mudança vale para os próximos meses
    const changed = (['name', 'category', 'account_label', 'amount', 'currency', 'approx_brl', 'due_day', 'payment_method', 'notes'] as const).some(k => draft[k] !== f[k]);
    if (editing && f.recurring && changed) setAsk('save'); else void save('month');
  };

  const remove = () => {
    if (f.recurring) { setAsk('remove'); return; }
    if (window.confirm(`Excluir "${draft.name}"?`)) void finish(() => platformService.deleteEntry(f.id, 'month'), 'Excluído.');
  };

  if (ask) {
    const removing = ask === 'remove';
    const act = (scope: 'month' | 'future') => (removing
      ? void finish(() => platformService.deleteEntry(f.id, scope), scope === 'future' ? 'Custo encerrado.' : 'Removido deste mês.')
      : void save(scope));
    const option = (scope: 'month' | 'future', head: string, text: string, icon: React.ReactNode) => (
      <button type="button" disabled={busy} onClick={() => act(scope)} style={{ display: 'flex', alignItems: 'center', gap: 14, padding: 16, borderRadius: 16, cursor: 'pointer', textAlign: 'left', fontFamily: 'inherit', border: '1px solid var(--adm-border)', background: 'var(--adm-bg-input)' }}>
        <span style={{ color: removing ? RED : 'var(--adm-accent)', display: 'flex' }}>{icon}</span>
        <span>
          <span style={{ ...title, display: 'block', fontSize: '0.9rem' }}>{head}</span>
          <span style={{ ...muted, display: 'block' }}>{text}</span>
        </span>
      </button>
    );
    return (
      <Dialog title={removing ? 'Remover este custo' : 'Mudar também as próximas contas?'} subtitle={`${f.name} é um custo fixo`} icon={removing ? <Trash2 size={19} /> : <Repeat size={19} />} color={removing ? RED : undefined} width={470} onClose={onClose}
        footer={<button type="button" style={{ ...secondary, ...big }} onClick={() => setAsk(null)}>Voltar</button>}>
        {option('month', `Só ${monthLabel}`, removing ? 'Nos próximos meses ele continua aparecendo.' : 'Uma exceção: os próximos meses ficam como estão.', <CalendarDays size={20} />)}
        {option('future', `${monthLabel} em diante`, removing ? 'O custo é encerrado.' : 'O novo valor passa a ser o padrão.', <Repeat size={20} />)}
        <div style={muted}>Meses anteriores e contas já pagas não mudam.</div>
      </Dialog>
    );
  }

  const two: React.CSSProperties = { display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 };
  const heading = editing ? draft.name : f.group === 'income' ? 'Nova receita' : fixed ? 'Novo custo fixo' : 'Novo custo variável';
  return (
    <Dialog title={heading} subtitle={editing ? `${GROUP_NAMES[f.group]} · ${monthLabel}` : monthLabel} icon={GROUP_ICON[f.group]} color={GROUP_COLOR[f.group]} onClose={onClose} onSubmit={submit}
      footer={(
        <>
          {editing && <button type="button" disabled={busy} title="Remover" aria-label="Remover" style={{ ...secondary, ...big, color: RED, padding: '0 12px' }} onClick={remove}><Trash2 size={15} /></button>}
          {editing && f.group !== 'income' && <button type="button" style={{ ...secondary, ...big }} onClick={() => onDuplicate(f)}><Copy size={14} /> Duplicar</button>}
          <button type="button" style={{ ...secondary, ...big, marginLeft: 'auto' }} onClick={onClose}>Cancelar</button>
          <button type="submit" disabled={busy} style={{ ...primary, ...big }}>Salvar</button>
        </>
      )}>
      {!editing && (
        <Segmented value={f.group} onChange={g => setF(v => ({ ...v, group: g as Group, category: CATEGORIES[g as Group][0], recurring: g === 'fixed' }))}
          options={[{ id: 'variable', label: 'Custo variável' }, { id: 'fixed', label: 'Custo fixo' }, { id: 'income', label: 'Receita' }]} />
      )}
      <Field title="Nome"><input autoFocus={!editing} style={field} value={f.name} onChange={set('name')} required placeholder={f.group === 'variable' ? 'Ex.: campanha de dezembro' : f.group === 'fixed' ? 'Ex.: Claude Code (conta 3)' : 'Ex.: implantação'} /></Field>

      <div style={{ display: 'flex', flexDirection: 'column', gap: 10, padding: 14, borderRadius: 16, border: '1px solid var(--adm-border)', background: 'var(--adm-bg-input)' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <span style={{ ...title, fontSize: '1.1rem', color: 'var(--adm-text-muted)' }}>{usd ? 'US$' : 'R$'}</span>
          <input aria-label="Valor" value={f.amount} onChange={set('amount')} inputMode="decimal" placeholder="0,00" style={{ flex: 1, minWidth: 0, border: 'none', outline: 'none', background: 'transparent', color: 'var(--adm-text-title)', fontSize: '1.9rem', fontWeight: 800, fontFamily: 'inherit' }} />
          {!brlOnly && <span style={{ width: 160, flexShrink: 0 }}><Segmented value={f.currency} onChange={v => setF(x => ({ ...x, currency: v as 'BRL' | 'USD' }))} options={[{ id: 'BRL', label: 'Real' }, { id: 'USD', label: 'Dólar' }]} /></span>}
        </div>
        {usd && (
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, borderTop: '1px solid var(--adm-border)', paddingTop: 10, flexWrap: 'wrap' }}>
            <span style={muted}>Em reais, aproximado</span>
            <input aria-label="Valor aproximado em reais" value={f.approx_brl} onChange={set('approx_brl')} inputMode="decimal" placeholder={suggestion ? suggestion.toFixed(2).replace('.', ',') : '0,00'} style={{ ...field, width: 130, background: 'var(--adm-bg-card)' }} />
            {suggestion != null && (
              <button type="button" onClick={() => setF(v => ({ ...v, approx_brl: suggestion.toFixed(2).replace('.', ',') }))} style={{ background: 'none', border: 'none', padding: 0, cursor: 'pointer', color: 'var(--adm-accent)', fontSize: '0.76rem', fontWeight: 700, fontFamily: 'inherit' }}>
                Usar cotação de hoje ({money(dollar)}): {money(suggestion)}
              </button>
            )}
          </div>
        )}
      </div>

      <div style={two}>
        <Field title="Categoria"><Select value={f.category} onChange={set('category')} style={field}>{[...new Set([...CATEGORIES[f.group], f.category])].map(c => <option key={c} value={c}>{c}</option>)}</Select></Field>
        <Field title="Vence no dia"><input style={field} value={f.due_day} onChange={set('due_day')} inputMode="numeric" placeholder="1 a 31" /></Field>
      </div>
      {fixed && !editing && (
        <Field title="Repete"><Segmented value={f.frequency} onChange={v => setF(x => ({ ...x, frequency: v }))} options={[{ id: 'monthly', label: 'Todo mês' }, { id: 'annual', label: 'Uma vez por ano' }]} /></Field>
      )}
      {f.group !== 'income' && (
        <div style={two}>
          <Field title="E-mail de acesso (nunca a senha)"><input style={field} value={f.account_label} onChange={set('account_label')} placeholder="conta@empresa.com" /></Field>
          <Field title="Forma de pagamento"><input style={field} value={f.payment_method} onChange={set('payment_method')} placeholder="Cartão, Pix, boleto" /></Field>
        </div>
      )}
      <Field title="Observação"><input style={field} value={f.notes} onChange={set('notes')} /></Field>
      {f.paid_at && (
        <div style={two}>
          <Field title={f.group === 'income' ? 'Valor recebido (R$)' : 'Valor pago (R$)'}><input style={field} value={f.paid_brl} onChange={set('paid_brl')} inputMode="decimal" /></Field>
          <Field title="Data"><DateField value={f.paid_at} onChange={set('paid_at')} style={field} /></Field>
        </div>
      )}
    </Dialog>
  );
};

/** Só aparece quando não há valor em reais para marcar direto. */
const PayDialog: React.FC<{ entry: SaasEntry; run: Run; onClose: () => void }> = ({ entry, run, onClose }) => {
  const [value, setValue] = useState('');
  const [date, setDate] = useState(today());
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const v = parseMoney(value);
    if (!Number.isFinite(v) || v <= 0 || !date) { toast.error('Informe o valor em reais e a data.'); return; }
    if (await run(() => platformService.payEntry(entry.id, { paid_at: date, paid_brl: v }), entry.direction === 'in' ? 'Recebido.' : 'Pago.')) onClose();
  };
  return (
    <Dialog title={entry.direction === 'in' ? 'Quanto entrou?' : 'Quanto foi pago?'} subtitle={entry.name} icon={<Check size={20} />} color="#10B981" width={420} onClose={onClose} onSubmit={submit}
      footer={(
        <>
          <button type="button" style={{ ...secondary, ...big, marginLeft: 'auto' }} onClick={onClose}>Cancelar</button>
          <button type="submit" style={{ ...primary, ...big }}><Check size={14} /> Confirmar</button>
        </>
      )}>
      <Field title="Valor em reais"><input autoFocus style={{ ...field, fontSize: '1.5rem', fontWeight: 800 }} value={value} onChange={e => setValue(e.target.value)} inputMode="decimal" placeholder="0,00" /></Field>
      <Field title="Data"><DateField value={date} onChange={e => setDate(e.target.value)} style={field} /></Field>
    </Dialog>
  );
};

/** Ações rápidas de uma conta aberta pelo calendário. */
const QuickDialog: React.FC<{ entry: SaasEntry; onClose: () => void; onToggle: () => void; onEdit: () => void }> = ({ entry, onClose, onToggle, onEdit }) => (
  <Dialog title={entry.name} subtitle={[entry.category, entry.account_label].filter(Boolean).join(' · ')} icon={GROUP_ICON[entry.direction === 'in' ? 'income' : entry.kind]} color={GROUP_COLOR[entry.direction === 'in' ? 'income' : entry.kind]} width={400} onClose={onClose}
    footer={(
      <>
        <button type="button" style={{ ...secondary, ...big }} onClick={onEdit}>Editar</button>
        {entry.paid_at
          ? <button type="button" style={{ ...secondary, ...big, marginLeft: 'auto' }} onClick={onToggle}><RotateCcw size={14} /> Desfazer pagamento</button>
          : <button type="button" style={{ ...primary, ...big, marginLeft: 'auto', background: '#10B981', borderColor: '#10B981' }} onClick={onToggle}><Check size={15} /> {entry.direction === 'in' ? 'Marcar como recebido' : 'Marcar como pago'}</button>}
      </>
    )}>
    <div style={{ textAlign: 'center', padding: '6px 0' }}>
      <div style={{ ...title, fontSize: '2rem' }}>{entry.paid_at ? money(entry.paid_brl) : entry.amount == null ? 'Sem valor' : money(entry.amount, entry.currency)}</div>
      {!entry.paid_at && entry.currency === 'USD' && entry.approx_brl != null && <div style={muted}>aproximadamente {money(entry.approx_brl)}</div>}
      <div style={{ marginTop: 10 }}>
        {entry.paid_at ? <Pill color={GREEN}>{entry.direction === 'in' ? 'Recebido' : 'Pago'} em {shortDay(entry.paid_at)}</Pill>
          : entry.due_date ? <Pill color={entry.due_date < today() ? RED : AMBER}>{entry.due_date < today() ? 'Venceu' : 'Vence'} em {shortDay(entry.due_date)}</Pill>
          : <Pill color="#94A3B8">Sem vencimento</Pill>}
      </div>
    </div>
  </Dialog>
);

/* ───────────── Seção Financeiro ───────────── */
const COLUMNS = 'minmax(200px, 1fr) 90px 150px 130px';

export const PlatformFinance: React.FC = () => {
  const [cursor, setCursor] = useState(() => ({ y: Number(today().slice(0, 4)), m: Number(today().slice(5, 7)) - 1 }));
  const [tab, setTab] = useState('list');
  const [sheet, setSheet] = useState<SaasFinanceSheet | null>(null);
  const [year, setYear] = useState<SaasFinanceLine[]>([]);
  const [failed, setFailed] = useState(false);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [paying, setPaying] = useState<SaasEntry | null>(null);
  const [quick, setQuick] = useState<SaasEntry | null>(null);
  const dollar = useDollar();

  const month = `${cursor.y}-${String(cursor.m + 1).padStart(2, '0')}-01`;
  const monthLabel = `${new Date(cursor.y, cursor.m, 1).toLocaleDateString('pt-BR', { month: 'long' })}/${String(cursor.y).slice(2)}`;
  const move = (n: number) => setCursor(c => { const d = new Date(c.y, c.m + n, 1); return { y: d.getFullYear(), m: d.getMonth() }; });

  const reload = useCallback(async () => {
    const [s, y] = await Promise.all([platformService.financeMonth(month), platformService.financeYear(cursor.y)]);
    if (s) setSheet(s);
    if (y) setYear(y);
    setFailed(!s || !y);
  }, [month, cursor.y]);
  useEffect(() => { void reload(); }, [reload]);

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

  if (!sheet) return <Loading failed={failed} />;

  const groupOf = (e: SaasEntry): Group => (e.direction === 'in' ? 'income' : e.kind);
  const of = (g: Group) => sheet.entries.filter(e => groupOf(e) === g);
  const paidOf = (g: Group) => of(g).reduce((a, e) => a + (e.paid_at ? e.paid_brl || 0 : 0), 0);

  const received = sheet.received.reduce((a, r) => a + r.amount, 0);
  const expected = sheet.expected.reduce((a, r) => a + r.amount, 0);
  const planned: Record<Group, number> = {
    income: received + expected + of('income').reduce((a, e) => a + inBrl(e), 0),
    fixed: of('fixed').reduce((a, e) => a + inBrl(e), 0),
    variable: of('variable').reduce((a, e) => a + inBrl(e), 0),
  };
  const done: Record<Group, number> = { income: received + paidOf('income'), fixed: paidOf('fixed'), variable: paidOf('variable') };
  const result = planned.income - planned.fixed - planned.variable;
  const resultDone = done.income - done.fixed - done.variable;
  const noValue = sheet.entries.filter(e => !e.paid_at && (e.amount == null || (e.currency === 'USD' && e.approx_brl == null))).length;

  /** Um clique: paga direto com o valor em reais conhecido; sem ele, pergunta. */
  const toggle = (e: SaasEntry) => {
    setQuick(null);
    if (e.paid_at) { void run(() => platformService.payEntry(e.id, {}), 'Voltou para pendente.'); return; }
    const value = inBrl(e);
    if (value > 0) { void run(() => platformService.payEntry(e.id, { paid_at: today(), paid_brl: value }), `${e.direction === 'in' ? 'Recebido' : 'Pago'}: ${money(value)}.`); return; }
    setPaying(e);
  };

  const rowStyle: React.CSSProperties = { display: 'grid', gridTemplateColumns: COLUMNS, alignItems: 'center', gap: 14, padding: '11px 18px', borderTop: '1px solid var(--adm-border)', minWidth: 620 };
  const status = (ok: boolean, incoming: boolean, onClick?: () => void, date?: string | null, name?: string) => (
    <button type="button" disabled={!onClick} onClick={ev => { ev.stopPropagation(); onClick?.(); }} title={ok && onClick ? 'Clique para desfazer' : undefined} aria-label={`${ok ? 'Desfazer pagamento de' : 'Pagar'} ${name || ''}`}
      style={{ justifySelf: 'end', display: 'inline-flex', alignItems: 'center', gap: 6, height: 30, padding: '0 12px', borderRadius: 999, fontSize: '0.74rem', fontWeight: 800, fontFamily: 'inherit', cursor: onClick ? 'pointer' : 'default', whiteSpace: 'nowrap', border: `1px solid ${ok ? 'transparent' : 'var(--adm-border)'}`, background: ok ? 'color-mix(in srgb, #10B981 16%, transparent)' : 'transparent', color: ok ? '#10B981' : 'var(--adm-text-title)' }}>
      {ok && <Check size={13} />}
      {ok ? `${incoming ? 'Recebido' : 'Pago'}${date ? ` ${shortDay(date)}` : ''}` : onClick ? (incoming ? 'Receber' : 'Marcar pago') : 'Previsto'}
    </button>
  );
  const amountCell = (e: SaasEntry) => (
    <span style={{ textAlign: 'right' }}>
      {e.paid_at ? <span style={{ ...title, fontSize: '0.9rem' }}>{money(e.paid_brl)}</span>
        : e.amount == null ? <span style={{ fontSize: '0.76rem', color: AMBER, fontWeight: 700 }}>definir valor</span>
        : <span style={{ ...title, fontSize: '0.9rem' }}>{money(e.amount, e.currency)}</span>}
      {e.currency === 'USD' && !e.paid_at && e.amount != null && (
        <span style={{ display: 'block', fontSize: '0.7rem', color: e.approx_brl == null ? AMBER : 'var(--adm-text-muted)' }}>{e.approx_brl == null ? 'falta o valor em R$' : `≈ ${money(e.approx_brl)}`}</span>
      )}
    </span>
  );

  const row = (e: SaasEntry) => {
    const late = !e.paid_at && e.due_date && e.due_date < today();
    return (
      <div key={e.id} role="button" tabIndex={0} onClick={() => setDraft(toDraft(e))} onKeyDown={k => { if (k.key === 'Enter') setDraft(toDraft(e)); }} style={{ ...rowStyle, cursor: 'pointer' }}>
        <span style={{ minWidth: 0 }}>
          <span style={{ ...title, display: 'block', fontSize: '0.86rem', fontWeight: 700 }}>{e.name}</span>
          <span style={{ ...muted, display: 'block', fontSize: '0.72rem', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{[e.account_label, e.category, e.frequency === 'annual' ? 'anual' : null, e.notes].filter(Boolean).join(' · ')}</span>
        </span>
        <span style={{ fontSize: '0.8rem', fontWeight: 700, color: late ? RED : e.due_date ? 'var(--adm-text-body)' : 'var(--adm-text-muted)' }}>{e.due_date ? shortDay(e.due_date) : '—'}</span>
        {amountCell(e)}
        {status(Boolean(e.paid_at), e.direction === 'in', () => toggle(e), e.paid_at, e.name)}
      </div>
    );
  };

  const section = (g: Group, add: string) => {
    const subs = g === 'income' ? [...sheet.received.map(r => ({ ...r, ok: true })), ...sheet.expected.map(r => ({ ...r, ok: false }))] : [];
    const empty = of(g).length === 0 && subs.length === 0;
    return (
      <div style={{ ...card, padding: 0, overflowX: 'auto' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '14px 18px' }}>
          <span style={{ width: 30, height: 30, borderRadius: 9, display: 'grid', placeItems: 'center', background: `color-mix(in srgb, ${GROUP_COLOR[g]} 16%, transparent)`, color: GROUP_COLOR[g] }}>{g === 'fixed' ? <Repeat size={15} /> : g === 'variable' ? <Megaphone size={15} /> : <ArrowDownCircle size={15} />}</span>
          <span style={{ ...title, fontSize: '0.95rem' }}>{GROUP_NAMES[g]}</span>
          <span style={{ ...title, color: 'var(--adm-text-muted)', fontSize: '0.85rem' }}>{money(planned[g])}</span>
          <button type="button" style={{ ...secondary, marginLeft: 'auto' }} onClick={() => setDraft(newDraft(g))}><Plus size={14} /> {add}</button>
        </div>
        {!empty && (
          <div style={{ ...rowStyle, padding: '7px 18px' }}>
            {['Descrição', 'Vence', 'Valor', 'Situação'].map((h, i) => <span key={h} style={{ ...label, fontSize: '0.62rem', textAlign: i > 1 ? 'right' : 'left' }}>{h}</span>)}
          </div>
        )}
        {subs.map(r => (
          <div key={`${r.ok}-${r.id}`} style={rowStyle}>
            <span>
              <span style={{ ...title, display: 'block', fontSize: '0.86rem', fontWeight: 700 }}>{r.name}</span>
              <span style={{ ...muted, display: 'block', fontSize: '0.72rem' }}>Mensalidade (lançada em Clientes)</span>
            </span>
            <span style={{ fontSize: '0.8rem', fontWeight: 700 }}>{shortDay(r.date)}</span>
            <span style={{ ...title, textAlign: 'right', fontSize: '0.9rem' }}>{money(r.amount)}</span>
            {status(r.ok, true)}
          </div>
        ))}
        {of(g).map(row)}
        {empty && <div style={{ ...muted, padding: '12px 18px', borderTop: '1px solid var(--adm-border)' }}>Nada lançado neste mês.</div>}
      </div>
    );
  };

  const kpi = (name: string, value: number, real: number, color?: string) => (
    <div style={{ flex: '1 1 170px', minWidth: 0 }}>
      <div style={label}>{name}</div>
      <div style={{ fontSize: '1.5rem', fontWeight: 800, color: color || 'var(--adm-text-title)', marginTop: 4 }}>{money(value)}</div>
      <div style={muted}>realizado {money(real)}</div>
    </div>
  );

  /* calendário: semanas começando no domingo */
  const lead = new Date(cursor.y, cursor.m, 1).getDay();
  const length = new Date(cursor.y, cursor.m + 1, 0).getDate();
  const cells = Array.from({ length: Math.ceil((lead + length) / 7) * 7 }, (_, i) => (i < lead || i >= lead + length ? 0 : i - lead + 1));
  const shownValue = (e: SaasEntry) => (inBrl(e) ? money(inBrl(e)) : e.amount ? money(e.amount, e.currency) : 'sem valor');
  const dated = [
    ...sheet.entries.filter(e => e.due_date).map(e => ({ key: e.id, date: e.due_date!, name: e.name, value: shownValue(e), incoming: e.direction === 'in', ok: Boolean(e.paid_at), entry: e as SaasEntry | null })),
    ...sheet.received.map(r => ({ key: `r${r.id}`, date: r.date, name: r.name, value: money(r.amount), incoming: true, ok: true, entry: null })),
    ...sheet.expected.map(r => ({ key: `e${r.id}`, date: r.date, name: r.name, value: money(r.amount), incoming: true, ok: false, entry: null })),
  ];
  const undated = sheet.entries.filter(e => !e.due_date);

  /* DRE do ano */
  const sum = (grp: Group, m: number, category?: string) => year.filter(l => l.group === grp && l.month === m && (!category || l.category === category)).reduce((a, l) => a + l.planned, 0);
  const categories = (grp: Group) => [...new Set(year.filter(l => l.group === grp).map(l => l.category))].sort();
  const months = Array.from({ length: 12 }, (_, i) => i + 1);
  const dreRow = (name: string, values: number[], style?: 'total' | 'result' | 'percent') => (
    <tr key={`${name}-${style || ''}`} style={{ borderTop: '1px solid var(--adm-border)', background: style === 'result' ? 'var(--adm-bg-input)' : undefined }}>
      <td style={{ position: 'sticky', left: 0, background: style === 'result' ? 'var(--adm-bg-input)' : 'var(--adm-bg-card)', padding: style ? '8px 10px' : '6px 10px 6px 24px', whiteSpace: 'nowrap', fontWeight: style ? 800 : 500, color: style ? 'var(--adm-text-title)' : 'var(--adm-text-body)' }}>{name}</td>
      {[...values, style === 'percent' ? NaN : values.reduce((a, b) => a + b, 0)].map((v, i) => (
        <td key={i} style={{ padding: '6px 8px', textAlign: 'right', whiteSpace: 'nowrap', fontWeight: style || i === 12 ? 800 : 500, background: i === cursor.m ? 'color-mix(in srgb, var(--adm-accent) 10%, transparent)' : undefined, color: style === 'result' && v < 0 ? RED : style ? 'var(--adm-text-title)' : 'var(--adm-text-body)' }}>
          {Number.isNaN(v) || v === 0 ? <span style={{ color: 'var(--adm-text-muted)' }}>—</span> : style === 'percent' ? `${v.toFixed(0)}%` : v.toLocaleString('pt-BR', { maximumFractionDigits: 0 })}
        </td>
      ))}
    </tr>
  );
  const totals = (g: Group) => months.map(m => sum(g, m));
  const results = months.map(m => sum('income', m) - sum('fixed', m) - sum('variable', m));

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 10 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
          <button type="button" aria-label="Mês anterior" style={iconBtn} onClick={() => move(-1)}><ChevronLeft size={16} /></button>
          <MonthYearSwitcher year={cursor.y} month={cursor.m} onChange={(y, m) => setCursor({ y, m })} style={{ fontSize: '1.05rem', color: 'var(--adm-text-title)', minWidth: 170 }} />
          <button type="button" aria-label="Próximo mês" style={iconBtn} onClick={() => move(1)}><ChevronRight size={16} /></button>
        </div>
        <Tabs value={tab} onChange={setTab} tabs={[{ id: 'list', label: 'Lançamentos' }, { id: 'calendar', label: 'Calendário' }, { id: 'dre', label: 'DRE do ano' }]} />
        {dollar && <span style={{ ...muted, marginLeft: 'auto' }}>Dólar hoje: <strong style={title}>{money(dollar)}</strong></span>}
        <button type="button" style={{ ...primary, ...big, marginLeft: dollar ? 0 : 'auto' }} onClick={() => setDraft(newDraft('variable'))}><Plus size={15} /> Lançar</button>
      </div>

      <div style={{ ...card, display: 'flex', flexWrap: 'wrap', gap: 18 }}>
        {kpi('Receita', planned.income, done.income)}
        {kpi('Custos fixos', planned.fixed, done.fixed)}
        {kpi('Custos variáveis', planned.variable, done.variable)}
        {kpi('Resultado do mês', result, resultDone, result < 0 ? RED : result > 0 ? GREEN : undefined)}
      </div>
      {noValue > 0 && (
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: '0.78rem', color: AMBER, fontWeight: 700 }}>
          <AlertTriangle size={14} /> {noValue} lançamento(s) sem valor em reais ainda não entram na soma. Clique na linha para preencher.
        </div>
      )}

      {tab === 'list' && (
        <>
          {section('income', 'Receita avulsa')}
          {section('fixed', 'Custo fixo')}
          {section('variable', 'Custo variável')}
        </>
      )}

      {tab === 'calendar' && (
        <div style={{ ...card, padding: 10, overflowX: 'auto' }}>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, minmax(120px, 1fr))', gap: 6 }}>
            {['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'].map(d => <div key={d} style={{ ...label, textAlign: 'center', padding: 4 }}>{d}</div>)}
            {cells.map((n, i) => {
              const date = `${month.slice(0, 8)}${String(n).padStart(2, '0')}`;
              const items = n ? dated.filter(x => x.date === date) : [];
              return (
                <div key={i} style={{ minHeight: 104, borderRadius: 12, padding: 6, display: 'flex', flexDirection: 'column', gap: 4, border: n ? `1px solid ${date === today() ? 'var(--adm-accent)' : 'var(--adm-border)'}` : '1px solid transparent' }}>
                  {n > 0 && (
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                      <span style={{ ...muted, fontSize: '0.72rem', fontWeight: 800, color: date === today() ? 'var(--adm-accent)' : undefined }}>{n}</span>
                      <button type="button" title={`Lançar no dia ${n}`} aria-label={`Lançar no dia ${n}`} onClick={() => setDraft(newDraft('variable', String(n)))} style={{ ...iconBtn, width: 20, height: 20, borderRadius: 6, border: 'none', background: 'transparent', color: 'var(--adm-text-muted)' }}><Plus size={13} /></button>
                    </div>
                  )}
                  {items.map(x => {
                    const color = x.ok ? '#10B981' : !x.incoming && x.date < today() ? '#EF4444' : x.incoming ? IN_COLOR : OUT_COLOR;
                    return (
                      <button key={x.key} type="button" disabled={!x.entry} onClick={() => x.entry && setQuick(x.entry)} title={`${x.name}: ${x.value}`}
                        style={{ border: 'none', borderRadius: 8, padding: '5px 7px', textAlign: 'left', cursor: x.entry ? 'pointer' : 'default', background: `color-mix(in srgb, ${color} 15%, transparent)`, color: 'var(--adm-text-title)', fontSize: '0.69rem', fontFamily: 'inherit' }}>
                        <span style={{ display: 'flex', alignItems: 'center', gap: 4, fontWeight: 800, color }}>{x.ok && <Check size={11} />}<span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{x.name}</span></span>
                        <span style={{ color: 'var(--adm-text-body)' }}>{x.value}</span>
                      </button>
                    );
                  })}
                </div>
              );
            })}
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 14, margin: '10px 4px 0', ...muted, fontSize: '0.72rem' }}>
            {[['A pagar', OUT_COLOR], ['Atrasado', '#EF4444'], ['A receber', IN_COLOR], ['Pago ou recebido', '#10B981']].map(([k, c]) => (
              <span key={k} style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}><span style={{ width: 8, height: 8, borderRadius: 3, background: c }} />{k}</span>
            ))}
          </div>
          {undated.length > 0 && (
            <div style={{ marginTop: 12, display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center' }}>
              <span style={muted}>Sem dia de vencimento (clique para definir):</span>
              {undated.map(e => <button key={e.id} type="button" style={{ ...secondary, height: 26, fontSize: '0.72rem' }} onClick={() => setDraft(toDraft(e))}>{e.name}</button>)}
            </div>
          )}
        </div>
      )}

      {tab === 'dre' && (
        <div style={{ ...card, padding: 0, overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.78rem' }}>
            <thead>
              <tr>
                <th style={{ position: 'sticky', left: 0, background: 'var(--adm-bg-card)', textAlign: 'left', padding: 10, ...label }}>{cursor.y} (R$)</th>
                {[...MONTHS, 'Total'].map((m, i) => (
                  <th key={m} style={{ ...label, textAlign: 'right', padding: '10px 8px', background: i === cursor.m ? 'color-mix(in srgb, var(--adm-accent) 10%, transparent)' : undefined }}>
                    {i < 12 ? <button type="button" onClick={() => { setCursor(c => ({ ...c, m: i })); setTab('list'); }} style={{ ...label, background: 'none', border: 'none', padding: 0, cursor: 'pointer' }}>{m}</button> : m}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {dreRow('Receita total', totals('income'), 'total')}
              {categories('income').map(c => dreRow(c, months.map(m => sum('income', m, c))))}
              {dreRow('(-) Custos fixos', totals('fixed'), 'total')}
              {categories('fixed').map(c => dreRow(c, months.map(m => sum('fixed', m, c))))}
              {dreRow('(-) Custos variáveis', totals('variable'), 'total')}
              {categories('variable').map(c => dreRow(c, months.map(m => sum('variable', m, c))))}
              {dreRow('(=) Resultado', results, 'result')}
              {dreRow('Margem', months.map((m, i) => (sum('income', m) ? (results[i] / sum('income', m)) * 100 : 0)), 'percent')}
            </tbody>
          </table>
          <div style={{ ...muted, padding: 10 }}>Mostra o previsto de cada mês; o que já foi pago entra pelo valor pago. Clique no mês para abrir os lançamentos.</div>
        </div>
      )}

      {draft && (
        <EntryDialog key={`${draft.id}-${draft.name}-${draft.due_day}`} draft={draft} month={month} monthLabel={monthLabel} dollar={dollar} run={run} onClose={() => setDraft(null)}
          onDuplicate={d => setDraft({ ...d, id: '', name: `${d.name} (cópia)`, account_label: '', paid_at: '', paid_brl: '', recurring: d.group === 'fixed' })} />
      )}
      {quick && <QuickDialog entry={quick} onClose={() => setQuick(null)} onToggle={() => toggle(quick)} onEdit={() => { setDraft(toDraft(quick)); setQuick(null); }} />}
      {paying && <PayDialog entry={paying} run={run} onClose={() => setPaying(null)} />}
    </div>
  );
};
