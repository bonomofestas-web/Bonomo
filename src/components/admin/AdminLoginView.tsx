import React, { useState, useEffect, useRef } from 'react';
import { getCaptchaToken, prefetchCaptcha } from '../../utils/turnstile';
import { 
  Lock, Mail, QrCode, ArrowRight, AlertCircle, ArrowLeft, 
  KeyRound, RefreshCw, Eye, EyeOff, Check, Sparkles, Bot, CalendarCheck, Clock, Users, CheckCheck, TrendingUp 
} from 'lucide-react';
import { useAdminState } from '../../context/AdminStateContext';
import { APP_VERSION } from '../../types/admin';
import { supabase, isSupabaseConfigured } from '../../lib/supabase';
import { LegalConsent } from './LegalConsent';
import { DEMO_LOGIN } from '../../demo/demoMode';
import { recordLegalAccept } from '../../utils/legalConsent';
import { lazyNamed } from '../../utils/lazyWithReload';
import { clearLoginSuccess, markLoginSuccess } from '../auth/LoginSuccess';
import { isMobileDevice } from '../../utils/pwa';
import { brandingService, brandSlugFromLocation, isLoginPreview, loginPreviewDraft, textOn, type Branding } from '../../services/brandingService';
import { maskEmail } from '../../utils/maskContact';
import { BrandArt, BrandLogos } from '../common/LoginBrand';
// Leitor de QR (câmera) só é baixado por quem escolhe entrar pelo celular
const QrLoginPanel = lazyNamed(() => import('../auth/QrLogin'), 'QrLoginPanel');

interface AdminLoginViewProps {
  onSuccessLogin?: () => void;
}

type AuthMode = 'login' | 'first_access_email' | 'first_access_code' | 'qr';

interface PasswordChecklist {
  minChars: boolean;
  hasUpper: boolean;
  hasNumber: boolean;
  hasSpecial: boolean;
}

// Link de primeiro acesso (/primeiro-acesso): o App guarda a marca e limpa a URL; aqui ela abre a tela de boas-vindas
const takeInviteLinkFlag = () => {
  try {
    // a marca vale 30 minutos (a tela pode montar mais de uma vez); depois disso o login volta ao normal
    return Date.now() - Number(sessionStorage.getItem('f5_first_access_link') || 0) < 30 * 60_000;
  } catch { return false; }
};

