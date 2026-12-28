// Cobrança da assinatura: vencida mostra faixa fixa; 7 dias depois, a tela fica bloqueada.
import React from 'react';
import { AlertTriangle, LifeBuoy, Lock, LogOut, RefreshCw, X } from 'lucide-react';
import type { BillingState } from '../../utils/entitlements';
import { LIMIT_NAMES, heldLeadsService, limitReached, useLimitState, type HeldLeads } from '../../services/limitService';
import { openUpgrade } from '../../utils/upgrade';
import { contactSupport } from '../../services/billingService';

/** Fala com o suporte pelo canal da Gestão; sem canal configurado, abre a página de upgrade/suporte. */
const talkToSupport = async () => { if (!(await contactSupport())) openUpgrade(); };
const supportBtn: React.CSSProperties = { display: 'inline-flex', alignItems: 'center', gap: 6, background: '#fff', color: '#B91C1C', border: 'none', borderRadius: 8, padding: '4px 12px', fontWeight: 800, cursor: 'pointer', fontFamily: 'inherit', fontSize: '0.78rem' };

const br = (d?: string | null) => (d ? d.split('-').reverse().join('/') : '');

export const BillingBanner: React.FC<{ billing: BillingState }> = ({ billing }) => (
  <div role="alert" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 10, flexWrap: 'wrap', flexShrink: 0, padding: '9px 14px', background: '#B91C1C', color: '#fff', fontSize: '0.8rem', fontWeight: 700, textAlign: 'center' }}>
    <AlertTriangle size={15} />
    <span>
      {billing.state === 'blocked'
        ? `${billing.reason === 'overdue' && billing.due_date ? `A assinatura venceu em ${br(billing.due_date)}. ` : 'A assinatura está suspensa. '}A conta está em modo somente leitura: você vê tudo, mas não consegue registrar nada novo. Renove para voltar ao normal.`
        : `${billing.reason === 'overdue' && billing.due_date ? `A assinatura venceu em ${br(billing.due_date)}. ` : 'A assinatura está suspensa. '}Depois de ${br(billing.block_on)} a conta passa a ser somente leitura. Fale com o F5 System para regularizar.`}
    </span>
    <button type="button" onClick={() => void talkToSupport()} style={supportBtn}><LifeBuoy size={13} /> Renovar / falar com o suporte</button>
  </div>
);

/** Cancelamento pedido: a conta segue funcionando até o fim do período pago. */
export const CancelNotice: React.FC<{ scheduledFor: string; onUndo: () => void }> = ({ scheduledFor, onUndo }) => {
  const until = new Date(new Date(scheduledFor).getTime() - 30 * 86400000);
  const f = (d: Date) => d.toLocaleDateString('pt-BR');
  return (
    <div role="status" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 10, flexWrap: 'wrap', flexShrink: 0, padding: '9px 14px', background: '#B45309', color: '#fff', fontSize: '0.8rem', fontWeight: 700, textAlign: 'center' }}>
      <AlertTriangle size={15} />
      <span>Cancelamento agendado: você usa a conta até {f(until)}. Depois ela fica encerrada por 30 dias, podendo ser reativada, e é apagada em {f(new Date(scheduledFor))}.</span>
      <button type="button" onClick={onUndo} style={{ ...supportBtn, color: '#B45309' }}>Desistir do cancelamento</button>
    </div>
  );
};

