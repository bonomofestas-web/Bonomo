import React, { useMemo, useState } from 'react';
import { Check, Forward, Loader2, Search, X } from 'lucide-react';
import { useAdminState } from '../../../context/AdminStateContext';
import { canTeamChatReach, teamChatStore, useTeamChat } from '../../../services/teamChatStore';
import type { Collaborator } from '../../../types/admin';
import type { TeamMessage } from '../../../types/teamChat';
import { TeamAvatar, conversationTitle, ghostButtonStyle, iconButtonStyle, otherMemberOf, primaryButtonStyle } from './teamChatUi';

interface Props {
  message: TeamMessage;
  myId: string;
  onClose: () => void;
  onDone: (count: number) => void;
  onError: (msg: string) => void;
}

type Target = { key: string; kind: 'conv' | 'person'; id: string; title: string; subtitle: string; collaborator?: Collaborator; group?: boolean };

/** Encaminhar mensagem da equipe: escolhe conversas (diretas e grupos) e pessoas sem conversa ainda */
export const ForwardModal: React.FC<Props> = ({ message, myId, onClose, onDone, onError }) => {
  const { collaborators } = useAdminState();
  const chat = useTeamChat();
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);

  const byId = useMemo(() => new Map(collaborators.map(c => [c.id, c])), [collaborators]);
  const me = byId.get(myId);

  const targets = useMemo<Target[]>(() => {
    const list: Target[] = chat.conversations.map(c => ({
      key: `conv:${c.id}`,
      kind: 'conv',
      id: c.id,
      title: conversationTitle(c, myId, byId),
      subtitle: c.kind === 'group' ? `Grupo · ${c.members.length} participantes` : 'Conversa direta',
      collaborator: otherMemberOf(c, myId, byId),
      group: c.kind === 'group',
    }));
    const withDm = new Set(chat.conversations.filter(c => c.kind === 'direct').flatMap(c => c.members.map(m => m.collaboratorId)));
    collaborators
      .filter(c => c.active && !withDm.has(c.id) && canTeamChatReach(me, c))
      .sort((a, b) => a.name.localeCompare(b.name))
      .forEach(c => list.push({ key: `person:${c.id}`, kind: 'person', id: c.id, title: c.name, subtitle: 'Nova conversa', collaborator: c }));
    const q = query.trim().toLowerCase();
    return q ? list.filter(t => t.title.toLowerCase().includes(q)) : list;
  }, [chat.conversations, collaborators, me, myId, byId, query]);

  const toggle = (key: string) => setSelected(prev => {
    const n = new Set(prev);
    if (n.has(key)) n.delete(key); else n.add(key);
    return n;
  });

  const submit = async () => {
    if (selected.size === 0) return;
    setBusy(true);
    try {
      const keys = [...selected];
      const count = await teamChatStore.forward(message, {
        conversationIds: keys.filter(k => k.startsWith('conv:')).map(k => k.slice(5)),
        collaboratorIds: keys.filter(k => k.startsWith('person:')).map(k => k.slice(7)),
      });
      onDone(count);
    } catch (e) {
      onError(e instanceof Error ? e.message : 'Não foi possível encaminhar');
    } finally {
      setBusy(false);
    }
  };

  const preview = message.body || (message.kind === 'audio' ? 'Áudio' : message.kind === 'image' ? 'Imagem' : 'Arquivo');

  return (
    <div style={{ position: 'fixed', inset: 0, zIndex: 1200, background: 'rgba(0,0,0,0.45)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }} onClick={onClose}>
      <div
        onClick={e => e.stopPropagation()}
        style={{ width: 'min(440px, 100%)', maxHeight: '86vh', display: 'flex', flexDirection: 'column', gap: 10, background: 'var(--adm-bg-card)', border: '1px solid var(--adm-border)', borderRadius: 16, padding: 16, boxShadow: '0 20px 50px rgba(0,0,0,0.3)' }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <Forward size={17} color="var(--adm-accent)" />
          <div style={{ flex: 1, fontWeight: 800, color: 'var(--adm-text-title)' }}>Encaminhar mensagem</div>
          <button type="button" style={iconButtonStyle} onClick={onClose} title="Fechar"><X size={18} /></button>
        </div>
        <div style={{ fontSize: '0.78rem', color: 'var(--adm-text-muted)', background: 'var(--adm-bg-input)', borderLeft: '3px solid var(--adm-accent)', borderRadius: 8, padding: '6px 10px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          {preview}
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '0 10px', borderRadius: 10, border: '1px solid var(--adm-border)', background: 'var(--adm-bg-input)' }}>
          <Search size={14} color="var(--adm-text-muted)" />
          <input value={query} onChange={e => setQuery(e.target.value)} placeholder="Buscar conversa ou pessoa" style={{ flex: 1, border: 'none', outline: 'none', background: 'transparent', color: 'var(--adm-text-title)', fontSize: '0.82rem', padding: '8px 0' }} />
        </div>
        <div style={{ flex: 1, minHeight: 120, maxHeight: 380, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 2 }}>
          {targets.length === 0 && <div style={{ padding: 20, textAlign: 'center', fontSize: '0.8rem', color: 'var(--adm-text-muted)' }}>Nada encontrado.</div>}
          {targets.map(t => {
            const on = selected.has(t.key);
            return (
              <button
                key={t.key}
                type="button"
                onClick={() => toggle(t.key)}
                style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '7px 8px', borderRadius: 10, cursor: 'pointer', textAlign: 'left', border: `1px solid ${on ? 'var(--adm-accent)' : 'transparent'}`, background: on ? 'var(--adm-accent-bg)' : 'transparent' }}
              >
                <TeamAvatar collaborator={t.collaborator} group={t.group} label={t.group ? null : t.title} size={34} />
                <span style={{ flex: 1, minWidth: 0 }}>
                  <span style={{ display: 'block', fontWeight: 700, fontSize: '0.82rem', color: 'var(--adm-text-title)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{t.title}</span>
                  <span style={{ display: 'block', fontSize: '0.7rem', color: 'var(--adm-text-muted)' }}>{t.subtitle}</span>
                </span>
                <span style={{ width: 18, height: 18, borderRadius: 6, border: `1.5px solid ${on ? 'var(--adm-accent)' : 'var(--adm-border)'}`, background: on ? 'var(--adm-accent)' : 'transparent', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                  {on && <Check size={12} color="#FFF" />}
                </span>
              </button>
            );
          })}
        </div>
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
          <button type="button" style={ghostButtonStyle} onClick={onClose}>Cancelar</button>
          <button type="button" style={{ ...primaryButtonStyle, opacity: selected.size === 0 || busy ? 0.5 : 1 }} disabled={selected.size === 0 || busy} onClick={() => void submit()}>
            {busy ? <Loader2 size={14} className="animate-spin" /> : <Forward size={14} />} Encaminhar{selected.size > 0 ? ` (${selected.size})` : ''}
          </button>
        </div>
      </div>
    </div>
  );
};
