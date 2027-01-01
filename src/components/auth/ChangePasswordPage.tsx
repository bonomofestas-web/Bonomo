// Alteração de senha em tela própria: senha atual + nova senha, depois o código enviado por e-mail.
import React, { useEffect, useState } from 'react';
import { CheckCircle2, Loader2 } from 'lucide-react';
import { supabase, isSupabaseConfigured } from '../../lib/supabase';
import { getCaptchaToken } from '../../utils/turnstile';
import { maskEmail } from '../../utils/maskContact';
import { brandingService, brandSlugFromLocation, textOn, type Branding } from '../../services/brandingService';

const field: React.CSSProperties = { width: '100%', boxSizing: 'border-box', padding: '12px 14px', borderRadius: 10, border: '1px solid #D7DEE8', fontSize: '0.95rem', fontFamily: 'inherit', color: '#0B1526', background: '#fff' };
const label: React.CSSProperties = { display: 'block', fontSize: '0.74rem', fontWeight: 700, color: '#5B6B7F', marginBottom: 6 };

const ChangePasswordPage: React.FC = () => {
  const [email, setEmail] = useState<string | null>(null);
  const [brand, setBrand] = useState<Branding | null>(null);
  const [step, setStep] = useState<'passwords' | 'code' | 'done'>('passwords');
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [again, setAgain] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    document.title = 'Alterar senha';
    const slug = brandSlugFromLocation(window.location.host, window.location.search);
    if (slug) void brandingService.forLogin(slug).then(setBrand).catch(() => {});
    if (!isSupabaseConfigured) { window.location.replace('/'); return; }
    void supabase.auth.getSession().then(({ data }) => {
      const mail = data.session?.user?.email;
      if (mail) setEmail(mail); else window.location.replace('/' + window.location.search);
    });
  }, []);

  const sendCode = async () => {
    const { error: e } = await supabase.auth.resetPasswordForEmail(email!, { captchaToken: await getCaptchaToken('password_reset') });
    if (e) throw new Error('Não foi possível enviar o código. Tente de novo em alguns minutos.');
  };

  const submit = async (ev: React.FormEvent) => {
    ev.preventDefault();
    setError('');
    if (step === 'passwords') {
      if (next.length < 8) return setError('A nova senha precisa ter pelo menos 8 caracteres.');
      if (next !== again) return setError('As senhas novas não coincidem.');
      if (next === current) return setError('A nova senha precisa ser diferente da atual.');
    }
    setBusy(true);
    try {
      if (step === 'passwords') {
        const { error: e } = await supabase.auth.signInWithPassword({ email: email!, password: current, options: { captchaToken: await getCaptchaToken('login') } });
        if (e) throw new Error(/captcha/i.test(e.message) ? 'Não foi possível confirmar a verificação de segurança. Tente de novo.' : 'Senha atual incorreta.');
        await sendCode();
        setStep('code');
      } else {
        const { data, error: e } = await supabase.auth.verifyOtp({ email: email!, token: code, type: 'recovery' });
        if (e || !data.session) throw new Error('Código incorreto ou vencido.');
        const { error: up } = await supabase.auth.updateUser({ password: next });
        if (up) throw new Error(up.message);
        // A ficha do colaborador acompanha (o banco guarda só o hash)
        await supabase.from('collaborators').update({ password: next }).eq('email', email!.toLowerCase());
        await supabase.auth.signOut({ scope: 'others' }).catch(() => {});
        setStep('done');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível alterar a senha.');
    } finally {
      setBusy(false);
    }
  };

  const accent = /^#[0-9a-f]{6}$/i.test(brand?.accentColor || '') ? brand!.accentColor : '#14A9D7';
  const logo = brand?.logoUrl || brand?.venues.find(v => v.logoUrl)?.logoUrl || '/f5_mark.webp';
  const main: React.CSSProperties = { width: '100%', padding: '13px 16px', borderRadius: 10, border: 0, background: accent, color: textOn(accent), fontWeight: 800, fontSize: '0.92rem', cursor: 'pointer', fontFamily: 'inherit', display: 'flex', justifyContent: 'center', gap: 8, alignItems: 'center' };

  if (!email) return null;
  return (
    <div style={{ minHeight: '100dvh', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 20, background: '#F1F5F9', fontFamily: 'Poppins, Inter, system-ui, sans-serif' }}>
      <form onSubmit={submit} style={{ width: '100%', maxWidth: 400, background: '#fff', borderRadius: 18, padding: 28, boxShadow: '0 20px 50px rgba(15,23,42,0.10)', display: 'flex', flexDirection: 'column', gap: 14 }}>
        <img src={logo} alt={brand?.name || 'F5 System'} style={{ height: 56, objectFit: 'contain', alignSelf: 'center' }} />
        <h1 style={{ margin: 0, fontSize: '1.3rem', textAlign: 'center', color: '#0B1526' }}>{step === 'done' ? 'Senha alterada' : 'Alterar senha'}</h1>

        {step === 'passwords' && (
          <>
            <div><label style={label} htmlFor="cp-current">Senha atual</label><input id="cp-current" style={field} type="password" autoComplete="current-password" required value={current} onChange={e => setCurrent(e.target.value)} /></div>
            <div><label style={label} htmlFor="cp-next">Nova senha</label><input id="cp-next" style={field} type="password" autoComplete="new-password" required value={next} onChange={e => setNext(e.target.value)} /></div>
            <div><label style={label} htmlFor="cp-again">Repita a nova senha</label><input id="cp-again" style={field} type="password" autoComplete="new-password" required value={again} onChange={e => setAgain(e.target.value)} /></div>
          </>
        )}
        {step === 'code' && (
          <>
            <p style={{ margin: 0, fontSize: '0.84rem', color: '#5B6B7F', textAlign: 'center' }}>Enviamos um código para o e-mail que começa com <strong>{maskEmail(email)}</strong>. Digite para confirmar a troca.</p>
            <input aria-label="Código recebido por e-mail" style={{ ...field, textAlign: 'center', letterSpacing: 6, fontWeight: 800, fontSize: '1.2rem' }} inputMode="numeric" autoComplete="one-time-code" maxLength={8} required value={code} onChange={e => setCode(e.target.value.replace(/\D/g, ''))} />
          </>
        )}
        {step === 'done' && (
          <p style={{ margin: 0, fontSize: '0.88rem', color: '#5B6B7F', textAlign: 'center' }}><CheckCircle2 size={36} color="#16A34A" style={{ display: 'block', margin: '0 auto 10px' }} />Sua nova senha já está valendo. Os outros aparelhos foram desconectados.</p>
        )}

        {error && <div role="alert" style={{ color: '#DC2626', fontSize: '0.82rem', fontWeight: 600, textAlign: 'center' }}>{error}</div>}

        {step === 'done'
          ? <button type="button" style={main} onClick={() => window.location.assign('/' + window.location.search)}>Voltar ao sistema</button>
          : <button type="submit" style={main} disabled={busy}>{busy && <Loader2 size={15} className="animate-spin" />}{step === 'passwords' ? 'Continuar' : 'Confirmar nova senha'}</button>}

        {step !== 'done' && (
          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.78rem' }}>
            <a href={'/' + window.location.search} style={{ color: '#5B6B7F' }}>Cancelar</a>
            <a href={'/esqueci-senha' + window.location.search} style={{ color: '#5B6B7F' }}>Esqueci a senha atual</a>
          </div>
        )}
      </form>
    </div>
  );
};

export default ChangePasswordPage;
