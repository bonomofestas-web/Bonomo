// Marcação de pessoas e avatares por negócio: "feito por" (responsável) e "criado por".
export type PersonMode = 'done' | 'made';
export const personKey = (venueId: string, personId: string, mode: PersonMode) => `p:${venueId}:${personId}:${mode}`;

/** Sem escolha gravada para o negócio, vale a marcação antiga ("collab:<id>"), que era só o que a pessoa faz. */
export const personOn = (calendars: Record<string, boolean>, venueId: string, personId: string, mode: PersonMode): boolean =>
  calendars[personKey(venueId, personId, mode)] ?? (mode === 'done' && Boolean(calendars[`collab:${personId}`]));
