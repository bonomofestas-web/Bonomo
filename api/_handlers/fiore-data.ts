import { db } from './mcp-scope.js';

/**
 * Motor de leitura do Fiore: o agente consulta os dados da conta como o dono veria, sem escrever SQL.
 * Isolamento: master_id e as unidades do vínculo são aplicados AQUI, nunca por parâmetro do agente.
 * Fora do alcance por regra: conteúdo de conversas (texto das mensagens), tokens, senhas e chaves.
 */

export interface DataCtx { masterId: string; venueIds: string[] | null }
export class DataError extends Error {}

type Kind = 'text' | 'num' | 'date' | 'ts' | 'bool';
interface Col { n: string; k: Kind; d?: string }
/**
 * scope:
 *  - master: filtra master_id (e venue_id quando a pessoa vê só algumas unidades)
 *  - venue_only: não tem master_id; filtra por unidades da conta (venue_id in ...)
 *  - master_only: tem master_id mas nenhuma unidade; some para quem vê só algumas unidades
 *  - lead: filtra master_id e, para quem vê só algumas unidades, pelos leads dessas unidades
 *  - funnel: filtra master_id e, para quem vê só algumas unidades, pelos funis dessas unidades
 */
interface DS {
  label: string; desc: string; table: string; scope: 'master' | 'venue_only' | 'master_only' | 'lead' | 'funnel';
  date: string; cols: Col[]; defaultFilter?: Record<string, string>; finance?: boolean; cap?: number;
}

const t = (n: string, d?: string): Col => ({ n, k: 'text', d });
const nm = (n: string, d?: string): Col => ({ n, k: 'num', d });
const dt = (n: string, d?: string): Col => ({ n, k: 'date', d });
const ts = (n: string, d?: string): Col => ({ n, k: 'ts', d });
const bl = (n: string, d?: string): Col => ({ n, k: 'bool', d });

