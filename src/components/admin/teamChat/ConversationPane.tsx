import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ArrowDown, ArrowLeft, BellOff, Bell, Loader2, Maximize2, Minus, PictureInPicture2, Pin, PinOff, Settings2, Upload, X } from 'lucide-react';
import type { Collaborator } from '../../../types/admin';
import type { TeamConversation, TeamMessage } from '../../../types/teamChat';
import { teamChatStore, useTeamChat } from '../../../services/teamChatStore';
import { useAdminState } from '../../../context/AdminStateContext';
import { useJobRoleCatalog } from '../../../hooks/useJobRoleCatalog';
import { MessageBubble } from './MessageBubble';
import { Composer, type ComposerHandle } from './Composer';
import { ForwardModal } from './ForwardModal';
import { TeamAvatar, roleLabelOf, venueTagsOf, conversationTitle, formatDayDivider, iconButtonStyle, otherMemberOf, primaryButtonStyle, ghostButtonStyle } from './teamChatUi';

interface Props {
  conversation: TeamConversation;
  myId: string;
  masterId: string;
  byId: Map<string, Collaborator>;
  onlineIds: Set<string>;
  onBack?: () => void;
  onOpenSettings?: () => void;
  onError: (msg: string) => void;
  /** Janela flutuante: cabeçalho compacto com minimizar/fechar/expandir */
  variant?: 'full' | 'floating';
  onMinimize?: () => void;
  onClose?: () => void;
  onExpand?: () => void;
  onPopOut?: () => void;
}

const GROUP_WINDOW_MS = 5 * 60 * 1000;

