import { randomInt, randomUUID } from 'crypto';
import { db, isUuid } from './mcp-scope.js';
import { LEAD_FIELD_CATALOG, SHEET_SECTION_BUSINESS, resolveSheetLayout, isLockedField } from '../../src/utils/leadFieldCatalog.js';
import { setSegment } from '../../src/utils/segment.js';
import { isVerified } from './fiore-access.js';
import { applyPublish, publishRequest, type PublishPlan, type SiteCtx } from './fiore-sites.js';
import { ActionError, applyActions, planActions, type Action } from './fiore-actions.js';

/**
 * Fiore Construtor: o agente só PROPÕE. O F5 valida, escreve o resumo, manda no WhatsApp e só aplica quando a própria pessoa
 * responde com o código. Cada operação é uma alteração específica em funis (ou no dashboard da pessoa); não há escrita livre.
 * Isolamento: a conta vem sempre do telefone autenticado; toda leitura e gravação filtra por master_id (e pelas unidades da pessoa).
 */

export class BuilderError extends Error {}
const fail = (m: string): never => { throw new BuilderError(m); };

export interface BuilderCtx { phone: string; masterId: string; contactId: string; venueIds: string[] | null }
export interface BuilderDeps {
  send: (phone: string, text: string) => Promise<unknown>;
  menu: (phone: string, text: string, choices: string[]) => Promise<unknown>;
}

const PROPOSAL_TTL_MS = 30 * 60_000;
const UNDO_DAYS = 7;

export const FUNNEL_ICONS = 'target flame star trophy crown rocket dollar coins wallet briefcase building store shop shopping-cart party gift cake sparkles heart music camera wine utensils tent gem palette flower2 ticket calendar calendar-check calendar-heart clock flag bookmark users handshake phone message bot mail file-text shield check'.split(' ');
export const STAGE_ICONS = [...FUNNEL_ICONS, 'inbox', 'eye', 'pause-circle', 'hourglass', 'compass', 'milestone', 'clipboard-check', 'x-circle', 'alert', 'send', 'video', 'map-pin', 'receipt', 'file-signature', 'award', 'thumbs-up'];
/** Mesmos blocos de BUILTIN_BLOCKS / KPI_METRICS (src/utils/dashboardViews.ts); o teste confere. */
export const DASH_BLOCKS: Record<string, [string, number]> = {
  kpis: ['Cinco números', 12], work: ['O que o time trabalhou', 12], pace: ['Avanço do faturamento no mês', 6], goals: ['Meta do mês', 6], funnel: ['Funil de vendas', 6], alerts: ['Alertas de ação rápida', 6],
  ranking: ['Ranking e metas do time', 12], closers: ['Pódio de Closers', 6], sdrs: ['Pódio de SDRs', 6], daily: ['Movimento por dia', 6], origins: ['Origens', 6], hours: ['Horário de chegada dos leads', 6], heat: ['Mapa de calor', 6],
};
export const DASH_NUMBERS: Record<string, [string, string]> = {
  leads: ['Leads novos', 'lead'], booked: ['Agendamentos marcados', 'calendar'], attendance: ['Comparecimento', 'percent'], quotes: ['Orçamentos enviados', 'file'], sales: ['Vendas fechadas', 'trophy'],
  attended: ['Compareceram', 'calendar'], noshow: ['Faltas', 'calendar'], revenue: ['Faturamento', 'file'], ticket: ['Ticket médio', 'file'], conversion: ['Taxa de conversão', 'percent'],
  calls: ['Ligações', 'lead'], callMinutes: ['Minutos de ligação', 'lead'], callAnswerRate: ['Ligações atendidas (taxa)', 'percent'], bookrate: ['Taxa de agendamento', 'percent'], closing: ['Taxa de fechamento', 'percent'],
};

const FIELD_TYPES = ['text', 'long_text', 'date', 'number', 'money', 'link', 'todo', 'select', 'multi_select', 'person'];
const TYPE_LABEL: Record<string, string> = { text: 'texto', long_text: 'texto longo', date: 'data', number: 'número', money: 'valor', link: 'link', todo: 'tarefa (feito/não feito)', select: 'lista (uma opção)', multi_select: 'lista (várias)', person: 'pessoa' };
const RESPONSIBILITY: Record<string, string> = { sdr: 'SDR', closer: 'Closer', both: 'SDR e Closer' };
const VISIBILITY: Record<string, string> = { all: 'todos', sdr: 'só SDR', closer: 'só Closer' };
const TRIGGERS: Record<string, string> = {
  move_to_funnel: 'mover o lead para outro funil', move_copy_to_funnel: 'copiar o lead para outro funil', notify_closer: 'avisar o Closer', send_whatsapp: 'ENVIAR MENSAGEM AO CLIENTE',
  open_schedule: 'abrir o agendamento', create_post_sale_client: 'criar o cliente no pós-venda', on_reply_move: 'mover quando o cliente responder', activate_avatar: 'ATIVAR AVATAR DE IA (ele fala com o cliente)',
};

/** Regras do avatar no funil que o Fiore pode alterar (AgentFunnelRules), com o tipo aceito e o texto do resumo. */
const AGENT_RULES: Record<string, { label: string; kind: 'bool' | 'int' | 'enum' | 'stages' | 'stage' | 'priority' | 'time' | 'keywords' | 'person' | 'people' | 'avatar'; values?: string[]; min?: number; max?: number }> = {
  monitor_existing: { label: 'Cuidar também dos leads já abertos (não só os novos)', kind: 'bool' },
  standby_lock: { label: 'Avatar travado em Standby (equipe não consegue tirar)', kind: 'bool' },
  new_lead_minutes: { label: 'Lead novo sem resposta: o avatar assume após (min, 0 = na hora)', kind: 'int', min: 0, max: 10080 },
  standby_minutes: { label: 'Conversa parada: o avatar assume após (min)', kind: 'int', min: 1, max: 10080 },
  followup_minutes: { label: 'Prazo da equipe para iniciar o follow-up (min)', kind: 'int', min: 1, max: 43200 },
  followup_mode: { label: 'Sem follow-up da equipe', kind: 'enum', values: ['agent_takes', 'agent_follows_up'] },
  followup_reply: { label: 'Se o cliente responder ao follow-up do avatar, fica com', kind: 'enum', values: ['sdr', 'sdr_then_agent'] },
  followup_task_guard_hours: { label: 'Tarefa de follow-up sem hora segura o lead por (h)', kind: 'int', min: 1, max: 72 },
  followup_task_late_minutes: { label: 'Tolerância de atraso de tarefa com hora (min)', kind: 'int', min: 0, max: 1440 },
  followup_reply_stage: { label: 'Etapa de quem respondeu ao follow-up', kind: 'stage' },
  takeover_stages: { label: 'Etapas em que o avatar age', kind: 'stages' },
  stage_priority: { label: 'Prioridade de atendimento por etapa (0 a 100)', kind: 'priority' },
  proactive_send_from: { label: 'Mensagem por iniciativa própria a partir de', kind: 'time' },
  proactive_send_until: { label: 'Mensagem por iniciativa própria até', kind: 'time' },
  handoff_default: { label: 'Ao pedir ajuda humana, vai para', kind: 'enum', values: ['lead_sdr', 'agent_sdr', 'person', 'client_owner'] },
  handoff_person_id: { label: 'Pessoa que recebe os pedidos de ajuda', kind: 'person' },
  intervener_ids: { label: 'Quem pode interferir no atendimento do avatar', kind: 'people' },
  keyword_agents: { label: 'Palavras que chamam um avatar na hora', kind: 'keywords' },
  distribution: { label: 'Divisão entre vários avatares', kind: 'enum', values: ['round_robin', 'random', 'balanced'] },
  client_scope: { label: 'Pós-venda: quais clientes o avatar atende', kind: 'enum', values: ['manual', 'new', 'all'] },
  client_contract_only: { label: 'Pós-venda: só com contrato aprovado', kind: 'bool' },
  client_entry: { label: 'Pós-venda: assume na hora ou fica de prontidão', kind: 'enum', values: ['now', 'standby'] },
  client_agent_id: { label: 'Pós-venda: avatar que atende', kind: 'avatar' },
};

/* ───────────── utilidades ───────────── */

const norm = (s: unknown) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').trim().toLowerCase();
const str = (v: unknown, max = 80) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
const arr = (v: unknown): any[] => (Array.isArray(v) ? v : []);
const stable = (v: any): string => Array.isArray(v) ? `[${v.map(stable).join(',')}]`
  : v && typeof v === 'object' ? `{${Object.keys(v).filter(k => v[k] !== undefined).sort().map(k => `${JSON.stringify(k)}:${stable(v[k])}`).join(',')}}`
    : JSON.stringify(v ?? null);