export const DATASETS: Record<string, DS> = {
  leads: {
    label: 'Leads', desc: 'Todos os leads do funil comercial (um por pessoa/oportunidade).', table: 'leads', scope: 'master', date: 'created_at',
    cols: [t('id'), t('code', 'Código LEAD-XXXX'), t('name', 'Nome do lead'), t('venue_id'), t('funnel_id'), t('entry_funnel_id', 'Funil em que o lead entrou'), t('stage', 'Etapa (id)'),
      t('sdr_name'), t('closer_name'), t('source_name', 'Origem'), t('sub_source'), t('temperature'), t('mql_level'), nm('mql_score'), t('event_type'), dt('event_date'), dt('party_date'),
      nm('estimated_guests'), nm('estimated_budget'), nm('deal_value', 'Valor fechado'), t('package_sold'), dt('contract_date'), ts('contract_signed_at'), t('desired_period'), t('interest_service'),
      t('loss_reason'), t('rejection_reason'), bl('is_client'), bl('is_archived'), t('post_sale_step'), t('first_attendant_name', 'Quem atendeu primeiro'), bl('first_attendant_is_agent', 'Primeiro atendimento foi Avatar de IA'),
      ts('first_attendant_at'), ts('created_at', 'Entrada do lead'), ts('funnel_entered_at', 'Entrada na etapa atual'), ts('last_interaction_at'), ts('last_message_at'), t('last_message_direction'),
      nm('unread_count'), t('created_by_name'), t('neighborhood'), t('urgency_level'), t('payment_method'), nm('down_payment'), nm('installments'), t('import_batch_id')],
  },
  stage_history: {
    label: 'Histórico de etapas', desc: 'Cada passagem de um lead por uma etapa do funil (quem moveu e quando).', table: 'lead_stage_history', scope: 'funnel', date: 'entered_at',
    cols: [t('id'), t('lead_id'), t('funnel_id'), t('stage_id'), t('stage_name'), ts('entered_at'), ts('left_at'), t('moved_by_name')],
  },
  appointments: {
    label: 'Agendamentos', desc: 'Visitas, degustações e demais compromissos agendados, com o responsável.', table: 'appointments', scope: 'venue_only', date: 'date',
    cols: [t('id'), t('title'), t('category', 'Tipo: visita, degustação, cerimonial...'), dt('date', 'Data do agendamento'), t('time'), t('status'), t('venue_id'), t('lead_id'), t('lead_name'),
      t('responsible_name', 'Responsável'), t('responsible_role'), t('commitment_type'), nm('pax'), t('location'), ts('created_at', 'Quando foi marcado')],
  },
  messages: {
    label: 'Mensagens (só contagem)', desc: 'Atividades de contato do WhatsApp. Só metadados: o texto das conversas NÃO está disponível. direction = enviada/recebida.', table: 'lead_activities', scope: 'lead', date: 'timestamp',
    cap: 60000, defaultFilter: { type: 'contact' },
    cols: [t('id'), t('lead_id'), t('type'), t('author_name', 'Quem enviou (atendente)'), t('channel_name', 'Número/canal'), t('status'), t('message_type'), ts('timestamp')],
  },
  contracts: {
    label: 'Contratos', desc: 'Contratos fechados e em aprovação, com SDR, closer e valores. Para vendas por data use date_field closed_at (data do fechamento) ou approved_at; created_at é a data de cadastro no sistema.', table: 'contracts', scope: 'master', date: 'created_at',
    cols: [t('id'), t('contract_code'), t('venue_id'), t('event_type'), t('event_title'), dt('event_date'), nm('guest_count'), t('package_name'), nm('total_amount'), nm('entry_amount'), nm('signal_amount'), nm('balance_amount'),
      t('sdr_name'), t('closer_name'), t('approval_status'), t('approved_by_name'), ts('approved_at'), ts('submitted_at'), dt('closed_at'), t('rejection_reason'), t('source_id'), t('lead_id'), ts('created_at')],
  },
  proposals: {
    label: 'Propostas', desc: 'Propostas enviadas, com status, valores e motivo de perda.', table: 'proposals', scope: 'master', date: 'created_at',
    cols: [t('id'), t('proposal_code'), t('venue_id'), t('lead_id'), t('event_type'), dt('event_date'), nm('guest_count'), t('package_name'), nm('total_amount'), t('status'), t('lost_reason'), t('source'),
      dt('proposal_date'), dt('valid_until'), ts('converted_at'), t('closer_name'), t('sdr_name'), t('created_by_name'), ts('created_at')],
  },
  event_schedules: {
    label: 'Agenda de eventos', desc: 'Eventos reservados/agendados nas unidades (ocupação de datas).', table: 'event_schedules', scope: 'master', date: 'event_date',
    cols: [t('id'), t('venue_id'), t('contract_id'), t('title'), t('event_type'), dt('event_date'), t('shift'), t('start_time'), t('end_time'), nm('guest_count'), t('status'), bl('blocks_venue_day'), t('created_by_name'), ts('created_at')],
  },
  events: {
    label: 'Eventos das unidades', desc: 'Eventos cadastrados na agenda das unidades.', table: 'venue_events', scope: 'master', date: 'event_date',
    cols: [t('id'), t('venue_id'), t('client_name'), t('title'), t('event_type'), dt('event_date'), t('start_time'), t('end_time'), nm('guest_count'), t('status'), bl('blocks_venue_day'), ts('created_at')],
  },
  tasks: {
    label: 'Tarefas da equipe', desc: 'Tarefas do sistema (workspace), com prazo, status e responsável.', table: 'admin_tasks', scope: 'master', date: 'created_at',
    cols: [t('id'), t('title'), t('status'), t('priority'), t('type'), dt('due_date'), t('due_time'), t('venue_id'), t('lead_id'), t('created_by_name'), ts('created_at'), ts('completed_at')],
  },
  contacts: {
    label: 'Contatos', desc: 'Central de contatos (pessoas únicas). Sem CPF/RG.', table: 'contacts', scope: 'master', date: 'created_at',
    cols: [t('id'), t('code'), t('name'), t('city'), t('neighborhood'), t('state'), bl('is_supplier'), bl('is_collaborator'), t('owner_venue_id'), ts('created_at')],
  },
  campaigns: {
    label: 'Campanhas de follow-up', desc: 'Campanhas de follow-up automático (não inclui o texto das mensagens).', table: 'followup_campaigns', scope: 'funnel', date: 'created_at',
    cols: [t('id'), t('name'), t('status'), t('pause_reason'), t('funnel_id'), t('agent_id'), t('created_by_name'), ts('created_at'), ts('started_at'), ts('finished_at')],
  },
  followup_targets: {
    label: 'Alvos de follow-up', desc: 'Leads dentro das campanhas de follow-up e seu andamento.', table: 'followup_targets', scope: 'lead', date: 'created_at',
    cols: [t('id'), t('campaign_id'), t('lead_id'), t('status'), t('reason'), nm('steps_sent'), ts('last_sent_at'), ts('replied_at'), ts('created_at')],
  },
  agent_queue: {
    label: 'Atendimento dos Avatares de IA', desc: 'Fila e execuções dos Avatares de IA nos leads (quando atenderam, quanto demorou, erros).', table: 'agent_queue', scope: 'master_only', date: 'first_message_at',
    cols: [t('id'), t('agent_id'), t('lead_id'), t('status'), nm('attempts'), t('kind'), t('error'), ts('first_message_at'), ts('started_at'), ts('finished_at')],
  },
  goals: {
    label: 'Metas (períodos)', desc: 'Metas por unidade e período: faturamento, fechamentos, agendamentos, taxas.', table: 'goal_periods', scope: 'master', date: 'starts_on',
    cols: [t('id'), t('venue_id'), t('kind'), dt('starts_on'), dt('ends_on'), t('status'), nm('revenue_target'), nm('closings_target'), nm('appointments_target'), nm('attendance_rate_target'), nm('scheduling_rate_target'), nm('closing_rate_target')],
  },
  goal_results: {
    label: 'Resultados de metas', desc: 'Meta x realizado por pessoa/unidade e métrica.', table: 'goal_results', scope: 'master', date: 'starts_on',
    cols: [t('id'), t('venue_id'), t('period_id'), t('scope'), t('collaborator_name'), t('metric'), dt('starts_on'), dt('ends_on'), nm('target_value'), nm('actual_value'), nm('pct'), t('outcome')],
  },
  surveys: {
    label: 'Pesquisas respondidas', desc: 'Envios e respostas de pesquisas (sem o conteúdo das respostas).', table: 'survey_responses', scope: 'master_only', date: 'created_at',
    cols: [t('id'), t('survey_id'), t('lead_id'), t('status'), t('sent_by_name'), ts('sent_at'), ts('completed_at'), ts('created_at')],
  },
  receivables: {
    label: 'Financeiro: recebíveis', desc: 'Parcelas a receber dos contratos (vencimento, valor, pago, status).', table: 'fin_receivables', scope: 'master', date: 'due_date', finance: true,
    cols: [t('id'), t('venue_id'), t('contract_id'), t('kind'), nm('seq'), nm('total_seq'), dt('due_date'), nm('amount'), nm('paid_amount'), t('status'), t('payment_method'), nm('installments'), dt('competence_date'), ts('created_at')],
  },
  payables: {
    label: 'Financeiro: contas a pagar', desc: 'Contas a pagar a fornecedores (vencimento, valor, pago, categoria).', table: 'fin_payables', scope: 'master', date: 'due_date', finance: true,
    cols: [t('id'), t('venue_id'), t('supplier_name'), t('category_id'), t('cost_nature'), t('description'), dt('competence_date'), dt('due_date'), nm('amount'), nm('paid_amount'), t('status'), t('source'), ts('created_at')],
  },
  transactions: {
    label: 'Financeiro: movimentações de caixa', desc: 'Entradas e saídas realizadas (data, valor bruto/líquido, forma de pagamento).', table: 'fin_transactions', scope: 'master', date: 'tx_date', finance: true,
    cols: [t('id'), t('venue_id'), t('account_id'), t('direction', 'in = entrada, out = saída'), dt('tx_date'), t('kind'), nm('gross_amount'), nm('fee_amount'), nm('net_amount'), t('method'), nm('installments'), t('description'), t('category_id'), t('contract_id'), ts('reconciled_at')],
  },
  fin_accounts: {
    label: 'Financeiro: contas bancárias/caixas', desc: 'Contas financeiras da conta (saldo inicial).', table: 'fin_accounts', scope: 'master', date: 'created_at', finance: true,
    cols: [t('id'), t('venue_id'), t('name'), t('kind'), t('bank'), nm('initial_balance'), bl('active'), ts('created_at')],
  },
  fin_categories: {
    label: 'Financeiro: categorias', desc: 'Plano de categorias (receitas/despesas).', table: 'fin_categories', scope: 'master_only', date: 'created_at', finance: true,
    cols: [t('id'), t('parent_id'), t('name'), t('kind'), t('cost_nature'), t('accounting_code'), bl('active'), ts('created_at')],
  },
};

