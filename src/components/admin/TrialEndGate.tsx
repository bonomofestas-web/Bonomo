// Fim do teste: o dono da conta conclui a assinatura (plano + dados de cobrança + aceite dos termos). Enquanto não conclui, a conta fica somente leitura.
import React, { useEffect, useState } from 'react';
import { CheckCircle2, Clock, LifeBuoy } from 'lucide-react';
import { fetchAccountStatus, type AccountTest } from '../../services/accountService';
import { contactSupport, subscriptionService, type SubscriptionState } from '../../services/billingService';
import { LEGAL_PAGES } from '../public/legalText';
import { acceptLegal } from '../../utils/legalConsent';
import { maskPhoneInput } from '../../utils/phoneFormatter';
import { maskDocument, validDocument } from './platform/platformUi';
import { Select } from '../ui';

export const OPEN_TRIAL_GATE = 'f5-open-trial-gate';
const SKIP_KEY = 'f5_trial_gate_skipped';
const UFS = ['AC', 'AL', 'AP', 'AM', 'BA', 'CE', 'DF', 'ES', 'GO', 'MA', 'MT', 'MS', 'MG', 'PA', 'PB', 'PR', 'PE', 'PI', 'RJ', 'RN', 'RS', 'RO', 'RR', 'SC', 'SP', 'SE', 'TO'];
const fld: React.CSSProperties = { width: '100%', boxSizing: 'border-box', padding: '11px 12px', borderRadius: 10, border: '1px solid var(--adm-border)', background: 'var(--adm-bg-card)', color: 'var(--adm-text-title)', fontSize: 16, fontFamily: 'inherit' };
const lbl: React.CSSProperties = { display: 'flex', flexDirection: 'column', gap: 5, fontSize: '0.78rem', fontWeight: 700, color: 'var(--adm-text-muted)' };
const money = (n?: number | null) => (n == null ? '' : Number(n).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }));
const maskCep = (v: string) => { const d = v.replace(/\D/g, '').slice(0, 8); return d.length > 5 ? `${d.slice(0, 5)}-${d.slice(5)}` : d; };

