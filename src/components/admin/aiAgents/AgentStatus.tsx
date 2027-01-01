import React, { useEffect, useRef, useState } from 'react';
import { Bot, Eye, Pause, Play, UserCheck, X } from 'lucide-react';
import { toast } from 'sonner';
import { supabase } from '../../../lib/supabase';
import { Select } from '../../ui';
import { useAdminState } from '../../../context/AdminStateContext';
import { canInterveneAgent, canManageCommercial } from '../../../utils/accessPermissions';
import { canPauseAgent } from '../../../utils/accessPermissions';
import { askAgentActivation, askAgentPause, confirmAgent, type ActivationMode } from './agentPause';
import { postSaleLeadOf, queuePosition, reactivateAgent, setClientAgent, standbyAgent, standbyWaitAgent, stopAgent, useAgentSnapshot, type AgentInfo, type AgentLeadState } from './agentStore';

/** Cor própria do bot, usada em card, chat e ficha. */
export const BOT_COLOR = '#8B5CF6';
export const BOT_TINT = 'rgba(139, 92, 246, 0.09)';
const NEEDS_COLOR = '#D97706';
export const BOT_LIGHT = '#A78BFA';

/** Janela em que uma mensagem recente do agente conta como "atuando" (alem do estado respondendo/na fila). */
export const AGENT_ACTING_WINDOW_MS = 60 * 1000;

export type AgentVisual = 'acting' | 'waiting' | 'needs' | 'idle';

/**
 * Como o agente aparece neste lead:
 * - acting: roxo forte (o agente esta conversando: respondendo agora, na fila, ou acabou de mandar mensagem). Unico caso em que o card fica roxo.
 * - waiting: roxo pontilhado (e o responsavel pelo lead e espera o cliente). O card fica na cor normal.
 * - needs: laranja (precisa de humano)
 * - idle: sem destaque (parado / humano no comando; em 'standby' o agente segue de olho e assume se a equipe demorar)
 */
/**
 * Lead do agente (card roxo e foto do agente): assumido por ele, ou a conversa dele parada (Standby do agente,
 * que responde na hora quando o cliente escreve). Standby da equipe e leads dos SDRs humanos não contam.
 */
export const isAgentLead = (s?: AgentLeadState | null): boolean =>
  !!s && (s.owner === 'bot' || !!s.followup_since || (s.state === 'standby' && (s.reason === 'agente_ocioso' || s.reason === 'ajuste_ultima_msg_agente')));

export const agentVisualOf = (s?: AgentLeadState | null, lastAgentAt?: string | null): AgentVisual => {
  if (!s) return 'idle';
  if (s.followup_since && !['replying', 'queued', 'acionado'].includes(s.state)) return 'waiting';
  if (s.owner === 'human') return s.state === 'needs_human' ? 'needs' : 'idle';
  if (s.state === 'replying' || s.state === 'queued' || s.state === 'acionado') return 'acting';
  const t = lastAgentAt ? new Date(lastAgentAt).getTime() : 0;
  if (t && Date.now() - t < AGENT_ACTING_WINDOW_MS) return 'acting';
  return 'waiting';
};

export const agentVisualLabel = (v: AgentVisual) => (v === 'acting' ? 'Atuando' : v === 'waiting' ? 'Aguardando cliente' : v === 'needs' ? 'Aguardando atendimento humano' : 'Parado');

/** Etapas do agente no lead: Agente acionado (F5 mandou o webhook) -> Escrevendo -> Standby (equipe atende, ele aguarda). */
export const agentStepLabel = (s?: AgentLeadState | null): string => {
  if (!s) return '';
  if (s.state === 'acionado') return 'Avatar acionado';
  if (s.state === 'replying') return 'Escrevendo';
  if (s.followup_since) return 'Em follow-up';
  if (s.state === 'standby') return s.reason === 'agente_ocioso' ? 'Aguardando cliente' : 'Standby';
  if (s.state === 'queued') return 'Na fila';
  if (s.state === 'needs_human') return 'Aguardando atendimento humano';
  return s.owner === 'bot' ? 'Aguardando cliente' : 'Desativado';
};

/** A regra do funil só vale com o lead nas mãos do agente; em standby ou aguardando a equipe, todos trabalham. */
export function useCanInterveneAgent(funnelId?: string, leadId?: string): boolean {
  const { currentUser, funnels, leads } = useAdminState() as any;
  const funnel = (funnels || []).find((f: any) => f.id === funnelId);
  const lead = leadId ? (leads || []).find((l: any) => l.id === leadId) : null;
  const { states } = useAgentSnapshot();
  if (leadId && states.get(leadId)?.owner === 'human') return true;
  return canInterveneAgent(currentUser, funnel?.agentRules, lead);
}
/** O agente atuou neste lead? (registro permanente; vale mesmo depois de o lead sair das etapas dele) */
function useAgentParticipation(leadId?: string, enabled = true): { agentId: string } | null {
  const [row, setRow] = useState<{ agentId: string } | null>(null);
  useEffect(() => {
    let off = false;
    setRow(null);
    if (!enabled || !leadId) return;
    Promise.resolve(supabase.from('agent_lead_participation').select('agent_id').eq('lead_id', leadId).order('last_at', { ascending: false }).limit(1))
      .then(({ data }) => { if (!off && data?.[0]) setRow({ agentId: data[0].agent_id }); })
      .catch(() => undefined);
    return () => { off = true; };
  }, [leadId, enabled]);
  return row;
}

/** Ativar, reativar, trocar e desativar o agente: só a gestão do comercial (assumir segue a regra de cima). */
/** Quem pode pausar o avatar neste funil (Diretoria, Gerente geral e liberados na configuração). */
function useCanPauseAgent(funnelId?: string): boolean {
  const { currentUser, funnels } = useAdminState() as any;
  return canPauseAgent(currentUser, (funnels || []).find((f: any) => f.id === funnelId)?.agentRules);
}

