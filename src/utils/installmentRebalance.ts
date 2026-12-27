// Ajuste de uma parcela: a diferença sai das últimas parcelas em aberto (ou volta para a última), sem mudar o total.
import type { FinReceivable } from '../types/finance';

export interface RebalanceChange { id: string; label: string; dueDate: string | null; amount: number; status?: 'pago' | 'parcial' | 'cancelado' }
/** leftover > 0: o contrato passa a cobrar a mais; < 0: a menos. */
export interface Rebalance { changes: RebalanceChange[]; leftover: number }

const cents = (v: number) => Math.round((Number(v) || 0) * 100);

export const planRebalance = (rows: FinReceivable[], targetId: string, newAmount: number): Rebalance => {
  const target = rows.find(r => r.id === targetId);
  if (!target) return { changes: [], leftover: 0 };
  let delta = cents(newAmount) - cents(target.amount);
  if (!delta) return { changes: [], leftover: 0 };
  // venda adicional e plano do contrato não se misturam
  const open = rows
    .filter(r => r.id !== targetId && (r.source === 'upsell') === (target.source === 'upsell')
      && ['pendente', 'parcial', 'a_avaliar'].includes(r.status) && cents(r.amount) > cents(r.paidAmount))
    .sort((a, b) => (b.dueDate || '9999').localeCompare(a.dueDate || '9999') || b.seq - a.seq);
  const change = (r: FinReceivable, value: number): RebalanceChange => ({
    id: r.id, label: `${r.kind.replace('_', '-')}${r.totalSeq > 1 ? ` ${r.seq}/${r.totalSeq}` : ''}`, dueDate: r.dueDate || null, amount: value / 100,
    status: value === 0 ? 'cancelado' : value <= cents(r.paidAmount) ? 'pago' : undefined,
  });
  const changes: RebalanceChange[] = [];
  if (delta < 0) {
    if (!open.length) return { changes, leftover: delta / 100 };
    changes.push(change(open[0], cents(open[0].amount) - delta));
    return { changes, leftover: 0 };
  }
  for (const r of open) {
    if (!delta) break;
    const take = Math.min(delta, cents(r.amount) - cents(r.paidAmount));
    changes.push(change(r, cents(r.amount) - take));
    delta -= take;
  }
  return { changes, leftover: delta / 100 };
};
