/** Pedido de pausa do avatar (quem escuta é o AgentPausePrompt). `passedTo`: o lead acabou de ser passado a essa pessoa. */
export const AGENT_PAUSE_EVENT = 'f5:agent-pause';
export interface AgentPauseRequest { leadId: string; passedTo?: string }
export const askAgentPause = (leadId: string, passedTo?: string) => window.dispatchEvent(new CustomEvent<AgentPauseRequest>(AGENT_PAUSE_EVENT, { detail: { leadId, passedTo } }));
