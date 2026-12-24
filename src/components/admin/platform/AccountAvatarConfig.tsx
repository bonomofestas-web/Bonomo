// Gestão: o mesmo cartão de configuração de avatar da conta (chaves com permissões, revogar, webhook, guia de conexão,
// foto, negócio e funis), aberto NA conta do cliente. Enquanto esta tela está aberta, o agentService age na conta do cliente.
import React, { useCallback, useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { AgentCard, KeyRevealModal, WebhookSecretModal } from '../AdminAiAgentsPanel';
import { agentService, setAgentAccountScope, type AiAgent } from '../../../services/agentService';

type Structure = { venues: Array<{ id: string; name: string }>; funnels: Array<{ id: string; name: string; venueId: string | null; isPostSale: boolean }> };

export const AccountAvatarConfig: React.FC<{ masterId: string; agentId: string; onChanged?: () => void }> = ({ masterId, agentId, onChanged }) => {
  const [agent, setAgent] = useState<AiAgent | null>(null);
  const [structure, setStructure] = useState<Structure | null>(null);
  const [missing, setMissing] = useState(false);
  const [key, setKey] = useState<string | null>(null);
  const [secret, setSecret] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const [list, st] = await Promise.all([agentService.list(), agentService.accountStructure()]);
      const a = list.agents.find(x => x.id === agentId) || null;
      setAgent(a); setMissing(!a);
      setStructure({ venues: st.venues, funnels: st.funnels.map(f => ({ id: f.id, name: f.name, venueId: f.venue_id, isPostSale: Boolean(f.is_post_sale) })) });
    } catch (e: any) { toast.error(e.message || 'Não foi possível carregar o avatar.'); }
  }, [agentId]);

  useEffect(() => {
    setAgentAccountScope(masterId);
    void load();
    return () => setAgentAccountScope(null);
  }, [masterId, load]);

  if (missing) return <div style={{ fontSize: '0.8rem', color: 'var(--adm-text-muted)' }}>Avatar não encontrado na conta.</div>;
  if (!agent || !structure) return <div style={{ padding: 12 }}><Loader2 size={16} className="spin" /></div>;
  const savedFunnels = agent.agent_funnel_ids?.length ? agent.agent_funnel_ids : agent.agent_funnel_id ? [agent.agent_funnel_id] : [];
  const venueId = structure.funnels.find(f => f.id === savedFunnels[0])?.venueId || null;
  const funnelName = (id?: string | null) => structure.funnels.find(f => f.id === id)?.name || 'Funil';

  return (
    <>
      {key && <KeyRevealModal apiKey={key} mcpUrl={`${window.location.origin}/api/mcp`} onClose={() => setKey(null)} />}
      {secret && <WebhookSecretModal secret={secret} onClose={() => setSecret(null)} />}
      <AgentCard
        key={`${agent.id}:${agent.updated_at || ''}:${agent.webhook?.url || ''}`}
        agent={agent}
        venueId={venueId}
        open
        onToggle={() => undefined}
        funnelName={funnelName}
        onChanged={async () => { await load(); onChanged?.(); }}
        onKeyCreated={setKey}
        onResume={() => undefined}
        onWebhookSecret={setSecret}
        venuesOverride={structure.venues}
        funnelsOverride={structure.funnels}
        forceDev
      />
    </>
  );
};
