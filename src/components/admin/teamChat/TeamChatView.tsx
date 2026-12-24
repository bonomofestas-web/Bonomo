import React, { useEffect, useMemo, useState } from 'react';
import { Bell, BellOff, Bot, Loader2, MessageSquarePlus, MessagesSquare, Pin, Search, Users, WifiOff, X } from 'lucide-react';
import { useAdminState } from '../../../context/AdminStateContext';
import { useJobRoleCatalog } from '../../../hooks/useJobRoleCatalog';
import { presenceService } from '../../../services/presenceService';
import { canTeamChatReach, isTeamChatDirector, teamChatStore, useTeamChat, TEAM_CHAT_OPEN_EVENT } from '../../../services/teamChatStore';
import type { Collaborator } from '../../../types/admin';
import { AdminTeamView } from '../AdminTeamView';
import { AgentsChatView } from './AgentsChatView';
import { AgentChatPane, ChatAgentAvatar, useCanChatWithAgents } from './AgentChatPane';
import { useAgentChat } from '../../../services/agentChatStore';
import { ConversationPane } from './ConversationPane';
import { NewConversationModal } from './NewConversationModal';
import { GroupSettingsDrawer } from './GroupSettingsDrawer';
import { useIsMobile } from '../../../hooks/useIsMobile';
import { useMobileBack, useMobileFullscreen } from '../../../hooks/useMobileShell';
import { TeamAvatar, matchesText, personHaystack, roleLabelOf, venueTagsOf, conversationTitle, formatListTime, iconButtonStyle, otherMemberOf, primaryButtonStyle } from './teamChatUi';

