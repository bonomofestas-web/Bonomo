import React, { useEffect, useState } from 'react';
import { AlertTriangle } from 'lucide-react';
import { PLAN_LIMIT_EVENT } from '../../lib/supabase';
import { LIMIT_PROMPT_EVENT, LIMIT_REASONS, limitReasonText, openUpgrade } from '../../utils/upgrade';

/** Pop-up de limite do plano atingido. Vem do botão clicado (askUpgrade) ou de uma recusa do servidor. O que foi recusado não fica salvo. */
export const PlanLimitNotice: React.FC = () => {
  const [prompt, setPrompt] = useState<{ key: string; extra: string } | null>(null);
  useEffect(() => {
    const fromButton = (e: Event) => setPrompt((e as CustomEvent).detail);
    const fromServer = (e: Event) => setPrompt({ key: '', extra: String((e as CustomEvent).detail || '') });
    window.addEventListener(LIMIT_PROMPT_EVENT, fromButton);
    window.addEventListener(PLAN_LIMIT_EVENT, fromServer);
    return () => { window.removeEventListener(LIMIT_PROMPT_EVENT, fromButton); window.removeEventListener(PLAN_LIMIT_EVENT, fromServer); };
  }, []);
  if (!prompt) return null;
  const what = LIMIT_REASONS[prompt.key]?.what;
  const close = () => setPrompt(null);
  return (
    <div role="alertdialog" aria-modal="true" onClick={close} style={{ position: 'fixed', inset: 0, zIndex: 100001, background: 'rgba(8,6,16,.6)', display: 'grid', placeItems: 'center', padding: 16 }}>
      <div onClick={e => e.stopPropagation()} style={{ width: '100%', maxWidth: 440, background: 'var(--adm-bg-card)', border: '1px solid #F59E0B', borderRadius: 20, padding: 26, textAlign: 'center', boxShadow: '0 24px 60px rgba(0,0,0,.4)' }}>
        <div style={{ width: 52, height: 52, borderRadius: 16, margin: '0 auto 12px', display: 'grid', placeItems: 'center', background: 'rgba(245,158,11,.16)', color: '#D97706' }}><AlertTriangle size={26} /></div>
        <h2 style={{ margin: '0 0 8px', fontSize: '1.15rem', color: 'var(--adm-text-title)' }}>Atenção{what ? `, o seu limite de ${what} foi atingido` : ', limite do plano atingido'}</h2>
        <p style={{ margin: '0 0 20px', fontSize: '0.88rem', lineHeight: 1.55, color: 'var(--adm-text-muted)' }}>
          Você atingiu o limite do seu plano. Caso queira, você pode realizar upgrade.
          {!what && prompt.extra ? ` ${prompt.extra}` : ''}
        </p>
        <button type="button" onClick={() => { const k = prompt.key; close(); openUpgrade(k ? limitReasonText(k) : 'Você atingiu um limite do seu plano. Para continuar, faça agora o seu upgrade.'); }}
          style={{ width: '100%', padding: '12px 16px', borderRadius: 12, border: 'none', background: 'var(--adm-accent)', color: '#fff', fontWeight: 800, fontSize: '0.9rem', cursor: 'pointer', fontFamily: 'inherit' }}>Realizar upgrade</button>
        <button type="button" onClick={close} style={{ marginTop: 10, background: 'transparent', border: 'none', color: 'var(--adm-text-muted)', fontSize: '0.78rem', cursor: 'pointer', fontFamily: 'inherit', textDecoration: 'underline' }}>Continuar, fazer depois</button>
      </div>
    </div>
  );
};
