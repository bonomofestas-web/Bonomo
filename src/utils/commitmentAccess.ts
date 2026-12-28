import type { CommercialCommitment, Lead } from '../types/admin';

/** Visita e degustação vêm de fábrica e seguem nas colunas antigas do lead; qualquer outro tipo fica em extraCommitments. */
export const isStdCommitmentType = (type: string): boolean => type === 'visit' || type === 'tasting';

export function getCommitment(lead: Pick<Lead, 'visitCommitment' | 'tastingCommitment' | 'extraCommitments'> | undefined | null, type: string): CommercialCommitment | undefined {
  if (!lead) return undefined;
  if (type === 'visit') return lead.visitCommitment;
  if (type === 'tasting') return lead.tastingCommitment;
  return lead.extraCommitments?.[type];
}

/** Trecho a gravar no lead para trocar (ou apagar, com null) o compromisso daquele tipo. */
export function commitmentPatch(
  lead: Pick<Lead, 'extraCommitments'> | undefined | null,
  type: string,
  value: CommercialCommitment | null | undefined,
): Partial<Lead> {
  if (type === 'visit') return { visitCommitment: value ?? undefined };
  if (type === 'tasting') return { tastingCommitment: value ?? undefined };
  const next = { ...(lead?.extraCommitments || {}) };
  if (value) next[type] = value; else delete next[type];
  return { extraCommitments: next };
}

/** A categoria do compromisso na agenda: padrão de sempre para os dois de fábrica; "tipo:<chave>" para os demais. */
export const CUSTOM_CATEGORY_PREFIX = 'tipo:';
export const categoryForType = (type: string): string =>
  type === 'visit' ? 'Visita Técnica / Apresentação' : type === 'tasting' ? 'Buffet & Degustação' : `${CUSTOM_CATEGORY_PREFIX}${type}`;

/** Qual tipo é um registro da agenda (categoria): regra antiga por texto, ou a chave do tipo criado pelo usuário. */
export function typeKeyOfCategory(category?: string | null, title?: string | null): string {
  const c = category || '';
  if (c.startsWith(CUSTOM_CATEGORY_PREFIX)) return c.slice(CUSTOM_CATEGORY_PREFIX.length);
  return /degust|buffet/i.test(`${c} ${title || ''}`) ? 'tasting' : 'visit';
}

export const PRESENCE_TOO_EARLY_MESSAGE = 'Você não consegue colocar como compareceu porque a data deste agendamento ainda não aconteceu. Caso queira cancelar, marque a opção de cancelado.';

/** Presença (compareceu / não compareceu) só vale a partir do dia e horário marcados (horário local da casa). */
export const isPresenceTooEarly = (date?: string, time?: string): boolean => {
  if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
  const hhmm = /^\d{1,2}:\d{2}/.test(time || '') ? String(time).slice(0, 5).padStart(5, '0') : '00:00';
  const at = new Date(`${date}T${hhmm}:00`);
  return Number.isFinite(at.getTime()) && at.getTime() > Date.now();
};

/** O horário do agendamento já passou (uma hora de tolerância): falta registrar se aconteceu. */
export const isPastAppointment = (date?: string, time?: string): boolean =>
  Boolean(date) && new Date(`${date}T${(time || '23:00').slice(0, 5)}:00`).getTime() + 3600000 < Date.now();
