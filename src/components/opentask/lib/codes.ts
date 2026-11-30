// Códigos imutáveis (Espaço, Lista, Tarefa). Usados nos nomes das pastas do Google Drive. Sem dependências de servidor.

export type CodeKind = "S" | "L" | "T";

const WIDTH: Record<CodeKind, number> = { S: 4, L: 4, T: 6 };

/** 42 → "L-0042"; 7 → "T-000007". Números maiores que a largura crescem sem limite. */
export function formatCode(kind: CodeKind, n: number): string {
  return `${kind}-${String(Math.max(0, Math.floor(n))).padStart(WIDTH[kind], "0")}`;
}
