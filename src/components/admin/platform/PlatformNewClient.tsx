// Central de Gestão > Clientes: cadastro de cliente novo em uma tela só, em seções, com o que é obrigatório marcado.
import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Briefcase, Building2, Check, ChevronDown, Loader2, PartyPopper, User, X } from 'lucide-react';
import { toast } from 'sonner';
import { platformService, type SaasCycle, type SaasPlan } from '../../../services/platformService';
import { SEGMENTS, type Segment } from '../../../utils/entitlements';
import { maskPhoneInput } from '../../../utils/phoneFormatter';
import { DateField, Switch } from '../../ui';
import { RED, card, field, iconBtn, label, maskDocument, money, muted, parseMoney, primary, secondary, todayBr, dayBr, validDocument } from './platformUi';

const CYCLES: Record<SaasCycle, { text: string; months: number }> = {
  monthly: { text: 'Mensal', months: 1 }, semiannual: { text: 'Semestral', months: 6 }, annual: { text: 'Anual', months: 12 },
};
/** Preço de tabela do ciclo; sem preço próprio no plano, vale o mensal vezes os meses. */
export const planPrice = (p: SaasPlan | undefined, cycle: SaasCycle) => {
  if (!p) return 0;
  const own = cycle === 'annual' ? p.price_annual : cycle === 'semiannual' ? p.price_semiannual : p.price_monthly;
  return Number(own) || Number(p.price_monthly || 0) * CYCLES[cycle].months;
};

const choice = (on: boolean): React.CSSProperties => ({
  display: 'flex', flexDirection: 'column', gap: 4, textAlign: 'left', padding: 14, borderRadius: 14, cursor: 'pointer',
  border: `2px solid ${on ? 'var(--adm-accent)' : 'var(--adm-border)'}`, background: on ? 'var(--adm-accent-bg)' : 'var(--adm-bg-card)', color: 'var(--adm-text-body)', fontFamily: 'inherit',
});
const title: React.CSSProperties = { fontWeight: 800, color: 'var(--adm-text-title)', fontSize: '0.95rem' };
const addDaysBr = (iso: string, days: number) => { const d = new Date(`${iso}T12:00:00`); d.setDate(d.getDate() + days); return d.toLocaleDateString('en-CA'); };

export interface NewClientInitial { company?: string; document?: string; name?: string; email?: string; phone?: string }

/** Rótulo com marca de obrigatório ou de opcional, para ninguém ficar em dúvida. */
const Lbl: React.FC<{ text: string; required?: boolean; error?: string; hint?: string; children: React.ReactNode }> = ({ text, required, error, hint, children }) => (
  <label style={{ display: 'flex', flexDirection: 'column', gap: 6, minWidth: 0 }}>
    <span style={label}>{text} {required ? <span style={{ color: RED }}>*</span> : <span style={{ fontWeight: 600, textTransform: 'none', letterSpacing: 0 }}>(opcional)</span>}</span>
    {children}
    {error ? <span style={{ color: RED, fontSize: '0.72rem', fontWeight: 700 }}>{error}</span> : hint ? <span style={{ ...muted, fontSize: '0.72rem' }}>{hint}</span> : null}
  </label>
);
const Section: React.FC<{ n: number; name: string; sub?: string; children: React.ReactNode }> = ({ n, name, sub, children }) => (
  <section style={{ ...card, display: 'flex', flexDirection: 'column', gap: 14 }}>
    <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
      <span style={{ width: 26, height: 26, borderRadius: 999, display: 'grid', placeItems: 'center', background: 'var(--adm-accent)', color: '#fff', fontWeight: 800, fontSize: '0.8rem', flex: 'none' }}>{n}</span>
      <div><div style={title}>{name}</div>{sub && <div style={{ ...muted, fontSize: '0.74rem' }}>{sub}</div>}</div>
    </div>
    {children}
  </section>
);
const row2: React.CSSProperties = { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 12 };

