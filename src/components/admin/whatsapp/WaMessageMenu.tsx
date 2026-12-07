import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import { BookmarkPlus, ChevronDown, Copy, Forward, Reply, SmilePlus } from 'lucide-react';
import type { LeadActivity } from '../../../types/admin';

/**
 * Ações de uma mensagem de WhatsApp (estilo WhatsApp Web): barra de reações + seta com menu.
 * Emojis aqui são a reação nativa do WhatsApp (exceção à regra de interface sem emoji).
 */
export const WA_REACTION_EMOJIS = ['👍', '❤️', '😂', '😮', '😢', '🙏'];

export const WA_EMOJI_GRID = [
  '😀', '😃', '😄', '😁', '😆', '😅', '😂', '🤣', '😊', '😇', '🙂', '😉', '😍', '🥰', '😘', '😋',
  '😎', '🤩', '🥳', '😏', '😌', '🤔', '🤗', '🤭', '😮', '😢', '😭', '😤', '😱', '🙄', '😴', '🤝',
  '👍', '👎', '👏', '🙌', '🙏', '💪', '👋', '👌', '✌️', '🤞', '❤️', '🧡', '💛', '💚', '💙', '💜',
  '🎉', '🎊', '🎂', '🎁', '🥂', '🍾', '🎈', '✨', '⭐', '🔥', '✅', '❌', '⚠️', '📅', '📍', '📞',
];

interface MenuProps {
  act: LeadActivity;
  isDarkMode?: boolean;
  /** Reação só em mensagens recebidas (regra do WhatsApp) */
  canReact: boolean;
  onReply?: () => void;
  onReact: (emoji: string) => void;
  onForward: () => void;
  onSaveToHistory: () => void;
  onCopied?: () => void;
  align?: 'left' | 'right';
}

