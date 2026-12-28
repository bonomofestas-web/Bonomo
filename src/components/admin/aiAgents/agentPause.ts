/** Pedido de pausa do avatar (quem escuta é o AgentPausePrompt). `passedTo`: o lead acabou de ser passado a essa pessoa. */
export const AGENT_PAUSE_EVENT = 'f5:agent-pause';
export interface AgentPauseRequest { leadId: string; passedTo?: string }
export const askAgentPause = (leadId: string, passedTo?: string) => window.dispatchEvent(new CustomEvent<AgentPauseRequest>(AGENT_PAUSE_EVENT, { detail: { leadId, passedTo } }));

/** Confirmação antes de ativar ou pausar um avatar: nada roda (nem avisa o agente) sem o "sim". */
export const AGENT_CONFIRM_EVENT = 'f5:agent-confirm';
export interface AgentConfirm { title: string; message: string; confirmLabel: string; handled?: boolean; resolve: (ok: boolean) => void }
export const confirmAgent = (title: string, message: string, confirmLabel: string) => new Promise<boolean>(resolve => {
  const detail: AgentConfirm = { title, message, confirmLabel, resolve };
  window.dispatchEvent(new CustomEvent<AgentConfirm>(AGENT_CONFIRM_EVENT, { detail }));
  // tela sem o pop-up do portal: confirmação do navegador
  if (!detail.handled) resolve(window.confirm(`${title}\n\n${message}`));
});