/** Colunas reais a buscar para um nome pedido (coluna, ou campo derivado como unit/funnel/stage_name/direction). */
function realCols(ds: DS, n: string): string[] {
  if (colOf(ds, n)) return [n];
  if (n === 'unit') return ds.cols.some(c => c.n === 'venue_id') ? ['venue_id'] : ds.cols.some(c => c.n === 'owner_venue_id') ? ['owner_venue_id'] : [];
  if (n === 'funnel') return ['funnel_id'];
  if (n === 'entry_funnel') return ['entry_funnel_id'];
  if (n === 'stage_name') return ['stage', 'funnel_id'];
  if (n === 'direction') return ['title'];
  return [];
}

const MAX_ROWS = 20000;
const READ_LIMIT = 200;
const colOf = (ds: DS, n: string) => ds.cols.find(c => c.n === n);

/* ───────────── Período (Brasília, UTC-3) ───────────── */

const BR = 3 * 3600_000;
const brNow = () => new Date(Date.now() - BR);
const startOfDayBr = (d: Date) => new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
const addDays = (d: Date, n: number) => new Date(d.getTime() + n * 86_400_000);
const ymd = (d: Date) => d.toISOString().slice(0, 10);

interface Range { from: Date; to: Date; label: string } // [from, to) em "relógio de Brasília"

function resolvePeriod(p: any, from?: string, to?: string): Range {
  const today = startOfDayBr(brNow());
  if (from || to) {
    // AAAA-MM-DD = dia inteiro; AAAA-MM-DD HH:MM = hora exata (horario de Brasilia). A data final com hora vale ate esse minuto.
    const parse = (v: string | undefined) => {
      const m = String(v || '').trim().match(/^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2}))?/);
      return m ? { d: new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], m[4] ? +m[4] : 0, m[5] ? +m[5] : 0)), time: Boolean(m[4]) } : null;
    };
    const pf = parse(from), pt = parse(to);
    const f = pf ? pf.d : addDays(today, -29);
    const e = pt ? (pt.time ? pt.d : addDays(pt.d, 1)) : (pf?.time ? new Date(brNow().getTime()) : addDays(today, 1));
    if (e <= f) throw new DataError('Período inválido: a data final é anterior à inicial.');
    const lab = (d: Date, t: boolean) => (t ? `${ymd(d)} ${d.toISOString().slice(11, 16)}` : ymd(d));
    const timed = Boolean(pf?.time || pt?.time);
    return { from: f, to: e, label: timed ? `${lab(f, true)} a ${lab(e, true)}` : `${ymd(f)} a ${ymd(addDays(e, -1))}` };
  }
  const key = String(p || 'ultimos_30_dias').toLowerCase().replace(/[\s-]/g, '_');
  const dow = (today.getUTCDay() + 6) % 7; // segunda = 0
  const weekStart = addDays(today, -dow);
  const monthStart = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), 1));
  const yearStart = new Date(Date.UTC(today.getUTCFullYear(), 0, 1));
  const mk = (f: Date, e: Date, label: string): Range => ({ from: f, to: e, label });
  switch (key) {
    case 'hoje': return mk(today, addDays(today, 1), 'hoje');
    case 'ontem': return mk(addDays(today, -1), today, 'ontem');
    case 'semana': case 'esta_semana': return mk(weekStart, addDays(today, 1), 'esta semana (segunda até hoje)');
    case 'semana_passada': return mk(addDays(weekStart, -7), weekStart, 'semana passada');
    case 'mes': case 'este_mes': return mk(monthStart, addDays(today, 1), 'este mês (até hoje)');
    case 'mes_passado': return mk(new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() - 1, 1)), monthStart, 'mês passado');
    case 'ano': case 'este_ano': return mk(yearStart, addDays(today, 1), 'este ano (até hoje)');
    case 'ano_passado': return mk(new Date(Date.UTC(today.getUTCFullYear() - 1, 0, 1)), yearStart, 'ano passado');
    case 'tudo': case 'sempre': return mk(new Date(Date.UTC(2000, 0, 1)), addDays(today, 1), 'todo o período');
    default: {
      const m = key.match(/^ultimos_(\d{1,4})_dias$/);
      if (m) { const n = Math.min(1500, Math.max(1, Number(m[1]))); return mk(addDays(today, -(n - 1)), addDays(today, 1), `últimos ${n} dias`); }
      throw new DataError('period inválido. Use: hoje, ontem, semana, semana_passada, mes, mes_passado, ano, ano_passado, ultimos_N_dias, tudo, ou from/to (AAAA-MM-DD).');
    }
  }
}

