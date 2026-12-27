// Atraso de uma parcela. Juros e taxas são digitados na baixa (0 quando não houver). Sem imports.

/** Dias corridos depois do vencimento (datas AAAA-MM-DD). */
export const daysLate = (due: string | null | undefined, paidOn: string): number => {
  if (!due) return 0;
  return Math.max(0, Math.round((Date.parse(`${paidOn.slice(0, 10)}T12:00:00Z`) - Date.parse(`${due.slice(0, 10)}T12:00:00Z`)) / 86_400_000));
};
