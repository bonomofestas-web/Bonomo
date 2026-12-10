// Memória do agente (o que foi ensinado no modo treino). Diretoria/Master conferem e apagam.
import { useAdminState } from '../../../context/AdminStateContext';
import { isTeamChatDirector } from '../../../services/teamChatStore';
import type { Collaborator } from '../../../types/admin';
import React, { useEffect, useState } from 'react';
import { Paperclip, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { agentChatStore, type ChatFile, type Knowledge } from '../../../services/agentChatStore';
import { iconButtonStyle } from './teamChatUi';

export const ChatFiles: React.FC<{ files: ChatFile[] }> = ({ files }) => (
  <>
    {files.map(f => f.mime.startsWith('image/') ? (
      <a key={f.url} href={f.url} target="_blank" rel="noreferrer" style={{ display: 'block', marginTop: 6 }}>
        <img src={f.url} alt={f.name} style={{ maxWidth: 240, maxHeight: 200, borderRadius: 10, display: 'block' }} />
      </a>
    ) : f.mime.startsWith('audio/') ? (
      <audio key={f.url} controls preload="none" src={f.url} style={{ display: 'block', marginTop: 6, maxWidth: '100%' }} />
    ) : (
      <a key={f.url} href={f.url} target="_blank" rel="noreferrer" style={{ display: 'flex', alignItems: 'center', gap: 5, marginTop: 6, color: 'var(--adm-accent)' }}>
        <Paperclip size={13} /> {f.name}
      </a>
    ))}
  </>
);

export const AgentMemory: React.FC<{ agentId: string; version: number }> = ({ agentId, version }) => {
  const [items, setItems] = useState<Knowledge[] | null>(null);
  const [removed, setRemoved] = useState(0);
  const { collaborators, currentUser } = useAdminState();
  // apagar da memória é só da Diretoria (o servidor confere)
  const canForget = isTeamChatDirector(collaborators.find(c => c.id === currentUser?.id) || (currentUser as unknown as Collaborator));
  useEffect(() => {
    let alive = true;
    agentChatStore.knowledge(agentId).then(r => { if (alive) setItems(r); }).catch(e => { if (alive) { setItems([]); toast.error(e.message); } });
    return () => { alive = false; };
  }, [agentId, version, removed]);

  const forget = async (k: Knowledge) => {
    if (!window.confirm(`Apagar "${k.title}" da memória do agente?`)) return;
    try { await agentChatStore.forget(k.id); setRemoved(n => n + 1); }
    catch (e) { toast.error(e instanceof Error ? e.message : 'Não foi possível apagar.'); }
  };

  const muted: React.CSSProperties = { fontSize: '0.68rem', color: 'var(--adm-text-muted)' };
  if (!items) return <p style={muted}>Carregando memória...</p>;
  if (!items.length) return <p style={{ ...muted, textAlign: 'center', margin: 'auto' }}>Nada guardado ainda. Ligue o modo treino e ensine o agente.</p>;
  return (
    <>
      {items.map(k => (
        <div key={k.id} style={{ border: '1px solid var(--adm-border)', borderRadius: 12, padding: 10, background: 'var(--adm-bg-card)', fontSize: '0.8rem', color: 'var(--adm-text-title)' }}>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <strong style={{ flex: 1 }}>{k.title}</strong>
            {canForget && <button type="button" title="Apagar da memória" aria-label="Apagar da memória" onClick={() => void forget(k)} style={{ ...iconButtonStyle, color: '#EF4444' }}><Trash2 size={13} /></button>}
          </div>
          <div style={{ whiteSpace: 'pre-wrap', wordBreak: 'break-word', maxHeight: 160, overflowY: 'auto' }}>{k.content}</div>
          <ChatFiles files={k.attachments || []} />
          <div style={muted}>{k.taught_by_name ? `Ensinado por ${k.taught_by_name} · ` : ''}{new Date(k.updated_at).toLocaleDateString('pt-BR')}</div>
        </div>
      ))}
    </>
  );
};
