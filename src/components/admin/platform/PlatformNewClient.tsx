// Central de Gestão > Clientes: cadastro de cliente novo em uma tela só, em seções, com o que é obrigatório marcado.
import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, Info, Loader2, Lock, Tag, X } from 'lucide-react';
import { toast } from 'sonner';
import { platformService, type ClientLookup, type CouponQuote, type SaasCycle, type SaasPlan } from '../../../services/platformService';
import { maskPhoneInput } from '../../../utils/phoneFormatter';
import { RED, card, field, iconBtn, label, maskDocument, money, muted, primary, secondary, todayBr, dayBr, validDocument } from './platformUi';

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

const Lbl: React.FC<{ text: string; error?: string; children: React.ReactNode }> = ({ text, error, children }) => (
  <label style={{ display: 'flex', flexDirection: 'column', gap: 6, minWidth: 0 }}>
    <span style={label}>{text} <span style={{ color: RED }}>*</span></span>
    {children}
    {error && <span style={{ color: RED, fontSize: '0.72rem', fontWeight: 700 }}>{error}</span>}
  </label>
);

/** O teste vale o que o plano define (modo inicial e dias); sem teste no plano, a conta nasce ativa. */
const trialOf = (plan: SaasPlan | undefined): number => {
  const start = plan?.features?.start;
  const mode = start?.default || 'pay_now';
  return mode === 'pay_now' ? 0 : Math.max(0, Number(start?.trial_days ?? 14) || 0);
};

/**
 * Checkout do cadastro de cliente: dados à esquerda, resumo do pedido à direita (produto, preço, cupom e total).
 * O preço e o cupom são sempre conferidos no banco; o navegador só mostra. Um cupom por cadastro (sem empilhar).
 * O plano de pagamento (cobranças) o cliente define ao entrar na conta.
 */
