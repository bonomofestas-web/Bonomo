import { db } from './mcp-scope.js';

/**
 * Avisos do Fiore por evento do sistema. Gatilhos do banco gravam eventos em fiore_events (só quando alguém quer o aviso);
 * a cada minuto o tick chama processFioreEvents: casa os eventos com os avisos ativos, monta o texto pronto (SDR, closer,
 * dia, horário...) e envia pelo número do Fiore. Sem fila do agente, sem IA: rápido, barato e previsível.
 * Isolamento: eventos e avisos têm master_id; o aviso só chega a quem enxerga a unidade do evento (escopo do vínculo).
 * Sobrecarga: excesso de eventos do mesmo tipo vira UM resumo e há teto de mensagens por pessoa por hora.
 */

export class AlertError extends Error {}

export interface AlertDeps {
  instanceFor: (phone: string) => Promise<{ token_ciphertext: string } | null | undefined>;
  sendText: (inst: { token_ciphertext: string }, phone: string, text: string) => Promise<unknown>;
  venueScopeOf: (masterId: string, collaboratorId: string | null) => Promise<string[] | null>;
}

interface AlertTypeDef { label: string; plural: string; desc: string; filters: string[]; example: string }

/** Catálogo de avisos disponíveis (o Fiore consulta antes de prometer qualquer coisa). */
export const ALERT_TYPES: Record<string, AlertTypeDef> = {
  'lead.created': { label: 'Lead novo', plural: 'novos leads', desc: 'Avisa quando chega um lead novo (não conta importações).', filters: ['units', 'sources', 'sdr'], example: 'Me avise sempre que chegar um lead novo no Espaço Realizar.' },
  'appointment.created': { label: 'Agendamento marcado', plural: 'agendamentos marcados', desc: 'Avisa quando alguém marca visita, degustação ou outro compromisso, com SDR, closer, dia e horário.', filters: ['units', 'kinds', 'sdr', 'closer'], example: 'Me avise quando marcarem uma degustação.' },
  'appointment.status': { label: 'Mudança de agendamento', plural: 'mudanças de agendamento', desc: 'Avisa quando uma visita ou degustação é confirmada, realizada, não comparece, é cancelada ou remarcada (inclusive a troca de data ou horário).', filters: ['units', 'kinds', 'statuses', 'sdr', 'closer'], example: 'Me avise quando cancelarem uma visita.' },
  'proposal.created': { label: 'Orçamento registrado', plural: 'orçamentos registrados', desc: 'Avisa quando um orçamento (proposta) é registrado, com valor, closer e SDR.', filters: ['units', 'sdr', 'closer'], example: 'Me avise de todo orçamento registrado.' },
  'contract.closed': { label: 'Venda fechada', plural: 'vendas fechadas', desc: 'Avisa quando um contrato é aprovado (venda fechada), com valor, SDR e closer.', filters: ['units', 'sdr', 'closer'], example: 'Me avise quando fecharem uma venda.' },
  'lead.stage_changed': { label: 'Lead mudou de etapa', plural: 'mudanças de etapa', desc: 'Avisa quando um lead chega a uma etapa do funil (ex.: Proposta enviada, Perdido).', filters: ['units', 'stage', 'sdr', 'closer'], example: 'Me avise quando um lead for para Proposta enviada.' },
  'goal.progress': { label: 'Meta atingiu uma porcentagem', plural: 'avisos de meta', desc: 'Avisa quando a meta do período da unidade chega a uma porcentagem (ex.: 50%, 80%, 100%). Métricas: revenue (faturamento), closings (contratos fechados), appointments (agendamentos realizados).', filters: ['units', 'metric', 'thresholds'], example: 'Me avise quando a meta de faturamento chegar a 80% e quando bater.' },
};

const FILTER_HELP: Record<string, string> = {
  units: 'units: lista de nomes de unidade (vazio = todas as unidades que você enxerga)',
  sources: 'sources: origens do lead (texto, contém)',
  sdr: 'sdr: nome do SDR (texto, contém)',
  closer: 'closer: nome do closer (texto, contém)',
  kinds: 'kinds: "tasting" (degustação), "visit" (visita)',
  statuses: 'statuses: "completed" (realizado), "canceled" (cancelado)',
  stage: 'stage: nome da etapa (texto, contém)',
  metric: 'metric: "revenue", "closings" ou "appointments"',
  thresholds: 'thresholds: porcentagens, ex.: [50, 80, 100]',
};

export const alertCatalog = () => Object.entries(ALERT_TYPES).map(([type, d]) => ({ type, label: d.label, description: d.desc, filters: d.filters.map(f => FILTER_HELP[f]), example: d.example }));

/* ───────────── Filtros ───────────── */

export interface AlertFilters { units?: string[]; sources?: string[]; sdr?: string; closer?: string; kinds?: string[]; statuses?: string[]; stage?: string; metric?: string; thresholds?: number[] }

