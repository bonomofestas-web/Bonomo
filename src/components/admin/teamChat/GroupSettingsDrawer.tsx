import React, { useMemo, useState } from 'react';
import { Crown, LogOut, Pencil, ShieldCheck, UserMinus, UserPlus, X } from 'lucide-react';
import type { Collaborator, Venue } from '../../../types/admin';
import type { TeamConversation } from '../../../types/teamChat';
import { teamChatService } from '../../../services/teamChatService';
import { teamChatStore } from '../../../services/teamChatStore';
import { PeoplePicker } from './PeoplePicker';
import { TeamAvatar, ghostButtonStyle, iconButtonStyle, primaryButtonStyle } from './teamChatUi';

interface Props {
  conversation: TeamConversation;
  myId: string;
  isDirector: boolean;
  byId: Map<string, Collaborator>;
  reachable: Collaborator[];
  venues: Venue[];
  onlineIds: Set<string>;
  onClose: () => void;
  onError: (msg: string) => void;
}

export const GroupSettingsDrawer: React.FC<Props> = ({ conversation, myId, isDirector, byId, reachable, venues, onlineIds, onClose, onError }) => {
  const canManage = conversation.myRole === 'owner' || conversation.myRole === 'admin' || isDirector;
  const canSetAdmins = conversation.myRole === 'owner' || isDirector;
  const [title, setTitle] = useState(conversation.title || '');
  const [editingTitle, setEditingTitle] = useState(false);
  const [adding, setAdding] = useState(false);
  const [toAdd, setToAdd] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);

  const memberIds = useMemo(() => new Set(conversation.members.map(m => m.collaboratorId)), [conversation.members]);
  const candidates = useMemo(() => reachable.filter(p => !memberIds.has(p.id)), [reachable, memberIds]);

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    try {
      await fn();
      await teamChatStore.reloadConversation(conversation.id);
    } catch (e) {
      onError(e instanceof Error ? e.message : 'Não foi possível salvar');
    } finally {
      setBusy(false);
    }
  };

  const roleLabel = (r: string) => (r === 'owner' ? 'Dono' : r === 'admin' ? 'Admin' : '');
  const sortedMembers = [...conversation.members].sort((a, b) => {
    const rank = (r: string) => (r === 'owner' ? 0 : r === 'admin' ? 1 : 2);
    if (rank(a.role) !== rank(b.role)) return rank(a.role) - rank(b.role);
    return (byId.get(a.collaboratorId)?.name || '').localeCompare(byId.get(b.collaboratorId)?.name || '');
  });

  return (
    <div style={{ position: 'fixed', inset: 0, zIndex: 1100, background: 'rgba(0,0,0,0.35)', display: 'flex', justifyContent: 'flex-end' }} onClick={onClose}>
      <div
        onClick={e => e.stopPropagation()}
        style={{ width: 'min(400px, 100%)', height: '100%', background: 'var(--adm-bg-card)', borderLeft: '1px solid var(--adm-border)', display: 'flex', flexDirection: 'column', boxShadow: '-12px 0 40px rgba(0,0,0,0.25)' }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '14px 16px', borderBottom: '1px solid var(--adm-border)' }}>
          <div style={{ flex: 1, fontWeight: 800, color: 'var(--adm-text-title)' }}>Dados do grupo</div>
          <button type="button" style={iconButtonStyle} onClick={onClose} title="Fechar"><X size={18} /></button>
        </div>

        <div style={{ flex: 1, overflowY: 'auto', padding: 16, display: 'flex', flexDirection: 'column', gap: 16 }}>
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 10 }}>
            <TeamAvatar group size={72} />
            {editingTitle ? (
              <div style={{ display: 'flex', gap: 6, width: '100%' }}>
                <input
                  value={title}
                  autoFocus
                  onChange={e => setTitle(e.target.value.slice(0, 80))}
                  style={{ flex: 1, padding: '8px 10px', borderRadius: 10, border: '1px solid var(--adm-border)', background: 'var(--adm-bg-input)', color: 'var(--adm-text-title)', outline: 'none' }}
                />
                <button
                  type="button"
                  style={primaryButtonStyle}
                  disabled={busy || !title.trim()}
                  onClick={() => run(async () => { await teamChatService.updateGroup(conversation.id, { title: title.trim() }); setEditingTitle(false); })}
                >
                  Salvar
                </button>
              </div>
            ) : (
              <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <span style={{ fontWeight: 800, fontSize: '1.05rem', color: 'var(--adm-text-title)' }}>{conversation.title}</span>
                {canManage && (
                  <button type="button" style={{ ...iconButtonStyle, width: 28, height: 28 }} onClick={() => setEditingTitle(true)} title="Renomear"><Pencil size={14} /></button>
                )}
              </div>
            )}
            <span style={{ fontSize: '0.74rem', color: 'var(--adm-text-muted)' }}>{conversation.members.length} participantes</span>
          </div>

          <div>
            <div style={{ display: 'flex', alignItems: 'center', marginBottom: 8 }}>
              <span style={{ flex: 1, fontWeight: 700, fontSize: '0.8rem', color: 'var(--adm-text-title)' }}>Participantes</span>
              {canManage && !adding && candidates.length > 0 && (
                <button type="button" style={{ ...ghostButtonStyle, padding: '5px 10px' }} onClick={() => setAdding(true)}>
                  <UserPlus size={14} /> Adicionar
                </button>
              )}
            </div>

            {adding && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8, padding: 10, border: '1px solid var(--adm-border)', borderRadius: 12, marginBottom: 10 }}>
                <PeoplePicker
                  people={candidates}
                  venues={venues}
                  selected={toAdd}
                  multi
                  onlineIds={onlineIds}
                  onToggle={id => setToAdd(prev => { const n = new Set(prev); if (n.has(id)) n.delete(id); else n.add(id); return n; })}
                />
                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 6 }}>
                  <button type="button" style={ghostButtonStyle} onClick={() => { setAdding(false); setToAdd(new Set()); }}>Cancelar</button>
                  <button
                    type="button"
                    style={{ ...primaryButtonStyle, opacity: toAdd.size === 0 || busy ? 0.5 : 1 }}
                    disabled={toAdd.size === 0 || busy}
                    onClick={() => run(async () => {
                      await teamChatService.updateGroup(conversation.id, { add: [...toAdd] });
                      setAdding(false);
                      setToAdd(new Set());
                    })}
                  >
                    Adicionar {toAdd.size > 0 ? toAdd.size : ''}
                  </button>
                </div>
              </div>
            )}

            <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
              {sortedMembers.map(m => {
                const person = byId.get(m.collaboratorId);
                const isMe = m.collaboratorId === myId;
                return (
                  <div key={m.collaboratorId} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '6px 4px', borderRadius: 10 }}>
                    <TeamAvatar collaborator={person} size={32} online={onlineIds.has(m.collaboratorId)} />
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontWeight: 700, fontSize: '0.82rem', color: 'var(--adm-text-title)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {person?.name || 'Ex-colaborador'}{isMe ? ' (você)' : ''}
                      </div>
                      {roleLabel(m.role) && (
                        <div style={{ display: 'inline-flex', alignItems: 'center', gap: 3, fontSize: '0.66rem', fontWeight: 700, color: m.role === 'owner' ? '#D4AF37' : 'var(--brand-light, #60A5FA)' }}>
                          {m.role === 'owner' ? <Crown size={10} /> : <ShieldCheck size={10} />} {roleLabel(m.role)}
                        </div>
                      )}
                    </div>
                    {!isMe && m.role !== 'owner' && canSetAdmins && (
                      <button
                        type="button"
                        style={{ ...iconButtonStyle, width: 28, height: 28 }}
                        title={m.role === 'admin' ? 'Tirar admin' : 'Tornar admin'}
                        disabled={busy}
                        onClick={() => run(() => teamChatService.setAdmin(conversation.id, m.collaboratorId, m.role !== 'admin'))}
                      >
                        <ShieldCheck size={14} color={m.role === 'admin' ? 'var(--brand-light, #60A5FA)' : undefined} />
                      </button>
                    )}
                    {!isMe && m.role !== 'owner' && canManage && (
                      <button
                        type="button"
                        style={{ ...iconButtonStyle, width: 28, height: 28 }}
                        title="Remover do grupo"
                        disabled={busy}
                        onClick={() => run(() => teamChatService.updateGroup(conversation.id, { remove: [m.collaboratorId] }))}
                      >
                        <UserMinus size={14} />
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        <div style={{ padding: 16, borderTop: '1px solid var(--adm-border)' }}>
          <button
            type="button"
            style={{ ...ghostButtonStyle, width: '100%', color: '#EF4444', borderColor: 'rgba(239,68,68,0.35)' }}
            disabled={busy}
            onClick={() => {
              if (!window.confirm('Sair deste grupo? Você deixa de ver as mensagens.')) return;
              teamChatStore.leaveGroup(conversation.id).then(onClose).catch(e => onError(e.message));
            }}
          >
            <LogOut size={14} /> Sair do grupo
          </button>
        </div>
      </div>
    </div>
  );
};