export const NewClientWizard: React.FC<{ plans: SaasPlan[]; onClose: () => void; onCreated: (masterId: string) => void; initial?: NewClientInitial }> = ({ plans, onClose, onCreated, initial }) => {
  const available = plans.filter(p => p.active);
  const [f, setF] = useState({
    name: initial?.name || initial?.company || '', document: initial?.document || '', email: initial?.email || '', phone: initial?.phone || '',
    plan: available.length === 1 ? available[0].id : '', cycle: 'monthly' as SaasCycle,
  });
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const [couponText, setCouponText] = useState('');
  const [coupon, setCoupon] = useState<(CouponQuote & { code: string }) | null>(null);
  const [couponBusy, setCouponBusy] = useState(false);
  const [couponError, setCouponError] = useState('');
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF(x => ({ ...x, [k]: v }));
  // Consulta o e-mail e o CPF/CNPJ no banco assim que ficam válidos: pessoa já cadastrada, plano atual e histórico do documento
  const [lookup, setLookup] = useState<ClientLookup | null>(null);
  const emailOk = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(f.email.trim());
  const docDigits = f.document.replace(/\D/g, '');
  const docOk = (docDigits.length === 11 || docDigits.length === 14) && validDocument(f.document);
  useEffect(() => {
    if (!emailOk && !docOk) { setLookup(null); return; }
    let alive = true;
    const t = window.setTimeout(() => {
      platformService.lookupClient(emailOk ? f.email.trim() : '', docOk ? f.document : '').then(r => {
        if (!alive) return;
        setLookup(r);
        // não sobrescreve o que a pessoa já digitou
        if (r.person) setF(x => ({ ...x, name: x.name || r.person?.name || '', phone: x.phone || r.person?.phone || '' }));
      }).catch(() => { if (alive) setLookup(null); });
    }, 450);
    return () => { alive = false; window.clearTimeout(t); };
  }, [f.email, f.document]); // eslint-disable-line react-hooks/exhaustive-deps
  // Achou usuário ou documento já cadastrado: a Gestão confere e confirma o vínculo antes de finalizar (nada acontece no escuro)
  const [confirmedKey, setConfirmedKey] = useState('');
  const lookupKey = lookup ? `${f.email.trim().toLowerCase()}|${docDigits}` : '';
  const needsConfirm = !!lookup && (!!lookup.person || lookup.documents.length > 0);
  const confirmed = !needsConfirm || confirmedKey === lookupKey;
  const own = lookup?.own_space || null;
  const hasLivePlan = !!own?.has_plan && ['trial', 'active', 'overdue'].includes(String(own.status));
  const isGuest = !!lookup?.person && !own;
  const plan = plans.find(p => p.id === f.plan);
  const days = trialOf(plan);
  const [kind, setKind] = useState<'client' | 'beta'>('client');
  const list = planPrice(plan, f.cycle);
  const discount = coupon?.valid ? Number(coupon.discount || 0) : 0;
  const total = coupon?.valid ? Number(coupon.final_price ?? list) : list;

  const errors: Record<string, string> = {};
  if (!f.name.trim()) errors.name = 'Informe o nome.';
  if (f.document.trim() && !validDocument(f.document)) errors.document = 'CPF ou CNPJ inválido. Deixe em branco se o cliente informar depois.';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(f.email.trim())) errors.email = 'Informe um e-mail válido.';
  if (f.phone.trim() && f.phone.replace(/\D/g, '').length < 10) errors.phone = 'Informe o telefone com DDD ou deixe em branco.';
  if (!f.plan) errors.plan = 'Escolha o pacote.';
  const err = (k: string) => (tried ? errors[k] : undefined);
  const bad = (k: string): React.CSSProperties => (err(k) ? { ...field, borderColor: RED } : field);

  // o cupom vale para um plano e um ciclo: ao trocar, o banco confere de novo (e o cupom cai se não valer mais)
  useEffect(() => {
    if (!coupon || !f.plan) return;
    let alive = true;
    platformService.couponQuote(coupon.code, f.plan, f.cycle).then(q => {
      if (!alive) return;
      if (q.valid) setCoupon({ ...q, code: coupon.code });
      else { setCoupon(null); setCouponError(q.reason || 'Cupom inválido.'); }
    }).catch(() => undefined);
    return () => { alive = false; };
  }, [f.plan, f.cycle]); // eslint-disable-line react-hooks/exhaustive-deps

  const applyCoupon = async () => {
    setCouponError('');
    if (!f.plan) { setCouponError('Escolha o plano antes de aplicar o cupom.'); return; }
    const code = couponText.trim();
    if (!code) { setCouponError('Informe o código do cupom.'); return; }
    setCouponBusy(true);
    try {
      const q = await platformService.couponQuote(code, f.plan, f.cycle);
      if (q.valid) { setCoupon({ ...q, code: q.code || code.toUpperCase() }); setCouponText(''); }
      else setCouponError(q.reason || 'Cupom inválido.');
    } catch (e) { setCouponError(e instanceof Error ? e.message : 'Não foi possível conferir o cupom.'); }
    finally { setCouponBusy(false); }
  };

  const create = async () => {
    setTried(true);
    const keys = Object.keys(errors);
    if (keys.length) { toast.error(errors[keys[0]]); return; }
    if (!confirmed) { toast.error('Confirme o vínculo com o cadastro encontrado antes de finalizar.'); return; }
    setBusy(true);
    let id = '';
    try {
      // confere o cupom no banco logo antes de criar a conta (a conta só nasce com o preço certo)
      if (coupon) {
        const q = await platformService.couponQuote(coupon.code, f.plan, f.cycle);
        if (!q.valid) { setCoupon(null); setCouponError(q.reason || 'Cupom inválido.'); throw new Error(q.reason || 'Cupom inválido.'); }
      }
      if (hasLivePlan) throw new Error('Esta pessoa já tem um espaço com plano ativo. Altere o plano na ficha do cliente.');
      let invited = true;
      if (own) { id = own.master_id; invited = false; } // já tem espaço próprio, só falta o plano
      else if (isGuest) { id = (await platformService.createOwnSpace({ email: f.email.trim(), name: f.name.trim(), company_name: f.name.trim() })).master_id; invited = false; }
      else id = await platformService.createClient({ email: f.email.trim(), name: f.name.trim(), company_name: f.name.trim(), plan_id: f.plan, niche: 'eventos', phone: f.phone, kind, trial_days: days });
      await platformService.checkoutClient(id, {
        company_name: f.name.trim(), document: f.document, phone: f.phone, plan_id: f.plan, niche: 'eventos', cycle: f.cycle,
        status: days > 0 ? 'trial' : 'active', coupon_code: coupon?.code || '',
      });
      if (days > 0) await platformService.setTest(id, addDaysBr(todayBr(), days));
      toast.success(invited ? `Conta criada. O convite foi enviado para ${f.email.trim()}.` : `Plano registrado. ${f.email.trim()} agora tem o próprio espaço e continua com os acessos que já tinha.`);
      onCreated(id);
    } catch (e) {
      const message = e instanceof Error ? e.message : 'Não foi possível criar a conta.';
      // a conta já existe: não repetir o convite, completar na ficha
      if (id) { toast.error(`Espaço criado, mas o checkout não foi concluído: ${message}. Complete na ficha.`); onCreated(id); return; }
      toast.error(message);
      setBusy(false);
    }
  };

  useEffect(() => {
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape' && !busy) onClose(); };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [busy, onClose]);

  const line: React.CSSProperties = { display: 'flex', justifyContent: 'space-between', gap: 10, fontSize: '0.84rem', color: 'var(--adm-text-body)' };
  return createPortal(
    <div className="f5-no-sheet" role="dialog" aria-modal="true" aria-label="Novo cliente" style={{ position: 'fixed', inset: 0, zIndex: 1200, background: 'var(--adm-bg-app, #0B1220)', overflowY: 'auto' }}>
      <form onSubmit={e => { e.preventDefault(); void create(); }} style={{ maxWidth: 1060, margin: '0 auto', padding: '22px 18px 40px', display: 'flex', flexDirection: 'column', gap: 18 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <div style={{ flex: 1 }}>
            <div style={{ ...title, fontSize: '1.25rem' }}>Novo cliente</div>
            <div style={{ ...muted, fontSize: '0.78rem' }}>Finalize o cadastro como num checkout. O cliente recebe um convite por e-mail e configura a conta e o plano de pagamento ao entrar.</div>
          </div>
          <button type="button" onClick={onClose} disabled={busy} aria-label="Fechar" style={iconBtn}><X size={16} /></button>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: 18, alignItems: 'start' }}>
          {/* esquerda: dados, pacote, ciclo e cupom */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14, gridColumn: 'span 1' }}>
            <div style={{ ...card, display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div style={title}>1. Dados do cliente</div>
              <div role="group" aria-label="Tipo de acesso" style={{ display: 'flex', gap: 8 }}>
                {([['client', 'Acesso de cliente'], ['beta', 'Beta tester']] as const).map(([k, text]) => (
                  <button key={k} type="button" aria-pressed={kind === k} onClick={() => setKind(k)} style={{ flex: 1, minHeight: 40, borderRadius: 10, cursor: 'pointer', fontWeight: 800, fontFamily: 'inherit', fontSize: '0.84rem', border: `1px solid ${kind === k ? 'var(--adm-accent)' : 'var(--adm-border)'}`, background: kind === k ? 'var(--adm-accent)' : 'transparent', color: kind === k ? '#fff' : 'var(--adm-text-title)' }}>{text}</button>
                ))}
              </div>
              <Lbl text="Nome completo" error={err('name')}><input style={bad('name')} autoFocus autoComplete="off" value={f.name} onChange={e => set('name', e.target.value)} /></Lbl>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 12 }}>
                <Lbl text="CPF ou CNPJ (opcional)" error={err('document')}><input style={bad('document')} inputMode="numeric" value={f.document} onChange={e => set('document', maskDocument(e.target.value))} /></Lbl>
                <Lbl text="Telefone (opcional)" error={err('phone')}><input style={bad('phone')} inputMode="tel" value={f.phone} onChange={e => set('phone', maskPhoneInput(e.target.value))} placeholder="(21) 99999-9999" /></Lbl>
              </div>
              <Lbl text="E-mail de acesso" error={err('email')}><input style={bad('email')} type="email" autoComplete="off" value={f.email} onChange={e => set('email', e.target.value)} placeholder="nome@email.com" /></Lbl>
            </div>

            {lookup && (lookup.person || lookup.documents.length > 0) && (
              <div style={{ ...card, display: 'flex', flexDirection: 'column', gap: 8, borderColor: hasLivePlan ? RED : 'var(--adm-accent)' }}>
                <div style={{ ...title, display: 'flex', alignItems: 'center', gap: 8 }}><Info size={16} color="var(--adm-accent)" /> {lookup.person ? 'Já existe um usuário com este e-mail' : 'Este CPF/CNPJ já está cadastrado'}</div>
                {lookup.person && (
                  <div style={{ ...muted, fontSize: '0.8rem', display: 'flex', flexDirection: 'column', gap: 4 }}>
                    <span><strong style={{ color: 'var(--adm-text-title)' }}>{lookup.person.name || 'Pessoa'}</strong> já tem acesso ao sistema com este e-mail.</span>
                    {lookup.member_of.length > 0 && <span>Convidada em: {lookup.member_of.map(m => `${m.space_name} (${m.role}${m.active ? '' : ', inativo'})`).join(', ')}. Esses acessos continuam como estão.</span>}
                    {own ? (
                      own.has_plan
                        ? <span>Espaço próprio: <strong>{own.name}</strong>, plano {own.plan_name || 'sem nome'} ({own.status}).{hasLivePlan ? ' Já está contratado: use a ficha do cliente para alterar.' : ' Plano encerrado: pode contratar de novo abaixo.'}</span>
                        : <span>Espaço próprio: <strong>{own.name}</strong>, ainda <strong>sem plano</strong>. Escolha o pacote abaixo para cadastrar.</span>
                    ) : <span>Ainda <strong>não tem espaço próprio nem plano</strong>. Ao finalizar, é criado um espaço novo para ela, ligado a este plano, sem convite por e-mail.</span>}
                  </div>
                )}
                {lookup.documents.length > 0 && (
                  <div style={{ ...muted, fontSize: '0.8rem', display: 'flex', flexDirection: 'column', gap: 4 }}>
                    <strong style={{ color: 'var(--adm-text-title)' }}>Contas com este CPF/CNPJ</strong>
                    {lookup.documents.map((d, i) => (
                      <span key={i}>{d.company_name || 'Conta'} (dono: {d.owner_name || 'sem nome'}{d.owner_email ? `, ${d.owner_email}` : ''}{lookup.person || !emailOk ? '' : ''}) · {d.plan_name || 'sem plano'} · {d.status} · {d.cycle} · {money(Number(d.amount) || 0)} · desde {dayBr(String(d.created_at).slice(0, 10))}{d.next_due_date ? ` · próximo vencimento ${dayBr(d.next_due_date)}` : ''}</span>
                    ))}
                  </div>
                )}
                {needsConfirm && !hasLivePlan && (
                  confirmed ? (
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, color: 'var(--adm-green, #10B981)', fontWeight: 800, fontSize: '0.8rem' }}><Check size={15} /> Vínculo confirmado</div>
                  ) : (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                      {emailOk && docOk && lookup.documents.length > 0 && !lookup.documents.some(d => d.same_email) && (
                        <span style={{ color: RED, fontSize: '0.76rem', fontWeight: 700 }}>Atenção: este CPF/CNPJ pertence a outro e-mail. Confira antes de vincular.</span>
                      )}
                      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                        <button type="button" style={primary} onClick={() => setConfirmedKey(lookupKey)}><Check size={14} /> É esta pessoa, vincular</button>
                        <button type="button" style={secondary} onClick={() => { set('email', ''); }}>Não é, trocar o e-mail</button>
                      </div>
                    </div>
                  )
                )}
              </div>
            )}

            <div style={{ ...card, display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div style={title}>2. Pacote <span style={{ color: RED }}>*</span></div>
              {available.length === 0 ? <div style={muted}>Nenhum plano à venda. Crie um em Planos e volte aqui.</div> : (
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 10 }}>
                  {available.map(p => (
                    <button key={p.id} type="button" style={choice(f.plan === p.id)} onClick={() => set('plan', p.id)}>
                      <span style={{ ...title, display: 'flex', justifyContent: 'space-between', gap: 8 }}>{p.name}{f.plan === p.id && <Check size={16} color="var(--adm-accent)" />}</span>
                      <span style={{ fontSize: '1.05rem', fontWeight: 800, color: 'var(--adm-text-title)' }}>{money(p.price_monthly)}<span style={muted}> /mês</span></span>
                      {trialOf(p) > 0 ? <span style={{ alignSelf: 'flex-start', background: 'rgba(16,185,129,.14)', color: 'var(--adm-green, #10B981)', fontWeight: 800, fontSize: '0.74rem', padding: '2px 9px', borderRadius: 999 }}>{trialOf(p)} dias grátis</span> : <span style={muted}>Sem período grátis</span>}
                    </button>
                  ))}
                </div>
              )}
              {err('plan') && <span style={{ color: RED, fontSize: '0.72rem', fontWeight: 700 }}>{err('plan')}</span>}
              <div style={{ ...label, marginTop: 4 }}>Ciclo de cobrança</div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 8 }}>
                {(Object.keys(CYCLES) as SaasCycle[]).map(c => (
                  <button key={c} type="button" style={{ ...choice(f.cycle === c), padding: 10, alignItems: 'center' }} onClick={() => set('cycle', c)}>
                    <span style={{ fontWeight: 800, color: 'var(--adm-text-title)', fontSize: '0.84rem' }}>{CYCLES[c].text}</span>
                    {plan && <span style={muted}>{money(planPrice(plan, c))}</span>}
                  </button>
                ))}
              </div>
            </div>

            <div style={{ ...card, display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div style={title}>3. Cupom de desconto</div>
              {coupon ? (
                <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '10px 12px', borderRadius: 12, border: '1px solid var(--adm-accent)', background: 'var(--adm-accent-bg)' }}>
                  <Tag size={16} color="var(--adm-accent)" />
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontWeight: 800, color: 'var(--adm-text-title)', fontSize: '0.86rem' }}>{coupon.code}</div>
                    <div style={{ ...muted, fontSize: '0.72rem' }}>{coupon.description || (coupon.discount_type === 'free' ? 'Gratuito' : coupon.discount_type === 'percent' ? `${coupon.discount_value}% de desconto` : `${money(Number(coupon.discount_value))} de desconto`)}. Um cupom por cadastro.</div>
                  </div>
                  <button type="button" style={secondary} disabled={busy} onClick={() => { setCoupon(null); setCouponError(''); }}>Remover</button>
                </div>
              ) : (
                <>
                  <div style={{ display: 'flex', gap: 8 }}>
                    <input style={{ ...field, flex: 1, textTransform: 'uppercase' }} value={couponText} maxLength={32} placeholder="Código do cupom" autoComplete="off"
                      onChange={e => { setCouponText(e.target.value); setCouponError(''); }}
                      onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); void applyCoupon(); } }} />
                    <button type="button" style={secondary} disabled={couponBusy || !couponText.trim()} onClick={() => void applyCoupon()}>{couponBusy && <Loader2 size={14} className="animate-spin" />} Aplicar</button>
                  </div>
                  {couponError && <span style={{ color: RED, fontSize: '0.74rem', fontWeight: 700 }}>{couponError}</span>}
                </>
              )}
            </div>
          </div>

          {/* direita: resumo do pedido */}
          <div style={{ ...card, display: 'flex', flexDirection: 'column', gap: 14, position: 'sticky', top: 14 }}>
            <div style={title}>Resumo do pedido</div>
            {plan ? (
              <>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                  <span style={{ fontWeight: 800, color: 'var(--adm-text-title)', fontSize: '1rem' }}>F5 System · {plan.name}</span>
                  <span style={muted}>Cobrança {CYCLES[f.cycle].text.toLowerCase()}{plan.description ? ` · ${plan.description}` : ''}</span>
                </div>
                <div style={{ borderTop: '1px solid var(--adm-border)', paddingTop: 12, display: 'flex', flexDirection: 'column', gap: 8 }}>
                  <div style={line}><span>Preço do plano</span><strong>{money(list)}</strong></div>
                  {days > 0 && <div style={{ ...line, color: 'var(--adm-green, #10B981)', fontWeight: 800 }}><span>Período grátis</span><strong>{days} dias · até {dayBr(addDaysBr(todayBr(), days))}</strong></div>}
                  {discount > 0 && <div style={{ ...line, color: 'var(--adm-green, #10B981)' }}><span>Cupom {coupon?.code}</span><strong>- {money(discount)}</strong></div>}
                </div>
                <div style={{ borderTop: '1px solid var(--adm-border)', paddingTop: 12, display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
                  <span style={{ fontWeight: 800, color: 'var(--adm-text-title)' }}>{days > 0 ? 'Cobrado após o período grátis' : 'Total'}</span>
                  <span style={{ fontSize: '1.5rem', fontWeight: 800, color: 'var(--adm-text-title)' }}>{total <= 0 ? 'Grátis' : money(total)}</span>
                </div>
                <div style={{ ...muted, fontSize: '0.78rem' }}>
                  {days > 0 ? `Este usuário fica ${days} dias grátis com o app, até ${dayBr(addDaysBr(todayBr(), days))}. A cobrança começa depois.` : 'Esse plano não tem teste: a conta começa ativa.'}
                </div>
              </>
            ) : <div style={muted}>Escolha o pacote para ver o resumo e o total.</div>}
            <button type="submit" style={{ ...primary, height: 46, justifyContent: 'center', fontSize: '0.9rem' }} disabled={busy || hasLivePlan || !confirmed}>
              {busy ? <Loader2 size={16} className="animate-spin" /> : <Lock size={14} />} {own || isGuest ? 'Criar espaço e registrar plano' : 'Criar conta e enviar convite'}
            </button>
            <button type="button" style={secondary} disabled={busy} onClick={onClose}>Cancelar</button>
            <div style={{ ...muted, fontSize: '0.7rem', textAlign: 'center' }}>O preço e o cupom são conferidos no servidor ao finalizar.</div>
          </div>
        </div>
      </form>
    </div>,
    document.querySelector('.admin-theme-dark, .admin-theme-light') || document.body,
  );
};
