// Tipos e funções puras da hierarquia (sem dependências de servidor).
export type ListKind = "normal" | "perpetua" | "sazonal";
export type TreeSpace = { id: string; name: string; color: string; icon: string | null; position: number; venueId: string | null };
export type TreeFolder = { id: string; spaceId: string; name: string; color: string | null; icon: string | null; position: number };
export type TreeList = {
  id: string;
  spaceId: string;
  folderId: string | null;
  name: string;
  kind: ListKind;
  startsOn: string | null;
  endsOn: string | null;
  color: string | null;
  icon: string | null;
  position: number;
};
export type Tree = { spaces: TreeSpace[]; folders: TreeFolder[]; lists: TreeList[] };

export const KIND_LABEL: Record<ListKind, string> = { normal: "Normal", perpetua: "Perpétua", sazonal: "Sazonal" };

const STEP = 1000;

/** Posição entre dois vizinhos (para reordenar sem reescrever tudo). */
export function positionBetween(prev: number | undefined, next: number | undefined): number {
  if (prev === undefined && next === undefined) return STEP;
  if (prev === undefined) return (next as number) - STEP;
  if (next === undefined) return prev + STEP;
  return (prev + next) / 2;
}

/** Caminho (Espaço / Pasta / Lista) de uma lista, para o título e o breadcrumb. */
export function breadcrumbOf(tree: Tree, listId: string) {
  const list = tree.lists.find((l) => l.id === listId);
  if (!list) return null;
  const space = tree.spaces.find((s) => s.id === list.spaceId) ?? null;
  const folder = list.folderId ? (tree.folders.find((f) => f.id === list.folderId) ?? null) : null;
  return { list, space, folder };
}

export function byPosition<T extends { position: number }>(items: T[], overrides?: Record<string, number>): T[] {
  return [...items].sort((a, b) => {
    const pa = overrides?.[(a as unknown as { id: string }).id] ?? a.position;
    const pb = overrides?.[(b as unknown as { id: string }).id] ?? b.position;
    return pa - pb;
  });
}
