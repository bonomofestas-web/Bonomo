// Cores das tags/espaços (módulo neutro: pode ser usado no servidor e no cliente).

/** Paleta fixa e legível: fundo suave + texto escuro da mesma família. */
export const TAG_COLORS = [
  { key: "gray", name: "Cinza", bg: "#ececf0", fg: "#4b4b58", dot: "#8a8a99" },
  { key: "red", name: "Vermelho", bg: "#fde8e8", fg: "#a42a2f", dot: "#dc3b41" },
  { key: "orange", name: "Laranja", bg: "#fdeedb", fg: "#9a5410", dot: "#ec7a1c" },
  { key: "yellow", name: "Amarelo", bg: "#fbf1c7", fg: "#7a5d05", dot: "#d9a406" },
  { key: "green", name: "Verde", bg: "#e0f4e8", fg: "#1c6d43", dot: "#2a9d63" },
  { key: "teal", name: "Turquesa", bg: "#dcf3f5", fg: "#0f6674", dot: "#0e8aa8" },
  { key: "blue", name: "Azul", bg: "#e2edfd", fg: "#1f4fa3", dot: "#3b82f6" },
  { key: "indigo", name: "Índigo", bg: "#e8e8fc", fg: "#3e3eaa", dot: "#5b5bd6" },
  { key: "purple", name: "Roxo", bg: "#f1e5fa", fg: "#7125a0", dot: "#a548c9" },
  { key: "pink", name: "Rosa", bg: "#fce6f0", fg: "#a3265f", dot: "#e0689b" },
] as const;

export type TagColorKey = (typeof TAG_COLORS)[number]["key"];

export function tagColor(key: string | null | undefined) {
  return TAG_COLORS.find((c) => c.key === key) ?? TAG_COLORS[0];
}