/** Valida e normaliza os filtros pedidos; nomes de unidade viram ids, sempre dentro das unidades que a pessoa enxerga. */
export async function normalizeFilters(masterId: string, venueIds: string[] | null, type: string, raw: any): Promise<AlertFilters> {
  const def = ALERT_TYPES[type];
  if (!def) throw new AlertError('Tipo de aviso inexistente. Consulte list_alert_types.');
  const f = raw && typeof raw === 'object' ? raw : {};
  const out: AlertFilters = {};
  const text = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, 80) : undefined);
  const list = (v: unknown) => (Array.isArray(v) ? v : v ? [v] : []).map(x => String(x).trim()).filter(Boolean).slice(0, 20);
  if (def.filters.includes('units') && list(f.units).length) {
    const { data: venues } = await db().from('venues').select('id, name').eq('master_id', masterId);
    const mine = (venues || []).filter((v: any) => !venueIds || venueIds.includes(v.id));
    const ids = new Set<string>();
    for (const w of list(f.units)) {
      const low = w.toLowerCase();
      const hit = mine.filter((v: any) => v.id === w || String(v.name).toLowerCase() === low || String(v.name).toLowerCase().includes(low));
      if (!hit.length) throw new AlertError(`Unidade "${w}" não encontrada entre as que você enxerga.`);
      hit.forEach((v: any) => ids.add(v.id));
    }
    out.units = [...ids];
  }
  if (def.filters.includes('sources') && list(f.sources).length) out.sources = list(f.sources);
  if (def.filters.includes('sdr') && text(f.sdr)) out.sdr = text(f.sdr);
  if (def.filters.includes('closer') && text(f.closer)) out.closer = text(f.closer);
  if (def.filters.includes('stage') && text(f.stage)) out.stage = text(f.stage);
  if (def.filters.includes('kinds') && list(f.kinds).length) {
    const kinds = list(f.kinds).map(k => (/degust|tasting/i.test(k) ? 'tasting' : /visit/i.test(k) ? 'visit' : k.toLowerCase()));
    out.kinds = [...new Set(kinds)];
  }
  if (def.filters.includes('statuses') && list(f.statuses).length) {
    out.statuses = [...new Set(list(f.statuses).map(s => (/cancel/i.test(s) ? 'canceled' : /realiz|complet/i.test(s) ? 'completed' : s.toLowerCase())))];
  }
  if (type === 'goal.progress') {
    const metric = String(f.metric || 'revenue').toLowerCase();
    if (!['revenue', 'closings', 'appointments'].includes(metric)) throw new AlertError('metric deve ser revenue, closings ou appointments.');
    out.metric = metric;
    const th: number[] = (Array.isArray(f.thresholds) ? f.thresholds : [f.thresholds ?? 100]).map((x: unknown) => Number(x)).filter((n: number) => Number.isFinite(n) && n > 0 && n <= 300).slice(0, 8);
    out.thresholds = [...new Set<number>(th.length ? th : [100])].sort((a, b) => a - b);
  }
  return out;
}

/* ───────────── Texto pronto ───────────── */

