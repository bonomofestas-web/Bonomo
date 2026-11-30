import { createContext, useContext } from "react";
import type { SavedView, ViewVisibility } from "../../lib/views";

/** O que o painel "Personalizar" precisa para gerenciar a visão salva ativa (ausente quando é uma visão padrão). */
export type ViewsApi = {
  active: SavedView | null;
  /** o usuário pode editar esta visão (dono, ou admin em visão compartilhada) */
  canManage: boolean;
  dirty: boolean;
  rename: (name: string) => void;
  setVisibility: (v: ViewVisibility) => void;
  setPinned: (on: boolean) => void;
  setDefault: (on: boolean) => void;
  copyLink: () => void;
  save: () => void;
  discard: () => void;
  /** cria uma nova visão com as preferências atuais */
  saveAsNew: () => void;
  remove: () => void;
};

export const ViewsContext = createContext<ViewsApi | null>(null);
export const useViews = () => useContext(ViewsContext);
