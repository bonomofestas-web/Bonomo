// O que o dono personalizou na confirmação de um tipo vale também para a capa dele na Agenda.
import { toneOf } from '../../../utils/receiptBanner';
import type { ReceiptLook } from '../../../types/admin';
import type { CoverValue } from './coverCatalog';

export interface BannerLook {
  tone?: { bg: string; ink: string };
  /** 0 a 80: véu sobre a imagem. */
  dim?: number;
  /** Cor de destaque e fonte da palavra grande. */
  accent?: string;
  font?: ReceiptLook['font'];
  logo?: { src: string; background?: 'auto' | 'dark' | 'light'; box: boolean; band?: boolean };
}

/** Intensidade do véu: sem o quadrado atrás, a logo precisa que a imagem recue um pouco. */
export const dimOf = (look?: ReceiptLook) => look?.dim ?? (look?.logoBox === false ? 35 : 0);

/** Com imagem própria na capa, a cor de fundo é a escolhida nela (um lugar só para definir). */
export const receiptLook = (look: ReceiptLook | undefined, cover: CoverValue | null | undefined): ReceiptLook | undefined =>
  cover && 'url' in cover ? { ...look, theme: look?.theme || 'light', color: cover.bg } : look;

export function agendaLook(look: ReceiptLook | undefined, cover: CoverValue | null | undefined): { cover: CoverValue | null; look?: BannerLook } {
  if (!look) return { cover: cover || null };
  const tone = toneOf(look);
  return {
    cover: cover || null,
    look: {
      tone: !(cover && 'url' in cover) && (tone.dark || look.color) ? { bg: tone.bg, ink: tone.ink } : undefined,
      dim: dimOf(look),
      accent: look.accent,
      font: look.font,
    },
  };
}
