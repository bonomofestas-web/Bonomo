/**
 * Quem escreveu é um robô? Só a palavra inteira conta: "Le Botton", "O Boticário" e "Kubota" são pessoas.
 * Mensagem recebida do cliente nunca é de robô, qualquer que seja o nome do contato.
 */
export const isBotName = (name?: string | null) => /(^|[^\p{L}])(bot|robô|robo|roleta)($|[^\p{L}])/iu.test(name || '');

export const isFromClientMessage = (a: { authorId?: string | null; title?: string | null; metadata?: unknown }) =>
  a.authorId === 'lead' || (a.metadata as { fromMe?: boolean } | undefined)?.fromMe === false || /recebid|inbound/i.test(a.title || '');

/** Nome genérico gravado quando não se sabe o nome do cliente. "Atendimento ao Cliente" é alguém da equipe. */
export const isPlaceholderClientName = (name?: string | null) => /^(lead|cliente)( \(whatsapp\))?$/i.test((name || '').trim());