function comparisonRange(r: Range, mode: string): Range {
  if (mode === 'previous_year') {
    const sh = (d: Date) => new Date(Date.UTC(d.getUTCFullYear() - 1, d.getUTCMonth(), d.getUTCDate()));
    return { from: sh(r.from), to: sh(r.to), label: 'mesmo período do ano anterior' };
  }
  if (mode === 'previous_period') {
    // mês fechado vs mês anterior fechado; demais: mesma duração imediatamente antes
    const f = r.from, e = r.to;
    const monthAligned = f.getUTCDate() === 1 && e.getUTCDate() === 1;
    if (monthAligned) {
      const months = (e.getUTCFullYear() - f.getUTCFullYear()) * 12 + e.getUTCMonth() - f.getUTCMonth();
      return { from: new Date(Date.UTC(f.getUTCFullYear(), f.getUTCMonth() - months, 1)), to: f, label: 'período anterior' };
    }
    const span = e.getTime() - f.getTime();
    if (f.getUTCDate() === 1 && f.getUTCMonth() === 0 && span < 365 * 86_400_000) { // ano até hoje x mesmo trecho do ano anterior
      const pf = new Date(Date.UTC(f.getUTCFullYear() - 1, 0, 1));
      return { from: pf, to: new Date(pf.getTime() + span), label: 'mesmo trecho do ano anterior' };
    }
    if (f.getUTCDate() === 1) { // mês até hoje x mesmos dias do mês anterior
      const pf = new Date(Date.UTC(f.getUTCFullYear(), f.getUTCMonth() - 1, 1));
      return { from: pf, to: new Date(Math.min(pf.getTime() + span, f.getTime())), label: 'mesmos dias do mês anterior' };
    }
    return { from: new Date(f.getTime() - span), to: f, label: 'período anterior (mesma duração)' };
  }
  throw new DataError('compare inválido. Use previous_period ou previous_year.');
}

/** Limites ISO (UTC) de um Range em relógio de Brasília, para colunas timestamp; AAAA-MM-DD para colunas date. */
const bound = (d: Date, kind: Kind) => kind === 'date' ? ymd(d) : new Date(d.getTime() + BR).toISOString();

/* ───────────── Escopo e filtros ───────────── */

interface Scope { venueNames: Map<string, string>; funnelNames: Map<string, string>; stageNames: Map<string, string>; funnelVenue: Map<string, string> }

async function loadScope(ctx: DataCtx): Promise<Scope> {
  const [{ data: venues }, { data: funnels }] = await Promise.all([
    db().from('venues').select('id, name').eq('master_id', ctx.masterId),
    db().from('commercial_funnels').select('id, name, venue_id, stages').eq('master_id', ctx.masterId),
  ]);
  const okVenue = (id: string) => !ctx.venueIds || ctx.venueIds.includes(id);
  const venueNames = new Map<string, string>();
  for (const v of venues || []) if (okVenue(String((v as any).id))) venueNames.set(String((v as any).id), String((v as any).name));
  const funnelNames = new Map<string, string>(), stageNames = new Map<string, string>(), funnelVenue = new Map<string, string>();
  for (const f of funnels || []) {
    const fv = String((f as any).venue_id || '');
    if (ctx.venueIds && !ctx.venueIds.includes(fv)) continue;
    funnelNames.set(String((f as any).id), String((f as any).name));
    funnelVenue.set(String((f as any).id), fv);
    for (const s of Array.isArray((f as any).stages) ? (f as any).stages : []) stageNames.set(`${(f as any).id}:${s.id}`, String(s.name || s.id));
  }
  return { venueNames, funnelNames, stageNames, funnelVenue };
}

type Op = 'eq' | 'neq' | 'in' | 'gt' | 'gte' | 'lt' | 'lte' | 'contains' | 'is_null' | 'not_null';
interface Filter { field: string; op?: Op; value?: unknown }
const OPS = new Set(['eq', 'neq', 'in', 'gt', 'gte', 'lt', 'lte', 'contains', 'is_null', 'not_null']);

/** Nomes amigáveis viram ids: unidade, funil, etapa. Devolve null quando o filtro não é de nome. */
function nameFilter(f: Filter, ds: DS, sc: Scope): { field: string; ids: string[] } | null {
  const want = (Array.isArray(f.value) ? f.value : [f.value]).map(v => String(v ?? '').trim().toLowerCase()).filter(Boolean);
  const match = (m: Map<string, string>) => [...m.entries()].filter(([, n]) => want.some(w => n.toLowerCase() === w || n.toLowerCase().includes(w))).map(([id]) => id);
  if (['unit', 'venue', 'unidade'].includes(f.field)) {
    const vf = ds.cols.find(c => c.n === 'venue_id' || c.n === 'owner_venue_id');
    if (!vf) throw new DataError('Este conjunto de dados não tem unidade.');
    return { field: vf.n, ids: match(sc.venueNames) };
  }
  if (['funnel', 'funil'].includes(f.field)) {
    const ff = ds.cols.find(c => c.n === 'funnel_id');
    if (!ff) throw new DataError('Este conjunto de dados não tem funil.');
    return { field: ff.n, ids: match(sc.funnelNames) };
  }
  if (['stage_name', 'etapa'].includes(f.field) && ds.cols.some(c => c.n === 'stage')) {
    const ids = new Set<string>();
    for (const [k, n] of sc.stageNames) if (want.some(w => n.toLowerCase() === w || n.toLowerCase().includes(w))) ids.add(k.split(':')[1]);
    return { field: 'stage', ids: [...ids] };
  }
  return null;
}

function applyFilter(q: any, field: string, kind: Kind, op: Op, value: unknown) {
  const cast = (v: unknown) => kind === 'num' ? Number(v) : kind === 'bool' ? (String(v) === 'true' || v === true) : String(v);
  switch (op) {
    case 'eq': return q.eq(field, cast(value));
    case 'neq': return q.neq(field, cast(value));
    case 'in': return q.in(field, (Array.isArray(value) ? value : [value]).map(cast));
    case 'gt': return q.gt(field, cast(value));
    case 'gte': return q.gte(field, cast(value));
    case 'lt': return q.lt(field, cast(value));
    case 'lte': return q.lte(field, cast(value));
    case 'contains': return q.ilike(field, `%${String(value).replace(/[%_]/g, '')}%`);
    case 'is_null': return q.is(field, null);
    case 'not_null': return q.not(field, 'is', null);
  }
}

