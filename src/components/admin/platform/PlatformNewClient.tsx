// Central de Gestão > Clientes: cadastro de cliente novo, uma pergunta por tela.
import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { ArrowLeft, ArrowRight, Briefcase, Check, Loader2, PartyPopper, X } from 'lucide-react';
import { toast } from 'sonner';
import { platformService, type SaasCycle, type SaasPlan } from '../../../services/platformService';
import { LIMITS, SEGMENTS, type Segment } from '../../../utils/entitlements';
import { maskPhoneInput } from '../../../utils/phoneFormatter';
import { DateField, Switch } from '../../ui';
import { RED, field, iconBtn, maskDocument, money, muted, num, parseMoney, primary, secondary, todayBr, dayBr, validDocument } from './platformUi';

const CYCLES: Record<SaasCycle, { text: string; months: number }> = {
  monthly: { text: 'Mensal', months: 1 }, semiannual: { text: 'Semestral', months: 6 }, annual: { text: 'Anual', months: 12 },
};
/** Preço de tabela do ciclo; sem preço próprio no plano, vale o mensal vezes os meses. */
export const planPrice = (p: SaasPlan | undefined, cycle: SaasCycle) => {
  if (!p) return 0;
  const own = cycle === 'annual' ? p.price_annual : cycle === 'semiannual' ? p.price_semiannual : p.price_monthly;
  return Number(own) || Number(p.price_monthly || 0) * CYCLES[cycle].months;
};

const big: React.CSSProperties = { ...field, height: 58, fontSize: '1.25rem', borderRadius: 14, padding: '0 18px' };
const choice = (on: boolean): React.CSSProperties => ({
  display: 'flex', flexDirection: 'column', gap: 6, textAlign: 'left', padding: 18, borderRadius: 16, cursor: 'pointer',
  border: `2px solid ${on ? 'var(--adm-accent)' : 'var(--adm-border)'}`, background: on ? 'var(--adm-accent-bg)' : 'var(--adm-bg-card)', color: 'var(--adm-text-body)',
});
const title: React.CSSProperties = { fontWeight: 800, color: 'var(--adm-text-title)', fontSize: '1rem' };

type StepId = 'company' | 'document' | 'name' | 'email' | 'phone' | 'segment' | 'plan' | 'test' | 'billing' | 'sales' | 'review';
const addDaysBr = (iso: string, days: number) => { const d = new Date(`${iso}T12:00:00`); d.setDate(d.getDate() + days); return d.toLocaleDateString('en-CA'); };
const STEPS: Array<{ id: StepId; q: string; help?: string }> = [
  { id: 'company', q: 'Qual é o nome da empresa?' },
  { id: 'document', q: 'CNPJ ou CPF', help: 'Opcional por enquanto. Se preencher, os dígitos são conferidos.' },
  { id: 'name', q: 'Quem é o responsável pela conta?' },
  { id: 'email', q: 'Qual o e-mail de acesso?', help: 'É para onde vai o convite para criar a senha.' },
  { id: 'phone', q: 'WhatsApp para contato', help: 'Opcional.' },
  { id: 'segment', q: 'Que tipo de negócio é?', help: 'Define o que o sistema mostra: funil, ficha do lead, venda e agendamento.' },
  { id: 'plan', q: 'Qual plano?' },
  { id: 'test', q: 'O cliente está em teste?', help: 'Em teste, o pacote escolhido vale até o prazo. Passado o prazo, a pessoa ainda entra e vê tudo, mas não consegue registrar nada até você ativar o plano.' },
  { id: 'billing', q: 'Como vai ser a cobrança?', help: 'O sistema gera as parcelas e você dá baixa em cada uma.' },
  { id: 'sales', q: 'Alguém vendeu ou indicou?', help: 'Opcional.' },
  { id: 'review', q: 'Confira antes de criar' },
];

export interface NewClientInitial { company?: string; document?: string; name?: string; email?: string; phone?: string }

