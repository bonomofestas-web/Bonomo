// Diretoria libera, por pessoa, a conversa com este agente na Central de Equipe.
import React, { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';
import { useAdminState } from '../../../context/AdminStateContext';
import { agentChatStore, type ChatLevel } from '../../../services/agentChatStore';
import { isTeamChatDirector } from '../../../services/teamChatStore';
import { Select } from '../../ui';

const muted: React.CSSProperties = { fontSize: '0.72rem', color: 'var(--adm-text-muted)', margin: 0 };

export const AgentTeamAccess: React.FC<{ agentId: string }> = ({ agentId }) => {
  const { collaborators, scopedMasterId } = useAdminState();
  const [levels, setLevels] = useState<Record<string, ChatLevel> | null>(null);
  const [saving, setSaving] = useState('');

  const load = useCallback(async () => {
    if (!scopedMasterId) return;
    try { setLevels(await agentChatStore.accessOf(scopedMasterId, agentId)); } catch (e: any) { toast.error(e.message); }
  }, [scopedMasterId, agentId]);
  useEffect(() => { void load(); }, [load]);

  // só gente da mesma conta; a Diretoria já conversa com todos os agentes
  const people = collaborators
    .filter(c => c.active !== false && !(c as any).isAgent && !(c as any).isDev && (c.masterId || c.id) === scopedMasterId && !isTeamChatDirector(c))
    .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));

  const save = async (userId: string, level: ChatLevel | '') => {
    setSaving(userId);
    try {
      await agentChatStore.setAccess(agentId, userId, level);
      await load();
      toast.success('Acesso atualizado.');
    } catch (e: any) { toast.error(e.message); }
    finally { setSaving(''); }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      <p style={muted}>
        Conversa: a pessoa tira dúvidas e conversa com o agente. Conversa e treino: também ensina o agente e vê a memória dele.
        Campanhas continuam só com a Diretoria. O que o agente sabe dos funis dele pode aparecer na conversa.
      </p>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6, maxHeight: 280, overflowY: 'auto' }}>
        {people.map(p => (
          <div key={p.id} style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <span style={{ flex: 1, minWidth: 0, fontSize: '0.78rem', fontWeight: 700, color: 'var(--adm-text-title)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{p.name}</span>
            <Select value={levels?.[p.id] || ''} disabled={!levels || saving === p.id} aria-label={`Acesso de ${p.name}`}
              onChange={e => void save(p.id, e.target.value as ChatLevel | '')} style={{ width: 190 }}>
              <option value="">Sem acesso</option>
              <option value="chat">Conversa</option>
              <option value="train">Conversa e treino</option>
            </Select>
          </div>
        ))}
        {people.length === 0 && <p style={muted}>Nenhuma pessoa para liberar.</p>}
      </div>
    </div>
  );
};
