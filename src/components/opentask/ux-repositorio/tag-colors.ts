// Cores das tags/espaços (módulo neutro: pode ser usado no servidor e no cliente).

/** Paleta do F5: fundo translúcido da cor + texto da mesma cor puxado para o título (funciona no claro e no escuro). */
export const TAG_COLORS = [
  { key: "gray", name: "Cinza", bg: "color-mix(in srgb, #8a8a99 16%, transparent)", fg: "color-mix(in srgb, #8a8a99 78%, var(--adm-text-title))", dot: "#8a8a99" },
  { key: "red", name: "Vermelho", bg: "color-mix(in srgb, #dc3b41 16%, transparent)", fg: "color-mix(in srgb, #dc3b41 78%, var(--adm-text-title))", dot: "#dc3b41" },
  { key: "orange", name: "Laranja", bg: "color-mix(in srgb, #ec7a1c 16%, transparent)", fg: "color-mix(in srgb, #ec7a1c 78%, var(--adm-text-title))", dot: "#ec7a1c" },
  { key: "yellow", name: "Amarelo", bg: "color-mix(in srgb, #d9a406 16%, transparent)", fg: "color-mix(in srgb, #d9a406 78%, var(--adm-text-title))", dot: "#d9a406" },
  { key: "green", name: "Verde", bg: "color-mix(in srgb, #2a9d63 16%, transparent)", fg: "color-mix(in srgb, #2a9d63 78%, var(--adm-text-title))", dot: "#2a9d63" },
  { key: "teal", name: "Turquesa", bg: "color-mix(in srgb, #0e8aa8 16%, transparent)", fg: "color-mix(in srgb, #0e8aa8 78%, var(--adm-text-title))", dot: "#0e8aa8" },
  { key: "blue", name: "Azul", bg: "color-mix(in srgb, #3b82f6 16%, transparent)", fg: "color-mix(in srgb, #3b82f6 78%, var(--adm-text-title))", dot: "#3b82f6" },
  { key: "indigo", name: "Índigo", bg: "color-mix(in srgb, #5b5bd6 16%, transparent)", fg: "color-mix(in srgb, #5b5bd6 78%, var(--adm-text-title))", dot: "#5b5bd6" },
  { key: "purple", name: "Roxo", bg: "color-mix(in srgb, #a548c9 16%, transparent)", fg: "color-mix(in srgb, #a548c9 78%, var(--adm-text-title))", dot: "#a548c9" },
  { key: "pink", name: "Rosa", bg: "color-mix(in srgb, #e0689b 16%, transparent)", fg: "color-mix(in srgb, #e0689b 78%, var(--adm-text-title))", dot: "#e0689b" },
] as const;

export type TagColorKey = (typeof TAG_COLORS)[number]["key"];

export function tagColor(key: string | null | undefined) {
  return TAG_COLORS.find((c) => c.key === key) ?? TAG_COLORS[0];
}
