/**
 * Número compartilhado para ligação: em quais negócios, além do funil dele, um número pode ligar.
 * Só vale para ligação; origem e mensagens seguem no funil do número. Usado pela tela e pelo servidor.
 */
export type CallShare = 'all' | string[];

/** 'all' = compartilhado com todos os negócios (marcação antiga "ligação global", sem lista). Lista vazia = não compartilhado. */
export function callShareOf(configuration: unknown): CallShare {
  const cfg = (configuration || {}) as { calls_pool?: unknown; calls_venue_ids?: unknown };
  if (cfg.calls_pool !== true) return [];
  const ids = Array.isArray(cfg.calls_venue_ids) ? cfg.calls_venue_ids.map(String).filter(Boolean) : [];
  return ids.length ? ids : 'all';
}

export const isCallShared = (configuration: unknown): boolean => {
  const share = callShareOf(configuration);
  return share === 'all' || share.length > 0;
};

export const callSharedWith = (configuration: unknown, venueId: unknown): boolean => {
  const share = callShareOf(configuration);
  return share === 'all' || (!!venueId && share.includes(String(venueId)));
};

/** Campos a gravar na configuração do número. */
export const callSharePatch = (share: CallShare) => share === 'all'
  ? { calls_pool: true, calls_venue_ids: [] as string[] }
  : { calls_pool: share.length > 0, calls_venue_ids: share };

/** Número só de ligação: sem funil, não recebe mensagem, não cria lead e não aparece como número de envio. */
export const isCallsOnlySource = (s?: { configuration?: unknown } | null): boolean =>
  (s?.configuration as { role?: unknown } | undefined)?.role === 'calls';

/** Número só de ligação: em quais funis ele liga, dentro dos negócios marcados. */
export type CallScope = 'all' | 'commercial' | 'post_sale' | 'funnels';
export interface CallFunnel { id: string; isPostSale: boolean }

export const CALL_SCOPE_LABEL: Record<CallScope, string> = {
  all: 'Todos os funis (Comercial e Pós-venda)',
  commercial: 'Só os funis do Comercial',
  post_sale: 'Só os funis do Pós-venda',
  funnels: 'Funis escolhidos',
};

export const callScopeOf = (configuration: unknown): { scope: CallScope; funnelIds: string[] } => {
  const cfg = (configuration || {}) as { calls_scope?: unknown; calls_funnel_ids?: unknown };
  const scope = (['commercial', 'post_sale', 'funnels'] as const).find(x => x === cfg.calls_scope) || 'all';
  return { scope, funnelIds: Array.isArray(cfg.calls_funnel_ids) ? cfg.calls_funnel_ids.map(String) : [] };
};

/** Funil do F5 (tela ou banco) no formato da regra. */
export const callFunnelOf = (f?: any): CallFunnel | null =>
  f?.id ? { id: String(f.id), isPostSale: Boolean(f.isPostSale || f.is_post_sale || f.category === 'Pós-Venda' || f.category === 'pos_venda') } : null;

/** O alcance por funil só existe no número só de ligação; número de funil segue apenas os negócios marcados. */
export const callScopeAllows = (configuration: unknown, funnel?: CallFunnel | null): boolean => {
  if (!isCallsOnlySource({ configuration })) return true;
  const { scope, funnelIds } = callScopeOf(configuration);
  if (scope === 'all') return true;
  if (!funnel) return false;
  if (scope === 'funnels') return funnelIds.includes(funnel.id);
  return scope === 'post_sale' ? funnel.isPostSale : !funnel.isPostSale;
};

/** Este número pode ligar para um contato deste negócio e deste funil? */
export const callServes = (configuration: unknown, venueId: unknown, funnel?: CallFunnel | null): boolean =>
  callSharedWith(configuration, venueId) && callScopeAllows(configuration, funnel);
