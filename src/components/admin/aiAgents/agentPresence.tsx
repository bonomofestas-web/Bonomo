// Foto e situação do agente (ativo no F5 e conectado à ferramenta externa). Usado em Equipe e em Configurações.
import React from 'react';
import { BrainCircuit } from 'lucide-react';
import type { AiAgent } from '../../../services/agentService';
import { BOT_COLOR, BOT_TINT } from './AgentStatus';

/** Conectado = webhook ligado e a última entrega (ou teste) foi aceita pela ferramenta do agente. */
export function agentConnection(a: AiAgent): { connected: boolean; label: string; detail: string; color: string } {
  const hook = a.webhook;
  const off = (label: string, detail: string, color = '#94A3B8') => ({ connected: false, label, detail, color });
  if (!hook) return off('Sem conexão', 'Webhook não cadastrado.');
  if (!hook.enabled) return off('Webhook pausado', hook.last_error || 'Reative o webhook.', '#F59E0B');
  if (!hook.last_delivery_at) return off('Não testado', 'Use "Testar conexão".');
  if (hook.consecutive_failures > 0 || hook.last_error || (hook.last_status || 0) >= 300 || !hook.last_status) {
    return off('Sem resposta', hook.last_error || 'A última entrega falhou.', '#EF4444');
  }
  return { connected: true, label: 'Conectado', detail: `Último contato: ${new Date(hook.last_delivery_at).toLocaleString('pt-BR')}`, color: '#10B981' };
}

export const AgentAvatar: React.FC<{ agent: AiAgent; size: number }> = ({ agent, size }) => (
  <span style={{ position: 'relative', width: size, height: size, flexShrink: 0, display: 'inline-block' }}>
    {agent.avatar_url
      ? <img src={agent.avatar_url} alt="" style={{ width: size, height: size, borderRadius: 999, objectFit: 'cover', border: `2px solid ${BOT_COLOR}`, boxSizing: 'border-box' }} />
      : <span style={{ width: size, height: size, borderRadius: 999, display: 'grid', placeItems: 'center', background: BOT_TINT, color: BOT_COLOR }}><BrainCircuit size={size / 2} /></span>}
    {agent.active && agentConnection(agent).connected && <span style={{ position: 'absolute', right: 0, bottom: 0, width: size / 4, height: size / 4, borderRadius: 999, background: '#10B981', border: '2px solid var(--adm-bg-card)' }} />}
  </span>
);

const Dot: React.FC<{ color: string; text: string; title?: string }> = ({ color, text, title }) => (
  <span title={title} style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: '0.66rem', fontWeight: 700, color }}>
    <span style={{ width: 6, height: 6, borderRadius: 999, background: color }} /> {text}
  </span>
);

export const AgentStatusDots: React.FC<{ agent: AiAgent }> = ({ agent }) => {
  const connection = agentConnection(agent);
  return (
    <span style={{ display: 'inline-flex', gap: 10, flexWrap: 'wrap' }}>
      <Dot color={agent.active ? '#10B981' : '#94A3B8'} text={agent.active ? 'Ativo' : 'Desativado'} />
      <Dot color={connection.color} text={connection.label} title={connection.detail} />
    </span>
  );
};
