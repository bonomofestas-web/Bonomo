// Central de Gestão > Clientes: cadastro de cliente novo em uma tela só, em seções, com o que é obrigatório marcado.
import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, Loader2, X } from 'lucide-react';
import { toast } from 'sonner';
import { platformService, type SaasCycle, type SaasPlan } from '../../../services/platformService';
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

/** Cadastro de venda: igual ao de um gateway de pagamento (nome, CPF, e-mail, telefone e pacote). O resto o cliente configura ao entrar. */
export const NewClientWizard: React.FC<{ plans: SaasPlan[]; onClose: () => void; onCreated: (masterId: string) => void; initial?: NewClientInitial }> = ({ plans, onClose, onCreated, initial }) => {
  const available = plans.filter(p => p.active);
  const [f, setF] = useState({
    name: initial?.name || initial?.company || '', document: initial?.document || '', email: initial?.email || '', phone: initial?.phone || '',
    plan: available.length === 1 ? available[0].id : '',
  });
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF(x => ({ ...x, [k]: v }));
  const plan = plans.find(p => p.id === f.plan);
  const days = trialOf(plan);

  const errors: Record<string, string> = {};
  if (!f.name.trim()) errors.name = 'Informe o nome.';
  if (!f.document.trim() || !validDocument(f.document)) errors.document = 'Informe um CPF ou CNPJ válido.';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(f.email.trim())) errors.email = 'Informe um e-mail válido.';
  if (f.phone.replace(/\D/g, '').length < 10) errors.phone = 'Informe o telefone com DDD.';
  if (!f.plan) errors.plan = 'Escolha o pacote.';
  const err = (k: string) => (tried ? errors[k] : undefined);
  const bad = (k: string): React.CSSProperties => (err(k) ? { ...field, borderColor: RED } : field);

  const create = async () => {
    setTried(true);
    const keys = Object.keys(errors);
    if (keys.length) { toast.error(errors[keys[0]]); return; }
    setBusy(true);
    let id = '';
    try {
      id = await platformService.createClient({ email: f.email.trim(), name: f.name.trim(), company_name: f.name.trim(), plan_id: f.plan, niche: 'eventos' });
      await platformService.saveClient(id, {
        company_name: f.name.trim(), document: f.document, phone: f.phone, plan_id: f.plan, niche: 'eventos', status: days > 0 ? 'trial' : 'active', cycle: 'monthly',
        amount: 0, discount_pct: 0, billing_start: '', seller_name: '', referrer_name: '',
      });
      if (days > 0) await platformService.setTest(id, addDaysBr(todayBr(), days));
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

  return createPortal(
    <div className="f5-no-sheet" role="dialog" aria-modal="true" aria-label="Novo cliente" style={{ position: 'fixed', inset: 0, zIndex: 1200, background: 'rgba(2,6,23,0.65)', backdropFilter: 'blur(4px)', display: 'grid', placeItems: 'center', padding: 16 }}>
      <form onSubmit={e => { e.preventDefault(); void create(); }} style={{ ...card, width: 'min(620px, 100%)', maxHeight: '100%', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 16, padding: 22 }}>
        <div style={{ display: 'flex', alignItems: 'flex-start', gap: 12 }}>
          <div style={{ flex: 1 }}>
            <div style={{ ...title, fontSize: '1.15rem' }}>Novo cliente</div>
            <div style={{ ...muted, fontSize: '0.78rem' }}>O cliente recebe um convite por e-mail e configura a conta dele ao entrar. Todos os campos são obrigatórios.</div>
          </div>
          <button type="button" onClick={onClose} disabled={busy} aria-label="Fechar" style={iconBtn}><X size={16} /></button>
        </div>

        <Lbl text="Nome completo" error={err('name')}><input style={bad('name')} autoFocus autoComplete="off" value={f.name} onChange={e => set('name', e.target.value)} /></Lbl>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 12 }}>
          <Lbl text="CPF ou CNPJ" error={err('document')}><input style={bad('document')} inputMode="numeric" value={f.document} onChange={e => set('document', maskDocument(e.target.value))} /></Lbl>
          <Lbl text="Telefone" error={err('phone')}><input style={bad('phone')} inputMode="tel" value={f.phone} onChange={e => set('phone', maskPhoneInput(e.target.value))} placeholder="(21) 99999-9999" /></Lbl>
        </div>
        <Lbl text="E-mail de acesso" error={err('email')}><input style={bad('email')} type="email" autoComplete="off" value={f.email} onChange={e => set('email', e.target.value)} placeholder="nome@email.com" /></Lbl>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <span style={label}>Pacote <span style={{ color: RED }}>*</span></span>
          {available.length === 0 ? <div style={muted}>Nenhum plano à venda. Crie um em Planos e volte aqui.</div> : (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 10 }}>
              {available.map(p => (
                <button key={p.id} type="button" style={choice(f.plan === p.id)} onClick={() => set('plan', p.id)}>
                  <span style={{ ...title, display: 'flex', justifyContent: 'space-between', gap: 8 }}>{p.name}{f.plan === p.id && <Check size={16} color="var(--adm-accent)" />}</span>
                  <span style={{ fontSize: '1.1rem', fontWeight: 800, color: 'var(--adm-text-title)' }}>{money(p.price_monthly)}<span style={muted}> /mês</span></span>
                  {trialOf(p) > 0 && <span style={muted}>{trialOf(p)} dias de teste</span>}
                </button>
              ))}
            </div>
          )}
          {err('plan') && <span style={{ color: RED, fontSize: '0.72rem', fontWeight: 700 }}>{err('plan')}</span>}
        </div>

        {plan && <div style={{ ...muted, fontSize: '0.8rem' }}>{days > 0 ? `Começa com ${days} dias de teste, como definido no plano (até ${dayBr(addDaysBr(todayBr(), days))}).` : 'Esse plano não tem teste: a conta começa ativa.'}</div>}

        <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end' }}>
          <button type="button" style={secondary} disabled={busy} onClick={onClose}>Cancelar</button>
          <button type="submit" style={{ ...primary, height: 42, padding: '0 22px' }} disabled={busy}>{busy && <Loader2 size={15} className="animate-spin" />} Criar e enviar convite</button>
        </div>
      </form>
    </div>,
    document.querySelector('.admin-theme-dark, .admin-theme-light') || document.body,
  );
};
