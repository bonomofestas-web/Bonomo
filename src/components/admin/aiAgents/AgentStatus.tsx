import React, { useEffect, useRef, useState } from 'react';
import { Bot, Pause, Play, UserCheck, X } from 'lucide-react';
import { toast } from 'sonner';
import { Select } from '../../ui';
import { useAdminState } from '../../../context/AdminStateContext';
import { queuePosition, reactivateAgent, stopAgent, useAgentSnapshot, type AgentInfo, type AgentLeadState } from './agentStore';

/** Cor própria do bot, usada em card, chat e ficha. */
export const BOT_COLOR = '#8B5CF6';
export const BOT_TINT = 'rgba(139, 92, 246, 0.09)';
const NEEDS_COLOR = '#D97706';
const MUTED = 'var(--adm-text-muted, #64748B)';

export const agentStateLabel = (s?: AgentLeadState | null, position = 0) => {
  if (!s) return '';
  if (s.owner === 'human') return s.state === 'needs_human' ? 'Precisa de humano' : 'Com humano';
  return s.state === 'replying' ? 'Respondendo agora' : s.state === 'queued' ? (position ? `Na fila (${position}º)` : 'Na fila') : 'Aguardando cliente';
};

function useLeadAgent(leadId?: string, funnelId?: string) {
  const { states, agents } = useAgentSnapshot();
  const state = leadId ? states.get(leadId) : undefined;
  const funnelAgents = agents.filter(a => a.active && a.funnelIds.includes(funnelId || ''));
  const agent: AgentInfo | undefined = state ? agents.find(a => a.id === state.agent_id) : funnelAgents[0];
  return { state, agent, funnelAgents, position: queuePosition(states, state) };
}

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

/** Faixa no topo do card do funil: deixa claro quando é o bot que está trabalhando. */
export const AgentCardBanner: React.FC<{ leadId: string; funnelId?: string; readOnly?: boolean }> = ({ leadId, funnelId, readOnly }) => {
  const { state, agent, position } = useLeadAgent(leadId, funnelId);
  const { busy, run } = useAgentAction();
  if (!state || !agent) return null;
  const active = state.owner === 'bot';
  const needs = state.state === 'needs_human';
  const color = active ? BOT_COLOR : needs ? NEEDS_COLOR : MUTED;
  return (
    <div onClick={e => e.stopPropagation()} style={{
      display: 'flex', alignItems: 'center', gap: 6, padding: '5px 8px', borderRadius: 8, cursor: 'default',
      background: active ? BOT_COLOR : 'transparent', border: active ? 'none' : `1px dashed ${color}`,
    }}>
      <AgentFace agent={agent} size={13} color={active ? '#fff' : color} />
      <div style={{ minWidth: 0, flex: 1, lineHeight: 1.25 }}>
        <div style={{ fontSize: '0.68rem', fontWeight: 800, color: active ? '#fff' : color, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          {active ? `Bot em operação · ${agent.name}` : needs ? `Precisa de humano · ${agent.name}` : `Agente parado · ${agent.name}`}
        </div>
        {active && <div style={{ fontSize: '0.62rem', fontWeight: 600, color: 'rgba(255,255,255,0.85)' }}>{agentStateLabel(state, position)}</div>}
      </div>
      {!readOnly && (
        <button type="button" disabled={busy} style={smallBtn(active ? '#fff' : BOT_COLOR)}
          onClick={() => (active
            ? run(() => stopAgent(leadId), `Você assumiu este lead; ${agent.name} parou.`)
            : run(() => reactivateAgent(leadId), `${agent.name} voltou a atender este lead.`))}>
          {active ? <><Pause size={10} /> Parar</> : <><Play size={10} /> Reativar</>}
        </button>
      )}
    </div>
  );
};

/** Marca compacta na lista de conversas. */
export const AgentChip: React.FC<{ leadId: string; funnelId?: string }> = ({ leadId, funnelId }) => {
  const { state, agent, position } = useLeadAgent(leadId, funnelId);
  if (!state || !agent) return null;
  const active = state.owner === 'bot';
  const needs = state.state === 'needs_human';
  if (!active && !needs) return null;
  const color = active ? BOT_COLOR : NEEDS_COLOR;
  return (
    <span title={`${agent.name}: ${agentStateLabel(state, position)}`} style={{ display: 'inline-flex', alignItems: 'center', gap: 3, padding: '1px 6px', borderRadius: 6, fontSize: '0.6rem', fontWeight: 800, color, border: `1px solid ${color}`, background: active ? BOT_TINT : 'transparent', whiteSpace: 'nowrap' }}>
      <Bot size={10} /> {active ? agent.name : 'Precisa de você'}
    </span>
  );
};

/** Faixa logo acima da caixa de mensagem: parar ou reativar o agente nesta conversa. */
export const AgentComposerStrip: React.FC<{ leadId: string; funnelId?: string; readOnly?: boolean }> = ({ leadId, funnelId, readOnly }) => {
  const { state, agent, position } = useLeadAgent(leadId, funnelId);
  const { busy, run } = useAgentAction();
  if (!agent) return null;
  const active = state?.owner === 'bot';
  const needs = state?.state === 'needs_human';
  const color = active ? BOT_COLOR : needs ? NEEDS_COLOR : MUTED;
  const text = active
    ? `${agent.name} está atendendo · ${agentStateLabel(state, position)}. Se você responder, o agente para.`
    : needs ? `${agent.name} precisa de você neste cliente.`
      : state ? `Agente parado · ${agent.name} não responde esta conversa.` : `${agent.name} não está nesta conversa.`;
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '6px 10px', borderRadius: 9, border: `1px solid ${color}`, background: active ? BOT_TINT : 'transparent' }}>
      <AgentFace agent={agent} size={14} color={color} />
      <span style={{ flex: 1, minWidth: 0, fontSize: '0.72rem', fontWeight: 700, color }}>{text}</span>
      {!readOnly && (active
        ? <button type="button" disabled={busy} style={smallBtn(color)} onClick={() => run(() => stopAgent(leadId), `Você assumiu este lead; ${agent.name} parou.`)}><Pause size={11} /> Parar agente</button>
        : <button type="button" disabled={busy} style={smallBtn(BOT_COLOR)} onClick={() => run(() => reactivateAgent(leadId), `${agent.name} voltou a atender este lead.`)}><Play size={11} /> {state ? 'Reativar agente' : 'Ativar agente'}</button>)}
    </div>
  );
};

