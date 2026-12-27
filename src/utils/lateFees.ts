// Multa e juros por atraso de uma parcela. Sem imports.
export interface LateTerms { finePct: number; monthlyPct: number }

export const readLateTerms = (raw: unknown): LateTerms => {
  const t = (raw || {}) as Partial<LateTerms>;
  const n = (v: unknown) => (Number.isFinite(Number(v)) && Number(v) > 0 ? Number(v) : 0);
  return { finePct: n(t.finePct), monthlyPct: n(t.monthlyPct) };
};

/** Dias corridos depois do vencimento (datas AAAA-MM-DD). */
export const daysLate = (due: string | null | undefined, paidOn: string): number => {
  if (!due) return 0;
  return Math.max(0, Math.round((Date.parse(`${paidOn.slice(0, 10)}T12:00:00Z`) - Date.parse(`${due.slice(0, 10)}T12:00:00Z`)) / 86_400_000));
};

/** Multa uma vez, mais juros proporcionais por dia (mês de 30), sobre o valor que está sendo pago. Devolve em reais. */
export const lateCharge = (principal: number, due: string | null | undefined, paidOn: string, terms: LateTerms): number => {
  const days = daysLate(due, paidOn);
  if (!days || !(principal > 0)) return 0;
  return Math.round(principal * (terms.finePct + (terms.monthlyPct * days) / 30)) / 100;
};