export const NewClientWizard: React.FC<{ plans: SaasPlan[]; onClose: () => void; onCreated: (masterId: string) => void; initial?: NewClientInitial }> = ({ plans, onClose, onCreated, initial }) => {
  const available = plans.filter(p => p.active);
  const [f, setF] = useState({
    kind: 'company' as 'company' | 'person',
    company: initial?.company || '', document: initial?.document || '', name: initial?.name || '', email: initial?.email || '', phone: initial?.phone || '',
    segment: '' as Segment | '', plan: available.length === 1 ? available[0].id : '', cycle: 'monthly' as SaasCycle,
    test: true, testDays: '7', charge: true, discount: '', start: todayBr(), seller: '', referrer: '',
  });
  const [tried, setTried] = useState(false);
  const [more, setMore] = useState(false);
  const [busy, setBusy] = useState(false);
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF(x => ({ ...x, [k]: v }));
  const person = f.kind === 'person';
  const plan = plans.find(p => p.id === f.plan);
  const discount = f.discount ? parseMoney(f.discount) : 0;
  const full = planPrice(plan, f.cycle);
  const amount = Math.max(0, Math.round(full * (100 - discount)) / 100);

  // Para pessoa física, o nome da conta e o responsável são a mesma pessoa
  const accountName = f.company.trim();
  const responsible = person ? accountName : f.name.trim();
  const errors: Record<string, string> = {};
  if (!accountName) errors.company = person ? 'Informe o nome completo.' : 'Informe o nome da empresa.';
  if (!person && !f.name.trim()) errors.name = 'Informe quem é o responsável.';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(f.email.trim())) errors.email = 'Informe um e-mail válido.';
  if (f.document && !validDocument(f.document)) errors.document = 'Os dígitos não conferem. Corrija ou deixe em branco.';
  if (!f.segment) errors.segment = 'Escolha o tipo de negócio.';
  if (!f.plan) errors.plan = 'Escolha um plano.';
  if (f.test && !(Number(f.testDays) >= 1 && Number(f.testDays) <= 365)) errors.testDays = 'De 1 a 365 dias.';
  if (!f.test && f.charge && (!Number.isFinite(discount) || discount < 0 || discount > 100)) errors.discount = 'De 0 a 100.';
  if (!f.test && f.charge && !f.start) errors.start = 'Informe o primeiro vencimento.';
  const err = (k: string) => (tried ? errors[k] : undefined);
  const bad = (k: string): React.CSSProperties => (err(k) ? { ...field, borderColor: RED } : field);

  const create = async () => {
    setTried(true);
    const keys = Object.keys(errors);
    if (keys.length) { toast.error(errors[keys[0]]); return; }
    setBusy(true);
    let id = '';
    try {
      const niche = f.segment as Segment;
      id = await platformService.createClient({ email: f.email.trim(), name: responsible, company_name: accountName, plan_id: f.plan, niche });
      await platformService.saveClient(id, {
        company_name: accountName, document: f.document, phone: f.phone, plan_id: f.plan, niche, status: f.test ? 'trial' : 'active', cycle: f.cycle,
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

  const summary: Array<[string, string]> = [
    [person ? 'Cliente' : 'Empresa', accountName || '—'],
    ...(person ? [] : [['Responsável', f.name.trim() || '—'] as [string, string]]),
    ['E-mail de acesso', f.email.trim() || '—'],
    ['Tipo de negócio', f.segment ? SEGMENTS[f.segment] : '—'],
    ['Plano', plan?.name || '—'],
    ['Situação', f.test ? `Teste de ${f.testDays || 0} dias` : f.charge ? `Ativa, ${money(amount)} ${CYCLES[f.cycle].text.toLowerCase()}` : 'Ativa, sem cobrança'],
  ];

  return createPortal(
    <div className="f5-no-sheet" role="dialog" aria-modal="true" aria-label="Novo cliente" style={{ position: 'fixed', inset: 0, zIndex: 1200, background: 'var(--adm-bg-app)', display: 'flex', flexDirection: 'column', paddingTop: 'env(safe-area-inset-top)' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '14px 22px', borderBottom: '1px solid var(--adm-border)', flexShrink: 0, background: 'var(--adm-bg-card)' }}>
        <div style={{ flex: 1 }}>
          <div style={{ ...title, fontSize: '1.1rem' }}>Novo cliente</div>
          <div style={{ ...muted, fontSize: '0.76rem' }}>Campos com <span style={{ color: RED, fontWeight: 800 }}>*</span> são obrigatórios. O cliente recebe um convite por e-mail para criar a senha.</div>
        </div>
        <button type="button" onClick={onClose} disabled={busy} aria-label="Fechar" style={iconBtn}><X size={16} /></button>
      </div>

      <div style={{ flex: 1, minHeight: 0, overflowY: 'auto', padding: '20px 22px 40px' }}>
        <div style={{ maxWidth: 1060, margin: '0 auto', display: 'flex', flexWrap: 'wrap', gap: 18, alignItems: 'flex-start' }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14, flex: '1 1 540px', minWidth: 0 }}>
            <Section n={1} name="Quem é o cliente" sub="Pode ser uma empresa ou uma pessoa.">
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                {([['company', 'Empresa', <Building2 key="a" size={18} />], ['person', 'Pessoa física', <User key="b" size={18} />]] as Array<['company' | 'person', string, React.ReactNode]>).map(([id, text, icon]) => (
                  <button key={id} type="button" style={{ ...choice(f.kind === id), flexDirection: 'row', alignItems: 'center', gap: 10 }} onClick={() => set('kind', id)}>
                    <span style={{ color: 'var(--adm-accent)' }}>{icon}</span><span style={title}>{text}</span>{f.kind === id && <Check size={16} color="var(--adm-accent)" style={{ marginLeft: 'auto' }} />}
                  </button>
                ))}
              </div>
              <div style={row2}>
                <Lbl text={person ? 'Nome completo' : 'Nome da empresa'} required error={err('company')}>
                  <input style={bad('company')} autoFocus autoComplete="off" value={f.company} onChange={e => set('company', e.target.value)} />
                </Lbl>
                <Lbl text={person ? 'CPF' : 'CNPJ ou CPF'} error={err('document')}>
                  <input style={bad('document')} inputMode="numeric" placeholder={person ? '000.000.000-00' : '00.000.000/0000-00'} value={f.document} onChange={e => set('document', maskDocument(e.target.value))} />
                </Lbl>
              </div>
            </Section>

            <Section n={2} name="Acesso ao sistema" sub={person ? 'O convite vai para o e-mail abaixo.' : 'Quem vai entrar e administrar a conta.'}>
              <div style={row2}>
                {!person && <Lbl text="Responsável pela conta" required error={err('name')}><input style={bad('name')} value={f.name} onChange={e => set('name', e.target.value)} placeholder="Nome e sobrenome" /></Lbl>}
                <Lbl text="E-mail de acesso" required error={err('email')} hint="É para onde vai o convite.">
                  <input style={bad('email')} type="email" autoComplete="off" value={f.email} onChange={e => set('email', e.target.value)} placeholder="nome@empresa.com.br" />
                </Lbl>
                <Lbl text="WhatsApp"><input style={field} inputMode="tel" value={f.phone} onChange={e => set('phone', maskPhoneInput(e.target.value))} placeholder="(21) 99999-9999" /></Lbl>
              </div>
            </Section>

            <Section n={3} name="Tipo de negócio" sub="Define o que o sistema mostra: funil, ficha do lead, venda e agendamento.">
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 12 }}>
                {([['eventos', <PartyPopper key="i" size={22} />, 'Funil de festas, data e tipo de evento, degustação, aniversariante e indicações.'],
                  ['servicos', <Briefcase key="i" size={22} />, 'Funil de venda de serviço, reunião e visita, sem nada de festa.']] as Array<[Segment, React.ReactNode, string]>).map(([id, icon, about]) => (
                  <button key={id} type="button" style={choice(f.segment === id)} onClick={() => set('segment', id)}>
                    <span style={{ color: 'var(--adm-accent)' }}>{icon}</span><span style={title}>{SEGMENTS[id]}</span><span style={muted}>{about}</span>
                  </button>
                ))}
              </div>
              {err('segment') && <span style={{ color: RED, fontSize: '0.72rem', fontWeight: 700 }}>{err('segment')}</span>}
            </Section>

            <Section n={4} name="Plano" sub="O pacote que o cliente vai usar.">
              {available.length === 0 ? <div style={muted}>Nenhum plano à venda. Crie um em Planos e volte aqui.</div> : (
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 12 }}>
                  {available.map(p => (
                    <button key={p.id} type="button" style={choice(f.plan === p.id)} onClick={() => set('plan', p.id)}>
                      <span style={{ ...title, display: 'flex', justifyContent: 'space-between', gap: 8 }}>{p.name}{f.plan === p.id && <Check size={16} color="var(--adm-accent)" />}</span>
                      <span style={{ fontSize: '1.25rem', fontWeight: 800, color: 'var(--adm-text-title)' }}>{money(p.price_monthly)}<span style={muted}> /mês</span></span>
                      {p.description && <span style={muted}>{p.description}</span>}
                    </button>
                  ))}
                </div>
              )}
              {err('plan') && <span style={{ color: RED, fontSize: '0.72rem', fontWeight: 700 }}>{err('plan')}</span>}
            </Section>

            <Section n={5} name="Teste e cobrança" sub="Em teste, não há cobrança. Passado o prazo, a pessoa ainda entra e vê tudo, mas não registra nada até você ativar o plano.">
              <label style={{ display: 'flex', alignItems: 'center', gap: 12, fontWeight: 700 }}>
                <Switch checked={f.test} onChange={e => set('test', e.target.checked)} aria-label="Cliente em teste" /> Cliente em período de teste
              </label>
              {f.test ? (
                <div style={{ maxWidth: 260 }}>
                  <Lbl text="Prazo do teste (dias)" required error={err('testDays')} hint={`Termina em ${dayBr(addDaysBr(todayBr(), Number(f.testDays) || 0))}. Dá para estender na ficha.`}>
                    <input style={bad('testDays')} inputMode="numeric" value={f.testDays} onChange={e => set('testDays', e.target.value.replace(/\D/g, ''))} />
                  </Lbl>
                </div>
              ) : (
                <>
                  <label style={{ display: 'flex', alignItems: 'center', gap: 12, fontWeight: 700 }}>
                    <Switch checked={f.charge} onChange={e => set('charge', e.target.checked)} aria-label="Gerar cobranças" /> Gerar cobranças desta conta
                  </label>
                  {!f.charge ? <div style={muted}>A conta fica liberada, sem parcelas, avisos ou bloqueio. Dá para ligar depois na ficha.</div> : <>
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 10 }}>
                      {(Object.keys(CYCLES) as SaasCycle[]).map(c => (
                        <button key={c} type="button" style={choice(f.cycle === c)} onClick={() => set('cycle', c)}><span style={title}>{CYCLES[c].text}</span><span style={muted}>{money(planPrice(plan, c))}</span></button>
                      ))}
                    </div>
                    <div style={row2}>
                      <Lbl text="Desconto (%)" error={err('discount')}><input style={bad('discount')} inputMode="decimal" value={f.discount} onChange={e => set('discount', e.target.value)} placeholder="0" /></Lbl>
                      <Lbl text="Primeiro vencimento" required error={err('start')}><DateField style={bad('start')} value={f.start} onChange={e => set('start', e.target.value)} /></Lbl>
                    </div>
                    <div style={{ ...title, fontSize: '1.05rem' }}>Cada parcela: {money(amount)}</div>
                  </>}
                </>
              )}
            </Section>

            <button type="button" onClick={() => setMore(v => !v)} style={{ ...secondary, alignSelf: 'flex-start' }}>
              <ChevronDown size={14} style={{ transform: more ? 'rotate(180deg)' : 'none' }} /> Venda e indicação (opcional)
            </button>
            {more && (
              <div style={{ ...card, ...row2 }}>
                <Lbl text="Vendido por"><input style={field} value={f.seller} onChange={e => set('seller', e.target.value)} /></Lbl>
                <Lbl text="Indicado por"><input style={field} value={f.referrer} onChange={e => set('referrer', e.target.value)} /></Lbl>
              </div>
            )}
          </div>

          <aside style={{ ...card, position: 'sticky', top: 0, display: 'flex', flexDirection: 'column', gap: 12, flex: '0 0 300px', maxWidth: '100%' }}>
            <div style={title}>Resumo</div>
            {summary.map(([k, v]) => (
              <div key={k} style={{ display: 'flex', justifyContent: 'space-between', gap: 12, fontSize: '0.84rem' }}>
                <span style={muted}>{k}</span><strong style={{ color: 'var(--adm-text-title)', textAlign: 'right', wordBreak: 'break-word' }}>{v}</strong>
              </div>
            ))}
            {tried && Object.keys(errors).length > 0 && <div style={{ color: RED, fontSize: '0.78rem', fontWeight: 700 }}>Faltam {Object.keys(errors).length} {Object.keys(errors).length === 1 ? 'campo' : 'campos'} obrigatórios.</div>}
            <button type="button" style={{ ...primary, height: 46, justifyContent: 'center', fontSize: '0.92rem' }} disabled={busy} onClick={() => void create()}>
              {busy && <Loader2 size={15} className="animate-spin" />} Criar e enviar convite
            </button>
            <button type="button" style={secondary} disabled={busy} onClick={onClose}>Cancelar</button>
          </aside>
        </div>
      </div>
    </div>,
    document.querySelector('.admin-theme-dark, .admin-theme-light') || document.body,
  );
};
