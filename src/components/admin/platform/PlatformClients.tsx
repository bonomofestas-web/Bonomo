// Central de Gestão > Clientes: quem assina o F5, em qual plano, quanto paga e o que já entrou.
import React, { useCallback, useEffect, useState } from 'react';
import { ArrowLeft, Ban, Check, ExternalLink, FileSignature, Loader2, Pencil, Plus, Search, Trash2, Users } from 'lucide-react';
import { toast } from 'sonner';
import {
  platformService, type SaasCharge, type SaasClient, type SaasCycle, type SaasPlan,
} from '../../../services/platformService';
import { DateField, Select } from '../../ui';
import { SEGMENTS } from '../../../utils/entitlements';
import { maskPhoneInput } from '../../../utils/phoneFormatter';
import { ClientAccessCard } from './PlatformAccess';
import { PostSaleModePicker } from '../PostSaleModePicker';
import { postSaleModeService, type PostSaleMode } from '../../../services/postSaleModeService';
import { NewClientWizard, planPrice } from './PlatformNewClient';
import {
  AMBER, Dialog, Empty, Field, GREEN, PageHeader, Pill, RED, Stat, Table, Tabs, card, dayBr, field, grid, h2, iconBtn, maskDocument, money, moneyInput,
  muted, parseMoney, primary, secondary, textarea, todayBr, validDocument,
} from './platformUi';

const STATUS = { active: 'Ativa', trial: 'Teste (sem cobrança)', suspended: 'Suspensa', canceled: 'Cancelada' };
const CYCLES: Record<SaasCycle, string> = { monthly: 'Mensal', semiannual: 'Semestral', annual: 'Anual' };
const CYCLE_MONTHS: Record<SaasCycle, number> = { monthly: 1, semiannual: 6, annual: 12 };
const METHODS = { pix: 'Pix', boleto: 'Boleto', cartao: 'Cartão', transferencia: 'Transferência', dinheiro: 'Dinheiro' };

/** Situação mostrada: o que o cliente está vivendo agora vale mais que o campo gravado. */
const situation = (c: SaasClient) => {
  if (!c.registered) return { text: 'Sem cadastro', color: '#94A3B8' };
  if (c.status === 'canceled') return { text: 'Cancelada', color: '#94A3B8' };
  if (c.billing?.state === 'blocked') return { text: 'Bloqueada', color: RED };
  if (c.billing?.state === 'warning') return { text: c.billing.reason === 'overdue' ? 'Em atraso' : 'Suspensa', color: AMBER };
  if (c.status === 'trial') return { text: 'Teste', color: '#7C3AED' };
  return { text: 'Ativa', color: GREEN };
};

const run = async (action: () => Promise<void>, done: string, after: () => Promise<void>, setBusy: (v: boolean) => void) => {
  setBusy(true);
  try {
    await action();
    await after();
    toast.success(done);
    return true;
  } catch (e) {
    toast.error(e instanceof Error ? e.message : 'Não foi possível salvar.');
    return false;
  } finally {
    setBusy(false);
  }
};

