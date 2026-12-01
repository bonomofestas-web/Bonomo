import React, { useEffect, useMemo, useState } from 'react';
import { X } from 'lucide-react';
import { useAdminState } from '../../../context/AdminStateContext';
import { teamChatStore, useTeamChat } from '../../../services/teamChatStore';
import { ConversationPane } from './ConversationPane';
import { TeamAvatar, conversationTitle, otherMemberOf } from './teamChatUi';

const WINDOW_W = 330;
const WINDOW_H = 460;
const EMPTY_SET = new Set<string>();

/**
 * Conversas flutuantes da equipe (canto inferior direito, estilo Messenger).
 * Abertas: janelas lado a lado. Minimizadas: bolinhas empilhadas com contador de não lidas.
 */
export const FloatingChatDock: React.FC = () => {
  const { collaborators, currentUser } = useAdminState();
  const chat = useTeamChat();
  const [narrow, setNarrow] = useState(() => typeof window !== 'undefined' && window.innerWidth < 720);
  const [toast, setToast] = useState<string | null>(null);
  const [hoverBubble, setHoverBubble] = useState<string | null>(null);

  useEffect(() => {
    const onResize = () => setNarrow(window.innerWidth < 720);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 4000);
    return () => clearTimeout(t);
  }, [toast]);

  const byId = useMemo(() => new Map(collaborators.map(c => [c.id, c])), [collaborators]);
  const myId = currentUser?.id || '';
  const masterId = currentUser?.masterId || currentUser?.id || '';

  const items = chat.floating
    .map(f => ({ ...f, conv: chat.conversations.find(c => c.id === f.id) }))
    .filter((f): f is typeof f & { conv: NonNullable<typeof f.conv> } => Boolean(f.conv));
  const open = items.filter(f => !f.minimized);
  const minimized = items.filter(f => f.minimized);

  if (!chat.started || items.length === 0 || narrow) return null;

  const expand = (id: string) => {
    teamChatStore.closeFloating(id);
    teamChatStore.requestOpen({ conversationId: id });
  };

  return (
    <>
      {/* Janelas abertas: a mais nova fica mais perto do canto */}
      <div style={{ position: 'fixed', right: minimized.length ? 84 : 20, bottom: 0, zIndex: 900, display: 'flex', flexDirection: 'row-reverse', alignItems: 'flex-end', gap: 12, pointerEvents: 'none' }}>
        {[...open].reverse().map(f => (
          <div
            key={f.id}
            style={{
              width: WINDOW_W, height: WINDOW_H, pointerEvents: 'auto', display: 'flex', flexDirection: 'column',
              borderRadius: '14px 14px 0 0', overflow: 'hidden', border: '1px solid var(--adm-border)', borderBottom: 'none',
              boxShadow: '0 12px 40px rgba(0,0,0,0.28)', background: 'var(--adm-bg-app)',
            }}
          >
            <ConversationPane
              conversation={f.conv}
              myId={myId}
              masterId={masterId}
              byId={byId}
              onlineIds={EMPTY_SET}
              variant="floating"
              onMinimize={() => teamChatStore.toggleFloatingMinimized(f.id)}
              onClose={() => teamChatStore.closeFloating(f.id)}
              onExpand={() => expand(f.id)}
              onError={setToast}
            />
          </div>
        ))}
      </div>

      {/* Minimizadas: bolinhas empilhadas */}
      {minimized.length > 0 && (
        <div style={{ position: 'fixed', right: 20, bottom: 20, zIndex: 901, display: 'flex', flexDirection: 'column-reverse', gap: 10 }}>
          {minimized.map(f => {
            const other = otherMemberOf(f.conv, myId, byId);
            const title = conversationTitle(f.conv, myId, byId);
            return (
              <div
                key={f.id}
                style={{ position: 'relative' }}
                onMouseEnter={() => setHoverBubble(f.id)}
                onMouseLeave={() => setHoverBubble(null)}
              >
                <button
                  type="button"
                  title={title}
                  onClick={() => void teamChatStore.openFloating(f.id)}
                  style={{ padding: 0, border: 'none', background: 'transparent', cursor: 'pointer', borderRadius: '50%', boxShadow: '0 6px 18px rgba(0,0,0,0.3)', display: 'block' }}
                >
                  <TeamAvatar collaborator={other} group={f.conv.kind === 'group'} label={f.conv.kind === 'group' ? null : title} size={50} />
                </button>
                {f.conv.unreadCount > 0 && (
                  <span style={{ position: 'absolute', top: -3, left: -3, minWidth: 18, height: 18, padding: '0 5px', borderRadius: 999, background: '#EF4444', color: '#FFF', fontSize: '0.62rem', fontWeight: 800, display: 'flex', alignItems: 'center', justifyContent: 'center', border: '2px solid var(--adm-bg-app)' }}>
                    {f.conv.unreadCount > 99 ? '99+' : f.conv.unreadCount}
                  </span>
                )}
                {hoverBubble === f.id && (
                  <>
                    <button
                      type="button"
                      title="Fechar"
                      onClick={() => teamChatStore.closeFloating(f.id)}
                      style={{ position: 'absolute', top: -4, right: -4, width: 20, height: 20, borderRadius: '50%', border: '1px solid var(--adm-border)', background: 'var(--adm-bg-card)', color: 'var(--adm-text-muted)', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 0 }}
                    >
                      <X size={12} />
                    </button>
                    <span style={{ position: 'absolute', right: 60, top: '50%', transform: 'translateY(-50%)', whiteSpace: 'nowrap', padding: '5px 10px', borderRadius: 8, background: 'var(--adm-bg-card)', border: '1px solid var(--adm-border)', color: 'var(--adm-text-title)', fontSize: '0.74rem', fontWeight: 700, boxShadow: '0 4px 14px rgba(0,0,0,0.2)', pointerEvents: 'none' }}>
                      {title}
                    </span>
                  </>
                )}
              </div>
            );
          })}
        </div>
      )}

      {toast && (
        <div style={{ position: 'fixed', bottom: WINDOW_H + 16, right: 20, zIndex: 1300, background: '#1E293B', color: '#FFF', padding: '8px 14px', borderRadius: 10, fontSize: '0.78rem' }}>
          {toast}
        </div>
      )}
    </>
  );
};
