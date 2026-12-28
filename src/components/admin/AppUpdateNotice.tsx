// Aviso de nova versao: cada build publica /version.json; a tela aberta compara com a versao em que foi carregada.
import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { RefreshCw } from 'lucide-react';
import { isOnboardingActive } from '../../utils/onboardingState';
import { DATA_RESET } from '../../utils/appReset';

declare const __BUILD_ID__: string;

interface Release { id: string; version: string; onboarding?: boolean; reset?: string }

const CHECK_EVERY_MS = 10 * 60 * 1000;

const primary: React.CSSProperties = {
  display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 7, border: 'none', borderRadius: 11, cursor: 'pointer',
  background: 'var(--adm-accent, var(--brand, #14A9D7))', color: 'var(--brand-on, #fff)', fontWeight: 800, fontFamily: 'inherit',
};

export const AppUpdateNotice: React.FC = () => {
  const [release, setRelease] = useState<Release | null>(null);
  const [postponed, setPostponed] = useState('');
  const [, setTick] = useState(0);
  useEffect(() => { const bump = () => setTick(n => n + 1); window.addEventListener('f5-onboarding-state', bump); return () => window.removeEventListener('f5-onboarding-state', bump); }, []);

  useEffect(() => {
    if (import.meta.env.DEV) return;
    let cancelled = false;
    const check = async () => {
      if (document.visibilityState !== 'visible') return;
      try {
        const res = await fetch(`/version.json?t=${Date.now()}`, { cache: 'no-store' });
        const data = await res.json() as Release;
        if (!cancelled && data?.id && data.id !== __BUILD_ID__) setRelease(data);
      } catch { /* sem internet ou publicacao em andamento: tenta de novo depois */ }
    };
    void check();
    const timer = window.setInterval(check, CHECK_EVERY_MS);
    window.addEventListener('focus', check);
    document.addEventListener('visibilitychange', check);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
      window.removeEventListener('focus', check);
      document.removeEventListener('visibilitychange', check);
    };
  }, []);

  if (!release) return null;
  // No onboarding só avisa se a versão nova mexe no próprio onboarding; depois dele, o aviso aparece normalmente
  if (isOnboardingActive() && !release.onboarding) return null;
  const update = () => window.location.reload();
  // Versão que reinicia o app: não dá para adiar
  const required = Boolean(release.reset && release.reset !== DATA_RESET);

  // Adiada: faixa fixa no topo, sem botao de fechar
  if (postponed === release.id && !required) {
    return (
      <div role="status" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 12, flexWrap: 'wrap', flexShrink: 0, padding: '8px 14px', background: '#B45309', color: '#fff', fontSize: '0.8rem', fontWeight: 700 }}>
        <span>Há uma nova atualização do sistema ({release.version}).</span>
        <button type="button" onClick={update} style={{ ...primary, background: '#fff', color: '#92400E', padding: '5px 12px', fontSize: '0.76rem' }}>
          <RefreshCw size={13} /> Atualizar agora
        </button>
      </div>
    );
  }

  return createPortal(
    <div style={{ position: 'fixed', inset: 0, zIndex: 100600, background: 'rgba(8,12,24,0.55)', backdropFilter: 'blur(6px)', display: 'grid', placeItems: 'center', padding: 16 }}>
      <div role="alertdialog" aria-modal="true" aria-labelledby="f5-update-title" style={{ width: 'min(420px, 100%)', background: '#fff', color: '#0F172A', borderRadius: 18, padding: 24, textAlign: 'center', boxShadow: '0 24px 70px rgba(0,0,0,0.4)' }}>
        <RefreshCw size={30} color="var(--brand, #14A9D7)" />
        <h3 id="f5-update-title" style={{ margin: '12px 0 6px', fontSize: '1.05rem', fontWeight: 800 }}>Uma nova atualização acabou de chegar</h3>
        <p style={{ margin: 0, fontSize: '0.86rem', fontWeight: 800, color: '#0D82A6' }}>{release.version}</p>
        <p style={{ margin: '10px 0 18px', fontSize: '0.8rem', color: '#475569' }}>Se estiver preenchendo algo, salve antes de atualizar: a página será recarregada.</p>
        <div style={{ display: 'flex', gap: 10, justifyContent: 'center', flexWrap: 'wrap' }}>
          {!required && <button type="button" onClick={() => setPostponed(release.id)} style={{ ...primary, background: 'transparent', color: '#334155', border: '1px solid #CBD5E1', padding: '10px 16px' }}>Fazer depois</button>}
          <button type="button" onClick={update} style={{ ...primary, padding: '10px 18px' }}>Atualizar agora</button>
        </div>
      </div>
    </div>,
    document.body,
  );
};