export const ConversationPane: React.FC<Props> = ({
  conversation, myId, masterId, byId, onlineIds, onBack, onOpenSettings, onError,
  variant = 'full', onMinimize, onClose, onExpand, onPopOut,
}) => {
  const floating = variant === 'floating';
  const { venues } = useAdminState();
  const { titleOf } = useJobRoleCatalog(masterId);
  const chat = useTeamChat();
  const thread = chat.threads[conversation.id];
  const items = useMemo(() => thread?.items || [], [thread]);
  const scrollRef = useRef<HTMLDivElement>(null);
  const composerRef = useRef<ComposerHandle>(null);
  const stickToBottom = useRef(true);
  const prevHeight = useRef(0);
  const prevFirstId = useRef<string | null>(null);
  const [replyTo, setReplyTo] = useState<TeamMessage | null>(null);
  const [editing, setEditing] = useState<TeamMessage | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<TeamMessage | null>(null);
  const [lightbox, setLightbox] = useState<string | null>(null);
  const [forwarding, setForwarding] = useState<TeamMessage | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const [showJump, setShowJump] = useState(false);
  // Marca de "novas mensagens" fixada ao abrir a conversa
  const [unreadMarker] = useState<string | null>(() => (conversation.unreadCount > 0 ? conversation.lastReadAt || '' : null));

  useEffect(() => {
    setReplyTo(null);
    setEditing(null);
    stickToBottom.current = true;
  }, [conversation.id]);

  const byMessageId = useMemo(() => new Map(items.map(m => [m.id, m])), [items]);
  const firstUnreadId = useMemo(() => {
    if (unreadMarker === null) return null;
    return items.find(m => m.senderId !== myId && m.kind !== 'system' && m.createdAt > unreadMarker)?.id || null;
  }, [items, unreadMarker, myId]);

  // Mantém a rolagem: no fim quando chega mensagem; parada no lugar quando carrega antigas
  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const firstId = items[0]?.id || null;
    if (prevFirstId.current && firstId !== prevFirstId.current && prevHeight.current) {
      el.scrollTop = el.scrollHeight - prevHeight.current + el.scrollTop;
    } else if (stickToBottom.current) {
      el.scrollTop = el.scrollHeight;
    }
    prevFirstId.current = firstId;
    prevHeight.current = el.scrollHeight;
  }, [items]);

  const onScroll = () => {
    const el = scrollRef.current;
    if (!el) return;
    const distance = el.scrollHeight - el.scrollTop - el.clientHeight;
    stickToBottom.current = distance < 80;
    setShowJump(distance > 400);
    prevHeight.current = el.scrollHeight;
    if (el.scrollTop < 120 && thread?.hasMore && !thread.loading) {
      void teamChatStore.loadOlder(conversation.id);
    }
  };

  const jumpTo = (id: string) => {
    const node = document.getElementById(`team-msg-${id}`);
    if (node) {
      node.scrollIntoView({ behavior: 'smooth', block: 'center' });
      node.animate?.([{ background: 'rgba(var(--brand-rgb, 20, 169, 215),0.18)' }, { background: 'transparent' }], { duration: 1400 });
    }
  };

  const title = conversationTitle(conversation, myId, byId);
  const other = otherMemberOf(conversation, myId, byId);
  const typingIds = Object.keys(chat.typing[conversation.id] || {});
  const subtitle = typingIds.length > 0
    ? `${typingIds.map(id => byId.get(id)?.name?.split(' ')[0] || 'Alguém').join(', ')} ${typingIds.length > 1 ? 'estão' : 'está'} digitando...`
    : conversation.kind === 'group'
      ? `${conversation.members.length} participantes`
      : other && onlineIds.has(other.id) ? 'Online' : other ? (other.email || '') : '';

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setDragOver(false);
    const files = Array.from(e.dataTransfer.files || []);
    if (files.length) composerRef.current?.addFiles(files);
  };

  return (
    <div
      style={{ display: 'flex', flexDirection: 'column', height: '100%', minWidth: 0, position: 'relative', background: 'var(--adm-bg-app)' }}
      onDragOver={e => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); setDragOver(true); } }}
      onDragLeave={e => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragOver(false); }}
      onDrop={handleDrop}
    >
      {/* Cabeçalho */}
      <div
        onClick={floating ? (e) => { if (e.target === e.currentTarget) onMinimize?.(); } : undefined}
        style={{ display: 'flex', alignItems: 'center', gap: floating ? 8 : 10, padding: floating ? '7px 8px 7px 10px' : '10px 14px', borderBottom: '1px solid var(--adm-border)', background: 'var(--adm-bg-card)', cursor: floating ? 'pointer' : undefined }}
      >
        {onBack && (
          <button type="button" style={iconButtonStyle} onClick={onBack} title="Voltar"><ArrowLeft size={18} /></button>
        )}
        <TeamAvatar collaborator={other} group={conversation.kind === 'group'} label={conversation.kind === 'group' ? null : title} size={floating ? 30 : 38} online={Boolean(other && onlineIds.has(other.id))} />
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontWeight: 800, fontSize: '0.92rem', color: 'var(--adm-text-title)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{title}</div>
          <div style={{ fontSize: '0.72rem', color: typingIds.length ? 'var(--adm-accent)' : 'var(--adm-text-muted)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{subtitle}</div>
          {other && (
            // Cargo e unidades da pessoa: deixa claro com quem e de qual setor se está falando
            <div style={{ display: 'flex', gap: 4, marginTop: 3, flexWrap: floating ? 'nowrap' : 'wrap', overflow: 'hidden' }}>
              <span style={{ flexShrink: 0, padding: '1px 7px', borderRadius: 999, fontSize: '0.62rem', fontWeight: 700, background: 'var(--adm-accent-bg)', color: 'var(--adm-accent)', border: '1px solid var(--adm-accent)', whiteSpace: 'nowrap' }}>
                {roleLabelOf(other, titleOf)}
              </span>
              {venueTagsOf(other, venues).map(v => (
                <span key={v} style={{ padding: '1px 7px', borderRadius: 999, fontSize: '0.62rem', fontWeight: 600, background: 'var(--adm-bg-input)', color: 'var(--adm-text-muted)', border: '1px solid var(--adm-border)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', maxWidth: 160 }}>
                  {v}
                </span>
              ))}
            </div>
          )}
        </div>
        {floating ? (
          <>
            {onExpand && <button type="button" style={{ ...iconButtonStyle, width: 28, height: 28 }} title="Abrir na Central de Mensagens" onClick={onExpand}><Maximize2 size={14} /></button>}
            {onMinimize && <button type="button" style={{ ...iconButtonStyle, width: 28, height: 28 }} title="Minimizar" onClick={onMinimize}><Minus size={16} /></button>}
            {onClose && <button type="button" style={{ ...iconButtonStyle, width: 28, height: 28 }} title="Fechar" onClick={onClose}><X size={16} /></button>}
          </>
        ) : (
        <>
        {onPopOut && (
          <button type="button" style={iconButtonStyle} title="Abrir em janela flutuante" onClick={onPopOut}><PictureInPicture2 size={17} /></button>
        )}
        <button
          type="button"
          style={iconButtonStyle}
          title={conversation.pinned ? 'Desafixar do topo' : 'Fixar no Acesso Rápido (topo)'}
          onClick={() => teamChatStore.setFlags(conversation.id, { pinned: !conversation.pinned }).catch(e => onError(e.message))}
        >
          {conversation.pinned ? <PinOff size={17} /> : <Pin size={17} />}
        </button>
        <button
          type="button"
          style={iconButtonStyle}
          title={conversation.muted ? 'Ativar notificações' : 'Silenciar'}
          onClick={() => teamChatStore.setFlags(conversation.id, { muted: !conversation.muted }).catch(e => onError(e.message))}
        >
          {conversation.muted ? <BellOff size={17} /> : <Bell size={17} />}
        </button>
        {conversation.kind === 'group' && onOpenSettings && (
          <button type="button" style={iconButtonStyle} title="Dados do grupo" onClick={onOpenSettings}><Settings2 size={17} /></button>
        )}
        </>
        )}
      </div>

      {/* Mensagens */}
      <div ref={scrollRef} onScroll={onScroll} style={{ flex: 1, overflowY: 'auto', padding: floating ? '8px 10px 6px' : '12px 18px 8px' }}>
        {thread?.loading && (
          <div style={{ display: 'flex', justifyContent: 'center', padding: 8, color: 'var(--adm-text-muted)' }}><Loader2 size={16} className="animate-spin" /></div>
        )}
        {thread?.loaded && !thread.hasMore && (
          <div style={{ textAlign: 'center', fontSize: '0.72rem', color: 'var(--adm-text-muted)', padding: '6px 0 12px' }}>
            Início da conversa
          </div>
        )}
        {thread?.loaded && items.length === 0 && (
          <div style={{ textAlign: 'center', color: 'var(--adm-text-muted)', fontSize: '0.82rem', padding: '40px 0' }}>
            Nenhuma mensagem ainda. Diga olá.
          </div>
        )}
        {items.map((m, i) => {
          const prev = items[i - 1];
          const newDay = !prev || new Date(prev.createdAt).toDateString() !== new Date(m.createdAt).toDateString();
          const showAuthor = newDay || !prev || prev.senderId !== m.senderId || prev.kind === 'system'
            || new Date(m.createdAt).getTime() - new Date(prev.createdAt).getTime() > GROUP_WINDOW_MS;
          const showUnread = m.id === firstUnreadId;
          // Ultima bolha do bloco (mesmo autor, sem quebra de dia/tempo): recebe o canto "de cauda"
          const next = items[i + 1];
          const isLastInGroup = !next || next.senderId !== m.senderId || next.kind === 'system'
            || new Date(next.createdAt).toDateString() !== new Date(m.createdAt).toDateString()
            || new Date(next.createdAt).getTime() - new Date(m.createdAt).getTime() > GROUP_WINDOW_MS;
          return (
            <React.Fragment key={m.id}>
              {newDay && (
                <div style={{ display: 'flex', justifyContent: 'center', margin: '14px 0 6px', position: 'sticky', top: 4, zIndex: 2 }}>
                  <span style={{ fontSize: '0.68rem', fontWeight: 700, color: 'var(--adm-text-muted)', background: 'var(--adm-bg-card)', border: '1px solid var(--adm-border)', padding: '3px 10px', borderRadius: 999, textTransform: 'capitalize' }}>
                    {formatDayDivider(m.createdAt)}
                  </span>
                </div>
              )}
              {showUnread && (
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, margin: '10px 0', color: 'var(--adm-accent)', fontSize: '0.68rem', fontWeight: 800 }}>
                  <span style={{ flex: 1, height: 1, background: 'var(--adm-accent)', opacity: 0.4 }} />
                  NOVAS MENSAGENS
                  <span style={{ flex: 1, height: 1, background: 'var(--adm-accent)', opacity: 0.4 }} />
                </div>
              )}
              <MessageBubble
                message={m}
                conversation={conversation}
                myId={myId}
                byId={byId}
                replyTo={m.replyToId ? byMessageId.get(m.replyToId) || null : null}
                showAuthor={showAuthor}
                isLastInGroup={isLastInGroup}
                onReply={msg => { setEditing(null); setReplyTo(msg); }}
                onEdit={msg => { setReplyTo(null); setEditing(msg); }}
                onDelete={msg => setConfirmDelete(msg)}
                onReact={(msg, r) => void teamChatStore.toggleReaction(msg, r)}
                onRetry={msg => void teamChatStore.retry(msg)}
                onDiscard={msg => teamChatStore.discardFailed(msg)}
                onJumpTo={jumpTo}
                onOpenImage={setLightbox}
                onForward={setForwarding}
                onCopied={() => onError('Mensagem copiada')}
              />
            </React.Fragment>
          );
        })}
      </div>

      {showJump && (
        <button
          type="button"
          onClick={() => { const el = scrollRef.current; if (el) el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' }); }}
          style={{ position: 'absolute', right: 20, bottom: 96, ...iconButtonStyle, width: 38, height: 38, borderRadius: '50%', background: 'var(--adm-bg-card)', border: '1px solid var(--adm-border)', boxShadow: '0 4px 14px rgba(0,0,0,0.18)' }}
          title="Ir para o fim"
        >
          <ArrowDown size={17} />
        </button>
      )}

      <Composer
        ref={composerRef}
        conversationId={conversation.id}
        masterId={masterId}
        byId={byId}
        replyTo={replyTo}
        editing={editing}
        onCancelReply={() => setReplyTo(null)}
        onCancelEdit={() => setEditing(null)}
        onError={onError}
      />

      {dragOver && (
        <div style={{ position: 'absolute', inset: 0, background: 'rgba(var(--brand-rgb, 20, 169, 215),0.12)', border: '2px dashed var(--adm-accent)', borderRadius: 12, display: 'flex', alignItems: 'center', justifyContent: 'center', pointerEvents: 'none', color: 'var(--adm-accent)', fontWeight: 800, gap: 8 }}>
          <Upload size={20} /> Solte para anexar
        </div>
      )}

      {confirmDelete && (
        <div style={{ position: 'fixed', inset: 0, zIndex: 1200, background: 'rgba(0,0,0,0.45)', display: 'flex', alignItems: 'center', justifyContent: 'center' }} onClick={() => setConfirmDelete(null)}>
          <div onClick={e => e.stopPropagation()} style={{ width: 340, background: 'var(--adm-bg-card)', border: '1px solid var(--adm-border)', borderRadius: 14, padding: 18 }}>
            <div style={{ fontWeight: 800, color: 'var(--adm-text-title)', marginBottom: 6 }}>Apagar mensagem?</div>
            <div style={{ fontSize: '0.8rem', color: 'var(--adm-text-muted)', marginBottom: 16 }}>Ela será apagada para todos da conversa.</div>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <button type="button" style={ghostButtonStyle} onClick={() => setConfirmDelete(null)}>Cancelar</button>
              <button
                type="button"
                style={{ ...primaryButtonStyle, background: '#EF4444' }}
                onClick={() => {
                  const m = confirmDelete;
                  setConfirmDelete(null);
                  teamChatStore.remove(m).catch(e => onError(e.message));
                }}
              >
                Apagar
              </button>
            </div>
          </div>
        </div>
      )}

      {forwarding && (
        <ForwardModal
          message={forwarding}
          myId={myId}
          onClose={() => setForwarding(null)}
          onDone={n => { setForwarding(null); onError(n === 1 ? 'Mensagem encaminhada' : `Mensagem encaminhada para ${n} conversas`); }}
          onError={onError}
        />
      )}

      {lightbox && (
        <div style={{ position: 'fixed', inset: 0, zIndex: 1200, background: 'rgba(0,0,0,0.85)', display: 'flex', alignItems: 'center', justifyContent: 'center' }} onClick={() => setLightbox(null)}>
          <button type="button" style={{ ...iconButtonStyle, position: 'absolute', top: 16, right: 16, color: '#FFF' }} onClick={() => setLightbox(null)} title="Fechar"><X size={22} /></button>
          <img src={lightbox} alt="" style={{ maxWidth: '92vw', maxHeight: '88vh', borderRadius: 8 }} onClick={e => e.stopPropagation()} />
        </div>
      )}
    </div>
  );
};
