// Equipe > Agentes: cada agente de IA com a situação (ativo e conectado) e a conversa individual com ele.
import { useUnitScope } from '../../../hooks/useUnitScope';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Bot, RefreshCw } from 'lucide-react';
import { toast } from 'sonner';
import { useAdminState } from '../../../context/AdminStateContext';
import { agentService, type AiAgent } from '../../../services/agentService';
import { agentConnection, AgentAvatar, AgentStatusDots } from '../aiAgents/agentPresence';
import { controlStyle } from '../funnelViews/FunnelToolbar';
import { AgentChatPane } from './AgentChatPane';

const muted: React.CSSProperties = { fontSize: '0.74rem', color: 'var(--adm-text-muted)', margin: 0 };
const message = (e: unknown) => (e instanceof Error ? e.message : 'Não foi possível concluir.');
const STALE_MS = 10 * 60_000;

export const AgentsChatView: React.FC<{ narrow?: boolean }> = ({ narrow }) => {
  const { funnels, venues } = useAdminState();
  const { unitId } = useUnitScope();
  const [agents, setAgents] = useState<AiAgent[] | null>(null);
  const [agentId, setAgentId] = useState<string | null>(null);
  const [testing, setTesting] = useState(false);

  const agent = agents?.find(a => a.id === agentId) || null;
  const venueOf = (a: AiAgent) => venues.find(v => v.id === funnels.find(f => f.id === a.agent_funnel_id)?.venueId)?.name || 'Sem negócio';

  const loadAgents = useCallback(async () => {
    try {
      const r = await agentService.list();
      setAgents(r.agents.filter(a => a.agent_config.mode !== 'internal'));
    } catch (e) { setAgents([]); toast.error(message(e)); }
  }, []);
  useEffect(() => { void loadAgents(); }, [loadAgents]);

  const test = useCallback(async (id: string) => {
    setTesting(true);
    try { await agentService.testWebhook(id); } catch { /* o resultado aparece na situação */ }
    await loadAgents();
    setTesting(false);
  }, [loadAgents]);

  // ao abrir a conversa, confere a conexão se o último contato é antigo
  const checked = useRef(new Set<string>());
  useEffect(() => {
    if (!agent?.webhook?.enabled || checked.current.has(agent.id)) return;
    checked.current.add(agent.id);
    const last = agent.webhook.last_delivery_at ? new Date(agent.webhook.last_delivery_at).getTime() : 0;
    if (Date.now() - last > STALE_MS) void test(agent.id);
  }, [agent, test]);

  const showList = !narrow || !agent;

  return (
    <div style={{ flex: 1, minHeight: 0, display: 'flex' }}>
      {showList && (
        <div style={{ width: narrow ? '100%' : 340, flexShrink: 0, borderRight: '1px solid var(--adm-border)', background: 'var(--adm-bg-card)', overflowY: 'auto', padding: 6 }}>
          {agents === null && <p style={{ ...muted, padding: 14 }}>Carregando avatares...</p>}
          {agents?.length === 0 && <p style={{ ...muted, padding: 14 }}>Nenhum avatar externo. Crie em Configurações, na área de Avatares.</p>}
          {(unitId ? agents?.filter(a => funnels.some(f => f.id === a.agent_funnel_id)) : agents)?.map(a => (
            <button key={a.id} type="button" onClick={() => setAgentId(a.id)} style={{ width: '100%', display: 'flex', alignItems: 'center', gap: 10, padding: '9px 8px', borderRadius: 12, cursor: 'pointer', textAlign: 'left', border: 'none', marginBottom: 2, background: a.id === agentId ? 'var(--adm-accent-bg)' : 'transparent' }}>
              <AgentAvatar agent={a} size={42} />
              <span style={{ flex: 1, minWidth: 0 }}>
                <span style={{ display: 'block', fontWeight: 700, fontSize: '0.84rem', color: 'var(--adm-text-title)' }}>{a.name}</span>
                <span style={{ ...muted, display: 'block', fontSize: '0.66rem', margin: '1px 0 3px' }}>{venueOf(a)}</span>
                <AgentStatusDots agent={a} />
              </span>
            </button>
          ))}
        </div>
      )}

      {(!narrow || agent) && (
        <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', minHeight: 0 }}>
          {!agent ? (
            <div style={{ margin: 'auto', textAlign: 'center', maxWidth: 360, padding: 24 }}>
              <Bot size={34} color="var(--adm-accent)" />
              <p style={{ ...muted, marginTop: 10, fontSize: '0.84rem' }}>Escolha um avatar para conversar e fazer pedidos, como uma campanha de follow-up.</p>
            </div>
          ) : (
            <AgentChatPane
              key={agent.id}
              agentId={agent.id}
              onBack={narrow ? () => setAgentId(null) : undefined}
              header={(
                <>
                  <AgentStatusDots agent={agent} />
                  <button type="button" disabled={testing || !agent.webhook} onClick={() => void test(agent.id)} style={controlStyle()} title={agentConnection(agent).detail}>
                    <RefreshCw size={14} /> {testing ? 'Testando...' : 'Testar conexão'}
                  </button>
                </>
              )}
            />
          )}
        </div>
      )}
    </div>
  );
};
