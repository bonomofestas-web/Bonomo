// Equipe > Agentes: cada agente de IA como um colega, com situação (ativo e conectado) e um chat da gestão com ele.
// A conversa é uma por agente (compartilhada na gestão). Pedidos e campanhas passam por aqui.
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowLeft, Bot, Megaphone, RefreshCw, Send } from 'lucide-react';
import { toast } from 'sonner';
import { supabase } from '../../../lib/supabase';
import { useAdminState } from '../../../context/AdminStateContext';
import { agentService, type AiAgent } from '../../../services/agentService';
import { followupCampaignService as service, type CampaignRow, type ChatMessage } from '../../../services/followupCampaignService';
import { agentConnection, AgentAvatar, AgentStatusDots } from '../aiAgents/agentPresence';
import { CampaignChip, CampaignDialog } from '../followups/CampaignDialog';
import { controlStyle } from '../funnelViews/FunnelToolbar';

const muted: React.CSSProperties = { fontSize: '0.74rem', color: 'var(--adm-text-muted)', margin: 0 };
const when = (iso: string) => new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
const message = (e: unknown) => (e instanceof Error ? e.message : 'Não foi possível concluir.');
const STALE_MS = 10 * 60_000;

export const AgentsChatView: React.FC<{ narrow?: boolean }> = ({ narrow }) => {
  const { funnels, venues, currentUser, scopedMasterId } = useAdminState();
  const masterId = scopedMasterId || '';
  const [agents, setAgents] = useState<AiAgent[] | null>(null);
  const [agentId, setAgentId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [campaigns, setCampaigns] = useState<CampaignRow[]>([]);
  const [openCampaignId, setOpenCampaignId] = useState<string | null>(null);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [testing, setTesting] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const end = useRef<HTMLDivElement>(null);

  const agent = agents?.find(a => a.id === agentId) || null;
  const funnelName = (id: string) => funnels.find(f => f.id === id)?.name || 'Funil';
  const venueOf = (a: AiAgent) => venues.find(v => v.id === funnels.find(f => f.id === a.agent_funnel_id)?.venueId)?.name || 'Sem unidade';

  const loadAgents = useCallback(async () => {
    try {
      const r = await agentService.list();
      setAgents(r.agents.filter(a => a.agent_config.mode !== 'internal'));
    } catch (e) { setAgents([]); toast.error(message(e)); }
  }, []);
  useEffect(() => { void loadAgents(); }, [loadAgents]);

  const loadChat = useCallback(async () => {
    if (!agentId || !masterId) { setMessages([]); setCampaigns([]); return; }
    try {
      const [msgs, rows] = await Promise.all([service.messages(masterId, agentId), service.list(masterId, agentId)]);
      setMessages(msgs);
      setCampaigns(rows);
    } catch (e) { toast.error(message(e)); }
  }, [masterId, agentId]);
  useEffect(() => { setMessages([]); setCampaigns([]); void loadChat(); }, [loadChat]);

  const reload = useRef(loadChat);
  reload.current = loadChat;
  useEffect(() => {
    if (!agentId) return;
    let timer: number | undefined;
    const refresh = () => { window.clearTimeout(timer); timer = window.setTimeout(() => { void reload.current(); }, 500); };
    const channel = supabase.channel(`agent-chat-${agentId}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'agent_chat_messages', filter: `agent_id=eq.${agentId}` }, refresh)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'followup_campaigns', filter: `agent_id=eq.${agentId}` }, refresh)
      .subscribe();
    return () => { window.clearTimeout(timer); void supabase.removeChannel(channel); };
  }, [agentId]);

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

  useEffect(() => { end.current?.scrollIntoView({ block: 'end' }); }, [messages.length]);
  const lastMessage = messages[messages.length - 1];
  const waiting = lastMessage?.author === 'user';
  useEffect(() => {
    if (!waiting) return;
    setNow(Date.now());
    const timer = window.setInterval(() => setNow(Date.now()), 5000);
    return () => window.clearInterval(timer);
  }, [waiting]);

  const send = async (value: string) => {
    const body = value.trim();
    if (!body || !agentId || busy) return;
    setBusy(true);
    setText('');
    try { await service.sendToAgent(agentId, body); await loadChat(); }
    catch (e) { setText(body); toast.error(message(e)); }
    finally { setBusy(false); }
  };

  const openCampaign = campaigns.find(c => c.id === openCampaignId) || null;
  const options = lastMessage?.author === 'agent' ? lastMessage.options || [] : [];
  const showList = !narrow || !agent;

  return (
    <div style={{ flex: 1, minHeight: 0, display: 'flex' }}>
      {showList && (
        <div style={{ width: narrow ? '100%' : 340, flexShrink: 0, borderRight: '1px solid var(--adm-border)', background: 'var(--adm-bg-card)', overflowY: 'auto', padding: 6 }}>
          {agents === null && <p style={{ ...muted, padding: 14 }}>Carregando agentes...</p>}
          {agents?.length === 0 && <p style={{ ...muted, padding: 14 }}>Nenhum agente externo. Crie em Configurações, na área de Agentes.</p>}
          {agents?.map(a => (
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
              <p style={{ ...muted, marginTop: 10, fontSize: '0.84rem' }}>Escolha um agente para conversar e fazer pedidos, como uma campanha de follow-up.</p>
            </div>
          ) : (
            <>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '10px 14px', borderBottom: '1px solid var(--adm-border)' }}>
                {narrow && <button type="button" aria-label="Voltar" onClick={() => setAgentId(null)} style={{ ...controlStyle(), width: 32, padding: 0 }}><ArrowLeft size={15} /></button>}
                <AgentAvatar agent={agent} size={36} />
                <div style={{ flex: 1, minWidth: 0 }}>
                  <strong style={{ display: 'block', fontSize: '0.88rem', color: 'var(--adm-text-title)' }}>{agent.name}</strong>
                  <AgentStatusDots agent={agent} />
                </div>
                <button type="button" disabled={testing || !agent.webhook} onClick={() => void test(agent.id)} style={controlStyle()} title={agentConnection(agent).detail}>
                  <RefreshCw size={14} /> {testing ? 'Testando...' : 'Testar conexão'}
                </button>
              </div>

              {campaigns.length > 0 && (
                <div style={{ display: 'flex', gap: 6, overflowX: 'auto', padding: '8px 14px', borderBottom: '1px solid var(--adm-border)' }}>
                  {campaigns.map(c => (
                    <button key={c.id} type="button" onClick={() => setOpenCampaignId(c.id)} style={controlStyle()}>
                      <Megaphone size={13} /> {c.name} <CampaignChip status={c.status} />
                    </button>
                  ))}
                </div>
              )}

              <div style={{ flex: 1, minHeight: 0, overflowY: 'auto', padding: 14, display: 'flex', flexDirection: 'column', gap: 8 }}>
                {messages.length === 0 && (
                  <div style={{ margin: 'auto', textAlign: 'center' }}>
                    <p style={{ ...muted, marginBottom: 10 }}>Peça o que precisar. O agente pergunta o restante.</p>
                    {['Quero uma campanha de follow-up', 'Quero recuperar leads perdidos', 'Como estão as campanhas?'].map(s => (
                      <button key={s} type="button" onClick={() => void send(s)} style={{ ...controlStyle(), margin: 3 }}>{s}</button>
                    ))}
                  </div>
                )}
                {messages.map(m => {
                  const mine = m.author === 'user' && m.author_id === currentUser?.id;
                  const campaign = m.campaign_id ? campaigns.find(c => c.id === m.campaign_id) : null;
                  return (
                    <div key={m.id} style={{ alignSelf: m.author === 'user' ? 'flex-end' : 'flex-start', maxWidth: '78%', padding: '8px 11px', borderRadius: 12, fontSize: '0.82rem', whiteSpace: 'pre-wrap', wordBreak: 'break-word', background: m.author === 'user' ? 'var(--adm-accent-bg)' : 'var(--adm-bg-input)', color: m.author === 'system' ? '#EF4444' : 'var(--adm-text-title)' }}>
                      {m.text}
                      {campaign && (
                        <button type="button" onClick={() => setOpenCampaignId(campaign.id)} style={{ ...controlStyle(), display: 'flex', marginTop: 8, background: 'var(--adm-bg-card)' }}>
                          <Megaphone size={13} /> {campaign.status === 'draft' ? 'Conferir e iniciar' : 'Ver andamento'}: {campaign.name} <CampaignChip status={campaign.status} />
                        </button>
                      )}
                      <div style={{ fontSize: '0.6rem', color: 'var(--adm-text-muted)', marginTop: 3 }}>{m.author === 'system' ? 'Sistema' : mine ? 'Você' : m.author_name} · {when(m.created_at)}</div>
                    </div>
                  );
                })}
                {waiting && lastMessage && (
                  <p style={muted}>{now - new Date(lastMessage.created_at).getTime() > 90_000 ? 'O agente ainda não respondeu. Confira a ferramenta dele ou envie de novo.' : 'O agente está pensando...'}</p>
                )}
                <div ref={end} />
              </div>

              {options.length > 0 && (
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, padding: '0 14px 8px' }}>
                  {options.map(o => <button key={o} type="button" disabled={busy} onClick={() => void send(o)} style={controlStyle()}>{o}</button>)}
                </div>
              )}
              {!agent.active ? (
                <p style={{ ...muted, padding: 14, borderTop: '1px solid var(--adm-border)' }}>Agente desativado. Ative em Configurações para conversar.</p>
              ) : (
                <form onSubmit={e => { e.preventDefault(); void send(text); }} style={{ display: 'flex', gap: 8, padding: 12, borderTop: '1px solid var(--adm-border)' }}>
                  <input value={text} onChange={e => setText(e.target.value)} maxLength={4000} placeholder={`Mensagem para ${agent.name}`} aria-label="Mensagem para o agente" style={{ ...controlStyle(), height: 38, flex: 1, minWidth: 0, cursor: 'text', justifyContent: 'flex-start', fontWeight: 500, outline: 'none' }} />
                  <button type="submit" disabled={busy || !text.trim()} title="Enviar" aria-label="Enviar" style={{ ...controlStyle(true), height: 38, width: 38, padding: 0 }}><Send size={15} /></button>
                </form>
              )}
            </>
          )}
        </div>
      )}

      {openCampaign && (
        <CampaignDialog masterId={masterId} campaign={openCampaign} funnelName={funnelName(openCampaign.funnel_id)} onChanged={loadChat} onClose={() => setOpenCampaignId(null)} />
      )}
    </div>
  );
};
