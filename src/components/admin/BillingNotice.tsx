// Cobrança da assinatura: vencida mostra faixa fixa; 7 dias depois, a tela fica bloqueada.
import React from 'react';
import { AlertTriangle, Lock, LogOut, RefreshCw } from 'lucide-react';
import type { BillingState } from '../../utils/entitlements';

const br = (d?: string | null) => (d ? d.split('-').reverse().join('/') : '');

export const BillingBanner: React.FC<{ billing: BillingState }> = ({ billing }) => (
  <div role="alert" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 10, flexWrap: 'wrap', flexShrink: 0, padding: '9px 14px', background: '#B91C1C', color: '#fff', fontSize: '0.8rem', fontWeight: 700, textAlign: 'center' }}>
    <AlertTriangle size={15} />
    <span>
      {billing.reason === 'overdue' && billing.due_date ? `A assinatura venceu em ${br(billing.due_date)}. ` : 'A assinatura está suspensa. '}
      O acesso será bloqueado em {br(billing.block_on)}. Fale com o F5 System para regularizar.
    </span>
  </div>
);

const button: React.CSSProperties = {
  display: 'inline-flex', alignItems: 'center', gap: 7, padding: '10px 16px', borderRadius: 11, cursor: 'pointer', fontWeight: 800, fontSize: '0.82rem',
  border: '1px solid var(--adm-border)', background: 'var(--adm-bg-card)', color: 'var(--adm-text-title)', fontFamily: 'inherit',
};

export const BillingLock: React.FC<{ billing: BillingState; onLogout: () => void }> = ({ billing, onLogout }) => (
  <div style={{ position: 'fixed', inset: 0, zIndex: 100000, background: 'var(--adm-bg-app, #0b0912)', display: 'grid', placeItems: 'center', padding: 20 }}>
    <div style={{ maxWidth: 480, width: '100%', textAlign: 'center', background: 'var(--adm-bg-card)', border: '1px solid var(--adm-border)', borderRadius: 20, padding: 28 }}>
      <Lock size={30} color="#DC2626" />
      <h2 style={{ margin: '12px 0 6px', fontSize: '1.15rem', color: 'var(--adm-text-title)' }}>Acesso bloqueado</h2>
      <p style={{ margin: '0 0 20px', fontSize: '0.86rem', lineHeight: 1.6, color: 'var(--adm-text-muted)' }}>
        {billing.reason === 'canceled' ? 'A assinatura desta conta foi cancelada.'
          : billing.due_date ? `A assinatura venceu em ${br(billing.due_date)} e não foi regularizada.` : 'A assinatura desta conta está suspensa.'}
        {' '}Seus dados continuam guardados e o acesso volta assim que a situação for regularizada com o F5 System.
      </p>
      <div style={{ display: 'flex', gap: 10, justifyContent: 'center', flexWrap: 'wrap' }}>
        <button type="button" style={button} onClick={onLogout}><LogOut size={14} /> Sair</button>
        <button type="button" style={{ ...button, background: 'var(--adm-accent)', borderColor: 'var(--adm-accent)', color: '#fff' }} onClick={() => window.location.reload()}><RefreshCw size={14} /> Já regularizei</button>
      </div>
    </div>
  </div>
);
