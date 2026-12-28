import React, { useEffect, useMemo, useRef, useState } from 'react';
import { MessagesSquare, X } from 'lucide-react';
import { useAdminState } from '../../../context/AdminStateContext';
import { teamChatStore, useTeamChat } from '../../../services/teamChatStore';
import { ConversationPane } from './ConversationPane';
import { AgentChatPane, ChatAgentAvatar } from './AgentChatPane';
import { agentChatStore, useAgentChat } from '../../../services/agentChatStore';
import { TeamAvatar, conversationTitle, otherMemberOf } from './teamChatUi';

const WINDOW_W = 330;
const WINDOW_H = 460;
const EMPTY_SET = new Set<string>();

/**
 * Conversas flutuantes da equipe (canto inferior direito, estilo Messenger).
 * Abertas: janelas lado a lado. Minimizadas: bolinhas empilhadas com contador de não lidas.
 */
export const FloatingChatDock: React.FC<{ autoHide?: boolean }> = ({ autoHide = false }) => {
  const { collaborators, currentUser } = useAdminState();
  const chat = useTeamChat();
  const [narrow, setNarrow] = useState(() => typeof window !== 'undefined' && window.innerWidth < 720);
  const [toast, setToast] = useState<string | null>(null);
  const [hoverBubble, setHoverBubble] = useState<string | null>(null);
  // Telas com botões no canto (WhatsApp, funis): o dock sai de cena e volta com o mouse na borda direita
  const [revealed, setRevealed] = useState(false);
  const hideTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const reveal = () => { if (hideTimer.current) clearTimeout(hideTimer.current); hideTimer.current = null; setRevealed(true); };
  const scheduleHide = () => {
    if (hideTimer.current) clearTimeout(hideTimer.current);
    hideTimer.current = setTimeout(() => setRevealed(false), 700);
  };
  useEffect(() => { setRevealed(false); }, [autoHide]);
  useEffect(() => () => { if (hideTimer.current) clearTimeout(hideTimer.current); }, []);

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

  const agentChat = useAgentChat();
  useEffect(() => agentChatStore.start(masterId, myId), [masterId, myId]);
  const agentItems = agentChat.floating
    .map(f => ({ ...f, agent: agentChat.agents.find(a => a.id === f.id) }))
    .filter(f => Boolean(f.agent));
  const openAgents = agentItems.filter(f => !f.minimized);
  const minimizedAgents = agentItems.filter(f => f.minimized);

  const items = chat.floating
    .map(f => ({ ...f, conv: chat.conversations.find(c => c.id === f.id) }))
    .filter((f): f is typeof f & { conv: NonNullable<typeof f.conv> } => Boolean(f.conv));
  const open = items.filter(f => !f.minimized);
  const minimized = items.filter(f => f.minimized);

  const teamReady = chat.started && items.length > 0;
  if ((!teamReady && agentItems.length === 0) || narrow) return null;
  const hasBubbles = minimized.length + minimizedAgents.length > 0;

  // janela que abriu sozinha precisa aparecer mesmo nas telas em que o dock fica escondido
  const hidden = autoHide && !revealed && !items.some(f => f.peek);
  const hiddenUnread = items.reduce((n, f) => n + (f.conv.muted ? 0 : f.conv.unreadCount), 0)
    + agentItems.reduce((n, f) => n + (agentChat.unread[f.id] || 0), 0);
  const slide: React.CSSProperties = {
    transition: 'transform 0.25s ease, opacity 0.25s ease',
    transform: hidden ? 'translateX(calc(100% + 120px))' : 'translateX(0)',
    opacity: hidden ? 0 : 1,
    pointerEvents: hidden ? 'none' : undefined,
  };
  const hoverHandlers = autoHide ? { onMouseEnter: reveal, onMouseLeave: scheduleHide } : {};

  const expand = (id: string) => {
    teamChatStore.closeFloating(id);
    teamChatStore.requestOpen({ conversationId: id });
  };

  return (
    <>
      {/* Janelas abertas: a mais nova fica mais perto do canto */}
      {autoHide && hidden && (
        // Faixa sensível na borda direita + aba discreta mostrando que há conversas guardadas
        <div
          onMouseEnter={reveal}
          style={{ position: 'fixed', right: 0, top: '30vh', bottom: 0, width: 14, zIndex: 902, display: 'flex', alignItems: 'flex-end', justifyContent: 'flex-end', paddingBottom: 90 }}
        >
          <div
            title="Mensagens da equipe (passe o mouse para mostrar)"
            style={{
              width: 10, height: 56, borderRadius: '8px 0 0 8px', background: hiddenUnread > 0 ? 'var(--brand, #14A9D7)' : 'rgba(148,163,184,0.55)',
              boxShadow: '0 4px 14px rgba(0,0,0,0.25)', display: 'flex', alignItems: 'center', justifyContent: 'center',
            }}
          >
            <MessagesSquare size={8} color="#FFF" />
          </div>
        </div>
      )}

      <div {...hoverHandlers} style={{ position: 'fixed', right: hasBubbles ? 84 : 20, bottom: 0, zIndex: 900, display: 'flex', flexDirection: 'row-reverse', alignItems: 'flex-end', gap: 12, pointerEvents: 'none', ...slide }}>
        {openAgents.map(f => (
          <div
            key={f.id}
            style={{ width: WINDOW_W + 40, height: WINDOW_H, pointerEvents: 'auto', display: 'flex', flexDirection: 'column', borderRadius: '14px 14px 0 0', overflow: 'hidden', border: '1px solid var(--adm-border)', borderBottom: 'none', boxShadow: '0 12px 40px rgba(0,0,0,0.28)', background: 'var(--adm-bg-app)' }}
          >
            <AgentChatPane agentId={f.id} variant="floating" onMinimize={() => agentChatStore.minimize(f.id)} onClose={() => agentChatStore.close(f.id)} />
          </div>
        ))}
        {[...open].reverse().map(f => (
          <div
            key={f.id}
            onPointerDownCapture={() => teamChatStore.engageFloating(f.id)}
            onFocusCapture={() => teamChatStore.engageFloating(f.id)}
            onMouseEnter={() => teamChatStore.holdFloating(f.id, true)}
            onMouseLeave={() => teamChatStore.holdFloating(f.id, false)}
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
      {hasBubbles && (
        <div {...hoverHandlers} style={{ position: 'fixed', right: 20, bottom: 20, zIndex: 901, display: 'flex', flexDirection: 'column-reverse', gap: 10, ...slide }}>
          {minimizedAgents.map(f => (
            <div key={f.id} style={{ position: 'relative' }} onMouseEnter={() => setHoverBubble(f.id)} onMouseLeave={() => setHoverBubble(null)}>
              <button
                type="button"
                title={f.agent!.name}
                onClick={() => agentChatStore.dock(f.id)}
                style={{ padding: 0, border: 'none', background: 'transparent', cursor: 'pointer', borderRadius: '50%', boxShadow: '0 6px 18px rgba(0,0,0,0.3)', display: 'block' }}
              >
                <ChatAgentAvatar agent={f.agent} size={50} />
              </button>
              {!!agentChat.unread[f.id] && (
                <span style={{ position: 'absolute', top: -3, left: -3, minWidth: 18, height: 18, padding: '0 5px', borderRadius: 999, background: '#EF4444', color: '#FFF', fontSize: '0.62rem', fontWeight: 800, display: 'flex', alignItems: 'center', justifyContent: 'center', border: '2px solid var(--adm-bg-app)' }}>
                  {agentChat.unread[f.id]}
                </span>
              )}
              {hoverBubble === f.id && (
                <button type="button" title="Tirar da lateral" onClick={() => agentChatStore.close(f.id)} style={{ position: 'absolute', top: -4, right: -4, width: 20, height: 20, borderRadius: '50%', border: '1px solid var(--adm-border)', background: 'var(--adm-bg-card)', color: 'var(--adm-text-muted)', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 0 }}>
                  <X size={12} />
                </button>
              )}
            </div>
          ))}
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
