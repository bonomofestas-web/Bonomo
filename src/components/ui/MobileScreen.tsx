import React from 'react';
import { createPortal } from 'react-dom';
import { ChevronLeft } from 'lucide-react';
import { useMobileBack, useMobileFullscreen } from '../../hooks/useMobileShell';

interface MobileScreenProps {
  open: boolean;
  onClose: () => void;
  title?: React.ReactNode;
  subtitle?: React.ReactNode;
  /** Acoes no canto direito do cabecalho. */
  actions?: React.ReactNode;
  /** Rodape fixo (botoes principais). */
  footer?: React.ReactNode;
  /** Sem portal: renderiza no lugar (para telas que ja ocupam a area de conteudo). */
  inline?: boolean;
  children: React.ReactNode;
}

/**
 * Tela cheia do celular com cabecalho (voltar, titulo, acoes) e rodape opcional fixo.
 * Esconde a barra flutuante e responde ao voltar do sistema. Usada para detalhes e modais grandes no mobile.
 */
export const MobileScreen: React.FC<MobileScreenProps> = ({ open, onClose, title, subtitle, actions, footer, inline, children }) => {
  useMobileFullscreen(open);
  useMobileBack(open, onClose);
  if (!open) return null;

  const body = (
    <div
      className="f5-screen-in f5-no-sheet"
      style={{
        position: inline ? 'relative' : 'fixed', inset: inline ? undefined : 0, zIndex: inline ? undefined : 100400,
        height: inline ? '100%' : undefined, display: 'flex', flexDirection: 'column',
        background: 'var(--adm-bg-app)', color: 'var(--adm-text-title)',
      }}
    >
      <div style={{ flexShrink: 0, paddingTop: inline ? 0 : 'env(safe-area-inset-top, 0px)', background: 'var(--adm-bg-card)', borderBottom: '1px solid var(--adm-border)' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 4, minHeight: 56, padding: '0 8px 0 4px' }}>
          <button type="button" onClick={onClose} aria-label="Voltar" style={{ width: 44, height: 44, border: 'none', background: 'transparent', color: 'var(--adm-text-title)', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
            <ChevronLeft size={26} />
          </button>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontSize: '1.06rem', fontWeight: 700, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{title}</div>
            {subtitle && <div style={{ fontSize: '0.8rem', color: 'var(--adm-text-muted)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{subtitle}</div>}
          </div>
          {actions && <div style={{ display: 'flex', alignItems: 'center', gap: 4, flexShrink: 0 }}>{actions}</div>}
        </div>
      </div>
      <div style={{ flex: 1, minHeight: 0, overflowY: 'auto', overscrollBehavior: 'contain', WebkitOverflowScrolling: 'touch', paddingBottom: footer ? 0 : 'calc(16px + env(safe-area-inset-bottom, 0px))' }}>
        {children}
      </div>
      {footer && (
        <div style={{ flexShrink: 0, display: 'flex', gap: 10, padding: '12px 16px calc(12px + env(safe-area-inset-bottom, 0px))', borderTop: '1px solid var(--adm-border)', background: 'var(--adm-bg-card)' }}>
          {footer}
        </div>
      )}
    </div>
  );
  return inline ? body : createPortal(body, document.body);
};
