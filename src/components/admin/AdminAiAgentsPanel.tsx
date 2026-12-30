import { refreshAgentStore } from './aiAgents/agentStore';
import { AgentBoost } from './aiAgents/AgentBoost';
import { AgentFunnelPicker } from './aiAgents/AgentFunnelPicker';
import { ImageUploadField } from './ImageUploadField';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AgentGuide, SummarizerGuide } from './aiAgents/AgentGuide';
import { AgentWizard } from './aiAgents/AgentWizard';
import { AvatarRequests, FunnelAfterRelease } from './aiAgents/AvatarRequests';
import { AgentTeamAccess } from './aiAgents/AgentTeamAccess';
import { useCanChatWithAgents } from './teamChat/AgentChatPane';
import { agentChatStore } from '../../services/agentChatStore';
import { avatarService } from '../../services/avatarService';
import { AgentPipeline, actionPhrase } from './aiAgents/AgentPipeline';
import { BOT_COLOR, BOT_TINT } from './aiAgents/AgentStatus';
import { confirmAgent } from './aiAgents/agentPause';

/** Chave do avatar: ligar ou desligar só depois de confirmar. */
const confirmActive = (name: string, on: boolean) => confirmAgent(
  on ? `Ativar ${name}?` : `Pausar ${name}?`,
  on ? `${name} entra em atividade, assume os leads dos funis dele e é avisado na hora.` : `${name} deixa de atender e os leads dele voltam para a equipe.`,
  on ? 'Ativar' : 'Pausar');
import { AgentAvatar, AgentStatusDots } from './aiAgents/agentPresence';
import { FileText, Send, ArrowLeft, KeyRound, Copy, Plus, Check, ChevronDown, ChevronRight, ShieldCheck, Activity, Trash2, Webhook, Building2, Settings2, Workflow, PlugZap, Server, Save, MessageCircle, Bot, Wrench, MessagesSquare } from 'lucide-react';
import { toast } from 'sonner';
import { Select, Checkbox, Switch, DateField, MultiSelect } from '../ui';
import { useAdminState } from '../../context/AdminStateContext';
import { agentService, SCOPE_LABELS, type AiAgent, type AgentArea, type AiProvider, type AgentAuditItem } from '../../services/agentService';

/**
 * Agentes de IA (só Gerência/Diretoria/Master). Cada agente pertence a UMA unidade (a do funil dele), atende
 * 1 área (Comercial OU Pós-venda) e exatamente 1 funil.
 * Cartão do agente em 3 abas:
 *  - Esteira: quem ele atende agora, a fila, quem aguarda o cliente, quem está com a equipe e as últimas ações.
 *  - Configuração: "Gerais" (unidade, funil, limite) + a parte do MODO:
 *      via saída (ferramenta do cliente): chaves do F5, aviso de mensagem e orientações; nada de instruções/chave de IA;
 *      via API (o F5 roda): instruções, informações da empresa e chave do provedor; nada de chave F5/webhook.
 *  - Atividade: histórico completo em frases.
 * A chave do F5 aparece uma única vez. A chave de IA do cliente nunca volta (só os 4 últimos dígitos).
 */

const AREA_LABEL: Record<AgentArea, string> = { comercial: 'Comercial', pos_venda: 'Pós-venda' };
const PROVIDER_LABEL: Record<AiProvider, string> = { anthropic: 'Anthropic (Claude)', openai: 'OpenAI', google: 'Google (Gemini)' };
const DEFAULT_SCOPES = ['leads:read', 'leads:write', 'activities:write', 'tasks:write', 'whatsapp:read', 'agenda:write'];

const auditPhrase = (i: AgentAuditItem) => `${actionPhrase(i.tool)}${i.lead_name ? ` · ${i.lead_name}` : ''}`;

const card: React.CSSProperties = { background: 'var(--adm-bg-card)', border: '1px solid var(--adm-border)', borderRadius: 14, padding: 16 };
const input: React.CSSProperties = {
  width: '100%', boxSizing: 'border-box', padding: '8px 12px', borderRadius: 8, border: '1px solid var(--adm-border)',
  background: 'var(--adm-bg-card)', color: 'var(--adm-text-title)', fontSize: '0.82rem', outline: 'none', fontFamily: 'inherit',
};
const label: React.CSSProperties = { fontSize: '0.72rem', fontWeight: 700, color: 'var(--adm-text-muted)', marginBottom: 4, display: 'block' };
const btn: React.CSSProperties = {
  height: 32, padding: '0 12px', borderRadius: 8, fontWeight: 700, fontSize: '0.76rem', display: 'inline-flex', alignItems: 'center', gap: 6,
  background: 'var(--adm-bg-card)', border: '1px solid var(--adm-border)', color: 'var(--adm-text-title)', cursor: 'pointer', whiteSpace: 'nowrap',
};
// Botão principal: fundo, cor e borda vêm da classe adm-btn-primary (gradiente + texto branco)
const btnPrimary: React.CSSProperties = {
  height: 32, padding: '0 14px', borderRadius: 8, fontSize: '0.76rem', display: 'inline-flex', alignItems: 'center', gap: 6, whiteSpace: 'nowrap',
};
const muted: React.CSSProperties = { fontSize: '0.74rem', color: 'var(--adm-text-muted)' };
const pill: React.CSSProperties = { fontSize: '0.64rem', fontWeight: 700, padding: '2px 7px', borderRadius: 6, border: '1px solid var(--adm-border)', color: 'var(--adm-text-body)', display: 'inline-flex', alignItems: 'center', gap: 4, whiteSpace: 'nowrap' };
const section: React.CSSProperties = { border: '1px solid var(--adm-border)', borderRadius: 12, padding: 14, display: 'flex', flexDirection: 'column', gap: 12 };
const sectionTitle: React.CSSProperties = { fontWeight: 800, fontSize: '0.8rem', color: 'var(--adm-text-title)', display: 'flex', alignItems: 'center', gap: 6 };
const fmt = (iso?: string | null) => (iso ? new Date(iso).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) : 'nunca');

type OpenLead = (leadId: string, where: 'chat' | 'card') => void;

