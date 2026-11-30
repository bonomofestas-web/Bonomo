import { format, parseISO } from "date-fns";
import { ptBR } from "date-fns/locale";
import type { ListKind } from "./tree-utils";

const fmt = (iso: string) => format(parseISO(iso), "d MMM yyyy", { locale: ptBR });

/** Texto do período de uma lista ("12 out 2026 → 25 out 2026", "desde 1 jan 2026"). */
export function formatPeriod(kind: ListKind, startsOn: string | null, endsOn: string | null): string | null {
  if (kind === "sazonal" && startsOn && endsOn) return `${fmt(startsOn)} → ${fmt(endsOn)}`;
  if (kind === "sazonal" && startsOn) return `a partir de ${fmt(startsOn)}`;
  if (kind === "perpetua") return startsOn ? `contínua desde ${fmt(startsOn)}` : "contínua";
  return null;
}