export const NewClientWizard: React.FC<{ plans: SaasPlan[]; onClose: () => void; onCreated: (masterId: string) => void; initial?: NewClientInitial }> = ({ plans, onClose, onCreated, initial }) => {
  const [f, setF] = useState({
    company: initial?.company || '', document: initial?.document || '', name: initial?.name || '', email: initial?.email || '', phone: initial?.phone || '', segment: '' as Segment | '', plan: '', cycle: 'monthly' as SaasCycle,
    test: true, testDays: '7', charge: true, discount: '', start: todayBr(), seller: '', referrer: '',
  });
  const [index, setIndex] = useState(0);
  const [reached, setReached] = useState(0);
  const [busy, setBusy] = useState(false);
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF(x => ({ ...x, [k]: v }));
  const step = STEPS[index];
  const available = plans.filter(p => p.active);
  const plan = plans.find(p => p.id === f.plan);
  const discount = f.discount ? parseMoney(f.discount) : 0;
  const full = planPrice(plan, f.cycle);
  const amount = Math.max(0, Math.round(full * (100 - discount)) / 100);

  const problem = (id: StepId): string => {
    if (id === 'company' && !f.company.trim()) return 'Informe o nome da empresa.';
    if (id === 'document' && f.document && !validDocument(f.document)) return 'Este CNPJ ou CPF não confere. Corrija ou deixe em branco.';
    if (id === 'name' && !f.name.trim()) return 'Informe o responsável.';
    if (id === 'email' && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(f.email.trim())) return 'Informe um e-mail válido.';
    if (id === 'segment' && !f.segment) return 'Escolha o tipo de negócio.';
    if (id === 'plan' && !f.plan) return 'Escolha um plano.';
    if (id === 'test' && f.test && !(Number(f.testDays) >= 1 && Number(f.testDays) <= 365)) return 'O prazo do teste vai de 1 a 365 dias.';
    if (id === 'billing' && !f.test && (!Number.isFinite(discount) || discount < 0 || discount > 100)) return 'O desconto vai de 0 a 100.';
    if (id === 'billing' && !f.test && f.charge && !f.start) return 'Informe o primeiro vencimento.';
    return '';
  };

  const go = (i: number) => { setIndex(i); setReached(r => Math.max(r, i)); };
  const next = () => {
    const error = problem(step.id);
    if (error) { toast.error(error); return; }
    go(Math.min(STEPS.length - 1, index + 1));
  };

  const create = async () => {
    const broken = STEPS.findIndex(s => problem(s.id));
    if (broken >= 0) { go(broken); toast.error(problem(STEPS[broken].id)); return; }
    setBusy(true);
    let id = '';
    try {
      const niche = f.segment as Segment;
      id = await platformService.createClient({ email: f.email.trim(), name: f.name.trim(), company_name: f.company.trim(), plan_id: f.plan, niche });
      await platformService.saveClient(id, {
        company_name: f.company.trim(), document: f.document, phone: f.phone, plan_id: f.plan, niche, status: f.test ? 'trial' : 'active', cycle: f.cycle,
        amount: f.charge && !f.test ? amount : 0, discount_pct: discount, billing_start: f.charge && !f.test ? f.start : '', seller_name: f.seller, referrer_name: f.referrer,
      });
      if (f.test) await platformService.setTest(id, addDaysBr(todayBr(), Number(f.testDays)));
      toast.success(`Conta criada. O convite foi enviado para ${f.email.trim()}.`);
      onCreated(id);
    } catch (e) {
      const message = e instanceof Error ? e.message : 'Não foi possível criar a conta.';
      // a conta já existe: não repetir o convite, completar na ficha
      if (id) { toast.error(`Conta criada, mas o cadastro não foi salvo: ${message}. Complete na ficha.`); onCreated(id); return; }
      toast.error(message);
      setBusy(false);
    }
  };

  useEffect(() => {
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape' && !busy) onClose(); };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [busy, onClose]);

  const text = (k: 'company' | 'name' | 'email' | 'phone' | 'document' | 'seller', placeholder: string, extra?: React.InputHTMLAttributes<HTMLInputElement>, mask?: (v: string) => string) => (
    <input key={k} style={big} autoFocus placeholder={placeholder} value={f[k]} onChange={e => set(k, mask ? mask(e.target.value) : e.target.value)} {...extra} />
  );

  const rows: Array<[string, string, number]> = [
    ['Empresa', f.company || '—', 0], ['CNPJ ou CPF', f.document || 'Não informado', 1], ['Responsável', f.name || '—', 2], ['E-mail', f.email || '—', 3],
    ['WhatsApp', f.phone || 'Não informado', 4], ['Tipo de negócio', f.segment ? SEGMENTS[f.segment] : '—', 5], ['Plano', plan?.name || '—', 6],
    ['Cobrança', f.charge ? `${money(amount)} · ${CYCLES[f.cycle].text.toLowerCase()} · 1º vencimento ${dayBr(f.start)}` : 'Sem cobrança por enquanto', 7],
    ['Venda e indicação', [f.seller, f.referrer].filter(Boolean).join(' · ') || 'Não informado', 8],
  ];

  return createPortal(
    <div className="f5-no-sheet" role="dialog" aria-modal="true" aria-label="Novo cliente" style={{ position: 'fixed', inset: 0, zIndex: 1200, background: 'var(--adm-bg-app)', display: 'flex', flexDirection: 'column', paddingTop: 'env(safe-area-inset-top)' }}>
      <div style={{ height: 5, background: 'var(--adm-border)', flexShrink: 0 }}>
        <div style={{ height: '100%', width: `${((index + 1) / STEPS.length) * 100}%`, background: 'var(--adm-accent)', transition: 'width 0.25s ease' }} />
      </div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '14px 20px', flexShrink: 0 }}>
        <span style={title}>Novo cliente</span>
        <span style={{ ...muted, flex: 1 }}>{index + 1} de {STEPS.length}</span>
        <button type="button" onClick={onClose} disabled={busy} aria-label="Fechar" style={iconBtn}><X size={16} /></button>
      </div>

      <form
        onSubmit={e => { e.preventDefault(); if (step.id === 'review') void create(); else next(); }}
        style={{ flex: 1, minHeight: 0, overflowY: 'auto', display: 'flex', padding: '0 20px' }}
      >
        <div style={{ margin: 'auto', width: 'min(760px, 100%)', padding: '24px 0', display: 'flex', flexDirection: 'column', gap: 22 }}>
          <div>
            <h2 style={{ margin: 0, fontSize: 'clamp(1.5rem, 4vw, 2.2rem)', fontWeight: 800, letterSpacing: '-0.02em', color: 'var(--adm-text-title)' }}>{step.q}</h2>
            {step.help && <p style={{ ...muted, fontSize: '0.92rem', margin: '8px 0 0' }}>{step.help}</p>}
          </div>

          {step.id === 'company' && text('company', 'Nome da empresa', { autoComplete: 'off' })}
          {step.id === 'document' && <div>
            {text('document', '00.000.000/0000-00', { inputMode: 'numeric' }, maskDocument)}
            {f.document.replace(/\D/g, '').length >= 11 && !validDocument(f.document) && <div style={{ color: RED, fontSize: '0.8rem', marginTop: 8 }}>Os dígitos não conferem.</div>}
          </div>}
          {step.id === 'name' && text('name', 'Nome e sobrenome')}
          {step.id === 'email' && text('email', 'nome@empresa.com.br', { type: 'email', autoComplete: 'off' })}
          {step.id === 'phone' && text('phone', '(21) 99999-9999', { inputMode: 'tel' }, maskPhoneInput)}

          {step.id === 'segment' && <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: 14 }}>
            {([['eventos', <PartyPopper key="i" size={24} />, 'Funil de festas, data e tipo de evento, degustação, aniversariante e indicações.'],
              ['servicos', <Briefcase key="i" size={24} />, 'Funil de venda de serviço, reunião e visita, sem nada de festa.']] as Array<[Segment, React.ReactNode, string]>).map(([id, icon, about]) => (
              <button key={id} type="button" style={choice(f.segment === id)} onClick={() => { set('segment', id); go(index + 1); }}>
                <span style={{ color: 'var(--adm-accent)' }}>{icon}</span>
                <span style={title}>{SEGMENTS[id]}</span>
                <span style={muted}>{about}</span>
              </button>
            ))}
          </div>}

          {step.id === 'plan' && (available.length === 0 ? <div style={muted}>Nenhum plano à venda. Crie um em Planos e volte aqui.</div> : (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 14 }}>
              {available.map(p => (
                <button key={p.id} type="button" style={choice(f.plan === p.id)} onClick={() => set('plan', p.id)}>
                  <span style={{ ...title, display: 'flex', justifyContent: 'space-between', gap: 8 }}>{p.name}{f.plan === p.id && <Check size={18} color="var(--adm-accent)" />}</span>
                  <span style={{ fontSize: '1.4rem', fontWeight: 800, color: 'var(--adm-text-title)' }}>{money(p.price_monthly)}<span style={muted}> /mês</span></span>
                  {p.description && <span style={muted}>{p.description}</span>}
                  {LIMITS.map(l => <span key={l.id} style={{ ...muted, display: 'flex', justifyContent: 'space-between' }}><span>{l.label}</span><strong style={{ color: 'var(--adm-text-title)' }}>{p.features?.limits?.[l.id] == null ? 'Ilimitado' : num(p.features.limits[l.id])}</strong></span>)}
                </button>
              ))}
            </div>
          ))}

          {step.id === 'test' && <>
            <label style={{ display: 'flex', alignItems: 'center', gap: 12, fontWeight: 700 }}>
              <Switch checked={f.test} onChange={e => set('test', e.target.checked)} aria-label="Cliente em teste" />
              Cliente em período de teste
            </label>
            {f.test ? (
              <label style={{ display: 'flex', flexDirection: 'column', gap: 6, maxWidth: 240 }}><span style={muted}>Prazo do teste (dias)</span>
                <input style={field} inputMode="numeric" value={f.testDays} onChange={e => set('testDays', e.target.value.replace(/\D/g, ''))} placeholder="7" />
                <span style={muted}>Termina em {dayBr(addDaysBr(todayBr(), Number(f.testDays) || 0))}. O pacote escolhido no passo anterior vale até lá. Dá para estender na ficha da conta.</span></label>
            ) : <div style={muted}>A conta nasce ativa, com a cobrança do próximo passo.</div>}
          </>}
          {step.id === 'billing' && f.test && <div style={muted}>Conta em teste não gera cobrança. A cobrança é configurada na ficha quando o cliente ativar o plano.</div>}
          {step.id === 'billing' && !f.test && <>
            <label style={{ display: 'flex', alignItems: 'center', gap: 12, fontWeight: 700 }}>
              <Switch checked={f.charge} onChange={e => set('charge', e.target.checked)} aria-label="Gerar cobranças" />
              Gerar cobranças desta conta
            </label>
            {!f.charge ? <div style={muted}>A conta fica liberada, sem parcelas, avisos ou bloqueio. Dá para ligar depois na ficha.</div> : <>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 12 }}>
                {(Object.keys(CYCLES) as SaasCycle[]).map(c => (
                  <button key={c} type="button" style={choice(f.cycle === c)} onClick={() => set('cycle', c)}>
                    <span style={title}>{CYCLES[c].text}</span>
                    <span style={muted}>{money(planPrice(plan, c))}</span>
                  </button>
                ))}
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 12 }}>
                <label style={{ display: 'flex', flexDirection: 'column', gap: 6 }}><span style={muted}>Desconto (%)</span>
                  <input style={field} inputMode="decimal" value={f.discount} onChange={e => set('discount', e.target.value)} placeholder="0" /></label>
                <label style={{ display: 'flex', flexDirection: 'column', gap: 6 }}><span style={muted}>Primeiro vencimento</span>
                  <DateField style={field} value={f.start} onChange={e => set('start', e.target.value)} /></label>
              </div>
              <div style={{ ...title, fontSize: '1.15rem' }}>Cada parcela: {money(amount)}</div>
            </>}
          </>}

          {step.id === 'sales' && <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            {text('seller', 'Vendido por')}
            <input style={big} placeholder="Indicado por" value={f.referrer} onChange={e => set('referrer', e.target.value)} />
          </div>}

          {step.id === 'review' && <div style={{ border: '1px solid var(--adm-border)', borderRadius: 16, background: 'var(--adm-bg-card)' }}>
            {rows.map(([k, v, i]) => (
              <button key={k} type="button" onClick={() => go(i)} title="Editar" style={{ width: '100%', display: 'flex', gap: 16, padding: '13px 18px', background: 'none', border: 'none', borderBottom: i < rows.length - 1 ? '1px solid var(--adm-border)' : 'none', cursor: 'pointer', textAlign: 'left' }}>
                <span style={{ ...muted, width: 140, flexShrink: 0 }}>{k}</span>
                <span style={{ flex: 1, fontWeight: 700, color: 'var(--adm-text-title)', fontSize: '0.88rem', wordBreak: 'break-word' }}>{v}</span>
              </button>
            ))}
          </div>}

          <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
            {index > 0 && <button type="button" style={{ ...secondary, height: 46 }} disabled={busy} onClick={() => go(index - 1)}><ArrowLeft size={15} /> Voltar</button>}
            <button type="submit" style={{ ...primary, height: 46, padding: '0 26px', fontSize: '0.92rem' }} disabled={busy}>
              {busy && <Loader2 size={15} className="animate-spin" />}
              {step.id === 'review' ? 'Criar e enviar convite' : <>Continuar <ArrowRight size={15} /></>}
            </button>
            {step.id !== 'review' && <span style={muted}>ou Enter</span>}
            {index < reached && step.id !== 'review' && <button type="button" style={{ ...secondary, height: 46, marginLeft: 'auto' }} onClick={() => go(reached)}>Voltar aonde estava</button>}
          </div>
        </div>
      </form>
    </div>,
    document.querySelector('.admin-theme-dark, .admin-theme-light') || document.body,
  );
};
