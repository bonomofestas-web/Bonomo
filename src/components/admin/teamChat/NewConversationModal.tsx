import React, { useState } from 'react';
import { Loader2, MessageSquarePlus, Users, X } from 'lucide-react';
import type { Collaborator, Venue } from '../../../types/admin';
import { teamChatStore } from '../../../services/teamChatStore';
import { PeoplePicker } from './PeoplePicker';
import { ChatAgentAvatar } from './AgentChatPane';
import type { ChatAgent } from '../../../services/agentChatStore';
import { ghostButtonStyle, iconButtonStyle, primaryButtonStyle } from './teamChatUi';

interface Props {
  initialMode: 'direct' | 'group';
  people: Collaborator[];
  venues: Venue[];
  onlineIds: Set<string>;
  canMixUnits: boolean;
  roleTitleOf?: (c: Collaborator) => string | undefined;
  /** Agentes de IA com quem a pessoa pode conversar (aba Agentes da conversa direta). */
  agents?: ChatAgent[];
  onOpenAgent?: (id: string) => void;
  onClose: () => void;
  onError: (msg: string) => void;
}

export const NewConversationModal: React.FC<Props> = ({ initialMode, people, venues, onlineIds, canMixUnits, roleTitleOf, agents = [], onOpenAgent, onClose, onError }) => {
  const [target, setTarget] = useState<'people' | 'agents'>('people');
  const [mode, setMode] = useState<'direct' | 'group'>(initialMode);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [title, setTitle] = useState('');
  const [busy, setBusy] = useState(false);

  const toggle = (id: string) => {
    if (mode === 'direct') {
      setBusy(true);
      teamChatStore.openDirect(id)
        .then(() => onClose())
        .catch(e => onError(e.message))
        .finally(() => setBusy(false));
      return;
    }
    setSelected(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  };

  const createGroup = async () => {
    if (!title.trim() || selected.size === 0) return;
    setBusy(true);
    try {
      await teamChatStore.createGroup(title.trim(), [...selected]);
      onClose();
    } catch (e) {
      onError(e instanceof Error ? e.message : 'Não foi possível criar o grupo');
    } finally {
      setBusy(false);
    }
  };

  const tab = (key: 'direct' | 'group', label: string, Icon: typeof Users) => (
    <button
      type="button"
      onClick={() => { setMode(key); setSelected(new Set()); }}
      style={{
        flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6, padding: '8px 10px', borderRadius: 10, cursor: 'pointer',
        border: 'none', fontWeight: 700, fontSize: '0.8rem',
        background: mode === key ? 'var(--adm-accent)' : 'transparent', color: mode === key ? '#FFF' : 'var(--adm-text-muted)',
      }}
    >
      <Icon size={15} /> {label}
    </button>
  );

  return (
    <div style={{ position: 'fixed', inset: 0, zIndex: 1100, background: 'rgba(0,0,0,0.45)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }} onClick={onClose}>
      <div
        className="f5-newconv"
        onClick={e => e.stopPropagation()}
        style={{ width: 'min(480px, 100%)', maxHeight: '90vh', display: 'flex', flexDirection: 'column', gap: 12, background: 'var(--adm-bg-card)', border: '1px solid var(--adm-border)', borderRadius: 16, padding: 18, boxShadow: '0 20px 50px rgba(0,0,0,0.3)' }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <div style={{ flex: 1, fontWeight: 800, fontSize: '1rem', color: 'var(--adm-text-title)' }}>Nova conversa</div>
          <button type="button" style={iconButtonStyle} onClick={onClose} title="Fechar"><X size={18} /></button>
        </div>

        <div style={{ display: 'flex', gap: 4, padding: 4, borderRadius: 12, background: 'var(--adm-bg-input)' }}>
          {tab('direct', 'Mensagem direta', MessageSquarePlus)}
          {tab('group', 'Novo grupo', Users)}
        </div>

        {mode === 'group' && (
          <>
            <input
              value={title}
              onChange={e => setTitle(e.target.value.slice(0, 80))}
              placeholder="Nome do grupo"
              className="adm-input"
              style={{ padding: '9px 12px', borderRadius: 10, border: '1px solid var(--adm-border)', background: 'var(--adm-bg-input)', color: 'var(--adm-text-title)', fontSize: '0.86rem', outline: 'none' }}
            />
            <div style={{ fontSize: '0.72rem', color: 'var(--adm-text-muted)' }}>
              {canMixUnits
                ? 'Você pode reunir pessoas de qualquer unidade e setor da conta.'
                : 'Aparecem só as pessoas das unidades em que você trabalha.'}
              {selected.size > 0 && <strong style={{ color: 'var(--adm-accent)' }}> {selected.size} selecionada(s).</strong>}
            </div>
          </>
        )}

        {mode === 'direct' && agents.length > 0 && (
          <div style={{ display: 'flex', gap: 4, padding: 3, borderRadius: 12, background: 'var(--adm-bg-input)', border: '1px solid var(--adm-border)' }}>
            {([['people', 'Pessoas'], ['agents', 'Avatares']] as const).map(([k, label]) => (
              <button
                key={k}
                type="button"
                onClick={() => setTarget(k)}
                className="f5-newconv-seg"
                style={{ flex: 1, padding: '7px 10px', borderRadius: 9, border: 'none', cursor: 'pointer', fontWeight: 700, fontSize: '0.8rem', background: target === k ? 'var(--adm-bg-card)' : 'transparent', color: target === k ? 'var(--adm-text-title)' : 'var(--adm-text-muted)', boxShadow: target === k ? '0 1px 3px rgba(0,0,0,0.12)' : 'none' }}
              >
                {label}
              </button>
            ))}
          </div>
        )}

        {mode === 'direct' && target === 'agents' ? (
          <div style={{ overflowY: 'auto', flex: 1, minHeight: 120, maxHeight: 360, display: 'flex', flexDirection: 'column', gap: 2 }}>
            {agents.map(a => (
              <button
                key={a.id}
                type="button"
                className="f5-newconv-row"
                onClick={() => onOpenAgent?.(a.id)}
                style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '7px 8px', borderRadius: 10, cursor: 'pointer', textAlign: 'left', border: '1px solid transparent', background: 'transparent', color: 'var(--adm-text-title)' }}
              >
                <ChatAgentAvatar agent={a} size={36} />
                <span style={{ flex: 1, minWidth: 0 }}>
                  <span style={{ display: 'block', fontWeight: 700, fontSize: '0.86rem' }}>{a.name}</span>
                  <span style={{ display: 'block', fontSize: '0.72rem', color: 'var(--adm-text-muted)' }}>Avatar de IA</span>
                </span>
              </button>
            ))}
          </div>
        ) : (
        <PeoplePicker
          people={people}
          venues={venues}
          selected={selected}
          onToggle={toggle}
          multi={mode === 'group'}
          onlineIds={onlineIds}
          roleTitleOf={roleTitleOf}
        />
        )}

        {mode === 'group' && (
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
            <button type="button" style={ghostButtonStyle} onClick={onClose}>Cancelar</button>
            <button
              type="button"
              style={{ ...primaryButtonStyle, opacity: !title.trim() || selected.size === 0 || busy ? 0.5 : 1 }}
              disabled={!title.trim() || selected.size === 0 || busy}
              onClick={() => void createGroup()}
            >
              {busy ? <Loader2 size={14} className="animate-spin" /> : <Users size={14} />} Criar grupo
            </button>
          </div>
        )}
        {mode === 'direct' && busy && (
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: '0.76rem', color: 'var(--adm-text-muted)' }}>
            <Loader2 size={13} className="animate-spin" /> Abrindo conversa...
          </div>
        )}
      </div>
    </div>
  );
};
