/** Pedido de pausa do avatar (quem escuta é o AgentPausePrompt). `passedTo`: o lead acabou de ser passado a essa pessoa. */
export const AGENT_PAUSE_EVENT = 'f5:agent-pause';
export interface AgentPauseRequest { leadId: string; passedTo?: string }
export const askAgentPause = (leadId: string, passedTo?: string) => window.dispatchEvent(new CustomEvent<AgentPauseRequest>(AGENT_PAUSE_EVENT, { detail: { leadId, passedTo } }));

/** Confirmação antes de ativar ou pausar um avatar: nada roda (nem avisa o agente) sem o "sim". */
export const AGENT_CONFIRM_EVENT = 'f5:agent-confirm';
export type ActivationMode = 'now' | 'standby' | 'standby_wait';
export interface AgentConfirm { title: string; message: string; confirmLabel: string; options?: ActivationMode[]; handled?: boolean; resolve: (answer: ActivationMode | null) => void }
const ask = (input: Omit<AgentConfirm, 'resolve' | 'handled'>) => new Promise<ActivationMode | null>(resolve => {
  const detail: AgentConfirm = { ...input, resolve };
  window.dispatchEvent(new CustomEvent<AgentConfirm>(AGENT_CONFIRM_EVENT, { detail }));
  // tela sem o pop-up do portal: confirmação do navegador
  if (!detail.handled) resolve(window.confirm(`${input.title}\n\n${input.message}`) ? 'now' : null);
});
export const confirmAgent = async (title: string, message: string, confirmLabel: string) => (await ask({ title, message, confirmLabel })) !== null;
/** Como o avatar entra: agora, em Standby já, ou só depois da próxima ação de alguém da equipe. Sem permissão de Standby, só "agora". */
export const askAgentActivation = (title: string, message: string, canStandby: boolean) =>
  ask({ title, message, confirmLabel: 'Ativar', options: canStandby ? ['now', 'standby', 'standby_wait'] : ['now'] });