/** Compara no servidor (para metrics[].where), com os mesmos operadores. */
function matches(row: any, f: { field: string; op?: Op; value?: unknown }): boolean {
  const v = row[f.field];
  const op = f.op || 'eq';
  const lc = (x: unknown) => String(x ?? '').toLowerCase();
  switch (op) {
    case 'is_null': return v == null || v === '';
    case 'not_null': return v != null && v !== '';
    case 'eq': return lc(v) === lc(f.value);
    case 'neq': return lc(v) !== lc(f.value);
    case 'in': return (Array.isArray(f.value) ? f.value : [f.value]).some(x => lc(x) === lc(v));
    case 'contains': return lc(v).includes(lc(f.value));
    case 'gt': return Number(v) > Number(f.value);
    case 'gte': return Number(v) >= Number(f.value);
    case 'lt': return Number(v) < Number(f.value);
    case 'lte': return Number(v) <= Number(f.value);
  }
}

/* ───────────── Busca de linhas ───────────── */

interface Fetched { rows: any[]; truncated: boolean }

async function fetchRows(ds: DS, ctx: DataCtx, sc: Scope, cols: string[], range: Range | null, dateField: string, filters: Filter[], needUnit = false): Promise<Fetched> {
  const dcol = colOf(ds, dateField);
  if (!dcol || (dcol.k !== 'date' && dcol.k !== 'ts')) throw new DataError(`date_field inválido para ${ds.label}. Use um campo de data de describe_data.`);
  const select = [...new Set(cols)];
  // venue_id/lead_id/funnel_id entram sempre que o escopo precisa deles
  const need = (n: string) => { if (ds.cols.some(c => c.n === n) && !select.includes(n)) select.push(n); };
  if (ds.scope === 'lead') need('lead_id');
  if (ds.scope === 'funnel') need('funnel_id');
  if (ds.table === 'lead_activities') need('title');
  if (ds.scope === 'venue_only' || ds.scope === 'master') need('venue_id');

  const venueScoped = ctx.venueIds ?? null;
  if (venueScoped && ds.scope === 'master_only') throw new DataError('Este conjunto de dados não é separado por unidade e não está disponível no seu acesso.');
  const allVenues = [...sc.venueNames.keys()];

  const pre: Array<(q: any) => any> = [];
  if (ds.scope === 'venue_only') {
    if (!allVenues.length) return { rows: [], truncated: false };
    pre.push(q => q.in('venue_id', allVenues));
  } else {
    pre.push(q => q.eq('master_id', ctx.masterId));
    if (venueScoped && ds.scope === 'master') {
      const vc = ds.table === 'contacts' ? 'owner_venue_id' : 'venue_id';
      pre.push(q => q.in(vc, venueScoped));
    }
    if (venueScoped && ds.scope === 'funnel') pre.push(q => q.in('funnel_id', [...sc.funnelNames.keys()].length ? [...sc.funnelNames.keys()] : ['00000000-0000-0000-0000-000000000000']));
  }
  if (ds.defaultFilter) for (const [k, v] of Object.entries(ds.defaultFilter)) pre.push(q => q.eq(k, v));
  if (range) { pre.push(q => q.gte(dateField, bound(range.from, dcol.k))); pre.push(q => q.lt(dateField, bound(range.to, dcol.k))); }

  for (const f of filters) {
    if (ds.scope === 'lead' && ['unit', 'venue', 'unidade'].includes(f.field)) continue; // aplicado depois, pelo mapa lead -> unidade
    const nf = nameFilter(f, ds, sc);
    if (nf) {
      const ids = nf.ids.length ? nf.ids : ['00000000-0000-0000-0000-000000000000'];
      const neg = f.op === 'neq';
      pre.push(q => neg ? q.not(nf.field, 'in', `(${ids.join(',')})`) : q.in(nf.field, ids));
      continue;
    }
    if (ds.table === 'lead_activities' && f.field === 'direction') {
      const v = String(Array.isArray(f.value) ? f.value[0] : f.value).toLowerCase();
      const like = v.startsWith('env') ? '%enviad%' : v.startsWith('rec') ? '%recebid%' : null;
      if (!like) throw new DataError('direction aceita "enviada" ou "recebida".');
      pre.push(q => f.op === 'neq' ? q.not('title', 'ilike', like) : q.ilike('title', like));
      continue;
    }
    const c = colOf(ds, f.field);
    if (!c) throw new DataError(`Campo "${f.field}" não existe em ${ds.label}. Veja describe_data.`);
    const op = (f.op || 'eq') as Op;
    if (!OPS.has(op)) throw new DataError(`Operador inválido: ${op}.`);
    pre.push(q => applyFilter(q, c.n, c.k, op, f.value));
  }
  const build = () => pre.reduce((q, fn) => fn(q), db().from(ds.table).select(select.join(',')));

  // Dados ligados a leads: o mapa lead -> unidade restringe quem vê só algumas unidades e dá o nome da unidade
  let leadVenue: Map<string, string> | null = null;
  const unitFilterNames = ds.scope === 'lead' ? filters.filter(f => ['unit', 'venue', 'unidade'].includes(f.field)) : [];
  if (ds.scope === 'lead' && (venueScoped || needUnit || unitFilterNames.length)) {
    leadVenue = new Map();
    for (let from = 0; from < 200000; from += 1000) {
      const { data } = await db().from('leads').select('id, venue_id').eq('master_id', ctx.masterId).in('venue_id', venueScoped || allVenues).order('id').range(from, from + 999);
      for (const l of data || []) leadVenue.set(String((l as any).id), String((l as any).venue_id));
      if (!data || data.length < 1000) break;
    }
  }

  const cap = ds.cap || MAX_ROWS;
  const rows: any[] = [];
  let truncated = false;
  const orderCol = ds.cols.some(c => c.n === 'id') ? 'id' : dateField;
  for (let from = 0; from < cap; from += 4000) {
    const pages = await Promise.all([0, 1, 2, 3].map(i => build().order(dateField, { ascending: true }).order(orderCol, { ascending: true }).range(from + i * 1000, from + i * 1000 + 999)));
    let last = false;
    for (const p of pages) {
      if (p.error) throw new DataError('Falha ao ler os dados. Tente um período menor.');
      const data = (p.data || []) as any[];
      rows.push(...data);
      if (data.length < 1000) { last = true; break; }
    }
    if (last) break;
    if (from + 4000 >= cap) truncated = true;
  }
  let out = rows;
  if (leadVenue) {
    if (venueScoped) out = out.filter(r => leadVenue!.has(String(r.lead_id)));
    for (const r of out) r.venue_id = leadVenue.get(String(r.lead_id)) ?? null;
    for (const f of unitFilterNames) {
      const ids = new Set(nameFilter({ ...f, field: 'unit' }, { ...ds, cols: [...ds.cols, t('venue_id')] }, sc)!.ids);
      const neg = f.op === 'neq';
      out = out.filter(r => ids.has(String(r.venue_id)) !== neg);
    }
  }
  return { rows: out, truncated };
}

