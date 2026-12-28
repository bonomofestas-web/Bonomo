import { planRebalance } from '../utils/installmentRebalance';
import { supabase, isSupabaseConfigured as isBackendConfigured } from '../lib/supabase';
import { isDemoAccount } from '../demo/demoMode';
/** Na conta de demonstração o "banco" é um simulador em memória (src/demo/demoRest.ts). */
const isSupabaseConfigured = isBackendConfigured || isDemoAccount;
import { taskService } from './taskService';
import { generateUuid } from '../utils/uuid';
import { describePlan, expandPlan, parsePlan, toCents, fromCents, validatePlan, type PaymentPlan } from '../utils/paymentPlan';
import type { FinContractSummary, FinStageKey, FinReview, FinReceivable, FinManualStage } from '../types/finance';

const num = (v: unknown) => Number(v || 0);

export interface FixedCost { id: string; venueId: string | null; description: string; supplier: string; amount: number; day: number; startDate: string; endDate: string | null; active: boolean }

const mapSummary = (r: any): FinContractSummary => ({
  contractId: r.contract_id,
  masterId: r.master_id,
  venueId: r.venue_id,
  contractCode: r.contract_code,
  contractTitle: r.contract_title,
  clientId: r.client_id,
  contactId: r.contact_id,
  contractTotal: num(r.contract_total),
  receivablesTotal: num(r.receivables_total),
  paidAmount: num(r.paid_amount),
  pendingAmount: num(r.pending_amount),
  overdueAmount: num(r.overdue_amount),
  overdueCount: num(r.overdue_count),
  nextDueDate: r.next_due_date,
  eventDate: r.event_date,
  dueSoon: Boolean(r.due_soon),
  maxOverdueDays: num(r.max_overdue_days),
  partialCount: num(r.partial_count),
  manualStage: r.manual_stage || null,
  manualNote: r.manual_note || null,
  receivablesCount: num(r.receivables_count),
  reviewStatus: r.review_status,
  stageKey: r.stage_key as FinStageKey,
});

const mapReceivable = (r: any): FinReceivable => ({
  id: r.id,
  contractId: r.contract_id,
  kind: r.kind,
  seq: r.seq,
  totalSeq: r.total_seq,
  dueDate: r.due_date,
  dueRule: r.due_rule,
  amount: num(r.amount),
  paidAmount: num(r.paid_amount),
  paymentUrl: r.payment_url || null,
  status: r.status,
  paymentMethod: r.payment_method,
  installments: r.installments,
  terminalId: r.terminal_id,
  source: r.source,
  notes: r.notes,
});

const mapReview = (r: any): FinReview => ({
  id: r.id,
  contractId: r.contract_id,
  status: r.status,
  plan: parsePlan(r.plan_snapshot),
  reviewerName: r.reviewer_name,
  reason: r.reason,
  submittedAt: r.submitted_at,
  reviewedAt: r.reviewed_at,
});

const planHash = (plan: PaymentPlan | null) => {
  const s = JSON.stringify(plan?.items || []);
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
  return String(h);
};

const audit = async (masterId: string, entity: string, entityId: string, action: string, before: unknown, after: unknown, by?: { id?: string; name?: string }) => {
  try {
    await supabase.from('fin_audit_log').insert({
      master_id: masterId, entity, entity_id: entityId, action,
      before_data: before ?? null, after_data: after ?? null,
      by_id: by?.id && /^[0-9a-f-]{36}$/i.test(by.id) ? by.id : null, by_name: by?.name || null,
    });
  } catch (e) {
    console.warn('[financeService.audit]', e);
  }
};

/** Contrato vindo da importacao: nao pode ser reprovado/cancelado, so conferido e ajustado pelo financeiro. */
export interface CashCalendarData {
  inflows: Array<{ id: string; date: string; amount: number; paid: number; contractId: string; title: string; kind: string; seq: number; totalSeq: number; venueId: string | null }>;
  outflows: Array<{ id: string; date: string; amount: number; description: string; venueId: string | null }>;
}

export interface CalendarMovements {
  /** Parcelas de contratos aprovados que ainda faltam receber (previsto). */
  receivables: Array<{ id: string; date: string; amount: number; contractId: string; title: string; kind: string; seq: number; totalSeq: number; venueId: string | null;
    /** Venceu e o financeiro ainda não conferiu se foi paga: não conta como atraso. */
    check: boolean }>;
  /** Contas a pagar ainda em aberto (previsto). */
  payables: Array<{ id: string; date: string; amount: number; description: string; supplier: string | null; paid: number; venueId: string | null }>;
  /** Dinheiro que de fato entrou ou saiu (realizado). */
  transactions: Array<{ id: string; date: string; direction: 'in' | 'out'; amount: number; description: string; contractId: string | null; venueId: string | null; kind: string | null }>;
}

export const isImportedContract = (snapshot: any): boolean => Boolean(snapshot?.importKey);

/**
 * Servico do financeiro. Toda leitura e gravacao filtra por master_id; a checagem de quem pode usar o financeiro
 * (canAccessFinance) e feita pela tela, porque o banco segue o padrao aberto das demais tabelas (ver docs/PLANO_FINANCEIRO.md, secao 6).
 */