const WEEKDAYS = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];
const dateBr = (d?: string) => {
  const m = String(d || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return String(d || '');
  const wd = WEEKDAYS[new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], 12)).getUTCDay()];
  return `${m[3]}/${m[2]} (${wd})`;
};
const money = (n: unknown) => Number(n || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const line = (k: string, v: unknown) => (v == null || v === '' ? '' : `\n${k}: ${v}`);

const KIND_LABEL: Record<string, string> = { tasting: 'Degustação', visit: 'Visita' };
const STATUS_LABEL: Record<string, string> = { completed: 'realizada', canceled: 'cancelada', cancelled: 'cancelada', scheduled: 'marcada', confirmed: 'confirmada', no_show: 'não compareceu', rescheduled: 'remarcada', in_progress: 'em andamento' };

/** Tipo do agendamento: o campo do banco quando existe; senão, pelo nome ("Degustação Gastronômica • Fulana"). */
const kindOf = (d: Record<string, any>): string => {
  const k = String(d.kind || '').toLowerCase();
  if (k === 'tasting' || k === 'visit') return k;
  const t = `${d.title || ''} ${d.category || ''}`;
  if (/degust|tasting/i.test(t)) return 'tasting';
  if (/visit/i.test(t)) return 'visit';
  return k;
};
/** Nome do cliente: o campo do agendamento ou o que vem depois do "•" no título. */
/** Nome do tipo de agendamento: o padrão (Degustação/Visita) ou o título que a pessoa deu ao tipo ("Reunião de alinhamento • Cliente"). */
const typeLabelOf = (d: Record<string, any>): string => KIND_LABEL[kindOf(d)] || String(d.category || '').trim() || String(d.title || '').split('•')[0].trim() || 'Agendamento';
const clientOf = (d: Record<string, any>): string => String(d.lead_name || '').trim() || String(d.title || '').split('•').slice(1).join('•').trim() || '-';

/** Quem marcou e o SDR: o agente de IA aparece como autor e o SDR humano como apoio. */
function bookedLines(d: Record<string, any>): string {
  if (d.booked_by_agent && d.booked_by) return `${line('Marcado por', `${d.booked_by} (Avatar de IA)`)}${line('SDR de apoio', d.sdr)}`;
  if (d.booked_by && d.booked_by !== d.sdr) return `${line('Marcado por', d.booked_by)}${line('SDR', d.sdr)}`;
  return line('SDR', d.sdr);
}

export function eventText(type: string, d: Record<string, any>): string {
  switch (type) {
    case 'lead.created': {
      const nome = String(d.name || '').trim();
      const fone = String(d.phone || '').replace(/\D/g, '');
      const foneFmt = fone.length >= 12 ? `+${fone.slice(0, 2)} (${fone.slice(2, 4)}) ${fone.slice(4, -4)}-${fone.slice(-4)}` : fone.length >= 10 ? `(${fone.slice(0, 2)}) ${fone.slice(2, -4)}-${fone.slice(-4)}` : fone;
      const ehTelefone = !nome || /^\+?[\d\s()-]{8,}$/.test(nome);
      // Origem: o canal (número/formulário) e, quando houver, de onde veio (Google, Instagram, UTM)
      const canal = [d.sub_source, d.utm_source && d.utm_source !== d.sub_source ? d.utm_source : '', d.utm_medium].filter(Boolean).join(' / ');
      return `*Novo lead*\n${ehTelefone ? (d.code || 'Sem nome') : nome}${ehTelefone ? '' : line('Código', d.code)}${line('Telefone', foneFmt)}${line('Funil', d.funnel)}${line('Origem', d.source)}${line('Veio de', canal)}${line('Campanha', d.utm_campaign)}${line('Unidade', d.unit)}${line('SDR', d.sdr)}`;
    }
    case 'appointment.created': {
      const k = typeLabelOf(d);
      return `*${k} marcada*\nCliente: ${clientOf(d)}\nDia: ${dateBr(d.date)} às ${d.time || '-'}${line('Pessoas', d.pax)}${bookedLines(d)}${line('Closer', d.closer)}${line('Unidade', d.unit)}`;
    }
    case 'appointment.status': {
      const k = typeLabelOf(d);
      // Remarcação: um aviso só, "de ... para ..."
      if (d.status === 'rescheduled' && d.prev_date) {
        return `*${k} remarcada*\nCliente: ${clientOf(d)}\nDe: ${dateBr(d.prev_date)} às ${d.prev_time || '-'}\nPara: ${dateBr(d.date)} às ${d.time || '-'}${line('Responsável', d.responsible)}${bookedLines(d)}${line('Unidade', d.unit)}`;
      }
      return `*${k} ${STATUS_LABEL[d.status] || d.status}*\nCliente: ${clientOf(d)}\nDia: ${dateBr(d.date)} às ${d.time || '-'}${bookedLines(d)}${line('Closer', d.closer)}${line('Unidade', d.unit)}`;
    }
    case 'proposal.created': return `*Orçamento registrado*\nCliente: ${d.name || '-'}${d.amount ? `\nValor: ${money(d.amount)}` : ''}${line('Pacote', d.package)}${line('Evento', [d.event_type, d.event_date ? dateBr(d.event_date) : ''].filter(Boolean).join(' - '))}${line('SDR', d.sdr)}${line('Closer', d.closer)}${line('Unidade', d.unit)}`;
    case 'contract.closed': return `*Venda fechada*\nCliente: ${d.name || '-'}${d.amount ? `\nValor: ${money(d.amount)}` : ''}${line('Pacote', d.package)}${line('Evento', [d.event_type, d.event_date ? dateBr(d.event_date) : ''].filter(Boolean).join(' - '))}${line('SDR', d.sdr)}${line('Closer', d.closer)}${line('Unidade', d.unit)}`;
    case 'lead.stage_changed': return `*Lead mudou de etapa*\n${d.name || '-'}\nDe: ${d.from || '-'}\nPara: ${d.to || '-'}${line('SDR', d.sdr)}${line('Closer', d.closer)}${line('Unidade', d.unit)}`;
    case 'goal.progress': {
      const M: Record<string, string> = { revenue: 'faturamento', closings: 'contratos fechados', appointments: 'agendamentos realizados' };
      const fmt = (v: number) => (d.metric === 'revenue' ? money(v) : String(v));
      return `*${d.pct >= 100 ? 'Meta batida' : `Meta em ${d.threshold}%`}*\nMeta de ${M[d.metric] || d.metric}${d.unit ? ` (${d.unit})` : ''}\nRealizado: ${fmt(d.actual)} de ${fmt(d.target)} (${d.pct}%)${line('Período', `${dateBr(d.starts_on)} a ${dateBr(d.ends_on)}`)}`;
    }
  }
  return 'Novo evento no sistema.';
}

function summaryText(type: string, events: Array<{ data: Record<string, any> }>, since?: string): string {
  const def = ALERT_TYPES[type];
  const byUnit = new Map<string, number>();
  for (const e of events) { const u = String(e.data.unit || 'Sem unidade'); byUnit.set(u, (byUnit.get(u) || 0) + 1); }
  const units = [...byUnit.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6).map(([u, n]) => `${u} ${n}`).join(', ');
  let extra = '';
  if (type === 'contract.closed' || type === 'proposal.created') extra = `\nTotal: ${money(events.reduce((s, e) => s + Number(e.data.amount || 0), 0))}`;
  return `*${events.length} ${def?.plural || 'eventos'}${since ? ` ${since}` : ''}*${units ? `\n${units}` : ''}${extra}`;
}

/* ───────────── Casamento de eventos e avisos ───────────── */

const has = (hay: unknown, needle?: string) => !needle || String(hay || '').toLowerCase().includes(needle.toLowerCase());

function matches(f: AlertFilters, ev: { venue_id: string | null; data: Record<string, any> }, scope: string[] | null): boolean {
  if (scope && (!ev.venue_id || !scope.includes(ev.venue_id))) return false;
  if (f.units?.length && (!ev.venue_id || !f.units.includes(ev.venue_id))) return false;
  const d = ev.data;
  if (f.kinds?.length && !f.kinds.includes(kindOf(d)) && !f.kinds.some(k => has(d.category, k))) return false;
  if (f.statuses?.length && !f.statuses.includes(String(d.status || '').toLowerCase())) return false;
  if (!has(d.sdr, f.sdr) || !has(d.closer || d.responsible, f.closer) || !has(d.to, f.stage)) return false;
  if (f.sources?.length && !f.sources.some(s => has(d.source, s))) return false;
  return true;
}

const MAX_INDIVIDUAL = 5;
const MAX_PER_HOUR = 20;
const STALE_MS = 3600_000;

interface AlertRow { id: string; master_id: string; contact_id: string; event_type: string; filters: AlertFilters; mode: string; digest_at: string | null; last_sent_at: string | null; sent_count: number }
interface ContactRow { id: string; phone: string; name: string; collaborator_id: string | null; master_id: string; active: boolean }

async function sentLastHour(contactId: string): Promise<number> {
  const { count } = await db().from('fiore_alert_log').select('id', { count: 'exact', head: true }).eq('contact_id', contactId).eq('kind', 'msg').gte('created_at', new Date(Date.now() - 3600_000).toISOString());
  return count || 0;
}

/** Envia o aviso e registra (não repete, conta no teto por hora). Devolve false se o envio falhou. */
/** Reserva as chaves no registro (indice unico): so quem consegue inserir pode enviar. */
async function reserveKeys(alert: AlertRow, contact: ContactRow, keys: string[]): Promise<Set<string>> {
  const { data } = await db().from('fiore_alert_log')
    .upsert(keys.map(k => ({ contact_id: contact.id, alert_id: alert.id, dedupe_key: k, kind: 'event' as const })), { onConflict: 'alert_id,dedupe_key', ignoreDuplicates: true })
    .select('dedupe_key');
  return new Set((data || []).map((r: any) => r.dedupe_key));
}
async function releaseKeys(alert: AlertRow, keys: string[]): Promise<void> {
  await db().from('fiore_alert_log').delete().eq('alert_id', alert.id).in('dedupe_key', keys);
}

async function deliver(deps: AlertDeps, alert: AlertRow, contact: ContactRow, text: string, keys: string[]): Promise<boolean> {
  const inst = await deps.instanceFor(contact.phone);
  if (!inst) { await db().from('fiore_alerts').update({ last_error: 'Nenhum número do Fiore conectado.' }).eq('id', alert.id); return false; }
  try {
    await deps.sendText(inst, contact.phone, text);
  } catch (e: any) {
    await db().from('fiore_alerts').update({ last_error: String(e?.message || 'Falha no envio.').slice(0, 200) }).eq('id', alert.id);
    return false;
  }
  const rows = [{ contact_id: contact.id, alert_id: alert.id, dedupe_key: `msg:${Date.now()}:${Math.random().toString(36).slice(2, 8)}`, kind: 'msg' as const },
    ...keys.map(k => ({ contact_id: contact.id, alert_id: alert.id, dedupe_key: k, kind: 'event' as const }))];
  await db().from('fiore_alert_log').upsert(rows, { onConflict: 'alert_id,dedupe_key', ignoreDuplicates: true });
  await db().from('fiore_alerts').update({ last_sent_at: new Date().toISOString(), sent_count: alert.sent_count + 1, last_error: null }).eq('id', alert.id);
  alert.sent_count += 1;
  return true;
}

/** Avisos instantâneos: eventos pendentes da caixa. Roda no tick (a cada minuto). */
/** Agendamento lançado com data e hora já passadas (registro retroativo): não gera aviso. Horário de Brasília. */
const isPastAppointment = (date: unknown, time: unknown) => {
  const d = String(date || '').slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return false;
  const t = /^\d{1,2}:\d{2}/.exec(String(time || ''))?.[0];
  const at = Date.parse(`${d}T${t ? t.padStart(5, '0') : '23:59'}:00-03:00`);
  return Number.isFinite(at) && at < Date.now();
};

export async function processFioreEvents(deps: AlertDeps): Promise<{ events: number; sent: number }> {
  const { data: events } = await db().from('fiore_events').select('id, master_id, event_type, venue_id, data, occurred_at').is('processed_at', null).neq('event_type', 'appointment.assigned').order('occurred_at').limit(500);
  if (!events?.length) return { events: 0, sent: 0 };
  const now = Date.now();
  const skip = (e: any) => now - Date.parse(e.occurred_at) > STALE_MS || (e.event_type === 'appointment.created' && isPastAppointment(e.data?.date, e.data?.time));
  const fresh = events.filter((e: any) => !skip(e));
  const staleIds = events.filter(skip).map((e: any) => e.id);
  if (staleIds.length) await db().from('fiore_events').update({ processed_at: new Date().toISOString() }).in('id', staleIds);
  if (!fresh.length) return { events: events.length, sent: 0 };

  const masters = [...new Set(fresh.map((e: any) => e.master_id as string))];
  const { data: alertsRaw } = await db().from('fiore_alerts').select('id, master_id, contact_id, event_type, filters, mode, digest_at, last_sent_at, sent_count')
    .in('master_id', masters).eq('active', true).eq('mode', 'instant').neq('event_type', 'goal.progress');
  const alerts = (alertsRaw || []) as AlertRow[];
  const { data: contactsRaw } = alerts.length ? await db().from('fiore_contacts').select('id, phone, name, collaborator_id, master_id, active').in('id', [...new Set(alerts.map(a => a.contact_id))]) : { data: [] as any[] };
  const contacts = new Map<string, ContactRow>((contactsRaw || []).map((c: any) => [c.id, c]));
  const scopes = new Map<string, string[] | null>();
  const scopeOf = async (c: ContactRow) => {
    if (!scopes.has(c.id)) scopes.set(c.id, await deps.venueScopeOf(c.master_id, c.collaborator_id).catch(() => []));
    return scopes.get(c.id)!;
  };

  let sent = 0;
  const failedEvents = new Set<string>();
  for (const alert of alerts) {
    const contact = contacts.get(alert.contact_id);
    if (!contact || !contact.active) continue;
    const scope = await scopeOf(contact);
    if (scope && scope.length === 0) continue;
    const mine = fresh.filter((e: any) => e.master_id === alert.master_id && e.event_type === alert.event_type && matches(alert.filters || {}, e, scope));
    if (!mine.length) continue;
    // não repete o que já foi enviado a este aviso
    const { data: done } = await db().from('fiore_alert_log').select('dedupe_key').eq('alert_id', alert.id).in('dedupe_key', mine.map((e: any) => `evt:${e.id}`));
    const doneSet = new Set((done || []).map((r: any) => r.dedupe_key));
    const todo = mine.filter((e: any) => !doneSet.has(`evt:${e.id}`));
    if (!todo.length) continue;

    const budget = Math.max(0, MAX_PER_HOUR - await sentLastHour(contact.id));
    if (budget === 0) { todo.forEach((e: any) => failedEvents.add(e.id)); continue; }
    // Reserva antes de enviar: se outro tick pegou o mesmo evento ao mesmo tempo, este nao envia (nem marca como feito)
    const reserved = await reserveKeys(alert, contact, todo.map((e: any) => `evt:${e.id}`));
    todo.splice(0, todo.length, ...todo.filter((e: any) => {
      const mineNow = reserved.has(`evt:${e.id}`);
      if (!mineNow) failedEvents.add(e.id);
      return mineNow;
    }));
    if (!todo.length) continue;
    const keys = todo.map((e: any) => `evt:${e.id}`);
    let ok: boolean;
    if (todo.length > MAX_INDIVIDUAL || todo.length > budget) {
      ok = await deliver(deps, alert, contact, summaryText(alert.event_type, todo, 'agora'), keys);
      if (ok) sent++;
    } else {
      ok = true;
      for (const e of todo) {
        const one = await deliver(deps, alert, contact, eventText(alert.event_type, e.data), [`evt:${e.id}`]);
        if (one) sent++; else { ok = false; failedEvents.add(e.id); }
      }
    }
    if (!ok) {
      todo.forEach((e: any) => failedEvents.add(e.id));
      await releaseKeys(alert, keys); // falhou: libera para a proxima tentativa
    }
  }
  // evento fica pendente (nova tentativa no próximo minuto, até 1 h) só se algum envio falhou ou o teto da hora barrou
  const done = fresh.filter((e: any) => !failedEvents.has(e.id)).map((e: any) => e.id);
  if (done.length) await db().from('fiore_events').update({ processed_at: new Date().toISOString() }).in('id', done);
  return { events: events.length, sent };
}

/* ───────────── Resumo diário (modo digest) ───────────── */

const brNow = () => new Date(Date.now() - 3 * 3600_000);
const brStamp = (d: Date) => `${d.toISOString().slice(0, 10)} ${d.toISOString().slice(11, 16)}`;

export async function processDigests(deps: AlertDeps): Promise<number> {
  const { data } = await db().from('fiore_alerts').select('id, master_id, contact_id, event_type, filters, mode, digest_at, last_sent_at, sent_count').eq('active', true).eq('mode', 'digest').neq('event_type', 'goal.progress').limit(500);
  if (!data?.length) return 0;
  const nowBr = brNow();
  const today = nowBr.toISOString().slice(0, 10);
  let sent = 0;
  for (const alert of data as AlertRow[]) {
    const at = /^([01]\d|2[0-3]):[0-5]\d$/.test(alert.digest_at || '') ? alert.digest_at! : '18:00';
    if (brStamp(nowBr) < `${today} ${at}`) continue;
    const lastBr = alert.last_sent_at ? brStamp(new Date(Date.parse(alert.last_sent_at) - 3 * 3600_000)) : '';
    if (lastBr >= `${today} ${at}`) continue; // já saiu hoje
    const since = new Date(Math.max(alert.last_sent_at ? Date.parse(alert.last_sent_at) : 0, Date.now() - 26 * 3600_000)).toISOString();
    const { data: contactRow } = await db().from('fiore_contacts').select('id, phone, name, collaborator_id, master_id, active').eq('id', alert.contact_id).maybeSingle();
    if (!contactRow || contactRow.active === false) continue;
    const scope = await deps.venueScopeOf(contactRow.master_id, contactRow.collaborator_id).catch(() => []);
    if (scope && scope.length === 0) continue;
    const { data: evs } = await db().from('fiore_events').select('id, venue_id, data').eq('master_id', alert.master_id).eq('event_type', alert.event_type).gt('occurred_at', since).order('occurred_at').limit(2000);
    const mine = (evs || []).filter((e: any) => matches(alert.filters || {}, e, scope));
    if (!mine.length) { await db().from('fiore_alerts').update({ last_sent_at: new Date().toISOString() }).eq('id', alert.id); continue; }
    const body = mine.length <= 10
      ? `*Resumo: ${ALERT_TYPES[alert.event_type]?.label || 'eventos'}*\n\n` + mine.map((e: any) => eventText(alert.event_type, e.data)).join('\n\n')
      : summaryText(alert.event_type, mine as any, 'no período');
    if (await deliver(deps, alert, contactRow as ContactRow, body.slice(0, 3800), [])) sent++;
  }
  return sent;
}

/* ───────────── Metas ───────────── */

/** Realizado do período da meta (mesmas definições da tela de metas: faturamento e contratos pelo fechamento, agendamentos realizados). */
async function goalActual(masterId: string, venueId: string, metric: string, from: string, to: string): Promise<number> {
  if (metric === 'appointments') {
    const { count } = await db().from('appointments').select('id', { count: 'exact', head: true }).eq('venue_id', venueId).eq('status', 'completed').gte('date', from).lte('date', to);
    return count || 0;
  }
  let sum = 0, n = 0;
  for (let off = 0; off < 20000; off += 1000) {
    const { data } = await db().from('contracts').select('total_amount').eq('master_id', masterId).eq('venue_id', venueId).eq('approval_status', 'approved').gte('closed_at', from).lte('closed_at', to).order('id').range(off, off + 999);
    for (const r of data || []) { sum += Number((r as any).total_amount || 0); n++; }
    if (!data || data.length < 1000) break;
  }
  return metric === 'revenue' ? Math.round(sum * 100) / 100 : n;
}

/** Avisos de meta: varredura (não por linha). Cada (aviso, período, unidade, limite) dispara uma vez. */
export async function processGoalAlerts(deps: AlertDeps): Promise<number> {
  const { data } = await db().from('fiore_alerts').select('id, master_id, contact_id, event_type, filters, mode, digest_at, last_sent_at, sent_count').eq('active', true).eq('event_type', 'goal.progress').limit(500);
  if (!data?.length) return 0;
  const today = brNow().toISOString().slice(0, 10);
  let sent = 0;
  for (const alert of data as AlertRow[]) {
    const { data: contactRow } = await db().from('fiore_contacts').select('id, phone, name, collaborator_id, master_id, active').eq('id', alert.contact_id).maybeSingle();
    if (!contactRow || contactRow.active === false) continue;
    const scope = await deps.venueScopeOf(contactRow.master_id, contactRow.collaborator_id).catch(() => []);
    if (scope && scope.length === 0) continue;
    const f = alert.filters || {};
    const metric = f.metric || 'revenue';
    const col = metric === 'revenue' ? 'revenue_target' : metric === 'closings' ? 'closings_target' : 'appointments_target';
    let pq = db().from('goal_periods').select(`id, venue_id, starts_on, ends_on, ${col}`).eq('master_id', alert.master_id).lte('starts_on', today).gte('ends_on', today).gt(col, 0);
    if (scope) pq = pq.in('venue_id', scope);
    if (f.units?.length) pq = pq.in('venue_id', f.units);
    const { data: periods } = await pq.limit(50);
    if (!periods?.length) continue;
    const { data: venues } = await db().from('venues').select('id, name').in('id', periods.map((p: any) => p.venue_id));
    const vname = new Map((venues || []).map((v: any) => [v.id, v.name]));
    for (const p of periods as any[]) {
      const target = Number(p[col]);
      const actual = await goalActual(alert.master_id, p.venue_id, metric, p.starts_on, p.ends_on);
      const pct = Math.floor((actual / target) * 100);
      const hit = (f.thresholds || [100]).filter(t => pct >= t);
      if (!hit.length) continue;
      const keys = hit.map(t => `goal:${p.id}:${metric}:${t}`);
      const { data: done } = await db().from('fiore_alert_log').select('dedupe_key').eq('alert_id', alert.id).in('dedupe_key', keys);
      const doneSet = new Set((done || []).map((r: any) => r.dedupe_key));
      const fresh = hit.filter((t, i) => !doneSet.has(keys[i]));
      if (!fresh.length) continue;
      const top = Math.max(...fresh); // vários limites de uma vez (ex.: 80 e 100): manda só o mais alto e marca todos
      const text = eventText('goal.progress', { metric, threshold: top, pct, actual, target, unit: vname.get(p.venue_id), starts_on: p.starts_on, ends_on: p.ends_on });
      if (await deliver(deps, alert, contactRow as ContactRow, text, hit.map((t, i) => keys[i]))) sent++;
    }
  }
  return sent;
}

/** Limpeza: eventos e registros antigos. */
export async function cleanupAlerts(): Promise<void> {
  const cutoff = new Date(Date.now() - 3 * 86_400_000).toISOString();
  await db().from('fiore_events').delete().lt('occurred_at', cutoff);
  await db().from('fiore_alert_log').delete().eq('kind', 'msg').lt('created_at', new Date(Date.now() - 2 * 86_400_000).toISOString());
}

/* ───────────── Operações (tela e ferramentas do Fiore) ───────────── */

export interface AlertInput { contact_id: string; event_type: string; name?: string; filters?: unknown; mode?: string; digest_at?: string; created_via: string }

export async function addAlert(masterId: string, venueIds: string[] | null, input: AlertInput) {
  const def = ALERT_TYPES[input.event_type];
  if (!def) throw new AlertError('Tipo de aviso inexistente. Consulte list_alert_types.');
  const filters = await normalizeFilters(masterId, venueIds, input.event_type, input.filters);
  const mode = input.mode === 'digest' ? 'digest' : 'instant';
  if (mode === 'digest' && input.event_type === 'goal.progress') throw new AlertError('Aviso de meta é sempre instantâneo.');
  const at = mode === 'digest' ? (/^([01]\d|2[0-3]):[0-5]\d$/.test(String(input.digest_at || '')) ? String(input.digest_at) : '18:00') : null;
  const { count } = await db().from('fiore_alerts').select('id', { count: 'exact', head: true }).eq('contact_id', input.contact_id);
  if ((count || 0) >= 30) throw new AlertError('Limite de 30 avisos por pessoa.');
  const { data, error } = await db().from('fiore_alerts').insert({
    master_id: masterId, contact_id: input.contact_id, event_type: input.event_type, name: String(input.name || def.label).slice(0, 120),
    filters, mode, digest_at: at, created_via: input.created_via,
  }).select('id').single();
  if (error) throw new AlertError('Não consegui salvar o aviso.');
  return { id: data.id as string, label: def.label, filters, mode, digest_at: at };
}


/* ───────────── Ficha do agendamento para o vendedor (privado) ───────────── */

const SELLER_TYPE: Record<string, string> = { tasting: 'Degustação', visit: 'Visita' };

/** Quando um agendamento é designado a um vendedor, o Fiore manda a ficha completa no privado dele (telefone do cadastro). */
export async function processSellerNotices(deps: AlertDeps): Promise<{ sent: number }> {
  const { data: events } = await db().from('fiore_events').select('id, master_id, venue_id, data, occurred_at').eq('event_type', 'appointment.assigned').is('processed_at', null).order('occurred_at').limit(100);
  if (!events?.length) return { sent: 0 };
  let sent = 0;
  const finish = (id: string) => db().from('fiore_events').update({ processed_at: new Date().toISOString() }).eq('id', id);
  for (const ev of events as any[]) {
    if (Date.now() - Date.parse(ev.occurred_at) > STALE_MS) { await finish(ev.id); continue; }
    const apptId = String(ev.data?.appointment_id || ''), collabId = String(ev.data?.collaborator_id || '');
    const { data: a } = await db().from('appointments').select('id, venue_id, commitment_type, category, title, date, time, pax, notes, status, lead_id, lead_name, responsible_collaborator_id, scheduled_by_name').eq('id', apptId).maybeSingle();
    // mudou de responsável, foi cancelado antes do envio ou é registro retroativo: não avisa
    if (!a || isPastAppointment(a.date, a.time) || a.responsible_collaborator_id !== collabId || ['cancelled', 'canceled', 'completed'].includes(String(a.status || '').toLowerCase())) { await finish(ev.id); continue; }
    const { data: venue } = await db().from('venues').select('id, name, master_id').eq('id', a.venue_id).maybeSingle();
    const { data: seller } = await db().from('collaborators').select('id, name, phone, master_id, active').eq('id', collabId).maybeSingle();
    if (!venue || venue.master_id !== ev.master_id || !seller || seller.master_id !== ev.master_id || seller.active === false || !seller.phone) { await finish(ev.id); continue; }
    const { data: cfg } = await db().from('venue_agenda_configs').select('closer_auto_notify').eq('venue_id', a.venue_id).maybeSingle();
    if (cfg && cfg.closer_auto_notify === false) { await finish(ev.id); continue; }
    let lead: any = null;
    if (a.lead_id) {
      const { data } = await db().from('leads').select('name, phone, event_type, event_date, estimated_guests, estimated_budget, decision_makers, source_name, sdr_name, code').eq('id', a.lead_id).eq('master_id', ev.master_id).maybeSingle();
      lead = data;
    }
    const first = String(seller.name || '').split(/\s+/)[0] || 'time';
    const typeKey = a.commitment_type || (/degust|tasting|buffet/i.test(`${a.title || ''} ${a.category || ''}`) ? 'tasting' : /visit/i.test(`${a.title || ''} ${a.category || ''}`) ? 'visit' : '');
    const kind = SELLER_TYPE[typeKey] || 'Agendamento';
    const text = [
      `*${kind} designada para você*`,
      `Olá, ${first}! Você vai atender este cliente:`,
      '§',
      `*Lead:* ${lead?.name || a.lead_name || '-'}${lead?.code ? ` (${lead.code})` : ''}`,
      lead?.phone ? `*Telefone:* ${lead.phone}` : '',
      `*Dia e horário:* ${dateBr(a.date)} às ${a.time || '-'}`,
      `*Unidade:* ${venue.name}`,
      a.pax ? `*Acompanhantes no dia:* ${a.pax} pessoa(s)` : '',
      '§',
      lead?.event_type ? `*Tipo de evento:* ${[lead.event_type, lead.event_date ? dateBr(lead.event_date) : ''].filter(Boolean).join(' · ')}` : '',
      lead?.estimated_guests ? `*Convidados previstos:* ${lead.estimated_guests}` : '',
      lead?.estimated_budget ? `*Investimento previsto:* ${money(lead.estimated_budget)}` : '',
      lead?.decision_makers ? `*Decisores:* ${lead.decision_makers}` : '',
      lead?.source_name ? `*Origem:* ${lead.source_name}` : '',
      lead?.sdr_name ? `*SDR:* ${lead.sdr_name}` : '',
      a.notes ? `*Observações:* ${a.notes}` : '',
      a.scheduled_by_name ? `\n_Agendado por ${a.scheduled_by_name}._` : '',
    ].filter(l => l !== '').map(l => (l === '§' ? '' : l)).join('\n').trim();
    try {
      const inst = await deps.instanceFor(String(seller.phone));
      if (!inst) continue; // sem número do Fiore conectado: tenta de novo no próximo minuto (até 1 h)
      await deps.sendText(inst, String(seller.phone), text);
      sent++;
      await finish(ev.id);
    } catch (e: any) {
      console.warn('[fiore] aviso ao vendedor', e?.message);
    }
  }
  return { sent };
}

/* ───────────── Recuperação única: degustações marcadas na última semana ───────────── */

// Os avisos ficaram parados (o relógio do banco não acordava o servidor para eventos). Uma vez, cada aviso de agendamento
// que já existia recebe as degustações marcadas nos últimos 7 dias, em mensagens agrupadas. Nunca repete (chave no log)
// e avisos criados depois da data de corte não recebem.
const CATCHUP_KEY = 'catchup:tasting-7d:2026-12-11';
const CATCHUP_ALERTS_BEFORE = '2026-12-12T00:00:00Z';

export async function catchUpWeekTastings(deps: AlertDeps): Promise<number> {
  const { data: alertsRaw } = await db().from('fiore_alerts').select('id, master_id, contact_id, event_type, filters, mode, digest_at, last_sent_at, sent_count')
    .eq('active', true).eq('mode', 'instant').eq('event_type', 'appointment.created').lt('created_at', CATCHUP_ALERTS_BEFORE);
  const alerts = (alertsRaw || []) as AlertRow[];
  let sent = 0;
  for (const alert of alerts) {
    const kinds = alert.filters?.kinds;
    if (kinds?.length && !kinds.includes('tasting')) continue;
    const { data: finished } = await db().from('fiore_alert_log').select('id').eq('alert_id', alert.id).eq('dedupe_key', CATCHUP_KEY).maybeSingle();
    if (finished) continue;
    const { data: contact } = await db().from('fiore_contacts').select('id, phone, name, collaborator_id, master_id, active').eq('id', alert.contact_id).maybeSingle();
    if (!contact || contact.active === false || contact.master_id !== alert.master_id) continue;
    const scope: string[] | null = await deps.venueScopeOf(contact.master_id, contact.collaborator_id).catch((): string[] => []);
    if (scope && scope.length === 0) continue;

    // Só unidades do Master do aviso (e do alcance da pessoa)
    const { data: venues } = await db().from('venues').select('id, name').eq('master_id', alert.master_id);
    const venueName = new Map<string, string>(((venues || []) as any[]).filter(v => !scope || scope.includes(v.id)).map(v => [v.id, v.name] as [string, string]));
    if (!venueName.size) continue;
    const since = new Date(Date.now() - 7 * 86_400_000).toISOString();
    const { data: appts } = await db().from('appointments')
      .select('id, venue_id, title, category, commitment_type, lead_id, lead_name, status, date, time, pax, responsible_name, created_at')
      .in('venue_id', [...venueName.keys()]).gte('created_at', since).order('created_at').limit(300);
    const tastings = (appts || []).filter((a: any) => !/cancel/i.test(String(a.status || '')) && kindOf({ kind: a.commitment_type, title: a.title, category: a.category }) === 'tasting');
    const leadIds = [...new Set(tastings.map((a: any) => a.lead_id).filter(Boolean))] as string[];
    const { data: leads } = leadIds.length ? await db().from('leads').select('id, name, sdr_name, closer_name').eq('master_id', alert.master_id).in('id', leadIds) : { data: [] as any[] };
    const leadById = new Map<string, any>((leads || []).map((l: any) => [l.id, l]));
    const items = tastings.map((a: any) => {
      const l = a.lead_id ? leadById.get(a.lead_id) : null;
      return { id: a.id as string, venue_id: a.venue_id as string, data: { kind: 'tasting', title: a.title, category: a.category, lead_name: a.lead_name || l?.name || null, date: a.date, time: a.time, pax: a.pax, sdr: l?.sdr_name || null, closer: a.responsible_name || l?.closer_name || null, unit: venueName.get(a.venue_id) } as Record<string, any> };
    }).filter(i => matches(alert.filters || {}, i, scope));

    const keys: string[] = [CATCHUP_KEY];
    if (items.length) {
      // os eventos desses agendamentos já estão na caixa: marca como entregues para não chegarem de novo
      const { data: evs } = await db().from('fiore_events').select('id').eq('master_id', alert.master_id).eq('event_type', 'appointment.created').in('entity_id', items.map(i => i.id));
      (evs || []).forEach((e: any) => keys.push(`evt:${e.id}`));
      const blocks = items.map(i => eventText('appointment.created', i.data));
      const chunks: string[] = [];
      let cur = '';
      for (const b of blocks) {
        if (cur && (cur + '\n\n' + b).length > 3300) { chunks.push(cur); cur = ''; }
        cur = cur ? `${cur}\n\n${b}` : b;
      }
      if (cur) chunks.push(cur);
      let failed = false;
      for (let i = 0; i < chunks.length && !failed; i++) {
        const stepKey = `${CATCHUP_KEY}:${i}`;
        const { data: did } = await db().from('fiore_alert_log').select('id').eq('alert_id', alert.id).eq('dedupe_key', stepKey).maybeSingle();
        if (did) continue;
        const head = i === 0 ? `*Degustações marcadas nos últimos 7 dias (${items.length})*\n\n` : '';
        if (await deliver(deps, alert, contact as ContactRow, head + chunks[i], [stepKey, ...(i === 0 ? keys.filter(k => k !== CATCHUP_KEY) : [])])) sent++; else failed = true;
      }
      if (failed) continue; // tenta de novo no próximo minuto, sem repetir o que já saiu
    }
    await db().from('fiore_alert_log').upsert([{ contact_id: contact.id, alert_id: alert.id, dedupe_key: CATCHUP_KEY, kind: 'event' as const }], { onConflict: 'alert_id,dedupe_key', ignoreDuplicates: true });
  }
  return sent;
}
