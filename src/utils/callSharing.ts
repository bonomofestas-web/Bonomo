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
export const callSharePatch = (venueIds: string[]) => ({ calls_pool: venueIds.length > 0, calls_venue_ids: venueIds });

/** Número só de ligação: sem funil, não recebe mensagem, não cria lead e não aparece como número de envio. */
export const isCallsOnlySource = (s?: { configuration?: unknown } | null): boolean =>
  (s?.configuration as { role?: unknown } | undefined)?.role === 'calls';
