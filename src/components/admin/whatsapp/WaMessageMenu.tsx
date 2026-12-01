import React, { useState } from 'react';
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
    background: bg, border, boxShadow: '0 2px 6px rgba(0,0,0,0.18)', borderRadius: '50%', width: 28, height: 28,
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