const useIsNarrow = () => {
  const [narrow, setNarrow] = useState(() => typeof window !== 'undefined' && window.innerWidth < 860);
  useEffect(() => {
    const onResize = () => setNarrow(window.innerWidth < 860);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);
  return narrow;
};

const isPendingFirstAccess = (c: Collaborator) =>
  c.role !== 'master' && (Boolean(c.isFirstAccess) || (!c.activatedAt && !c.lastLoginAt));

export const TeamChatView: React.FC = () => {
  const { collaborators, venues, currentUser } = useAdminState();
  const chat = useTeamChat();
  const isMobile = useIsMobile();
  const narrowWindow = useIsNarrow();
  const narrow = narrowWindow || isMobile;
  const myId = currentUser?.id || '';
  const masterId = currentUser?.masterId || currentUser?.id || '';
  const { titleOf } = useJobRoleCatalog(masterId);
  const [tab, setTab] = useState<'chats' | 'people' | 'agents'>('chats');
  const [filter, setFilter] = useState<'all' | 'unread' | 'people' | 'groups' | 'agents'>('all');
  const [query, setQuery] = useState('');
  const [newMode, setNewMode] = useState<'direct' | 'group' | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [onlineIds, setOnlineIds] = useState<Set<string>>(new Set());
  const [notifPerm, setNotifPerm] = useState<NotificationPermission | 'unsupported'>(
    () => (typeof window !== 'undefined' && 'Notification' in window ? Notification.permission : 'unsupported'),
  );

  const byId = useMemo(() => new Map(collaborators.map(c => [c.id, c])), [collaborators]);
  const me = byId.get(myId);
  const isDirector = isTeamChatDirector(me || (currentUser as unknown as Collaborator));
  // Agentes de IA: só Diretoria/Master conversam (servidor e banco conferem); os demais veem os avisos recebidos
  const canUseAgents = useCanChatWithAgents();
  const agentChat = useAgentChat();
  const [agentOpenId, setAgentOpenId] = useState<string | null>(null);
  const agentRows = agentChat.agents.filter(a => ((canUseAgents || Boolean(agentChat.access[a.id])) && a.active && a.external) || agentChat.contacted.includes(a.id));
  const reachable = useMemo(
    () => collaborators
      .filter(c => c.active && !isPendingFirstAccess(c) && canTeamChatReach(me, c))
      .sort((a, b) => a.name.localeCompare(b.name)),
    [collaborators, me],
  );

  useEffect(() => {
    teamChatStore.setNameResolver(id => (id && byId.get(id)?.name) || 'Equipe');
  }, [byId]);

  // Quem está online (presença leve já existente; 1 leitura a cada 2 min com a tela aberta)
  useEffect(() => {
    if (!masterId) return;
    let alive = true;
    const load = () => {
      if (document.visibilityState !== 'visible') return;
      presenceService.listOnline(masterId).then(rows => { if (alive) setOnlineIds(new Set(rows.map(r => r.collaboratorId))); }).catch(() => undefined);
    };
    load();
    const t = setInterval(load, 120000);
    return () => { alive = false; clearInterval(t); };
  }, [masterId]);

  // Pedidos de abertura vindos de "Enviar mensagem" (Pessoas, perfil) ou da notificação
  const handlePendingOpen = () => {
    const req = teamChatStore.takePendingOpen();
    if (!req) return;
    setTab('chats');
    setAgentOpenId(null);
    if (req.conversationId) void teamChatStore.setActive(req.conversationId);
    else if (req.collaboratorId) teamChatStore.openDirect(req.collaboratorId).catch(e => setToast(e.message));
  };
  useEffect(() => {
    if (chat.started && teamChatStore.hasPendingOpen()) handlePendingOpen();
  }); // eslint-disable-line react-hooks/exhaustive-deps
  // Tela já aberta (aba Pessoas): o pedido chega por evento
  useEffect(() => {
    const onOpen = () => { if (teamChatStore.getState().started) handlePendingOpen(); };
    window.addEventListener(TEAM_CHAT_OPEN_EVENT, onOpen);
    return () => window.removeEventListener(TEAM_CHAT_OPEN_EVENT, onOpen);
  }); // eslint-disable-line react-hooks/exhaustive-deps

  // Saindo da tela, nenhuma conversa fica "aberta" (as não lidas voltam a contar)
  useEffect(() => {
    teamChatStore.setCentralOpen(true);
    return () => { teamChatStore.setCentralOpen(false); void teamChatStore.setActive(null); };
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 4500);
    return () => clearTimeout(t);
  }, [toast]);

  const active = chat.conversations.find(c => c.id === chat.activeConversationId) || null;

  const list = useMemo(() => {
    const q = query.trim().toLowerCase();
    return chat.conversations.filter(c => {
      if (filter === 'unread' && c.unreadCount === 0) return false;
      if (filter === 'groups' && c.kind !== 'group') return false;
      if (filter === 'people' && c.kind !== 'direct') return false;
      if (filter === 'agents') return false;
      if (!q) return true;
      return matchesText([conversationTitle(c, myId, byId)], q);
    });
  }, [chat.conversations, filter, query, myId, byId]);

  // Pessoas alcançáveis sem conversa ainda (aparecem na busca)
  const peopleMatches = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return [];
    const withDm = new Set(chat.conversations.filter(c => c.kind === 'direct').flatMap(c => c.members.map(m => m.collaboratorId)));
    return reachable.filter(p => !withDm.has(p.id) && matchesText(personHaystack(p as any), q)).slice(0, 8);
  }, [query, reachable, chat.conversations]);

  const requestNotifications = () => {
    if (!('Notification' in window)) return;
    Notification.requestPermission().then(p => setNotifPerm(p)).catch(() => undefined);
  };

  const paneOpenOnMobile = isMobile && Boolean(active || agentOpenId);
  // Celular: conversa aberta ocupa a tela toda (sem barra inferior) e o voltar do sistema volta para a lista
  useMobileFullscreen(paneOpenOnMobile);
  useMobileBack(paneOpenOnMobile, () => { setAgentOpenId(null); void teamChatStore.setActive(null); });

  const showList = !narrow || (!active && !agentOpenId);
  const showPane = !narrow || Boolean(active || agentOpenId);

  const chip = (key: typeof filter, label: string) => (
    <button
      type="button"
      className="f5-team-chip"
      onClick={() => setFilter(key)}
      style={{
        padding: '4px 10px', borderRadius: 999, fontSize: '0.72rem', fontWeight: 700, cursor: 'pointer', whiteSpace: 'nowrap', flexShrink: 0,
        border: `1px solid ${filter === key ? 'var(--adm-accent)' : 'var(--adm-border)'}`,
        background: filter === key ? 'var(--adm-accent-bg)' : 'transparent', color: filter === key ? 'var(--adm-accent)' : 'var(--adm-text-muted)',
      }}
    >
      {label}
    </button>
  );

  const header = (
    <div className="f5-team-header" style={{ display: paneOpenOnMobile ? 'none' : 'flex', alignItems: 'center', gap: 12, padding: narrow ? '12px 14px' : '16px 24px', borderBottom: '1px solid var(--adm-border)', flexWrap: 'wrap' }}>
      <h1 style={{ margin: 0, fontSize: isMobile ? '1.75rem' : '1.25rem', fontWeight: 800, color: 'var(--adm-text-title)', flex: isMobile ? 1 : undefined }}>{isMobile ? 'Equipe' : 'Central de Mensagens'}</h1>
      <div style={{ display: 'none', gap: 4, padding: 3, borderRadius: 12, background: 'var(--adm-bg-input)', border: '1px solid var(--adm-border)' }}>
        {([['chats', 'Conversas', MessagesSquare], ['people', 'Pessoas', Users], ...(canUseAgents ? [['agents', 'Avatares', Bot] as const] : [])] as const).map(([key, label, Icon]) => (
          <button
            key={key}
            type="button"
            onClick={() => setTab(key)}
            style={{
              display: 'inline-flex', alignItems: 'center', gap: 6, padding: '6px 12px', borderRadius: 9, border: 'none', cursor: 'pointer',
              fontWeight: 700, fontSize: '0.8rem', background: tab === key ? 'var(--adm-accent)' : 'transparent', color: tab === key ? '#FFF' : 'var(--adm-text-muted)',
            }}
          >
            <Icon size={15} /> {label}
          </button>
        ))}
      </div>
      <div style={{ flex: 1 }} />
      {!chat.connected && chat.started && (
        <span title="Tempo real reconectando; a lista é atualizada a cada minuto" style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: '0.72rem', color: '#F59E0B' }}>
          <WifiOff size={14} /> Reconectando
        </span>
      )}
      {notifPerm === 'default' && (
        <button type="button" onClick={requestNotifications} style={{ ...iconButtonStyle, width: 'auto', padding: '0 10px', gap: 6, border: '1px solid var(--adm-border)', fontSize: '0.74rem', fontWeight: 700 }}>
          <Bell size={14} /> Ativar avisos
        </button>
      )}
      {notifPerm === 'denied' && (
        <span title="Avisos bloqueados no navegador" style={{ display: 'inline-flex', color: 'var(--adm-text-muted)' }}><BellOff size={15} /></span>
      )}
      <button type="button" className="f5-team-new" aria-label="Nova conversa" style={primaryButtonStyle} onClick={() => { setTab('chats'); setNewMode('direct'); }}>
        <MessageSquarePlus size={15} /> <span className="f5-team-new-label">Nova conversa</span>
      </button>
    </div>
  );

  return (
    <div className={isMobile ? 'f5-team-mobile' : undefined} style={{ display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0, width: '100%', fontFamily: "'Inter', sans-serif" }}>
      {isMobile && <style>{`
        .f5-team-mobile .f5-team-header { padding: 10px 16px 12px !important; gap: 10px !important; border-bottom: none !important; }
        .f5-team-mobile .f5-team-header > div:first-of-type { order: 3; width: 100%; }
        .f5-team-mobile .f5-team-header > div:first-of-type > button { flex: 1; justify-content: center; min-height: 38px; font-size: 0.86rem !important; }
        .f5-team-mobile .f5-team-new { width: 44px !important; height: 44px !important; padding: 0 !important; border-radius: 22px !important; justify-content: center; }
        .f5-team-mobile .f5-team-new svg { width: 20px; height: 20px; }
        .f5-team-mobile .f5-team-new-label { display: none; }
        .f5-team-mobile input { font-size: 16px !important; }
        .f5-team-mobile .f5-team-chip { min-height: 36px; padding: 0 14px !important; font-size: 0.86rem !important; }
        .f5-team-mobile .f5-team-row { min-height: 72px; padding: 10px 10px !important; gap: 12px !important; }
        .f5-team-mobile .f5-team-row [style*="font-size: 0.88rem"], .f5-team-mobile .f5-team-row [style*="font-size: 0.84rem"] { font-size: 1.05rem !important; }
        .f5-team-mobile .f5-team-row [style*="font-size: 0.8rem"] { font-size: 0.95rem !important; }
        .f5-team-mobile .f5-team-row [style*="font-size: 0.64rem"] { font-size: 0.74rem !important; }
        .f5-team-mobile .f5-team-row [style*="font-size: 0.74rem"] { font-size: 0.9rem !important; }
        .f5-team-mobile .f5-team-row [style*="font-size: 0.66rem"], .f5-team-mobile .f5-team-row [style*="font-size: 0.7rem"] { font-size: 0.78rem !important; }
      `}</style>}
      {header}

      {tab === 'agents' && canUseAgents ? (
        <AgentsChatView narrow={narrow} />
      ) : tab === 'people' ? (
        <div style={{ flex: 1, overflowY: 'auto' }}>
          <AdminTeamView embedded />
        </div>
      ) : (
        <div style={{ flex: 1, minHeight: 0, display: 'flex' }}>
          {showList && (
            <div style={{ width: narrow ? '100%' : 340, flexShrink: 0, borderRight: narrow ? 'none' : '1px solid var(--adm-border)', display: 'flex', flexDirection: 'column', minHeight: 0, background: 'var(--adm-bg-card)' }}>
              <div style={{ padding: '12px 12px 8px', display: 'flex', flexDirection: 'column', gap: 8 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '0 10px', borderRadius: 10, border: '1px solid var(--adm-border)', background: 'var(--adm-bg-input)' }}>
                  <Search size={14} color="var(--adm-text-muted)" />
                  <input
                    value={query}
                    onChange={e => setQuery(e.target.value)}
                    placeholder="Buscar conversa ou pessoa"
                    style={{ flex: 1, border: 'none', outline: 'none', background: 'transparent', color: 'var(--adm-text-title)', fontSize: '0.82rem', padding: '8px 0' }}
                  />
                  {query && <button type="button" style={{ ...iconButtonStyle, width: 22, height: 22 }} onClick={() => setQuery('')}><X size={13} /></button>}
                </div>
                <div data-no-swipe style={{ display: 'flex', gap: 6, overflowX: 'auto', scrollbarWidth: 'none', alignItems: 'center' }}>
                  {chip('all', 'Todas')}
                  {chip('unread', 'Não lidas')}
                  {chip('people', 'Pessoas')}
                  {chip('groups', 'Grupos')}
                  {agentRows.length > 0 && chip('agents', 'Avatares')}
                  <div style={{ flex: 1 }} />
                  <button type="button" onClick={() => setNewMode('group')} className="f5-team-chip" style={{ ...iconButtonStyle, width: 'auto', height: 26, flexShrink: 0, padding: '0 8px', gap: 4, fontSize: '0.72rem', fontWeight: 700, color: 'var(--adm-accent)' }} title="Criar grupo">
                    <Users size={13} /> Grupo
                  </button>
                </div>
              </div>

              <div style={{ flex: 1, overflowY: 'auto', padding: '0 6px 10px', paddingBottom: isMobile ? 'calc(10px + var(--f5-nav-space, 0px))' : undefined }}>
                {chat.loadingInbox && (
                  <div style={{ display: 'flex', justifyContent: 'center', padding: 20, color: 'var(--adm-text-muted)' }}><Loader2 size={18} className="animate-spin" /></div>
                )}
                {chat.error && chat.conversations.length === 0 && (
                  <div style={{ padding: '12px 10px', color: '#EF4444', fontSize: '0.76rem' }}>{chat.error}</div>
                )}
                {!chat.loadingInbox && list.length === 0 && agentRows.length === 0 && peopleMatches.length === 0 && (
                  <div style={{ padding: '30px 16px', textAlign: 'center', color: 'var(--adm-text-muted)', fontSize: '0.8rem', lineHeight: 1.5 }}>
                    {query || filter !== 'all' ? 'Nada encontrado.' : 'Nenhuma conversa ainda. Comece uma em "Nova conversa" ou pela aba Pessoas.'}
                  </div>
                )}
                {filter !== 'groups' && filter !== 'people' && agentRows
                  .filter(a => matchesText([a.name], query) && (filter !== 'unread' || agentChat.unread[a.id]))
                  .map(a => (
                    <button
                      key={a.id}
                      type="button"
                      className="f5-team-row"
                      onClick={() => { setAgentOpenId(a.id); void teamChatStore.setActive(null); }}
                      style={{ width: '100%', display: 'flex', alignItems: 'center', gap: 10, padding: '9px 8px', borderRadius: 12, cursor: 'pointer', textAlign: 'left', border: 'none', marginBottom: 2, background: a.id === agentOpenId ? 'var(--adm-accent-bg)' : 'transparent' }}
                    >
                      <ChatAgentAvatar agent={a} size={42} />
                      <span style={{ flex: 1, minWidth: 0 }}>
                        <span style={{ display: 'block', fontWeight: 700, fontSize: '0.84rem', color: 'var(--adm-text-title)' }}>{a.name}</span>
                        <span style={{ display: 'block', fontSize: '0.7rem', color: 'var(--adm-text-muted)' }}>Avatar de IA</span>
                      </span>
                      {!!agentChat.unread[a.id] && (
                        <span style={{ minWidth: 18, height: 18, padding: '0 5px', borderRadius: 999, background: 'var(--adm-accent)', color: '#FFF', fontSize: '0.64rem', fontWeight: 800, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>{agentChat.unread[a.id]}</span>
                      )}
                    </button>
                  ))}
                {list.map(c => {
                  const other = otherMemberOf(c, myId, byId);
                  const title = conversationTitle(c, myId, byId);
                  const isActive = c.id === chat.activeConversationId;
                  const typing = Object.keys(chat.typing[c.id] || {}).length > 0;
                  const senderPrefix = c.kind === 'group' && c.lastMessageSenderId && c.lastMessagePreview
                    ? `${c.lastMessageSenderId === myId ? 'Você' : (byId.get(c.lastMessageSenderId)?.name.split(' ')[0] || '')}: `
                    : c.lastMessageSenderId === myId && c.lastMessagePreview ? 'Você: ' : '';
                  return (
                    <button
                      key={c.id}
                      type="button"
                      className="f5-team-row"
                      onClick={() => { setAgentOpenId(null); void teamChatStore.setActive(c.id); }}
                      style={{
                        width: '100%', display: 'flex', alignItems: 'center', gap: 10, padding: '9px 8px', borderRadius: 12, cursor: 'pointer', textAlign: 'left',
                        border: 'none', background: isActive ? 'var(--adm-accent-bg)' : 'transparent', marginBottom: 2,
                      }}
                    >
                      <TeamAvatar collaborator={other} group={c.kind === 'group'} label={c.kind === 'group' ? null : title} size={42} online={Boolean(other && onlineIds.has(other.id))} />
                      <div style={{ flex: 1, minWidth: 0 }}>
                        {/* Linha 1: nome + cargo ao lado, horario na direita */}
                        <div style={{ display: 'flex', alignItems: 'baseline', gap: 6, minWidth: 0 }}>
                          <span style={{ fontWeight: c.unreadCount > 0 ? 800 : 700, fontSize: '0.88rem', color: 'var(--adm-text-title)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', flexShrink: 1, minWidth: 0 }}>{title}</span>
                          {other && roleLabelOf(other, titleOf) && (
                            <span style={{ fontSize: '0.7rem', fontWeight: 600, color: 'var(--adm-accent)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', flexShrink: 2, minWidth: 0 }}>· {roleLabelOf(other, titleOf)}</span>
                          )}
                          <span style={{ flex: 1 }} />
                          {c.pinned && <Pin size={11} color="var(--adm-text-muted)" style={{ flexShrink: 0 }} />}
                          <span style={{ fontSize: '0.7rem', color: c.unreadCount > 0 ? 'var(--adm-accent)' : 'var(--adm-text-muted)', fontWeight: c.unreadCount > 0 ? 700 : 500, flexShrink: 0 }}>{formatListTime(c.lastMessageAt || c.createdAt)}</span>
                        </div>
                        {/* Linha 2: ultima mensagem + nao lidas */}
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 2 }}>
                          <span style={{ flex: 1, fontSize: '0.8rem', color: typing ? 'var(--adm-accent)' : 'var(--adm-text-muted)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontWeight: c.unreadCount > 0 ? 700 : 400 }}>
                            {typing ? 'digitando...' : c.lastMessagePreview ? `${senderPrefix}${c.lastMessagePreview}` : 'Sem mensagens'}
                          </span>
                          {c.muted && <BellOff size={12} color="var(--adm-text-muted)" />}
                          {c.unreadCount > 0 && (
                            <span style={{ minWidth: 20, height: 20, padding: '0 6px', borderRadius: 999, background: c.muted ? 'var(--adm-text-muted)' : 'var(--adm-accent)', color: '#FFF', fontSize: '0.68rem', fontWeight: 800, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                              {c.unreadCount > 99 ? '99+' : c.unreadCount}
                            </span>
                          )}
                        </div>
                        {/* Linha 3: negócios da pessoa em etiquetas */}
                        {other && venueTagsOf(other, venues).length > 0 && (
                          <div style={{ display: 'flex', alignItems: 'center', gap: 4, marginTop: 4, overflow: 'hidden', flexWrap: 'nowrap' }}>
                            {venueTagsOf(other, venues).slice(0, 3).map(t => (
                              <span key={t} style={{ flexShrink: 0, padding: '1px 8px', borderRadius: 6, fontSize: '0.64rem', fontWeight: 700, lineHeight: '15px', background: 'var(--adm-bg-input)', color: 'var(--adm-text-muted)', border: '1px solid var(--adm-border)', maxWidth: 140, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{t}</span>
                            ))}
                            {venueTagsOf(other, venues).length > 3 && <span style={{ fontSize: '0.64rem', color: 'var(--adm-text-muted)', flexShrink: 0 }}>+{venueTagsOf(other, venues).length - 3}</span>}
                          </div>
                        )}
                      </div>
                    </button>
                  );
                })}
                {peopleMatches.length > 0 && (
                  <>
                    <div style={{ fontSize: '0.66rem', fontWeight: 800, color: 'var(--adm-text-muted)', padding: '10px 8px 4px', letterSpacing: 0.4 }}>PESSOAS</div>
                    {peopleMatches.map(p => (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => { setQuery(''); teamChatStore.openDirect(p.id).catch(e => setToast(e.message)); }}
                        style={{ width: '100%', display: 'flex', alignItems: 'center', gap: 10, padding: '7px 8px', borderRadius: 12, cursor: 'pointer', textAlign: 'left', border: 'none', background: 'transparent' }}
                      >
                        <TeamAvatar collaborator={p} size={34} online={onlineIds.has(p.id)} />
                        <span style={{ flex: 1, minWidth: 0 }}>
                          <span style={{ display: 'block', fontWeight: 700, fontSize: '0.82rem', color: 'var(--adm-text-title)' }}>{p.name}</span>
                          <span style={{ display: 'block', fontSize: '0.7rem', color: 'var(--adm-text-muted)' }}>{titleOf(p) || p.email}</span>
                        </span>
                      </button>
                    ))}
                  </>
                )}
              </div>
            </div>
          )}

          {showPane && (
            <div style={{ flex: 1, minWidth: 0, minHeight: 0 }}>
              {agentOpenId ? (
                <AgentChatPane key={agentOpenId} agentId={agentOpenId} onBack={narrow ? () => setAgentOpenId(null) : undefined} />
              ) : active ? (
                <ConversationPane
                  key={active.id}
                  conversation={active}
                  myId={myId}
                  masterId={masterId}
                  byId={byId}
                  onlineIds={onlineIds}
                  onBack={narrow ? () => void teamChatStore.setActive(null) : undefined}
                  onOpenSettings={() => setSettingsOpen(true)}
                  onPopOut={() => void teamChatStore.openFloating(active.id)}
                  onError={setToast}
                />
              ) : (
                <div style={{ height: '100%', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 12, color: 'var(--adm-text-muted)', padding: 24, textAlign: 'center' }}>
                  <div style={{ width: 72, height: 72, borderRadius: '50%', background: 'var(--adm-accent-bg)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                    <MessagesSquare size={32} color="var(--adm-accent)" />
                  </div>
                  <div style={{ fontWeight: 800, fontSize: '1rem', color: 'var(--adm-text-title)' }}>Mensagens da equipe</div>
                  <div style={{ fontSize: '0.82rem', maxWidth: 360, lineHeight: 1.5 }}>
                    Converse com quem trabalha com você, crie grupos e compartilhe arquivos e áudios sem sair do F5.
                  </div>
                  <button type="button" style={primaryButtonStyle} onClick={() => setNewMode('direct')}>
                    <MessageSquarePlus size={15} /> Nova conversa
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {newMode && (
        <NewConversationModal
          initialMode={newMode}
          people={reachable}
          venues={venues}
          onlineIds={onlineIds}
          canMixUnits={isDirector}
          roleTitleOf={titleOf}
          agents={agentRows}
          onOpenAgent={(id) => { setNewMode(null); setAgentOpenId(id); void teamChatStore.setActive(null); }}
          onClose={() => setNewMode(null)}
          onError={setToast}
        />
      )}

      {settingsOpen && active && active.kind === 'group' && (
        <GroupSettingsDrawer
          conversation={active}
          myId={myId}
          isDirector={isDirector}
          byId={byId}
          reachable={reachable}
          venues={venues}
          onlineIds={onlineIds}
          onClose={() => setSettingsOpen(false)}
          onError={setToast}
        />
      )}

      {toast && (
        <div style={{ position: 'fixed', bottom: 24, left: '50%', transform: 'translateX(-50%)', zIndex: 1300, background: '#1E293B', color: '#FFF', padding: '10px 16px', borderRadius: 12, fontSize: '0.8rem', boxShadow: '0 10px 30px rgba(0,0,0,0.3)', maxWidth: '90vw' }}>
          {toast}
        </div>
      )}
    </div>
  );
};
