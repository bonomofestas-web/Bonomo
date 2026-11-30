// F5: unidades vistas pelo módulo Projetos. Vem do portal (AdminStateContext) por props do OpenTaskView,
// para o código portado não depender do estado global do admin.
import { createContext, useContext, type ReactNode } from "react";

export type OtVenue = { id: string; name: string };

/** Permissões efetivas do usuário no Projetos (gestor: tudo; membro: conforme Aplicativos > Projetos > Equipe). */
export type OtPerms = { tasks_create: boolean; tasks_delete: boolean; structure: boolean };
export const FULL_PERMS: OtPerms = { tasks_create: true, tasks_delete: true, structure: true };

export type OtVenueState = {
  perms?: OtPerms;
  /** Unidades do usuário com o módulo Projetos ativo. */
  venues: OtVenue[];
  /** Unidade selecionada no topo do portal ('all'/'multi'/null = todas). */
  activeVenueId: string | null;
};

const Ctx = createContext<OtVenueState>({ venues: [], activeVenueId: null });

export function OtVenueProvider({ value, children }: { value: OtVenueState; children: ReactNode }) {
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useOtVenues(): OtVenueState & { visibleVenues: OtVenue[]; venueName: (id: string | null | undefined) => string } {
  const v = useContext(Ctx);
  const filtered = v.activeVenueId && v.activeVenueId !== "all" && v.activeVenueId !== "multi" ? v.venues.filter((x) => x.id === v.activeVenueId) : v.venues;
  const visibleVenues = filtered.length ? filtered : v.venues;
  const venueName = (id: string | null | undefined) => v.venues.find((x) => x.id === id)?.name ?? "Unidade";
  return { ...v, visibleVenues, venueName };
}
