// Fontes que o dono pode escolher para o cartão. "Padrão" (sem escolha) mantém o visual do sistema.
// A família vem de classe com !important em globals.css: o portal força a fonte em todos os elementos.
// O servidor usa as mesmas em api/_handlers/agent-receipt.ts.
export type CardFont = 'simple' | 'elegant' | 'script';

export const CARD_FONTS: Record<CardFont, { label: string; className: string }> = {
  simple: { label: 'Simples', className: 'f5-font-simple' },
  elegant: { label: 'Elegante', className: 'f5-font-elegant' },
  script: { label: 'Manuscrita', className: 'f5-font-script' },
};
