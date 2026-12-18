import React, { useCallback, useEffect, useState } from 'react';
import { Bell, X } from 'lucide-react';
import { toast } from 'sonner';
import { useIsMobile } from '../../../hooks/useIsMobile';
import { disablePush, enablePush, getPushState, type PushState } from '../../../utils/push';

const DISMISSED = 'f5_push_prompt_dismissed';

export const PUSH_HINT: Record<PushState, string> = {
  on: 'Ativadas neste aparelho. Chegam mesmo com o sistema fechado.',
  off: 'Receba lead novo, mensagem e agendamento mesmo com o sistema fechado.',
  blocked: 'Bloqueadas. Libere as notificações do F5 nas configurações do aparelho.',
  'needs-home-screen': 'No iPhone: toque em Compartilhar no Safari, escolha "Adicionar à Tela de Início" e abra o F5 pelo ícone.',
  unsupported: 'Este navegador não suporta notificações.',
};

export function usePushState() {
  const [state, setState] = useState<PushState | null>(null);
  const [busy, setBusy] = useState(false);
  const refresh = useCallback(() => { void getPushState().then(setState).catch(() => setState('unsupported')); }, []);
  useEffect(refresh, [refresh]);
  const run = async (action: () => Promise<void>, done: string) => {
    setBusy(true);
    try { await action(); toast.success(done); }
    catch (err) { toast.error(err instanceof Error ? err.message : 'Não foi possível concluir.'); }
    finally { setBusy(false); refresh(); }
  };
  return {
    state, busy,
    enable: () => run(enablePush, 'Notificações ativadas neste aparelho.'),
    disable: () => run(disablePush, 'Notificações desligadas neste aparelho.'),
  };
}

/** Convite no celular: aparece até ativar ou fechar. */
export const PushPrompt: React.FC = () => {
  const isMobile = useIsMobile();
  const { state, busy, enable } = usePushState();
  const [hidden, setHidden] = useState(() => localStorage.getItem(DISMISSED) === '1');
  if (!isMobile || hidden || (state !== 'off' && state !== 'needs-home-screen')) return null;
  return (
    <div className="f5-push-prompt" role="dialog" aria-label="Ativar notificações" style={{
      position: 'fixed', left: 12, right: 12, bottom: 'calc(84px + env(safe-area-inset-bottom))', zIndex: 900,
      display: 'flex', alignItems: 'center', gap: 12, padding: '12px 14px', borderRadius: 14,
      background: 'var(--adm-bg-card)', border: '1px solid var(--adm-border)', boxShadow: '0 12px 32px rgba(0,0,0,0.35)',
    }}>
      <Bell size={20} color="var(--adm-accent)" style={{ flexShrink: 0 }} />
      <div style={{ flex: 1, minWidth: 0, fontSize: '0.8rem', lineHeight: 1.4, color: 'var(--adm-text-title)' }}>{PUSH_HINT[state]}</div>
      {state === 'off' && (
        <button type="button" className="adm-btn-primary" disabled={busy} onClick={() => void enable()}
          style={{ height: 36, padding: '0 14px', borderRadius: 10, fontWeight: 800, fontSize: '0.8rem', flexShrink: 0 }}>
          Ativar
        </button>
      )}
      <button type="button" aria-label="Fechar" onClick={() => { localStorage.setItem(DISMISSED, '1'); setHidden(true); }}
        style={{ background: 'none', border: 'none', padding: 6, color: 'var(--adm-text-muted)', cursor: 'pointer', flexShrink: 0 }}>
        <X size={16} />
      </button>
    </div>
  );
};
