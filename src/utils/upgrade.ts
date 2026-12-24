/** Abre a página de upgrade (o AdminPortal escuta este evento). `reason` aparece no topo da página. */
export const OPEN_UPGRADE_EVENT = 'f5:open-upgrade';
export const openUpgrade = (reason?: unknown) =>
  window.dispatchEvent(new CustomEvent(OPEN_UPGRADE_EVENT, { detail: typeof reason === 'string' ? reason : '' }));

/** Pop-up "limite atingido" (ver PlanLimitNotice). `key` é o id do limite; `extra` é texto do servidor. */
export const LIMIT_PROMPT_EVENT = 'f5:limit-prompt';
export const askUpgrade = (key: string, extra?: string) =>
  window.dispatchEvent(new CustomEvent(LIMIT_PROMPT_EVENT, { detail: { key, extra: extra || '' } }));

/** Frase usada no pop-up e na tela de upgrade, por tipo de limite. */
export const LIMIT_REASONS: Record<string, { what: string; reason: string }> = {
  leads: { what: 'criação de leads', reason: 'Você não tem mais espaço para criar novos leads.' },
  contacts: { what: 'criação de contatos', reason: 'Você não tem mais espaço para criar novos contatos.' },
  funnels: { what: 'criação de funis', reason: 'Você não tem acesso a criar novos funis.' },
  users: { what: 'colaboradores', reason: 'Você não tem acesso a adicionar novos colaboradores.' },
  venues: { what: 'negócios', reason: 'Você não tem acesso a criar novos negócios.' },
  workspaces: { what: 'espaços de trabalho', reason: 'Você não tem acesso a criar novos espaços de trabalho.' },
  whatsapp: { what: 'números de WhatsApp', reason: 'Você não tem acesso a conectar novos números de WhatsApp.' },
  conversations: { what: 'conversas do mês', reason: 'Você chegou ao limite de conversas deste mês.' },
  call_numbers: { what: 'números para ligação', reason: 'Você não tem acesso a habilitar novos números para ligação.' },
  agents: { what: 'avatares de IA', reason: 'Você não tem acesso a ativar novos avatares de IA.' },
  custom_avatars: { what: 'avatares personalizados', reason: 'Você não tem acesso a novos avatares personalizados.' },
  agent_conversations: { what: 'conversas do avatar', reason: 'Seu avatar chegou ao limite de conversas deste mês.' },
  agent_messages: { what: 'mensagens do avatar', reason: 'Seu avatar chegou ao limite de mensagens deste mês.' },
};
export const limitReasonText = (key: string) => `${LIMIT_REASONS[key]?.reason || 'Você atingiu um limite do seu plano.'} Para que você possa continuar, faça agora o seu upgrade.`;
