import React, { useMemo, useState } from 'react';
import { PinOff, Users } from 'lucide-react';
import { useAdminState } from '../../../context/AdminStateContext';
import { teamChatStore, useTeamChat } from '../../../services/teamChatStore';
import { conversationTitle, initialsOf, otherMemberOf } from './teamChatUi';

const MAX_VISIBLE = 6;

/**
 * Conversas da equipe fixadas (Fixar no topo), ao lado do Acesso Rápido dos leads.
 * Clique abre a conversa flutuante; botão direito desafixa.
 */
export const PinnedTeamChats: React.FC = () => {
  const { collaborators, currentUser } = useAdminState();
  const chat = useTeamChat();
  const [hovered, setHovered] = useState<string | null>(null);
  const [menu, setMenu] = useState<{ id: string; x: number; y: number } | null>(null);
  const byId = useMemo(() => new Map(collaborators.map(c => [c.id, c])), [collaborators]);
  const myId = currentUser?.id || '';

  const pinned = chat.conversations.filter(c => c.pinned).slice(0, MAX_VISIBLE);
  if (pinned.length === 0) return null;

  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 6, paddingRight: 8, marginRight: 2, borderRight: '1px solid rgba(255,255,255,0.14)' }}>
      {pinned.map(conv => {
        const other = otherMemberOf(conv, myId, byId);
        const title = conversationTitle(conv, myId, byId);
        const isGroup = conv.kind === 'group';
        const unread = conv.muted ? 0 : conv.unreadCount;
        return (
          <div key={conv.id} style={{ position: 'relative' }}>
            <button
              type="button"
              onClick={() => void teamChatStore.openFloating(conv.id)}
              onContextMenu={e => { e.preventDefault(); setMenu({ id: conv.id, x: e.clientX, y: e.clientY }); }}
              onMouseEnter={e => { e.currentTarget.style.transform = 'scale(1.08)'; setHovered(conv.id); }}
              onMouseLeave={e => { e.currentTarget.style.transform = 'scale(1)'; setHovered(null); }}
              aria-label={`Conversa da equipe: ${title}`}
              style={{
                width: 30, height: 30, borderRadius: '50%', padding: 0, cursor: 'pointer', overflow: 'hidden',
                border: unread > 0 ? '2px solid var(--brand, #14A9D7)' : '1.5px dashed rgba(var(--brand-rgb, 20, 169, 215),0.6)',
                background: 'rgba(var(--brand-rgb, 20, 169, 215),0.14)', color: '#FFFFFF', fontSize: '0.66rem', fontWeight: 800,
                display: 'flex', alignItems: 'center', justifyContent: 'center', transition: 'transform 0.15s ease',
              }}
            >
              {other?.avatarUrl ? (
                <img src={other.avatarUrl} alt={title} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
              ) : isGroup ? <Users size={14} color="var(--brand-light, #7DD3FC)" /> : <span>{initialsOf(title)}</span>}
            </button>
            {unread > 0 && (
              <span style={{
                position: 'absolute', top: -3, right: -3, minWidth: 15, height: 15, borderRadius: 999, background: 'var(--brand, #14A9D7)', color: 'var(--brand-on, #fff)',
                fontSize: '0.58rem', fontWeight: 800, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '0 3px',
                border: '1.5px solid #0B1120', pointerEvents: 'none',
              }}>
                {unread > 9 ? '9+' : unread}
              </span>
            )}
            {hovered === conv.id && !menu && (
              <div style={{
                position: 'absolute', top: 36, left: '50%', transform: 'translateX(-50%)', zIndex: 300, pointerEvents: 'none', whiteSpace: 'nowrap',
                background: 'rgba(15, 23, 42, 0.97)', border: '1px solid rgba(255,255,255,0.12)', borderRadius: 8, padding: '7px 10px',
                boxShadow: '0 8px 24px rgba(0,0,0,0.45)', display: 'flex', flexDirection: 'column', gap: 3,
              }}>
                <span style={{ fontSize: '0.72rem', fontWeight: 800, color: '#F8FAFC' }}>{title}</span>
                <span style={{ fontSize: '0.62rem', color: 'var(--brand-light, #7DD3FC)', fontWeight: 700 }}>{isGroup ? 'Grupo da equipe' : 'Equipe'}</span>
              </div>
            )}
          </div>
        );
      })}

      {menu && (
        <>
          <div style={{ position: 'fixed', inset: 0, zIndex: 1000 }} onMouseDown={() => setMenu(null)} />
          <div style={{
            position: 'fixed', top: menu.y + 6, left: menu.x, zIndex: 1001, background: 'var(--adm-bg-card)', border: '1px solid var(--adm-border)',
            borderRadius: 10, padding: 4, boxShadow: '0 8px 24px rgba(0,0,0,0.3)',
          }}>
            <button
              type="button"
              onClick={() => { const id = menu.id; setMenu(null); void teamChatStore.setFlags(id, { pinned: false }).catch(() => undefined); }}
              style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '7px 10px', border: 'none', background: 'transparent', color: 'var(--adm-text-title)', fontSize: '0.78rem', cursor: 'pointer', borderRadius: 8 }}
            >
              <PinOff size={14} /> Desafixar do topo
            </button>
          </div>
        </>
      )}
    </div>
  );
};