function useCanManageAgent(): boolean {
  const { currentUser } = useAdminState() as any;
  return canManageCommercial(currentUser);
}
const MUTED = 'var(--adm-text-muted, #64748B)';

export const agentStateLabel = (s?: AgentLeadState | null, position = 0) => {
  if (!s) return '';
  if (s.owner === 'human') {
    if (s.state === 'needs_human') return 'Aguardando atendimento humano';
    if (s.state === 'standby') {
      if (s.reason === 'agente_ocioso') return 'Aguardando cliente · o lead é do avatar';
      if (s.reason === 'standby_aguardando') return 'Standby · esperando a próxima ação da equipe';
      return 'Standby · assume se as regras do funil não forem cumpridas';
    }
    if (s.reason === 'assumido_manual' || s.reason === 'desativado') return 'Desativado à mão · só a gerência reativa';
    return 'Com humano';
  }
  return s.state === 'acionado' ? 'Avatar acionado' : s.state === 'replying' ? 'Escrevendo' : s.state === 'queued' ? (position ? `Na fila (${position}º)` : 'Na fila') : 'Aguardando cliente · o lead é do avatar';
};

/** O agente só age nas etapas liberadas no funil (takeover_stages; sem lista = todas menos Ganho). Fora delas ele não participa: sem botões. */
export function agentStageAllowed(funnel: any, stageId?: string): boolean {
  if (!funnel || !stageId) return true;
  const list: string[] = funnel.agentRules?.takeover_stages || [];
  if (list.length) return list.includes(stageId);
  const st = (funnel.stages || []).find((x: any) => x.id === stageId);
  return !st?.isWon;
}

function useLeadAgent(leadId?: string, funnelId?: string) {
  const { states, agents } = useAgentSnapshot();
  const { funnels, leads, clients } = useAdminState() as any;
  const lead = leadId ? (leads || []).find((l: any) => l.id === leadId) : undefined;
  // pós-venda: o card e a conversa usam o id do cliente; o avatar fica na conversa do cliente neste funil
  const client = !lead && leadId ? (clients || []).find((c: any) => c.id === leadId) : undefined;
  const clientId: string | undefined = client?.id;
  const rid = (clientId && postSaleLeadOf(states, clientId, funnelId)) || leadId;
  const allowed = clientId ? true : agentStageAllowed((funnels || []).find((f: any) => f.id === (funnelId || lead?.funnelId)), lead?.stage);
  const state = rid ? states.get(rid) : undefined;
  // funil "só leads novos": responder por cima pausa o avatar; com "Standby em todos" ele volta ao Standby
  const rules = (funnels || []).find((f: any) => f.id === (funnelId || lead?.funnelId))?.agentRules;
  const onReply = rules?.monitor_existing === false && !rules?.standby_lock ? 'o avatar é pausado' : 'o avatar fica em Standby';
  const funnelAgents = agents.filter(a => a.active && a.funnelIds.includes(funnelId || ''));
  const agent: AgentInfo | undefined = state ? agents.find(a => a.id === state.agent_id) : funnelAgents[0];
  return { state, agent, funnelAgents, allowed, position: queuePosition(states, state), rid: rid as string, clientId, onReply };
}

/** Ativar ou desativar em um lead ou cliente: pergunta antes. */
const confirmSwitch = (name: string, on: boolean, who: 'lead' | 'cliente') => confirmAgent(
  on ? `Ativar ${name}?` : `Desativar ${name}?`,
  on ? `${name} é avisado na hora, passa a atender este ${who} e pode enviar mensagens a ele.` : `${name} deixa de atender este ${who}.`,
  on ? 'Ativar' : 'Desativar');

const activateAs = (mode: ActivationMode, leadId: string) => (mode === 'now' ? reactivateAgent(leadId) : mode === 'standby' ? standbyAgent(leadId) : standbyWaitAgent(leadId));
const activationDone = (mode: ActivationMode, name: string) => (mode === 'now' ? `${name} voltou a atender este lead.` : mode === 'standby' ? `${name} em Standby: os prazos já estão contando.` : `${name} espera a próxima ação da equipe.`);

function useAgentAction() {
  const [busy, setBusy] = useState(false);
  const run = async (fn: () => Promise<void>, ok: string) => {
    setBusy(true);
    try { await fn(); toast.success(ok); } catch (e: any) { toast.error(e.message || 'Não foi possível concluir.'); } finally { setBusy(false); }
  };
  return { busy, run };
}

/** Foto do agente; sem foto, o ícone de bot. */
const AgentFace: React.FC<{ agent: AgentInfo; size: number; color: string }> = ({ agent, size, color }) =>
  agent.avatarUrl
    ? <img src={agent.avatarUrl} alt="" style={{ width: size + 4, height: size + 4, borderRadius: '50%', objectFit: 'cover', flexShrink: 0 }} />
    : <Bot size={size} color={color} style={{ flexShrink: 0 }} />;

const smallBtn = (color: string): React.CSSProperties => ({
  display: 'inline-flex', alignItems: 'center', gap: 4, padding: '3px 9px', borderRadius: 7, fontSize: '0.68rem', fontWeight: 800,
  border: `1px solid ${color}`, background: 'transparent', color, cursor: 'pointer', whiteSpace: 'nowrap', flexShrink: 0,
});