/* ───────────── Enriquecimento (nomes, direção, tempo) ───────────── */

function enrich(ds: DS, sc: Scope, row: any, leadVenue?: Map<string, string>) {
  if ('venue_id' in row || 'owner_venue_id' in row) row.unit = sc.venueNames.get(String(row.venue_id ?? row.owner_venue_id)) || null;
  if ('funnel_id' in row) row.funnel = sc.funnelNames.get(String(row.funnel_id)) || null;
  if ('entry_funnel_id' in row) row.entry_funnel = sc.funnelNames.get(String(row.entry_funnel_id)) || null;
  if (ds.table === 'leads' && 'stage' in row) row.stage_name = sc.stageNames.get(`${row.funnel_id}:${row.stage}`) || row.stage;
  if (ds.table === 'lead_activities') {
    const title = String(row.title || '').toLowerCase();
    row.direction = title.includes('enviad') ? 'enviada' : title.includes('recebid') ? 'recebida' : 'outra';
    delete row.title;
  }
  void leadVenue;
}

/** Dimensões extras que o agente pode agrupar/filtrar além das colunas. */
function extraDims(ds: DS): Col[] {
  const out: Col[] = [];
  if (ds.scope === 'lead' || ds.cols.some(c => c.n === 'venue_id' || c.n === 'owner_venue_id')) out.push(t('unit', 'Nome da unidade'));
  if (ds.cols.some(c => c.n === 'funnel_id')) out.push(t('funnel', 'Nome do funil'));
  if (ds.cols.some(c => c.n === 'entry_funnel_id')) out.push(t('entry_funnel', 'Nome do funil de entrada'));
  if (ds.table === 'leads') out.push(t('stage_name', 'Nome da etapa'));
  if (ds.table === 'lead_activities') out.push(t('direction', 'enviada/recebida/outra'));
  return out;
}

/* ───────────── Agrupamento no tempo ───────────── */

const TIME_GROUPS = new Set(['day', 'week', 'month', 'year', 'weekday', 'hour']);
const WEEKDAYS = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];

function timeBucket(v: unknown, kind: Kind, unit: string): string | null {
  if (!v) return null;
  let d: Date;
  if (kind === 'date') d = new Date(String(v).slice(0, 10) + 'T00:00:00Z');
  else d = new Date(new Date(String(v)).getTime() - BR);
  if (isNaN(d.getTime())) return null;
  switch (unit) {
    case 'day': return ymd(d);
    case 'month': return ymd(d).slice(0, 7);
    case 'year': return String(d.getUTCFullYear());
    case 'weekday': return WEEKDAYS[d.getUTCDay()];
    case 'hour': return kind === 'date' ? null : String(d.getUTCHours()).padStart(2, '0') + 'h';
    case 'week': { const dow = (d.getUTCDay() + 6) % 7; return 'sem. de ' + ymd(addDays(startOfDayBr(d), -dow)); }
  }
  return null;
}

/* ───────────── Ferramentas ───────────── */

export function describeData(ctx: DataCtx, args: any) {
  const name = String(args.dataset || '').trim();
  if (name) {
    const ds = DATASETS[name];
    if (!ds) throw new DataError(`Conjunto "${name}" não existe. Use describe_data sem parâmetros para listar.`);
    return {
      dataset: name, label: ds.label, description: ds.desc, default_date_field: ds.date,
      available: !(ctx.venueIds && ds.scope === 'master_only'),
      columns: ds.cols.map(c => ({ name: c.n, type: c.k, ...(c.d ? { description: c.d } : {}) })),
      extra_fields: extraDims(ds).map(c => ({ name: c.n, type: c.k, description: c.d })),
      notes: ['Agrupe por qualquer coluna ou por tempo: "day", "week", "month", "year", "weekday", "hour" (use group_by: "time:month").', 'Filtros aceitam nomes de unidade (field "unit"), funil e etapa (stage_name).'],
    };
  }
  return {
    datasets: Object.entries(DATASETS).map(([k, d]) => ({ dataset: k, label: d.label, description: d.desc, default_date_field: d.date, available: !(ctx.venueIds && d.scope === 'master_only') })),
    how_to: 'Use describe_data com "dataset" para ver as colunas. Depois query_data (somas, contagens, agrupamentos, comparativos) ou read_rows (linhas). Conversas (texto das mensagens) não estão disponíveis: ofereça conectar o agente responsável (connect_agent).',
    period_values: ['hoje', 'ontem', 'semana', 'semana_passada', 'mes', 'mes_passado', 'ano', 'ano_passado', 'ultimos_N_dias', 'tudo'],
    scope: ctx.venueIds ? 'unidades do usuário' : 'todas as unidades',
  };
}

interface MetricSpec { name?: string; op?: string; field?: string; where?: Filter[] }

function parseFilters(a: any): Filter[] {
  if (a == null) return [];
  if (!Array.isArray(a)) throw new DataError('filters deve ser uma lista de {field, op, value}.');
  return a.slice(0, 20).map((f: any) => ({ field: String(f?.field || ''), op: f?.op, value: f?.value }));
}

