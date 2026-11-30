// Visões salvas de uma lista (aba "+ Visualização"): tipos e mapeamento. Sem dependências de servidor.
export type ViewVisibility = "private" | "shared";

export type SavedView = {
  id: string;
  listId: string;
  name: string;
  /** preferências da visão (tipo, agrupamento, filtro, colunas…) — ver ViewPrefs */
  config: Record<string, unknown>;
  ownerId: string;
  visibility: ViewVisibility;
  isDefault: boolean;
  isPinned: boolean;
  position: number;
};

export type ViewRow = {
  id: string;
  list_id: string;
  name: string;
  config: unknown;
  owner_id: string;
  visibility: string;
  is_default: boolean;
  is_pinned: boolean;
  position: number;
};

export const VIEW_COLUMNS = "id, list_id, name, config, owner_id, visibility, is_default, is_pinned, position";

export function mapView(r: ViewRow): SavedView {
  return {
    id: r.id,
    listId: r.list_id,
    name: r.name,
    config: (r.config && typeof r.config === "object" ? r.config : {}) as Record<string, unknown>,
    ownerId: r.owner_id,
    visibility: r.visibility === "private" ? "private" : "shared",
    isDefault: r.is_default,
    isPinned: r.is_pinned,
    position: r.position,
  };
}