export const financeService = {
  /** Entradas (parcelas a receber, pelo vencimento) e saidas (contas a pagar) de um periodo, para o calendario financeiro. */
  async getCashCalendar(masterId: string, from: string, to: string, venueIds: string[]): Promise<CashCalendarData> {
    const empty: CashCalendarData = { inflows: [], outflows: [] };
    if (!isSupabaseConfigured || !masterId || venueIds.length === 0) return empty;
    const { data: recs } = await supabase.from('fin_receivables')
      .select('id, due_date, amount, paid_amount, status, kind, seq, total_seq, contract_id, venue_id')
      .eq('master_id', masterId).in('venue_id', venueIds).gte('due_date', from).lte('due_date', to)
      .not('status', 'in', '(cancelado,estornado)').limit(5000);
    const rows = recs || [];
    const ids = Array.from(new Set(rows.map((r: any) => r.contract_id as string)));
    const titles = new Map<string, string>();
    for (let i = 0; i < ids.length; i += 100) {
      const { data } = await supabase.from('contracts').select('id, contract_title, contract_code').eq('master_id', masterId).in('id', ids.slice(i, i + 100));
      (data || []).forEach((c: any) => titles.set(c.id, c.contract_title || c.contract_code));
    }
    const { data: pays } = await supabase.from('fin_payables')
      .select('id, due_date, amount, description, venue_id, status')
      .eq('master_id', masterId).gte('due_date', from).lte('due_date', to).neq('status', 'cancelado').limit(5000);
    return {
      inflows: rows.map((r: any) => ({
        id: r.id, date: String(r.due_date).slice(0, 10), amount: Number(r.amount || 0), paid: Math.min(Number(r.paid_amount || 0), Number(r.amount || 0)),
        contractId: r.contract_id, title: titles.get(r.contract_id) || 'Contrato', kind: r.kind, seq: r.seq, totalSeq: r.total_seq, venueId: r.venue_id,
      })),
      outflows: (pays || []).filter((p: any) => !p.venue_id || venueIds.includes(p.venue_id)).map((p: any) => ({
        id: p.id, date: String(p.due_date).slice(0, 10), amount: Number(p.amount || 0), description: p.description, venueId: p.venue_id,
      })),
    };
  },

  /** Calendario financeiro de um periodo: o que esta previsto (aprovado e contas a pagar) e o que ja foi realizado. */
  async getCalendarMovements(masterId: string, from: string, to: string, venueIds: string[], includeGeneral: boolean): Promise<CalendarMovements> {
    const empty: CalendarMovements = { receivables: [], payables: [], transactions: [] };
    if (!isSupabaseConfigured || !masterId || venueIds.length === 0) return empty;
    const inVenue = (v: string | null) => (v ? venueIds.includes(v) : includeGeneral);
    const [recs, pays, txs] = await Promise.all([
      supabase.from('fin_receivables').select('id, due_date, amount, paid_amount, status, kind, seq, total_seq, contract_id, venue_id')
        .eq('master_id', masterId).in('venue_id', venueIds).in('status', ['pendente', 'parcial', 'a_avaliar']).gte('due_date', from).lte('due_date', to).limit(5000),
      supabase.from('fin_payables').select('id, due_date, amount, paid_amount, description, supplier_name, venue_id')
        .eq('master_id', masterId).in('status', ['pendente', 'parcial']).gte('due_date', from).lte('due_date', to).limit(5000),
      supabase.from('fin_transactions').select('id, tx_date, direction, gross_amount, description, contract_id, venue_id, receivable_id')
        .eq('master_id', masterId).gte('tx_date', from).lte('tx_date', to).limit(5000),
    ]);
    const failed = recs.error || pays.error || txs.error;
    if (failed) throw new Error(failed.message);
    const ids = Array.from(new Set([...(recs.data || []), ...(txs.data || [])].map((r: any) => r.contract_id as string).filter(Boolean)));
    const titles = new Map<string, string>();
    for (let i = 0; i < ids.length; i += 100) {
      const { data } = await supabase.from('contracts').select('id, contract_title, contract_code').eq('master_id', masterId).in('id', ids.slice(i, i + 100));
      (data || []).forEach((c: any) => titles.set(c.id, c.contract_title || c.contract_code));
    }
    // tipo (sinal, entrada, parcela...) da parcela que cada baixa quitou
    const paidIds = Array.from(new Set((txs.data || []).map((t: any) => t.receivable_id as string).filter(Boolean)));
    const kinds = new Map<string, string>();
    for (let i = 0; i < paidIds.length; i += 100) {
      const { data } = await supabase.from('fin_receivables').select('id, kind').eq('master_id', masterId).in('id', paidIds.slice(i, i + 100));
      (data || []).forEach((r: any) => kinds.set(r.id, r.kind));
    }
    return {
      receivables: (recs.data || []).map((r: any) => ({
        id: r.id, date: String(r.due_date).slice(0, 10), amount: num(r.amount) - Math.min(num(r.paid_amount), num(r.amount)),
        contractId: r.contract_id, title: titles.get(r.contract_id) || 'Contrato', kind: r.kind, seq: r.seq, totalSeq: r.total_seq, venueId: r.venue_id, check: r.status === 'a_avaliar',
      })),
      payables: (pays.data || []).filter((p: any) => inVenue(p.venue_id)).map((p: any) => ({
        id: p.id, date: String(p.due_date).slice(0, 10), amount: num(p.amount) - num(p.paid_amount), paid: num(p.paid_amount),
        description: p.description, supplier: p.supplier_name, venueId: p.venue_id,
      })),
      transactions: (txs.data || []).filter((t: any) => inVenue(t.venue_id)).map((t: any) => ({
        id: t.id, date: String(t.tx_date).slice(0, 10), direction: t.direction, amount: num(t.gross_amount),
        description: (t.contract_id && titles.get(t.contract_id)) || t.description || (t.direction === 'in' ? 'Recebimento' : 'Pagamento'),
        contractId: t.contract_id, venueId: t.venue_id, kind: kinds.get(t.receivable_id) || null,
      })),
    };
  },

  /** Parcelas de contratos aprovados vencidas antes de uma data e ainda em aberto, de todos os meses. */
  async getOverdueReceivables(masterId: string, before: string, venueIds: string[]): Promise<CalendarMovements['receivables']> {
    if (!isSupabaseConfigured || !masterId || venueIds.length === 0) return [];
    const rows: any[] = [];
    for (let from = 0; ; from += 1000) {
      const { data, error } = await supabase.from('fin_receivables').select('id, due_date, amount, paid_amount, status, kind, seq, total_seq, contract_id, venue_id')
        .eq('master_id', masterId).in('venue_id', venueIds).in('status', ['pendente', 'parcial', 'a_avaliar']).lt('due_date', before)
        .order('due_date').order('id').range(from, from + 999);
      if (error) throw new Error(error.message);
      rows.push(...(data || []));
      if ((data || []).length < 1000) break;
    }
    const ids = Array.from(new Set(rows.map(r => r.contract_id as string).filter(Boolean)));
    const titles = new Map<string, string>();
    for (let i = 0; i < ids.length; i += 100) {
      const { data } = await supabase.from('contracts').select('id, contract_title, contract_code').eq('master_id', masterId).in('id', ids.slice(i, i + 100));
      (data || []).forEach((c: any) => titles.set(c.id, c.contract_title || c.contract_code));
    }
    return rows.map(r => ({
      id: r.id, date: String(r.due_date).slice(0, 10), amount: num(r.amount) - Math.min(num(r.paid_amount), num(r.amount)),
      contractId: r.contract_id, title: titles.get(r.contract_id) || 'Contrato', kind: r.kind, seq: r.seq, totalSeq: r.total_seq, venueId: r.venue_id, check: r.status === 'a_avaliar',
    }));
  },

  /** Saidas fixas (aluguel, equipe...): modelo mensal em fin_recurrences. */
  async listFixedCosts(masterId: string): Promise<FixedCost[]> {
    if (!isSupabaseConfigured || !masterId) return [];
    const { data, error } = await supabase.from('fin_recurrences').select('id, venue_id, description, supplier_name, amount, day_of_month, start_date, end_date, active').eq('master_id', masterId).order('description');
    if (error) { console.warn('[financeService.listFixedCosts]', error.message); return []; }
    return (data || []).map((r: any) => ({ id: r.id, venueId: r.venue_id, description: r.description, supplier: r.supplier_name || '', amount: num(r.amount), day: r.day_of_month || 5, startDate: String(r.start_date).slice(0, 10), endDate: r.end_date ? String(r.end_date).slice(0, 10) : null, active: !!r.active }));
  },

  async saveFixedCost(masterId: string, c: Omit<FixedCost, 'id'> & { id?: string }): Promise<{ success: boolean; message?: string }> {
    if (!isSupabaseConfigured || !masterId) return { success: false, message: 'Sem conexão com o banco.' };
    if (c.description.trim().length < 3) return { success: false, message: 'Descreva a saída fixa.' };
    if (toCents(c.amount) <= 0) return { success: false, message: 'Informe o valor.' };
    if (!c.startDate) return { success: false, message: 'Informe quando começa.' };
    const row = { master_id: masterId, venue_id: c.venueId, description: c.description.trim(), supplier_name: c.supplier.trim() || null, amount: fromCents(toCents(c.amount)), frequency: 'mensal', day_of_month: Math.min(28, Math.max(1, c.day)), start_date: c.startDate, end_date: c.endDate || null, active: c.active, cost_nature: 'fixo', updated_at: new Date().toISOString() };
    const { error } = c.id
      ? await supabase.from('fin_recurrences').update(row).eq('id', c.id).eq('master_id', masterId)
      : await supabase.from('fin_recurrences').insert({ id: generateUuid(), ...row });
    if (error) return { success: false, message: error.message };
    return { success: true };
  },

  async deleteFixedCost(masterId: string, id: string): Promise<{ success: boolean; message?: string }> {
    if (!isSupabaseConfigured || !masterId) return { success: false, message: 'Sem conexão com o banco.' };
    // contas ainda a pagar deste modelo saem junto; o que ja foi pago fica no historico
    await supabase.from('fin_payables').update({ status: 'cancelado' }).eq('master_id', masterId).eq('recurrence_id', id).eq('status', 'pendente');
    const { error } = await supabase.from('fin_recurrences').delete().eq('id', id).eq('master_id', masterId);
    return error ? { success: false, message: error.message } : { success: true };
  },

  /** Gera as contas a pagar dos modelos mensais do mes atual e dos proximos 2 (sem duplicar). */
  async generateFixedPayables(masterId: string): Promise<number> {
    if (!isSupabaseConfigured || !masterId) return 0;
    const costs = (await this.listFixedCosts(masterId)).filter(c => c.active);
    if (!costs.length) return 0;
    const now = new Date();
    const months = [0, 1, 2].map(i => new Date(now.getFullYear(), now.getMonth() + i, 1));
    const { data: existing } = await supabase.from('fin_payables').select('recurrence_id, competence_date').eq('master_id', masterId).in('recurrence_id', costs.map(c => c.id)).neq('status', 'cancelado');
    const have = new Set((existing || []).map((e: any) => `${e.recurrence_id}|${String(e.competence_date).slice(0, 7)}`));
    const rows: any[] = [];
    for (const c of costs) for (const m of months) {
      const due = `${m.getFullYear()}-${String(m.getMonth() + 1).padStart(2, '0')}-${String(c.day).padStart(2, '0')}`;
      if (due < c.startDate || (c.endDate && due > c.endDate)) continue;
      if (have.has(`${c.id}|${due.slice(0, 7)}`)) continue;
      rows.push({ id: generateUuid(), master_id: masterId, venue_id: c.venueId, description: c.description, supplier_name: c.supplier || null, amount: c.amount, due_date: due, competence_date: due, recurrence_id: c.id, source: 'recorrencia', cost_nature: 'fixo' });
    }
    if (!rows.length) return 0;
    const { error } = await supabase.from('fin_payables').insert(rows);
    if (error) { console.warn('[financeService.generateFixedPayables]', error.message); return 0; }
    return rows.length;
  },

  /** Lanca uma saida (conta a pagar). Com paidOn, ja registra o pagamento. */
  async createPayable(params: { masterId: string; venueId: string | null; description: string; supplier?: string; amount: number; dueDate: string; paidOn?: string | null; by?: { id?: string; name?: string } }): Promise<{ success: boolean; message?: string }> {
    if (!isSupabaseConfigured || !params.masterId) return { success: false, message: 'Sem conexão com o banco.' };
    const cents = toCents(params.amount);
    if (params.description.trim().length < 3) return { success: false, message: 'Descreva a saída.' };
    if (cents <= 0) return { success: false, message: 'Informe o valor.' };
    if (!params.dueDate) return { success: false, message: 'Informe o vencimento.' };
    const id = generateUuid();
    const row = {
      id, master_id: params.masterId, venue_id: params.venueId, description: params.description.trim(), supplier_name: params.supplier?.trim() || null,
      amount: fromCents(cents), due_date: params.dueDate, competence_date: params.dueDate,
      created_by: params.by?.id && /^[0-9a-f-]{36}$/i.test(params.by.id) ? params.by.id : null,
    };
    const { error } = await supabase.from('fin_payables').insert(row);
    if (error) return { success: false, message: error.message };
    await audit(params.masterId, 'fin_payable', id, 'criada', null, row, params.by);
    return params.paidOn ? this.payPayable({ masterId: params.masterId, payableId: id, date: params.paidOn, by: params.by }) : { success: true };
  },

  /** Registra o pagamento do saldo em aberto de uma conta: passa de prevista para realizada. */
  async payPayable(params: { masterId: string; payableId: string; date: string; by?: { id?: string; name?: string } }): Promise<{ success: boolean; message?: string }> {
    if (!isSupabaseConfigured) return { success: false, message: 'Sem conexão com o banco.' };
    const { data: p } = await supabase.from('fin_payables').select('*').eq('id', params.payableId).eq('master_id', params.masterId).maybeSingle();
    if (!p || p.status === 'pago' || p.status === 'cancelado') return { success: false, message: 'Esta conta não está em aberto.' };
    const open = toCents(p.amount) - toCents(p.paid_amount);
    const { error } = await supabase.from('fin_transactions').insert({
      id: generateUuid(), master_id: params.masterId, venue_id: p.venue_id, direction: 'out', tx_date: params.date, kind: 'pagamento',
      gross_amount: fromCents(open), payable_id: p.id, category_id: p.category_id, description: p.description,
      created_by: params.by?.id && /^[0-9a-f-]{36}$/i.test(params.by.id) ? params.by.id : null,
    });
    if (error) return { success: false, message: error.message };
    const { error: upErr } = await supabase.from('fin_payables').update({ paid_amount: num(p.amount), status: 'pago' }).eq('id', p.id).eq('master_id', params.masterId);
    if (upErr) return { success: false, message: upErr.message };
    await audit(params.masterId, 'fin_payable', p.id, 'paga', { status: p.status }, { status: 'pago', date: params.date }, params.by);
    return { success: true };
  },

  /** Cancela uma saida lancada por engano (so sem pagamento). */
  async cancelPayable(params: { masterId: string; payableId: string; by?: { id?: string; name?: string } }): Promise<{ success: boolean; message?: string }> {
    if (!isSupabaseConfigured) return { success: false, message: 'Sem conexão com o banco.' };
    const { error } = await supabase.from('fin_payables').update({ status: 'cancelado' }).eq('id', params.payableId).eq('master_id', params.masterId).eq('status', 'pendente');
    if (error) return { success: false, message: error.message };
    await audit(params.masterId, 'fin_payable', params.payableId, 'cancelada', null, null, params.by);
    return { success: true };
  },

  /** Maquininhas cadastradas (a taxa por parcelas vem da tabela fee_table). */
  async getCardTerminals(masterId: string): Promise<Array<{ id: string; name: string; feeTable: Record<string, number> }>> {
    if (!isSupabaseConfigured || !masterId) return [];
    const { data, error } = await supabase.from('fin_card_terminals').select('id, name, fee_table').eq('master_id', masterId).eq('active', true).order('name');
    if (error) { console.warn('[financeService.getCardTerminals]', error.message); return []; }
    return (data || []).map((t: any) => ({ id: t.id, name: t.name, feeTable: (t.fee_table || {}) as Record<string, number> }));
  },

  /** Situacao financeira de cada contrato aprovado do Master (a etapa do funil financeiro e calculada na view). */
  async getContractSummaries(masterId: string, venueIds?: string[]): Promise<FinContractSummary[]> {
    if (!isSupabaseConfigured || !masterId) return [];
    let q = supabase.from('v_fin_contract_summary').select('*').eq('master_id', masterId);
    if (venueIds && venueIds.length) q = q.in('venue_id', venueIds);
    const { data, error } = await q.limit(2000);
    if (error) {
      console.warn('[financeService.getContractSummaries]', error.message);
      return [];
    }
    return (data || []).map(mapSummary);
  },

  /**
   * Move o contrato para uma etapa MANUAL do funil (negociacao ou cancelamento) ou o devolve ao automatico (stage = null).
   * Cancelamento exige motivo. O fluxo contabil do distrato (estorno, multa, devolucao) e a Fase 3B.
   */
  async setManualStage(params: { masterId: string; contractId: string; stage: FinManualStage | null; note?: string; by?: { id?: string; name?: string } }): Promise<{ success: boolean; message?: string }> {
    if (!isSupabaseConfigured) return { success: false, message: 'Sem conexão com o banco.' };
    const { masterId, contractId, stage } = params;
    if (stage === 'cancelamento' && (params.note || '').trim().length < 3) return { success: false, message: 'Informe o motivo do cancelamento.' };
    const { data: before } = await supabase.from('fin_contract_stage_overrides').select('manual_stage, note').eq('contract_id', contractId).eq('master_id', masterId).maybeSingle();
    if (stage === null) {
      const { error } = await supabase.from('fin_contract_stage_overrides').delete().eq('contract_id', contractId).eq('master_id', masterId);
      if (error) return { success: false, message: error.message };
    } else {
      const { error } = await supabase.from('fin_contract_stage_overrides').upsert({
        contract_id: contractId, master_id: masterId, manual_stage: stage, note: params.note || null,
        set_by: params.by?.id && /^[0-9a-f-]{36}$/i.test(params.by.id) ? params.by.id : null, set_by_name: params.by?.name || null, set_at: new Date().toISOString(),
      }, { onConflict: 'contract_id' });
      if (error) return { success: false, message: error.message };
    }
    await audit(masterId, 'fin_contract_stage', contractId, stage ? 'etapa_manual:' + stage : 'etapa_automatica', before, { stage, note: params.note || null }, params.by);
    return { success: true };
  },
  /** Dados do contrato para a ficha financeira (contrato aprovado, ja com parcelas). */
  async getContractForFinance(masterId: string, contractId: string): Promise<any | null> {
    if (!isSupabaseConfigured || !masterId || !contractId) return null;
    const { data } = await supabase.from('contracts')
      .select('id, contract_code, contract_title, event_date, guest_count, total_amount, entry_amount, signal_amount, payment_summary, package_name, sdr_name, closer_name, closed_at, handover_notes, venue_id, client_id, contact_id, client_snapshot, commercial_fields_snapshot, contract_file_url, payment_file_url, attachments, payment_terms, event_type')
      .eq('master_id', masterId).eq('id', contractId).maybeSingle();
    return data || null;
  },

  /** Ultima revisao do contrato (pendente, aprovada ou reprovada). */
  async getLatestReview(masterId: string, contractId: string): Promise<FinReview | null> {
    if (!isSupabaseConfigured || !masterId || !contractId) return null;
    const { data } = await supabase.from('fin_contract_reviews').select('*').eq('master_id', masterId).eq('contract_id', contractId).order('created_at', { ascending: false }).limit(1).maybeSingle();
    return data ? mapReview(data) : null;
  },

  /**
   * Envia o contrato homologado para o financeiro (idempotente: nao duplica se ja ha revisao pendente ou aprovada).
   * O plano de pagamento vem do contrato (payment_terms) e o financeiro pode ajusta-lo antes de aprovar.
   */
  async submitReview(params: { masterId: string; contractId: string; plan?: PaymentPlan | null }): Promise<{ created: boolean; reviewId?: string }> {
    if (!isSupabaseConfigured || !params.masterId || !params.contractId) return { created: false };
    const last = await this.getLatestReview(params.masterId, params.contractId);
    if (last && (last.status === 'pendente' || last.status === 'aprovado')) return { created: false, reviewId: last.id };
    let plan = params.plan ?? null;
    if (plan === undefined || plan === null) {
      const { data: c } = await supabase.from('contracts').select('payment_terms').eq('id', params.contractId).eq('master_id', params.masterId).maybeSingle();
      plan = parsePlan(c?.payment_terms);
    }
    const id = generateUuid();
    const { error } = await supabase.from('fin_contract_reviews').insert({
      id, master_id: params.masterId, contract_id: params.contractId, status: 'pendente',
      plan_snapshot: plan || { version: 1, items: [] }, plan_hash: planHash(plan),
    });
    if (error) { console.warn('[financeService.submitReview]', error.message); return { created: false }; }
    return { created: true, reviewId: id };
  },

  /** Revisoes pendentes de aprovacao, com os dados do contrato e do cliente para o card. */
  async getPendingReviews(masterId: string, venueIds?: string[]): Promise<Array<FinReview & { contract: any }>> {
    if (!isSupabaseConfigured || !masterId) return [];
    const { data: reviews } = await supabase.from('fin_contract_reviews').select('*').eq('master_id', masterId).eq('status', 'pendente').order('submitted_at', { ascending: true }).limit(1000);
    if (!reviews?.length) return [];
    const ids = reviews.map((r: any) => r.contract_id);
    const rows: any[] = [];
    for (let i = 0; i < ids.length; i += 100) {
      const { data } = await supabase.from('contracts')
        .select('id, contract_code, contract_title, event_date, guest_count, total_amount, entry_amount, venue_id, client_id, contact_id, client_snapshot, commercial_fields_snapshot, contract_file_url, payment_file_url, attachments, closer_name, sdr_name, event_type, handover_notes')
        .eq('master_id', masterId).in('id', ids.slice(i, i + 100));
      rows.push(...(data || []));
    }
    const byId = new Map(rows.map(r => [r.id, r]));
    return reviews
      .map((r: any) => ({ ...mapReview(r), contract: byId.get(r.contract_id) }))
      .filter(r => r.contract && (!venueIds?.length || venueIds.includes(r.contract.venue_id)));
  },

  async getReceivables(masterId: string, contractId: string): Promise<FinReceivable[]> {
    if (!isSupabaseConfigured || !masterId || !contractId) return [];
    const { data } = await supabase.from('fin_receivables').select('*').eq('master_id', masterId).eq('contract_id', contractId).order('due_date', { ascending: true, nullsFirst: false }).order('seq');
    return (data || []).map(mapReceivable);
  },

  /** Guarda o rascunho do plano na revisao (sem aprovar). */
  async saveDraftPlan(params: { masterId: string; reviewId: string; plan: PaymentPlan }): Promise<boolean> {
    const { error } = await supabase.from('fin_contract_reviews')
      .update({ plan_snapshot: params.plan, plan_hash: planHash(params.plan) }).eq('id', params.reviewId).eq('master_id', params.masterId).eq('status', 'pendente');
    return !error;
  },

  /**
   * APROVA: valida o plano (soma = total, datas completas), cria as parcelas a receber, reconhece a receita na data da festa
   * e grava historico. Se o plano foi editado pelo financeiro, ele vira o plano oficial do contrato (payment_terms).
   * Parcelas ja vencidas geram UMA tarefa (sem responsavel e sem data) para conferir comprovantes e dar baixa retroativa.
   */
  async approveReview(params: { masterId: string; reviewId: string; contractId: string; plan: PaymentPlan; reviewer: { id?: string; name?: string } }): Promise<{ success: boolean; message?: string; receivables?: number }> {
    if (!isSupabaseConfigured) return { success: false, message: 'Sem conexão com o banco.' };
    const { masterId, contractId, reviewId, reviewer } = params;
    const { data: c } = await supabase.from('contracts')
      .select('id, venue_id, contract_title, contract_code, total_amount, event_date, client_id, contact_id, payment_terms, commercial_fields_snapshot')
      .eq('id', contractId).eq('master_id', masterId).maybeSingle();
    if (!c) return { success: false, message: 'Contrato não encontrado.' };

    const v = validatePlan(params.plan, num(c.total_amount), { requireDates: true, hasEventDate: Boolean(c.event_date), eventDate: c.event_date });
    if (!v.ok) return { success: false, message: v.errors[0] };

    const { count } = await supabase.from('fin_receivables').select('id', { count: 'exact', head: true }).eq('master_id', masterId).eq('contract_id', contractId);
    if ((count || 0) > 0) return { success: false, message: 'Este contrato já tem parcelas geradas.' };

    const rows = expandPlan(params.plan, { eventDate: c.event_date, totalAmount: num(c.total_amount) }).map(r => ({
      id: generateUuid(), master_id: masterId, venue_id: c.venue_id, contract_id: contractId, client_id: c.client_id, contact_id: c.contact_id,
      kind: r.kind, seq: r.seq, total_seq: r.totalSeq, due_date: r.dueDate, due_rule: r.dueRule, amount: r.amount,
      payment_method: r.paymentMethod || null, installments: r.installments || null, terminal_id: r.terminalId || null,
      competence_date: c.event_date || null, source: isImportedContract(c.commercial_fields_snapshot) ? 'importacao' : 'plano_contrato',
      import_key: `plano:${contractId}:${r.kind}:${r.seq}`, created_by: reviewer.id && /^[0-9a-f-]{36}$/i.test(reviewer.id) ? reviewer.id : null,
    }));
    // o plano pode repetir tipo e número (ex.: duas entradas): a chave de importação precisa ser única
    const seen: Record<string, number> = {};
    for (const r of rows) {
      const key = r.import_key;
      seen[key] = (seen[key] || 0) + 1;
      if (seen[key] > 1) r.import_key = `${key}:${seen[key]}`;
    }
    const { error: recErr } = await supabase.from('fin_receivables').insert(rows);
    if (recErr) return { success: false, message: 'Não foi possível criar as parcelas: ' + recErr.message };

    // receita por competencia (data da festa)
    if (c.event_date) {
      await supabase.from('fin_revenue_recognition').insert({ master_id: masterId, venue_id: c.venue_id, contract_id: contractId, competence_date: c.event_date, amount: num(c.total_amount), kind: 'evento' });
    }

    // plano final vira o plano oficial do contrato (guardando o que existia no historico)
    const signalCents = rows.filter(r => r.kind === 'sinal').reduce((a, r) => a + toCents(r.amount), 0);
    const entryCents = rows.filter(r => r.kind === 'entrada').reduce((a, r) => a + toCents(r.amount), 0);
    const finalPlan: PaymentPlan = { ...params.plan, source: 'financeiro' };
    await supabase.from('contracts').update({
      payment_terms: finalPlan, signal_amount: fromCents(signalCents), entry_amount: fromCents(entryCents),
      balance_amount: Math.max(0, num(c.total_amount) - fromCents(signalCents + entryCents)),
      payment_summary: describePlan(finalPlan, num(c.total_amount)) || null, updated_at: new Date().toISOString(),
    }).eq('id', contractId).eq('master_id', masterId);
    await audit(masterId, 'contract_payment_plan', contractId, 'aprovado', parsePlan(c.payment_terms), finalPlan, reviewer);

    await supabase.from('fin_contract_reviews').update({
      status: 'aprovado', plan_snapshot: finalPlan, plan_hash: planHash(finalPlan),
      reviewer_id: reviewer.id && /^[0-9a-f-]{36}$/i.test(reviewer.id) ? reviewer.id : null, reviewer_name: reviewer.name || null, reviewed_at: new Date().toISOString(),
    }).eq('id', reviewId).eq('master_id', masterId);

    // parcelas vencidas: uma tarefa livre para dar baixa retroativa
    const today = new Date().toISOString().split('T')[0];
    const overdue = rows.filter(r => r.due_date && r.due_date < today);
    if (overdue.length) {
      try {
        await taskService.upsert({
          id: generateUuid(), databaseId: 'default_collabs', venueId: c.venue_id || undefined, masterId,
          title: `Conferir comprovantes e dar baixa: ${c.contract_title}`,
          description: `- ${overdue.length} ${overdue.length === 1 ? 'parcela com vencimento já passado' : 'parcelas com vencimento já passado'} neste contrato. Conferir os comprovantes e registrar as baixas retroativas.`,
          priority: 'medium', status: 'todo', dueDate: today, assignedToIds: [], createdByName: 'Financeiro',
          customProperties: { masterId, clientId: c.client_id, contractId, contactId: c.contact_id, leadName: c.contract_title, clientName: c.contract_title, origem: 'financeiro_baixa_retroativa', sector: 'financeiro', semResponsavel: true },
        } as any, masterId);
      } catch (e) { console.warn('[financeService.approveReview] tarefa de baixa retroativa', e); }
    }
    return { success: true, receivables: rows.length };
  },

  /**
   * REPROVA: o contrato volta ao Closer com o motivo (tarefa urgente). Contratos importados nao podem ser reprovados:
   * o financeiro confere e ajusta o plano, depois aprova.
   */
  async rejectReview(params: { masterId: string; reviewId: string; contractId: string; reason: string; reviewer: { id?: string; name?: string } }): Promise<{ success: boolean; message?: string }> {
    if (!isSupabaseConfigured) return { success: false, message: 'Sem conexão com o banco.' };
    const reason = params.reason.trim();
    if (reason.length < 3) return { success: false, message: 'Informe o motivo da reprovação.' };
    const { data: c } = await supabase.from('contracts')
      .select('id, venue_id, contract_title, contract_code, closer_id, closer_name, origin_lead_id, commercial_fields_snapshot')
      .eq('id', params.contractId).eq('master_id', params.masterId).maybeSingle();
    if (!c) return { success: false, message: 'Contrato não encontrado.' };
    if (isImportedContract(c.commercial_fields_snapshot)) return { success: false, message: 'Contrato importado não pode ser reprovado: ajuste o plano de pagamento e aprove.' };

    const { error } = await supabase.from('fin_contract_reviews').update({
      status: 'reprovado', reason, reviewer_id: params.reviewer.id && /^[0-9a-f-]{36}$/i.test(params.reviewer.id) ? params.reviewer.id : null,
      reviewer_name: params.reviewer.name || null, reviewed_at: new Date().toISOString(),
    }).eq('id', params.reviewId).eq('master_id', params.masterId);
    if (error) return { success: false, message: error.message };
    await audit(params.masterId, 'contract_payment_plan', params.contractId, 'reprovado', null, { reason }, params.reviewer);
    // Fluxo novo: o contrato volta para "Pendente" com o recado do financeiro (o closer ajusta e reenvia)
    await supabase.from('contracts').update({
      fill_stage: 'pendente', finance_message: reason, finance_message_at: new Date().toISOString(), updated_at: new Date().toISOString(),
    }).eq('id', params.contractId).eq('master_id', params.masterId).eq('approval_status', 'pending_approval');
    if (c.origin_lead_id) {
      const { data: ld } = await supabase.from('leads').select('custom_field_values').eq('id', c.origin_lead_id).eq('master_id', params.masterId).maybeSingle();
      if (ld) await supabase.from('leads').update({ custom_field_values: { ...(ld.custom_field_values || {}), closingStatus: 'em_fechamento' } }).eq('id', c.origin_lead_id).eq('master_id', params.masterId);
    }

    try {
      const dueDate = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString().split('T')[0];
      await taskService.upsert({
        id: generateUuid(), databaseId: 'default_collabs', venueId: c.venue_id || undefined,
        leadId: c.origin_lead_id || undefined, masterId: params.masterId,
        title: `Ajustar plano de pagamento ${c.contract_code}: ${reason.slice(0, 60)}`,
        description: `O financeiro reprovou o plano de pagamento do contrato ${c.contract_code} (${c.contract_title || ''}).\nMotivo: ${reason}\nReprovado por: ${params.reviewer.name || 'Financeiro'}.\nCorrija o plano de pagamento e reenvie.`,
        priority: 'urgent', status: 'todo', dueDate,
        assignedToIds: c.closer_id && /^[0-9a-f-]{36}$/i.test(c.closer_id) ? [c.closer_id] : [],
        createdByName: params.reviewer.name || 'Financeiro',
        customProperties: { masterId: params.masterId, contractCode: c.contract_code, rejectionReason: reason, source: 'finance_plan_rejection', sector: 'comercial' },
      } as any, params.masterId);
    } catch (e) { console.warn('[financeService.rejectReview] tarefa ao closer', e); }
    return { success: true };
  },

  /**
   * Baixa de uma parcela: valor BRUTO pago, data, meio. No cartao, a taxa (%) gera o liquido e o calendario de liquidacao
   * (cada parcela do cartao cai liquida em seu mes). Atualiza o status da parcela (parcial ou pago).
   */
  /**
   * Edita o plano de um contrato já aprovado: parcelas com pagamento ficam como estão; as sem pagamento (pendente ou a avaliar)
   * são refeitas a partir do plano novo. Vencida e sem pagamento entra como "a avaliar" (sem informação). Grava auditoria.
   */
  async replacePlan(params: { masterId: string; contractId: string; plan: PaymentPlan; by?: { id?: string; name?: string } }): Promise<{ success: boolean; message?: string }> {
    if (!isSupabaseConfigured) return { success: false, message: 'Sem conexão com o banco.' };
    const { masterId, contractId, plan } = params;
    const { data: c } = await supabase.from('contracts').select('id, venue_id, total_amount, event_date, client_id, contact_id, payment_terms, commercial_fields_snapshot')
      .eq('id', contractId).eq('master_id', masterId).maybeSingle();
    if (!c) return { success: false, message: 'Contrato não encontrado.' };
    const v = validatePlan(plan, num(c.total_amount), { requireDates: true, hasEventDate: Boolean(c.event_date), eventDate: c.event_date });
    if (!v.ok) return { success: false, message: v.errors[0] };
    const { data: current } = await supabase.from('fin_receivables').select('id, kind, seq, status, paid_amount, amount, due_date, payment_url').eq('master_id', masterId).eq('contract_id', contractId).neq('source', 'upsell');
    const rows = (current || []) as any[];
    const kept = rows.filter(r => toCents(r.paid_amount) > 0 || !['pendente', 'a_avaliar'].includes(r.status));
    const drop = rows.filter(r => !kept.includes(r));
    const today = new Date().toLocaleDateString('en-CA');
    const keptKey = new Set(kept.filter(r => ['pago', 'parcial'].includes(r.status)).map(r => `${r.kind}:${r.seq}`));
    const fresh = expandPlan(plan, { eventDate: c.event_date, totalAmount: num(c.total_amount) })
      .filter(r => !keptKey.has(`${r.kind}:${r.seq}`))
      .map(r => ({
        id: generateUuid(), master_id: masterId, venue_id: c.venue_id, contract_id: contractId, client_id: c.client_id, contact_id: c.contact_id,
        kind: r.kind, seq: r.seq, total_seq: r.totalSeq, due_date: r.dueDate, due_rule: r.dueRule, amount: r.amount,
        status: r.dueDate && r.dueDate < today ? 'a_avaliar' : 'pendente',
        payment_method: r.paymentMethod || null, installments: r.installments || null, terminal_id: r.terminalId || null,
        competence_date: c.event_date || null, source: isImportedContract(c.commercial_fields_snapshot) ? 'importacao' : 'plano_contrato',
        import_key: `plano:${contractId}:${r.kind}:${r.seq}:${Date.now()}`,
        payment_url: drop.find(o => o.kind === r.kind && o.seq === r.seq && toCents(o.amount) === toCents(r.amount) && (o.due_date || null) === (r.dueDate || null))?.payment_url || null,
      }));
    if (drop.length) {
      const { error } = await supabase.from('fin_receivables').delete().eq('master_id', masterId).in('id', drop.map(r => r.id));
      if (error) return { success: false, message: 'Não foi possível trocar as parcelas: ' + error.message };
    }
    if (fresh.length) {
      const { error } = await supabase.from('fin_receivables').insert(fresh);
      if (error) return { success: false, message: 'Não foi possível criar as parcelas: ' + error.message };
    }
    const finalPlan: PaymentPlan = { ...plan, source: 'financeiro' };
    const exp = expandPlan(finalPlan, { eventDate: c.event_date, totalAmount: num(c.total_amount) });
    const signalCents = exp.filter(r => r.kind === 'sinal').reduce((a, r) => a + toCents(r.amount), 0);
    const entryCents = exp.filter(r => r.kind === 'entrada').reduce((a, r) => a + toCents(r.amount), 0);
    await supabase.from('contracts').update({
      payment_terms: finalPlan, signal_amount: fromCents(signalCents), entry_amount: fromCents(entryCents),
      balance_amount: Math.max(0, num(c.total_amount) - fromCents(signalCents + entryCents)),
      payment_summary: describePlan(finalPlan, num(c.total_amount)) || null, updated_at: new Date().toISOString(),
    }).eq('id', contractId).eq('master_id', masterId);
    await audit(masterId, 'contract_payment_plan', contractId, 'editado', parsePlan(c.payment_terms), finalPlan, params.by);
    return { success: true, message: `${fresh.length} parcela(s) refeitas; ${kept.length} com pagamento mantida(s).` };
  },

  /** Baixas (recebimentos) das parcelas do contrato: quem deu a baixa e quando. */
  async getReceivableTransactions(masterId: string, contractId: string): Promise<Array<{ id: string; receivableId: string; date: string; amount: number; interest: number; createdBy: string | null }>> {
    if (!isSupabaseConfigured || !masterId || !contractId) return [];
    const { data } = await supabase.from('fin_transactions').select('id, receivable_id, tx_date, gross_amount, interest_amount, created_by')
      .eq('master_id', masterId).eq('contract_id', contractId).eq('direction', 'in').order('tx_date', { ascending: true });
    return (data || []).map((t: any) => ({ id: t.id, receivableId: t.receivable_id, date: t.tx_date, amount: Number(t.gross_amount || 0), interest: Number(t.interest_amount || 0), createdBy: t.created_by || null }));
  },

  /** Ajusta valor e/ou vencimento de uma parcela (e a data da última baixa, quando foi paga em outra data). Grava auditoria. */
  async updateReceivable(params: { masterId: string; receivableId: string; amount?: number; dueDate?: string | null; paymentDate?: string | null; transactionId?: string | null; by?: { id?: string; name?: string } }): Promise<{ success: boolean; message?: string }> {
    if (!isSupabaseConfigured) return { success: false, message: 'Sem conexão com o banco.' };
    const { data: r } = await supabase.from('fin_receivables').select('*').eq('id', params.receivableId).eq('master_id', params.masterId).maybeSingle();
    if (!r) return { success: false, message: 'Parcela não encontrada.' };
    const patch: Record<string, unknown> = {};
    if (params.amount !== undefined) {
      if (!(params.amount > 0)) return { success: false, message: 'Informe um valor maior que zero.' };
      if (toCents(params.amount) < toCents(r.paid_amount)) return { success: false, message: 'O valor não pode ser menor do que já foi pago.' };
      patch.amount = fromCents(toCents(params.amount));
      if (toCents(r.paid_amount) > 0) patch.status = toCents(r.paid_amount) >= toCents(params.amount) ? 'pago' : 'parcial';
    }
    if (params.dueDate !== undefined) patch.due_date = params.dueDate || null;
    if (Object.keys(patch).length) {
      const { error } = await supabase.from('fin_receivables').update(patch).eq('id', r.id).eq('master_id', params.masterId);
      if (error) return { success: false, message: error.message };
    }
    if (params.paymentDate && params.transactionId) {
      const { error } = await supabase.from('fin_transactions').update({ tx_date: params.paymentDate }).eq('id', params.transactionId).eq('master_id', params.masterId);
      if (error) return { success: false, message: error.message };
    }
    await audit(params.masterId, 'receivable', r.id, 'editada', { amount: r.amount, due_date: r.due_date }, { ...patch, payment_date: params.paymentDate || undefined }, params.by);
    return { success: true };
  },

  /** Link de pagamento da parcela (vazio apaga). */
  async setPaymentUrl(params: { masterId: string; receivableId: string; url: string; by?: { id?: string; name?: string } }): Promise<{ success: boolean; message?: string }> {
    if (!isSupabaseConfigured) return { success: false, message: 'Sem conexão com o banco.' };
    const typed = params.url.trim();
    const url = !typed ? null : /^https?:\/\//i.test(typed) ? typed : `https://${typed}`;
    const { data, error } = await supabase.from('fin_receivables').update({ payment_url: url }).eq('id', params.receivableId).eq('master_id', params.masterId).select('id');
    if (error || !data?.length) return { success: false, message: error?.message || 'Parcela não encontrada.' };
    await audit(params.masterId, 'receivable', params.receivableId, 'link_pagamento', null, { payment_url: url }, params.by);
    return { success: true };
  },

  /** Muda o valor de uma parcela e acerta a diferença nas últimas parcelas em aberto (o total do contrato não muda). */
  async adjustInstallment(params: { masterId: string; contractId: string; receivableId: string; amount: number; dueDate?: string | null; paymentDate?: string | null; transactionId?: string | null; by?: { id?: string; name?: string } }): Promise<{ success: boolean; message?: string }> {
    const rows = await this.getReceivables(params.masterId, params.contractId);
    const { changes } = planRebalance(rows, params.receivableId, params.amount);
    const main = await this.updateReceivable(params);
    if (!main.success) return main;
    for (const ch of changes) {
      const before = rows.find(r => r.id === ch.id);
      const patch = ch.status === 'cancelado' ? { status: 'cancelado' } : { amount: ch.amount, ...(ch.status ? { status: ch.status } : {}) };
      const { error } = await supabase.from('fin_receivables').update(patch).eq('id', ch.id).eq('master_id', params.masterId).eq('contract_id', params.contractId);
      if (error) return { success: false, message: error.message };
      await audit(params.masterId, 'receivable', ch.id, 'redistribuida', { amount: before?.amount, status: before?.status }, patch, params.by);
    }
    return { success: true };
  },

  /** Parcela "a avaliar" conferida como NÃO paga: volta para pendente (entra no atraso e na cobrança normal). */
  async markReceivableUnpaid(params: { masterId: string; receivableId: string; by?: { id?: string; name?: string } }): Promise<{ success: boolean; message?: string }> {
    if (!isSupabaseConfigured) return { success: false, message: 'Sem conexão com o banco.' };
    const { data, error } = await supabase.from('fin_receivables').update({ status: 'pendente' })
      .eq('id', params.receivableId).eq('master_id', params.masterId).eq('status', 'a_avaliar').select('id');
    if (error) return { success: false, message: error.message };
    if (!data || !data.length) return { success: false, message: 'Esta parcela já foi avaliada.' };
    await audit(params.masterId, 'receivable', params.receivableId, 'avaliada_nao_paga', { status: 'a_avaliar' }, { status: 'pendente' }, params.by);
    return { success: true };
  },

  async registerPayment(params: {
    masterId: string; receivableId: string; amount: number; date: string; method?: string;
    /** Juros e multa recebidos além da parcela: entram no caixa e não abatem o saldo. */
    interest?: number;
    feePct?: number; installments?: number; terminalId?: string; settlementDays?: number; proofUrl?: string; description?: string; by?: { id?: string; name?: string };
  }): Promise<{ success: boolean; message?: string }> {
    if (!isSupabaseConfigured) return { success: false, message: 'Sem conexão com o banco.' };
    const { data: r } = await supabase.from('fin_receivables').select('*').eq('id', params.receivableId).eq('master_id', params.masterId).maybeSingle();
    if (!r) return { success: false, message: 'Parcela não encontrada.' };
    const grossCents = toCents(params.amount);
    if (grossCents <= 0) return { success: false, message: 'Informe o valor pago.' };
    const openCents = toCents(r.amount) - toCents(r.paid_amount);
    if (grossCents > openCents + 1) return { success: false, message: 'O valor pago é maior que o saldo da parcela.' };
    const isCard = (params.method || r.payment_method) === 'cartao_credito';
    const interestCents = Math.max(0, toCents(params.interest || 0));
    const receivedCents = grossCents + interestCents;
    const feeCents = isCard ? Math.round(receivedCents * (Number(params.feePct) || 0) / 100) : 0;

    const txId = generateUuid();
    const { error: txErr } = await supabase.from('fin_transactions').insert({
      id: txId, master_id: params.masterId, venue_id: r.venue_id, direction: 'in', tx_date: params.date, kind: 'recebimento',
      gross_amount: fromCents(receivedCents), ...(interestCents ? { interest_amount: fromCents(interestCents) } : {}), fee_amount: fromCents(feeCents), method: params.method || r.payment_method || null,
      receivable_id: r.id, contract_id: r.contract_id, terminal_id: params.terminalId || r.terminal_id || null,
      installments: isCard ? (params.installments || r.installments || 1) : null, proof_url: params.proofUrl || null, description: params.description || null,
      created_by: params.by?.id && /^[0-9a-f-]{36}$/i.test(params.by.id) ? params.by.id : null,
    });
    if (txErr) return { success: false, message: txErr.message };

    if (isCard) {
      const n = Math.max(1, params.installments || r.installments || 1);
      const settleDays = params.settlementDays || 30;
      const grossEach = Math.floor(receivedCents / n);
      const feeEach = Math.floor(feeCents / n);
      const settlements = Array.from({ length: n }, (_, i) => {
        const d = new Date(`${params.date}T12:00:00Z`);
        d.setUTCDate(d.getUTCDate() + settleDays * (i + 1));
        const lastG = receivedCents - grossEach * (n - 1);
        const lastF = feeCents - feeEach * (n - 1);
        return { master_id: params.masterId, transaction_id: txId, seq: i + 1, total_seq: n, expected_date: d.toISOString().split('T')[0],
          gross_part: fromCents(i === n - 1 ? lastG : grossEach), fee_part: fromCents(i === n - 1 ? lastF : feeEach) };
      });
      await supabase.from('fin_card_settlements').insert(settlements);
    }

    const newPaid = toCents(r.paid_amount) + grossCents;
    const status = newPaid >= toCents(r.amount) - 1 ? 'pago' : 'parcial';
    await supabase.from('fin_receivables').update({ paid_amount: fromCents(newPaid), status }).eq('id', r.id).eq('master_id', params.masterId);
    await audit(params.masterId, 'fin_receivable', r.id, 'baixa', { paid_amount: r.paid_amount, status: r.status }, { paid_amount: fromCents(newPaid), status, gross: fromCents(receivedCents), interest: fromCents(interestCents), fee: fromCents(feeCents) }, params.by);
    return { success: true };
  },
};