export const AdminLoginView: React.FC<AdminLoginViewProps> = ({
  onSuccessLogin,
}) => {
  const { login, collaborators } = useAdminState();
  const [fromInviteLink] = useState(takeInviteLinkFlag);
  // Marca do cliente (empresa.app.sistemaf5.com.br): undefined enquanto carrega, para a marca F5 não piscar
  const [brandSlug] = useState(() => (isLoginPreview() ? '' : brandSlugFromLocation(window.location.host, window.location.search)));
  const [brand, setBrand] = useState<Branding | null | undefined>(() => (isLoginPreview() ? loginPreviewDraft() : brandSlug ? undefined : null));
  useEffect(() => {
    if (!brandSlug) return;
    void brandingService.forLogin(brandSlug).then(found => {
      setBrand(found);
      if (found) document.title = found.name;
    }).catch(() => setBrand(null));
  }, [brandSlug]);

  // Auth Mode: login | first_access_email | first_access_code
  const [fromForgotPage] = useState(() => /^\/esqueci-senha\/?$/.test(window.location.pathname));
  const [authMode, setAuthMode] = useState<AuthMode>(fromInviteLink || fromForgotPage ? 'first_access_email' : 'login');
  // Voltou ao login: a URL deixa de ser a de recuperação
  useEffect(() => {
    if (!fromForgotPage || authMode !== 'login') return;
    window.history.replaceState(null, '', '/' + window.location.search);
  }, [authMode, fromForgotPage]);
  // A verificação da Cloudflare roda enquanto a pessoa digita: o clique em Entrar não espera por ela
  useEffect(() => { if (authMode === 'login' && !isLoginPreview()) prefetchCaptcha('login'); }, [authMode]);

  // Standard Login State
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showLoginPassword, setShowLoginPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Mobile direct login (tutorial inicial descontinuado para acesso imediato)

  // First Access Flow State
  const [activationEmail, setActivationEmail] = useState('');
  const [matchedCollab, setMatchedCollab] = useState<any>(null);
  const [otpDigits, setOtpDigits] = useState<string[]>(['', '', '', '', '', '', '', '']);
  const [countdown, setCountdown] = useState<number>(60);
  // O código vale 5 minutos; passado esse tempo é preciso pedir outro
  const CODE_TTL = 300;
  const [codeLeft, setCodeLeft] = useState<number>(CODE_TTL);
  const mmss = (n: number) => `${Math.floor(n / 60)}:${String(n % 60).padStart(2, '0')}`;
  const [isResending, setIsResending] = useState<boolean>(false);
  const [isDirectRecoverySession, setIsDirectRecoverySession] = useState<boolean>(false);
  const [isResetMode, setIsResetMode] = useState<boolean>(fromForgotPage);
  const [acceptedTerms, setAcceptedTerms] = useState(false);
  const inputRefs = useRef<(HTMLInputElement | null)[]>([]);

  // Password Setup State in First Access
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);

  // Countdown timer for OTP
  useEffect(() => {
    let timer: any = null;
    if (authMode === 'first_access_code' && (countdown > 0 || codeLeft > 0)) {
      timer = setInterval(() => { setCountdown(prev => Math.max(0, prev - 1)); setCodeLeft(prev => Math.max(0, prev - 1)); }, 1000);
    }
    return () => clearInterval(timer);
  }, [authMode, countdown, codeLeft]);

  // Validação estrita de colaboradores excluídos ou inativos
  const validateCollabStatus = async (userEmail: string) => {
    const clean = userEmail.toLowerCase().trim();
    if (isSupabaseConfigured) {
      try {
        // Status mínimo pela função do banco (a tela de login não lê mais a tabela collaborators)
        const { data: statusData } = await supabase.rpc('collaborator_login_status', { p_email: clean });
        const dbRow: any = (statusData as any)?.exists ? statusData : null;

        if (!dbRow || dbRow.active === false) {
          await supabase.auth.signOut().catch(() => {});
          setError('Este convite foi revogado, expirou ou o usuário não está mais ativo no sistema.');
          setAuthMode('login');
          setIsDirectRecoverySession(false);
          setMatchedCollab(null);
          setActivationEmail('');
          return null;
        }
        return dbRow;
      } catch (err) {
        console.warn('Erro ao validar colaborador no Supabase:', err);
      }
    }
    const local = collaborators.find(c => c.email.toLowerCase() === clean);
    if (!local || !local.active) {
      await supabase.auth.signOut().catch(() => {});
      setError('Este convite foi revogado, expirou ou o usuário não está mais ativo no sistema.');
      setAuthMode('login');
      setIsDirectRecoverySession(false);
      setMatchedCollab(null);
      setActivationEmail('');
      return null;
    }
    return local;
  };

  // Detecção de link direto de ativação e recuperação Supabase Auth
  useEffect(() => {
    // 1. Escuta evento PASSWORD_RECOVERY do Supabase Auth
    const { data: authSub } = supabase.auth.onAuthStateChange(async (event, session) => {
      if (event === 'PASSWORD_RECOVERY') {
        if (session?.user?.email) {
          const clean = session.user.email.toLowerCase().trim();
          const valid = await validateCollabStatus(clean);
          if (!valid) return;
          setIsDirectRecoverySession(true);
          setAuthMode('first_access_code');
          setActivationEmail(clean);
          setMatchedCollab(valid);
          const isFirstAcc = 'is_first_access' in valid ? Boolean(valid.is_first_access) : Boolean((valid as any).isFirstAccess);
          setIsResetMode(!isFirstAcc);
        }
      }
    });

    // 2. Checagem de parâmetros de URL e Hash (Supabase Auth Implicit / PKCE)
    try {
      const hash = window.location.hash;
      const search = window.location.search;
      const urlParams = new URLSearchParams(search);
      const isRecovery = hash.includes('type=recovery') || search.includes('type=recovery') || hash.includes('type=invite') || search.includes('type=invite');

      const linkProblem = /error_code=otp_expired|error=access_denied|error_description=/.test(hash + search);
      if (linkProblem) setError('Este link já foi usado ou venceu. Digite seu e-mail e toque em "Esqueceu a senha?" para receber um link novo.');
      if (isRecovery && !linkProblem) {
        supabase.auth.getUser().then(async ({ data: userData }) => {
          if (!userData?.user?.email) setError('Este link já foi usado ou venceu. Digite seu e-mail e toque em "Esqueceu a senha?" para receber um link novo.');
          if (userData?.user?.email) {
            const clean = userData.user.email.toLowerCase().trim();
            const valid = await validateCollabStatus(clean);
            if (!valid) return;
            setIsDirectRecoverySession(true);
            setAuthMode('first_access_code');
            setActivationEmail(clean);
            setMatchedCollab(valid);
            const isFirstAcc = 'is_first_access' in valid ? Boolean(valid.is_first_access) : Boolean((valid as any).isFirstAccess);
            setIsResetMode(!isFirstAcc);
          }
        });
      }

      // Em /esqueci-senha o e-mail da URL só preenche o campo
      const activateEmail = fromForgotPage ? null : urlParams.get('activate') || urlParams.get('email');
      const mode = urlParams.get('mode');

      if (activateEmail) {
        const clean = decodeURIComponent(activateEmail).trim().toLowerCase();
        validateCollabStatus(clean).then(valid => {
          if (!valid) return;
          setActivationEmail(clean);
          setAuthMode('first_access_code');
          setIsResetMode(mode === 'reset' || isRecovery);
          setMatchedCollab(valid);

          setOtpDigits(['', '', '', '', '', '', '', '']);
        });
      }
    } catch {}

    return () => {
      authSub?.subscription?.unsubscribe();
    };
  }, [collaborators]);

  // Password strength checklist
  const checklist: PasswordChecklist = {
    minChars: newPassword.length >= 8,
    hasUpper: /[A-Z]/.test(newPassword),
    hasNumber: /[0-9]/.test(newPassword),
    hasSpecial: /[!@#$%^&*(),.?":{}|<>_\-]/.test(newPassword),
  };

  const strengthScore = Object.values(checklist).filter(Boolean).length * 25;

  const getStrengthMeta = () => {
    if (strengthScore <= 25) return { label: 'Fraca', color: '#EF4444' };
    if (strengthScore === 50) return { label: 'Média', color: '#F59E0B' };
    if (strengthScore === 75) return { label: 'Forte', color: '#10B981' };
    return { label: 'Excelente / Segura', color: '#14A9D7' };
  };

  // 1. Standard Login Submit
  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const cleanEmail = email.trim().toLowerCase();
    const cleanPassword = password.trim();

    if (!cleanEmail) {
      setError('Por favor, informe seu e-mail corporativo.');
      return;
    }

    if (!cleanPassword) {
      setError('Por favor, informe sua senha de acesso.');
      return;
    }

    // Conta de demonstração: abre a casa de festas fictícia na memória do navegador, sem falar com o servidor
    if (cleanEmail === DEMO_LOGIN.user && cleanPassword === DEMO_LOGIN.password) {
      window.location.assign(window.location.origin + '/?demo=conta');
      return;
    }

    setLoading(true);

    try {
      markLoginSuccess();
      const success = await login(cleanEmail, cleanPassword);

      if (!success) {
        clearLoginSuccess();
        throw new Error('E-mail ou senha incorreta.');
      }

      if (onSuccessLogin) {
        onSuccessLogin();
      } else {
        window.location.href = window.location.origin + '/';
      }
    } catch (err: any) {
      clearLoginSuccess();
      setError(err?.message || 'E-mail ou senha incorreta.');
    } finally {
      setLoading(false);
    }
  };

  // 2. First Access Step 1: Request OTP by Email
  const handleRequestAccessCode = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const cleanEmail = activationEmail.trim().toLowerCase();

    if (!cleanEmail) {
      setError('Informe o seu e-mail de acesso.');
      return;
    }

    setLoading(true);

    try {
      // 1. Procura o colaborador em memória
      let found = collaborators.find(c => c.email.toLowerCase() === cleanEmail);

      // 2. Se não estiver em memória, consulta diretamente no Supabase em tempo real
      if (!found && isSupabaseConfigured) {
        try {
          // Status mínimo pela função do banco (sem ler a tabela collaborators sem login)
          const { data: statusData } = await supabase.rpc('collaborator_login_status', { p_email: cleanEmail });
          const dbRow: any = (statusData as any)?.exists ? statusData : null;

          if (dbRow) {
            found = {
              id: dbRow.id,
              name: dbRow.name,
              email: dbRow.email,
              role: dbRow.role || 'sdr',
              venueId: 'all',
              venueIds: [],
              active: dbRow.active ?? true,
              isFirstAccess: dbRow.is_first_access ?? false,
              theme: 'light',
              createdAt: new Date().toISOString(),
            } as any;
          }
        } catch (dbErr) {
          console.warn('Erro ao consultar colaborador no Supabase:', dbErr);
        }
      }

      if (!found) {
        setError('Esse e-mail não está cadastrado no sistema. Verifique a digitação ou converse com o administrador.');
        setLoading(false);
        return;
      }

      // Pelo link de primeiro acesso só entra quem ainda não criou a senha; quem já tem conta segue pelo login normal
      if (fromInviteLink && !(found as any).isFirstAccess && !(found as any).is_first_access) {
        setError('Esse e-mail já tem uma senha criada. Volte ao login e entre com ela (se esqueceu, use a recuperação de senha).');
        setLoading(false);
        return;
      }

      setMatchedCollab(found);

      setCountdown(60);
      setCodeLeft(CODE_TTL);
      setOtpDigits(['', '', '', '', '', '', '', '']);

      if (isSupabaseConfigured) {

        // Dispara o e-mail oficial de recuperação de senha pelo Supabase Auth (apenas com o código)
        try {
          // Pedir recuperação na tela de login encerra a sessão de outra conta que ficou aberta
          await supabase.auth.signOut({ scope: 'local' }).catch(() => {});
          const { error: mailErr } = await supabase.auth.resetPasswordForEmail(cleanEmail, { captchaToken: await getCaptchaToken('password_reset') });
          if (mailErr) {
            console.warn('[Supabase Auth resetPasswordForEmail]:', mailErr.message);
          }
        } catch (supabaseMailErr) {
          console.warn('[Supabase Auth] resetPasswordForEmail exceção:', supabaseMailErr);
        }
      }

      // Transiciona para o passo de preenchimento do código de 6 dígitos
      setAuthMode('first_access_code');
      setTimeout(() => {
        inputRefs.current[0]?.focus();
      }, 150);
    } catch (err) {
      setError('Erro ao validar e-mail. Tente novamente.');
    } finally {
      setLoading(false);
    }
  };

  // OTP Digits Handlers
  const handleDigitChange = (index: number, val: string) => {
    const digit = val.replace(/\D/g, '').slice(-1);
    const updated = [...otpDigits];
    updated[index] = digit;
    setOtpDigits(updated);

    if (digit && index < otpDigits.length - 1) {
      inputRefs.current[index + 1]?.focus();
    }
  };

  const handleKeyDown = (index: number, e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Backspace' && !otpDigits[index] && index > 0) {
      inputRefs.current[index - 1]?.focus();
    }
  };

  const handlePaste = (e: React.ClipboardEvent<HTMLInputElement>) => {
    e.preventDefault();
    const pasted = e.clipboardData.getData('text').replace(/\D/g, '').slice(0, 8);
    if (!pasted) return;

    const updated = Array(8).fill('');
    for (let i = 0; i < Math.min(pasted.length, 8); i++) {
      updated[i] = pasted[i] || '';
    }
    setOtpDigits(updated);
    const nextIdx = Math.min(pasted.length, 7);
    inputRefs.current[nextIdx]?.focus();
  };

  const handleResendOtp = async () => {
    if (countdown > 0 || isResending) return;
    setIsResending(true);
    const cleanEmail = activationEmail.trim().toLowerCase();
    setOtpDigits(['', '', '', '', '', '', '', '']);
    setCountdown(60);
      setCodeLeft(CODE_TTL);

    if (isSupabaseConfigured && cleanEmail) {

      try {
        await supabase.auth.resetPasswordForEmail(cleanEmail, {
          redirectTo: `${window.location.origin}/?admin=true&activate=${encodeURIComponent(cleanEmail)}`,
          captchaToken: await getCaptchaToken('password_reset'),
        }).catch(() => {});
      } catch {}
    }

    setIsResending(false);
    setTimeout(() => {
      inputRefs.current[0]?.focus();
    }, 100);
  };

  // 3. First Access Step 2: Iniciar Acesso (Validate OTP, Save Password & Enter App)
  const handleInitiateAccess = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!isResetMode && !acceptedTerms) {
      setError('Para ativar o acesso, aceite os Termos de Uso e a Política de Privacidade.');
      return;
    }

    const isLinkVerified = isDirectRecoverySession;

    if (!isLinkVerified) {
      const fullCode = otpDigits.join('');
      if (codeLeft <= 0) {
        setError('O código venceu (ele vale 5 minutos). Toque em "Reenviar código" para receber outro.');
        return;
      }
      if (fullCode.length < 6) {
        setError('Por favor, preencha o código completo de verificação recebido no seu e-mail.');
        return;
      }

      let isCodeValid = false;

      if (isSupabaseConfigured) {
        try {
          // O código é o que o Supabase Auth mandou por e-mail; ele abre a sessão que autoriza trocar a senha
          const { data: verifyData } = await supabase.auth.verifyOtp({
            email: activationEmail.trim().toLowerCase(),
            token: fullCode,
            type: 'recovery',
          });
          isCodeValid = Boolean(verifyData?.session);
        } catch {}
      }

      if (!isCodeValid) {
        setError('Código de acesso incorreto ou expirado. Verifique os 6 dígitos recebidos no seu e-mail corporativo ou solicite um novo reenvio.');
        return;
      }
    }

    if (strengthScore < 50) {
      setError('A nova senha deve ter no mínimo nível de segurança Médio (mínimo 8 caracteres e requisitos atendidos).');
      return;
    }

    if (newPassword !== confirmPassword) {
      setError('As senhas digitadas não coincidem. Verifique e tente novamente.');
      return;
    }

    setLoading(true);

    try {
      const cleanEmail = activationEmail.trim().toLowerCase();
      const validCollab = await validateCollabStatus(cleanEmail);
      if (!validCollab) {
        setLoading(false);
        return;
      }

      const target = matchedCollab || collaborators.find(c => c.email.toLowerCase() === cleanEmail);
      const nowIso = new Date().toISOString();

      // 1. Atualiza a senha via endpoint dedicado com service_role (tanto no Auth quanto no DB)
      try {
        const { data: activationSession } = await supabase.auth.getSession();
        const activationToken = activationSession?.session?.access_token;
        await fetch('/api/activate-collaborator', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(activationToken ? { Authorization: `Bearer ${activationToken}` } : {}),
          },
          body: JSON.stringify({
            email: cleanEmail,
            password: newPassword,
            turnstileToken: await getCaptchaToken('first_access'),
          }),
        });
      } catch (apiErr) {
        console.warn('[AdminLoginView] Falha na API activate-collaborator:', apiErr);
      }

      // Se estiver sob sessão de recuperação do Supabase Auth, também atualiza client-side
      if (isDirectRecoverySession && isSupabaseConfigured) {
        try {
          const { error: authUpdateErr } = await supabase.auth.updateUser({ password: newPassword });
          if (authUpdateErr) {
            console.warn('[Supabase Auth updateUser]:', authUpdateErr.message);
          }
        } catch (authErr) {
          console.warn('[Supabase Auth updateUser erro]:', authErr);
        }
      }

      // 2. Atualiza colaborador no banco de dados e localmente:
      // Primeiro acesso com perfil obrigatório descontinuado: o colaborador entra direto no sistema
      const shouldKeepFirstAccess = false;

      // Persiste a nova senha na tabela collaborators
      if (isSupabaseConfigured) {
        await supabase
          .from('collaborators')
          .update({
            password: newPassword,
            is_first_access: shouldKeepFirstAccess,
            last_login_at: nowIso,
            activated_at: nowIso,
            updated_at: nowIso,
          })
          .eq('email', cleanEmail);
      }

      // Limpa os fragmentos de hash da URL
      try {
        window.history.replaceState(null, '', window.location.pathname);
      } catch {}

      // 3. Log in imediato com credenciais validadas preservando isFirstAccess!
      const loginSuccess = await login(cleanEmail, newPassword, {
        ...(target || {}),
        password: newPassword,
        isFirstAccess: shouldKeepFirstAccess
      });

      if (!loginSuccess) {
        throw new Error('Falha ao autenticar com as novas credenciais. Tente novamente.');
      }
      if (!isResetMode) await recordLegalAccept();

      if (onSuccessLogin) {
        onSuccessLogin();
      } else {
        window.location.href = window.location.origin + '/';
      }
    } catch (err: any) {
      setError(err?.message || 'Erro ao iniciar acesso. Tente novamente.');
    } finally {
      setLoading(false);
    }
  };

  const strengthMeta = getStrengthMeta();

  // ── FORM RENDERER (SHARED BETWEEN DESKTOP AND MOBILE) ───────────────────────
  const renderAuthForm = () => {
  // Abas do topo do login (computador): E-mail e senha ou QR Code
  // Outras formas de entrar. Apple e Google ficam à mostra, ainda desligados.
  const otherWays = (
    <div className="login-alt">
      <span className="login-alt-line">ou entre com</span>
      <div className="login-alt-row">
        <button type="button" disabled aria-label="Entrar com a Apple (em breve)" title="Apple: em breve">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M16.36 12.78c.02 2.6 2.28 3.47 2.3 3.48-.02.06-.36 1.23-1.19 2.44-.72 1.05-1.46 2.09-2.63 2.11-1.15.02-1.52-.68-2.84-.68-1.31 0-1.73.66-2.82.7-1.13.04-1.99-1.13-2.72-2.18-1.48-2.14-2.61-6.04-1.09-8.68.75-1.31 2.1-2.14 3.56-2.16 1.11-.02 2.16.75 2.84.75.68 0 1.95-.93 3.29-.79.56.02 2.13.23 3.14 1.7-.08.05-1.87 1.09-1.84 3.31ZM14.2 5.12c.6-.73 1.01-1.74.9-2.75-.87.03-1.91.58-2.53 1.3-.56.64-1.04 1.67-.91 2.66.96.07 1.95-.49 2.54-1.21Z"/></svg>
        </button>
        <button type="button" disabled aria-label="Entrar com o Google (em breve)" title="Google: em breve">
          <svg width="19" height="19" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12.48 10.92v3.28h7.84c-.24 1.84-.85 3.19-1.79 4.13-1.15 1.15-2.93 2.4-6.05 2.4-4.83 0-8.6-3.89-8.6-8.72s3.77-8.72 8.6-8.72c2.6 0 4.51 1.03 5.91 2.35l2.31-2.31C18.75 1.44 16.13 0 12.48 0 5.87 0 .31 5.39.31 12s5.56 12 12.17 12c3.57 0 6.27-1.17 8.37-3.36 2.16-2.16 2.84-5.21 2.84-7.67 0-.76-.05-1.47-.17-2.05H12.48Z"/></svg>
        </button>
        {!isMobileDevice() && (
          <button type="button" aria-label="Entrar com QR Code" title="Entrar com QR Code" onClick={() => { setError(null); setAuthMode('qr'); }}>
            <QrCode size={20} />
          </button>
        )}
      </div>
    </div>
  );

    if (authMode === 'login') {
      return (
        <div>
          {/* Header */}
          <div style={{ textAlign: 'center', marginBottom: '24px' }}>
            <h2 style={{ fontSize: '1.55rem', fontWeight: 800, color: '#0B1526', margin: '0 0 6px 0' }}>
              Entre na sua conta
            </h2>
            <p style={{ fontSize: '0.82rem', color: '#5B6B7F', margin: 0, lineHeight: '1.5' }}>
              Use o e-mail e a senha da sua equipe.
            </p>
          </div>

          {error && (
            <div style={{
              background: 'rgba(239, 68, 68, 0.12)',
              border: '1px solid rgba(239, 68, 68, 0.35)',
              color: '#DC2626',
              borderRadius: '10px',
              padding: '10px 14px',
              fontSize: '0.8rem',
              marginBottom: '18px',
              display: 'flex',
              alignItems: 'center',
              gap: '8px',
            }}>
              <AlertCircle size={15} color="#DC2626" style={{ flexShrink: 0 }} />
              <span style={{ lineHeight: 1.45 }}>{error}</span>
            </div>
          )}

          <form onSubmit={handleLoginSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
            <div>
              <label style={{ display: 'block', fontSize: '0.72rem', color: 'var(--brand, #14A9D7)', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.5px', marginBottom: '6px' }}>
                E-mail
              </label>
              <div style={{ position: 'relative' }}>
                <Mail size={16} color="var(--brand, #14A9D7)" style={{ position: 'absolute', left: '14px', top: '13px' }} />
                <input
                  type="text"
                  inputMode="email"
                  autoComplete="username"
                  autoCapitalize="none"
                  required
                  placeholder="seu.email@empresa.com"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  style={{
                    width: '100%',
                    background: '#F5F7FA',
                    border: '1px solid rgba(var(--brand-rgb, 20, 169, 215), 0.3)',
                    borderRadius: '10px',
                    padding: '12px 14px 12px 42px',
                    color: '#0B1526',
                    fontSize: '0.88rem',
                    outline: 'none',
                    boxSizing: 'border-box',
                    fontFamily: "'Poppins', sans-serif",
                  }}
                />
              </div>
            </div>

            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
                <label style={{ fontSize: '0.72rem', color: 'var(--brand, #14A9D7)', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.5px' }}>
                  Senha
                </label>
                <button
                  type="button"
                  onClick={() => {
                    setError(null);
                    setActivationEmail(email);
                    setIsResetMode(true);
                    setAuthMode('first_access_email');
                  }}
                  className="login-forgot"
                  style={{
                    background: 'transparent',
                    border: 'none',
                    color: '#5B6B7F',
                    fontSize: '0.78rem',
                    fontWeight: 600,
                    cursor: 'pointer',
                    textDecoration: 'underline',
                    padding: 0,
                    fontFamily: "'Poppins', sans-serif",
                  }}
                >
                  Esqueceu a senha?
                </button>
              </div>

              <div style={{ position: 'relative' }}>
                <Lock size={16} color="var(--brand, #14A9D7)" style={{ position: 'absolute', left: '14px', top: '50%', transform: 'translateY(-50%)' }} />
                <input
                  type={showLoginPassword ? 'text' : 'password'}
                  required
                  placeholder="••••••••"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  style={{
                    width: '100%',
                    background: '#F5F7FA',
                    border: '1px solid rgba(var(--brand-rgb, 20, 169, 215), 0.3)',
                    borderRadius: '10px',
                    padding: '12px 42px 12px 42px',
                    color: '#0B1526',
                    fontSize: '0.88rem',
                    outline: 'none',
                    boxSizing: 'border-box',
                    fontFamily: "'Poppins', sans-serif",
                  }}
                />
                <button
                  type="button"
                  onClick={() => setShowLoginPassword(!showLoginPassword)}
                  style={{
                    position: 'absolute',
                    right: '12px',
                    top: '50%',
                    transform: 'translateY(-50%)',
                    background: 'transparent',
                    border: 'none',
                    color: '#64748B',
                    cursor: 'pointer',
                    padding: '4px',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                  title={showLoginPassword ? 'Ocultar senha' : 'Ver senha'}
                >
                  {showLoginPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                </button>
              </div>
            </div>

            <div data-captcha-slot className="login-captcha" />
            <button
              type="submit"
              disabled={loading}
              style={{
                background: 'linear-gradient(135deg, var(--brand, #14A9D7) 0%, #4AB7C2 100%)',
                color: '#080C14',
                border: 'none',
                borderRadius: '12px',
                padding: '13px',
                fontSize: '0.88rem',
                fontWeight: 800,
                cursor: loading ? 'not-allowed' : 'pointer',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '8px',
                marginTop: '8px',
                boxShadow: '0 4px 18px rgba(var(--brand-rgb, 20, 169, 215), 0.4)',
                fontFamily: "'Poppins', sans-serif",
              }}
            >
              <span>{loading ? 'Entrando...' : 'Entrar'}</span>
              <ArrowRight size={16} />
            </button>

          </form>
          {otherWays}
        </div>
      );
    }

    if (authMode === 'qr') return (
      <div>
        <React.Suspense fallback={<div className="f5-skeleton" style={{ height: 220, borderRadius: 12 }} />}><QrLoginPanel /></React.Suspense>
        <button type="button" className="login-alt-back" onClick={() => { setError(null); setAuthMode('login'); }}><ArrowLeft size={15} /> Entrar com e-mail e senha</button>
      </div>
    );

    if (authMode === 'first_access_email') {
      return (
        <div>
          {/* Header */}
          <div style={{ textAlign: 'center', marginBottom: '22px' }}>
            <div style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              background: 'rgba(var(--brand-rgb, 20, 169, 215), 0.12)',
              padding: '4px 12px',
              borderRadius: '20px',
              fontSize: '0.68rem',
              color: 'var(--brand, #14A9D7)',
              fontWeight: 700,
              textTransform: 'uppercase',
              letterSpacing: '0.8px',
              marginBottom: '10px',
            }}>
              <Sparkles size={13} />
              <span>{isResetMode ? `${brand?.name || 'F5 System'} • Recuperação de Senha` : `${brand?.name || 'F5 System'} • Primeiro Acesso`}</span>
            </div>
            <h2 style={{ fontSize: '1.45rem', fontWeight: 800, color: '#0B1526', margin: '0 0 6px 0' }}>
              {isResetMode ? 'Redefinir Senha de Acesso' : fromInviteLink ? 'Seja bem-vindo ao seu primeiro acesso' : 'Ativação de Conta'}
            </h2>
            <p style={{ fontSize: '0.8rem', color: '#5B6B7F', margin: 0, lineHeight: '1.5' }}>
              {isResetMode 
                ? 'Informe o seu e-mail corporativo cadastrado para receber o código de segurança.' 
                : fromInviteLink
                  ? 'Digite o e-mail em que você recebeu o convite. Vamos enviar um código para você criar a sua senha.'
                  : 'Informe o seu e-mail corporativo para receber o código de segurança.'}
            </p>
          </div>

          {error && (
            <div style={{
              background: 'rgba(239, 68, 68, 0.12)',
              border: '1px solid rgba(239, 68, 68, 0.35)',
              color: '#DC2626',
              borderRadius: '10px',
              padding: '12px 14px',
              fontSize: '0.78rem',
              marginBottom: '18px',
              display: 'flex',
              alignItems: 'flex-start',
              gap: '8px',
              lineHeight: 1.45,
            }}>
              <AlertCircle size={16} color="#DC2626" style={{ flexShrink: 0, marginTop: '2px' }} />
              <span>{error}</span>
            </div>
          )}

          <form onSubmit={handleRequestAccessCode} style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}>
            <div>
              <label style={{ display: 'block', fontSize: '0.74rem', color: 'var(--brand, #14A9D7)', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.5px', marginBottom: '6px' }}>
                Informe o seu e-mail de acesso *
              </label>
              <div style={{ position: 'relative' }}>
                <Mail size={16} color="var(--brand, #14A9D7)" style={{ position: 'absolute', left: '14px', top: '13px' }} />
                <input
                  type="email"
                  required
                  placeholder="seu.email@empresa.com"
                  value={activationEmail}
                  onChange={(e) => setActivationEmail(e.target.value)}
                  style={{
                    width: '100%',
                    background: '#F5F7FA',
                    border: '1px solid rgba(var(--brand-rgb, 20, 169, 215), 0.3)',
                    borderRadius: '10px',
                    padding: '12px 14px 12px 42px',
                    color: '#0B1526',
                    fontSize: '0.88rem',
                    outline: 'none',
                    boxSizing: 'border-box',
                    fontFamily: "'Poppins', sans-serif",
                  }}
                />
              </div>
            </div>

            <div data-captcha-slot className="login-captcha" />
            <button
              type="submit"
              disabled={loading}
              style={{
                background: 'linear-gradient(135deg, var(--brand, #14A9D7) 0%, #4AB7C2 100%)',
                color: '#080C14',
                border: 'none',
                borderRadius: '12px',
                padding: '13px',
                fontSize: '0.88rem',
                fontWeight: 800,
                cursor: loading ? 'not-allowed' : 'pointer',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '8px',
                boxShadow: '0 4px 18px rgba(var(--brand-rgb, 20, 169, 215), 0.4)',
                fontFamily: "'Poppins', sans-serif",
              }}
            >
              <span>{loading ? 'VERIFICANDO BASE...' : (isResetMode ? 'Solicitar código de recuperação' : 'Solicitar código de acesso')}</span>
              <ArrowRight size={16} />
            </button>

            <div style={{ textAlign: 'center', marginTop: '6px' }}>
              <button
                type="button"
                onClick={() => {
                  setError(null);
                  setAuthMode('login');
                }}
                style={{
                  background: 'transparent',
                  border: 'none',
                  color: '#5B6B7F',
                  fontSize: '0.74rem',
                  fontWeight: 600,
                  cursor: 'pointer',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '5px',
                  padding: '4px 8px',
                }}
              >
                <ArrowLeft size={13} />
                <span>{fromInviteLink ? 'Já criei minha senha: ir para o login' : 'Já tem uma senha? Voltar ao Login'}</span>
              </button>
            </div>
          </form>
        </div>
      );
    }

    if (authMode === 'first_access_code') {
      return (
        <div>
          {/* Header */}
          <div style={{ textAlign: 'center', marginBottom: '18px' }}>
            <div style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              background: 'rgba(var(--brand-rgb, 20, 169, 215), 0.12)',
              padding: '3px 10px',
              borderRadius: '20px',
              fontSize: '0.68rem',
              color: 'var(--brand, #14A9D7)',
              fontWeight: 700,
              textTransform: 'uppercase',
              letterSpacing: '0.8px',
              marginBottom: '8px',
            }}>
              <KeyRound size={13} />
              <span>Código Enviado</span>
            </div>

            <h2 style={{ fontSize: '1.38rem', fontWeight: 800, color: '#0B1526', margin: '0 0 6px 0' }}>
              {isResetMode ? 'Redefinir Senha de Acesso' : 'Ativar Conta & Criar Senha'}
            </h2>

            {(!isResetMode || matchedCollab?.isFirstAccess || (matchedCollab as any)?.is_first_access) && (
              <div style={{
                background: 'rgba(245, 158, 11, 0.12)',
                border: '1px solid rgba(245, 158, 11, 0.3)',
                borderRadius: '10px',
                padding: '10px 14px',
                color: '#F59E0B',
                fontSize: '0.80rem',
                fontWeight: 600,
                marginTop: '10px',
                marginBottom: '4px',
                lineHeight: 1.45,
                textAlign: 'left',
              }}>
                Essa conta ainda não teve seu primeiro acesso. Estamos enviando o código para criação da sua senha.
              </div>
            )}

            {isDirectRecoverySession ? (
              <div style={{
                background: 'rgba(16, 185, 129, 0.12)',
                border: '1px solid rgba(16, 185, 129, 0.35)',
                borderRadius: '10px',
                padding: '12px 14px',
                color: '#10B981',
                fontSize: '0.8rem',
                marginTop: '10px',
                lineHeight: 1.45,
                textAlign: 'left',
              }}>
                <strong style={{ display: 'flex', alignItems: 'center', gap: '5px', marginBottom: '3px', fontSize: '0.86rem' }}>
                  <Check size={16} /> Link de convite autenticado!
                </strong>
                <span>
                  Olá{matchedCollab?.name ? `, ${matchedCollab.name}` : ''}! Crie sua senha de acesso abaixo para ativar sua conta no F5 System (<strong>{activationEmail}</strong>).
                </span>
              </div>
            ) : (
              <div style={{
                fontSize: '0.78rem',
                color: '#5B6B7F',
                lineHeight: 1.4,
                background: 'rgba(15,23,42,0.03)',
                padding: '8px 12px',
                borderRadius: '10px',
                border: '1px solid rgba(15,23,42,0.08)',
                marginTop: '8px',
              }}>
                <div>Enviamos o código de segurança para o e-mail que começa com:</div>
                <strong style={{ color: 'var(--brand, #14A9D7)', display: 'block', margin: '3px 0' }}>{maskEmail(activationEmail)}</strong>
                <button
                  type="button"
                  onClick={() => {
                    setError(null);
                    setAuthMode('first_access_email');
                  }}
                  style={{
                    background: 'transparent',
                    border: 'none',
                    color: '#5B6B7F',
                    fontSize: '0.7rem',
                    textDecoration: 'underline',
                    cursor: 'pointer',
                    padding: 0,
                  }}
                >
                  Alterar e-mail informado
                </button>
              </div>
            )}
          </div>

          {error && (
            <div style={{
              background: 'rgba(239, 68, 68, 0.12)',
              border: '1px solid rgba(239, 68, 68, 0.35)',
              color: '#DC2626',
              borderRadius: '10px',
              padding: '10px 14px',
              fontSize: '0.78rem',
              marginBottom: '16px',
              display: 'flex',
              alignItems: 'flex-start',
              gap: '8px',
              lineHeight: 1.4,
            }}>
              <AlertCircle size={15} color="#DC2626" style={{ flexShrink: 0, marginTop: '2px' }} />
              <span>{error}</span>
            </div>
          )}

          <form onSubmit={handleInitiateAccess} style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
            {/* OTP boxes (8 dígitos) */}
            {!isDirectRecoverySession && (
              <div>
                <label style={{ display: 'block', fontSize: '0.7rem', color: 'var(--brand, #14A9D7)', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.5px', marginBottom: '8px', textAlign: 'center' }}>
                  Digite o Código de Verificação (8 Dígitos) *
                </label>

                <div style={{ display: 'flex', justifyContent: 'center', gap: '6px', marginBottom: '8px', flexWrap: 'wrap' }}>
                  {otpDigits.map((digit, index) => (
                    <input
                      key={index}
                      ref={(el) => { inputRefs.current[index] = el; }}
                      type="text"
                      inputMode="numeric"
                      maxLength={1}
                      value={digit}
                      onChange={(e) => handleDigitChange(index, e.target.value)}
                      onKeyDown={(e) => handleKeyDown(index, e)}
                      onPaste={handlePaste}
                      style={{
                        width: '36px',
                        height: '46px',
                        textAlign: 'center',
                        fontSize: '1.15rem',
                        fontWeight: 800,
                        color: 'var(--brand, #14A9D7)',
                        background: '#080C14',
                        border: digit ? '1.5px solid var(--brand, #14A9D7)' : '1px solid rgba(15,23,42,0.15)',
                        borderRadius: '8px',
                        outline: 'none',
                        boxSizing: 'border-box',
                        transition: 'background-color 0.15s ease, border-color 0.15s ease, color 0.15s ease, box-shadow 0.15s ease, opacity 0.15s ease, transform 0.15s ease',
                      }}
                    />
                  ))}
                </div>

                <div role="timer" aria-live="off" style={{ textAlign: 'center', fontSize: '0.74rem', fontWeight: 700, marginBottom: 6, color: codeLeft > 0 ? '#5B6B7F' : '#DC2626' }}>
                  {codeLeft > 0 ? `Este código vale por mais ${mmss(codeLeft)}` : 'Código vencido. Peça um novo.'}
                </div>
                <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', fontSize: '0.72rem' }}>
                  <button
                    type="button"
                    onClick={handleResendOtp}
                    disabled={countdown > 0 || isResending}
                    style={{
                      background: 'transparent',
                      border: 'none',
                      color: countdown > 0 ? '#4E5B6E' : 'var(--brand, #14A9D7)',
                      fontWeight: countdown > 0 ? 500 : 700,
                      cursor: countdown > 0 ? 'default' : 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '4px',
                    }}
                  >
                    <RefreshCw size={11} />
                    <span>{countdown > 0 ? `Você poderá reenviar em ${mmss(countdown)}` : 'Reenviar código agora'}</span>
                  </button>
                </div>
              </div>
            )}

            {/* Password Creation */}
            <div>
              <label style={{ display: 'block', fontSize: '0.7rem', color: 'var(--brand, #14A9D7)', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.5px', marginBottom: '6px' }}>
                Cadastrar Nova Senha *
              </label>
              <div style={{ position: 'relative' }}>
                <Lock size={15} color="var(--brand, #14A9D7)" style={{ position: 'absolute', left: '12px', top: '12px' }} />
                <input
                  type={showNewPassword ? 'text' : 'password'}
                  required
                  placeholder="Crie sua senha pessoal"
                  autoComplete="new-password"
                  enterKeyHint="next"
                  onFocus={(e) => window.setTimeout(() => e.currentTarget.scrollIntoView({ block: 'center', behavior: 'smooth' }), 250)}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  style={{
                    width: '100%',
                    background: '#F5F7FA',
                    border: '1px solid rgba(var(--brand-rgb, 20, 169, 215), 0.3)',
                    borderRadius: '10px',
                    padding: '10px 38px 10px 38px',
                    color: '#0B1526',
                    fontSize: '0.84rem',
                    outline: 'none',
                    boxSizing: 'border-box',
                  }}
                />
                <button
                  type="button"
                  onClick={() => setShowNewPassword(!showNewPassword)}
                  style={{ position: 'absolute', right: '4px', top: '0', width: '44px', height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'transparent', border: 'none', color: '#5B6B7F', cursor: 'pointer' }}
                  aria-label="Mostrar ou ocultar a senha"
                >
                  {showNewPassword ? <EyeOff size={15} /> : <Eye size={15} />}
                </button>
              </div>
            </div>

            <div>
              <label style={{ display: 'block', fontSize: '0.7rem', color: 'var(--brand, #14A9D7)', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.5px', marginBottom: '6px' }}>
                Confirmar Senha *
              </label>
              <div style={{ position: 'relative' }}>
                <Lock size={15} color="var(--brand, #14A9D7)" style={{ position: 'absolute', left: '12px', top: '12px' }} />
                <input
                  type={showConfirmPassword ? 'text' : 'password'}
                  required
                  placeholder="Repita a nova senha"
                  autoComplete="new-password"
                  enterKeyHint="go"
                  onFocus={(e) => window.setTimeout(() => e.currentTarget.scrollIntoView({ block: 'center', behavior: 'smooth' }), 250)}
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  style={{
                    width: '100%',
                    background: '#F5F7FA',
                    border: '1px solid rgba(var(--brand-rgb, 20, 169, 215), 0.3)',
                    borderRadius: '10px',
                    padding: '10px 38px 10px 38px',
                    color: '#0B1526',
                    fontSize: '0.84rem',
                    outline: 'none',
                    boxSizing: 'border-box',
                  }}
                />
                <button
                  type="button"
                  onClick={() => setShowConfirmPassword(!showConfirmPassword)}
                  style={{ position: 'absolute', right: '4px', top: '0', width: '44px', height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'transparent', border: 'none', color: '#5B6B7F', cursor: 'pointer' }}
                  aria-label="Mostrar ou ocultar a senha"
                >
                  {showConfirmPassword ? <EyeOff size={15} /> : <Eye size={15} />}
                </button>
              </div>
            </div>

            {/* Strength Meter */}
            <div style={{
              background: '#080C14',
              border: '1px solid rgba(15,23,42,0.08)',
              borderRadius: '10px',
              padding: '10px 12px',
            }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '5px' }}>
                <span style={{ fontSize: '0.68rem', color: '#5B6B7F', fontWeight: 600 }}>Nível da Senha:</span>
                <span style={{ fontSize: '0.68rem', fontWeight: 800, color: strengthMeta.color }}>
                  {newPassword ? strengthMeta.label : 'Aguardando digitação...'}
                </span>
              </div>

              <div style={{ width: '100%', height: '4px', background: 'rgba(15,23,42,0.08)', borderRadius: '2px', overflow: 'hidden', marginBottom: '8px' }}>
                <div style={{
                  width: `${strengthScore}%`,
                  height: '100%',
                  background: strengthMeta.color,
                  transition: 'background-color 0.3s ease, border-color 0.3s ease, color 0.3s ease, box-shadow 0.3s ease, opacity 0.3s ease, transform 0.3s ease',
                }} />
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '4px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '5px', fontSize: '0.64rem', color: checklist.minChars ? '#10B981' : '#6B7A90' }}>
                  {checklist.minChars ? <Check size={11} color="#10B981" /> : <div style={{ width: '8px', height: '8px', borderRadius: '50%', background: 'rgba(15,23,42,0.1)' }} />}
                  <span>Mínimo 8 caracteres</span>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '5px', fontSize: '0.64rem', color: checklist.hasUpper ? '#10B981' : '#6B7A90' }}>
                  {checklist.hasUpper ? <Check size={11} color="#10B981" /> : <div style={{ width: '8px', height: '8px', borderRadius: '50%', background: 'rgba(15,23,42,0.1)' }} />}
                  <span>Letra maiúscula</span>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '5px', fontSize: '0.64rem', color: checklist.hasNumber ? '#10B981' : '#6B7A90' }}>
                  {checklist.hasNumber ? <Check size={11} color="#10B981" /> : <div style={{ width: '8px', height: '8px', borderRadius: '50%', background: 'rgba(15,23,42,0.1)' }} />}
                  <span>Número (0-9)</span>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '5px', fontSize: '0.64rem', color: checklist.hasSpecial ? '#10B981' : '#6B7A90' }}>
                  {checklist.hasSpecial ? <Check size={11} color="#10B981" /> : <div style={{ width: '8px', height: '8px', borderRadius: '50%', background: 'rgba(15,23,42,0.1)' }} />}
                  <span>Símbolo (!@#$...)</span>
                </div>
              </div>
            </div>

            {!isResetMode && <LegalConsent checked={acceptedTerms} onChange={setAcceptedTerms} color="#475569" />}

            {/* Initiate Access Button */}
            <div data-captcha-slot className="login-captcha" />
            <button
              type="submit"
              disabled={loading}
              style={{
                background: 'linear-gradient(135deg, var(--brand, #14A9D7) 0%, #4AB7C2 100%)',
                color: '#080C14',
                border: 'none',
                borderRadius: '12px',
                padding: '13px',
                fontSize: '0.88rem',
                fontWeight: 800,
                cursor: loading ? 'not-allowed' : 'pointer',
                opacity: loading ? 0.6 : 1,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '8px',
                marginTop: '6px',
                boxShadow: '0 4px 18px rgba(var(--brand-rgb, 20, 169, 215), 0.4)',
                fontFamily: "'Poppins', sans-serif",
              }}
            >
              <span>
                {loading ? 'SALVANDO SENHA...' : isDirectRecoverySession ? 'Salvar Senha e Entrar' : 'Iniciar acesso'}
              </span>
              <ArrowRight size={16} />
            </button>

            <div style={{ textAlign: 'center', marginTop: '4px' }}>
              <button
                type="button"
                onClick={() => {
                  setError(null);
                  setAuthMode('login');
                }}
                style={{
                  background: 'transparent',
                  border: 'none',
                  color: '#5B6B7F',
                  fontSize: '0.72rem',
                  fontWeight: 600,
                  cursor: 'pointer',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '4px',
                  padding: '4px 8px',
                }}
              >
                <ArrowLeft size={12} />
                <span>Voltar ao Login</span>
              </button>
            </div>
          </form>
        </div>
      );
    }

    return null;
  };

  if (brand === undefined) return <div style={{ minHeight: '100dvh', background: '#FFFFFF' }} />;
  const accent = brand?.accentColor || '';

  return (
    <div className={`login-page${authMode === 'first_access_code' ? ' login-setpass' : ''}${brand ? ' login-branded' : ''}${brand?.backgroundColor ? ' login-tinted' : ''}${brand?.backgroundColor && textOn(brand.backgroundColor) === '#FFFFFF' ? ' login-dark' : ''}`} style={{ ...(accent ? { '--brand': accent, '--brand-text': textOn(accent) } : {}), ...(brand?.backgroundColor ? { '--login-bg': brand.backgroundColor } : {}) } as React.CSSProperties}>
      <main className="login-side">
        {/* Só no celular: faixa escura de marca no topo, como o painel do computador */}
        <header className="login-top">
          {brand ? <BrandLogos brand={brand} size={84} onDark /> : <img src="/f5_logo.webp" alt="F5 System" />}
        </header>
        <div className="login-card">
          {brand && <div className="login-brand"><BrandLogos brand={brand} size={68} /></div>}
          {renderAuthForm()}
        </div>

        <footer className="login-footer">
          <a href="/termos" target="_blank" rel="noreferrer">Termos de uso</a>
          <a href="/privacidade" target="_blank" rel="noreferrer">Privacidade</a>
          <span>{brand ? 'Feito com F5 System' : `Versão ${APP_VERSION}`}</span>
        </footer>
      </main>

      {brand ? (
        <aside className="login-art login-art-brand"><BrandArt brand={brand} /></aside>
      ) : (
      /* Painel ilustrativo, com dados fictícios */
      <aside className="login-art" aria-hidden="true">
        <img className="login-art-logo" src="/f5_logo.webp" alt="" />
        <h1>Vendas com Avatar de IA,<br />do primeiro oi ao fechamento.</h1>

        <div className="login-stage">
          <div className="login-float login-chat">
            <div className="login-chat-head">
              <span className="login-avatar pink">CF</span>
              <div><strong>Camila Ferreira</strong><small>WhatsApp Comercial • 23:14</small></div>
              <CheckCheck size={15} className="login-chat-done" />
            </div>
            <div className="login-msg in"><b>Camila Ferreira</b>Vocês têm horário no sábado?</div>
            <div className="login-msg out">
              <b>Luana <em><Bot size={10} /> Avatar de IA</em></b>
              Temos sim. Posso reservar às 15h?
            </div>
            <div className="login-msg in"><b>Camila Ferreira</b>Pode confirmar!</div>
            <div className="login-msg out">
              <b>Luana <em><Bot size={10} /> Avatar de IA</em></b>
              Visita reservada. Até sábado!
            </div>
          </div>

          <div className="login-float login-dash">
            <div className="login-dash-head">
              <TrendingUp size={14} /> <strong>Pipeline do mês</strong>
            </div>
            {([['Novos', 128, 100, '#14A9D7'], ['Atendidos', 86, 72, '#6366F1'], ['Agendados', 41, 46, '#8B5CF6'], ['Ganhos', 17, 24, '#10B981']] as const).map(([label, total, width, color]) => (
              <div className="login-bar" key={label}>
                <span>{label}</span>
                <i><b style={{ width: `${width}%`, background: color }} /></i>
                <strong>{total}</strong>
              </div>
            ))}
          </div>
        </div>

        <ul className="login-ai">
          <li><Clock size={14} /> Responde 24 horas</li>
          <li><CalendarCheck size={14} /> Agenda sozinho</li>
          <li><Users size={14} /> Passa para a equipe</li>
        </ul>
      </aside>
      )}

      <style>{`
        .login-page { min-height: 100dvh; width: 100%; display: grid; grid-template-columns: minmax(440px, 1fr) 1.25fr; background: #FFFFFF; color: #0B1526; font-family: 'Poppins', sans-serif; }
        .login-side { display: flex; flex-direction: column; align-items: center; padding: 32px 24px; box-sizing: border-box; min-width: 0; }
        .login-card { width: 100%; max-width: 380px; margin: auto 0; padding: 32px 0; }
        /* A logo é clara: a máscara pinta o desenho inteiro no azul escuro da marca */
        .login-top { display: none; }
        .login-logo { width: 208px; height: 47px; margin: 0 auto 30px; display: none; background: #0B3556; -webkit-mask: url(/f5_logo.webp) center / contain no-repeat; mask: url(/f5_logo.webp) center / contain no-repeat; }
        .login-card h2 { font-family: 'Poppins', sans-serif; font-size: 1.75rem !important; font-weight: 600 !important; letter-spacing: -0.02em; }
        .login-card label { text-transform: none !important; letter-spacing: 0 !important; font-size: 0.8rem !important; font-weight: 500 !important; color: #334155 !important; }
        .login-card input { min-height: 50px; border-radius: 12px !important; background: #F5F7FA !important; border: 1px solid #E3E8EF !important; color: #0B1526 !important; transition: border-color 0.15s ease, box-shadow 0.15s ease, background-color 0.15s ease; }
        .login-card input::placeholder { color: #9AA8BA; }
        .login-card input:focus { background: #FFFFFF !important; border-color: var(--brand, #14A9D7) !important; box-shadow: 0 0 0 4px rgba(var(--brand-rgb, 20, 169, 215), 0.14); }
        .login-card div > svg[style*="absolute"] { stroke: #8494A9; top: 50% !important; transform: translateY(-50%); }
        .login-card button[type="submit"] { min-height: 50px; border-radius: 12px !important; background: #0B1526 !important; color: #FFFFFF !important; font-size: 0.92rem !important; font-weight: 600 !important; box-shadow: 0 10px 24px rgba(11, 21, 38, 0.18) !important; transition: background-color 0.15s ease; }
        .login-card button[type="submit"]:hover:not(:disabled) { background: #0F7FA5 !important; }
        .login-card button[type="submit"]:disabled { opacity: 0.6; }
        .login-forgot { text-decoration: none !important; color: #0F7FA5 !important; font-weight: 500 !important; }
        .login-forgot:hover { text-decoration: underline !important; }
        .login-footer { display: flex; flex-wrap: wrap; justify-content: center; gap: 18px; font-size: 0.72rem; color: #94A3B8; }
        .login-footer a { color: #64748B; text-decoration: none; }
        .login-footer a:hover { color: #0F7FA5; }
        .login-captcha { display: grid; grid-template-rows: 0fr; opacity: 0; margin-bottom: -15px; transition: grid-template-rows .4s ease, opacity .3s ease, margin-bottom .4s ease; }
        .login-captcha:not(:empty) { grid-template-rows: 1fr; opacity: 1; margin-bottom: 0; }
        .login-captcha > div { min-height: 0; overflow: hidden; }
        @media (prefers-reduced-motion: reduce) { .login-captcha { transition: none; } }

        .login-brand { display: flex; justify-content: center; margin-bottom: 28px; }
        .login-art-brand { padding: 0 !important; }
        .login-branded .login-card button[type="submit"] { background: var(--brand, #0B1526) !important; color: var(--brand-text, #FFFFFF) !important; }
        .login-branded .login-card button[type="submit"]:hover:not(:disabled) { filter: brightness(0.92); }
        .login-branded .login-card input:focus { border-color: var(--brand, #14A9D7) !important; box-shadow: 0 0 0 4px color-mix(in srgb, var(--brand, #14A9D7) 18%, transparent); }
        .login-branded .login-forgot { color: color-mix(in srgb, var(--brand, #0F7FA5) 70%, #0B1526) !important; }
        @media (max-width: 960px) { .login-brand { display: none; } }
        .login-dark .login-card h2, .login-dark .login-card h2 + p, .login-dark .login-card label, .login-dark .login-card .login-forgot { color: #FFFFFF !important; }
        .login-dark .login-footer, .login-dark .login-footer a { color: rgba(255, 255, 255, 0.72); }
        /* Cor de fundo escolhida: a tela inteira, os campos e as abas acompanham */
        .login-tinted { background: var(--login-bg); --login-field: color-mix(in srgb, var(--login-bg), #FFFFFF 62%); --login-line: color-mix(in srgb, var(--login-bg), #000000 10%); --login-tab: #FFFFFF; --login-text: #0B1526; }
        .login-tinted.login-dark { --login-field: color-mix(in srgb, var(--login-bg), #FFFFFF 7%); --login-line: color-mix(in srgb, var(--login-bg), #FFFFFF 16%); --login-tab: color-mix(in srgb, var(--login-bg), #FFFFFF 17%); --login-text: #FFFFFF; color-scheme: dark; }
        .login-tinted .login-card input { background: var(--login-field) !important; border-color: var(--login-line) !important; color: var(--login-text) !important; }
        .login-tinted .login-card input:focus { border-color: var(--brand, #14A9D7) !important; }
        .login-tinted .login-card input:-webkit-autofill { -webkit-box-shadow: 0 0 0 60px var(--login-field) inset !important; -webkit-text-fill-color: var(--login-text) !important; caret-color: var(--login-text); }
        .login-alt { display: flex; flex-direction: column; align-items: center; gap: 14px; margin-top: 22px; }
        .login-alt-line { display: flex; align-items: center; gap: 12px; width: 100%; font-size: 0.74rem; color: #94A3B8; }
        .login-alt-line::before, .login-alt-line::after { content: ''; flex: 1; height: 1px; background: var(--login-line, #E3E8EF); }
        .login-alt-row { display: flex; gap: 14px; }
        .login-alt-row button { width: 52px; height: 52px; display: grid; place-items: center; border-radius: 14px; border: 1px solid var(--login-line, #E3E8EF); background: var(--login-field, #F5F7FA); color: var(--login-text, #0B1526); cursor: pointer; transition: border-color .15s ease, transform .15s ease; }
        .login-alt-row button:hover:not(:disabled) { border-color: var(--brand, #14A9D7); transform: translateY(-1px); }
        .login-alt-row button:disabled { color: #94A3B8; opacity: 0.45; cursor: not-allowed; }
        .login-alt-back { display: flex; align-items: center; justify-content: center; gap: 7px; margin: 20px auto 0; border: none; background: transparent; cursor: pointer; font-family: inherit; font-size: 0.82rem; font-weight: 600; color: var(--login-text, #0B1526); }

        .login-art { margin: 14px; border-radius: 28px; overflow: hidden; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 22px; padding: 24px 40px; color: #FFFFFF;
          background: radial-gradient(70% 50% at 50% 0%, rgba(var(--brand-rgb, 20, 169, 215), 0.24), transparent 70%), radial-gradient(50% 45% at 100% 100%, rgba(139, 92, 246, 0.14), transparent 70%), #080C14; }
        .login-art .login-ai { margin: 0; padding: 0; list-style: none; display: flex; flex-wrap: wrap; justify-content: center; gap: 10px; }
        .login-ai li { display: inline-flex; align-items: center; gap: 7px; padding: 8px 14px; border-radius: 12px; background: #0F1724; border: 1px solid rgba(255, 255, 255, 0.08); color: #CBD5E1; font-size: 0.76rem; }
        .login-ai li svg { color: var(--brand, #14A9D7); }
        .login-art-logo { height: 44px; width: auto; }
        .login-art h1 { font-family: 'Poppins', sans-serif; font-size: clamp(1.5rem, 2.2vw, 2.25rem); font-weight: 600; letter-spacing: -0.02em; line-height: 1.2; text-align: center; margin: 0; color: #FFFFFF; }
        .login-stage { position: relative; width: 100%; max-width: 580px; height: 450px; flex-shrink: 0; }
        .login-float { position: absolute; box-sizing: border-box; border-radius: 16px; border: 1px solid rgba(255, 255, 255, 0.08); box-shadow: 0 30px 60px rgba(0, 0, 0, 0.55); animation: login-drift 7s ease-in-out infinite; }
        .login-chat { left: 0; top: 0; width: 62%; padding: 12px 12px 52px; background: #111B21; display: flex; flex-direction: column; gap: 9px; }
        .login-chat-head, .login-lead-top { display: flex; align-items: center; gap: 9px; }
        .login-chat-head { padding-bottom: 10px; border-bottom: 1px solid rgba(255, 255, 255, 0.07); }
        .login-chat-head div, .login-lead-top div { display: flex; flex-direction: column; }
        .login-chat-head strong, .login-lead-top strong { font-size: 0.8rem; font-weight: 600; color: #FFFFFF; }
        .login-chat-head small, .login-lead-top small { font-size: 0.66rem; color: #8696A0; }
        .login-chat-done { margin-left: auto; color: #10B981; }
        .login-avatar { width: 30px; height: 30px; flex-shrink: 0; border-radius: 50%; display: inline-flex; align-items: center; justify-content: center; font-size: 0.66rem; font-weight: 700; }
        .login-avatar.pink { background: rgba(236, 72, 153, 0.18); color: #F472B6; }
        .login-avatar.purple { background: rgba(139, 92, 246, 0.2); color: #A78BFA; width: 26px; height: 26px; }
        .login-msg { max-width: 86%; padding: 7px 11px; font-size: 0.76rem; line-height: 1.4; color: #E9EDEF; }
        .login-msg b { display: flex; align-items: center; gap: 6px; font-size: 0.68rem; font-weight: 700; margin-bottom: 2px; }
        .login-msg.in { align-self: flex-start; background: #202C33; border-radius: 14px 14px 14px 2px; }
        .login-msg.in b { color: #53BDEB; }
        .login-msg.out { align-self: flex-end; background: #005C4B; border: 2px solid #8B5CF6; border-radius: 14px 14px 2px 14px; }
        .login-msg.out b { color: #D9FDD3; }
        .login-msg em { display: inline-flex; align-items: center; gap: 3px; font-style: normal; font-size: 0.6rem; padding: 1px 7px; border-radius: 999px; background: #EDE5FF; color: #6D28D9; }
        .login-dash { right: 3%; bottom: 0; width: 54%; z-index: 1; border-color: rgba(148, 163, 184, 0.22) !important; padding: 14px 16px; background: #0F1724; animation-delay: -3s; }
        .login-dash-head { display: flex; align-items: center; gap: 7px; font-size: 0.76rem; color: var(--brand, #14A9D7); }
        .login-dash-head strong { color: #FFFFFF; font-weight: 600; }
        .login-bar { display: grid; grid-template-columns: 70px 1fr 30px; align-items: center; gap: 8px; margin-top: 10px; font-size: 0.7rem; color: #94A3B8; }
        .login-bar i { height: 8px; border-radius: 8px; background: rgba(255, 255, 255, 0.07); overflow: hidden; }
        .login-bar b { display: block; height: 100%; border-radius: 8px; }
        .login-bar strong { color: #FFFFFF; text-align: right; }
        @media (max-height: 780px) { .login-art .login-ai { display: none; } }
        @keyframes login-drift { 0%, 100% { transform: translateY(0); } 50% { transform: translateY(-9px); } }
       
        @media (max-width: 960px) {
          .login-page { grid-template-columns: 1fr; }
          .login-art { display: none; }
          .login-side { padding: 0 0 24px; background: #FFFFFF; }
          /* Topo alto e escuro com a logo grande no meio, cantos de baixo arredondados; o formulário segue na folha branca, sem sobrepor */
          .login-top { display: flex; align-items: center; justify-content: center; width: 100%; box-sizing: border-box; min-height: clamp(240px, 38svh, 380px); padding: max(32px, env(safe-area-inset-top)) 24px 32px; border-radius: 0 0 30px 30px; background: linear-gradient(90deg, #14212C 0%, #0B131C 55%, #070B11 100%); }
          .login-top img { width: min(62%, 280px); height: auto; }
          .login-card { width: 100%; max-width: 420px; margin: 0 auto auto; padding: 30px 24px 8px; box-sizing: border-box; background: transparent; box-shadow: none; border-radius: 0; text-align: center; }
          .login-card h2 { font-size: 1.6rem !important; text-align: center; }
          .login-card form, .login-card label { text-align: left; }
          .login-footer { margin-top: 18px; }
          /* iOS dá zoom em campo com fonte menor que 16px: todos os campos do login ficam em 16px */
          .login-card input { font-size: 16px !important; }
          .login-page { -webkit-text-size-adjust: 100%; text-size-adjust: 100%; }
          /* Criar senha: topo compacto para o formulário ficar à vista com o teclado aberto */
          .login-setpass .login-top { min-height: 0; padding: max(14px, env(safe-area-inset-top)) 24px 14px; border-radius: 0 0 20px 20px; }
          .login-setpass .login-top img { width: 110px; }
          .login-setpass .login-card { padding-top: 16px; }
          .login-setpass .login-card h2 { font-size: 1.3rem !important; }
          .login-page { min-height: 100svh; }
        }
      `}</style>
    </div>
  );
};
