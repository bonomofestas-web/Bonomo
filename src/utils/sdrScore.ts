// Nota do SDR: regra única do dashboard e do Modo TV (servidor). Sem imports.

/** Só agendamento e comparecimento entram na nota; fechamento é métrica do Closer. */
export const SDR_SCORE_WEIGHTS = { qualToSched: 0.4, schedToAttend: 0.6 } as const;
/** Suavização rumo à média do time: amostra pequena pesa menos, então 1 de 1 não vira 100%. */
export const SDR_SMOOTHING_K = 5;

export interface SdrCounts {
  qualified: number; scheduledLeads: number; attendedFinished: number; attendedDone: number;
  closingParticipations: number; appointments: number;
}

export type SdrScored<T> = T & {
  qualToSchedRate: number | null; schedToAttendRate: number | null; closingRate: number | null;
  score: number | null; ranked: boolean;
};

const rate = (num: number, den: number): number | null => (den > 0 ? (num / den) * 100 : null);

/** Calcula as taxas e a nota, tira quem não teve atividade e devolve na ordem do pódio. */
export function rankSdrs<T extends SdrCounts>(list: T[]): SdrScored<T>[] {
  const sum = (pick: (r: T) => number) => list.reduce((s, r) => s + pick(r), 0);
  const teamQualToSched = rate(sum(r => r.scheduledLeads), sum(r => r.qualified));
  const teamSchedToAttend = rate(sum(r => r.attendedDone), sum(r => r.attendedFinished));
  const smooth = (wins: number, tries: number, bench: number | null): number | null => {
    if (bench === null) return tries > 0 ? (wins / tries) * 100 : null;
    return ((wins + (SDR_SMOOTHING_K * bench) / 100) / (tries + SDR_SMOOTHING_K)) * 100;
  };
  return list
    .map(r => {
      const adjSched = smooth(r.scheduledLeads, r.qualified, teamQualToSched);
      const adjAttend = smooth(r.attendedDone, r.attendedFinished, teamSchedToAttend);
      const score = adjSched !== null && adjAttend !== null
        ? SDR_SCORE_WEIGHTS.qualToSched * Math.min(100, adjSched) + SDR_SCORE_WEIGHTS.schedToAttend * Math.min(100, adjAttend)
        : adjSched ?? adjAttend;
      return {
        ...r,
        qualToSchedRate: rate(r.scheduledLeads, r.qualified),
        schedToAttendRate: rate(r.attendedDone, r.attendedFinished),
        closingRate: rate(r.closingParticipations, r.qualified),
        score,
        ranked: score !== null,
      };
    })
    .filter(r => r.scheduledLeads > 0 || r.attendedFinished > 0 || r.appointments > 0)
    .sort((a, b) =>
      Number(b.ranked) - Number(a.ranked)
      || (b.score ?? -1) - (a.score ?? -1)
      || b.closingParticipations - a.closingParticipations // desempate: maior participação em venda
      || b.attendedDone - a.attendedDone
      || b.appointments - a.appointments);
}