export const WaMessageMenu: React.FC<MenuProps> = ({ act, isDarkMode, canReact, onReply, onReact, onForward, onSaveToHistory, onCopied, align = 'left' }) => {
  const [menuOpen, setMenuOpen] = useState(false);
  const [barOpen, setBarOpen] = useState(false);
  const myReaction = act.metadata?.reactions?.me as string | undefined;
  const bg = isDarkMode ? '#202c33' : '#ffffff';
  const border = isDarkMode ? '1px solid rgba(255,255,255,0.1)' : '1px solid #d1d7db';
  const fg = isDarkMode ? '#d1d7db' : '#3b4a54';

  const roundBtn: React.CSSProperties = {
    background: bg, border, boxShadow: '0 1px 2px rgba(0,0,0,0.10)', borderRadius: '50%', width: 28, height: 28,
    display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', color: isDarkMode ? '#8696a0' : '#54656f', flexShrink: 0, padding: 0,
  };
  const items = [
    ...(onReply ? [{ key: 'reply', label: 'Responder', icon: Reply, run: onReply }] : []),
    ...(act.text ? [{ key: 'copy', label: 'Copiar', icon: Copy, run: () => { void navigator.clipboard?.writeText(act.text || '').then(() => onCopied?.()); } }] : []),
    ...(canReact ? [{ key: 'react', label: 'Reagir', icon: SmilePlus, run: () => setBarOpen(true) }] : []),
    { key: 'forward', label: 'Encaminhar', icon: Forward, run: onForward },
    { key: 'history', label: 'Salvar no histórico', icon: BookmarkPlus, run: onSaveToHistory },
  ];

  return (
    <div style={{ position: 'relative', display: 'flex', alignItems: 'center', gap: 4 }} onClick={e => e.stopPropagation()}>
      {canReact && (
        <button type="button" title="Reagir" style={roundBtn} onClick={() => { setMenuOpen(false); setBarOpen(o => !o); }}>
          <SmilePlus size={14} />
        </button>
      )}
      <button type="button" title="Mais opções" style={roundBtn} onClick={() => { setBarOpen(false); setMenuOpen(o => !o); }}>
        <ChevronDown size={15} />
      </button>

      {barOpen && (
        <div style={{
          position: 'absolute', bottom: 34, [align]: 0, zIndex: 30, display: 'flex', gap: 2, padding: '4px 6px', borderRadius: 999,
          background: bg, border, boxShadow: '0 8px 24px rgba(0,0,0,0.25)',
        }}>
          {WA_REACTION_EMOJIS.map(e => (
            <button
              key={e}
              type="button"
              onClick={() => { setBarOpen(false); onReact(e); }}
              title={myReaction === e ? 'Remover reação' : 'Reagir'}
              style={{
                width: 32, height: 32, borderRadius: '50%', border: 'none', cursor: 'pointer', fontSize: '1.15rem', lineHeight: 1,
                background: myReaction === e ? (isDarkMode ? 'rgba(255,255,255,0.12)' : 'rgba(0,0,0,0.08)') : 'transparent',
              }}
            >
              {e}
            </button>
          ))}
        </div>
      )}

      {menuOpen && (
        <div style={{
          position: 'absolute', top: 32, [align]: 0, zIndex: 30, minWidth: 190, padding: 6, borderRadius: 12,
          background: bg, border, boxShadow: '0 12px 32px rgba(0,0,0,0.28)',
        }}>
          {items.map(it => {
            const Icon = it.icon;
            return (
              <button
                key={it.key}
                type="button"
                onClick={() => { setMenuOpen(false); it.run(); }}
                style={{ display: 'flex', alignItems: 'center', gap: 12, width: '100%', padding: '8px 10px', border: 'none', borderRadius: 8, background: 'transparent', cursor: 'pointer', color: fg, fontSize: '0.84rem', textAlign: 'left' }}
                onMouseEnter={e => { e.currentTarget.style.background = isDarkMode ? 'rgba(255,255,255,0.06)' : '#f5f6f6'; }}
                onMouseLeave={e => { e.currentTarget.style.background = 'transparent'; }}
              >
                <Icon size={16} /> {it.label}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};

/** Reações gravadas na mensagem (cliente e nós) */
export const WaReactions: React.FC<{ act: LeadActivity; isDarkMode?: boolean; align?: 'left' | 'right' }> = ({ act, isDarkMode, align = 'left' }) => {
  const r = (act.metadata?.reactions || {}) as { contact?: string; me?: string };
  const list = [r.contact ? { e: r.contact, who: 'Cliente' } : null, r.me ? { e: r.me, who: 'Você' } : null].filter(Boolean) as { e: string; who: string }[];
  if (list.length === 0) return null;
  return (
    <div style={{ display: 'flex', justifyContent: align === 'right' ? 'flex-end' : 'flex-start', marginTop: -6, marginBottom: 2, position: 'relative', zIndex: 1 }}>
      <span
        title={list.map(x => `${x.who}: ${x.e}`).join('  ')}
        style={{
          display: 'inline-flex', alignItems: 'center', gap: 2, padding: '1px 6px', borderRadius: 999, fontSize: '0.85rem', lineHeight: 1.3,
          background: isDarkMode ? '#202c33' : '#ffffff', border: isDarkMode ? '1px solid rgba(255,255,255,0.1)' : '1px solid #e9edef',
          boxShadow: '0 1px 3px rgba(0,0,0,0.15)', margin: '0 10px',
        }}
      >
        {list.map(x => x.e).join('')}
        {list.length > 1 && <span style={{ fontSize: '0.62rem', color: '#8696a0', marginLeft: 2 }}>2</span>}
      </span>
    </div>
  );
};

/**
 * Celular: ao segurar a mensagem, ela fica em destaque no lugar, com a barra de reacoes (e "+" para mais emojis) em cima
 * e o menu de acoes embaixo, como no WhatsApp do iPhone. O fundo escurece e desfoca.
 */
export const WaMessageActionSheet: React.FC<{
  act: LeadActivity | null;
  anchorEl: HTMLElement | null;
  isDarkMode?: boolean;
  canReact: boolean;
  incoming: boolean;
  onClose: () => void;
  onReply?: () => void;
  onReact: (emoji: string) => void;
  onForward: () => void;
  onSaveToHistory: () => void;
  onCopied?: () => void;
}> = ({ act, anchorEl, isDarkMode, canReact, incoming, onClose, onReply, onReact, onForward, onSaveToHistory, onCopied }) => {
  const [moreOpen, setMoreOpen] = useState(false);
  const cloneRef = React.useRef<HTMLDivElement>(null);
  const [layout, setLayout] = useState<{ top: number; left: number; width: number; maxH: number; barTop: number; menuTop: number } | null>(null);

  const items = act ? [
    ...(onReply ? [{ key: 'reply', label: 'Responder', icon: Reply, run: onReply, danger: false }] : []),
    { key: 'forward', label: 'Encaminhar', icon: Forward, run: onForward, danger: false },
    ...(act.text ? [{ key: 'copy', label: 'Copiar', icon: Copy, run: () => { void navigator.clipboard?.writeText(act.text || '').then(() => onCopied?.()); }, danger: false }] : []),
    { key: 'history', label: 'Salvar no histórico', icon: BookmarkPlus, run: onSaveToHistory, danger: false },
  ] : [];

  React.useLayoutEffect(() => {
    if (!anchorEl) return;
    const r = anchorEl.getBoundingClientRect();
    const vh = window.innerHeight;
    const safeTop = 12 + (parseInt(getComputedStyle(document.documentElement).getPropertyValue('--f5-safe-top')) || 0);
    const BAR_H = canReact ? 58 : 0;
    const MENU_H = items.length * 54 + 12;
    const GAP = 10;
    const maxH = Math.max(120, vh - safeTop - BAR_H - MENU_H - GAP * 2 - 24);
    const h = Math.min(r.height, maxH);
    const minTop = safeTop + BAR_H + (BAR_H ? GAP : 0);
    const maxTop = vh - h - MENU_H - GAP - 24;
    const top = Math.max(minTop, Math.min(r.top, maxTop));
    setLayout({ top, left: r.left, width: r.width, maxH, barTop: top - BAR_H - GAP, menuTop: top + h + GAP });
  }, [anchorEl, canReact, items.length]);

  if (!act || !anchorEl || !layout) return null;
  const myReaction = act.metadata?.reactions?.me as string | undefined;
  const panelBg = isDarkMode ? 'rgba(32,44,51,0.96)' : 'rgba(255,255,255,0.96)';
  const fg = isDarkMode ? '#e9edef' : '#111b21';
  const vw = window.innerWidth;
  const menuW = Math.min(260, vw - 24);
  const menuLeft = incoming ? Math.max(12, layout.left) : Math.min(vw - menuW - 12, layout.left + layout.width - menuW);
  const barW = Math.min(vw - 24, 340);
  const barLeft = incoming ? Math.max(12, Math.min(layout.left, vw - barW - 12)) : Math.max(12, Math.min(layout.left + layout.width - barW, vw - barW - 12));

  return createPortal(
    <div
      onClick={onClose}
      className="f5-sheet-backdrop"
      style={{ position: 'fixed', inset: 0, zIndex: 100500, background: 'rgba(0,0,0,0.38)', WebkitBackdropFilter: 'blur(10px)', backdropFilter: 'blur(10px)' }}
    >
      {/* Mensagem em destaque (copia visual no mesmo lugar) */}
      <div
        ref={cloneRef}
        aria-hidden="true"
        style={{ position: 'fixed', top: layout.top, left: layout.left, width: layout.width, maxHeight: layout.maxH, overflow: 'hidden', pointerEvents: 'none', borderRadius: 14, boxShadow: '0 10px 30px rgba(0,0,0,0.35)', animation: 'f5PopIn 0.18s ease-out' }}
        dangerouslySetInnerHTML={{ __html: anchorEl.innerHTML }}
      />

      {/* Barra de reacoes */}
      {canReact && (
        <div
          onClick={e => e.stopPropagation()}
          style={{ position: 'fixed', top: layout.barTop, left: barLeft, width: barW, display: 'flex', alignItems: 'center', justifyContent: 'space-around', padding: '6px 6px', borderRadius: 999, background: panelBg, boxShadow: '0 8px 28px rgba(0,0,0,0.3)', animation: 'f5PopIn 0.18s ease-out' }}
        >
          {WA_REACTION_EMOJIS.map(e => (
            <button
              key={e}
              type="button"
              onClick={() => { onClose(); onReact(e); }}
              aria-label={myReaction === e ? 'Remover reação' : 'Reagir'}
              style={{ width: 44, height: 44, borderRadius: '50%', border: 'none', fontSize: '1.75rem', lineHeight: 1, background: myReaction === e ? (isDarkMode ? 'rgba(255,255,255,0.16)' : 'rgba(0,0,0,0.09)') : 'transparent', padding: 0 }}
            >
              {e}
            </button>
          ))}
          <button
            type="button"
            onClick={() => setMoreOpen(v => !v)}
            aria-label="Mais reações"
            style={{ width: 38, height: 38, borderRadius: '50%', border: 'none', background: isDarkMode ? 'rgba(255,255,255,0.12)' : 'rgba(0,0,0,0.08)', color: fg, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 0, fontSize: '1.4rem', lineHeight: 1 }}
          >
            +
          </button>
        </div>
      )}

      {/* Mais emojis */}
      {canReact && moreOpen && (
        <div
          onClick={e => e.stopPropagation()}
          style={{ position: 'fixed', left: 12, right: 12, bottom: 'calc(12px + env(safe-area-inset-bottom, 0px))', maxHeight: '42dvh', overflowY: 'auto', padding: 10, borderRadius: 20, background: panelBg, boxShadow: '0 -8px 30px rgba(0,0,0,0.3)', display: 'grid', gridTemplateColumns: 'repeat(8, 1fr)', gap: 2, zIndex: 2 }}
        >
          {WA_EMOJI_GRID.map(e => (
            <button key={e} type="button" onClick={() => { onClose(); onReact(e); }} style={{ height: 40, border: 'none', background: 'transparent', fontSize: '1.45rem', lineHeight: 1, padding: 0 }}>{e}</button>
          ))}
        </div>
      )}

      {/* Menu de acoes */}
      {!moreOpen && (
        <div
          onClick={e => e.stopPropagation()}
          style={{ position: 'fixed', top: layout.menuTop, left: menuLeft, width: menuW, padding: 6, borderRadius: 20, background: panelBg, boxShadow: '0 12px 36px rgba(0,0,0,0.32)', animation: 'f5PopIn 0.18s ease-out' }}
        >
          {items.map((it, i) => {
            const Icon = it.icon;
            return (
              <button
                key={it.key}
                type="button"
                onClick={() => { onClose(); it.run(); }}
                style={{ display: 'flex', alignItems: 'center', gap: 14, width: '100%', height: 54, padding: '0 16px', border: 'none', borderTop: i > 0 ? (isDarkMode ? '1px solid rgba(255,255,255,0.07)' : '1px solid rgba(0,0,0,0.06)') : 'none', background: 'transparent', color: it.danger ? '#E11D48' : fg, fontSize: '1.05rem', fontWeight: 500, textAlign: 'left' }}
              >
                <Icon size={22} /> <span style={{ flex: 1 }}>{it.label}</span>
              </button>
            );
          })}
        </div>
      )}
    </div>,
    document.body,
  );
};
