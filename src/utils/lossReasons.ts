/** Motivos de perda: lista padrão (serve para qualquer negócio) e a do funil, quando configurada. */
export const DEFAULT_LOSS_REASONS = [
  'Preço acima do esperado',
  'Fechou com outro fornecedor',
  'Sem retorno do cliente',
  'Desistiu ou não tem mais interesse',
  'Não atendemos o que o cliente precisa',
  'Prazo ou data indisponível',
  'Contato inválido ou engano',
];

/** Lista antiga do sistema: leads perdidos antes da configuração por funil continuam agrupados. */
const LEGACY_LOSS_REASONS = [
  'Preço / Orçamento fora da faixa',
  'Fechou com outro espaço / concorrente',
  'Data desejada indisponível',
  'Desistência da festa / evento cancelado',
  'Sem retorno após várias tentativas (Inativo)',
  'Capacidade do espaço insuficiente para a lista',
  'Localização distante / inacessível',
];

export const cleanLossReasons = (list: unknown): string[] =>
  Array.from(new Set((Array.isArray(list) ? list : []).map(r => String(r || '').trim()).filter(Boolean)));

/** Motivos oferecidos ao perder um lead deste funil. Funil sem lista própria usa o padrão. */
export const lossReasonsOf = (funnel?: { lossReasons?: string[] } | null): string[] => {
  const own = cleanLossReasons(funnel?.lossReasons);
  return own.length ? own : DEFAULT_LOSS_REASONS;
};

/** Texto gravado no lead: o motivo escolhido, o que foi escrito, ou os dois ("motivo: detalhe"). */
export const composeLossReason = (option: string, detail: string): string => {
  const o = option.trim(), d = detail.trim();
  return o && d ? `${o}: ${d}` : o || d;
};

/** Agrupa para relatório: "motivo: detalhe" conta como "motivo" quando o motivo é de alguma lista conhecida. */
export const lossReasonKey = (reason: string, known: string[]): string => {
  const text = reason.trim();
  if (!text) return 'Não informado';
  const hit = known.find(k => text === k || text.startsWith(`${k}: `));
  return hit || text;
};

export const knownLossReasons = (funnels: Array<{ lossReasons?: string[] }>): string[] =>
  Array.from(new Set([...DEFAULT_LOSS_REASONS, ...LEGACY_LOSS_REASONS, ...funnels.flatMap(f => cleanLossReasons(f.lossReasons))]));