export const TrialEndGate: React.FC<{ isOwner: boolean; onLogout: () => void }> = ({ isOwner, onLogout }) => {
  const [test, setTest] = useState<AccountTest | null>(null);
  const [sub, setSub] = useState<SubscriptionState | null>(null);
  const [open, setOpen] = useState(false);
  const [skipped, setSkipped] = useState(() => { try { return sessionStorage.getItem(SKIP_KEY) === '1'; } catch { return false; } });
  const [f, setF] = useState({ name: '', document: '', phone: '', cep: '', street: '', number: '', complement: '', district: '', city: '', state: '' });
  const [accepted, setAccepted] = useState(false);
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!isOwner) return;
    let on = true;
    void fetchAccountStatus().then(s => { if (on) setTest(s?.test || null); });
    const show = () => setOpen(true);
    window.addEventListener(OPEN_TRIAL_GATE, show);
    return () => { on = false; window.removeEventListener(OPEN_TRIAL_GATE, show); };
  }, [isOwner]);

  const expired = !!test?.expired;
  const visible = isOwner && !!test && ((expired && !skipped) || open);
  useEffect(() => {
    if (!visible || sub) return;
    void subscriptionService.state().then(s => {
      setSub(s);
      const a = s.address || {};
      setF({ name: s.name || '', document: s.document ? maskDocument(s.document) : '', phone: s.phone ? maskPhoneInput(s.phone) : '', cep: a.cep ? maskCep(a.cep) : '', street: a.street || '', number: a.number || '', complement: a.complement || '', district: a.district || '', city: a.city || '', state: a.state || '' });
    }).catch(() => setError('Não foi possível carregar seus dados. Tente novamente.'));
  }, [visible, sub]);

  if (!visible) return null;
  const set = (k: keyof typeof f, v: string) => setF(x => ({ ...x, [k]: v }));
  const errors: Record<string, string> = {};
  if (f.name.trim().length < 3) errors.name = 'Informe o nome completo.';
  if (!validDocument(f.document)) errors.document = 'CPF ou CNPJ inválido.';
  if (f.phone.replace(/\D/g, '').length < 10) errors.phone = 'Informe o telefone com DDD.';
  if (f.cep.replace(/\D/g, '').length !== 8) errors.cep = 'CEP inválido.';
  if (!f.street.trim()) errors.street = 'Informe a rua.';
  if (!f.number.trim()) errors.number = 'Informe o número.';
  if (!f.city.trim()) errors.city = 'Informe a cidade.';
  if (!f.state) errors.state = 'Escolha a UF.';
  const bad = (k: string): React.CSSProperties => (tried && errors[k] ? { ...fld, borderColor: '#DC2626' } : fld);
  const msg = (k: string) => (tried && errors[k] ? <span style={{ color: '#DC2626', fontWeight: 700 }}>{errors[k]}</span> : null);
  const done = !!sub?.requested_at;

  const submit = async () => {
    setTried(true); setError('');
    if (Object.keys(errors).length) { setError('Confira os campos destacados.'); return; }
    if (!accepted) { setError('É preciso aceitar os termos para continuar.'); return; }
    setBusy(true);
    try {
      await acceptLegal('gate');
      await subscriptionService.complete({ name: f.name.trim(), document: f.document, phone: f.phone, accepted: true,
        address: { cep: f.cep, street: f.street.trim(), number: f.number.trim(), complement: f.complement.trim(), district: f.district.trim(), city: f.city.trim(), state: f.state } });
      setSub(await subscriptionService.state());
    } catch (e) { setError(e instanceof Error ? e.message : 'Não foi possível concluir. Tente de novo.'); }
    setBusy(false);
  };
  const skip = () => { try { sessionStorage.setItem(SKIP_KEY, '1'); } catch { /* sem armazenamento */ } setSkipped(true); setOpen(false); };

  return (
    <div role="dialog" aria-label="Concluir assinatura" style={{ position: 'fixed', inset: 0, zIndex: 100000, overflowY: 'auto', background: 'var(--adm-bg, #0b1220)', padding: 'max(16px, env(safe-area-inset-top)) 16px max(24px, env(safe-area-inset-bottom))' }}>
      <div style={{ maxWidth: 560, margin: '0 auto', display: 'flex', flexDirection: 'column', gap: 14 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, color: expired ? '#F87171' : 'var(--adm-accent)', fontWeight: 800, fontSize: '0.85rem' }}>
          <Clock size={16} /> {expired ? 'Seu teste acabou' : `Seu teste termina em ${test?.days_left} ${test?.days_left === 1 ? 'dia' : 'dias'}`}
        </div>
        {done ? (
          <>
            <h1 style={{ margin: 0, fontSize: '1.6rem', color: 'var(--adm-text-title)' }}>Recebemos seus dados</h1>
            <p style={{ margin: 0, lineHeight: 1.6, color: 'var(--adm-text-muted)' }}>Falta só confirmar o pagamento do plano {sub?.plan.name}. Assim que confirmarmos, sua conta é liberada por completo. Seus dados continuam guardados.</p>
            <button type="button" style={{ ...fld, cursor: 'pointer', fontWeight: 800, display: 'inline-flex', gap: 8, alignItems: 'center', justifyContent: 'center' }} onClick={() => void contactSupport('Olá, concluí a assinatura e quero confirmar o pagamento.')}><LifeBuoy size={16} /> Falar com o suporte</button>
          </>
        ) : (
          <>
            <h1 style={{ margin: 0, fontSize: '1.6rem', color: 'var(--adm-text-title)' }}>Concluir assinatura</h1>
            <p style={{ margin: 0, lineHeight: 1.6, color: 'var(--adm-text-muted)' }}>
              Plano <strong style={{ color: 'var(--adm-text-title)' }}>{sub?.plan.name || '...'}</strong>{sub?.plan.price_monthly ? ` · ${money(sub.plan.price_monthly)} por mês` : ''}. Confira os dados abaixo e preencha o que faltar.
              {expired ? ' Enquanto isso, a conta fica somente leitura.' : ''}
            </p>
            <label style={lbl}>Nome completo<input style={bad('name')} autoComplete="name" value={f.name} onChange={e => set('name', e.target.value)} />{msg('name')}</label>
            <label style={lbl}>E-mail<input style={{ ...fld, opacity: 0.7 }} value={sub?.email || ''} readOnly /></label>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: 12 }}>
              <label style={lbl}>CPF ou CNPJ<input style={bad('document')} inputMode="numeric" value={f.document} onChange={e => set('document', maskDocument(e.target.value))} />{msg('document')}</label>
              <label style={lbl}>Telefone<input style={bad('phone')} inputMode="tel" autoComplete="tel" value={f.phone} onChange={e => set('phone', maskPhoneInput(e.target.value))} placeholder="(21) 99999-9999" />{msg('phone')}</label>
            </div>
            <strong style={{ color: 'var(--adm-text-title)', marginTop: 6 }}>Endereço de cobrança</strong>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 12 }}>
              <label style={lbl}>CEP<input style={bad('cep')} inputMode="numeric" autoComplete="postal-code" value={f.cep} onChange={e => set('cep', maskCep(e.target.value))} />{msg('cep')}</label>
              <label style={{ ...lbl, gridColumn: 'span 2' }}>Rua<input style={bad('street')} autoComplete="address-line1" value={f.street} onChange={e => set('street', e.target.value)} />{msg('street')}</label>
              <label style={lbl}>Número<input style={bad('number')} value={f.number} onChange={e => set('number', e.target.value)} />{msg('number')}</label>
              <label style={lbl}>Complemento<input style={fld} value={f.complement} onChange={e => set('complement', e.target.value)} /></label>
              <label style={lbl}>Bairro<input style={fld} value={f.district} onChange={e => set('district', e.target.value)} /></label>
              <label style={lbl}>Cidade<input style={bad('city')} autoComplete="address-level2" value={f.city} onChange={e => set('city', e.target.value)} />{msg('city')}</label>
              <label style={lbl}>UF<Select value={f.state} onChange={e => set('state', e.target.value)} placeholder="UF">{UFS.map(u => <option key={u} value={u}>{u}</option>)}</Select>{msg('state')}</label>
            </div>
            <label style={{ display: 'flex', gap: 10, alignItems: 'flex-start', fontSize: '0.86rem', color: 'var(--adm-text-title)', cursor: 'pointer' }}>
              <input type="checkbox" checked={accepted} onChange={e => setAccepted(e.target.checked)} style={{ marginTop: 3 }} />
              <span>Li e aceito os documentos: {LEGAL_PAGES.map((p, i) => <React.Fragment key={p.id}>{i > 0 && ', '}<a href={`/${p.id}`} target="_blank" rel="noreferrer" style={{ color: 'var(--adm-accent)', fontWeight: 700 }}>{p.title}</a></React.Fragment>)}.</span>
            </label>
            {error && <div role="alert" style={{ color: '#DC2626', fontWeight: 700, fontSize: '0.86rem' }}>{error}</div>}
            <button type="button" disabled={busy} onClick={() => void submit()} style={{ ...fld, cursor: 'pointer', background: 'var(--adm-accent)', color: '#fff', border: 'none', fontWeight: 800, minHeight: 48, display: 'inline-flex', gap: 8, alignItems: 'center', justifyContent: 'center' }}><CheckCircle2 size={16} /> {busy ? 'Enviando...' : 'Concluir assinatura'}</button>
          </>
        )}
        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
          <button type="button" onClick={skip} style={{ background: 'none', border: 'none', color: 'var(--adm-text-muted)', textDecoration: 'underline', cursor: 'pointer', padding: 10, minHeight: 44, fontFamily: 'inherit' }}>{expired ? 'Ver meus dados (somente leitura)' : 'Fazer depois'}</button>
          <button type="button" onClick={onLogout} style={{ background: 'none', border: 'none', color: 'var(--adm-text-muted)', cursor: 'pointer', padding: 10, minHeight: 44, fontFamily: 'inherit' }}>Sair</button>
        </div>
      </div>
    </div>
  );
};
export default TrialEndGate;