/** Campo "Agente" nos responsáveis da ficha (abaixo do SDR). Fica acinzentado quando um humano está no comando. */
export const AgentResponsibleField: React.FC<{ leadId: string; funnelId?: string; readOnly?: boolean; rowStyle: React.CSSProperties; labelStyle: React.CSSProperties; valueStyle: React.CSSProperties }> =
  ({ leadId, funnelId, readOnly, rowStyle, labelStyle, valueStyle }) => {
    const { state, agent, funnelAgents } = useLeadAgent(leadId, funnelId);
    const { busy, run } = useAgentAction();
    const [pendingAgent, setPendingAgent] = useState('');
    const { agents } = useAgentSnapshot();
    const { scopedMasterId } = useAdminState();
    if (!agent) return null;
    // agentes da mesma conta que ainda não atendem este funil: aparecem para a pessoa saber onde liberar
    const outside = agents.filter(a => a.active && a.masterId === scopedMasterId && a.id !== agent.id && !funnelAgents.some(f => f.id === a.id));
    const choose = (id: string) => {
      const other = outside.find(a => a.id === id);
      if (other) { toast.info(`${other.name} ainda não atende este funil. Inclua o funil no cadastro do agente, em Configurações, na área de Agentes.`); return; }
      setPendingAgent(id === agent.id ? '' : id);
    };
    const active = state?.owner === 'bot';
    const next = funnelAgents.find(a => a.id === pendingAgent);
    return (
      <>
        <div style={rowStyle}>
          <span style={labelStyle}>Agente</span>
          <div style={{ ...valueStyle, display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
            <span style={{ opacity: active ? 1 : 0.5, display: 'inline-flex' }}><AgentFace agent={agent} size={14} color={active ? BOT_COLOR : MUTED} /></span>
            {!readOnly ? (
              <Select value={pendingAgent || agent.id} onChange={e => choose(e.target.value)} aria-label="Agente deste lead"
                style={{ flex: 1, minWidth: 0, background: 'transparent', border: 'none', fontSize: '0.78rem', fontWeight: 700, opacity: active ? 1 : 0.55 }}>
                {!funnelAgents.some(a => a.id === agent.id) && <option value={agent.id}>{agent.name}</option>}
                {funnelAgents.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}
                {outside.map(a => <option key={a.id} value={a.id}>{a.name} (não atende este funil)</option>)}
              </Select>
            ) : (
              <span style={{ flex: 1, minWidth: 0, fontWeight: 700, color: active ? BOT_COLOR : MUTED, opacity: active ? 1 : 0.7 }}>
                {agent.name}{active ? '' : ' (inativo neste lead)'}
              </span>
            )}
            {!readOnly && !next && (
              <button type="button" disabled={busy} style={smallBtn(active ? MUTED : BOT_COLOR)}
                onClick={() => (active
                  ? run(() => stopAgent(leadId), `Você assumiu este lead; ${agent.name} parou.`)
                  : run(() => reactivateAgent(leadId), `${agent.name} voltou a atender este lead.`))}>
                {active ? <><Pause size={10} /> Parar</> : <><Play size={10} /> Reativar</>}
              </button>
            )}
          </div>
        </div>
        {next && (
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '6px 10px', flexWrap: 'wrap' }}>
            <span style={{ flex: 1, fontSize: '0.7rem', color: NEEDS_COLOR, fontWeight: 700 }}>
              Trocar para {next.name}? O histórico foi construído com {agent.name} e o cliente pode estranhar.
            </span>
            <button type="button" disabled={busy} style={smallBtn(BOT_COLOR)} onClick={() => run(async () => { await reactivateAgent(leadId, next.id); setPendingAgent(''); }, `${next.name} assumiu este lead.`)}>Trocar</button>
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
  const known = useRef(new Map<string, string>());
  const [ask, setAsk] = useState<{ leadId: string; agentId: string } | null>(null);
  const owners = useRef(new Map<string, string>());

  // Aviso para quem assumiu o lead sem clicar em "Parar" (respondeu, anotou, moveu etapa...)
  useEffect(() => {
    states.forEach(s => {
      const before = owners.current.get(s.lead_id);
      owners.current.set(s.lead_id, s.owner);
      if (before !== 'bot' || s.owner !== 'human' || s.taken_by !== currentUser?.id || !['mensagem', 'trabalho'].includes(s.reason || '')) return;
      const name = agents.find(a => a.id === s.agent_id)?.name || 'o agente';
      const lead = (leads as any[]).find(l => l.id === s.lead_id)?.name || 'este lead';
      toast.info(`Você assumiu ${lead}; ${name} parou.`, {
        duration: 8000,
        action: { label: 'Devolver', onClick: () => { reactivateAgent(s.lead_id).then(() => toast.success(`${name} voltou a atender.`)).catch((e: any) => toast.error(e.message)); } },
      });
    });
  }, [states, agents, leads, currentUser?.id]);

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

  if (!ask) return null;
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
      <Select value={value} aria-label="Filtro de agente" onChange={e => onChange(e.target.value as AgentFilterValue)}
        style={{ height: 32, padding: '0 10px', borderRadius: 8, border: `1px solid ${value === 'all' ? 'var(--adm-border)' : BOT_COLOR}`, background: 'var(--adm-bg-card)', color: 'var(--adm-text-title)', fontSize: '0.74rem', fontWeight: 700 }}>
        <option value="all">Todos os leads</option>
        <option value="bot">Atendidos pelo agente</option>
        <option value="help">Precisam de humano</option>
      </Select>
    </div>
  );
};

/** Parar ou reativar o agente nos leads selecionados do funil. */
export const AgentBulkActions: React.FC<{ leadIds: string[]; funnelId?: string; onDone?: () => void; buttonStyle?: React.CSSProperties; compact?: boolean }> = ({ leadIds, funnelId, onDone, buttonStyle, compact }) => {
  const { agents } = useAgentSnapshot();
  const [busy, setBusy] = useState(false);
  if (!agents.some(a => a.active && a.funnelIds.includes(funnelId || ''))) return null;
  const apply = async (fn: (id: string) => Promise<void>, verb: string) => {
    setBusy(true);
    let ok = 0;
    let fail = 0;
    for (const id of leadIds) { try { await fn(id); ok++; } catch { fail++; } }
    setBusy(false);
    if (ok) toast.success(`Agente ${verb} em ${ok} lead(s).`);
    if (fail) toast.error(`${fail} lead(s) não puderam ser alterados.`);
    onDone?.();
  };
  const style = (color: string): React.CSSProperties => ({ ...smallBtn(color), padding: '6px 12px', fontSize: '0.76rem', ...buttonStyle, opacity: busy || !leadIds.length ? 0.45 : 1 });
  return (
    <>
      <button type="button" disabled={busy || !leadIds.length} style={style(BOT_COLOR)} title="Reativar agente" aria-label="Reativar agente" onClick={() => apply(id => reactivateAgent(id), 'reativado')}><Play size={12} />{!compact && ' Reativar agente'}</button>
      <button type="button" disabled={busy || !leadIds.length} style={style(MUTED)} title="Parar agente" aria-label="Parar agente" onClick={() => apply(stopAgent, 'parado')}><Pause size={12} />{!compact && ' Parar agente'}</button>
    </>
  );
};