/** Faixa no topo do card do funil. Roxo cheio so quando o agente esta conversando; esperando o cliente fica pontilhado, com o card normal. */
export const AgentCardBanner: React.FC<{ leadId: string; funnelId?: string; readOnly?: boolean; lastAgentAt?: string | null }> = ({ leadId, funnelId, readOnly: readOnlyProp, lastAgentAt }) => {
  const { state, agent, position, allowed, rid, clientId } = useLeadAgent(leadId, funnelId);
  const { busy, run } = useAgentAction();
  const canPause = useCanPauseAgent(funnelId);
  const canIntervene = useCanInterveneAgent(funnelId, rid);
  const readOnly = readOnlyProp || !canIntervene;
  const canManage = useCanManageAgent();
  if (!state || !agent || !allowed) return null;
  const visual = agentVisualOf(state, lastAgentAt);
  const owned = state.owner === 'bot';
  const acting = visual === 'acting';
  const needs = visual === 'needs';
  const color = acting ? '#fff' : owned ? BOT_COLOR : needs ? NEEDS_COLOR : MUTED;
  const dashColor = owned ? BOT_COLOR : needs ? NEEDS_COLOR : MUTED;
  return (
    <div onClick={e => e.stopPropagation()} style={{
      display: 'flex', alignItems: 'center', gap: 6, padding: '5px 8px', borderRadius: 8, cursor: 'default',
      background: acting ? BOT_COLOR : 'transparent', border: acting ? 'none' : `1px dashed ${dashColor}`,
      animation: acting ? 'f5AgentPulse 1.8s ease-in-out infinite' : undefined,
    }}>
      <AgentFace agent={agent} size={13} color={color} />
      <div style={{ minWidth: 0, flex: 1, lineHeight: 1.25 }}>
        <div style={{ fontSize: '0.68rem', fontWeight: 800, color, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          {acting ? `${agentStepLabel(state)} · ${agent.name}` : state?.followup_since ? `Em follow-up · ${agent.name}` : owned ? `Aguardando cliente · ${agent.name}${state.reason === 'esteira' ? ' · prioridade' : ''}` : needs ? `Aguardando atendimento humano · ${agent.name}` : state?.state === 'standby' ? (state.reason === 'agente_ocioso' ? `Aguardando cliente · ${agent.name}` : state.reason === 'tarefa_agendada' ? `Standby com tarefa · ${agent.name}` : `Standby · ${agent.name}`) : `Avatar ${state.reason === 'mensagem' ? 'pausado' : 'desativado'} · ${agent.name}`}
        </div>
        {acting && <div style={{ fontSize: '0.62rem', fontWeight: 600, color: 'rgba(255,255,255,0.85)' }}>{agentStateLabel(state, position)}</div>}
      </div>
      {!readOnly && (owned ? (clientId ? true : canPause) : canManage) && (
        <button type="button" disabled={busy} style={smallBtn(acting ? '#fff' : BOT_COLOR)}
          onClick={async () => {
            if (clientId && funnelId) {
              if (await confirmSwitch(agent.name, !owned, 'cliente')) await run(() => setClientAgent(rid, clientId, funnelId, !owned), owned ? `${agent.name} saiu do atendimento deste cliente.` : `${agent.name} passou a atender este cliente.`);
            } else if (owned) askAgentPause(rid);
            else { const mode = await askAgentActivation(`Ativar ${agent.name}?`, 'Como o avatar entra neste lead?', canPause); if (mode) await run(() => activateAs(mode, rid), activationDone(mode, agent.name)); }
          }}>
          {clientId && funnelId ? (owned ? <><Pause size={10} /> Desativar</> : <><Play size={10} /> Ativar</>) : owned ? <><Pause size={10} /> Pausar</> : <><Play size={10} /> Reativar</>}
        </button>
      )}
    </div>
  );
};

/** Marca compacta na lista de conversas: Atuando (roxo cheio, pulsando), Aguardando cliente (roxo pontilhado) ou Precisa de humano (laranja). */
export const AgentChip: React.FC<{ leadId: string; funnelId?: string; lastAgentAt?: string | null }> = ({ leadId, funnelId, lastAgentAt }) => {
  const { state, agent, position, allowed } = useLeadAgent(leadId, funnelId);
  if (!state || !agent || !allowed) return null;
  const visual = agentVisualOf(state, lastAgentAt);
  if (visual === 'idle') return null;
  const acting = visual === 'acting';
  const needs = visual === 'needs';
  const fg = needs ? NEEDS_COLOR : acting ? '#fff' : '#7C3AED';
  const border = needs ? NEEDS_COLOR : BOT_COLOR;
  return (
    <span
      className="f5-agent-chip"
      title={`${agent.name}: ${agentStateLabel(state, position)}${state.owner === 'bot' && state.reason === 'esteira' ? ' · o avatar é a prioridade de atendimento neste lead' : ''}`}
      style={{
        display: 'inline-flex', alignItems: 'center', gap: 4, padding: '1px 7px 1px 2px', borderRadius: 999, fontSize: '0.64rem', fontWeight: 800,
        background: acting ? BOT_COLOR : needs ? 'rgba(217, 119, 6, 0.10)' : 'transparent', color: fg,
        border: acting ? `1px solid ${BOT_COLOR}` : `1px dashed ${border}`, whiteSpace: 'nowrap', flexShrink: 0,
        animation: acting ? 'f5AgentPulse 1.8s ease-in-out infinite' : undefined,
      }}
    >
      {agent.avatarUrl
        ? <img src={agent.avatarUrl} alt="" style={{ width: 16, height: 16, borderRadius: '50%', objectFit: 'cover' }} />
        : <span style={{ width: 16, height: 16, borderRadius: '50%', background: acting ? 'rgba(255,255,255,0.25)' : 'rgba(139,92,246,0.15)', display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}><Bot size={10} /></span>}
      {acting ? agentStepLabel(state) : state.followup_since ? 'Em follow-up' : agentVisualLabel(visual)}
    </span>
  );
};

/** Linha do card na caixa de entrada: so aparece quando ha interacao agora (digitando, follow-up, conversando) ou quando pede humano. */
export const AgentInboxLine: React.FC<{ leadId: string; funnelId?: string; lastAgentAt?: string | null }> = ({ leadId, funnelId, lastAgentAt }) => {
  const { state, agent, position, allowed } = useLeadAgent(leadId, funnelId);
  if (!state || !agent || !allowed) return null;
  const visual = agentVisualOf(state, lastAgentAt);
  if (visual !== 'acting' && visual !== 'needs' && !state.followup_since) return null;
  const needs = visual === 'needs';
  const followUp = Boolean(state.followup_since) || (state.reason || '').includes('followup');
  const text = needs ? 'Aguardando atendimento humano'
    : state.state === 'replying' ? `${agent.name} esta digitando`
    : followUp ? `${agent.name} esta realizando o follow-up`
    : state.state === 'acionado' ? `${agent.name} foi acionado e vai responder`
    : state.state === 'queued' ? (position ? `Na fila do avatar (${position}o)` : 'Na fila do avatar')
    : `${agent.name} esta conversando com o lead`;
  const color = needs ? NEEDS_COLOR : '#7C3AED';
  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: '0.64rem', fontWeight: 800, color, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
      <span style={{ width: 6, height: 6, borderRadius: '50%', background: color, flexShrink: 0, animation: needs ? undefined : 'f5AgentPulse 1.8s ease-in-out infinite' }} />
      {text}
    </span>
  );
};

type Face = { name: string; avatarUrl?: string | null };
const faceStyle = (size: number, extra: React.CSSProperties): React.CSSProperties => ({
  width: size, height: size, borderRadius: '50%', border: '1.5px solid var(--adm-bg-card)', display: 'flex', alignItems: 'center', justifyContent: 'center',
  fontSize: '0.54rem', fontWeight: 800, overflow: 'hidden', boxSizing: 'border-box', ...extra,
});

/**
 * Fotos no canto do card da caixa de entrada.
 * - lead do agente (ativo): agente + suporte do agente (SDR) + closer, se houver (ate 3 fotos).
 * - lead da equipe com o agente em standby: a foto da equipe de sempre + um circulo cinza do agente.
 */
export const AgentInboxFaces: React.FC<{ leadId: string; funnelId?: string; sdr?: Face | null; closer?: Face | null; children?: React.ReactNode }> = ({ leadId, funnelId, sdr, closer, children }) => {
  const { state, agent } = useLeadAgent(leadId, funnelId);
  const size = 20;
  if (!state || !agent) return <>{children}</>;
  if (isAgentLead(state)) {
    const faces: Array<{ key: string; title: string; face: Face | null | undefined; isBot?: boolean }> = [
      { key: 'bot', title: `Avatar: ${agent.name}`, face: { name: agent.name, avatarUrl: agent.avatarUrl }, isBot: true },
      { key: 'sdr', title: sdr ? `Suporte do avatar (SDR): ${sdr.name}` : '', face: sdr },
      { key: 'closer', title: closer ? `Closer: ${closer.name}` : '', face: closer },
    ].filter(f => f.face);
    return (
      <div title={faces.map(f => f.title).join(' | ')} style={{ position: 'relative', width: size + (faces.length - 1) * 13, height: size }}>
        {faces.map((f, i) => (
          <div key={f.key} style={faceStyle(size, { position: 'absolute', left: i * 13, top: 0, zIndex: 5 - i,
            background: f.isBot ? BOT_COLOR : 'rgba(var(--brand-rgb, 20, 169, 215),0.2)', color: f.isBot ? '#fff' : 'var(--adm-accent)', borderColor: f.isBot ? BOT_COLOR : 'var(--adm-bg-card)' })}>
            {f.face?.avatarUrl ? <img src={f.face.avatarUrl} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
              : f.isBot ? <Bot size={12} /> : (f.face?.name || '?').charAt(0).toUpperCase()}
          </div>
        ))}
      </div>
    );
  }
  if (state.state === 'human') return <>{children}</>;
  const mute = state.state === 'needs_human' ? NEEDS_COLOR : '#94A3B8';
  return (
    <div style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
      {children}
      <div title={`${agent.name}: ${state.state === 'needs_human' ? 'aguardando atendimento humano' : 'em standby, observando a equipe'}`}
        style={faceStyle(size - 2, { background: 'rgba(148,163,184,0.18)', color: mute, border: `1px solid ${mute}` })}>
        {agent.avatarUrl ? <img src={agent.avatarUrl} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover', filter: 'grayscale(1)', opacity: 0.7 }} /> : <Bot size={11} />}
      </div>
    </div>
  );
};

/** Faixa logo acima da caixa de mensagem: foto do agente, estado (Ativo / Atuando / Precisa de humano) e parar ou reativar. */
export const AgentComposerStrip: React.FC<{ leadId: string; funnelId?: string; readOnly?: boolean; lastAgentAt?: string | null }> = ({ leadId, funnelId, readOnly: readOnlyProp, lastAgentAt }) => {
  const { state, agent, position, allowed, rid, clientId, onReply } = useLeadAgent(leadId, funnelId);
  const { busy, run } = useAgentAction();
  const canPause = useCanPauseAgent(funnelId);
  const canIntervene = useCanInterveneAgent(funnelId, rid);
  const readOnly = readOnlyProp || !canIntervene;
  const canManage = useCanManageAgent();
  if (!agent || !allowed) return null;
  const visual = agentVisualOf(state, lastAgentAt);
  const active = state?.owner === 'bot';
  const color = visual === 'acting' ? BOT_COLOR : visual === 'waiting' ? BOT_COLOR : visual === 'needs' ? NEEDS_COLOR : MUTED;
  const title = visual === 'acting' ? `${agent.name} · ${agentStepLabel(state)}` : state?.followup_since ? `${agent.name} · em follow-up` : visual === 'waiting' ? `${agent.name} · aguardando o cliente (responsável pelo lead)` : visual === 'needs' ? `${agent.name} · aguardando atendimento humano (pediu o SDR)` : state?.state === 'standby' ? `${agent.name} está em Standby` : `${agent.name} ${state?.reason === 'mensagem' ? 'pausado' : 'desativado'}`;
  const sub = !canIntervene && state ? 'Atendimento do Avatar de IA: somente visualização'
    : visual === 'acting' ? `${agentStateLabel(state, position)} · se você responder, ${onReply}`
    : visual === 'waiting' ? (state?.reason === 'esteira' ? 'O avatar é a prioridade de atendimento neste lead · assuma se precisar' : `Fica de prontidão · se você responder, ${onReply}`)
      : visual === 'needs' ? 'Este cliente precisa de atendimento humano'
        : state?.state === 'standby' ? (state.reason === 'agente_ocioso' ? 'Avatar parado: responde na hora quando o cliente escrever' : state.reason === 'standby_aguardando' ? 'Os prazos voltam a contar na próxima ação da equipe no lead' : state.reason === 'tarefa_agendada' ? 'Há uma tarefa agendada para o avatar; só sai do Standby cancelando a tarefa' : 'Se as regras do funil não forem cumpridas, assume o lead')
          : state ? 'Não responde esta conversa' : 'Não está nesta conversa';
  return (
    <div className="f5-agent-strip" style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '3px 8px', borderRadius: 10, border: visual === 'acting' ? `1px solid ${color}` : `1px dashed ${color}`, background: visual === 'acting' ? BOT_TINT : visual === 'needs' ? 'rgba(217,119,6,0.08)' : 'transparent' }}>
      <span style={{ position: 'relative', display: 'inline-flex', flexShrink: 0 }}>
        {agent.avatarUrl
          ? <img src={agent.avatarUrl} alt="" style={{ width: 24, height: 24, borderRadius: '50%', objectFit: 'cover', border: `2px solid ${color}`, opacity: active || visual === 'needs' ? 1 : 0.55 }} />
          : <span style={{ width: 24, height: 24, borderRadius: '50%', background: BOT_TINT, border: `2px solid ${color}`, display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}><Bot size={13} color={color} /></span>}
        <span style={{ position: 'absolute', right: -1, bottom: -1, width: 8, height: 8, borderRadius: '50%', background: color, border: '2px solid var(--adm-bg-input, #fff)', animation: visual === 'acting' ? 'f5AgentPulse 1.6s ease-in-out infinite' : undefined }} />
      </span>
      <span className="f5-agent-text" style={{ flex: 1, minWidth: 0, lineHeight: 1.25, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={`${title} · ${sub}`}>
        <span style={{ fontSize: '0.76rem', fontWeight: 800, color }}>{agent.name}<span className="f5-agent-more">{title.slice(agent.name.length)}</span></span>
        <span className="f5-agent-more f5-agent-sub" style={{ fontSize: '0.7rem', fontWeight: 600, color: 'var(--adm-text-muted)' }}> · {sub}</span>
      </span>
      {/* Em Standby ele não está atendendo de fato: a gestão ativa na hora, sem precisar pausar antes */}
      {!readOnly && !clientId && canManage && state?.state === 'standby' && state.reason !== 'agente_ocioso' && <span className="f5-agent-more f5-agent-action">
        <button type="button" disabled={busy} style={{ ...smallBtn(BOT_COLOR), background: BOT_COLOR, color: '#fff', minHeight: 26, padding: '2px 10px', fontSize: '0.72rem' }}
          onClick={async () => { if (await confirmSwitch(agent.name, true, 'lead')) await run(() => reactivateAgent(rid), activationDone('now', agent.name)); }}><Play size={12} /> Ativar</button>
      </span>}
      {!readOnly && (active || canManage || canPause) && <span className="f5-agent-more f5-agent-action">{(clientId && funnelId
        ? <button type="button" disabled={busy} style={{ ...smallBtn(active ? color : BOT_COLOR), minHeight: 26, padding: '2px 10px', fontSize: '0.72rem' }}
            onClick={async () => { if (await confirmSwitch(agent.name, !active, 'cliente')) await run(() => setClientAgent(rid, clientId, funnelId, !active), active ? `${agent.name} saiu do atendimento deste cliente.` : `${agent.name} passou a atender este cliente.`); }}>
            {active ? <><Pause size={12} /> Desativar</> : <><Play size={12} /> Ativar</>}
          </button>
        : active || (state?.state === 'standby' && canPause)
        ? (canPause ? <button type="button" disabled={busy} style={{ ...smallBtn(color), minHeight: 26, padding: '2px 10px', fontSize: '0.72rem' }} onClick={() => askAgentPause(rid)}><Pause size={12} /> Pausar</button> : null)
        : <button type="button" disabled={busy} style={{ ...smallBtn(BOT_COLOR), minHeight: 26, padding: '2px 10px', fontSize: '0.72rem' }} onClick={async () => { const mode = await askAgentActivation(`Ativar ${agent.name}?`, 'Como o avatar entra neste lead?', canPause); if (mode) await run(() => activateAs(mode, rid), activationDone(mode, agent.name)); }}><Play size={12} /> {state ? 'Reativar' : 'Ativar'}</button>)}</span>}
    </div>
  );
};

/** Campo "Agente" nos responsáveis da ficha (abaixo do SDR). Fica acinzentado quando um humano está no comando. */
export const AgentResponsibleField: React.FC<{ leadId: string; funnelId?: string; clientId?: string; readOnly?: boolean; rowStyle: React.CSSProperties; labelStyle: React.CSSProperties; valueStyle: React.CSSProperties }> =
  ({ leadId, funnelId, clientId, readOnly: readOnlyProp, rowStyle, labelStyle, valueStyle }) => {
    const { state, agent, funnelAgents, allowed: leadAllowed } = useLeadAgent(leadId, funnelId);
    // pós-venda: as etapas em que o avatar atua são conferidas pelo banco, no funil do cliente
    const allowed = clientId && funnelId ? true : leadAllowed;
    const clientMode = Boolean(clientId && funnelId);
    const participation = useAgentParticipation(leadId, !allowed);
    const canIntervene = useCanInterveneAgent(funnelId, leadId);
    const readOnly = readOnlyProp || !canIntervene;
    const { busy, run } = useAgentAction();
    const canPause = useCanPauseAgent(funnelId);
    const [pendingAgent, setPendingAgent] = useState('');
    const { agents } = useAgentSnapshot();
    const { scopedMasterId } = useAdminState();
    const canManage = useCanManageAgent();
    // Etapa sem agente: nada de botoes. So fica marcado que ele participou do atendimento deste lead.
    if (!allowed) {
      if (!participation && !state) return null;
      const who = (participation && agents.find(a => a.id === participation.agentId)?.name) || agent?.name || 'Avatar de IA';
      return (
        <div style={rowStyle}>
          <span style={labelStyle}>Avatar</span>
          <div style={{ ...valueStyle, display: 'flex', alignItems: 'center', gap: 8, minWidth: 0, color: MUTED }} title="O avatar não atua nesta etapa do funil; fica registrado que participou do atendimento.">
            <Bot size={13} color={BOT_COLOR} />
            <span style={{ fontSize: '0.78rem', fontWeight: 700 }}>{who} · participou do atendimento</span>
          </div>
        </div>
      );
    }
    if (!agent) return null;
    // agentes da mesma conta que ainda não atendem este funil: aparecem para a pessoa saber onde liberar
    // no pós-venda só aparecem os avatares deste funil
    const outside = clientMode ? [] : agents.filter(a => a.active && a.masterId === scopedMasterId && a.id !== agent.id && !funnelAgents.some(f => f.id === a.id));
    const choose = (id: string) => {
      const other = outside.find(a => a.id === id);
      if (other) { toast.info(`${other.name} ainda não atende este funil. Inclua o funil no cadastro do avatar, em Configurações, na área de Avatares.`); return; }
      setPendingAgent(id === agent.id ? '' : id);
    };
    const active = state?.owner === 'bot';
    const next = funnelAgents.find(a => a.id === pendingAgent);
    return (
      <>
        <div style={rowStyle}>
          <span style={{ ...labelStyle, display: 'inline-flex', alignItems: 'center', gap: 6, width: 'auto', minWidth: labelStyle.width }}>
            Avatar
            {!readOnly && !next && (active ? (clientMode || canPause) : canManage) && (
              <button type="button" disabled={busy} style={{ ...smallBtn(active ? MUTED : BOT_COLOR), padding: '1px 7px', fontSize: '0.64rem' }}
                onClick={async () => {
                  if (clientMode) {
                    if (await confirmSwitch(agent.name, !active, 'cliente')) await run(() => setClientAgent(leadId, clientId as string, funnelId as string, !active, active ? undefined : agent.id), active ? `${agent.name} saiu do atendimento deste cliente.` : `${agent.name} passou a atender este cliente.`);
                  } else if (active) askAgentPause(leadId);
                  else { const mode = await askAgentActivation(`Ativar ${agent.name}?`, 'Como o avatar entra neste lead?', canPause); if (mode) await run(() => activateAs(mode, leadId), activationDone(mode, agent.name)); }
                }}>
                {clientMode ? (active ? <><Pause size={10} /> Desativar</> : <><Play size={10} /> Ativar</>) : active ? <><Pause size={10} /> Pausar</> : <><Play size={10} /> Reativar</>}
              </button>
            )}
          </span>
          <div style={{ ...valueStyle, display: 'flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
            <span style={{ opacity: active ? 1 : 0.5, display: 'inline-flex' }}><AgentFace agent={agent} size={14} color={active ? BOT_COLOR : MUTED} /></span>
            {!readOnly && canManage ? (
              <Select value={pendingAgent || agent.id} onChange={e => choose(e.target.value)} aria-label="Avatar deste lead"
                style={{ flex: 1, minWidth: 0, background: 'transparent', border: 'none', fontSize: '0.78rem', fontWeight: 700, opacity: active ? 1 : 0.55 }}>
                {!clientMode && !funnelAgents.some(a => a.id === agent.id) && <option value={agent.id}>{agent.name}</option>}
                {funnelAgents.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}
                {outside.map(a => <option key={a.id} value={a.id}>{a.name} (não atende este funil)</option>)}
              </Select>
            ) : (
              <span style={{ flex: 1, minWidth: 0, fontWeight: 700, color: active ? BOT_COLOR : MUTED, opacity: active ? 1 : 0.7 }}>
                {agent.name}{active ? '' : clientMode ? ' (inativo neste cliente)' : ' (inativo neste lead)'}
              </span>
            )}
          </div>
        </div>
        {next && (
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '6px 10px', flexWrap: 'wrap' }}>
            <span style={{ flex: 1, fontSize: '0.7rem', color: NEEDS_COLOR, fontWeight: 700 }}>
              Trocar para {next.name}? O histórico foi construído com {agent.name} e o cliente pode estranhar.
            </span>
            <button type="button" disabled={busy} style={smallBtn(BOT_COLOR)} onClick={() => run(async () => { await (clientMode ? setClientAgent(leadId, clientId as string, funnelId as string, true, next.id) : reactivateAgent(leadId, next.id)); setPendingAgent(''); }, `${next.name} assumiu ${clientMode ? 'este cliente' : 'este lead'}.`)}>Trocar</button>
            <button type="button" style={smallBtn(MUTED)} onClick={() => setPendingAgent('')}>Cancelar</button>
          </div>
        )}
      </>
    );
  };

/** Ao concluir a tarefa que o agente criou, pergunta quem continua. Aparece para os responsáveis da tarefa. */
export const AgentReturnPrompt: React.FC = () => {
  const { tasks, currentUser, leads } = useAdminState();
  const { agents, states } = useAgentSnapshot();
  const { busy, run } = useAgentAction();
  const canManage = useCanManageAgent();
  const known = useRef(new Map<string, string>());
  const [ask, setAsk] = useState<{ leadId: string; agentId: string } | null>(null);
  const owners = useRef(new Map<string, string>());

  // Aviso para quem assumiu o lead sem clicar em "Parar" (respondeu, anotou, moveu etapa...)
  useEffect(() => {
    states.forEach(s => {
      const before = owners.current.get(s.lead_id);
      owners.current.set(s.lead_id, s.owner);
      if (before !== 'bot' || s.owner !== 'human' || s.taken_by !== currentUser?.id || !['mensagem', 'trabalho'].includes(s.reason || '')) return;
      const name = agents.find(a => a.id === s.agent_id)?.name || 'o avatar';
      const lead = (leads as any[]).find(l => l.id === s.lead_id)?.name || 'este lead';
      toast.info(`Você assumiu ${lead}; ${name} parou.`, {
        duration: 8000,
        action: !canManage ? undefined : { label: 'Devolver', onClick: () => { reactivateAgent(s.lead_id).then(() => toast.success(`${name} voltou a atender.`)).catch((e: any) => toast.error(e.message)); } },
      });
    });
  }, [states, agents, leads, currentUser?.id, canManage]);

  useEffect(() => {
    for (const t of tasks as any[]) {
      const handoff = t.customProperties?.agentHandoff;
      if (!handoff || !t.leadId) continue;
      const before = known.current.get(t.id);
      known.current.set(t.id, t.status);
      if (before && before !== 'completed' && t.status === 'completed' && (t.assignedToIds || []).includes(currentUser?.id)) {
        setAsk({ leadId: t.leadId, agentId: handoff.agentId });
      }
    }
  }, [tasks, currentUser?.id]);

  if (!ask || !canManage) return null;
  const agent = agents.find(a => a.id === ask.agentId);
  if (!agent || states.get(ask.leadId)?.owner === 'bot') return null;
  const name = (leads as any[]).find(l => l.id === ask.leadId)?.name || 'este cliente';
  return (
    <div style={{ position: 'fixed', inset: 0, zIndex: 1100, background: 'rgba(0,0,0,0.5)', display: 'grid', placeItems: 'center', padding: 16 }}>
      <div style={{ width: 'min(440px, 100%)', background: 'var(--adm-bg-card, #fff)', border: '1px solid var(--adm-border)', borderRadius: 14, padding: 18, display: 'flex', flexDirection: 'column', gap: 12 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 800, color: 'var(--adm-text-title)' }}>
          <Bot size={18} color={BOT_COLOR} /> <span style={{ flex: 1 }}>Tarefa concluída</span>
          <button type="button" onClick={() => setAsk(null)} style={{ background: 'transparent', border: 'none', cursor: 'pointer', color: MUTED }}><X size={16} /></button>
        </div>
        <p style={{ margin: 0, fontSize: '0.84rem', color: 'var(--adm-text-title)' }}>Quem continua o atendimento de {name}?</p>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
          <button type="button" style={{ ...smallBtn(MUTED), padding: '8px 14px', fontSize: '0.76rem' }} onClick={() => setAsk(null)}><UserCheck size={13} /> Continuar comigo</button>
          <button type="button" disabled={busy} style={{ ...smallBtn(BOT_COLOR), padding: '8px 14px', fontSize: '0.76rem', background: BOT_COLOR, color: '#fff' }}
            onClick={() => run(async () => { await reactivateAgent(ask.leadId); setAsk(null); }, `${agent.name} voltou a atender ${name}.`)}>
            <Bot size={13} /> Devolver para {agent.name}
          </button>
        </div>
      </div>
    </div>
  );
};

export type AgentFilterValue = 'all' | 'bot' | 'help';

/** Filtro do funil: todos, só com o agente, ou os que pedem ajuda. Só aparece em funil com agente. */
export const AgentFunnelFilter: React.FC<{ funnelId?: string; value: AgentFilterValue; onChange: (v: AgentFilterValue) => void }> = ({ funnelId, value, onChange }) => {
  const { agents } = useAgentSnapshot();
  const has = agents.some(a => a.active && a.funnelIds.includes(funnelId || ''));
  if (!has && value === 'all') return null;
  return (
    <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
      <Bot size={14} color={value === 'all' ? MUTED : BOT_COLOR} />
      <Select value={value} aria-label="Filtro de avatar" onChange={e => onChange(e.target.value as AgentFilterValue)}
        style={{ height: 32, padding: '0 10px', borderRadius: 8, border: `1px solid ${value === 'all' ? 'var(--adm-border)' : BOT_COLOR}`, background: 'var(--adm-bg-card)', color: 'var(--adm-text-title)', fontSize: '0.74rem', fontWeight: 700 }}>
        <option value="all">Todos os leads</option>
        <option value="bot">Atendidos pelo avatar</option>
        <option value="help">Precisam de humano</option>
      </Select>
    </div>
  );
};

/** Ativar (gera webhook), deixar em Standby (Master/Gerência, sem webhook) ou parar o agente nos leads selecionados do funil. */
/** Ativar o avatar em vários leads de uma vez entra na fila dele: acima disso a opção some. */
export const BULK_ACTIVATE_MAX = 10;
export const AgentBulkActions: React.FC<{ leadIds: string[]; funnelId?: string; onDone?: () => void; buttonStyle?: React.CSSProperties; compact?: boolean }> = ({ leadIds, funnelId, onDone, buttonStyle, compact }) => {
  const { agents } = useAgentSnapshot();
  const [busy, setBusy] = useState(false);
  const canManage = useCanManageAgent();
  const canIntervene = useCanInterveneAgent(funnelId);
  const canPause = useCanPauseAgent(funnelId);
  if (!(canManage || canPause) || !canIntervene || !agents.some(a => a.active && a.funnelIds.includes(funnelId || ''))) return null;
  const apply = async (fn: (id: string) => Promise<void>, verb: string) => {
    setBusy(true);
    let ok = 0;
    let fail = 0;
    for (const id of leadIds) { try { await fn(id); ok++; } catch { fail++; } }
    setBusy(false);
    if (ok) toast.success(`Avatar ${verb} em ${ok} lead(s).`);
    if (fail) toast.error(`${fail} lead(s) não puderam ser alterados.`);
    onDone?.();
  };
  const style = (color: string): React.CSSProperties => ({ ...smallBtn(color), padding: '6px 12px', fontSize: '0.76rem', ...buttonStyle, opacity: busy || !leadIds.length ? 0.45 : 1 });
  return (
    <>
      {leadIds.length > BULK_ACTIVATE_MAX
        ? <span style={{ fontSize: '0.72rem', fontWeight: 700, color: MUTED }} title="Ativar muitos leads de uma vez sobrecarrega a fila do avatar">Ativar avatar: selecione até {BULK_ACTIVATE_MAX} leads</span>
        : <button type="button" disabled={busy || !leadIds.length} style={style(BOT_COLOR)} title="Ativar avatar" aria-label="Ativar avatar" onClick={async () => { const mode = await askAgentActivation(`Ativar o avatar em ${leadIds.length} lead(s)?`, 'Como o avatar entra nesses leads?', canPause); if (mode) await apply(id => activateAs(mode, id), mode === 'now' ? 'ativado' : 'em Standby'); }}><Play size={12} />{!compact && ' Ativar avatar'}</button>}
      {canPause && (
        <button type="button" disabled={busy || !leadIds.length} style={style(BOT_COLOR)} title="Avatar em Standby" aria-label="Avatar em Standby"
          onClick={() => { if (window.confirm(`Tem certeza que deseja colocar o avatar em Standby em ${leadIds.length} lead(s)? Ele acompanha as conversas e assume se a equipe demorar.`)) apply(id => standbyAgent(id), 'em Standby'); }}>
          <Eye size={12} />{!compact && ' Standby'}
        </button>
      )}
      {canPause && <button type="button" disabled={busy || !leadIds.length} style={style(MUTED)} title="Desativar avatar" aria-label="Desativar avatar" onClick={async () => { if (await confirmAgent(`Desativar o avatar em ${leadIds.length} lead(s)?`, 'O avatar deixa de atender esses leads. Tarefas dele agendadas nesses leads serão canceladas.', 'Desativar')) await apply(id => stopAgent(id, true), 'desativado'); }}><Pause size={12} />{!compact && ' Desativar avatar'}</button>}
    </>
  );
};

/* ───── Formulário em etapas: lead ainda preenchendo (travado) ou que abandonou ───── */
const FORM_STALE_MS = 3 * 60 * 1000;
type FormLeadLike = { formStatus?: string; formHeartbeatAt?: string };
/** 'live' = preenchendo agora (travado para o time); 'stale' = parou de responder (liberado, mas avisa); null = normal. */
export const formFillingOf = (l: FormLeadLike, now = Date.now()): 'live' | 'stale' | null => {
  if (l.formStatus !== 'filling') return null;
  const last = l.formHeartbeatAt ? new Date(l.formHeartbeatAt).getTime() : 0;
  return now - last > FORM_STALE_MS ? 'stale' : 'live';
};
export const FormFillingLine: React.FC<{ lead: FormLeadLike }> = ({ lead }) => {
  const [now, setNow] = React.useState(() => Date.now());
  const filling = lead.formStatus === 'filling';
  React.useEffect(() => {
    if (!filling) return;
    const t = window.setInterval(() => setNow(Date.now()), 20000);
    return () => window.clearInterval(t);
  }, [filling]);
  const st = formFillingOf(lead, now);
  if (!st) return null;
  const live = st === 'live';
  return (
    <span title={live ? 'O lead ainda está preenchendo o formulário do site. Fica liberado quando terminar.' : 'O lead parou de preencher o formulário, mas os dados da primeira etapa já estão aqui.'}
      style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: '0.64rem', fontWeight: 800, color: live ? '#7C3AED' : '#94A3B8', minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
      <span style={{ width: 6, height: 6, borderRadius: '50%', background: live ? '#7C3AED' : '#94A3B8', flexShrink: 0, animation: live ? 'f5AgentPulse 1.8s ease-in-out infinite' : undefined }} />
      <span style={{ animation: live ? 'f5AgentPulse 1.8s ease-in-out infinite' : undefined }}>{live ? 'Preenchendo formulário' : 'Abandonou o formulário'}</span>
    </span>
  );
};
