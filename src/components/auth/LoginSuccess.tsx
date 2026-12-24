// Tela rápida de "login realizado": aparece por 3 segundos com contagem e some. A marca fica na sessão porque o portal troca de tela assim que o login conclui.
import React, { useEffect, useState } from 'react';
import { CheckCircle2 } from 'lucide-react';

let accountReady = false;
const KEY = 'f5_login_ok';
export const markLoginSuccess = () => { accountReady = false; try { sessionStorage.setItem(KEY, String(Date.now())); } catch { /* sem armazenamento: segue sem a tela */ } };
export const clearLoginSuccess = () => { try { sessionStorage.removeItem(KEY); } catch { /* idem */ } };
const SECONDS = 3;
const READY_EVENT = 'f5-account-ready';
const PENDING_KEY = 'f5_onb_pending';
/** Guarda se esta conta estava no primeiro acesso: ao recarregar a página, a tela já nasce coberta e não mostra o sistema antes das boas-vindas. */
export const rememberOnboarding = (pending: boolean) => { try { if (pending) localStorage.setItem(PENDING_KEY, '1'); else localStorage.removeItem(PENDING_KEY); } catch { /* sem armazenamento */ } };
/** Avisa que a conta já sabe qual tela mostrar (o sistema ou as boas-vindas). */
export const signalAccountReady = () => { accountReady = true; window.dispatchEvent(new Event(READY_EVENT)); };

export const LoginSuccessOverlay: React.FC = () => {
  const [active, setActive] = useState<boolean>(() => {
    try { const t = Number(sessionStorage.getItem(KEY) || 0); sessionStorage.removeItem(KEY); return !!t && Date.now() - t < 60_000; } catch { return false; }
  });
  const [left, setLeft] = useState(SECONDS);
  const [ready, setReady] = useState(accountReady);
  useEffect(() => {
    if (!active) return;
    const on = () => window.setTimeout(() => setReady(true), 150);
    window.addEventListener(READY_EVENT, on);
    if (accountReady) setReady(true);
    const cap = window.setTimeout(() => setReady(true), 12_000); // nunca fica preso
    return () => { window.removeEventListener(READY_EVENT, on); window.clearTimeout(cap); };
  }, [active]);
  useEffect(() => {
    if (!active || left <= 0) return;
    const t = window.setTimeout(() => setLeft(n => n - 1), 1000);
    return () => window.clearTimeout(t);
  }, [active, left]);
  useEffect(() => { if (active && left <= 0 && ready) setActive(false); }, [active, left, ready]);
  if (!active) return null;
  return (
    <div role="status" style={{ position: 'fixed', inset: 0, zIndex: 100003, background: '#f6f8fb', display: 'grid', placeItems: 'center', padding: 24, textAlign: 'center', color: '#0b1526', fontFamily: 'Inter, sans-serif' }}>
      <div>
        <CheckCircle2 size={56} color="#10B981" style={{ marginBottom: 12 }} />
        <h2 style={{ margin: '0 0 6px', fontSize: '1.5rem' }}>Login realizado com sucesso</h2>
        <p style={{ margin: 0, color: '#475569' }}>{left > 0 ? `Entrando em ${left}...` : 'Preparando a sua conta...'}</p>
      </div>
    </div>
  );
};

/** Cobre o sistema, no mesmo tom do primeiro acesso, enquanto se descobre se a conta ainda está nas boas-vindas. */
export const OnboardingCover: React.FC = () => {
  const [on, setOn] = useState<boolean>(() => { try { return localStorage.getItem(PENDING_KEY) === '1' && !accountReady && !new URLSearchParams(window.location.search).has('demo'); } catch { return false; } });
  useEffect(() => {
    if (!on) return;
    const hide = () => setOn(false);
    window.addEventListener(READY_EVENT, hide);
    const cap = window.setTimeout(hide, 10_000);
    return () => { window.removeEventListener(READY_EVENT, hide); window.clearTimeout(cap); };
  }, [on]);
  if (!on) return null;
  return <div aria-hidden style={{ position: 'fixed', inset: 0, zIndex: 99990, background: '#070b13' }} />;
};
