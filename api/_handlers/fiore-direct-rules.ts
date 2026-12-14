/** Regras puras da conversa direta com um agente pelo WhatsApp (comandos e prazos). */

export const IDLE_WARN_MS = 3 * 60_000;
/** Sem resposta do agente ainda: espera mais antes de cobrar a pessoa. */
export const PENDING_WARN_MS = 10 * 60_000;
export const IDLE_CLOSE_MS = 5 * 60_000;
export const DIRECT_MAX_MS = 30 * 60_000;

export type DirectCommand = { kind: 'exit' } | { kind: 'help' } | { kind: 'chat'; text: string };

const plain = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();

/** Traduz o que a pessoa escreveu. Só frases curtas e inteiras encerram: "o lead está liberado?" segue como mensagem. */
export function parseDirectCommand(input: string, agentFirstName: string): DirectCommand {
  const raw = input.trim();
  const t = plain(raw).replace(/\s+/g, ' ');
  const name = plain(agentFirstName).replace(/[^a-z0-9]/g, '') || 'agente';

  const leaveMode = /^\/sair (?:do |de )?(?:modo )?(treino|plano|planejamento)$/.exec(t);
  if (leaveMode) return { kind: 'chat', text: leaveMode[1] === 'treino' ? '/treino sair' : '/plano sair' };
  if (/^\/(?:sair|encerrar)$/.test(t)) return { kind: 'exit' };
  if (/^\/(?:ajuda|comandos)$/.test(t)) return { kind: 'help' };

  const words = t.replace(/[.,!;:]+/g, ' ').replace(/\s+/g, ' ').trim();
  const freed = new RegExp(`^(?:(?:ok|obrigad[oa]|valeu|beleza|pronto|entao|${name}) )*(?:voce )?(?:ja )?(?:esta|ta) (?:liberad[oa]|dispensad[oa])(?: (?:${name}|obrigad[oa]|valeu))*$`);
  const goBack = new RegExp(`^(?:(?:ok|obrigad[oa]|valeu|beleza|pronto|${name}) )*(?:voce )?pode (?:voltar|ir)(?: (?:agora|para as operacoes|pro trabalho|${name}|obrigad[oa]))*$`);
  if (freed.test(words) || goBack.test(words) || words === `tchau ${name}`) return { kind: 'exit' };

  const slash = /^\/planejamento(\s+[\s\S]*)?$/i.exec(raw);
  if (slash) return { kind: 'chat', text: `/plano${slash[1] || ''}` };
  return { kind: 'chat', text: raw };
}

export function directHelp(level: 'director' | 'train' | 'chat'): string {
  const lines = ['Comandos:'];
  if (level !== 'chat') lines.push('/treino - ensinar (e /sair treino para sair)');
  if (level === 'director') lines.push('/plano - planejar (e /sair plano para sair)');
  lines.push('/sair - encerrar e voltar ao Fiore');
  return lines.join('\n');
}

export type DirectStep = 'none' | 'warn' | 'close_idle' | 'close_limit';

export function directStep(s: { startedAt: number; activityAt: number; warnedAt: number | null; pending: boolean }, now: number): DirectStep {
  if (now - s.startedAt >= DIRECT_MAX_MS) return 'close_limit';
  if (s.warnedAt) return now - s.warnedAt >= IDLE_CLOSE_MS ? 'close_idle' : 'none';
  return now - s.activityAt >= (s.pending ? PENDING_WARN_MS : IDLE_WARN_MS) ? 'warn' : 'none';
}

/** WhatsApp usa *negrito*; o chat do sistema usa **negrito**. */
export const toWhatsApp = (s: string) => s.replace(/\*\*(.+?)\*\*/g, '*$1*').replace(/^#{1,6}\s+/gm, '');