const Charges: React.FC<{ client: SaasClient; onChanged: () => Promise<void> }> = ({ client, onChanged }) => {
  const [busy, setBusy] = useState(false);
  const [all, setAll] = useState(false);
  const [pay, setPay] = useState<{ charge: SaasCharge; amount: string; paid_at: string; method: string; notes: string } | null>(null);
  const [edit, setEdit] = useState<{ charge: SaasCharge; amount: string; due_date: string } | null>(null);
  const today = todayBr();
  const late = client.charges.filter(c => c.status === 'open' && c.due_date < today);
  const upcoming = client.charges.filter(c => c.status === 'open' && c.due_date >= today);
  const shown = all ? client.charges : [...late, ...upcoming.slice(0, 3)];

  const confirmPay = async () => {
    if (!pay) return;
    const amount = parseMoney(pay.amount);
    if (!Number.isFinite(amount) || amount <= 0 || !pay.paid_at) { toast.error('Informe o valor e a data.'); return; }
    if (await run(() => platformService.payCharge(pay.charge.id, { amount, paid_at: pay.paid_at, method: pay.method, notes: pay.notes }), 'Baixa registrada.', onChanged, setBusy)) setPay(null);
  };
  const confirmEdit = async () => {
    if (!edit) return;
    const amount = parseMoney(edit.amount);
    if (!Number.isFinite(amount) || amount <= 0 || !edit.due_date) { toast.error('Informe o valor e o vencimento.'); return; }
    if (await run(() => platformService.updateCharge(edit.charge.id, { amount, due_date: edit.due_date }), 'Cobrança alterada.', onChanged, setBusy)) setEdit(null);
  };

  return (
    <div style={{ ...card, display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
        <span style={{ ...h2, flex: 1 }}>Cobranças</span>
        {client.charges.length > 0 && <button type="button" style={secondary} onClick={() => setAll(v => !v)}>{all ? 'Ver só as em aberto' : `Ver todas (${client.charges.length})`}</button>}
      </div>
      <Table
        head={['Vencimento', 'Valor', 'Situação', '']}
        align={['left', 'left', 'left', 'right']}
        empty="Nenhuma cobrança. Informe o primeiro vencimento e o valor em Plano e cobrança."
        rows={shown.map(c => {
          const overdue = c.status === 'open' && c.due_date < today;
          return [
            dayBr(c.due_date), money(c.amount),
            c.status === 'paid' ? <Pill key="s" color={GREEN}>Paga em {dayBr(c.paid_at)}</Pill>
              : c.status === 'canceled' ? <Pill key="s" color="#94A3B8">Cancelada</Pill>
                : overdue ? <Pill key="s" color={RED}>Vencida</Pill> : <Pill key="s" color={AMBER}>Em aberto</Pill>,
            c.status === 'open' ? (
              <span key="a" style={{ display: 'inline-flex', gap: 6 }}>
                <button type="button" style={secondary} disabled={busy} onClick={() => setPay({ charge: c, amount: moneyInput(c.amount), paid_at: today, method: 'pix', notes: '' })}><Check size={13} /> Dar baixa</button>
                <button type="button" style={iconBtn} title="Alterar valor ou data" aria-label="Alterar valor ou data" disabled={busy} onClick={() => setEdit({ charge: c, amount: moneyInput(c.amount), due_date: c.due_date })}><Pencil size={13} /></button>
                <button type="button" style={iconBtn} title="Cancelar cobrança" aria-label="Cancelar cobrança" disabled={busy}
                  onClick={() => { if (window.confirm(`Cancelar a cobrança de ${dayBr(c.due_date)}?`)) void run(() => platformService.updateCharge(c.id, { status: 'canceled' }), 'Cobrança cancelada.', onChanged, setBusy); }}><Ban size={13} /></button>
              </span>
            ) : c.status === 'canceled' ? (
              <button key="r" type="button" style={secondary} disabled={busy} onClick={() => void run(() => platformService.updateCharge(c.id, { status: 'open' }), 'Cobrança reaberta.', onChanged, setBusy)}>Reabrir</button>
            ) : null,
          ];
        })}
      />

      {pay && (
        <Dialog title="Dar baixa" sub={`Cobrança de ${dayBr(pay.charge.due_date)}`} onClose={() => setPay(null)}
          footer={<><button type="button" style={secondary} onClick={() => setPay(null)}>Cancelar</button><button type="button" style={primary} disabled={busy} onClick={() => void confirmPay()}>Confirmar pagamento</button></>}>
          <Field title="Valor recebido (R$)"><input style={field} inputMode="decimal" value={pay.amount} onChange={e => setPay({ ...pay, amount: e.target.value })} autoFocus /></Field>
          <Field title="Recebido em"><DateField style={field} value={pay.paid_at} onChange={e => setPay({ ...pay, paid_at: e.target.value })} /></Field>
          <Field title="Forma"><Select value={pay.method} onChange={e => setPay({ ...pay, method: e.target.value })}>{Object.entries(METHODS).map(([v, t]) => <option key={v} value={v}>{t}</option>)}</Select></Field>
          <Field title="Observação"><input style={field} value={pay.notes} onChange={e => setPay({ ...pay, notes: e.target.value })} /></Field>
        </Dialog>
      )}
      {edit && (
        <Dialog title="Alterar cobrança" onClose={() => setEdit(null)}
          footer={<><button type="button" style={secondary} onClick={() => setEdit(null)}>Cancelar</button><button type="button" style={primary} disabled={busy} onClick={() => void confirmEdit()}>Salvar</button></>}>
          <Field title="Valor (R$)"><input style={field} inputMode="decimal" value={edit.amount} onChange={e => setEdit({ ...edit, amount: e.target.value })} /></Field>
          <Field title="Vencimento"><DateField style={field} value={edit.due_date} onChange={e => setEdit({ ...edit, due_date: e.target.value })} /></Field>
        </Dialog>
      )}
    </div>
  );
};

type Form = Record<string, string>;
const toForm = (c: SaasClient): Form => ({
  company_name: c.company_name || c.name, document: c.document || '', phone: c.phone || '', plan_id: c.plan_id || '',
  niche: !c.niche || c.niche === 'eventos' ? 'eventos' : 'servicos',
  status: c.status === 'overdue' || !c.status ? 'active' : c.status, cycle: c.cycle || 'monthly',
  amount: moneyInput(c.amount), discount_pct: moneyInput(c.discount_pct), billing_start: c.billing_start || '',
  contract_url: c.contract_url || '', seller_name: c.seller_name || '', referrer_name: c.referrer_name || '', notes: c.notes || '',
});

const ClientDetail: React.FC<{ client: SaasClient; plans: SaasPlan[]; onBack: () => void; onChanged: () => Promise<void> }> = ({ client, plans, onBack, onChanged }) => {
  const [form, setForm] = useState<Form>(() => toForm(client));
  const [busy, setBusy] = useState(false);
  const [extra, setExtra] = useState<{ amount: string; paid_at: string; notes: string } | null>(null);
  const set = (k: string) => (e: { target: { value: string } }) => setForm(f => ({ ...f, [k]: e.target.value }));
  const plan = plans.find(p => p.id === form.plan_id);
  const state = situation(client);
  const [tab, setTab] = useState<'billing' | 'plan' | 'register' | 'access' | 'payments'>(client.registered ? 'billing' : 'register');
  const show = (t: string): React.CSSProperties => (tab === t ? {} : { display: 'none' });
  const [saleMode, setSaleMode] = useState<PostSaleMode | null>(null);
  useEffect(() => { void postSaleModeService.ofAccount(client.master_id).then(setSaleMode); }, [client.master_id]);
  const totalPaid = client.payments.reduce((a, p) => a + Number(p.amount), 0);
  const openCharges = client.charges.filter(c => c.status === 'open');
  const overdueCount = openCharges.filter(c => c.due_date < todayBr()).length;

  const save = (e: React.FormEvent) => {
    e.preventDefault();
    const amount = form.amount ? parseMoney(form.amount) : 0;
    const discount = form.discount_pct ? parseMoney(form.discount_pct) : 0;
    if (!Number.isFinite(amount) || amount < 0) { toast.error('Valor inválido.'); return; }
    if (!Number.isFinite(discount) || discount < 0 || discount > 100) { toast.error('O desconto vai de 0 a 100.'); return; }
    if (form.document && !validDocument(form.document)) { toast.error('O CNPJ ou CPF não confere.'); return; }
    void run(() => platformService.saveClient(client.master_id, { ...form, amount, discount_pct: discount }), 'Cadastro salvo.', onChanged, setBusy);
  };

  const usePlanPrice = () => {
    const discount = form.discount_pct ? parseMoney(form.discount_pct) : 0;
    const value = Math.round(planPrice(plan, form.cycle as SaasCycle) * (100 - (discount || 0))) / 100;
    setForm(f => ({ ...f, amount: moneyInput(value) }));
  };

  const addPayment = async () => {
    if (!extra) return;
    const amount = parseMoney(extra.amount);
    if (!Number.isFinite(amount) || amount <= 0 || !extra.paid_at) { toast.error('Informe o valor e a data.'); return; }
    if (await run(() => platformService.addPayment(client.master_id, { ...extra, amount }), 'Pagamento lançado.', onChanged, setBusy)) setExtra(null);
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div style={{ ...card, display: 'flex', flexDirection: 'column', gap: 16 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
          <button type="button" onClick={onBack} style={secondary}><ArrowLeft size={14} /> Clientes</button>
          <div style={{ flex: 1, minWidth: 200 }}>
            <div style={{ ...h2, fontSize: '1.25rem' }}>{client.company_name || client.name}</div>
            <div style={muted}>{client.name} · {client.email}</div>
          </div>
          <Pill color={state.color}>{state.text}</Pill>
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: 12 }}>
          {([
            ['Plano', client.plan_name || 'Sem plano', undefined],
            ['Valor', client.amount ? `${money(client.amount)} · ${CYCLES[client.cycle || 'monthly'].toLowerCase()}` : 'Sem cobrança', undefined],
            ['Próximo vencimento', client.next_due_date ? dayBr(client.next_due_date) : '—', overdueCount ? RED : undefined],
            ['Já recebido', money(totalPaid), GREEN],
          ] as Array<[string, string, string | undefined]>).map(([k, v, tone]) => (
            <div key={k} style={{ border: '1px solid var(--adm-border)', borderRadius: 14, padding: '10px 14px' }}>
              <div style={{ ...muted, fontSize: '0.7rem', fontWeight: 800, textTransform: 'uppercase', letterSpacing: '.05em' }}>{k}</div>
              <div style={{ fontWeight: 800, fontSize: '1.05rem', color: tone || 'var(--adm-text-title)', marginTop: 3 }}>{v}</div>
            </div>
          ))}
        </div>
        {overdueCount > 0 && <div style={{ color: RED, fontWeight: 700, fontSize: '0.84rem' }}>{overdueCount} {overdueCount === 1 ? 'cobrança vencida' : 'cobranças vencidas'}: dê a baixa na aba Cobranças quando o pagamento chegar.</div>}
        <Tabs value={tab} onChange={id => setTab(id as typeof tab)} tabs={[
          { id: 'billing', label: 'Cobranças' }, { id: 'plan', label: 'Plano' }, { id: 'register', label: 'Cadastro' }, { id: 'access', label: 'Acesso' }, { id: 'payments', label: 'Pagamentos' },
        ]} />
      </div>

      <form onSubmit={save} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        <div style={{ ...card, display: 'flex', flexDirection: 'column', gap: 14, ...show('register') }}>
          <span style={h2}>Cadastro</span>
          <div style={grid}>
            <Field title="Empresa"><input style={field} value={form.company_name} onChange={set('company_name')} required /></Field>
            <Field title="CNPJ ou CPF"><input style={field} inputMode="numeric" value={form.document} onChange={e => setForm(f => ({ ...f, document: maskDocument(e.target.value) }))} /></Field>
            <Field title="WhatsApp"><input style={field} inputMode="tel" value={form.phone} onChange={e => setForm(f => ({ ...f, phone: maskPhoneInput(e.target.value) }))} /></Field>
            <Field title="Tipo de negócio">
              <Select value={form.niche} onChange={set('niche')}>{Object.entries(SEGMENTS).map(([v, t]) => <option key={v} value={v}>{t}</option>)}</Select>
            </Field>
            <Field title="Vendido por"><input style={field} value={form.seller_name} onChange={set('seller_name')} /></Field>
            <Field title="Indicado por"><input style={field} value={form.referrer_name} onChange={set('referrer_name')} /></Field>
          </div>
          <Field title="Link do contrato assinado (https)">
            <div style={{ display: 'flex', gap: 8 }}>
              <input style={field} type="url" value={form.contract_url} onChange={set('contract_url')} placeholder="https://" />
              {client.contract_url && <a href={client.contract_url} target="_blank" rel="noreferrer" style={{ ...secondary, textDecoration: 'none' }}><ExternalLink size={14} /> Abrir</a>}
            </div>
          </Field>
          <Field title="Observações"><textarea style={textarea} rows={3} value={form.notes} onChange={set('notes')} /></Field>
        </div>

        <div style={{ ...card, display: 'flex', flexDirection: 'column', gap: 14, ...show('plan') }}>
          <span style={h2}>Plano e cobrança</span>
          <div style={grid}>
            <Field title="Plano">
              <Select value={form.plan_id} onChange={set('plan_id')} placeholder="Escolha o plano">
                {plans.filter(p => p.active || p.id === client.plan_id).map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
              </Select>
            </Field>
            <Field title="Situação" hint={form.status === 'suspended' ? 'O cliente vê um aviso e é bloqueado em 7 dias.' : form.status === 'canceled' ? 'O acesso é bloqueado ao salvar.' : undefined}>
              <Select value={form.status} onChange={set('status')}>{Object.entries(STATUS).map(([v, t]) => <option key={v} value={v}>{t}</option>)}</Select>
            </Field>
            <Field title="Ciclo">
              <Select value={form.cycle} onChange={set('cycle')}>{Object.entries(CYCLES).map(([v, t]) => <option key={v} value={v}>{t}</option>)}</Select>
            </Field>
            <Field title="Desconto (%)"><input style={field} inputMode="decimal" value={form.discount_pct} onChange={set('discount_pct')} placeholder="0" /></Field>
            <Field title="Valor por cobrança (R$)" hint={plan ? <button type="button" onClick={usePlanPrice} style={{ background: 'none', border: 'none', padding: 0, cursor: 'pointer', color: 'var(--adm-accent)', fontWeight: 700, fontSize: '0.7rem' }}>Calcular pelo plano, com o desconto</button> : undefined}>
              <input style={field} inputMode="decimal" value={form.amount} onChange={set('amount')} placeholder="0,00" />
            </Field>
            <Field title="Primeiro vencimento" hint="Em branco: sem cobranças, avisos ou bloqueio."><DateField style={field} value={form.billing_start} onChange={set('billing_start')} /></Field>
          </div>
        </div>

        <div style={tab === 'plan' || tab === 'register' ? {} : { display: 'none' }}><button type="submit" disabled={busy} style={primary}>{busy && <Loader2 size={14} className="animate-spin" />} Salvar alterações</button></div>
      </form>

      <div style={{ ...card, display: 'flex', flexDirection: 'column', gap: 12, ...show('plan') }}>
        <div>
          <span style={h2}>Venda e pós-venda</span>
          <div style={muted}>O que acontece quando um lead vira venda neste espaço. Vale para as vendas novas, em todos os negócios.</div>
        </div>
        {saleMode ? <PostSaleModePicker value={saleMode} onChange={m => { if (window.confirm('Trocar o formato de venda desta conta? Vale só para as vendas novas.')) void run(() => postSaleModeService.setOfAccount(client.master_id, m).then(() => setSaleMode(m)), 'Formato atualizado.', async () => undefined, setBusy); }} disabled={busy} /> : <Loader2 size={16} className="animate-spin" />}
      </div>

      {client.registered && <div style={show('billing')}><Charges client={client} onChanged={onChanged} /></div>}

      <div style={show('access')}><ClientAccessCard masterId={client.master_id} refresh={`${client.registered}-${client.plan_id}`} /></div>

      {client.registered && (
        <div style={{ ...card, display: 'flex', flexDirection: 'column', gap: 12, ...show('payments') }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <span style={{ ...h2, flex: 1 }}>Pagamentos recebidos</span>
            <button type="button" style={secondary} onClick={() => setExtra({ amount: '', paid_at: todayBr(), notes: '' })}><Plus size={14} /> Pagamento avulso</button>
          </div>
          <Table
            head={['Data', 'Valor', 'Observação', 'Lançado por', '']}
            empty="Nenhum pagamento lançado."
            rows={client.payments.map(p => [
              dayBr(p.paid_at), money(p.amount), p.notes || '—', p.created_by || '—',
              <button key={p.id} type="button" title="Excluir lançamento" aria-label="Excluir lançamento" style={iconBtn} disabled={busy}
                onClick={() => { if (window.confirm(`Excluir o lançamento de ${money(p.amount)}?`)) void run(() => platformService.deletePayment(p.id), 'Lançamento excluído.', onChanged, setBusy); }}>
                <Trash2 size={14} />
              </button>,
            ])}
          />
          {extra && (
            <Dialog title="Pagamento avulso" sub="Para o que não é uma cobrança da lista (implantação, extra)." onClose={() => setExtra(null)}
              footer={<><button type="button" style={secondary} onClick={() => setExtra(null)}>Cancelar</button><button type="button" style={primary} disabled={busy} onClick={() => void addPayment()}>Lançar</button></>}>
              <Field title="Valor (R$)"><input style={field} inputMode="decimal" value={extra.amount} onChange={e => setExtra({ ...extra, amount: e.target.value })} autoFocus /></Field>
              <Field title="Recebido em"><DateField style={field} value={extra.paid_at} onChange={e => setExtra({ ...extra, paid_at: e.target.value })} /></Field>
              <Field title="Observação"><input style={field} value={extra.notes} onChange={e => setExtra({ ...extra, notes: e.target.value })} /></Field>
            </Dialog>
          )}
        </div>
      )}
    </div>
  );
};

export const PlatformClients: React.FC = () => {
  const [clients, setClients] = useState<SaasClient[] | null>(null);
  const [plans, setPlans] = useState<SaasPlan[]>([]);
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);

  const load = useCallback(async () => {
    const [c, p] = await Promise.all([platformService.clients(), platformService.plans()]);
    setPlans(p);
    setClients(c);
  }, []);
  useEffect(() => { void load(); }, [load]);
  const closeWizard = useCallback(() => setCreating(false), []);

  if (!clients) return <div style={muted}><Loader2 size={16} className="animate-spin" /></div>;

  const selected = clients.find(c => c.master_id === open);
  if (selected) return <ClientDetail key={selected.master_id} client={selected} plans={plans} onBack={() => setOpen(null)} onChanged={load} />;

  const shown = clients.filter(c => `${c.company_name || ''} ${c.name} ${c.email}`.toLowerCase().includes(query.toLowerCase()));
  const monthly = clients.filter(c => c.status === 'active' || c.status === 'overdue').reduce((a, c) => a + Number(c.amount || 0) / CYCLE_MONTHS[c.cycle || 'monthly'], 0);
  const month = todayBr().slice(0, 7);
  const received = clients.flatMap(c => c.payments).filter(p => p.paid_at.startsWith(month)).reduce((a, p) => a + Number(p.amount), 0);
  const late = clients.filter(c => c.status !== 'canceled' && c.billing && c.billing.state !== 'ok').length;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div style={{ ...grid, gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))' }}>
        <Stat title="Clientes" value={clients.length} icon={<Users size={13} />} />
        <Stat title="Receita mensal" value={money(monthly)} icon={<FileSignature size={13} />} sub="equivalente por mês" />
        <Stat title="Recebido neste mês" value={money(received)} icon={<Check size={13} />} tone={GREEN} />
        <Stat title="Com aviso ou bloqueio" value={late} icon={<Ban size={13} />} tone={late ? RED : undefined} />
      </div>

      <PageHeader sub={
        <div style={{ position: 'relative', width: 320, maxWidth: '100%' }}>
          <Search size={14} color="var(--adm-text-muted)" style={{ position: 'absolute', left: 12, top: 13 }} />
          <input style={{ ...field, paddingLeft: 34 }} value={query} onChange={e => setQuery(e.target.value)} placeholder="Buscar cliente..." />
        </div>
      }>
        <button type="button" style={primary} onClick={() => setCreating(true)}><Plus size={14} /> Novo cliente</button>
      </PageHeader>

      {shown.length === 0 ? <Empty icon={<FileSignature size={28} />} title="Nenhum cliente encontrado" /> : (
        <div style={card}>
          <Table
            head={['Cliente', 'Plano', 'Situação', 'Valor', 'Próximo vencimento', '']}
            align={['left', 'left', 'left', 'left', 'left', 'right']}
            rows={shown.map(c => {
              const s = situation(c);
              return [
                <div key="c"><div style={{ fontWeight: 700, color: 'var(--adm-text-title)' }}>{c.company_name || c.name}</div><div style={muted}>{c.email}</div></div>,
                c.plan_name || <span key="p" style={muted}>Sem plano</span>,
                <Pill key="s" color={s.color}>{s.text}</Pill>,
                c.amount ? `${money(c.amount)} · ${CYCLES[c.cycle || 'monthly']}` : '—',
                dayBr(c.next_due_date),
                <button key="o" type="button" style={secondary} onClick={() => setOpen(c.master_id)}>Abrir</button>,
              ];
            })}
          />
        </div>
      )}

      {creating && <NewClientWizard plans={plans} onClose={closeWizard} onCreated={id => { setCreating(false); void load().then(() => setOpen(id)); }} />}
    </div>
  );
};
