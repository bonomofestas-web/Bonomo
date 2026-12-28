// Topo do comprovante composto numa imagem só (o html2canvas não sabe cortar nem esmaecer): foto ou ilustração que se
// dissolve na cor do cartão, sem corte. O servidor repete a mesma conta em api/_handlers/agent-receipt.ts.
import { isDarkColor } from '../components/admin/agenda/coverCatalog';
import type { CoverArt } from '../components/admin/agenda/coverCatalog';

/** classic: logo e nome no canto, imagem à direita. center: logo no meio e textos embaixo. */
export type ReceiptLayout = 'classic' | 'center';
export const RECEIPT_SIZE = { classic: { w: 1170, h: 520 }, center: { w: 1170, h: 600 } } as const;

/** Cores do cartão nos dois fundos de confirmação. */
export const RECEIPT_TONES = {
  light: { bg: '#FFFFFF', ink: '#0F172A', soft: '#334155', muted: '#64748B', line: '#E2E8F0' },
  dark: { bg: '#101114', ink: '#F8FAFC', soft: '#D5D9E0', muted: '#9AA1AD', line: '#2A2D34' },
} as const;

/** Cores do cartão: claro, escuro ou a cor escolhida (o texto acompanha a cor). */
export const toneOf = (look?: { theme?: 'light' | 'dark'; color?: string }) => {
  const dark = look?.color ? isDarkColor(look.color) : look?.theme === 'dark';
  const base = RECEIPT_TONES[dark ? 'dark' : 'light'];
  return { ...base, bg: (look?.color || base.bg) as string, dark };
};

const load = (src: string) => new Promise<HTMLImageElement>((resolve, reject) => {
  const img = new Image();
  img.crossOrigin = 'anonymous';
  img.onload = () => resolve(img);
  img.onerror = reject;
  img.src = src;
});

const alpha = (hex: string, a: number) => `${hex}${Math.round(a * 255).toString(16).padStart(2, '0')}`;

export interface BannerOptions {
  layout: ReceiptLayout;
  /** Cor do cartão: é nela que a imagem se dissolve. */
  card: string;
  /** Cor do lado dos textos no modelo classic. */
  base: string;
  /** Altura da foto que o corte preserva. */
  focus: number;
  /** Lado da foto que o corte preserva e aproximação (1 = inteira). */
  x: number;
  zoom: number;
  /** 0 a 80: véu da cor do cartão sobre a imagem, para a logo aparecer. */
  dim: number;
}

/** `art` é a ilustração do acervo; null quando `src` é uma foto. `src` precisa ser do próprio site, blob ou data URL. */
export async function composeReceiptBanner(src: string, art: CoverArt | null, o: BannerOptions): Promise<string> {
  const { w: W, h: H } = RECEIPT_SIZE[o.layout];
  const classic = o.layout === 'classic';
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = classic ? o.base : art?.bg || o.card;
  ctx.fillRect(0, 0, W, H);
  const img = await load(src);
  let edge = 0; // onde a imagem começa da esquerda para a direita
  if (art) {
    const h = 440 * (art.zoom || 1);
    const w = img.naturalWidth * (h / img.naturalHeight);
    edge = Math.max(0, W - w);
    ctx.drawImage(img, W - w, -(h - 440) * ((art.zoom ? art.oy ?? 50 : art.focus) / 100), w, h);
  } else {
    edge = classic ? 351 : 0;
    const boxW = W - edge;
    const scale = Math.max(boxW / img.naturalWidth, H / img.naturalHeight) * o.zoom;
    const w = img.naturalWidth * scale, h = img.naturalHeight * scale;
    ctx.save();
    ctx.beginPath();
    ctx.rect(edge, 0, boxW, H);
    ctx.clip();
    ctx.drawImage(img, edge + (boxW - w) * (o.x / 100), -(h - H) * (o.focus / 100), w, h);
    ctx.restore();
  }
  if (o.dim > 0) {
    ctx.fillStyle = alpha(o.card, o.dim / 100);
    ctx.fillRect(0, 0, W, H);
  }
  if (classic || art) {
    const color = classic ? o.base : art!.bg;
    // no classic o lado dos textos fica liso até passar deles
    const start = classic ? 420 : edge;
    const end = classic ? 780 : edge + 260;
    const side = ctx.createLinearGradient(start, 0, end, 0);
    side.addColorStop(0, color);
    side.addColorStop(1, alpha(color, 0));
    ctx.fillStyle = side;
    ctx.fillRect(0, 0, end, H);
  }
  const fade = ctx.createLinearGradient(0, 0, 0, H);
  if (classic) {
    fade.addColorStop(0.78, alpha(o.card, 0));
    fade.addColorStop(1, o.card);
  } else {
    fade.addColorStop(0.38, alpha(o.card, 0));
    fade.addColorStop(0.66, alpha(o.card, 0.85));
    fade.addColorStop(0.82, o.card);
  }
  ctx.fillStyle = fade;
  ctx.fillRect(0, 0, W, H);
  return canvas.toDataURL('image/png');
}