function metricDefs(ds: DS, args: any): MetricSpec[] {
  let ms: MetricSpec[] = Array.isArray(args.metrics) && args.metrics.length ? args.metrics : [{ op: args.metric || 'count', field: args.field }];
  ms = ms.slice(0, 8);
  return ms.map((m, i) => {
    const op = String(m.op || 'count');
    if (!['count', 'count_distinct', 'sum', 'avg', 'min', 'max', 'ratio'].includes(op)) throw new DataError(`Métrica inválida: ${op}. Use count, count_distinct, sum, avg, min, max ou ratio.`);
    if (['sum', 'avg', 'min', 'max'].includes(op)) { const c = colOf(ds, String(m.field)); if (!c || c.k !== 'num') throw new DataError(`A métrica ${op} precisa de um campo numérico (field).`); }
    if (op === 'count_distinct' && !colOf(ds, String(m.field))) throw new DataError('count_distinct precisa de field.');
    if (op === 'ratio' && !(m.where && m.where.length)) throw new DataError('ratio precisa de where (a parte que conta como "sucesso"): ratio = linhas que cumprem where / total.');
    return { name: String(m.name || (m.field ? `${op}_${m.field}` : op === 'count' ? 'count' : `${op}_${i}`)), op, field: m.field, where: m.where ? parseFilters(m.where) : undefined };
  });
}

function aggregate(rows: any[], ms: MetricSpec[], ds: DS) {
  const out: Record<string, number | null> = {};
  for (const m of ms) {
    const set = m.where && m.op !== 'ratio' ? rows.filter(r => m.where!.every(w => matchesRow(r, w, ds))) : rows;
    let v: number | null = null;
    switch (m.op) {
      case 'count': v = set.length; break;
      case 'count_distinct': v = new Set(set.map(r => r[m.field!]).filter(x => x != null)).size; break;
      case 'sum': v = set.reduce((s, r) => s + (Number(r[m.field!]) || 0), 0); break;
      case 'avg': { const xs = set.map(r => r[m.field!]).filter(x => x != null && !isNaN(Number(x))).map(Number); v = xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null; break; }
      case 'min': case 'max': { const xs = set.map(r => r[m.field!]).filter(x => x != null && !isNaN(Number(x))).map(Number); v = xs.length ? (m.op === 'min' ? Math.min(...xs) : Math.max(...xs)) : null; break; }
      case 'ratio': { const hit = rows.filter(r => m.where!.every(w => matchesRow(r, w, ds))).length; v = rows.length ? hit / rows.length : null; break; }
    }
    out[m.name!] = v == null ? null : Math.round(v * 10000) / 10000;
  }
  return out;
}

function matchesRow(row: any, f: Filter, ds: DS) { void ds; return matches(row, f); }

export async function queryData(ctx: DataCtx, args: any) {
  const ds = DATASETS[String(args.dataset || '')];
  if (!ds) throw new DataError('dataset inválido. Use describe_data para listar.');
  const dateField = String(args.date_field || ds.date);
  const range = resolvePeriod(args.period, args.from, args.to);
  const filters = parseFilters(args.filters);
  const ms = metricDefs(ds, args);
  const groupRaw: string[] = (Array.isArray(args.group_by) ? args.group_by : args.group_by ? [args.group_by] : []).map(String).slice(0, 3);
  const sc = await loadScope(ctx);

  const extras = extraDims(ds).map(c => c.n);
  const groups = groupRaw.map(g => {
    if (g.startsWith('time:')) {
      const u = g.slice(5);
      if (!TIME_GROUPS.has(u)) throw new DataError(`Agrupamento de tempo inválido: ${u}. Use day, week, month, year, weekday ou hour.`);
      return { key: g, time: u, field: dateField };
    }
    if (!colOf(ds, g) && !extras.includes(g)) throw new DataError(`group_by "${g}" não existe em ${ds.label}. Veja describe_data.`);
    return { key: g, time: null as string | null, field: g };
  });

  // colunas a buscar: grupos, métricas, where das métricas e o campo de data
  const need = new Set<string>([dateField]);
  const real = (n: string) => { for (const c of realCols(ds, n)) need.add(c); };
  for (const g of groups) real(g.time ? dateField : g.field);
  for (const m of ms) { if (m.field) real(m.field); for (const w of m.where || []) real(w.field); }

  const needUnit = groups.some(g => g.key === 'unit') || ms.some(m => (m.where || []).some(w => w.field === 'unit') || m.field === 'unit');
  const fetchPeriod = async (r: Range | null) => {
    const f = await fetchRows(ds, ctx, sc, [...need], r, dateField, filters, needUnit);
    for (const row of f.rows) enrich(ds, sc, row);
    return f;
  };

  const run = (f: Fetched) => {
    const buckets = new Map<string, { dims: Record<string, unknown>; rows: any[] }>();
    const dcol = colOf(ds, dateField)!;
    for (const row of f.rows) {
      const dims: Record<string, unknown> = {};
      for (const g of groups) dims[g.key] = g.time ? timeBucket(row[g.field], dcol.k, g.time) : (row[g.field] ?? null);
      const k = JSON.stringify(groups.map(g => dims[g.key]));
      let b = buckets.get(k);
      if (!b) { b = { dims, rows: [] }; buckets.set(k, b); }
      b.rows.push(row);
    }
    if (!groups.length) buckets.set('[]', { dims: {}, rows: f.rows });
    return buckets;
  };

  const cur = await fetchPeriod(range);
  const curB = run(cur);
  let prevB: Map<string, { dims: Record<string, unknown>; rows: any[] }> | null = null;
  let prevRange: Range | null = null, prevTrunc = false;
  if (args.compare) {
    prevRange = comparisonRange(range, String(args.compare));
    const p = await fetchPeriod(prevRange); prevTrunc = p.truncated;
    prevB = run(p);
  }

  const keys = new Set<string>([...curB.keys(), ...(prevB ? prevB.keys() : [])]);
  let rows = [...keys].map(k => {
    const c = curB.get(k), p = prevB?.get(k);
    const dims = c?.dims || p!.dims;
    const cm = aggregate(c?.rows || [], ms, ds);
    const row: Record<string, unknown> = { ...dims, ...cm };
    if (prevB) {
      const pm = aggregate(p?.rows || [], ms, ds);
      row.previous = pm;
      const delta: Record<string, unknown> = {};
      for (const m of ms) {
        const a = cm[m.name!], b = pm[m.name!];
        delta[m.name!] = a != null && b != null ? { diff: Math.round((a - b) * 10000) / 10000, pct: b ? Math.round(((a - b) / Math.abs(b)) * 1000) / 10 : null } : null;
      }
      row.change = delta;
    }
    return row;
  });

  const orderBy = String(args.order_by || '');
  const asc = String(args.order || 'desc') === 'asc';
  const timeGroup = groups.find(g => g.time);
  if (orderBy && ms.some(m => m.name === orderBy)) rows.sort((a, b) => ((Number(b[orderBy]) || 0) - (Number(a[orderBy]) || 0)) * (asc ? -1 : 1));
  else if (timeGroup) rows.sort((a, b) => String(a[timeGroup.key]).localeCompare(String(b[timeGroup.key])));
  else rows.sort((a, b) => (Number(b[ms[0].name!]) || 0) - (Number(a[ms[0].name!]) || 0));
  const limit = Math.min(500, Math.max(1, Math.floor(Number(args.limit)) || 100));
  const total = rows.length;
  rows = rows.slice(0, limit);

  return {
    dataset: args.dataset, date_field: dateField, period: range.label, from: ymd(range.from), to: ymd(addDays(range.to, -1)),
    ...(prevRange ? { compared_with: prevRange.label, compared_from: ymd(prevRange.from), compared_to: ymd(addDays(prevRange.to, -1)) } : {}),
    scope: ctx.venueIds ? 'unidades do usuário' : 'todas as unidades',
    rows_scanned: cur.rows.length, groups_total: total, groups_returned: rows.length,
    ...((cur.truncated || prevTrunc) ? { warning: `Leitura limitada a ${ds.cap || MAX_ROWS} linhas: o resultado é parcial. Peça um período menor ou filtre.` } : {}),
    rows,
  };
}

