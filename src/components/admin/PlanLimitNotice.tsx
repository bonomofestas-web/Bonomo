import React, { useEffect, useState } from 'react';
import { Lock, X } from 'lucide-react';
import { PLAN_LIMIT_EVENT } from '../../lib/supabase';

/** Aviso de limite do plano atingido. O que foi recusado não fica salvo. */
export const PlanLimitNotice: React.FC = () => {
  const [message, setMessage] = useState('');
  useEffect(() => {
    const show = (e: Event) => setMessage(String((e as CustomEvent).detail));
    window.addEventListener(PLAN_LIMIT_EVENT, show);
    return () => window.removeEventListener(PLAN_LIMIT_EVENT, show);
  }, []);
  if (!message) return null;
  return (
    <div role="alert" style={{ position: 'fixed', left: '50%', bottom: 24, transform: 'translateX(-50%)', zIndex: 10000, display: 'flex', alignItems: 'center', gap: 12, maxWidth: 'min(520px, calc(100vw - 32px))', padding: '14px 16px', borderRadius: 14, background: 'var(--adm-bg-card)', border: '1px solid var(--adm-accent)', color: 'var(--adm-text-title)', boxShadow: '0 12px 32px rgba(0,0,0,0.35)' }}>
      <Lock size={18} style={{ color: 'var(--adm-accent)', flexShrink: 0 }} />
      <span style={{ fontSize: '0.86rem', fontWeight: 600, lineHeight: 1.45 }}>Não foi salvo. {message}</span>
      <button type="button" aria-label="Fechar aviso" onClick={() => setMessage('')} style={{ background: 'transparent', border: 'none', color: 'var(--adm-text-muted)', cursor: 'pointer', display: 'flex', padding: 4 }}><X size={16} /></button>
    </div>
  );
};
