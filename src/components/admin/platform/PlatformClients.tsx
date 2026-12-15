// Central de Gestão > Clientes: quem assina o F5, em qual plano, quanto paga e o que já entrou (lançado à mão).
import React, { useCallback, useEffect, useState } from 'react';
import { ArrowLeft, ExternalLink, Loader2, Plus, Search, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import {
  platformService, type SaasClient, type SaasPackage, type SaasPlan, type SaasStatus,
} from '../../../services/platformService';
import { Checkbox, DateField, Select } from '../../ui';
import { AccessEditor, ClientAccessCard, type Features } from './PlatformAccess';
import { AMBER, GREEN, Pill, RED, Table, Tabs, card, iconBtn, label, muted } from './platformUi';

const STATUS: Record<SaasStatus, { text: string; color: string }> = {
  trial: { text: 'Teste', color: '#7C3AED' },
  active: { text: 'Ativa', color: GREEN },
  overdue: { text: 'Em atraso', color: AMBER },
  suspended: { text: 'Suspensa', color: RED },
  canceled: { text: 'Cancelada', color: '#6B7280' },
};
const CYCLES = { monthly: 'Mensal', semiannual: 'Semestral', annual: 'Anual' };
const CYCLE_MONTHS = { monthly: 1, semiannual: 6, annual: 12 };
const NICHES = { eventos: 'Eventos', esquadrias: 'Esquadrias', advocacia: 'Advocacia', outros: 'Outro' };
const PACKAGES: Record<SaasPackage, string> = { completo: 'Completo (eventos)', servicos: 'Serviços' };

const money = (v: number | null | undefined) => Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const day = (v: string | null) => (v ? v.split('-').reverse().join('/') : '—');
const today = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' });
const addMonths = (date: string, months: number) => {
  const [y, m, d] = date.split('-').map(Number);
  const last = new Date(y, m - 1 + months + 1, 0).getDate();
  return new Date(y, m - 1 + months, Math.min(d, last)).toLocaleDateString('en-CA');
};
/** Aceita "1.234,56" e "1234.56". */
const parseMoney = (v: string) => Number(v.includes(',') ? v.replace(/\./g, '').replace(',', '.') : v);
const isLate = (c: SaasClient) => Boolean(c.next_due_date && c.next_due_date < today() && c.status !== 'canceled');

const field: React.CSSProperties = {
  width: '100%', padding: '9px 12px', borderRadius: 10, border: '1px solid var(--adm-border)', background: 'var(--adm-bg-input)',
  color: 'var(--adm-text-title)', fontSize: '0.84rem', fontFamily: 'inherit', outline: 'none',
};
const primary: React.CSSProperties = { ...iconBtn, width: 'auto', padding: '0 14px', gap: 6, fontSize: '0.8rem', fontWeight: 700, background: 'var(--adm-accent)', color: '#fff', borderColor: 'var(--adm-accent)' };
const secondary: React.CSSProperties = { ...iconBtn, width: 'auto', padding: '0 12px', gap: 6, fontSize: '0.8rem', fontWeight: 700 };
const grid: React.CSSProperties = { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 12 };

const Field: React.FC<{ title: string; children: React.ReactNode }> = ({ title, children }) => (
  <div style={{ display: 'flex', flexDirection: 'column', gap: 6, minWidth: 0 }}>
    <span style={label}>{title}</span>
    {children}
  </div>
);

type Form = Record<string, string>;
const toForm = (c: SaasClient): Form => ({
  company_name: c.company_name || c.name, document: c.document || '', phone: c.phone || '', plan_id: c.plan_id || '',
  niche: c.niche || 'eventos', status: c.status || 'active', cycle: c.cycle || 'monthly', amount: c.amount ? String(c.amount).replace('.', ',') : '',
  next_due_date: c.next_due_date || '', subdomain: c.subdomain || '', contract_url: c.contract_url || '',
  seller_name: c.seller_name || '', referrer_name: c.referrer_name || '', notes: c.notes || '',
});

const ClientDetail: React.FC<{ client: SaasClient; plans: SaasPlan[]; onBack: () => void; onChanged: () => Promise<void> }> = ({ client, plans, onBack, onChanged }) => {
  const [form, setForm] = useState<Form>(() => toForm(client));
  const [pay, setPay] = useState<Form>({ amount: client.amount ? String(client.amount).replace('.', ',') : '', paid_at: today(), notes: '' });
  const [advance, setAdvance] = useState(Boolean(client.next_due_date));
  const [busy, setBusy] = useState(false);
  const set = (k: string) => (e: { target: { value: string } }) => setForm(f => ({ ...f, [k]: e.target.value }));
  const nextDue = client.next_due_date ? addMonths(client.next_due_date, CYCLE_MONTHS[client.cycle || 'monthly']) : '';

  const run = async (action: () => Promise<void>, done: string) => {
    setBusy(true);
    try {
      await action();
      await onChanged();
      toast.success(done);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Não foi possível salvar.');
    } finally {
      setBusy(false);
    }
  };

  const save = (e: React.FormEvent) => {
    e.preventDefault();
    const amount = form.amount ? parseMoney(form.amount) : 0;
    if (!Number.isFinite(amount) || amount < 0) { toast.error('Valor inválido.'); return; }
    void run(() => platformService.saveClient(client.master_id, { ...form, amount }), 'Cadastro salvo.');
  };

  const addPayment = (e: React.FormEvent) => {
    e.preventDefault();
    const amount = parseMoney(pay.amount);
    if (!Number.isFinite(amount) || amount <= 0 || !pay.paid_at) { toast.error('Informe o valor e a data.'); return; }
    void run(async () => {
      await platformService.addPayment(client.master_id, { ...pay, amount, next_due_date: advance && nextDue ? nextDue : '' });
      if (advance && nextDue) setForm(f => ({ ...f, next_due_date: nextDue }));
      setPay(p => ({ ...p, notes: '' }));
    }, 'Pagamento lançado.');
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div>
        <button type="button" onClick={onBack} style={secondary}><ArrowLeft size={14} /> Clientes</button>
      </div>

      <form onSubmit={save} style={{ ...card, display: 'flex', flexDirection: 'column', gap: 14 }}>
        <div style={{ fontWeight: 800, color: 'var(--adm-text-title)' }}>{client.name} <span style={muted}>· {client.email}</span></div>
        <div style={grid}>
          <Field title="Empresa"><input style={field} value={form.company_name} onChange={set('company_name')} required /></Field>
          <Field title="CNPJ ou CPF"><input style={field} value={form.document} onChange={set('document')} /></Field>
          <Field title="WhatsApp"><input style={field} value={form.phone} onChange={set('phone')} /></Field>
          <Field title="Plano">
            <Select value={form.plan_id} onChange={set('plan_id')} placeholder="Escolha o plano">
              {plans.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
            </Select>
          </Field>
          <Field title="Nicho">
            <Select value={form.niche} onChange={set('niche')}>{Object.entries(NICHES).map(([v, t]) => <option key={v} value={v}>{t}</option>)}</Select>
          </Field>
          <Field title="Situação">
            <Select value={form.status} onChange={set('status')}>{Object.entries(STATUS).map(([v, s]) => <option key={v} value={v}>{s.text}</option>)}</Select>
          </Field>
          <Field title="Cobrança">
            <Select value={form.cycle} onChange={set('cycle')}>{Object.entries(CYCLES).map(([v, t]) => <option key={v} value={v}>{t}</option>)}</Select>
          </Field>
          <Field title="Valor por cobrança (R$)"><input style={field} inputMode="decimal" value={form.amount} onChange={set('amount')} placeholder="0,00" /></Field>
          <Field title="Próximo vencimento"><DateField style={field} value={form.next_due_date} onChange={set('next_due_date')} /></Field>
          <Field title="Endereço (subdomínio)"><input style={field} value={form.subdomain} onChange={set('subdomain')} placeholder="nome-da-empresa" /></Field>
          <Field title="Vendido por"><input style={field} value={form.seller_name} onChange={set('seller_name')} /></Field>
          <Field title="Indicado por"><input style={field} value={form.referrer_name} onChange={set('referrer_name')} /></Field>
        </div>
        <Field title="Link do contrato assinado (https)">
          <div style={{ display: 'flex', gap: 8 }}>
            <input style={field} type="url" value={form.contract_url} onChange={set('contract_url')} placeholder="https://" />
            {client.contract_url && <a href={client.contract_url} target="_blank" rel="noreferrer" style={{ ...secondary, textDecoration: 'none' }}><ExternalLink size={14} /> Abrir</a>}
          </div>
        </Field>
        <Field title="Observações"><textarea style={{ ...field, resize: 'vertical' }} rows={3} value={form.notes} onChange={set('notes')} /></Field>
        <div style={muted}>A situação é um registro. Marcar como suspensa ainda não bloqueia o acesso do cliente.</div>
        <div><button type="submit" disabled={busy} style={primary}>{busy && <Loader2 size={14} className="animate-spin" />} Salvar cadastro</button></div>
      </form>

      <ClientAccessCard masterId={client.master_id} refresh={`${client.registered}-${client.plan_id}`} />

      <div style={{ ...card, display: 'flex', flexDirection: 'column', gap: 14 }}>
        <div style={{ fontWeight: 800, color: 'var(--adm-text-title)' }}>Pagamentos recebidos</div>
        {!client.registered ? <div style={muted}>Salve o cadastro antes de lançar pagamentos.</div> : (
          <form onSubmit={addPayment} style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div style={grid}>
              <Field title="Valor (R$)"><input style={field} inputMode="decimal" value={pay.amount} onChange={e => setPay(p => ({ ...p, amount: e.target.value }))} placeholder="0,00" /></Field>
              <Field title="Recebido em"><DateField style={field} value={pay.paid_at} onChange={e => setPay(p => ({ ...p, paid_at: e.target.value }))} required /></Field>
              <Field title="Observação"><input style={field} value={pay.notes} onChange={e => setPay(p => ({ ...p, notes: e.target.value }))} placeholder="Pix, referência..." /></Field>
            </div>
            {nextDue && <Checkbox checked={advance} onChange={e => setAdvance(e.target.checked)} label={`Passar o próximo vencimento para ${day(nextDue)}`} />}
            <div><button type="submit" disabled={busy} style={primary}><Plus size={14} /> Lançar pagamento</button></div>
          </form>
        )}
        <Table
          head={['Data', 'Valor', 'Observação', 'Lançado por', '']}
          empty="Nenhum pagamento lançado."
          rows={client.payments.map(p => [
            day(p.paid_at), money(p.amount), p.notes || '—', p.created_by || '—',
            <button key={p.id} type="button" title="Excluir lançamento" style={iconBtn} disabled={busy}
              onClick={() => { if (window.confirm(`Excluir o lançamento de ${money(p.amount)}?`)) void run(() => platformService.deletePayment(p.id), 'Lançamento excluído.'); }}>
              <Trash2 size={14} />
            </button>,
          ])}
        />
      </div>
    </div>
  );
};

const NewClient: React.FC<{ plans: SaasPlan[]; onDone: (masterId: string | null) => void }> = ({ plans, onDone }) => {
  const [form, setForm] = useState<Form>({ company_name: '', name: '', email: '', plan_id: '', niche: 'eventos' });
  const [busy, setBusy] = useState(false);
  const set = (k: string) => (e: { target: { value: string } }) => setForm(f => ({ ...f, [k]: e.target.value }));
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.plan_id) { toast.error('Escolha o plano.'); return; }
    setBusy(true);
    try {
      const id = await platformService.createClient(form as { email: string; name: string; company_name: string; plan_id: string; niche: string });
      toast.success(`Conta criada. O convite foi enviado para ${form.email}.`);
      onDone(id);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Não foi possível criar a conta.');
      setBusy(false);
    }
  };
  return (
    <form onSubmit={submit} style={{ ...card, display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div style={{ fontWeight: 800, color: 'var(--adm-text-title)' }}>Novo cliente</div>
      <div style={grid}>
        <Field title="Empresa"><input style={field} value={form.company_name} onChange={set('company_name')} required /></Field>
        <Field title="Responsável"><input style={field} value={form.name} onChange={set('name')} required /></Field>
        <Field title="E-mail de acesso"><input style={field} type="email" value={form.email} onChange={set('email')} required /></Field>
        <Field title="Plano">
          <Select value={form.plan_id} onChange={set('plan_id')} placeholder="Escolha o plano">
            {plans.filter(p => p.active).map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
          </Select>
        </Field>
        <Field title="Nicho">
          <Select value={form.niche} onChange={set('niche')}>{Object.entries(NICHES).map(([v, t]) => <option key={v} value={v}>{t}</option>)}</Select>
        </Field>
      </div>
      <div style={muted}>Ao criar, o responsável recebe um e-mail para definir a senha. A conta entra como Master, vazia e separada das demais. O plano define os módulos e limites; depois de criar, dá para ajustar só para este cliente.</div>
      <div style={{ display: 'flex', gap: 8 }}>
        <button type="submit" disabled={busy} style={primary}>{busy && <Loader2 size={14} className="animate-spin" />} Criar e enviar convite</button>
        <button type="button" style={secondary} onClick={() => onDone(null)}>Cancelar</button>
      </div>
    </form>
  );
};

const Plans: React.FC<{ plans: SaasPlan[]; onChanged: () => Promise<void> }> = ({ plans, onChanged }) => {
  const [edit, setEdit] = useState<(Form & { white_label: string; active: string }) | null>(null);
  const [features, setFeatures] = useState<Features>({});
  const [busy, setBusy] = useState(false);
  const open = (p?: SaasPlan) => { setFeatures(p?.features || {}); setEdit({
    id: p?.id || '', name: p?.name || '', package: p?.package || 'servicos', price_monthly: p ? String(p.price_monthly).replace('.', ',') : '',
    white_label: p?.white_label ? '1' : '', active: !p || p.active ? '1' : '',
  }); };
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!edit) return;
    const price = edit.price_monthly ? parseMoney(edit.price_monthly) : 0;
    if (!Number.isFinite(price) || price < 0) { toast.error('Valor inválido.'); return; }
    setBusy(true);
    try {
      const planId = await platformService.savePlan({ id: edit.id, name: edit.name, package: edit.package as SaasPackage, price_monthly: price, white_label: Boolean(edit.white_label), active: Boolean(edit.active) });
      await platformService.savePlanFeatures(planId, features);
      await onChanged();
      setEdit(null);
      toast.success('Plano salvo.');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Não foi possível salvar o plano.');
    } finally {
      setBusy(false);
    }
  };
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div><button type="button" style={primary} onClick={() => open()}><Plus size={14} /> Novo plano</button></div>
      {edit && (
        <form onSubmit={save} style={{ ...card, display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div style={grid}>
            <Field title="Nome"><input style={field} value={edit.name} onChange={e => setEdit({ ...edit, name: e.target.value })} required /></Field>
            <Field title="Pacote de módulos">
              <Select value={edit.package} onChange={e => setEdit({ ...edit, package: e.target.value })}>{Object.entries(PACKAGES).map(([v, t]) => <option key={v} value={v}>{t}</option>)}</Select>
            </Field>
            <Field title="Valor mensal de tabela (R$)"><input style={field} inputMode="decimal" value={edit.price_monthly} onChange={e => setEdit({ ...edit, price_monthly: e.target.value })} placeholder="0,00" /></Field>
          </div>
          <AccessEditor value={features} base={{}} packageName={edit.package as SaasPackage} baseName="pacote" onChange={setFeatures} />
          <Checkbox checked={Boolean(edit.white_label)} onChange={e => setEdit({ ...edit, white_label: e.target.checked ? '1' : '' })} label="Inclui marca própria (white label)" />
          <Checkbox checked={Boolean(edit.active)} onChange={e => setEdit({ ...edit, active: e.target.checked ? '1' : '' })} label="Disponível para novos clientes" />
          <div style={{ display: 'flex', gap: 8 }}>
            <button type="submit" disabled={busy} style={primary}>Salvar plano</button>
            <button type="button" style={secondary} onClick={() => setEdit(null)}>Cancelar</button>
          </div>
        </form>
      )}
      <div style={card}>
        <Table
          head={['Plano', 'Pacote', 'Mensal', 'Marca própria', 'Clientes', '']}
          rows={plans.map(p => [
            <span key="n">{p.name}{!p.active && <span style={muted}> · fora de venda</span>}</span>,
            PACKAGES[p.package], money(p.price_monthly), p.white_label ? 'Sim' : 'Não', p.accounts,
            <button key="e" type="button" style={secondary} onClick={() => open(p)}>Editar</button>,
          ])}
        />
      </div>
    </div>
  );
};

export const PlatformClients: React.FC = () => {
  const [tab, setTab] = useState('clients');
  const [clients, setClients] = useState<SaasClient[]>([]);
  const [plans, setPlans] = useState<SaasPlan[]>([]);
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);

  const load = useCallback(async () => {
    const [c, p] = await Promise.all([platformService.clients(), platformService.plans()]);
    setClients(c);
    setPlans(p);
    setLoading(false);
  }, []);
  useEffect(() => { void load(); }, [load]);

  if (loading) return <div style={muted}><Loader2 size={16} className="animate-spin" /></div>;

  const selected = clients.find(c => c.master_id === open);
  if (selected) return <ClientDetail key={selected.master_id} client={selected} plans={plans} onBack={() => setOpen(null)} onChanged={load} />;

  const shown = clients.filter(c => `${c.company_name || ''} ${c.name} ${c.email}`.toLowerCase().includes(query.toLowerCase()));
  const monthly = clients.filter(c => c.status === 'active' || c.status === 'overdue').reduce((a, c) => a + Number(c.amount || 0) / CYCLE_MONTHS[c.cycle || 'monthly'], 0);
  const month = today().slice(0, 7);
  const received = clients.flatMap(c => c.payments).filter(p => p.paid_at.startsWith(month)).reduce((a, p) => a + Number(p.amount), 0);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div style={grid}>
        {[['Clientes', clients.length], ['Receita mensal equivalente', money(monthly)], ['Recebido neste mês', money(received)], ['Vencidos', clients.filter(isLate).length]].map(([k, v]) => (
          <div key={String(k)} style={card}><div style={label}>{k}</div><div style={{ fontSize: '1.4rem', fontWeight: 800, color: 'var(--adm-text-title)' }}>{v}</div></div>
        ))}
      </div>
      <div><Tabs tabs={[{ id: 'clients', label: 'Clientes' }, { id: 'plans', label: 'Planos' }]} value={tab} onChange={setTab} /></div>

      {tab === 'plans' ? <Plans plans={plans} onChanged={load} /> : (
        <>
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
            <div style={{ position: 'relative', width: 320, maxWidth: '100%' }}>
              <Search size={14} color="var(--adm-text-muted)" style={{ position: 'absolute', left: 12, top: 12 }} />
              <input style={{ ...field, paddingLeft: 34 }} value={query} onChange={e => setQuery(e.target.value)} placeholder="Buscar cliente..." />
            </div>
            <button type="button" style={primary} onClick={() => setCreating(true)}><Plus size={14} /> Novo cliente</button>
          </div>
          {creating && <NewClient plans={plans} onDone={id => { setCreating(false); if (id) { void load().then(() => setOpen(id)); } }} />}
          <div style={card}>
            <Table
              head={['Cliente', 'Plano', 'Situação', 'Valor', 'Vencimento', '']}
              empty="Nenhum cliente encontrado."
              rows={shown.map(c => [
                <div key="c"><div style={{ fontWeight: 700, color: 'var(--adm-text-title)' }}>{c.company_name || c.name}</div><div style={muted}>{c.email}</div></div>,
                c.plan_name || <span key="p" style={muted}>Sem plano</span>,
                c.status ? <Pill key="s" color={STATUS[c.status].color}>{STATUS[c.status].text}</Pill> : <span key="s" style={muted}>Sem cadastro</span>,
                c.amount ? `${money(c.amount)} · ${CYCLES[c.cycle || 'monthly']}` : '—',
                <span key="d" style={{ color: isLate(c) ? RED : undefined, fontWeight: isLate(c) ? 800 : undefined }}>{day(c.next_due_date)}</span>,
                <button key="o" type="button" style={secondary} onClick={() => setOpen(c.master_id)}>Abrir</button>,
              ])}
            />
          </div>
        </>
      )}
    </div>
  );
};