export const AdminAiAgentsPanel: React.FC<{ onOpenLead?: OpenLead; mode?: 'avatar' | 'agent' }> = ({ onOpenLead, mode = 'avatar' }) => {
  const isAgentMode = mode === 'agent';
  // Avatares em treinamento: configurados pela equipe do F5 e ainda não liberados pelo cliente
  // done = o avatar já avisou que terminou o treinamento (falta o dono liberar)
  const [training, setTraining] = useState<Map<string, { avatarId: string; done: boolean; name: string }>>(new Map());
  const trainingIds = useMemo(() => new Set(training.keys()), [training]);
  // Avatares pedidos e ainda em construção pela equipe do F5: aparecem cinza na grade até ficarem prontos
  const [building, setBuilding] = useState<Array<{ id: string; name: string; photo_url: string | null; status: string; agent_id: string | null; role_title?: string | null; is_custom: boolean }>>([]);
  const buildingAgentIds = useMemo(() => new Set(building.map(b => b.agent_id).filter(Boolean) as string[]), [building]);
  const loadTraining = useCallback(() => {
    if (isAgentMode) return;
    void avatarService.overview().then(o => { setBuilding(o.items.filter(i => !i.released_at && i.status !== 'configurado')); return o; }).then(o => setTraining(new Map(o.items.filter(i => i.status === 'configurado' && !i.released_at && i.agent_id)
      .map(i => [i.agent_id as string, { avatarId: i.id, done: Boolean(i.onboarding_done_at), name: i.name }])))).catch(() => undefined);
  }, [isAgentMode]);
  useEffect(() => { loadTraining(); }, [loadTraining]);
  // enquanto houver avatar em treinamento, confere de tempos em tempos (a tela muda sozinha quando ele avisar que terminou)
  useEffect(() => {
    if (training.size === 0) return;
    const t = window.setInterval(() => { if (document.visibilityState === 'visible') loadTraining(); }, 20000);
    return () => window.clearInterval(t);
  }, [training.size, loadTraining]);
  const [releasedFor, setReleasedFor] = useState<{ agentId: string; name: string } | null>(null);
  const release = async (agentId: string) => {
    const t = training.get(agentId);
    if (!t || !window.confirm(`Liberar ${t.name} para os atendimentos?`)) return;
    try { await avatarService.release(t.avatarId); toast.success(`${t.name} liberado.`); setReleasedFor({ agentId, name: t.name }); loadTraining(); void reload(); }
    catch (e: any) { toast.error(e.message || 'Não foi possível liberar.'); }
  };
  const { funnels, venues, activeVenueId, currentUser } = useAdminState();
  // Ninguém cria avatar sozinho (nem Fundador): o pedido vai para a equipe do F5 (AvatarRequests).
  const canCreateCustom = false;
  const canAskAvatar = currentUser?.role === 'master' || Boolean(currentUser?.isDev);
  const [agents, setAgents] = useState<AiAgent[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [resuming, setResuming] = useState<AiAgent | null>(null);
  const [creating, setCreating] = useState(false);
  const [revealedKey, setRevealedKey] = useState<string | null>(null);
  const [revealedWebhookSecret, setRevealedWebhookSecret] = useState<string | null>(null);

  const mcpUrl = `${window.location.origin}/api/mcp`;

  const reload = useCallback(async () => {
    try {
      const r = await agentService.list();
      setAgents(r.agents);
      void refreshAgentStore(); // fichas, cards e chat enxergam na hora o funil que o agente passou a atender
      setLoadError(null);
    } catch (e: any) {
      // Erro fica visível na tela (não confundir com "nenhum agente"); os agentes já carregados são mantidos
      setLoadError(e.message || 'Falha ao carregar avatares.');
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => { void reload(); }, [reload]);

  // Negócio do agente = unidade do funil dele; antes de ter funil vale o negócio para o qual foi pedido
  const venueOfAgent = useCallback((a: AiAgent) => funnels.find(f => f.id === a.agent_funnel_id)?.venueId || a.venue_id || null, [funnels]);
  const venueName = useCallback((id?: string | null) => venues.find(v => v.id === id)?.name || '', [venues]);
  const funnelName = useCallback((id?: string | null) => funnels.find(x => x.id === id)?.name || 'Funil indisponível', [funnels]);

  // Respeita a unidade escolhida no topo do portal; agrupa por unidade
  const groups = useMemo(() => {
    const onlyVenue = activeVenueId && activeVenueId !== 'all' && activeVenueId !== 'multi' ? activeVenueId : null;
    const pool = agents.filter(a => (a.agent_config.role === 'summarizer') === isAgentMode);
    const visible = pool.filter(a => a.agent_config.role === 'summarizer' || !onlyVenue || !venueOfAgent(a) || venueOfAgent(a) === onlyVenue);
    const map = new Map<string, AiAgent[]>();
    for (const a of visible) {
      const k = a.agent_config.role === 'summarizer' ? 'default' : (venueOfAgent(a) || 'none');
      map.set(k, [...(map.get(k) || []), a]);
    }
    return [...map.entries()].sort((x, y) => (x[0] === 'default' ? -1 : y[0] === 'default' ? 1 : (venueName(x[0]) || 'zz').localeCompare(venueName(y[0]) || 'zz', 'pt-BR')));
  }, [agents, activeVenueId, venueOfAgent, venueName, isAgentMode]);
  const hiddenByVenue = agents.filter(a => (a.agent_config.role === 'summarizer') === isAgentMode).length - groups.reduce((n, [, list]) => n + list.length, 0);

  const modeAgents = agents.filter(a => (a.agent_config.role === 'summarizer') === isAgentMode);
  const totalActive = modeAgents.filter(a => a.active).length;
  const openAgent = agents.find(a => a.id === openId) || null;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <span style={{ width: 40, height: 40, borderRadius: 12, display: 'grid', placeItems: 'center', background: BOT_TINT, color: BOT_COLOR }}>{isAgentMode ? <Wrench size={20} /> : <Bot size={20} />}</span>
          <div>
            <h2 style={{ margin: 0, fontSize: '1.1rem', fontWeight: 800, color: 'var(--adm-text-title)' }}>{isAgentMode ? 'Agentes' : 'Avatares de IA'}</h2>
            <p style={{ ...muted, margin: '2px 0 0' }}>
              {isAgentMode ? 'Agentes do sistema fazem tarefas prontas, como resumir e transcrever. São fornecidos e configurados pela equipe do F5; aqui você vê se estão ativos.' : agents.length === 0 ? 'Atendentes de IA: cada um pertence a um negócio e cuida de um funil.' : `${agents.length} avatar(s) · ${totalActive} em operação. Cada avatar pertence a um negócio e cuida de um funil.`}
            </p>
          </div>
        </div>
        {canAskAvatar && !isAgentMode
          ? <button type="button" className="adm-btn-primary" style={btnPrimary} onClick={() => window.dispatchEvent(new Event('f5:new-avatar'))}>
              <Plus size={14} /> Novo avatar de IA
            </button>
          : null}
      </div>

      {!isAgentMode && <AvatarRequests canManage={currentUser?.role === 'master' || Boolean(currentUser?.isDev)} />}

      {(creating || resuming) && <AgentWizard resume={resuming} onClose={() => { setCreating(false); setResuming(null); void reload(); }} onDone={reload} />}

      {loadError && (
        <div style={{ ...card, borderColor: '#EF4444', display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
          <span style={{ fontSize: '0.8rem', color: '#EF4444', fontWeight: 700, flex: 1 }}>Não foi possível carregar os avatares: {loadError}</span>
          <button type="button" style={btn} onClick={() => { setLoading(true); void reload(); }}>Tentar de novo</button>
        </div>
      )}

      {loading ? (
        <p style={muted}>Carregando avatares...</p>
      ) : agents.length === 0 ? (
        !loadError && <p style={muted}>{isAgentMode ? 'Nenhum agente do sistema na sua conta ainda. A equipe do F5 libera e configura os agentes.' : canCreateCustom ? 'Nenhum Avatar de IA ainda. Clique em "Novo Avatar de IA" para configurar passo a passo.' : 'Nenhum Avatar de IA ainda.'}</p>
      ) : (
        <>
          {openAgent ? (
            <>
              <button type="button" style={{ ...btn, alignSelf: 'flex-start' }} onClick={() => setOpenId(null)}><ArrowLeft size={14} /> Todos os avatares</button>
              {openAgent.agent_config.role === 'summarizer' ? (
                <SummarizerCard
                  key={`${openAgent.id}:${openAgent.updated_at || ''}:${openAgent.webhook?.url || ''}`}
                  agent={openAgent}
                  onChanged={reload}
                  onKeyCreated={setRevealedKey}
                  onWebhookSecret={setRevealedWebhookSecret}
                  onOpenLead={onOpenLead}
                />
              ) : (
              <AgentCard
                // a chave muda quando o servidor grava: o cartão sempre mostra o que está salvo
                key={`${openAgent.id}:${openAgent.updated_at || ''}:${openAgent.webhook?.url || ''}`}
                agent={openAgent}
                venueId={venueOfAgent(openAgent)}
                open
                onToggle={() => setOpenId(null)}
                funnelName={funnelName}
                onChanged={reload}
                onKeyCreated={setRevealedKey}
                onResume={() => setResuming(openAgent)}
                training={training.get(openAgent.id) ? (training.get(openAgent.id)!.done ? 'done' : 'running') : undefined}
                onRelease={() => void release(openAgent.id)}
                onWebhookSecret={setRevealedWebhookSecret}
                onOpenLead={onOpenLead}
              />
              )}
            </>
          ) : (<>
            {!isAgentMode && building.filter(b => !b.agent_id).length > 0 && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                <div style={{ fontSize: '0.78rem', fontWeight: 800, color: 'var(--adm-text-title)' }}>Em construção <span style={muted}>· a equipe do F5 está preparando</span></div>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(230px, 1fr))', gap: 12 }}>
                  {building.filter(b => !b.agent_id).map(b => (
                    <div key={b.id} style={{ ...card, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6, textAlign: 'center', filter: 'grayscale(1)', opacity: 0.6 }}>
                      {b.photo_url ? <img src={b.photo_url} alt="" style={{ width: 68, height: 68, borderRadius: 999, objectFit: 'cover' }} /> : <span style={{ width: 68, height: 68, borderRadius: 999, display: 'grid', placeItems: 'center', background: BOT_TINT, color: BOT_COLOR }}><Bot size={30} /></span>}
                      <strong style={{ fontSize: '0.92rem', color: 'var(--adm-text-title)' }}>{b.name}</strong>
                      <span style={pill}>{b.status === 'pendente' ? 'Solicitado' : 'Em configuração'}</span>
                      <span style={muted}>{b.is_custom ? 'Personalizado' : (b.role_title || 'Do catálogo')}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}
            {groups.map(([venueId, list]) => (
            <div key={venueId} style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: '0.78rem', fontWeight: 800, color: 'var(--adm-text-title)' }}>
                <Building2 size={14} color="var(--adm-text-muted)" />
                {venueId === 'default' ? 'Agentes padrões' : venueId === 'none' ? 'Sem negócio definido' : venueName(venueId) || 'Negócio'}
                <span style={muted}>· {list.length} {isAgentMode ? 'agente(s)' : 'avatar(s)'}</span>
              </div>
              {/* cada agente como um colega: foto, função, onde trabalha e situação */}
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(230px, 1fr))', gap: 12 }}>
                {list.map(a => (
                  <button key={a.id} type="button" onClick={() => setOpenId(a.id)} style={{ ...card, cursor: 'pointer', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6, textAlign: 'center', fontFamily: 'inherit', ...(buildingAgentIds.has(a.id) ? { filter: 'grayscale(1)', opacity: 0.6 } : {}) }}>
                    {buildingAgentIds.has(a.id) && <span style={{ ...pill }}>Em construção pela equipe do F5</span>}
                    {a.agent_config.role === 'summarizer'
                      ? <span style={{ width: 68, height: 68, borderRadius: 999, display: 'grid', placeItems: 'center', background: SUMMARY_TINT, color: SUMMARY_COLOR }}><Wrench size={30} /></span>
                      : <AgentAvatar agent={a} size={68} />}
                    {trainingIds.has(a.id) && <span style={{ ...pill, color: '#fff', background: training.get(a.id)?.done ? '#10B981' : '#7C3AED', borderColor: training.get(a.id)?.done ? '#10B981' : '#7C3AED' }}>{training.get(a.id)?.done ? 'Treinamento concluído' : 'Treinamento'}</span>}
                    <strong style={{ fontSize: '0.92rem', color: 'var(--adm-text-title)' }}>{a.name}</strong>
                    {a.agent_config.role === 'summarizer' && <span style={{ ...pill, color: SUMMARY_COLOR, borderColor: SUMMARY_COLOR }}>Do sistema · Resumidor · {(Array.isArray((a.agent_config as any).sectors) && (a.agent_config as any).sectors.length > 1) ? 'Comercial e Pós-venda' : a.agent_config.sector === 'pos_venda' ? 'Pós-venda' : 'Comercial'}</span>}
                    {a.agent_config.role !== 'summarizer' && (<>
                    <span style={{ ...pill, color: BOT_COLOR, borderColor: BOT_COLOR }}>Avatar de IA · {AREA_LABEL[a.role]}</span>
                    <span style={muted}>{(a.agent_funnel_ids?.length ? a.agent_funnel_ids : [a.agent_funnel_id]).filter(Boolean).map(id => funnelName(id)).join(', ') || 'Sem funil'}</span>
                    <AgentStatusDots agent={a} />
                    {a.agent_config.mode === 'internal' && <span style={pill}>Via API · em desenvolvimento</span>}
                    {a.agent_config.setup_pending && !a.active && <span style={{ ...pill, color: '#F59E0B', borderColor: '#F59E0B' }}>Falta concluir a configuração</span>}
                    </>)}
                    {a.agent_config.role === 'summarizer' && <AgentStatusDots agent={a} />}
                  </button>
                ))}
              </div>
            </div>
          ))}
          </>)}
          {hiddenByVenue > 0 && <p style={muted}>{hiddenByVenue} avatar(s) de outros negócios ocultos pelo negócio escolhido no topo.</p>}
        </>
      )}

      {revealedKey && <KeyRevealModal apiKey={revealedKey} mcpUrl={mcpUrl} onClose={() => setRevealedKey(null)} />}
      {releasedFor && <FunnelAfterRelease agentId={releasedFor.agentId} name={releasedFor.name} onClose={() => { setReleasedFor(null); void reload(); }} />}
      {revealedWebhookSecret && <WebhookSecretModal secret={revealedWebhookSecret} onClose={() => setRevealedWebhookSecret(null)} />}
    </div>
  );
};

/** Cor do resumidor e das notas de resumo (diferente da cor dos agentes). */
const SUMMARY_COLOR = '#D946EF';
const SUMMARY_TINT = 'rgba(217,70,239,0.12)';

/**
 * Agente resumidor: padrão do sistema, da conta inteira. Sem foto, sem funil e sem limite de mensagens.
 * Só lê as conversas e grava a nota de resumo. Abas: Fila (kanban lead a lead), Configuração e Atividade.
 */
type SummaryData = Awaited<ReturnType<typeof agentService.summaryQueue>>;
type SumTab = 'queue' | 'config' | 'activity' | 'requests';

const Chip: React.FC<{ on: boolean; disabled?: boolean; onClick: () => void; children: React.ReactNode }> = ({ on, disabled, onClick, children }) => (
  <button type="button" aria-pressed={on} disabled={disabled} onClick={onClick}
    style={{ display: 'inline-flex', alignItems: 'center', gap: 6, height: 32, padding: '0 12px', borderRadius: 999, cursor: disabled ? 'default' : 'pointer', fontFamily: 'inherit', fontSize: '0.76rem', fontWeight: 700,
      border: `1px solid ${on ? SUMMARY_COLOR : 'var(--adm-border)'}`, background: on ? SUMMARY_TINT : 'var(--adm-bg-input)', color: on ? SUMMARY_COLOR : 'var(--adm-text-title)', opacity: disabled ? 0.6 : 1 }}>
    {on && <Check size={13} />}{children}
  </button>
);

const SummarizerCard: React.FC<{
  agent: AiAgent;
  onChanged: () => Promise<void>;
  onKeyCreated: (key: string) => void;
  onWebhookSecret: (secret: string) => void;
  onOpenLead?: OpenLead;
}> = ({ agent, onChanged, onKeyCreated, onWebhookSecret, onOpenLead }) => {
  const { venues, funnels, currentUser } = useAdminState();
  const isDev = Boolean(currentUser?.isDev);
  const [busy, setBusy] = useState(false);
  const [tab, setTab] = useState<SumTab>('queue');
  const [funnelPick, setFunnelPick] = useState('');
  const [requests, setRequests] = useState<Awaited<ReturnType<typeof agentService.summaryRequests>>['items'] | null>(null);
  const [hookUrl, setHookUrl] = useState(agent.webhook?.url || '');
  const [keyName, setKeyName] = useState('');
  const [period, setPeriod] = useState({ from: '', to: '', by: 'created' as 'created' | 'last_message' });
  const [audit, setAudit] = useState<AgentAuditItem[] | null>(null);
  const [data, setData] = useState<SummaryData | null>(null);
  const [connOpen, setConnOpen] = useState(!agent.webhook);
  const cfg: any = agent.agent_config;
  const sectors: Array<'comercial' | 'pos_venda'> = Array.isArray(cfg.sectors) && cfg.sectors.length ? cfg.sectors : [cfg.sector === 'pos_venda' ? 'pos_venda' : 'comercial'];
  const chosen: string[] = (cfg.summary_venues || []).map((v: any) => v.id);
  const activeKeys = useMemo(() => agent.keys.filter(k => !k.revoked_at), [agent.keys]);
  const run = async (fn: () => Promise<unknown>, ok?: string) => {
    setBusy(true);
    try { await fn(); if (ok) toast.success(ok); await onChanged(); } catch (e: any) { toast.error(e.message); } finally { setBusy(false); }
  };
  const load = useCallback(() => { void agentService.summaryQueue(agent.id).then(r => setData({ ...r, in_progress: r.in_progress || 0, queue: r.queue || [], failed: r.failed || [], done: r.done || [] })).catch(() => setData(null)); }, [agent.id]);
  useEffect(() => { load(); }, [load, chosen.join()]);
  useEffect(() => { if (tab !== 'queue') return; const t = window.setInterval(load, 20000); return () => window.clearInterval(t); }, [tab, load]);
  useEffect(() => { if (tab === 'activity' && audit === null) void agentService.audit(agent.id).then(r => setAudit(r.items)).catch(() => setAudit([])); }, [tab, audit, agent.id]);
  const loadRequests = useCallback(() => { void agentService.summaryRequests(agent.id).then(r => setRequests(r.items)).catch(() => setRequests([])); }, [agent.id]);
  useEffect(() => { if (tab === 'requests') loadRequests(); }, [tab, loadRequests]);
  const fmt = (v?: string | null) => (v ? new Date(v).toLocaleString('pt-BR') : 'nunca');
  const when = (v: string) => new Date(v).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });

  const pickSectors = (ids: string[]) => {
    const next = ids.filter((x): x is 'comercial' | 'pos_venda' => x === 'comercial' || x === 'pos_venda');
    if (!next.length) { toast.error('Deixe ao menos um setor marcado.'); return; }
    void run(() => agentService.update({ agentId: agent.id, sectors: next }), 'Setores atualizados.');
  };
  const toggleVenue = (id: string) => run(() => agentService.update({ agentId: agent.id, summaryVenueIds: chosen.includes(id) ? chosen.filter(x => x !== id) : [...chosen, id] }), 'Negócios atualizadas.');

  const pending: string[] = [];
  if (!chosen.length) pending.push('marque ao menos um negócio');
  if (activeKeys.length === 0) pending.push('gere a chave do F5');
  if (!agent.webhook?.enabled) pending.push('cadastre e ative o webhook');

  const tabBtn = (id: SumTab, text: string, count?: number) => (
    <button key={id} type="button" onClick={() => setTab(id)}
      style={{ display: 'inline-flex', alignItems: 'center', gap: 6, height: 30, padding: '0 14px', borderRadius: 8, border: 'none', cursor: 'pointer', fontWeight: 800, fontSize: '0.76rem', fontFamily: 'inherit',
        background: tab === id ? 'var(--adm-bg-card)' : 'transparent', color: tab === id ? SUMMARY_COLOR : 'var(--adm-text-muted)', boxShadow: tab === id ? '0 1px 3px rgba(0,0,0,0.12)' : 'none' }}>
      {text}{count ? <span style={{ ...pill, padding: '0 6px' }}>{count}</span> : null}
    </button>
  );

  const column = (title: string, color: string, items: Array<{ lead_id: string; code: string | null; name: string | null; sub: string; text?: string; bad?: boolean }>, empty: string) => (
    <div style={{ flex: '1 1 210px', minWidth: 210, display: 'flex', flexDirection: 'column', gap: 8, background: 'var(--adm-bg-input, transparent)', border: '1px solid var(--adm-border)', borderRadius: 12, padding: 10 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontWeight: 800, fontSize: '0.76rem', color: 'var(--adm-text-title)' }}>
        <span style={{ width: 8, height: 8, borderRadius: 999, background: color }} />{title}<span style={{ ...pill, marginLeft: 'auto' }}>{items.length}</span>
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6, maxHeight: 420, overflowY: 'auto' }}>
        {items.length === 0 && <span style={muted}>{empty}</span>}
        {items.map(it => (
          <button key={it.lead_id + it.sub} type="button" onClick={() => onOpenLead?.(it.lead_id, 'card')} disabled={!onOpenLead} title="Abrir o lead"
            style={{ textAlign: 'left', fontFamily: 'inherit', cursor: onOpenLead ? 'pointer' : 'default', background: 'var(--adm-bg-card)', border: '1px solid var(--adm-border)', borderLeft: `3px solid ${color}`, borderRadius: 8, padding: '8px 10px', display: 'flex', flexDirection: 'column', gap: 2 }}>
            <strong style={{ fontSize: '0.78rem', color: 'var(--adm-text-title)' }}>{it.name || it.code || 'Lead'}</strong>
            <span style={{ ...muted, color: it.bad ? '#EF4444' : undefined }}>{it.sub}</span>
            {it.text && <span style={{ ...muted, display: '-webkit-box', WebkitLineClamp: 3, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>{it.text}</span>}
          </button>
        ))}
      </div>
    </div>
  );

  return (
    <div style={{ ...card, padding: 0, overflow: 'hidden', borderColor: SUMMARY_COLOR }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, padding: 14, flexWrap: 'wrap' }}>
        <span style={{ width: 38, height: 38, borderRadius: 999, display: 'grid', placeItems: 'center', background: SUMMARY_TINT, color: SUMMARY_COLOR }}><FileText size={18} /></span>
        <div style={{ flex: 1, minWidth: 220 }}>
          <div style={{ fontWeight: 800, fontSize: '0.9rem', color: 'var(--adm-text-title)', display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
            {agent.name}
            <span style={{ ...pill, color: SUMMARY_COLOR, borderColor: SUMMARY_COLOR }}>Do sistema</span>
            <span style={pill}>Resumidor</span>
          </div>
          <div style={muted}>Mantém um resumo único e sempre atualizado na aba Resumo de cada ficha. Depois avisa o agente responsável.</div>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          {isDev && <Switch checked={agent.active} disabled={busy} onChange={async e => { const on = e.target.checked; if (await confirmActive(agent.name, on)) await run(() => agentService.update({ agentId: agent.id, active: on })); }} />}
          <span style={{ ...muted, fontWeight: 700 }}>{agent.active ? 'Ativo' : 'Inativo'}{isDev ? '' : ' (definido pela equipe do F5)'}</span>
        </div>
      </div>

      {pending.length > 0 && (
        <div style={{ margin: '0 14px 12px', padding: '8px 12px', borderRadius: 10, background: 'rgba(245,158,11,0.12)', border: '1px solid rgba(245,158,11,0.4)', color: '#B45309', fontSize: '0.76rem', fontWeight: 700 }}>
          Para começar: {pending.join(', ')}.
          <button type="button" onClick={() => setTab('config')} style={{ ...btn, height: 26, marginLeft: 10 }}>Abrir configuração</button>
        </div>
      )}

      <div style={{ padding: '0 14px 10px' }}>
        <div style={{ display: 'inline-flex', gap: 2, padding: 3, borderRadius: 10, background: 'var(--adm-bg-input, rgba(0,0,0,0.05))' }}>
          {tabBtn('queue', 'Fila de resumos', data ? data.queue.length + (data.working?.length || 0) : 0)}
          {tabBtn('config', 'Configuração')}
          {tabBtn('activity', 'Atividade')}
          {tabBtn('requests', 'Histórico de solicitações')}
        </div>
      </div>

      <div style={{ padding: 14, borderTop: '1px solid var(--adm-border)', display: 'flex', flexDirection: 'column', gap: 14 }}>
        {tab === 'queue' && (
          <>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
              <span style={muted}>Clique em um lead para abrir a ficha. Atualiza sozinho a cada 20 segundos.</span>
              <button type="button" style={{ ...btn, marginLeft: 'auto' }} onClick={load}>Atualizar</button>
            </div>
            {!data ? <span style={muted}>Carregando...</span> : (
              <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'stretch' }}>
                {column('Na fila', '#F59E0B', data.queue.map(q => ({ ...q, sub: `Encerrada ${when(q.basis_at)} · ${q.new_count} mensagens novas` })), 'Nada na fila.')}
                {column('Resumindo agora', SUMMARY_COLOR, (data.working || []).map(w => ({ ...w, sub: `Pedido ${when(w.at)}` })), 'Nenhum em andamento.')}
                {column('Resumidos', '#10B981', data.done.map(d => ({ ...d, sub: when(d.updated_at), text: d.text })), 'Nenhum ainda.')}
                {data.failed.length > 0 && column('Falharam', '#EF4444', data.failed.map(f => ({ ...f, sub: `${when(f.at)} · ${f.error || 'falha'}`, bad: true })), '')}
              </div>
            )}
          </>
        )}

        {tab === 'config' && (
          <>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: 12 }}>
              <div style={section}>
                <div style={sectionTitle}><Workflow size={14} /> Setores</div>
                <MultiSelect label="Setores" allLabel="Nenhum" value={sectors} onChange={pickSectors}
                  options={(['comercial', 'pos_venda'] as const).map(s => ({ id: s, label: AREA_LABEL[s] }))} />
                <span style={muted}>Escolha um setor ou os dois para resumir comercial e pós-venda com o mesmo avatar.</span>
              </div>
              <div style={section}>
                <div style={sectionTitle}><Building2 size={14} /> Negócios</div>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  {venues.map(v => <Chip key={v.id} on={chosen.includes(v.id)} disabled={busy} onClick={() => toggleVenue(v.id)}>{v.name}</Chip>)}
                </div>
                <span style={muted}>Resume só conversas encerradas depois de liberar o negócio. Nada do passado entra. Sem negócio marcada, ele não faz nada.</span>
              </div>
            </div>

            <div style={section}>
              <div style={sectionTitle}><Send size={14} /> Pedir resumos agora</div>
              <span style={muted}>Escolha o período para ele resumir lead por lead. Sem datas, ele pega o que estiver desatualizado.</span>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                <div style={{ minWidth: 190 }}>
                  <Select aria-label="Período considerado" value={period.by} onChange={e => setPeriod(p => ({ ...p, by: e.target.value as 'created' | 'last_message' }))}>
                    <option value="created">Leads criados entre</option>
                    <option value="last_message">Leads com conversa entre</option>
                  </Select>
                </div>
                <div style={{ minWidth: 220 }}>
                  <Select aria-label="Funil" value={funnelPick} onChange={e => setFunnelPick(e.target.value)}>
                    <option value="">Todos os funis dele</option>
                    {funnels.filter(f => chosen.includes(f.venueId || '') && sectors.includes(f.isPostSale ? 'pos_venda' : 'comercial')).map(f => (
                      <option key={f.id} value={f.id}>{f.name}{venues.length > 1 ? ` · ${venues.find(v => v.id === f.venueId)?.name || ''}` : ''}</option>
                    ))}
                  </Select>
                </div>
                <div style={{ width: 170 }}><DateField value={period.from} placeholder="De" onChange={e => setPeriod(p => ({ ...p, from: e.target.value }))} /></div>
                <div style={{ width: 170 }}><DateField value={period.to} placeholder="Até" onChange={e => setPeriod(p => ({ ...p, to: e.target.value }))} /></div>
                <button type="button" className="adm-btn-primary" style={btnPrimary} disabled={busy || !agent.webhook?.enabled}
                  onClick={() => run(() => agentService.requestSummaries({ agentId: agent.id, by: period.by, from: period.from || undefined, to: period.to || undefined, funnel: funnelPick || undefined }).then(() => { setRequests(null); if (tab === 'config') setTab('requests'); }), 'Pedido enviado ao resumidor. Veja em Histórico de solicitações.')}>
                  Pedir resumos
                </button>
              </div>
              {!agent.webhook?.enabled && <span style={muted}>Ative a conexão abaixo para poder pedir resumos.</span>}
            </div>

            <div style={section}>
              <button type="button" onClick={() => setConnOpen(o => !o)} style={{ ...sectionTitle, background: 'transparent', border: 'none', padding: 0, cursor: 'pointer', fontFamily: 'inherit' }}>
                {connOpen ? <ChevronDown size={14} /> : <ChevronRight size={14} />} <PlugZap size={14} /> Conexão com o seu avatar
                <span style={{ ...pill, marginLeft: 6, color: agent.webhook?.enabled && activeKeys.length ? '#10B981' : '#F59E0B' }}>{agent.webhook?.enabled && activeKeys.length ? 'Conectado' : 'Falta configurar'}</span>
              </button>
              {connOpen && (
                <>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: 12 }}>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                      <div style={sectionTitle}><KeyRound size={14} /> 1. Chave do F5</div>
                      <span style={muted}>Só leitura de leads e conversas, mais gravar o resumo.</span>
                      {activeKeys.map(k => (
                        <div key={k.id} style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                          <span style={{ fontSize: '0.78rem', fontWeight: 700 }}>{k.name}</span>
                          <span style={muted}>{k.key_prefix}… · último uso: {fmt(k.last_used_at)}</span>
                          <button type="button" style={{ ...btn, marginLeft: 'auto' }} disabled={busy} onClick={() => run(() => agentService.revokeKey(k.id), 'Chave revogada.')}>Revogar</button>
                        </div>
                      ))}
                      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                        <input style={{ ...input, flex: 1, minWidth: 150 }} placeholder="Nome da chave (ex.: OpenBot)" maxLength={60} value={keyName} onChange={e => setKeyName(e.target.value)} />
                        <button type="button" className="adm-btn-primary" style={btnPrimary} disabled={busy}
                          onClick={() => run(async () => { const r = await agentService.createKey({ agentId: agent.id, name: keyName || 'Chave', scopes: ['leads:read'] }); setKeyName(''); onKeyCreated(r.key); })}>
                          <KeyRound size={13} /> Gerar chave
                        </button>
                      </div>
                    </div>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                      <div style={sectionTitle}><Webhook size={14} /> 2. Aviso para o seu avatar (webhook)</div>
                      <span style={muted}>Conversa encerrada e pedidos de resumo chegam neste endereço.</span>
                      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                        <input style={{ ...input, flex: 1, minWidth: 200 }} placeholder="https://seu-avatar.exemplo.com/webhook/f5" maxLength={500} value={hookUrl} onChange={e => setHookUrl(e.target.value)} />
                        <button type="button" style={btn} disabled={busy || hookUrl.trim().length < 12 || hookUrl.trim() === (agent.webhook?.url || '')}
                          onClick={() => run(async () => { const r = await agentService.saveWebhook({ agentId: agent.id, url: hookUrl.trim() }); if (r.secret) onWebhookSecret(r.secret); }, agent.webhook ? 'Endereço atualizado.' : 'Aviso cadastrado.')}>
                          {agent.webhook ? 'Salvar endereço' : 'Cadastrar aviso'}
                        </button>
                      </div>
                      {agent.webhook && (
                        <>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                            <Switch checked={agent.webhook.enabled} disabled={busy} onChange={e => run(() => agentService.toggleWebhook(agent.id, e.target.checked))} />
                            <span style={muted}>
                              {agent.webhook.enabled ? 'Ativo' : agent.webhook.consecutive_failures >= 5 ? 'Pausado por falhas seguidas' : 'Pausado'}
                              {' · última entrega: '}{fmt(agent.webhook.last_delivery_at)}{agent.webhook.last_status ? ` (HTTP ${agent.webhook.last_status})` : ''}
                            </span>
                          </div>
                          {agent.webhook.last_error && <span style={{ ...muted, color: '#EF4444' }}>{agent.webhook.last_error}</span>}
                          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                            <button type="button" style={btn} disabled={busy} onClick={() => run(async () => {
                              const r = await agentService.testWebhook(agent.id);
                              if (r.ok) toast.success(`Teste entregue (HTTP ${r.status}).`); else toast.error(r.error || 'O teste não foi entregue.');
                            })}>Enviar teste</button>
                            <button type="button" style={btn} disabled={busy} onClick={() => run(async () => { const r = await agentService.saveWebhook({ agentId: agent.id, url: agent.webhook!.url, rotateSecret: true }); if (r.secret) onWebhookSecret(r.secret); })}>Gerar novo segredo</button>
                            <button type="button" style={btn} disabled={busy} onClick={() => run(async () => { await agentService.deleteWebhook(agent.id); setHookUrl(''); }, 'Aviso removido.')}><Trash2 size={13} /> Remover</button>
                          </div>
                        </>
                      )}
                    </div>
                  </div>
                </>
              )}
            </div>

            <div style={section}><SummarizerGuide name={agent.name} sector={sectors[0]} /></div>
          </>
        )}

        {tab === 'activity' && (
          <div style={section}>
            <div style={sectionTitle}><Activity size={14} /> Resumos gravados</div>
            {audit === null ? <span style={muted}>Carregando...</span> : audit.length === 0 ? <span style={muted}>Nenhum resumo gravado ainda.</span> : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                {audit.slice(0, 30).map((i, n) => (
                  <div key={n} style={{ display: 'flex', gap: 8, fontSize: '0.76rem' }}>
                    <span style={{ ...muted, minWidth: 120 }}>{fmt(i.created_at)}</span>
                    <span style={{ color: i.result_status === 'ok' ? 'var(--adm-text-body)' : '#EF4444' }}>{i.tool === 'save_lead_summary' ? `Resumo gravado${i.lead_name ? ` · ${i.lead_name}` : ''}` : auditPhrase(i)}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
        {tab === 'requests' && (
          <div style={section}>
            <div style={sectionTitle}><Send size={14} /> Histórico de solicitações</div>
            <span style={muted}>Cada pedido de resumo feito a este agente: quem pediu, o período, o funil e quantos leads entraram.</span>
            {requests === null ? <span style={muted}>Carregando...</span> : requests.length === 0 ? <span style={muted}>Nenhuma solicitação ainda.</span> : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                {requests.map(r => {
                  const br = (d: string | null) => (d ? d.split('-').reverse().join('/') : null);
                  const range = r.from_date || r.to_date ? `${br(r.from_date) || 'início'} a ${br(r.to_date) || 'hoje'}` : 'últimos 7 dias';
                  return (
                    <div key={r.id} style={{ display: 'flex', flexDirection: 'column', gap: 2, padding: '8px 10px', border: '1px solid var(--adm-border)', borderRadius: 10, background: 'var(--adm-bg-card)' }}>
                      <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                        <span style={{ fontSize: '0.78rem', fontWeight: 700, color: 'var(--adm-text-title)' }}>{r.requested_by_name || 'Equipe'}</span>
                        <span style={muted}>{fmt(r.created_at)}</span>
                        <span style={{ ...pill, color: r.status === 'sent' ? '#10B981' : '#EF4444' }}>{r.status === 'sent' ? 'Enviado ao avatar' : 'Falhou'}</span>
                      </div>
                      <span style={{ fontSize: '0.76rem', color: 'var(--adm-text-body)' }}>
                        {r.period_by === 'created' ? 'Leads criados' : 'Leads com conversa'} entre {range} · {r.funnel_name || 'todos os funis'}{r.lead_count !== null ? ` · ${r.lead_count} lead(s)` : ''}
                      </span>
                      {r.error && <span style={{ ...muted, color: '#EF4444' }}>{r.error}</span>}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};

type Tab = 'pipeline' | 'config' | 'activity';

export const AgentCard: React.FC<{
  agent: AiAgent;
  venueId: string | null;
  open: boolean;
  onToggle: () => void;
  funnelName: (id?: string | null) => string;
  onChanged: () => Promise<void>;
  onKeyCreated: (key: string) => void;
  onResume: () => void;
  onWebhookSecret: (secret: string) => void;
  onOpenLead?: OpenLead;
  training?: 'running' | 'done';
  onRelease?: () => void;
  /** Gestão configurando na conta do cliente: negócios e funis vêm da conta do cliente e tudo técnico fica liberado. */
  venuesOverride?: Array<{ id: string; name: string }>;
  funnelsOverride?: Array<{ id: string; name: string; venueId?: string | null; isPostSale?: boolean | null }>;
  forceDev?: boolean;
}> = ({ agent, venueId, open, onToggle, funnelName, onChanged, onKeyCreated, onWebhookSecret, onResume, onOpenLead, training, onRelease, venuesOverride, funnelsOverride, forceDev }) => {
  const ctx = useAdminState();
  const funnels = (funnelsOverride || ctx.funnels) as typeof ctx.funnels;
  const venues = (venuesOverride || ctx.venues) as typeof ctx.venues;
  const canChat = useCanChatWithAgents();
  // Na Gestão (forceDev) a conversa e o acesso da equipe são do cliente: ficam de fora
  const isDirector = canChat && !forceDev;
  // Cliente (dono): esteira, atividade e ajustes simples. Conexão, chaves, webhook e orientações ficam só com a equipe do F5.
  // a conta de Gestão é a própria equipe do F5: configura os avatares dela por aqui
  const isDev = Boolean(forceDev || ctx.currentUser?.isDev || ctx.isPlatformAdmin);
  const [tab, setTab] = useState<Tab>(forceDev ? 'config' : 'pipeline');
  const [edit, setEdit] = useState({
    venueId: venueId || '', funnelIds: agent.agent_funnel_ids?.length ? agent.agent_funnel_ids : agent.agent_funnel_id ? [agent.agent_funnel_id] : [], max: agent.agent_config.max_messages_per_hour || 30,
    instructions: agent.agent_config.instructions || '', companyInfo: agent.agent_config.company_info || '',
  });
  const [scopes, setScopes] = useState<string[]>(DEFAULT_SCOPES);
  const [keyName, setKeyName] = useState('');
  const [cred, setCred] = useState({ provider: 'anthropic' as AiProvider, model: '', apiKey: '' });
  const [audit, setAudit] = useState<AgentAuditItem[] | null>(null);
  const [hookUrl, setHookUrl] = useState(agent.webhook?.url || '');
  const [editingKey, setEditingKey] = useState<{ id: string; scopes: string[] } | null>(null);
  const [busy, setBusy] = useState(false);
  const activeKeys = useMemo(() => agent.keys.filter(k => !k.revoked_at), [agent.keys]);
  // "Via saída" (ferramenta do cliente) só configura a SAÍDA; "Via API" (o F5 roda) guarda as ENTRADAS
  const isInternal = agent.agent_config.mode === 'internal';
  const venueName = venues.find(v => v.id === venueId)?.name || 'Sem negócio';
  const unitFunnels = funnels.filter(f => Boolean(f.isPostSale) === (agent.role === 'pos_venda') && (!edit.venueId || f.venueId === edit.venueId));
  const savedFunnels = agent.agent_funnel_ids?.length ? agent.agent_funnel_ids : agent.agent_funnel_id ? [agent.agent_funnel_id] : [];
  const generalDirty = [...edit.funnelIds].sort().join() !== [...savedFunnels].sort().join() || edit.max !== (agent.agent_config.max_messages_per_hour || 30);
  const promptDirty = edit.instructions !== (agent.agent_config.instructions || '') || edit.companyInfo !== (agent.agent_config.company_info || '');

  const run = async (fn: () => Promise<unknown>, ok?: string) => {
    setBusy(true);
    try { await fn(); if (ok) toast.success(ok); await onChanged(); } catch (e: any) { toast.error(e.message); } finally { setBusy(false); }
  };

  // Pronto para uso (a equipe do F5 terminou e o avatar foi liberado) é diferente de ativo ou pausado
  const ready = !agent.agent_config.setup_pending || agent.active;
  const status = agent.active
    ? { text: 'Ativo', color: '#10B981' }
    : !ready
      ? { text: 'Em preparação · ainda não está pronto para uso', color: '#F59E0B' }
      : isInternal
        ? { text: 'Pausado · o F5 roda na próxima etapa', color: 'var(--adm-text-muted)' }
        : { text: 'Pronto para uso · pausado', color: 'var(--adm-text-muted)' };

  const tabBtn = (id: Tab, text: string, icon: React.ReactNode) => (
    <button key={id} type="button" onClick={() => { setTab(id); if (id === 'activity' && !audit) void agentService.audit(agent.id).then(r => setAudit(r.items)).catch(e => toast.error(e.message)); }}
      style={{ display: 'inline-flex', alignItems: 'center', gap: 6, height: 30, padding: '0 12px', borderRadius: 8, border: 'none', cursor: 'pointer', fontWeight: 800, fontSize: '0.74rem',
        background: tab === id ? 'var(--adm-bg-card)' : 'transparent', color: tab === id ? BOT_COLOR : 'var(--adm-text-muted)', boxShadow: tab === id ? '0 1px 3px rgba(0,0,0,0.12)' : 'none' }}>
      {icon}{text}
    </button>
  );

  return (
    <div style={{ ...card, padding: 0, overflow: 'hidden', borderColor: open ? BOT_COLOR : 'var(--adm-border)' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, cursor: 'pointer', padding: 14 }} onClick={onToggle}>
        {open ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
        {agent.avatar_url
          ? <img src={agent.avatar_url} alt="" style={{ width: 38, height: 38, borderRadius: 999, objectFit: 'cover', border: `2px solid ${BOT_COLOR}` }} />
          : <div style={{ width: 38, height: 38, borderRadius: 999, display: 'grid', placeItems: 'center', background: BOT_TINT, color: BOT_COLOR }}><Bot size={18} /></div>}
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontWeight: 800, fontSize: '0.9rem', color: 'var(--adm-text-title)', display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
            {agent.name}
            <span style={{ ...pill, color: BOT_COLOR, borderColor: BOT_COLOR }}>Avatar</span>
            {training && <span style={{ ...pill, color: '#fff', background: training === 'done' ? '#10B981' : '#7C3AED', borderColor: training === 'done' ? '#10B981' : '#7C3AED' }}>{training === 'done' ? 'Treinamento concluído' : 'Treinamento'}</span>}
            <span style={pill}><Building2 size={10} /> {venueName}</span>
            <span style={pill}>{AREA_LABEL[agent.role]}</span>
            <span style={pill}>{isInternal ? <><Server size={10} /> Via API · em desenvolvimento</> : <><PlugZap size={10} /> Via saída</>}</span>
          </div>
          <div style={muted}>{savedFunnels.length > 1 ? 'Funis' : 'Funil'}: {savedFunnels.map(id => funnelName(id)).join(', ')}</div>
        </div>
        <div onClick={e => e.stopPropagation()} style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          {training === 'running' && <button type="button" className="adm-btn-primary" style={btnPrimary} onClick={() => agentChatStore.dock(agent.id)}><MessagesSquare size={13} /> Treinar agora</button>}
          {training === 'done' && onRelease && <button type="button" className="adm-btn-primary" style={btnPrimary} onClick={onRelease}><Check size={13} /> Liberar {agent.name}</button>}
          {agent.agent_config.setup_pending && !agent.active && <button type="button" className="adm-btn-primary" style={btnPrimary} onClick={onResume}>Continuar configuração</button>}
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: '0.72rem', fontWeight: 700, color: status.color }}>
            <span style={{ width: 7, height: 7, borderRadius: 999, background: status.color }} />{status.text}
          </span>
          {/* via API ainda não tem o motor: ligar agora só travaria clientes num bot que não responde */}
          <Switch checked={agent.active} disabled={busy || (!ready && !isDev) || (isInternal && !agent.active)} onChange={async e => { const on = e.target.checked; if (await confirmActive(agent.name, on)) await run(() => agentService.update({ agentId: agent.id, active: on })); }} />
        </div>
      </div>

      {open && (
        <div style={{ borderTop: '1px solid var(--adm-border)', padding: 14, display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div style={{ display: 'inline-flex', gap: 2, padding: 3, borderRadius: 10, border: '1px solid var(--adm-border)', background: 'var(--adm-bg-surface-subtle, rgba(127,127,127,0.06))', alignSelf: 'flex-start' }}>
            {tabBtn('pipeline', 'Esteira', <Workflow size={13} />)}
            {tabBtn('activity', 'Atividade', <Activity size={13} />)}
            {tabBtn('config', 'Configuração', <Settings2 size={13} />)}
          </div>

          {tab === 'pipeline' && (
            <AgentPipeline
              agentId={agent.id}
              agentName={agent.name}
              onOpenChat={onOpenLead ? id => onOpenLead(id, 'chat') : undefined}
              onOpenCard={onOpenLead ? id => onOpenLead(id, 'card') : undefined}
            />
          )}

          {tab === 'config' && (
            <>
              {/* Gerais: valem para os dois modos */}
              <div style={section}>
                <div style={sectionTitle}><Settings2 size={14} /> Gerais</div>
                {/* foto e nome aparecem no chat em toda mensagem enviada pelo agente */}
                <div style={{ display: 'flex', alignItems: 'flex-end', gap: 14, flexWrap: 'wrap', marginBottom: 12 }}>
                  <ImageUploadField label="Foto do avatar" value={agent.avatar_url || ''} folder="avatars" shape="circle" aspectRatio="1:1" previewHeight="72px"
                    onChange={v => { if (/^(https?:\/\/|\/)/.test(v) || !v) void run(() => agentService.update({ agentId: agent.id, avatarUrl: v }), 'Foto do avatar atualizada.'); }} />
                </div>
                {/* Negócio, funis e limite: responsabilidade do cliente no treinamento (a Gestão só conecta e dá o contexto base) */}
                {!forceDev && <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 12 }}>
                  <div>
                    <span style={label}>Negócio</span>
                    <Select value={edit.venueId} style={input} disabled={agent.active} onChange={e => setEdit(s => ({ ...s, venueId: e.target.value, funnelIds: [] }))}>
                      {venues.map(v => <option key={v.id} value={v.id}>{v.name}</option>)}
                    </Select>
                    {agent.active && <p style={{ ...muted, margin: '4px 0 0' }}>Desative o avatar para trocar de negócio.</p>}
                  </div>
                  <div>
                    <span style={label}>Funis ({AREA_LABEL[agent.role]})</span>
                    <AgentFunnelPicker options={unitFunnels} value={edit.funnelIds} onChange={ids => setEdit(s => ({ ...s, funnelIds: ids }))} />
                  </div>
                  <div>
                    <span style={label}>Máx. mensagens por hora</span>
                    <input style={input} type="number" min={1} max={500} value={edit.max} onChange={e => setEdit(s => ({ ...s, max: Number(e.target.value) }))} />
                  </div>
                </div>}
                {!forceDev && generalDirty && (
                  <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                    <button type="button" className="adm-btn-primary" style={btnPrimary} disabled={busy || edit.funnelIds.length === 0}
                      onClick={() => run(() => agentService.update({ agentId: agent.id, funnelIds: edit.funnelIds, maxMessagesPerHour: edit.max }), 'Avatar atualizado.')}>
                      <Save size={13} /> Salvar
                    </button>
                  </div>
                )}
              </div>

              {!isInternal && isDirector && agent.active && savedFunnels.length > 0 && <AgentBoost agentId={agent.id} funnelIds={savedFunnels} />}

              {!isInternal && isDirector && (
                <div style={section}>
                  <div style={sectionTitle}><MessageCircle size={14} /> Conversa na Central de Equipe</div>
                  <AgentTeamAccess agentId={agent.id} />
                </div>
              )}

              {isDev && (isInternal ? (
                <>
                  {/* Via API: o F5 roda o agente — entradas */}
                  <div style={section}>
                    <div style={sectionTitle}><Server size={14} /> Como o avatar atende (via API)</div>
                    <div>
                      <span style={label}>Instruções de atendimento</span>
                      <textarea style={{ ...input, minHeight: 100, resize: 'vertical' }} maxLength={60000} value={edit.instructions} onChange={e => setEdit(s => ({ ...s, instructions: e.target.value }))} />
                    </div>
                    <div>
                      <span style={label}>Informações da empresa</span>
                      <textarea style={{ ...input, minHeight: 100, resize: 'vertical' }} maxLength={200000} value={edit.companyInfo} onChange={e => setEdit(s => ({ ...s, companyInfo: e.target.value }))} />
                    </div>
                    {promptDirty && (
                      <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                        <button type="button" className="adm-btn-primary" style={btnPrimary} disabled={busy}
                          onClick={() => run(() => agentService.update({ agentId: agent.id, instructions: edit.instructions, companyInfo: edit.companyInfo }), 'Instruções salvas.')}>
                          <Save size={13} /> Salvar
                        </button>
                      </div>
                    )}
                  </div>
                  <div style={section}>
                    <div style={sectionTitle}><ShieldCheck size={14} /> Chave da IA (guardada criptografada)</div>
                    {agent.aiCredential ? (
                      <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                        <span style={muted}>{PROVIDER_LABEL[agent.aiCredential.provider]} {agent.aiCredential.model ? `· ${agent.aiCredential.model}` : ''} · termina em {agent.aiCredential.key_last4}</span>
                        <button type="button" style={btn} disabled={busy} onClick={() => run(async () => {
                          const r = await agentService.testAiCredential(agent.id);
                          if (r.ok) toast.success('Chave válida no provedor.'); else toast.error(`O provedor recusou a chave (HTTP ${r.status}).`);
                        })}>Testar chave</button>
                        <button type="button" style={btn} disabled={busy} onClick={() => run(() => agentService.revokeAiCredential(agent.id), 'Chave de IA removida.')}>
                          <Trash2 size={13} /> Remover
                        </button>
                      </div>
                    ) : <p style={{ ...muted, margin: 0 }}>Nenhuma chave de IA cadastrada. Sem ela o F5 não consegue rodar este avatar.</p>}
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 8 }}>
                      <Select value={cred.provider} style={input} onChange={e => setCred(c => ({ ...c, provider: e.target.value as AiProvider }))}>
                        {(Object.keys(PROVIDER_LABEL) as AiProvider[]).map(p => <option key={p} value={p}>{PROVIDER_LABEL[p]}</option>)}
                      </Select>
                      <input style={input} placeholder="Modelo (opcional)" value={cred.model} maxLength={80} onChange={e => setCred(c => ({ ...c, model: e.target.value }))} />
                      <input style={input} type="password" autoComplete="off" placeholder="Chave da API do provedor" value={cred.apiKey} onChange={e => setCred(c => ({ ...c, apiKey: e.target.value }))} />
                      <button type="button" style={btn} disabled={busy || cred.apiKey.trim().length < 20}
                        onClick={() => run(async () => {
                          await agentService.saveAiCredential({ agentId: agent.id, provider: cred.provider, model: cred.model, apiKey: cred.apiKey.trim() });
                          setCred(c => ({ ...c, apiKey: '' }));
                        }, 'Chave de IA salva criptografada.')}>
                        {agent.aiCredential ? 'Trocar chave de IA' : 'Salvar chave de IA'}
                      </button>
                    </div>
                  </div>
                </>
              ) : (
                <>
                  {forceDev && (
                    <div style={section}>
                      <div style={sectionTitle}><FileText size={14} /> Orientações do avatar (contexto base)</div>
                      <div>
                        <span style={label}>Orientações</span>
                        <textarea style={{ ...input, minHeight: 120, resize: 'vertical' }} maxLength={60000} value={edit.instructions} onChange={e => setEdit(s => ({ ...s, instructions: e.target.value }))}
                          placeholder="Quem ele é, o que deve fazer, como falar e o que nunca fazer." />
                      </div>
                      <div>
                        <span style={label}>Informações da empresa</span>
                        <textarea style={{ ...input, minHeight: 100, resize: 'vertical' }} maxLength={200000} value={edit.companyInfo} onChange={e => setEdit(s => ({ ...s, companyInfo: e.target.value }))}
                          placeholder="Serviços, preços, regras e perguntas frequentes." />
                      </div>
                      {promptDirty && (
                        <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                          <button type="button" className="adm-btn-primary" style={btnPrimary} disabled={busy}
                            onClick={() => run(() => agentService.update({ agentId: agent.id, instructions: edit.instructions, companyInfo: edit.companyInfo }), 'Orientações salvas.')}>
                            <Save size={13} /> Salvar orientações
                          </button>
                        </div>
                      )}
                    </div>
                  )}
                  {/* Via saída: ferramenta do cliente — só a saída */}
                  <div style={section}>
                    <div style={sectionTitle}><PlugZap size={14} /> Conexão da sua ferramenta (via saída)</div>
                    <p style={{ ...muted, margin: 0 }}>O jeito de atender (instruções, tom, informações) fica configurado na sua ferramenta. Aqui ficam só a chave de acesso e o aviso de mensagem.</p>

                    <div style={sectionTitle}><KeyRound size={14} /> Chaves de acesso ao F5 ({activeKeys.length} ativa{activeKeys.length === 1 ? '' : 's'})</div>
                    {agent.keys.length === 0 && <p style={{ ...muted, margin: 0 }}>Nenhuma chave gerada.</p>}
                    {agent.keys.map(k => (
                      <React.Fragment key={k.id}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '6px 0', borderBottom: '1px solid var(--adm-border)', opacity: k.revoked_at ? 0.5 : 1 }}>
                          <code style={{ fontSize: '0.76rem' }}>{k.key_prefix}...</code>
                          <span style={{ ...muted, flex: 1 }}>{k.name} · último uso: {fmt(k.last_used_at)} · {k.scopes.length} permissões</span>
                          {k.revoked_at ? <span style={muted}>Revogada</span> : (
                            <>
                              <button type="button" style={btn} onClick={() => setEditingKey(editingKey?.id === k.id ? null : { id: k.id, scopes: k.scopes })}>Permissões</button>
                              <button type="button" style={btn} disabled={busy} onClick={() => run(() => agentService.revokeKey(k.id), 'Chave revogada.')}>
                                <Trash2 size={13} /> Revogar
                              </button>
                            </>
                          )}
                        </div>
                        {editingKey?.id === k.id && (
                          <div style={{ padding: '8px 0', display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 6 }}>
                            {Object.entries(SCOPE_LABELS).map(([sc, l]) => (
                              <Checkbox key={sc} size={14} checked={editingKey.scopes.includes(sc)} label={<span style={{ fontSize: '0.76rem' }}>{l}</span>}
                                onChange={e => setEditingKey({ id: k.id, scopes: e.target.checked ? [...editingKey.scopes, sc] : editingKey.scopes.filter(x => x !== sc) })} />
                            ))}
                            <div style={{ gridColumn: '1 / -1' }}>
                              <button type="button" className="adm-btn-primary" style={btnPrimary} disabled={busy || editingKey.scopes.length === 0}
                                onClick={() => run(async () => { await agentService.updateKeyScopes(k.id, editingKey.scopes); setEditingKey(null); }, 'Permissões atualizadas. A chave continua a mesma.')}>Salvar permissões</button>
                            </div>
                          </div>
                        )}
                      </React.Fragment>
                    ))}
                    <details open={activeKeys.length === 0 || undefined}>
                      <summary style={{ ...muted, cursor: 'pointer', fontWeight: 700 }}>{activeKeys.length === 0 ? 'Gerar a chave do F5' : 'Gerar outra chave'}</summary>
                      <div style={{ marginTop: 10, display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 6 }}>
                        {Object.entries(SCOPE_LABELS).map(([sc, l]) => (
                          <Checkbox key={sc} size={14} checked={scopes.includes(sc)} label={<span style={{ fontSize: '0.76rem' }}>{l}</span>}
                            onChange={e => setScopes(prev => (e.target.checked ? [...prev, sc] : prev.filter(x => x !== sc)))} />
                        ))}
                      </div>
                      <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>
                        <input style={{ ...input, maxWidth: 260 }} placeholder="Nome da chave (ex.: OpenBot)" maxLength={60} value={keyName} onChange={e => setKeyName(e.target.value)} />
                        <button type="button" className="adm-btn-primary" style={btnPrimary} disabled={busy || scopes.length === 0}
                          onClick={() => run(async () => {
                            const r = await agentService.createKey({ agentId: agent.id, name: keyName || 'Chave', scopes });
                            setKeyName('');
                            onKeyCreated(r.key);
                          })}>
                          <KeyRound size={13} /> Gerar chave
                        </button>
                      </div>
                    </details>

                    <div style={sectionTitle}><Webhook size={14} /> Aviso de mensagem recebida (webhook)</div>
                    <p style={{ ...muted, margin: 0 }}>Quando chega mensagem num cliente deste avatar, o F5 chama este endereço (https) na hora, com assinatura. Fotos, áudios e vídeos vão com o link do arquivo.</p>
                    <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                      <input style={{ ...input, flex: 1, minWidth: 260 }} placeholder="https://seu-avatar.exemplo.com/webhook/f5" maxLength={500} value={hookUrl} onChange={e => setHookUrl(e.target.value)} />
                      <button type="button" style={btn} disabled={busy || hookUrl.trim().length < 12 || hookUrl.trim() === (agent.webhook?.url || '')}
                        onClick={() => run(async () => {
                          const r = await agentService.saveWebhook({ agentId: agent.id, url: hookUrl.trim() });
                          if (r.secret) onWebhookSecret(r.secret);
                        }, agent.webhook ? 'Endereço atualizado.' : 'Aviso cadastrado.')}>
                        {agent.webhook ? 'Salvar endereço' : 'Cadastrar aviso'}
                      </button>
                    </div>
                    {agent.webhook && (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                          <Switch checked={agent.webhook.enabled} disabled={busy} onChange={e => run(() => agentService.toggleWebhook(agent.id, e.target.checked))} />
                          <span style={muted}>
                            {agent.webhook.enabled ? 'Ativo' : agent.webhook.consecutive_failures >= 5 ? 'Pausado por falhas seguidas' : 'Pausado'}
                            {' · segredo termina em '}{agent.webhook.secret_last4}
                            {' · última entrega: '}{fmt(agent.webhook.last_delivery_at)}{agent.webhook.last_status ? ` (HTTP ${agent.webhook.last_status})` : ''}
                          </span>
                        </div>
                        {agent.webhook.last_error && <span style={{ ...muted, color: '#EF4444' }}>{agent.webhook.last_error}</span>}
                        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                          <button type="button" style={btn} disabled={busy} onClick={() => run(async () => {
                            const r = await agentService.testWebhook(agent.id);
                            if (r.ok) toast.success(`Teste entregue (HTTP ${r.status}).`); else toast.error(r.error || 'O teste não foi entregue.');
                          })}>Enviar teste</button>
                          <button type="button" style={btn} disabled={busy} onClick={() => run(async () => {
                            const r = await agentService.saveWebhook({ agentId: agent.id, url: agent.webhook!.url, rotateSecret: true });
                            if (r.secret) onWebhookSecret(r.secret);
                          })}>Gerar novo segredo</button>
                          <button type="button" style={btn} disabled={busy} onClick={() => run(async () => { await agentService.deleteWebhook(agent.id); setHookUrl(''); }, 'Aviso removido.')}>
                            <Trash2 size={13} /> Remover
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                  <div style={section}>
                    <AgentGuide name={agent.name} area={agent.role} funnel={savedFunnels.map(id => funnelName(id)).join(', ')} />
                  </div>
                </>
              ))}
            </>
          )}

          {tab === 'activity' && (
            <div style={{ maxHeight: 420, overflowY: 'auto' }}>
              {!audit && <p style={muted}>Carregando atividade...</p>}
              {audit && audit.length === 0 && <p style={muted}>Sem atividade.</p>}
              {audit?.map((i, idx) => (
                <div key={idx} style={{ ...muted, padding: '6px 0', borderBottom: '1px solid var(--adm-border)', display: 'flex', gap: 10 }}>
                  <span style={{ minWidth: 110 }}>{fmt(i.created_at)}</span>
                  <span style={{ flex: 1, color: 'var(--adm-text-title)' }}>
                    <strong>{auditPhrase(i)}</strong>
                    {i.result_status === 'ok' ? '' : <span style={{ color: '#EF4444' }}> · não conseguiu: {i.error || i.result_status}</span>}
                  </span>
                  {i.lead_id && onOpenLead && <button type="button" style={{ ...btn, height: 24, fontSize: '0.68rem' }} onClick={() => onOpenLead(i.lead_id!, 'chat')}>Abrir</button>}
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
};

export const KeyRevealModal: React.FC<{ apiKey: string; mcpUrl: string; onClose: () => void; serverName?: string }> = ({ apiKey, mcpUrl, onClose, serverName = 'f5' }) => {
  const claudeCmd = `claude mcp add --transport http ${serverName} ${mcpUrl} --header "Authorization: Bearer ${apiKey}"`;
  const jsonCfg = JSON.stringify({ mcpServers: { [serverName]: { type: 'http', url: mcpUrl, headers: { Authorization: `Bearer ${apiKey}` } } } }, null, 2);
  const copy = (t: string) => { void navigator.clipboard.writeText(t).then(() => toast.success('Copiado.')); };
  const block: React.CSSProperties = { ...input, fontFamily: 'monospace', fontSize: '0.74rem', whiteSpace: 'pre-wrap', wordBreak: 'break-all', margin: 0 };
  return (
    <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.55)', zIndex: 1000, display: 'grid', placeItems: 'center', padding: 16 }}>
      <div style={{ ...card, width: 'min(640px, 100%)', display: 'flex', flexDirection: 'column', gap: 12 }}>
        <div style={{ fontWeight: 800, fontSize: '0.95rem', color: 'var(--adm-text-title)', display: 'flex', alignItems: 'center', gap: 8 }}>
          <KeyRound size={16} /> Chave gerada
        </div>
        <p style={{ ...muted, margin: 0, fontWeight: 700 }}>
          Copie agora. Esta chave não será exibida novamente. Se perder, revogue e gere outra.
        </p>
        <div style={{ display: 'flex', gap: 8 }}>
          <pre style={{ ...block, flex: 1 }}>{apiKey}</pre>
          <button type="button" style={btn} onClick={() => copy(apiKey)}><Copy size={13} /> Copiar</button>
        </div>
        <span style={label}>Claude Code / IDE</span>
        <div style={{ display: 'flex', gap: 8 }}>
          <pre style={{ ...block, flex: 1 }}>{claudeCmd}</pre>
          <button type="button" style={btn} onClick={() => copy(claudeCmd)}><Copy size={13} /></button>
        </div>
        <span style={label}>Outros clientes MCP (JSON)</span>
        <div style={{ display: 'flex', gap: 8 }}>
          <pre style={{ ...block, flex: 1 }}>{jsonCfg}</pre>
          <button type="button" style={btn} onClick={() => copy(jsonCfg)}><Copy size={13} /></button>
        </div>
        <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
          <button type="button" className="adm-btn-primary" style={btnPrimary} onClick={onClose}>Já copiei, fechar</button>
        </div>
      </div>
    </div>
  );
};

export const WebhookSecretModal: React.FC<{ secret: string; onClose: () => void; payloadExample?: string; note?: string }> = ({ secret, onClose, payloadExample, note }) => {
  const copy = (t: string) => { void navigator.clipboard.writeText(t).then(() => toast.success('Copiado.')); };
  const block: React.CSSProperties = { ...input, fontFamily: 'monospace', fontSize: '0.74rem', whiteSpace: 'pre-wrap', wordBreak: 'break-all', margin: 0 };
  const verify = `// Node.js: validar a assinatura (padrão Standard Webhooks)
import { createHmac, timingSafeEqual } from 'node:crypto';
function valid(rawBody, headers, secret) {
  const id = headers['webhook-id'], ts = headers['webhook-timestamp'], sig = headers['webhook-signature'];
  if (!id || !ts || !sig || Math.abs(Date.now() / 1000 - Number(ts)) > 300) return false;
  const key = Buffer.from(secret.replace(/^whsec_/, ''), 'base64');
  const exp = createHmac('sha256', key).update(id + '.' + ts + '.' + rawBody).digest('base64');
  return sig.split(' ').some(part => {
    const v = part.replace(/^v1,/, '');
    return v.length === exp.length && timingSafeEqual(Buffer.from(v), Buffer.from(exp));
  });
}`;
  const headersDoc = `content-type: application/json
webhook-id: <delivery_id, único por evento>
webhook-timestamp: <unix em SEGUNDOS>
webhook-signature: v1,<base64(HMAC-SHA256(chave, "<id>.<timestamp>.<corpo>"))>`;
  const payload = `{
  "type": "message.received",
  "delivery_id": "uuid",
  "occurred_at": "2026-12-01T12:00:00Z",
  "agent": { "id": "uuid", "name": "Atendente" },
  "lead": { "id": "uuid", "code": "LEAD-XXXX", "name": "Maria", "stage": "novo", "stage_name": "Novo", "unread_count": 1 },
  "message": { "id": "uuid", "type": "text", "text": "Oi, quero um orçamento", "received_at": "2026-12-01T12:00:00Z", "media": null }
}
// com foto, áudio, voz, vídeo ou documento, "media" traz o link:
// "media": { "type": "audio", "url": "https://...", "available": true, "mimetype": "audio/ogg",
//            "file_name": null, "caption": null, "transcription": "texto do áudio, quando houver" }`;
  return (
    <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.55)', zIndex: 1000, display: 'grid', placeItems: 'center', padding: 16 }}>
      <div style={{ ...card, width: 'min(680px, 100%)', maxHeight: '90vh', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 12 }}>
        <div style={{ fontWeight: 800, fontSize: '0.95rem', color: 'var(--adm-text-title)', display: 'flex', alignItems: 'center', gap: 8 }}>
          <Webhook size={16} /> Segredo do webhook
        </div>
        <p style={{ ...muted, margin: 0, fontWeight: 700 }}>Copie agora. Este segredo não será exibido novamente. Se perder, gere um novo.</p>
        <div style={{ display: 'flex', gap: 8 }}>
          <pre style={{ ...block, flex: 1 }}>{secret}</pre>
          <button type="button" style={btn} onClick={() => copy(secret)}><Copy size={13} /> Copiar</button>
        </div>
        <span style={label}>O que o seu avatar recebe (POST, JSON)</span>
        <pre style={block}>{payloadExample || payload}</pre>
        <span style={label}>Cabeçalhos enviados</span>
        <pre style={block}>{headersDoc}</pre>
        <span style={label}>Como validar a assinatura (a chave é este segredo sem o "whsec_", decodificado de base64)</span>
        <div style={{ display: 'flex', gap: 8 }}>
          <pre style={{ ...block, flex: 1 }}>{verify}</pre>
          <button type="button" style={btn} onClick={() => copy(verify)}><Copy size={13} /></button>
        </div>
        <p style={{ ...muted, margin: 0 }}>
          Responda 2xx (202 aceito, 200 duplicado) em até 3 s. Só erro temporário (5xx, 429, falha de rede) tem 1 nova tentativa, com o mesmo webhook-id;
          4xx como 401 não é repetido. O webhook pausa após 5 falhas seguidas. Entrega ao menos uma vez: deduplique por webhook-id.
          {note || 'Se o seu serviço ficar fora do ar, recupere o que perdeu com a ferramenta list_leads (unread_only).'}
        </p>
        <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
          <button type="button" className="adm-btn-primary" style={btnPrimary} onClick={onClose}>Já copiei, fechar</button>
        </div>
      </div>
    </div>
  );
};