const same = (a: unknown, b: unknown) => stable(a) === stable(b);
const clone = <T,>(v: T): T => JSON.parse(JSON.stringify(v));
const color = (v: unknown, def: string) => (v === undefined || v === '' ? def : /^#[0-9a-f]{6}$/i.test(String(v)) ? String(v) : fail(`Cor inválida: ${v}. Use o formato #RRGGBB.`));
const icon = (v: unknown, list: string[], def: string) => (v === undefined || v === '' ? def : list.includes(String(v)) ? String(v) : fail(`Ícone inválido: ${v}. Opções: ${list.join(', ')}.`));
const oneOf = <T extends string>(v: unknown, values: T[], what: string): T => (values.includes(v as T) ? (v as T) : fail(`${what}: use ${values.join(', ')}.`));

function match<T>(list: T[], value: unknown, label: (t: T) => string, id: (t: T) => string, what: string): T {
  const v = norm(value);
  if (!v) fail(`Informe ${what}.`);
  const hits = list.filter(x => id(x) === String(value) || norm(label(x)) === v);
  if (hits.length === 1) return hits[0];
  if (hits.length > 1) fail(`Há mais de um(a) ${what} chamado(a) "${value}". Use o id.`);
  return fail(`${what} "${value}" não encontrado(a). Existem: ${list.map(label).join(', ') || 'nenhum'}.`);
}

/* ───────────── dados da conta ───────────── */

interface World {
  ctx: BuilderCtx;
  funnels: any[];
  venues: { id: string; name: string }[];
  people: { id: string; name: string; role: string }[];
  avatars: { id: string; name: string; funnelId: string | null }[];
  segment: string | null;
  person: { id: string; name: string; collaboratorId: string | null };
}

async function loadWorld(ctx: BuilderCtx): Promise<World> {
  const m = ctx.masterId;
  const [f, v, c, ent, me] = await Promise.all([
    db().from('commercial_funnels').select('*').eq('master_id', m).order('order'),
    db().from('venues').select('id, name').eq('master_id', m),
    db().from('collaborators').select('id, name, role, is_agent, active, agent_funnel_id').or(`master_id.eq.${m},id.eq.${m}`),
    db().rpc('f5_entitlements', { p_master: m }),
    db().from('fiore_contacts').select('id, name, collaborator_id').eq('id', ctx.contactId).eq('master_id', m).maybeSingle(),
  ]);
  if (f.error || c.error) fail('Não consegui ler as configurações da conta agora.');
  const active = (c.data || []).filter((x: any) => x.active !== false);
  return {
    ctx,
    funnels: (f.data || []).filter((x: any) => !x.is_hidden),
    venues: (v.data || []) as any[],
    people: active.filter((x: any) => !x.is_agent).map((x: any) => ({ id: x.id, name: x.name, role: x.role })),
    avatars: active.filter((x: any) => x.is_agent).map((x: any) => ({ id: x.id, name: x.name, funnelId: x.agent_funnel_id || null })),
    segment: (ent.data as any)?.segment || null,
    person: { id: ctx.contactId, name: (me.data as any)?.name || 'Pessoa', collaboratorId: (me.data as any)?.collaborator_id || null },
  };
}

const inScope = (w: World, f: any) => !w.ctx.venueIds || (f.venue_id && w.ctx.venueIds.includes(f.venue_id));
const scopedFunnels = (w: World) => w.funnels.filter(f => inScope(w, f));
const findFunnel = (w: World, value: unknown) => match(scopedFunnels(w), value, f => f.name, f => f.id, 'funil');
const venueName = (w: World, id: string | null) => (id ? w.venues.find(v => v.id === id)?.name || 'Unidade' : 'Todas as unidades');

const sheetOf = (w: World, row: any) => {
  // o segmento é global no módulo: define, calcula (síncrono) e volta ao padrão
  setSegment(w.segment);
  try { return resolveSheetLayout({ customFields: row.custom_fields || [], duplicateRuleConfig: row.duplicate_rule_config }); }
  finally { setSegment(null); }
};

/** Campos que uma etapa pode exigir: os do sistema e os personalizados do funil. */
const fieldOptions = (row: any): { key: string; label: string }[] => [
  ...LEAD_FIELD_CATALOG.map(f => ({ key: f.key, label: f.label })),
  ...arr(row.custom_fields).map((c: any) => ({ key: `cf_${c.id}`, label: c.label })),
];
const fieldKey = (row: any, value: unknown) => match(fieldOptions(row), value, f => f.label, f => f.key, 'campo').key;
const fieldLabel = (row: any, key: string) => fieldOptions(row).find(f => f.key === key)?.label || key;

/* ───────────── descrição das opções (entrevista) ───────────── */

export async function describeConfig(ctx: BuilderCtx, args: any) {
  const w = await loadWorld(ctx);
  const area = String(args.area || 'geral');
  const funnel = args.funnel ? findFunnel(w, args.funnel) : null;
  const rules = 'Pergunte o que faltar antes de propor. Nunca invente nome de etapa, campo ou regra que a pessoa não pediu ou aprovou.';
  const detail = funnel && {
    id: funnel.id, name: funnel.name, unit: venueName(w, funnel.venue_id), post_sale: !!funnel.is_post_sale, description: funnel.description, icon: funnel.icon, color: funnel.badge_color,
    stages: arr(funnel.stages).map((s: any) => ({ id: s.id, name: s.name, fixed: !!s.isFixed, won: !!s.isWon, lost: !!s.isLoss, responsibility: s.responsibility || 'both', visibility: s.visibility || 'all', hints: s.hints || null, required_fields: arr(s.requiredFieldKeys).map(k => fieldLabel(funnel, k)), exit_required_fields: arr(s.exitRequiredFieldKeys).map(k => fieldLabel(funnel, k)), automations: arr(s.triggers).map((t: any) => ({ type: t.type, label: t.label })) })),
    fields: arr(funnel.custom_fields).map((c: any) => ({ id: c.id, label: c.label, type: c.type, options: c.options, description: c.description })),
    tags: funnel.predefined_tags, loss_reasons: funnel.loss_reasons,
    agent_auto_activate: funnel.agent_auto_activate, agent_rules: funnel.agent_rules, distribution: funnel.distribution_mode,
  };
  const funnels = scopedFunnels(w).map(f => ({ id: f.id, name: f.name, unit: venueName(w, f.venue_id), kind: f.parent_funnel_id ? 'subfunil' : f.is_post_sale ? 'pos_venda' : 'comercial', stages: arr(f.stages).map((s: any) => s.name) }));
  const base = { rules, funnels, units: w.venues.map(v => v.name).filter((_, i) => !ctx.venueIds || ctx.venueIds.includes(w.venues[i].id)), funnel: detail || undefined };
  const areas: Record<string, unknown> = {
    funil: {
      questions: ['É comercial, pós-venda ou subfunil (de qual funil e etapa)?', 'Qual o nome e para qual unidade?', 'Quais as etapas, na ordem, e o que acontece em cada uma?', 'Quem cuida de cada etapa (SDR, Closer ou os dois)?', 'Que dados precisam estar preenchidos para entrar em cada etapa?', 'Alguma automação (agendar, avisar Closer, mover de funil, mensagem)?', 'Ícone e cor de preferência?'],
      operations: { create_funnel: '{op, name, unit ("todas" ou nome), kind: comercial|pos_venda|subfunil, parent_funnel?, parent_stage?, stages:[...], description?, icon?, color?, tags?, loss_reasons?, fields?:[...]}', update_funnel: '{op, funnel, name?, description?, icon?, color?, tags?:[texto], loss_reasons?:[texto]}', archive_funnel: '{op, funnel} (só sem leads, sem número de WhatsApp apontando e sem subfunil)' },
      icons: FUNNEL_ICONS,
      note: 'Um "produto" (ex.: bolo de pote) vira um funil próprio com os campos dele.',
    },
    etapas: {
      operation: '{op:"set_stages", funnel, stages:[{id? ou name, color?, icon?, hints?, responsibility?: sdr|closer|both, visibility?: all|sdr|closer, required_fields?:[campo], exit_required_fields?:[campo], always_collapsed?, meeting?, automations?:[{type, target_funnel?, target_stage?, avatar?, message?, schedule_type?, create_contract?}]}]}. Mande SEMPRE a lista completa do meio do funil na ordem; as fixas (entrada, ganho, perdido) são mantidas. O que não for informado numa etapa existente continua como está.',
      automations: TRIGGERS, icons: STAGE_ICONS,
    },
    campos: {
      questions: ['Que informação precisa registrar, de que tipo, e para que serve?', 'É obrigatória? Em qual etapa passa a ser exigida?', 'Em que seção da ficha deve aparecer?'],
      operations: { set_fields: '{op, funnel, add?:[{label, type, options?, description?, required?}], update?:[{field, label?, type?, options?, description?, required?}], remove?:[campo]}', set_sheet_layout: '{op, funnel, sections?:[{title, fields:[campo]}] (ordem das seções e dos campos citados), hide?:[campo], show?:[campo], required?:[campo], optional?:[campo], rename?:[{field, label}]}' },
      types: TYPE_LABEL,
      system_fields: LEAD_FIELD_CATALOG.filter(f => f.inSheet).map(f => f.label),
      sheet: funnel ? sheetOf(w, funnel).sections.map(s => ({ title: s.title, fields: s.fields.filter(f => !f.removed).map(f => ({ field: fieldLabel(funnel, f.key), shown_as: f.label, hidden: !!f.hidden, required: !!f.required })) })) : 'informe funnel para ver a ficha atual',
    },
    agente: {
      questions: ['Em quanto tempo o avatar deve assumir um lead sem resposta?', 'Em quais etapas ele age?', 'Para quem ele passa quando o cliente pede uma pessoa?', 'Ele faz follow-up? Em que horário pode mandar mensagem?', 'Os leads novos já ficam com o avatar de prontidão?'],
      operation: '{op:"set_agent", funnel, auto_activate?: bool, rules:{chave: valor}} (valor null volta ao padrão)',
      rules: Object.fromEntries(Object.entries(AGENT_RULES).map(([k, r]) => [k, { meaning: r.label, type: r.kind, values: r.values }])),
      avatars: w.avatars.map(a => ({ name: a.name, funnel: w.funnels.find(f => f.id === a.funnelId)?.name || null })),
      note: 'O Fiore não cria avatar nem troca o funil dele: isso é feito na tela de Avatares.',
    },
    distribuicao: {
      operation: '{op:"set_distribution", funnel, mode: manual|round_robin, sdrs?:[nome], closers?:[nome], team?:[nome]}',
      people: w.people.map(p => ({ name: p.name, role: p.role })),
    },
    dashboard: {
      operation: '{op:"set_dashboard", blocks:[id na ordem], numbers?:[até 5 ids]} (só o dashboard principal da própria pessoa; blocos que ela criou continuam no fim)',
      blocks: Object.fromEntries(Object.entries(DASH_BLOCKS).map(([k, v]) => [k, v[0]])),
      numbers: Object.fromEntries(Object.entries(DASH_NUMBERS).map(([k, v]) => [k, v[0]])),
    },
    cannot: 'colaboradores, cargos e permissões, acesso ao Fiore, números de WhatsApp, plano e cobrança, lançamentos financeiros, contratos, envio de mensagem a clientes, criar avatar, apagar em definitivo',
  };
  return { ...base, ...(area in areas ? { [area]: areas[area] } : { areas: Object.keys(areas) }), cannot: areas.cannot };
}

/* ───────────── montagem do plano ───────────── */

interface Change {
  kind: 'create_funnel' | 'update_funnel' | 'archive_funnel' | 'dashboard';
  target_id: string;
  target_name: string;
  before: Record<string, any> | null;
  after: Record<string, any> | null;
}
interface Draft { row: any; original: any | null; archive: boolean }

const PATCHABLE = ['name', 'description', 'icon', 'badge_color', 'stages', 'stages_count', 'custom_fields', 'duplicate_rule_config', 'predefined_tags', 'loss_reasons', 'agent_auto_activate', 'agent_rules', 'distribution_mode', 'assigned_sdr_ids', 'closer_ids', 'team_member_ids'];
const TAIL = (postSale: boolean, parent: boolean) => postSale
  ? { first: { id: 'onboarding', name: 'Boas-vindas', color: '#3B82F6', isFixed: true }, won: { id: 'completed', name: parent ? 'Concluído' : 'Finalizado', color: '#10B981', isFixed: true, isWon: true }, lost: { id: 'lost', name: 'Cancelado', color: '#EF4444', isFixed: true, isLoss: true } }
  : { first: { id: 'new_lead', name: 'Novo Lead', color: '#3B82F6', isFixed: true }, won: { id: 'deal_closed', name: 'Ganho', color: '#10B981', isFixed: true, isWon: true }, lost: { id: 'lost', name: 'Perdido', color: '#EF4444', isFixed: true, isLoss: true } };

function buildTriggers(w: World, drafts: Map<string, Draft>, stageName: string, list: any[]): any[] {
  return list.map((a: any) => {
    const type = oneOf(a.type, Object.keys(TRIGGERS), `Automação da etapa ${stageName}`);
    const t: any = { id: `trg_${randomUUID().slice(0, 8)}`, type, label: TRIGGERS[type] };
    if (type === 'move_to_funnel' || type === 'move_copy_to_funnel' || (type === 'on_reply_move' && a.target_funnel)) {
      const all = [...scopedFunnels(w).filter(f => !drafts.has(f.id)), ...[...drafts.values()].map(d => d.row)];
      const target = match(all, a.target_funnel, f => f.name, f => f.id, 'funil de destino');
      t.targetFunnelId = target.id;
      if (a.target_stage) t.targetStageId = match(arr(target.stages), a.target_stage, (s: any) => s.name, (s: any) => s.id, 'etapa de destino').id;
    } else if (a.target_stage) t.targetStageId = String(a.target_stage);
    if (type === 'activate_avatar') t.agentId = match(w.avatars, a.avatar, x => x.name, x => x.id, 'avatar').id;
    if (type === 'send_whatsapp') t.whatsappTemplate = str(a.message, 1000) || fail(`Escreva a mensagem que a etapa ${stageName} vai enviar.`);
    if (type === 'open_schedule') t.scheduleType = str(a.schedule_type, 40) || 'any';
    if (type === 'create_post_sale_client' && a.create_contract === false) t.createContract = false;
    return t;
  });
}

/** Lista completa de etapas a partir do que foi pedido; as fixas do funil são preservadas. */
function buildStages(w: World, drafts: Map<string, Draft>, row: any, input: any[]): any[] {
  if (!input.length) fail('Informe as etapas do funil.');
  if (input.length > 25) fail('No máximo 25 etapas.');
  const current = arr(row.stages);
  const tail = TAIL(!!row.is_post_sale, !!row.parent_funnel_id);
  const first = current.find((s: any) => s.id === tail.first.id) || current.find((s: any) => s.isFixed && !s.isWon && !s.isLoss) || tail.first;
  const won = current.find((s: any) => s.isWon) || tail.won;
  const lost = current.find((s: any) => s.isLoss) || tail.lost;
  const fixed = [first, won, lost];
  const used = new Set<string>();
  const merge = (spec: any, base: any) => {
    const s = { ...base };
    const name = str(spec.new_name ?? spec.name, 60);
    if (name) s.name = name;
    if (!s.name) fail('Toda etapa precisa de nome.');
    s.color = color(spec.color, s.color || '#64748B');
    if (spec.icon !== undefined) s.icon = icon(spec.icon, STAGE_ICONS, s.icon);
    if (spec.hints !== undefined) s.hints = str(spec.hints, 1000) || undefined;
    if (spec.responsibility !== undefined) s.responsibility = oneOf(spec.responsibility, ['sdr', 'closer', 'both'], `Responsável da etapa ${s.name}`);
    if (spec.visibility !== undefined) { s.visibility = oneOf(spec.visibility, ['all', 'sdr', 'closer'], `Visibilidade da etapa ${s.name}`); s.allowedCollaboratorIds = undefined; }
    if (spec.required_fields !== undefined) s.requiredFieldKeys = arr(spec.required_fields).map(f => fieldKey(row, f));
    if (spec.exit_required_fields !== undefined) s.exitRequiredFieldKeys = arr(spec.exit_required_fields).map(f => fieldKey(row, f));
    if (spec.always_collapsed !== undefined) s.alwaysCollapsed = !!spec.always_collapsed;
    if (spec.meeting !== undefined) s.isMeetingStage = !!spec.meeting;
    if (spec.automations !== undefined) s.triggers = buildTriggers(w, drafts, s.name, arr(spec.automations));
    return s;
  };
  const find = (spec: any, list: any[]) => list.find((s: any) => !used.has(s.id) && (spec.id ? s.id === spec.id : norm(s.name) === norm(spec.name)));
  const middle: any[] = [];
  const fixedSpecs = new Map<string, any>();
  for (const spec of input) {
    const fx = find(spec, fixed);
    if (fx) { used.add(fx.id); fixedSpecs.set(fx.id, spec); continue; }
    const base = find(spec, current.filter((s: any) => !fixed.includes(s)));
    if (spec.id && !base) fail(`Etapa com id "${spec.id}" não existe neste funil.`);
    const next = merge(spec, base || { id: `stage_${randomUUID().replace(/-/g, '').slice(0, 14)}` });
    used.add(next.id);
    middle.push(next);
  }
  const out = [merge(fixedSpecs.get(first.id) || {}, first), ...middle, merge(fixedSpecs.get(won.id) || {}, won), merge(fixedSpecs.get(lost.id) || {}, lost)].map((s, i) => ({ ...s, order: i }));
  const names = out.map(s => norm(s.name));
  if (new Set(names).size !== names.length) fail('Há etapas com o mesmo nome.');
  return out;
}

function buildField(spec: any, base: any | null): any {
  const f: any = base ? { ...base } : { id: `fld_${randomUUID().replace(/-/g, '').slice(0, 12)}`, section: 'custom' };
  if (spec.label !== undefined) f.label = str(spec.label, 60);
  if (!f.label) fail('Todo campo precisa de nome.');
  if (spec.type !== undefined || !base) f.type = oneOf(spec.type, FIELD_TYPES, `Tipo do campo ${f.label}`);
  if (spec.options !== undefined) f.options = arr(spec.options).map(o => str(o, 60)).filter(Boolean).slice(0, 50);
  if ((f.type === 'select' || f.type === 'multi_select') && !f.options?.length) fail(`Informe as opções do campo ${f.label}.`);
  if (spec.description !== undefined) f.description = str(spec.description, 300) || undefined;
  if (spec.required !== undefined) f.required = !!spec.required;
  return f;
}

function buildAgentRules(w: World, row: any, rules: any): any {
  const out = { ...(row.agent_rules || {}) };
  const stageId = (v: unknown) => match(arr(row.stages), v, (s: any) => s.name, (s: any) => s.id, 'etapa').id;
  const personId = (v: unknown) => match(w.people, v, p => p.name, p => p.id, 'pessoa').id;
  const avatarId = (v: unknown) => match(w.avatars, v, a => a.name, a => a.id, 'avatar').id;
  for (const [key, value] of Object.entries(rules || {})) {
    const rule = AGENT_RULES[key] || fail(`Regra "${key}" não pode ser alterada pelo Fiore.`);
    if (value === null) { delete out[key]; continue; }
    if (rule.kind === 'bool') out[key] = typeof value === 'boolean' ? value : fail(`${rule.label}: use true ou false.`);
    else if (rule.kind === 'int') { const n = Number(value); out[key] = Number.isInteger(n) && n >= rule.min! && n <= rule.max! ? n : fail(`${rule.label}: número inteiro de ${rule.min} a ${rule.max}.`); }
    else if (rule.kind === 'enum') out[key] = oneOf(value, rule.values!, rule.label);
    else if (rule.kind === 'time') out[key] = /^([01]\d|2[0-3]):[0-5]\d$/.test(String(value)) ? value : fail(`${rule.label}: use HH:MM.`);
    else if (rule.kind === 'stage') out[key] = stageId(value);
    else if (rule.kind === 'stages') out[key] = arr(value).map(stageId);
    else if (rule.kind === 'priority') out[key] = Object.fromEntries(Object.entries(value as object).map(([s, n]) => [stageId(s), Math.min(100, Math.max(0, Math.round(Number(n) || 0)))]));
    else if (rule.kind === 'person') out[key] = personId(value);
    else if (rule.kind === 'people') out[key] = arr(value).map(personId);
    else if (rule.kind === 'avatar') out[key] = avatarId(value);
    else out[key] = arr(value).map((k: any) => ({ agent_id: avatarId(k.avatar ?? k.agent_id), keywords: arr(k.keywords).map(x => str(x, 40)).filter(Boolean) })).filter(k => k.keywords.length);
  }
  return out;
}

function buildSheet(w: World, row: any, op: any): any {
  const layout = clone(sheetOf(w, row));
  const all = () => layout.sections.flatMap(s => s.fields);
  const entry = (name: unknown) => {
    // aceita o nome que a ficha mostra hoje ou o nome do campo
    const shown = all().find(f => f.label && norm(f.label) === norm(name));
    const key = shown?.key || fieldKey(row, name);
    let f = all().find(x => x.key === key);
    if (!f) {
      f = { key };
      (layout.sections.find(s => s.id === SHEET_SECTION_BUSINESS) || layout.sections[0]).fields.push(f);
    }
    return f;
  };
  for (const n of arr(op.hide)) { const f = entry(n); if (isLockedField(f.key)) fail(`${fieldLabel(row, f.key)} não pode ser ocultado.`); f.hidden = true; }
  for (const n of arr(op.show)) { const f = entry(n); f.hidden = false; f.removed = false; }
  for (const n of arr(op.required)) { const f = entry(n); f.required = true; f.hidden = false; }
  for (const n of arr(op.optional)) entry(n).required = false;
  for (const r of arr(op.rename)) entry(r.field).label = str(r.label, 60) || undefined;
  if (arr(op.sections).length) {
    const placed = new Set<string>();
    const next = arr(op.sections).map((s: any) => {
      const title = str(s.title, 60) || fail('Toda seção precisa de título.');
      const old = layout.sections.find(x => norm(x.title) === norm(title));
      const fields = arr(s.fields).map(n => entry(n)).filter(f => !placed.has(f.key));
      fields.forEach(f => placed.add(f.key));
      return { id: old?.id || `sec_${randomUUID().slice(0, 8)}`, title, fields };
    });
    // campo não citado continua na seção onde estava
    for (const old of layout.sections) {
      const rest = old.fields.filter(f => !placed.has(f.key));
      if (!rest.length) continue;
      const target = next.find(s => s.id === old.id);
      if (target) target.fields.push(...rest);
      else next.push({ ...old, fields: rest });
    }
    layout.sections = next;
  }
  return { ...(row.duplicate_rule_config || { action: 'keep_recent', matchPhone: true, matchEmail: false, matchName: false }), _sheetLayout: layout };
}

const ORDER = ['create_funnel', 'update_funnel', 'set_fields', 'set_stages', 'set_sheet_layout', 'set_agent', 'set_distribution', 'archive_funnel', 'set_dashboard'];

export async function buildPlan(ctx: BuilderCtx, operations: any[]): Promise<{ changes: Change[]; world: World; defaults: string[] }> {
  if (!operations.length) fail('Informe as operações em "operations".');
  if (operations.length > 20) fail('Proponha no máximo 20 operações por vez.');
  const w = await loadWorld(ctx);
  const drafts = new Map<string, Draft>();
  const defaults: string[] = [];
  let dashboard: Change | null = null;

  const draftOf = (value: unknown): Draft => {
    const created = [...drafts.values()].find(d => !d.original && norm(d.row.name) === norm(value));
    if (created) return created;
    const f = findFunnel(w, value);
    if (!drafts.has(f.id)) drafts.set(f.id, { row: clone(f), original: f, archive: false });
    return drafts.get(f.id)!;
  };
  const setStages = (d: Draft, stages: any[]) => { d.row.stages = stages; d.row.stages_count = stages.length; };
  const applyMeta = (d: Draft, op: any) => {
    if (op.description !== undefined) d.row.description = str(op.description, 300);
    if (op.icon !== undefined) d.row.icon = icon(op.icon, FUNNEL_ICONS, d.row.icon);
    if (op.color !== undefined) d.row.badge_color = color(op.color, d.row.badge_color);
    if (op.tags !== undefined) d.row.predefined_tags = arr(op.tags).map(t => str(t, 40)).filter(Boolean).slice(0, 50);
    if (op.loss_reasons !== undefined) d.row.loss_reasons = arr(op.loss_reasons).map(t => str(t, 80)).filter(Boolean).slice(0, 30);
  };
  const addFields = (d: Draft, list: any[]) => {
    for (const spec of list) {
      const f = buildField(spec, null);
      if (arr(d.row.custom_fields).some((c: any) => norm(c.label) === norm(f.label))) fail(`Já existe um campo "${f.label}" neste funil.`);
      d.row.custom_fields = [...arr(d.row.custom_fields), f];
    }
  };

  const ops = [...operations].sort((a, b) => ORDER.indexOf(a?.op) - ORDER.indexOf(b?.op));
  for (const op of ops) {
    switch (op?.op) {
      case 'create_funnel': {
        const name = str(op.name, 60) || fail('Qual o nome do funil?');
        if (w.funnels.some(f => norm(f.name) === norm(name)) || [...drafts.values()].some(d => norm(d.row.name) === norm(name))) fail(`Já existe um funil chamado "${name}".`);
        const kind = oneOf(op.kind, ['comercial', 'pos_venda', 'subfunil'], 'Tipo do funil (kind)');
        let venueId: string | null = null;
        let parent: any = null;
        let parentStage: string | null = null;
        if (kind === 'subfunil') {
          parent = findFunnel(w, op.parent_funnel);
          if (parent.parent_funnel_id) fail('Subfunil não pode ter outro subfunil dentro.');
          parentStage = match(arr(parent.stages), op.parent_stage, (s: any) => s.name, (s: any) => s.id, 'etapa do funil principal').id;
          venueId = parent.venue_id;
        } else {
          if (!str(op.unit)) fail('Para qual unidade é o funil? Informe unit (nome ou "todas").');
          if (norm(op.unit) !== 'todas') venueId = match(w.venues, op.unit, v => v.name, v => v.id, 'unidade').id;
        }
        if (ctx.venueIds && (!venueId || !ctx.venueIds.includes(venueId))) fail('Esta pessoa só pode criar funis nas unidades dela.');
        const postSale = parent ? !!parent.is_post_sale : kind === 'pos_venda';
        if (!arr(op.stages).length) fail('Quais são as etapas do funil? Informe stages na ordem.');
        const id = randomUUID();
        const row: any = {
          id, master_id: ctx.masterId, venue_id: venueId, name, description: '', category: postSale ? 'Pós-Venda' : 'Vendas & Atendimento', badge: postSale ? 'Pós-Venda' : 'Atendimento',
          badge_color: postSale ? '#8B5CF6' : '#3B82F6', icon: postSale ? 'party' : 'target', is_post_sale: postSale, parent_funnel_id: parent?.id || null, parent_stage_id: parentStage,
          custom_fields: [], predefined_tags: [], loss_reasons: null, stages: [], stages_count: 0, agent_auto_activate: true, agent_rules: {}, distribution_mode: 'manual', assigned_sdr_ids: [], closer_ids: [], team_member_ids: [],
          duplicate_rule_config: { action: 'keep_recent', matchPhone: true, matchEmail: false, matchName: false }, order: w.funnels.length,
        };
        const d: Draft = { row, original: null, archive: false };
        applyMeta(d, op);
        addFields(d, arr(op.fields));
        drafts.set(id, d);
        setStages(d, buildStages(w, drafts, row, arr(op.stages)));
        if (parent) row.subfunnel_rules = { entry_stage: row.stages[0].id };
        if (op.icon === undefined) defaults.push(`ícone (${row.icon})`);
        if (op.color === undefined) defaults.push('cor');
        if (op.description === undefined) defaults.push('sem descrição');
        defaults.push('distribuição manual dos leads', 'sem número de WhatsApp ligado (isso é feito em Origens)');
        break;
      }
      case 'update_funnel': {
        const d = draftOf(op.funnel);
        if (op.name !== undefined) {
          const name = str(op.name, 60) || fail('Nome inválido.');
          if (w.funnels.some(f => f.id !== d.row.id && norm(f.name) === norm(name))) fail(`Já existe um funil chamado "${name}".`);
          d.row.name = name;
        }
        applyMeta(d, op);
        break;
      }
      case 'set_fields': {
        const d = draftOf(op.funnel);
        for (const spec of arr(op.update)) {
          const f = match(arr(d.row.custom_fields), spec.field, (c: any) => c.label, (c: any) => c.id, 'campo');
          d.row.custom_fields = d.row.custom_fields.map((c: any) => (c.id === f.id ? buildField(spec, c) : c));
        }
        for (const name of arr(op.remove)) {
          const f = match(arr(d.row.custom_fields), name, (c: any) => c.label, (c: any) => c.id, 'campo personalizado');
          const key = `cf_${f.id}`;
          d.row.custom_fields = d.row.custom_fields.filter((c: any) => c.id !== f.id);
          setStages(d, arr(d.row.stages).map((s: any) => ({ ...s, ...(s.requiredFieldKeys ? { requiredFieldKeys: s.requiredFieldKeys.filter((k: string) => k !== key) } : {}), ...(s.exitRequiredFieldKeys ? { exitRequiredFieldKeys: s.exitRequiredFieldKeys.filter((k: string) => k !== key) } : {}) })));
        }
        addFields(d, arr(op.add));
        break;
      }
      case 'set_stages': { const d = draftOf(op.funnel); setStages(d, buildStages(w, drafts, d.row, arr(op.stages))); break; }
      case 'set_sheet_layout': { const d = draftOf(op.funnel); d.row.duplicate_rule_config = buildSheet(w, d.row, op); break; }
      case 'set_agent': {
        const d = draftOf(op.funnel);
        if (op.auto_activate !== undefined) d.row.agent_auto_activate = !!op.auto_activate;
        if (op.rules !== undefined) d.row.agent_rules = buildAgentRules(w, d.row, op.rules);
        break;
      }
      case 'set_distribution': {
        const d = draftOf(op.funnel);
        const ids = (list: unknown) => arr(list).map(n => match(w.people, n, p => p.name, p => p.id, 'pessoa').id);
        if (op.mode !== undefined) d.row.distribution_mode = oneOf(op.mode, ['manual', 'round_robin'], 'Modo de distribuição');
        const mirror: Record<string, unknown> = {};
        if (op.sdrs !== undefined) d.row.assigned_sdr_ids = ids(op.sdrs);
        if (op.closers !== undefined) { d.row.closer_ids = ids(op.closers); mirror._closerIds = d.row.closer_ids; }
        if (op.team !== undefined) { d.row.team_member_ids = ids(op.team); mirror._teamMemberIds = d.row.team_member_ids; }
        if (Object.keys(mirror).length) d.row.duplicate_rule_config = { ...(d.row.duplicate_rule_config || {}), ...mirror };
        if (d.row.distribution_mode === 'round_robin' && !d.row.assigned_sdr_ids?.length) fail('Na distribuição automática, informe quais SDRs participam.');
        break;
      }
      case 'archive_funnel': {
        const d = draftOf(op.funnel);
        if (!d.original) fail('Não dá para arquivar um funil que ainda nem foi criado.');
        await checkArchivable(w, d.row);
        d.archive = true;
        break;
      }
      case 'set_dashboard': {
        const userId = w.person.collaboratorId || fail('O número desta pessoa não está vinculado a um usuário do F5; o dashboard é pessoal.');
        const blocks = arr(op.blocks).map(b => oneOf(b, Object.keys(DASH_BLOCKS), 'Bloco do dashboard'));
        if (!blocks.length) fail('Informe os blocos (blocks) na ordem desejada.');
        const numbers = arr(op.numbers).map(n => oneOf(n, Object.keys(DASH_NUMBERS), 'Número do dashboard'));
        if (numbers.length > 5) fail('No máximo 5 números.');
        const { data } = await db().from('dashboard_prefs').select('config').eq('master_id', ctx.masterId).eq('user_id', userId).eq('scope', 'main').maybeSingle();
        const old = arr((data?.config as any)?.v);
        const next = [
          ...[...new Set(blocks)].map(id => ({ ...(old.find((b: any) => b.id === id) || {}), id, w: old.find((b: any) => b.id === id)?.w || DASH_BLOCKS[id][1], ...(id === 'kpis' && numbers.length ? { slots: numbers.map(n => ({ metric: n, icon: DASH_NUMBERS[n][1] })) } : {}) })),
          ...old.filter((b: any) => b.view || b.kpi),
        ];
        dashboard = { kind: 'dashboard', target_id: userId, target_name: 'Seu dashboard principal', before: { config: data?.config ?? null }, after: { config: { v: next } } };
        break;
      }
      default: fail(`Operação "${op?.op}" não existe. Use: ${ORDER.join(', ')}.`);
    }
  }

  const changes: Change[] = [];
  for (const d of drafts.values()) {
    if (!d.original) { changes.push({ kind: 'create_funnel', target_id: d.row.id, target_name: d.row.name, before: null, after: d.row }); continue; }
    const keys = PATCHABLE.filter(k => !same(d.original[k], d.row[k]));
    if (keys.includes('stages')) await checkRemovedStages(ctx.masterId, d.original, d.row.stages);
    if (keys.length) changes.push({ kind: 'update_funnel', target_id: d.row.id, target_name: d.original.name, before: Object.fromEntries(keys.map(k => [k, d.original[k] ?? null])), after: Object.fromEntries(keys.map(k => [k, d.row[k] ?? null])) });
    if (d.archive) changes.push({ kind: 'archive_funnel', target_id: d.row.id, target_name: d.original.name, before: null, after: null });
  }
  if (dashboard) changes.push(dashboard);
  if (!changes.length) fail('Nada mudaria: a configuração pedida já é a atual.');
  return { changes, world: w, defaults: [...new Set(defaults)] };
}

const leadsIn = async (masterId: string, funnelId: string, stages?: string[]) => {
  let q = db().from('leads').select('id', { count: 'exact', head: true }).eq('master_id', masterId).eq('funnel_id', funnelId);
  if (stages) q = q.in('stage', stages);
  const { count, error } = await q;
  if (error) fail('Não consegui conferir os leads do funil.');
  return count || 0;
};

async function checkRemovedStages(masterId: string, original: any, next: any[]) {
  const removed = arr(original.stages).filter((s: any) => !next.some(n => n.id === s.id));
  if (!removed.length) return;
  const n = await leadsIn(masterId, original.id, removed.map((s: any) => s.id));
  if (n) fail(`${n} lead(s) estão nas etapas que seriam removidas (${removed.map((s: any) => s.name).join(', ')}). Peça para mover os leads antes, ou mantenha a etapa.`);
}

async function checkArchivable(w: World, funnel: any) {
  const m = w.ctx.masterId;
  const [leads, { count: sources }, { count: placements }] = await Promise.all([
    leadsIn(m, funnel.id),
    db().from('sources').select('id', { count: 'exact', head: true }).eq('master_id', m).eq('funnel_id', funnel.id),
    db().from('contract_funnel_placements').select('funnel_id', { count: 'exact', head: true }).eq('funnel_id', funnel.id),
  ]);
  if (leads) fail(`O funil "${funnel.name}" tem ${leads} lead(s). Eles precisam ser movidos antes de arquivar.`);
  if (sources) fail(`Há número ou origem apontando para "${funnel.name}". Troque isso em Origens antes.`);
  if (placements) fail(`"${funnel.name}" tem contratos no pós-venda.`);
  if (w.funnels.some(f => f.parent_funnel_id === funnel.id)) fail(`"${funnel.name}" tem subfunis. Arquive os subfunis antes.`);
  if (!funnel.is_post_sale && w.funnels.filter(f => !f.is_post_sale && !f.parent_funnel_id).length <= 1) fail('A conta precisa de pelo menos um funil comercial.');
}

/* ───────────── resumo em texto ───────────── */

function stageLine(w: World, funnelRow: any, s: any, i: number): string {
  const bits: string[] = [];
  if (s.responsibility && s.responsibility !== 'both') bits.push(`cuida: ${RESPONSIBILITY[s.responsibility]}`);
  if (s.visibility && s.visibility !== 'all') bits.push(`vê: ${VISIBILITY[s.visibility] || 'pessoas específicas'}`);
  if (s.requiredFieldKeys?.length) bits.push(`para entrar: ${s.requiredFieldKeys.map((k: string) => fieldLabel(funnelRow, k)).join(', ')}`);
  if (s.exitRequiredFieldKeys?.length) bits.push(`para sair: ${s.exitRequiredFieldKeys.map((k: string) => fieldLabel(funnelRow, k)).join(', ')}`);
  for (const t of arr(s.triggers)) {
    const target = t.targetFunnelId ? w.funnels.find(f => f.id === t.targetFunnelId)?.name : null;
    const avatar = t.agentId ? w.avatars.find(a => a.id === t.agentId)?.name : null;
    bits.push(`automação: ${TRIGGERS[t.type] || t.label || t.type}${target ? ` (${target})` : ''}${avatar ? ` (${avatar})` : ''}${t.whatsappTemplate ? `: "${t.whatsappTemplate}"` : ''}`);
  }
  if (s.hints) bits.push(`dica: ${String(s.hints).slice(0, 120)}`);
  return `${i + 1}. ${s.name}${bits.length ? ` (${bits.join('; ')})` : ''}`;
}

const fieldLine = (c: any) => `${c.label} [${TYPE_LABEL[c.type] || c.type}${c.options?.length ? `: ${c.options.join(', ')}` : ''}${c.required ? ', obrigatório' : ''}]`;

function ruleValue(w: World, row: any, key: string, value: any): string {
  if (value === undefined || value === null) return 'padrão';
  const kind = AGENT_RULES[key]?.kind;
  const stage = (id: string) => arr(row.stages).find((s: any) => s.id === id)?.name || id;
  const person = (id: string) => w.people.find(p => p.id === id)?.name || id;
  const avatar = (id: string) => w.avatars.find(a => a.id === id)?.name || id;
  if (kind === 'bool') return value ? 'sim' : 'não';
  if (kind === 'stage') return stage(value);
  if (kind === 'stages') return arr(value).map(stage).join(', ') || 'nenhuma';
  if (kind === 'priority') return Object.entries(value).map(([s, n]) => `${stage(s)} ${n}`).join(', ');
  if (kind === 'person') return person(value);
  if (kind === 'people') return arr(value).map(person).join(', ') || 'ninguém';
  if (kind === 'avatar') return avatar(value);
  if (kind === 'keywords') return arr(value).map((k: any) => `${k.keywords.join('/')} chama ${avatar(k.agent_id)}`).join('; ') || 'nenhuma';
  return String(value);
}

/** Texto do que vai mudar e se há remoção (que exige resposta digitada). */
export function describeChange(w: World, c: Change): { text: string; destructive: boolean } {
  if (c.kind === 'archive_funnel') return { text: `*ARQUIVAR o funil "${c.target_name}"* (fica 30 dias em Arquivados)`, destructive: true };
  if (c.kind === 'dashboard') {
    const blocks = arr(c.after?.config?.v);
    const slots = blocks.find((b: any) => b.id === 'kpis')?.slots;
    return { text: `*Seu dashboard principal*\nBlocos, na ordem: ${blocks.map((b: any) => DASH_BLOCKS[b.id]?.[0] || 'bloco criado por você').join(', ')}${slots ? `\nNúmeros: ${slots.map((s: any) => DASH_NUMBERS[s.metric]?.[0] || s.metric).join(', ')}` : ''}`, destructive: false };
  }
  const a = c.after!;
  const lines: string[] = [];
  let destructive = false;
  if (c.kind === 'create_funnel') {
    const parent = w.funnels.find(f => f.id === a.parent_funnel_id);
    lines.push(`*CRIAR ${parent ? `subfunil em "${parent.name}"` : a.is_post_sale ? 'funil de pós-venda' : 'funil comercial'} "${a.name}"* (${venueName(w, a.venue_id)})`);
    if (a.description) lines.push(a.description);
    lines.push('Etapas:', ...arr(a.stages).map((s: any, i: number) => stageLine(w, a, s, i)));
    if (a.custom_fields?.length) lines.push(`Campos: ${a.custom_fields.map(fieldLine).join('; ')}`);
    if (a.predefined_tags?.length) lines.push(`Tags: ${a.predefined_tags.join(', ')}`);
    if (a.loss_reasons?.length) lines.push(`Motivos de perda: ${a.loss_reasons.join(', ')}`);
    return { text: lines.join('\n'), destructive };
  }
  const b = c.before!;
  const current = w.funnels.find(f => f.id === c.target_id) || {};
  const row = { ...current, ...a };
  lines.push(`*Alterar o funil "${c.target_name}"*`);
  const simple: Record<string, string> = { name: 'Nome', description: 'Descrição', icon: 'Ícone', badge_color: 'Cor' };
  for (const [k, label] of Object.entries(simple)) if (k in a) lines.push(`${label}: ${b[k] || '(vazio)'} -> ${a[k] || '(vazio)'}`);
  if ('predefined_tags' in a) lines.push(`Tags: ${arr(a.predefined_tags).join(', ') || 'nenhuma'}`);
  if ('loss_reasons' in a) lines.push(`Motivos de perda: ${arr(a.loss_reasons).join(', ') || 'lista padrão'}`);
  if ('custom_fields' in a) {
    const before = arr(b.custom_fields), after = arr(a.custom_fields);
    const added = after.filter((x: any) => !before.some((y: any) => y.id === x.id));
    const removed = before.filter((x: any) => !after.some((y: any) => y.id === x.id));
    const changed = after.filter((x: any) => before.some((y: any) => y.id === x.id && !same(x, y)));
    if (added.length) lines.push(`Novos campos: ${added.map(fieldLine).join('; ')}`);
    if (changed.length) lines.push(`Campos alterados: ${changed.map(fieldLine).join('; ')}`);
    if (removed.length) { lines.push(`REMOVER campos: ${removed.map((x: any) => x.label).join(', ')}`); destructive = true; }
  }
  if ('stages' in a) {
    const removed = arr(b.stages).filter((s: any) => !arr(a.stages).some((n: any) => n.id === s.id));
    if (removed.length) { lines.push(`REMOVER etapas: ${removed.map((s: any) => s.name).join(', ')}`); destructive = true; }
    lines.push('Etapas como ficarão:', ...arr(a.stages).map((s: any, i: number) => `${stageLine(w, row, s, i)}${arr(b.stages).some((o: any) => o.id === s.id) ? '' : ' [nova]'}`));
  }
  if ('duplicate_rule_config' in a) {
    const next = a.duplicate_rule_config?._sheetLayout;
    if (next && !same(b.duplicate_rule_config?._sheetLayout, next)) {
      lines.push('Ficha como ficará:', ...next.sections.map((s: any) => {
        const shown = s.fields.filter((f: any) => !f.hidden && !f.removed).map((f: any) => `${f.label || fieldLabel(row, f.key)}${f.required ? ' (obrigatório)' : ''}`);
        const hidden = s.fields.filter((f: any) => f.hidden && !f.removed).map((f: any) => f.label || fieldLabel(row, f.key));
        return `- ${s.title}: ${shown.join(', ') || 'nada visível'}${hidden.length ? ` | ocultos: ${hidden.join(', ')}` : ''}`;
      }));
    }
  }
  if ('agent_auto_activate' in a) lines.push(`Avatar de prontidão em todo lead novo: ${a.agent_auto_activate ? 'sim' : 'não'}`);
  if ('agent_rules' in a) {
    for (const key of new Set([...Object.keys(b.agent_rules || {}), ...Object.keys(a.agent_rules || {})])) {
      if (same(b.agent_rules?.[key], a.agent_rules?.[key])) continue;
      lines.push(`${AGENT_RULES[key]?.label || key}: ${ruleValue(w, row, key, b.agent_rules?.[key])} -> ${ruleValue(w, row, key, a.agent_rules?.[key])}`);
    }
  }
  if ('distribution_mode' in a) lines.push(`Distribuição dos leads: ${a.distribution_mode === 'round_robin' ? 'automática (roleta)' : 'manual'}`);
  for (const [k, label] of [['assigned_sdr_ids', 'SDRs na distribuição'], ['closer_ids', 'Closers do funil'], ['team_member_ids', 'Equipe do funil']]) {
    if (k in a) lines.push(`${label}: ${arr(a[k]).map((id: string) => w.people.find(p => p.id === id)?.name || id).join(', ') || 'ninguém'}`);
  }
  return { text: lines.join('\n'), destructive };
}

const short = (changes: Change[]) => changes.map(c => (c.kind === 'create_funnel' ? `Criou o funil ${c.target_name}` : c.kind === 'archive_funnel' ? `Arquivou o funil ${c.target_name}` : c.kind === 'dashboard' ? 'Mudou o dashboard' : `Alterou o funil ${c.target_name}`)).join('; ');

/* ───────────── proposta e aprovação ───────────── */

/** Nível, plano, confirmação e conta liberada: conferidos ao propor e de novo ao aprovar. */
export async function builderBlock(masterId: string, contactId: string, phone: string): Promise<string | null> {
  const [{ data: contact }, { data: ent }, { data: locked }] = await Promise.all([
    db().from('fiore_contacts').select('level, verified_until, active, phone').eq('id', contactId).eq('master_id', masterId).maybeSingle(),
    db().rpc('f5_entitlements', { p_master: masterId }),
    db().rpc('f5_account_locked', { p_master: masterId }),
  ]);
  if (!contact?.active || contact.phone !== phone) return 'Este número não tem mais acesso ao Fiore.';
  if ((ent as any)?.modules?.assistente === false || (ent as any)?.modules?.fiore_construtor !== true) return 'O plano desta conta não inclui o Fiore Construtor.';
  if (contact.level !== 'construtor') return 'Esta pessoa não tem o nível Construtor. O Master define isso em Configurações, Fiore.';
  if (locked) return String(locked);
  return isVerified(contact.verified_until) ? null : 'Antes de alterar o sistema, confirme sua identidade (código no e-mail, ou senha no F5, aba Fiore).';
}

async function sendProposal(deps: BuilderDeps, phone: string, code: string, body: string, typed: boolean) {
  for (let rest = body; rest;) {
    const cut = rest.length <= 3800 ? rest.length : Math.max(rest.lastIndexOf('\n', 3800), 2000);
    await deps.send(phone, rest.slice(0, cut));
    rest = rest.slice(cut).trim();
  }
  const word = typed ? 'EXCLUIR' : 'APROVAR';
  const ask = typed
    ? `Essa mudança REMOVE coisas. Para aplicar, digite: EXCLUIR ${code}\nVale por 30 minutos.`
    : `Posso aplicar? Toque no botão ou responda APROVAR ${code}. Vale por 30 minutos.`;
  const choices = typed ? [`Recusar ${code}|RECUSAR ${code}`] : [`Aprovar ${code}|${word} ${code}`, `Recusar ${code}|RECUSAR ${code}`];
  await deps.menu(phone, ask, choices).catch(() => deps.send(phone, `${ask}\nPara recusar: RECUSAR ${code}`));
}

async function storeProposal(ctx: BuilderCtx, plan: { changes?: Change[]; undo?: string[]; publish?: PublishPlan['publish']; actions?: Action[] }, operations: unknown, summary: string, typed: boolean) {
  // só uma proposta aberta por pessoa: a nova substitui a anterior
  await db().from('fiore_proposals').update({ status: 'expired' }).eq('contact_id', ctx.contactId).eq('status', 'pending');
  const code = String(randomInt(1000, 10000));
  const { error } = await db().from('fiore_proposals').insert({
    master_id: ctx.masterId, contact_id: ctx.contactId, phone: ctx.phone, code, operations: operations ?? null, plan, summary, needs_typed: typed,
    venue_ids: ctx.venueIds, expires_at: new Date(Date.now() + PROPOSAL_TTL_MS).toISOString(),
  });
  if (error) fail('Não consegui registrar a proposta agora.');
  return code;
}

export async function proposeChanges(ctx: BuilderCtx, args: any, deps: BuilderDeps) {
  const blocked = await builderBlock(ctx.masterId, ctx.contactId, ctx.phone);
  if (blocked) fail(blocked);
  const operations = arr(args.operations);
  const { changes, world, defaults } = await buildPlan(ctx, operations);
  const parts = changes.map(c => describeChange(world, c));
  const destructive = parts.some(p => p.destructive);
  const summary = `*Proposta do Fiore*\n\n${parts.map(p => p.text).join('\n\n')}${defaults.length ? `\n\nFicou no padrão: ${defaults.join(', ')}.` : ''}`;
  const code = await storeProposal(ctx, { changes }, operations, summary, destructive);
  await sendProposal(deps, ctx.phone, code, summary, destructive);
  return { sent: true, note: 'O F5 já enviou o resumo e o pedido de aprovação no WhatsApp da pessoa. NÃO repita o resumo, não peça "sim" e não diga que foi feito: só a pessoa aprova, respondendo ao F5.' };
}

/** Publicar uma página montada com o Fiore: mesma aprovação por código das outras mudanças. */
export async function requestPublish(ctx: SiteCtx, args: any, deps: BuilderDeps) {
  const { plan, summary } = await publishRequest(ctx, args);
  const code = await storeProposal(ctx, plan, null, summary, false);
  await sendProposal(deps, ctx.phone, code, summary, false);
  return { sent: true, note: 'O F5 pediu a confirmação no WhatsApp da pessoa. Só ela confirma; não diga que foi publicada.' };
}

/** Ações do dia a dia (leads, agenda, avatares): mesma aprovação por código. */
export async function proposeActions(ctx: BuilderCtx, args: any, deps: BuilderDeps) {
  const blocked = await builderBlock(ctx.masterId, ctx.contactId, ctx.phone);
  if (blocked) fail(blocked);
  const { actions, summary } = await planActions(ctx, arr(args.actions)).catch(e => { throw e instanceof ActionError ? new BuilderError(e.message) : e; });
  const text = `*Proposta do Fiore*\n\n${summary}`;
  const code = await storeProposal(ctx, { actions }, args.actions, text, false);
  await sendProposal(deps, ctx.phone, code, text, false);
  return { sent: true, note: 'O F5 já enviou o resumo e o pedido de aprovação no WhatsApp da pessoa. NÃO repita o resumo e não diga que foi feito: só a pessoa aprova, respondendo ao F5.' };
}

/* ───────────── aplicar e desfazer ───────────── */

async function freshFunnel(masterId: string, id: string) {
  const { data } = await db().from('commercial_funnels').select('*').eq('id', id).eq('master_id', masterId).maybeSingle();
  return data;
}

async function archiveFunnel(masterId: string, id: string, actor: string) {
  const { data, error } = await db().rpc('f5_trash_delete_core', { p_master: masterId, p_kind: 'funnel', p_ids: [id], p_by: actor, p_source: 'fiore' });
  if (error || !data) fail(error?.message || 'Não consegui arquivar o funil.');
}

async function writeDashboard(masterId: string, userId: string, config: unknown) {
  const q = config === null
    ? db().from('dashboard_prefs').delete().eq('master_id', masterId).eq('user_id', userId).eq('scope', 'main')
    : db().from('dashboard_prefs').upsert({ master_id: masterId, user_id: userId, scope: 'main', config, updated_at: new Date().toISOString() });
  const { error } = await q;
  if (error) fail(error.message);
}

async function applyOne(masterId: string, c: Change, actor: string) {
  if (c.kind === 'create_funnel') {
    const { error } = await db().from('commercial_funnels').insert({ ...c.after, master_id: masterId });
    if (error) fail(error.message);
  } else if (c.kind === 'update_funnel') {
    const { error } = await db().from('commercial_funnels').update(c.after!).eq('id', c.target_id).eq('master_id', masterId);
    if (error) fail(error.message);
  } else if (c.kind === 'archive_funnel') await archiveFunnel(masterId, c.target_id, actor);
  else await writeDashboard(masterId, c.target_id, c.after!.config);
}

/** Aplica as mudanças aprovadas. Se o sistema mudou desde a proposta, nada é feito. */
export async function applyChanges(masterId: string, contactId: string, actor: string, proposalId: string | null, changes: Change[]) {
  for (const c of changes) {
    if (c.kind === 'update_funnel') {
      const now = await freshFunnel(masterId, c.target_id);
      if (!now || Object.keys(c.before!).some(k => !same(now[k] ?? null, c.before![k]))) fail(`O funil "${c.target_name}" foi alterado depois da proposta. Peça de novo para eu propor sobre a versão atual.`);
    }
  }
  const done: Change[] = [];
  try {
    for (const c of changes) {
      await applyOne(masterId, c, actor);
      done.push(c);
      const { error } = await db().from('fiore_changes').insert({ master_id: masterId, proposal_id: proposalId, contact_id: contactId, actor_name: actor, kind: c.kind, target_id: c.target_id, target_name: c.target_name, before: c.before, after: c.after, description: short([c]) });
      if (error) console.error('[fiore] histórico', error.message);
    }
  } catch (e) {
    throw new BuilderError(`${(e as Error).message}${done.length ? ` (já aplicado antes do erro: ${short(done)}; dá para desfazer)` : ''}`);
  }
}

/* ───────────── desfazer ───────────── */

async function changeById(masterId: string, id: string) {
  const since = new Date(Date.now() - UNDO_DAYS * 86400_000).toISOString();
  const { data } = await db().from('fiore_changes').select('*').eq('id', id).eq('master_id', masterId).is('undone_at', null).gte('created_at', since).maybeSingle();
  return data || fail(`Alteração não encontrada, já desfeita ou com mais de ${UNDO_DAYS} dias.`);
}

/** O que se perde ou o que alguém mudou depois. Quem confirma vê isto antes. */
export async function undoWarnings(masterId: string, c: any): Promise<string[]> {
  const out: string[] = [];
  if (c.kind === 'create_funnel') {
    const leads = await leadsIn(masterId, c.target_id).catch(() => 0);
    if (leads) fail(`O funil "${c.target_name}" já tem ${leads} lead(s). Mova os leads antes de desfazer a criação.`);
    if (!(await freshFunnel(masterId, c.target_id))) fail('Esse funil já não existe.');
    out.push(`O funil "${c.target_name}" vai para Arquivados (30 dias).`);
  } else if (c.kind === 'update_funnel') {
    const now = await freshFunnel(masterId, c.target_id);
    if (!now) fail('Esse funil já não existe.');
    const changedSince = Object.keys(c.after).filter(k => !same(now[k] ?? null, c.after[k]));
    if (changedSince.length) out.push('Alguém alterou este funil depois do Fiore; voltar apaga essa alteração mais nova.');
    if (c.before.stages) {
      const gone = arr(now.stages).filter((s: any) => !arr(c.before.stages).some((o: any) => o.id === s.id));
      const n = gone.length ? await leadsIn(masterId, c.target_id, gone.map((s: any) => s.id)) : 0;
      if (n) out.push(`${n} lead(s) estão em etapas que vão sumir (${gone.map((s: any) => s.name).join(', ')}); eles voltam para a primeira etapa.`);
    }
    if (c.before.custom_fields) {
      const gone = arr(now.custom_fields).filter((f: any) => !arr(c.before.custom_fields).some((o: any) => o.id === f.id));
      if (gone.length) out.push(`Os campos ${gone.map((f: any) => f.label).join(', ')} somem da ficha, junto com o que foi preenchido neles.`);
    }
  }
  return out;
}

export async function undoChange(masterId: string, id: string, actor: string) {
  const c = await changeById(masterId, id);
  await undoWarnings(masterId, c);
  if (c.kind === 'create_funnel') await archiveFunnel(masterId, c.target_id, actor);
  else if (c.kind === 'update_funnel') {
    if (c.before.stages) {
      const now = await freshFunnel(masterId, c.target_id);
      const gone = arr(now?.stages).filter((s: any) => !arr(c.before.stages).some((o: any) => o.id === s.id)).map((s: any) => s.id);
      if (gone.length && c.before.stages[0]) await db().from('leads').update({ stage: c.before.stages[0].id }).eq('master_id', masterId).eq('funnel_id', c.target_id).in('stage', gone);
    }
    const { error } = await db().from('commercial_funnels').update(c.before).eq('id', c.target_id).eq('master_id', masterId);
    if (error) fail(error.message);
  } else if (c.kind === 'archive_funnel') {
    const { data: item } = await db().from('f5_trash').select('id').eq('master_id', masterId).eq('entity_id', c.target_id).eq('kind', 'funnel').order('deleted_at', { ascending: false }).limit(1).maybeSingle();
    if (!item) fail('O funil não está mais nos Arquivados.');
    const { error } = await db().rpc('f5_trash_restore_core', { p_trash: item!.id, p_master: masterId });
    if (error) fail(error.message);
  } else await writeDashboard(masterId, c.target_id, c.before?.config ?? null);
  await db().from('fiore_changes').update({ undone_at: new Date().toISOString(), undone_by: actor }).eq('id', id).eq('master_id', masterId);
}

export async function listHistory(masterId: string, venueIds: string[] | null = null) {
  const since = new Date(Date.now() - UNDO_DAYS * 86400_000).toISOString();
  const { data } = await db().from('fiore_changes').select('id, target_id, kind, description, actor_name, created_at, undone_at, undone_by').eq('master_id', masterId).gte('created_at', since).order('created_at', { ascending: false }).limit(100);
  let list = data || [];
  if (venueIds) {
    const { data: fs } = await db().from('commercial_funnels').select('id').eq('master_id', masterId).in('venue_id', venueIds);
    const mine = new Set((fs || []).map((f: any) => f.id));
    list = list.filter((c: any) => c.kind === 'dashboard' || mine.has(c.target_id));
  }
  return list.map(({ target_id: _t, ...c }: any) => c);
}

export async function listChanges(ctx: BuilderCtx) {
  return { changes: await listHistory(ctx.masterId, ctx.venueIds), note: `Só dá para desfazer os últimos ${UNDO_DAYS} dias. Para desfazer use request_undo com o id.` };
}

export async function requestUndo(ctx: BuilderCtx, args: any, deps: BuilderDeps) {
  const blocked = await builderBlock(ctx.masterId, ctx.contactId, ctx.phone);
  if (blocked) fail(blocked);
  const visible = (await listHistory(ctx.masterId, ctx.venueIds)).filter((c: any) => !c.undone_at);
  const id = args.change_id ? String(args.change_id) : visible[0]?.id;
  if (!id || !isUuid(id) || !visible.some((c: any) => c.id === id)) fail('Não há alteração do Fiore para desfazer.');
  const c = await changeById(ctx.masterId, id);
  const warnings = await undoWarnings(ctx.masterId, c);
  const summary = `*Desfazer:* ${c.description} (${new Date(c.created_at).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })})${warnings.length ? `\n\nAtenção:\n- ${warnings.join('\n- ')}` : ''}`;
  const code = await storeProposal(ctx, { undo: [id] }, null, summary, false);
  await sendProposal(deps, ctx.phone, code, summary, false);
  return { sent: true, note: 'O F5 pediu a confirmação no WhatsApp da pessoa. Só ela confirma; não diga que foi desfeito.' };
}

const REPLY = /^\s*(aprovar|recusar|excluir)\s+(\d{4})\s*[.!]?\s*$/i;

/**
 * Resposta de aprovação lida pelo F5 ANTES do agente. Retorna true quando a mensagem era uma resposta a proposta.
 * Só vale para o mesmo telefone da proposta.
 */
export async function handleApprovalReply(phone: string, text: string, deps: BuilderDeps): Promise<boolean> {
  const m = REPLY.exec(text || '');
  if (!m) return false;
  const word = m[1].toUpperCase();
  const { data: p } = await db().from('fiore_proposals').select('*').eq('phone', phone).eq('code', m[2]).order('created_at', { ascending: false }).limit(1).maybeSingle();
  if (!p) return false;
  const say = (t: string) => deps.send(phone, t).catch(e => console.error('[fiore] construtor', e?.message));
  if (p.status !== 'pending') { await say(p.status === 'done' ? 'Essa proposta já foi aplicada.' : 'Essa proposta não vale mais. Me peça de novo.'); return true; }
  if (Date.parse(p.expires_at) < Date.now()) {
    await db().from('fiore_proposals').update({ status: 'expired' }).eq('id', p.id);
    await say('Essa proposta expirou. Me peça de novo.');
    return true;
  }
  if (word === 'RECUSAR') {
    await db().from('fiore_proposals').update({ status: 'rejected' }).eq('id', p.id).eq('status', 'pending');
    await say('Certo, não mudei nada.');
    return true;
  }
  if ((word === 'EXCLUIR') !== !!p.needs_typed) { await say(p.needs_typed ? `Essa mudança remove coisas: para aplicar, digite EXCLUIR ${p.code}.` : `Para aplicar, responda APROVAR ${p.code}.`); return true; }
  // trava a proposta antes de aplicar: dois toques no botão não aplicam duas vezes
  const { data: claimed } = await db().from('fiore_proposals').update({ status: 'approved' }).eq('id', p.id).eq('status', 'pending').select('id');
  if (!claimed?.length) return true;
  try {
    const blocked = await builderBlock(p.master_id, p.contact_id, phone);
    if (blocked) fail(blocked);
    const { data: contact } = await db().from('fiore_contacts').select('name').eq('id', p.contact_id).maybeSingle();
    const actor = contact?.name || 'Fiore';
    if (p.plan?.publish) {
      await applyPublish(p.master_id, p.plan.publish);
      await say(`Pronto, a página "${p.plan.publish.name}" está no ar.`);
    } else if (p.plan?.actions) {
      await say(`Feito: ${await applyActions(p.master_id, p.contact_id, p.plan.actions)}.`);
    } else if (p.plan?.undo) {
      for (const id of p.plan.undo) await undoChange(p.master_id, id, actor);
      await say('Pronto, voltei como estava antes.');
    } else {
      await applyChanges(p.master_id, p.contact_id, actor, p.id, p.plan.changes);
      await say(`Ficou pronto: ${short(p.plan.changes)}.\nSe o F5 estiver aberto, atualize a tela. Você pode desfazer nos próximos ${UNDO_DAYS} dias.`);
    }
    await db().from('fiore_proposals').update({ status: 'done' }).eq('id', p.id);
  } catch (e) {
    await db().from('fiore_proposals').update({ status: 'failed' }).eq('id', p.id);
    console.error('[fiore] construtor', (e as Error).message);
    await say(`Não consegui aplicar: ${(e as Error).message}`);
  }
  return true;
}