/** Limites de volume (leads, contatos): ao estourar, nada novo é criado, nem automaticamente. */
export const LimitBanner: React.FC = () => {
  const state = useLimitState();
  const [held, setHeld] = React.useState<HeldLeads | null>(null);
  // Só o que a pessoa não controla aparece na faixa: leads, contatos e conversas. Espaços de trabalho e avatares só avisam quando ela tenta criar.
  const BANNER_KEYS = ['leads', 'contacts', 'conversations'];
  const hit = BANNER_KEYS.filter(k => limitReached(state, k));
  const [dismissed, setDismissed] = React.useState(false);
  const near = BANNER_KEYS.filter(k => state?.[k] && state[k].limit > 0 && !limitReached(state, k) && state[k].used / state[k].limit >= 0.8)
    .sort((a, b) => state![b].used / state![b].limit - state![a].used / state![a].limit);
  const volume = hit.filter(k => k === 'leads' || k === 'contacts');
  const hasHit = hit.length > 0;
  React.useEffect(() => { void heldLeadsService.get().then(setHeld); }, [hasHit, state]);
  const [busy, setBusy] = React.useState(false);
  const act = async (fn: () => Promise<number>) => {
    setBusy(true);
    try { await fn(); setHeld(await heldLeadsService.get()); } catch (e) { window.alert((e as Error).message); } finally { setBusy(false); }
  };
  if (!hasHit && (held?.count || 0) > 0) {
    return (
      <div role="status" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 10, flexWrap: 'wrap', flexShrink: 0, padding: '9px 14px', background: 'var(--brand-dark, #1D4ED8)', color: 'var(--brand-on, #fff)', fontSize: '0.8rem', fontWeight: 700, textAlign: 'center' }}>
        <AlertTriangle size={15} />
        <span>{held!.count} {held!.count === 1 ? 'contato ficou retido' : 'contatos ficaram retidos'} quando o limite do plano foi atingido.</span>
        <button type="button" disabled={busy} onClick={() => void act(heldLeadsService.release)} style={{ ...supportBtn, color: 'var(--brand-dark, #1D4ED8)' }}>Liberar agora</button>
        <button type="button" disabled={busy} onClick={() => { if (window.confirm('Descartar os contatos retidos? Eles não serão criados.')) void act(heldLeadsService.discard); }} style={{ ...supportBtn, color: 'var(--brand-dark, #1D4ED8)' }}>Descartar</button>
      </div>
    );
  }
  if (!hasHit) {
    // Aviso antecipado (80% e 90%): pode fechar, mas volta a cada recarga. Ao chegar a 100% a faixa não fecha mais.
    if (near.length === 0 || dismissed) return null;
    const k = near[0];
    const p = Math.floor((state![k].used / state![k].limit) * 100);
    const level = p >= 90 ? 90 : 80;
    return (
      <div role="status" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 10, flexWrap: 'wrap', flexShrink: 0, padding: '9px 14px', background: '#FDE68A', color: '#451A03', fontSize: '0.8rem', fontWeight: 700, textAlign: 'center' }}>
        <AlertTriangle size={15} />
        <span>Sua conta já atingiu {level}% do limite de {LIMIT_NAMES[k] || k}. Deseja fazer upgrade?</span>
        <button type="button" onClick={() => openUpgrade(`Sua conta já atingiu ${level}% do limite de ${LIMIT_NAMES[k] || k}. Faça o upgrade antes de chegar ao limite.`)} style={{ background: '#451A03', color: '#fff', border: 'none', borderRadius: 8, padding: '4px 12px', fontWeight: 800, cursor: 'pointer', fontFamily: 'inherit' }}>Fazer upgrade</button>
        <button type="button" aria-label="Fechar aviso" onClick={() => setDismissed(true)} style={{ background: 'transparent', border: 'none', color: '#451A03', cursor: 'pointer', display: 'flex', padding: 4 }}><X size={15} /></button>
      </div>
    );
  }
  const names = hit.map(k => LIMIT_NAMES[k] || k).join(', ');
  const pct = Math.max(...hit.map(k => Math.round((state![k].used / state![k].limit) * 100)));
  const tol = held?.overage_pct ?? 10;
  const heldCount = held?.count || 0;
  return (
    <div role="alert" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 10, flexWrap: 'wrap', flexShrink: 0, padding: '9px 14px', background: '#FBBF24', color: '#451A03', fontSize: '0.8rem', fontWeight: 700, textAlign: 'center' }}>
      <AlertTriangle size={15} />
      <span>
        {volume.length > 0
          ? <>Você está em {pct}% do limite de {names} do plano. Cadastros manuais já estão bloqueados; o que chega pelo WhatsApp ainda entra até {100 + tol}% e, depois disso, fica retido.</>
          : <>Limite do plano atingido: {names}. Para continuar criando, faça o upgrade.</>}
        {heldCount > 0 ? ` ${heldCount} ${heldCount === 1 ? 'contato novo está retido' : 'contatos novos estão retidos'}: faça o upgrade para liberar.` : ''}
      </span>
      <button type="button" onClick={() => openUpgrade(`Você atingiu o limite de ${names} do seu plano. Para continuar, faça agora o seu upgrade.`)} style={{ background: '#451A03', color: '#fff', border: 'none', borderRadius: 8, padding: '4px 12px', fontWeight: 800, cursor: 'pointer', fontFamily: 'inherit' }}>Fazer upgrade</button>
    </div>
  );
};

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
        {billing.reason === 'blocked' ? 'Você foi bloqueado: o acesso a esta conta foi suspenso pelo F5 System.'
          : billing.reason === 'canceled' ? 'A assinatura desta conta foi cancelada.'
          : 'O acesso a esta conta está bloqueado.'}
        {' '}Seus dados continuam guardados. Entre em contato com o suporte para mais informações.
      </p>
      <div style={{ display: 'flex', gap: 10, justifyContent: 'center', flexWrap: 'wrap' }}>
        <button type="button" style={button} onClick={onLogout}><LogOut size={14} /> Sair</button>
        <button type="button" style={button} onClick={() => window.location.reload()}><RefreshCw size={14} /> Já foi resolvido</button>
        <button type="button" style={{ ...button, background: 'var(--adm-accent)', borderColor: 'var(--adm-accent)', color: 'var(--brand-on, #fff)' }} onClick={() => void talkToSupport()}><LifeBuoy size={14} /> Falar com o suporte</button>
      </div>
    </div>
  </div>
);