export async function readRows(ctx: DataCtx, args: any) {
  const ds = DATASETS[String(args.dataset || '')];
  if (!ds) throw new DataError('dataset inválido. Use describe_data para listar.');
  if (ds.table === 'lead_activities') throw new DataError('Mensagens só podem ser contadas (query_data). O texto das conversas não está disponível: ofereça conectar o agente responsável.');
  const dateField = String(args.date_field || ds.date);
  const range = resolvePeriod(args.period, args.from, args.to);
  const sc = await loadScope(ctx);
  const wanted: string[] = Array.isArray(args.columns) && args.columns.length ? args.columns.map(String).slice(0, 25) : ds.cols.map(c => c.n).slice(0, 12);
  const extras = extraDims(ds).map(c => c.n);
  const bad = wanted.filter(c => !colOf(ds, c) && !extras.includes(c));
  if (bad.length) throw new DataError(`Colunas inexistentes em ${ds.label}: ${bad.join(', ')}.`);
  const real = new Set<string>([dateField]);
  for (const c of wanted) for (const x of realCols(ds, c)) real.add(x);
  const f = await fetchRows(ds, ctx, sc, [...real], range, dateField, parseFilters(args.filters), wanted.includes('unit'));
  for (const row of f.rows) enrich(ds, sc, row);
  const order = String(args.order_by || dateField);
  const oc = wanted.includes(order) || order === dateField ? order : dateField;
  const dir = String(args.order || 'desc') === 'asc' ? 1 : -1;
  f.rows.sort((a, b) => (a[oc] == null ? 1 : b[oc] == null ? -1 : (String(a[oc]) < String(b[oc]) ? -1 : String(a[oc]) > String(b[oc]) ? 1 : 0) * dir));
  const limit = Math.min(READ_LIMIT, Math.max(1, Math.floor(Number(args.limit)) || 50));
  return {
    dataset: args.dataset, period: range.label, from: ymd(range.from), to: ymd(addDays(range.to, -1)),
    matching_rows: f.rows.length, returned: Math.min(limit, f.rows.length),
    ...(f.truncated ? { warning: `Leitura limitada a ${ds.cap || MAX_ROWS} linhas: contagem parcial.` } : {}),
    rows: f.rows.slice(0, limit).map(r => Object.fromEntries(wanted.map(c => [c, r[c] ?? null]))),
  };
}

/** Pesquisa um lead/contato por nome, telefone ou código dentro da conta (para perguntas sobre uma pessoa). */
export async function findPerson(ctx: DataCtx, args: any) {
  const q = String(args.query || '').trim();
  if (q.length < 3) throw new DataError('Informe pelo menos 3 caracteres (nome, telefone ou código).');
  const digits = q.replace(/\D/g, '');
  const safe = q.replace(/[%,()_*]/g, ' ').trim();
  let lq = db().from('leads').select('id, code, name, venue_id, stage, funnel_id, sdr_name, closer_name, source_name, created_at, deal_value, last_interaction_at').eq('master_id', ctx.masterId).limit(15);
  if (ctx.venueIds) lq = lq.in('venue_id', ctx.venueIds);
  const conds = [`name.ilike.%${safe}%`, `code.ilike.%${safe}%`];
  if (digits.length >= 6) conds.push(`phone_key.ilike.%${digits.slice(-9)}%`);
  const { data } = await lq.or(conds.join(',')).order('created_at', { ascending: false });
  const sc = await loadScope(ctx);
  return {
    leads: (data || []).map((l: any) => ({
      code: l.code, name: l.name, unit: sc.venueNames.get(l.venue_id) || null, funnel: sc.funnelNames.get(l.funnel_id) || null,
      stage: sc.stageNames.get(`${l.funnel_id}:${l.stage}`) || l.stage, sdr: l.sdr_name, closer: l.closer_name, source: l.source_name,
      created_at: l.created_at, deal_value: l.deal_value, last_interaction_at: l.last_interaction_at,
    })),
  };
}
