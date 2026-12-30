import { createHash } from 'node:crypto';
import type { VercelRequest, VercelResponse } from '@vercel/node';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { mergeRules, type TvData, type TvEvent, type TvRules, type TvScreenView, type TvSlide, type TvWaiting, type TvCounts, type TvPeriod, type TvFill } from '../../src/types/tv.js';
import { computeAvailableSlots } from '../../src/utils/agendaSlots.js';
import { rankSdrs } from '../../src/utils/sdrScore.js';
import { buildSales, type Sale } from '../../src/utils/sales.js';
import { buildCommercialEvents, commitmentType } from '../../src/utils/commercialEvents.js';
import { appointmentCredit, createCreditResolver, keepCredit, supportMap, type CreditResolver } from '../../src/utils/supportCredit.js';
import { activeMasterId } from './require-user.js';

/**
 * /api/tv — Modo TV. A TV externa manda o token da tela e recebe SOMENTE os numeros prontos (nada de banco, nada de
 * escrita). O editor usa o mesmo calculo para a pre-visualizacao, com o login de quem edita.
 * Tudo escopado pelo master_id da tela e pelas unidades dela.
 *   { token, part: 'full' | 'live', since }          -> TV externa
 *   Authorization + { preview: { venueIds, slides, rules } } -> editor
 */

const SUPABASE_URL = process.env.VITE_SUPABASE_URL || '';
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || '';

const send = (res: VercelResponse, status: number, body: unknown) => {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(body));
};

let client: SupabaseClient | null = null;
const db = (): SupabaseClient => {
  if (!client) client = createClient(SUPABASE_URL, SERVICE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
  return client;
};

const dayFmt = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit' });
const dayOf = (v?: string | null) => (v ? dayFmt.format(new Date(v)) : '');
const addDays = (day: string, n: number) => {
  const d = new Date(`${day}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

interface Scope { masterId: string; venueIds: string[]; rules: TvRules; slides: TvSlide[] }

const clientName = (name: string | null | undefined, rules: TvRules) => {
  const n = String(name || 'Cliente').trim();
  return rules.showClientNames ? n : n.split(/\s+/)[0];
};

/** Funis marcados para nao contar (ex.: base de pos-venda). `entry` = por onde o lead entrou; `now` = onde ele esta. */
const funnelFilter = (rules: TvRules) => {
  const out = new Set((rules.excludedFunnelIds || []).map(String));
  return {
    active: out.size > 0,
    entry: (l: any) => !out.has(String(l?.entry_funnel_id || l?.funnel_id || '')),
    now: (l: any) => !out.has(String(l?.funnel_id || '')),
  };
};

/** Unidades pedidas que sao mesmo da conta. */
async function venuesOf(masterId: string, ids: string[]): Promise<string[]> {
  const { data } = await db().from('venues').select('id').eq('master_id', masterId);
  const own = (data || []).map((v: any) => String(v.id));
  return ids.length ? ids.filter(id => own.includes(id)) : [];
}

async function pages<T = any>(build: () => any, max = 20000): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; from < max; from += 1000) {
    const { data, error } = await build().range(from, from + 999);
    if (error) throw new Error(error.message);
    out.push(...(data || []));
    if (!data || data.length < 1000) break;
  }
  return out;
}

async function team(masterId: string) {
  const { data } = await db().from('collaborators').select('id, name, avatar_url').or(`master_id.eq.${masterId},id.eq.${masterId}`).limit(500);
  return new Map<string, { name: string; avatar?: string }>((data || []).map((c: any) => [String(c.id), {
    name: String(c.name || 'Equipe'), avatar: /^https?:\/\//.test(c.avatar_url || '') ? c.avatar_url : undefined,
  }]));
}

async function waitingList(s: Scope, people: Awaited<ReturnType<typeof team>>): Promise<TvWaiting[]> {
  const { data, error } = await db().from('leads').select('id, name, awaiting_reply_since, sdr_id, closer_id, is_archived, funnel_id')
    .eq('master_id', s.masterId).in('venue_id', s.venueIds)
    .gt('awaiting_reply_since', new Date(Date.now() - 24 * 3600_000).toISOString())
    .order('awaiting_reply_since').limit(100);
  if (error) return [];
  return (data || []).filter((l: any) => !l.is_archived && funnelFilter(s.rules).now(l)).map((l: any) => ({
    id: l.id, name: clientName(l.name, s.rules), since: l.awaiting_reply_since,
    owner: people.get(String(l.sdr_id || l.closer_id))?.name,
  }));
}

const PERIODS: TvPeriod[] = ['today', 'week', 'month', 'quarter'];

/** Entrada comercial e funil de qualificacao: leads criados no periodo e ate onde chegaram. */
async function cohortData(s: Scope, from: Record<TvPeriod, string>, until: Record<'today' | 'week' | 'month', string>, used: boolean) {
  const first = [from.quarter, from.month].sort()[0];
  const leads = used ? await pages(() => db().from('leads')
    .select('id, funnel_id, entry_funnel_id, created_at, source_name, mql_score, mql_answers, import_batch_id, vs:visit_commitment->>status, ts:tasting_commitment->>status')
    .eq('master_id', s.masterId).in('venue_id', s.venueIds).gte('created_at', `${first}T00:00:00-03:00`).order('id')) : [];
  const rows = leads.filter((l: any) => !l.import_batch_id && funnelFilter(s.rules).entry(l)).map((l: any) => ({ ...l, day: dayOf(l.created_at) }));
  const won = new Set<string>();
  const inAgenda = new Set<string>();
  const ids = rows.map((l: any) => String(l.id));
  for (let i = 0; i < ids.length; i += 200) {
    const part = ids.slice(i, i + 200);
    const { data: marked } = await db().from('appointments').select('lead_id, category, commitment_type, status').in('venue_id', s.venueIds).in('lead_id', part);
    (marked || []).filter((a: any) => !/cancel|resched/i.test(a.status || '') && (a.commitment_type || /degusta|visita/i.test(a.category || '')))
      .forEach((a: any) => inAgenda.add(String(a.lead_id)));
    for (const column of ['lead_id', 'origin_lead_id']) {
      const { data } = await db().from('contracts').select(column).eq('master_id', s.masterId).in('approval_status', ['approved', 'completed']).in(column, part);
      (data || []).forEach((c: any) => won.add(String(c[column])));
    }
  }
  // mesmas regras do dashboard (utils/leadJourney): sem MQL respondido, todos os captados sao a base
  const hasMql = (l: any) => Object.values(l.mql_answers || {}).some(Boolean) && Number.isFinite(Number(l.mql_score));
  const scheduled = (l: any) => inAgenda.has(String(l.id)) || [l.vs, l.ts].some(v => v && v !== 'not_scheduled');
  const intake = {} as TvData['intake'];
  const journey = {} as TvData['journey'];
  PERIODS.forEach(p => {
    const coh = rows.filter((l: any) => l.day >= from[p] && (p === 'quarter' || l.day <= until[p]));
    const bySource = new Map<string, number>();
    coh.forEach((l: any) => {
      const name = String(l.source_name || '').trim() || 'Sem origem';
      bySource.set(name, (bySource.get(name) || 0) + 1);
    });
    intake[p] = { total: coh.length, sources: Array.from(bySource, ([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count).slice(0, 6) };
    const mqlInUse = coh.some(hasMql);
    const base = mqlInUse ? coh.filter((l: any) => hasMql(l) && Number(l.mql_score) >= 10) : coh;
    journey[p] = {
      captured: coh.length, qualified: base.length, mqlInUse,
      scheduled: base.filter(scheduled).length, won: coh.filter((l: any) => won.has(String(l.id))).length,
    };
  });
  return { intake, journey };
}

/** Vendas pela regra do dashboard (utils/sales): contratos aprovados + leads ganhos sem contrato, com data. */
async function salesOf(s: Scope, contracts: any[], funnels: any[]): Promise<Sale[]> {
  const wonStages = new Set<string>(['contract_signed']);
  funnels.filter(f => !f.is_post_sale).forEach(f => (Array.isArray(f.stages) ? f.stages : []).forEach((st: any) => { if (st.isWon) wonStages.add(String(st.id)); }));
  const rows = await pages(() => db().from('leads')
    .select('id, venue_id, contact_id, phone, funnel_id, entry_funnel_id, sdr_id, closer_id, deal_value, contract_date, removed:custom_field_values->>is_removed_from_funnel')
    .eq('master_id', s.masterId).in('venue_id', s.venueIds).in('stage', Array.from(wonStages)).order('id'));
  const won = rows.filter((l: any) => String(l.removed) !== 'true' && funnelFilter(s.rules).entry(l));
  // valor e data: a ficha de cliente do pós-venda vale quando o lead não tem
  const client = new Map<string, any>();
  const ids = won.map((l: any) => String(l.id));
  for (let i = 0; i < ids.length; i += 200) {
    const { data } = await db().from('clients').select('commercial_lead_id, base_contract_value, deal_value, contract_date')
      .eq('master_id', s.masterId).in('commercial_lead_id', ids.slice(i, i + 200));
    (data || []).forEach((c: any) => client.set(String(c.commercial_lead_id), c));
  }
  return buildSales(
    contracts.filter((c: any) => c.closed_at || !c.import_key).map((c: any) => ({
      id: String(c.id), venueId: String(c.venue_id), total: Number(c.total_amount || 0),
      closedAt: c.closed_at ? String(c.closed_at).slice(0, 10) : dayOf(c.approved_at || c.created_at),
      originLeadId: c.origin_lead_id || c.lead_id, contactId: c.contact_id, phone: c.phone, closerId: c.closer_id, sdrId: c.sdr_id,
    })),
    won.map((l: any) => {
      const c = client.get(String(l.id));
      return {
        id: String(l.id), venueId: String(l.venue_id), contactId: l.contact_id, phone: l.phone, closerId: l.closer_id, sdrId: l.sdr_id,
        value: Number((c && (c.base_contract_value || c.deal_value)) || l.deal_value || 0),
        date: String(l.contract_date || c?.contract_date || '').slice(0, 10) || null,
      };
    }),
  ).sales;
}

/** Regra do SDR de apoio (utils/supportCredit) com as leituras feitas pelo servidor, só dos leads em jogo. */
async function supportCredit(s: Scope, funnels: any[], leads: any[], inPlay: string[]): Promise<{ credit: CreditResolver; agents: Set<string> }> {
  const { data: bots, error } = await db().from('collaborators').select('id').eq('master_id', s.masterId).eq('is_agent', true);
  if (error) throw new Error(error.message);
  const agents = new Set<string>((bots || []).map((c: any) => String(c.id)));
  const support = supportMap(funnels.map((f: any) => ({ venueDistributionConfig: f.venue_distribution_config || {} })));
  if (!support.size || !agents.size) return { credit: keepCredit, agents };
  const ids = [...new Set(inPlay.filter(Boolean))];
  const agentFirst = new Map<string, number>();
  const handoffs = new Map<string, number[]>();
  for (let i = 0; i < ids.length; i += 100) {
    const rows = await pages(() => db().from('lead_activities').select('lead_id, author_id, type, title, timestamp, end:metadata->>isSessionEnd')
      .eq('master_id', s.masterId).in('lead_id', ids.slice(i, i + 100)).in('type', ['contact', 'note']).in('author_id', [...agents]).order('timestamp').order('id'));
    rows.forEach((r: any) => {
      const at = Date.parse(r.timestamp);
      if (r.type === 'note') { if (r.title === 'Agente passou para a equipe') handoffs.set(r.lead_id, [...(handoffs.get(r.lead_id) || []), at]); return; }
      const key = `${r.author_id}|${r.lead_id}`;
      if (r.end !== 'true' && !agentFirst.has(key)) agentFirst.set(key, at);
    });
  }
  return { credit: createCreditResolver({ support, leads: leads.map((l: any) => ({ id: String(l.id), venueId: String(l.venue_id) })), agentFirst, handoffs }), agents };
}

/**
 * Pódios com as mesmas regras do dashboard comercial (useCommercialDashboardData): Closer por valor vendido nos leads
 * ganhos; SDR pela nota de agendamento e comparecimento (utils/sdrScore).
 */
async function podiumData(s: Scope, within: (day: string) => boolean, sales: Sale[], people: Awaited<ReturnType<typeof team>>, funnels: any[]): Promise<TvData['ranking']> {
  const leads = await pages(() => db().from('leads')
    .select('id, venue_id, funnel_id, entry_funnel_id, sdr_id, closer_id, stage, deal_value, contract_date, created_at, updated_at, mql_score, mql_answers, visit_commitment, tasting_commitment, removed:custom_field_values->>is_removed_from_funnel')
    .eq('master_id', s.masterId).in('venue_id', s.venueIds).or('sdr_id.not.is.null,closer_id.not.is.null,mql_score.gt.0,visit_commitment.not.is.null,tasting_commitment.not.is.null').order('id'));
  const scoped = leads.filter((l: any) => String(l.removed) !== 'true' && funnelFilter(s.rules).entry(l));
  const day = (v: any) => !v ? '' : String(v).length === 10 ? String(v) : dayOf(v);
  const closers = new Map<string, { count: number; total: number; partners: Map<string, number> }>();
  const sdrMap = new Map<string, { id: string; qualified: number; scheduledLeads: number; attendedFinished: number; attendedDone: number; closingParticipations: number; appointments: number; booked: number }>();
  const sdr = (id: string) => {
    let r = sdrMap.get(id);
    if (!r) { r = { id, qualified: 0, scheduledLeads: 0, attendedFinished: 0, attendedDone: 0, closingParticipations: 0, appointments: 0, booked: 0 }; sdrMap.set(id, r); }
    return r;
  };
  // marcados e realizados: cada agendamento, com o SDR gravado nele (select * porque a coluna sdr_id é nova)
  const rows = await pages(() => db().from('appointments').select('*').in('venue_id', s.venueIds).not('lead_id', 'is', null).order('id'));
  const events = buildCommercialEvents(
    rows.flatMap((a: any) => {
      const type = commitmentType(a.category, a.commitment_type);
      return type ? [{ leadId: String(a.lead_id), type, status: String(a.status || 'scheduled'), date: String(a.date || ''), createdAt: String(a.created_at || ''), sdrId: String(a.sdr_id || ''), bookedById: String(a.scheduled_by_id || '') }] : [];
    }),
    scoped.map((l: any) => ({ id: String(l.id), sdrId: l.sdr_id ? String(l.sdr_id) : '', visit: l.visit_commitment, tasting: l.tasting_commitment })),
  );
  // crédito pela mesma regra do dashboard: quem marcou leva; o SDR de apoio só leva o lead que atendeu sozinho
  const periodSales = sales.filter(x => within(x.day));
  const { credit, agents } = await supportCredit(s, funnels, leads, [
    ...periodSales.map(x => x.leadId),
    ...events.filter(e => within(day(e.createdAt)) || within(day(e.date))).map(e => e.leadId),
    ...scoped.filter((l: any) => within(day(l.created_at))).map((l: any) => String(l.id)),
  ]);
  periodSales.forEach(x => {
    const sdrId = credit(x.leadId, x.sdrId, x.day) || x.sdrId;
    if (sdrId) sdr(sdrId).closingParticipations++;
    if (!x.closerId) return;
    const c = closers.get(x.closerId) || { count: 0, total: 0, partners: new Map<string, number>() };
    c.count++; c.total += x.total;
    if (sdrId && sdrId !== x.closerId) c.partners.set(sdrId, (c.partners.get(sdrId) || 0) + 1);
    closers.set(x.closerId, c);
  });
  events.forEach(e => {
    const id = e.bookedById && agents.has(e.bookedById) ? e.bookedById : appointmentCredit(e, credit);
    if (!id) return;
    if (e.booked && within(day(e.createdAt))) sdr(id).booked++;
    if (e.finished && within(day(e.date))) {
      const r = sdr(id);
      r.attendedFinished++;
      if (e.done) { r.appointments++; r.attendedDone++; }
    }
  });
  // qualificados e agendados: leads criados no período (sem MQL respondido, todos são a base)
  const created = scoped.filter((l: any) => within(day(l.created_at)));
  const hasMql = (l: any) => Object.values(l.mql_answers || {}).some(Boolean) && Number.isFinite(Number(l.mql_score));
  const base = created.some(hasMql) ? created.filter((l: any) => hasMql(l) && Number(l.mql_score) >= 10) : created;
  base.forEach((l: any) => {
    if (!l.sdr_id) return;
    const r = sdr(credit(String(l.id), String(l.sdr_id)) || String(l.sdr_id));
    r.qualified++;
    if ([l.visit_commitment, l.tasting_commitment].some((c: any) => c && c.status !== 'not_scheduled' && c.scheduled !== false)) r.scheduledLeads++;
  });

  return {
    closer: Array.from(closers.entries()).filter(([id]) => people.has(id))
      .sort(([, a], [, b]) => b.total - a.total || b.count - a.count).slice(0, 5)
      .map(([id, c]) => {
        const top = Array.from(c.partners.entries()).sort((a, b) => b[1] - a[1])[0];
        return {
          ...people.get(id)!, count: c.count, ...(s.rules.showValues ? { total: c.total } : {}),
          ...(top && people.has(top[0]) ? { partner: people.get(top[0])!.name, partnerCount: top[1] } : {}),
        };
      }),
    sdr: rankSdrs(Array.from(sdrMap.values()).filter(r => people.has(r.id))).slice(0, 5)
      .map(r => ({ ...people.get(r.id)!, count: r.booked, done: r.appointments, schedRate: r.qualToSchedRate, attendRate: r.schedToAttendRate })),
  };
}

/** Datas de degustacao (ate 120 dias) de cada unidade e quanto ja encheu. */
async function tastingCalendar(s: Scope, today: string): Promise<TvData['tastingDates']> {
  const [venues, configs, appts] = await Promise.all([
    db().from('venues').select('id, name').eq('master_id', s.masterId).in('id', s.venueIds),
    db().from('venue_agenda_configs').select('venue_id, visits_rule, tastings_rule, blackout_dates').in('venue_id', s.venueIds),
    pages(() => db().from('appointments').select('id, venue_id, category, commitment_type, date, status, pax')
      .in('venue_id', s.venueIds).gte('date', today).lte('date', addDays(today, 120)).order('id')),
  ]);
  return (venues.data || []).map((v: any) => {
    const row: any = (configs.data || []).find((c: any) => String(c.venue_id) === String(v.id));
    const blackout = Array.isArray(row?.blackout_dates) ? row.blackout_dates : [];
    const config: any = row ? {
      venueId: String(v.id), visitsRule: row.visits_rule || {}, tastingsRule: row.tastings_rule || {},
      blockRules: row.visits_rule?.blockRules || blackout.filter((i: any) => i?.startDate && i?.endDate),
      dateOverrides: blackout.filter((i: any) => i && !i.startDate),
    } : null;
    const mine = appts.filter((a: any) => String(a.venue_id) === String(v.id) && !/cancel|resched/i.test(a.status || '')
      && (a.commitment_type === 'tasting' || /degusta/i.test(a.category || '')));
    const dates: TvData['tastingDates'][number]['dates'] = [];
    for (let i = 0; i <= 120; i++) {
      const date = addDays(today, i);
      const booked = mine.filter((a: any) => a.date === date);
      // no modo livre todo dia aceita degustacao: sem lotacao para medir, so entram os que ja tem gente
      const day = config ? computeAvailableSlots(config, date, 'tasting', [], String(v.id)) : null;
      const slots = day && day.appliedMode !== 'free' ? day.slots : [];
      if (!slots.length && !booked.length) continue;
      dates.push({
        date, families: booked.length, pax: booked.reduce((sum: number, a: any) => sum + (Number(a.pax) || 0), 0),
        capacity: slots.length ? slots.reduce((sum, x) => sum + x.maxBookings, 0) : null,
        paxCapacity: slots.length && slots.every(x => x.maxPax !== undefined) ? slots.reduce((sum, x) => sum + (x.maxPax || 0), 0) : null,
      });
    }
    return { venueId: String(v.id), venue: String(v.name), dates };
  });
}

const nextThree = (calendar: TvData['tastingDates']) => calendar.map(u => ({ ...u, dates: u.dates.slice(0, 3) }));

const fillsOf = (calendar: TvData['tastingDates']): TvFill[] => calendar
  .flatMap(u => u.dates.filter(d => d.capacity).map(d => ({
    venueId: u.venueId, venue: u.venue, date: d.date, families: d.families, capacity: d.capacity!,
    pct: Math.min(100, Math.floor(100 * Math.max(d.families / d.capacity!, d.paxCapacity ? d.pax / d.paxCapacity : 0))),
  })))
  .sort((a, b) => a.date.localeCompare(b.date));

/** Periodo que a tela mostra: um mes ou uma semana, o atual ou um escolhido. */
function periodOf(rules: TvRules, today: string) {
  const monday = (day: string) => addDays(day, -((new Date(`${day}T12:00:00Z`).getUTCDay() + 6) % 7));
  const short = (day: string) => `${day.slice(8, 10)}/${day.slice(5, 7)}`;
  if (rules.periodMode === 'week') {
    const start = monday(/^\d{4}-\d{2}-\d{2}$/.test(rules.periodRef) ? rules.periodRef : today);
    const end = addDays(start, 6);
    return { start, end, label: `semana de ${short(start)} a ${short(end)}`, fixed: Boolean(rules.periodRef) };
  }
  const month = /^\d{4}-\d{2}$/.test(rules.periodRef) ? rules.periodRef : today.slice(0, 7);
  const [y, m] = month.split('-').map(Number);
  const label = new Intl.DateTimeFormat('pt-BR', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(Date.UTC(y, m - 1, 15)));
  return { start: `${month}-01`, end: new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10), label, fixed: Boolean(rules.periodRef) };
}

async function buildData(s: Scope, people: Awaited<ReturnType<typeof team>>, waiting: number, calendar: TvData['tastingDates']): Promise<TvData> {
  const today = dayOf(new Date().toISOString());
  const weekday = (new Date(`${today}T12:00:00Z`).getUTCDay() + 6) % 7;
  const period = periodOf(s.rules, today);
  // 'month' = periodo da tela
  const from = { today, week: addDays(today, -weekday), month: period.start };
  const until = { today, week: today, month: period.end };
  const within = (day: string) => day >= period.start && day <= period.end;
  const since = [from.month, from.week].sort()[0];
  const sinceIso = `${since}T00:00:00-03:00`;
  const yearAgo = new Date(Math.min(Date.now() - 366 * 86_400_000, Date.parse(`${period.start}T00:00:00-03:00`))).toISOString();

  const [goalsRes, funnelsRes, contracts, open, recent, appts] = await Promise.all([
    db().from('goal_periods').select('venue_id, starts_on, ends_on, revenue_target, closings_target')
      .eq('master_id', s.masterId).in('status', ['active', 'closed']).in('venue_id', s.venueIds).lte('starts_on', period.end).gte('ends_on', period.start),
    db().from('commercial_funnels').select('id, name, venue_id, stages, is_post_sale, category, order, venue_distribution_config').eq('master_id', s.masterId),
    pages(() => db().from('contracts')
      .select('id, venue_id, total_amount, closed_at, approved_at, created_at, closer_id, sdr_id, origin_lead_id, lead_id, contact_id, phone:client_snapshot->>phone, import_key:commercial_fields_snapshot->>importKey')
      .eq('master_id', s.masterId).in('approval_status', ['approved', 'completed']).in('venue_id', s.venueIds).gte('created_at', yearAgo).order('id')),
    pages(() => db().from('leads').select('id, funnel_id, stage, temperature, created_at')
      .eq('master_id', s.masterId).in('venue_id', s.venueIds).eq('is_archived', false).not('funnel_id', 'is', null).order('id')),
    pages(() => db().from('leads').select('id, funnel_id, entry_funnel_id, sdr_id, created_at, import_batch_id')
      .eq('master_id', s.masterId).in('venue_id', s.venueIds).gte('created_at', sinceIso).order('id')),
    pages(() => db().from('appointments').select('*')
      .in('venue_id', s.venueIds).not('lead_id', 'is', null).or(`created_at.gte.${sinceIso},date.eq.${today}`).order('id')),
  ]);

  const sales = await salesOf(s, contracts, funnelsRes.data || []);
  const counted = funnelFilter(s.rules);
  const newLeads = recent.filter((l: any) => !l.import_batch_id && counted.entry(l)).map((l: any) => ({ day: dayOf(l.created_at), sdrId: String(l.sdr_id || '') }));
  const isTasting = (a: any) => a.commitment_type === 'tasting' || /degusta/i.test(a.category || '');
  const isCommitment = (a: any) => isTasting(a) || a.commitment_type === 'visit' || /visita/i.test(a.category || '');
  // registro lancado depois (historico importado) nao e agendamento novo
  // marcado nunca depois da visita: registro lançado depois (importação) vale pela data da visita, como no dashboard
  const bookedDay = (a: any) => { const made = dayOf(a.created_at); const date = String(a.date || ''); return date && made > date ? date : made; };
  let booked = appts.filter((a: any) => isCommitment(a) && !/cancel|resched/i.test(a.status || ''));

  // SDR de quem foi agendado
  const sdrByLead = new Map<string, string>();
  const ids = Array.from(new Set(booked.map((a: any) => String(a.lead_id))));
  const outside = new Set<string>();
  for (let i = 0; i < ids.length; i += 200) {
    const { data } = await db().from('leads').select('id, sdr_id, funnel_id, entry_funnel_id').eq('master_id', s.masterId).in('id', ids.slice(i, i + 200));
    (data || []).forEach((l: any) => { sdrByLead.set(String(l.id), String(l.sdr_id || '')); if (!counted.entry(l)) outside.add(String(l.id)); });
  }
  booked = booked.filter((a: any) => !outside.has(String(a.lead_id)));

  const counts = (key: 'today' | 'week' | 'month'): TvCounts => {
    const inside = (day: string) => day >= from[key] && day <= until[key];
    return {
      leads: newLeads.filter(l => inside(l.day)).length,
      visits: booked.filter((a: any) => !isTasting(a) && inside(bookedDay(a))).length,
      tastings: booked.filter((a: any) => isTasting(a) && inside(bookedDay(a))).length,
      sales: sales.filter(x => inside(x.day)).length,
    };
  };

  // Meta: por unidade vale o periodo ativo mais curto (senao soma meta mensal com trimestral)
  let ct = 0; let ca = 0; let rt = 0; let ra = 0;
  s.venueIds.forEach(v => {
    // a meta que cobre o periodo da tela (de preferencia a mais curta que contem o dia de referencia)
    const anchor = today < period.start ? period.start : today > period.end ? period.end : today;
    const span = (g: any) => Date.parse(g.ends_on) - Date.parse(g.starts_on);
    const covers = (g: any) => g.starts_on <= anchor && g.ends_on >= anchor;
    const p: any = (goalsRes.data || []).filter((g: any) => String(g.venue_id) === v)
      .sort((a: any, b: any) => Number(covers(b)) - Number(covers(a)) || span(a) - span(b))[0];
    if (!p) return;
    const inside = sales.filter(x => x.venueId === v && x.day >= p.starts_on && x.day <= p.ends_on);
    if (Number(p.closings_target)) { ct += Number(p.closings_target); ca += inside.length; }
    if (Number(p.revenue_target)) { rt += Number(p.revenue_target); ra += inside.reduce((sum, x) => sum + x.total, 0); }
  });

  const perPerson = new Map<string, TvCounts & { total: number }>();
  const row = (id: string) => {
    let r = perPerson.get(id);
    if (!r) { r = { leads: 0, visits: 0, tastings: 0, sales: 0, total: 0 }; perPerson.set(id, r); }
    return r;
  };
  newLeads.filter(l => l.sdrId && within(l.day)).forEach(l => { row(l.sdrId).leads++; });
  booked.filter((a: any) => within(bookedDay(a))).forEach((a: any) => {
    const id = String(a.sdr_id || '') || sdrByLead.get(String(a.lead_id));
    if (id) row(id)[isTasting(a) ? 'tastings' : 'visits']++;
  });
  sales.filter(x => within(x.day)).forEach(x => {
    if (x.closerId) row(x.closerId).sales++;
  });
  const named = <T>(entries: Array<[string, T]>) => entries.filter(([id]) => people.has(id)).map(([id, v]) => ({ ...people.get(id)!, ...v }));

  // Funis comerciais das unidades da tela
  const commercial: any[] = (funnelsRes.data || []).filter((f: any) => !f.is_post_sale && !/p[oó]s.?venda/i.test(f.category || ''));
  const funnels = commercial.filter(f => !(s.rules.excludedFunnelIds || []).includes(String(f.id)));
  const byFunnel = new Map<string, Map<string, number>>();
  const inPeriod = open.filter((l: any) => within(dayOf(l.created_at)));
  inPeriod.forEach((l: any) => {
    const key = String(l.funnel_id);
    const m = byFunnel.get(key) || new Map<string, number>();
    m.set(String(l.stage), (m.get(String(l.stage)) || 0) + 1);
    byFunnel.set(key, m);
  });
  const openStages = (f: any) => (Array.isArray(f.stages) ? f.stages : []).filter((st: any) => !st.isLoss && !st.isWon);
  const wanted = new Set(s.slides.flatMap(sl => sl.blocks).map(b => b.config?.funnelId).filter(Boolean));
  const stageTotals = new Map<string, number>();
  let openCount = 0; let hot = 0;
  const openIds = new Map<string, Set<string>>(funnels.map(f => [String(f.id), new Set(openStages(f).map((st: any) => String(st.id)))]));
  funnels.forEach(f => openStages(f).forEach((st: any) => {
    const n = byFunnel.get(String(f.id))?.get(String(st.id)) || 0;
    if (n) stageTotals.set(st.name, (stageTotals.get(st.name) || 0) + n);
  }));
  let newWeek = 0;
  inPeriod.forEach((l: any) => {
    if (!openIds.get(String(l.funnel_id))?.has(String(l.stage))) return;
    openCount++;
    if (l.temperature === 'hot') hot++;
    if (dayOf(l.created_at) >= from.week) newWeek++;
  });

  // evolucao: os dias do periodo ate hoje
  const last = period.end < today ? period.end : today;
  const days: string[] = [];
  for (let d = period.start; d <= last && days.length < 31; d = addDays(d, 1)) days.push(d);
  const types = new Set(s.slides.flatMap(sl => sl.blocks).map(b => b.type));
  const podium = types.has('ranking')
    ? await podiumData(s, within, sales, people, funnelsRes.data || [])
    : { closer: [], sdr: [] };
  const cohort = await cohortData(s, { ...from, quarter: addDays(today, -89) }, until, types.has('intake') || types.has('journey'));

  return {
    periodLabel: period.label,
    goal: {
      closings: { actual: ca, target: ct },
      revenue: rt ? { pct: Math.round((ra / rt) * 100), ...(s.rules.showValues ? { actual: ra, target: rt } : {}) } : null,
    },
    intake: cohort.intake,
    journey: cohort.journey,
    // periodo escolhido a mao: so as datas dele; no atual, sempre as 3 proximas
    tastingDates: nextThree(period.fixed ? calendar.map(u => ({ ...u, dates: u.dates.filter(d => within(d.date)) })) : calendar),
    numbers: { today: counts('today'), week: counts('week'), month: counts('month') },
    ranking: podium,
    team: named(Array.from(perPerson.entries()).map(([id, v]) => [id, { leads: v.leads, visits: v.visits, tastings: v.tastings, sales: v.sales }] as [string, TvCounts]))
      .sort((a, b) => b.sales - a.sales || (b.visits + b.tastings) - (a.visits + a.tastings) || b.leads - a.leads).slice(0, 8),
    evolution: days.map(day => ({ day, leads: newLeads.filter(l => l.day === day).length, sales: sales.filter(x => x.day === day).length })),
    funnels: commercial.filter(f => wanted.has(f.id)).map(f => ({
      id: f.id,
      stages: openStages(f).map((st: any) => ({ name: st.name, count: byFunnel.get(String(f.id))?.get(String(st.id)) || 0 })),
    })),
    opportunities: {
      open: openCount, hot, waiting, newWeek,
      stages: Array.from(stageTotals.entries()).map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count).slice(0, 6),
    },
    agenda: appts.filter((a: any) => a.date === today && isCommitment(a) && !/cancel|resched/i.test(a.status || ''))
      .sort((a: any, b: any) => String(a.time).localeCompare(String(b.time))).slice(0, 7)
      .map((a: any) => ({ id: a.id, time: String(a.time || '').slice(0, 5), name: clientName(a.lead_name, s.rules), kind: isTasting(a) ? 'Degustação' : 'Visita' })),
  };
}

/**
 * Blocos que escolheram um subconjunto das unidades da tela: os numeros sao recalculados so para elas.
 * O subconjunto e sempre cortado pelas unidades da propria tela (e do Master), nunca alem delas.
 */
async function withScoped(s: Scope, people: Awaited<ReturnType<typeof team>>, data: TvData): Promise<TvData> {
  const allowed = new Set(s.venueIds);
  const key = (ids: string[]) => [...ids].sort().join(',');
  const full = key(s.venueIds);
  const sets = new Map<string, string[]>();
  s.slides.forEach(sl => (sl.blocks || []).forEach(b => {
    const ids: string[] = Array.isArray(b?.config?.venueIds) ? Array.from(new Set(b.config.venueIds.map(String).filter((id: string) => allowed.has(id)))) : [];
    if (ids.length && key(ids) !== full) sets.set(key(ids), ids);
  }));
  if (!sets.size) return data;
  const today = dayOf(new Date().toISOString());
  const scoped: Record<string, TvData> = {};
  for (const [k, ids] of Array.from(sets.entries()).slice(0, 8)) {
    const sub: Scope = { ...s, venueIds: ids };
    const [waiting, calendar] = await Promise.all([waitingList(sub, people), tastingCalendar(sub, today)]);
    scoped[k] = await buildData(sub, people, waiting.length, calendar);
  }
  return { ...data, scoped };
}

async function eventsSince(s: Scope, since: string, people: Awaited<ReturnType<typeof team>>): Promise<{ events: TvEvent[]; cursor: string }> {
  const { data, error } = await db().from('tv_events').select('id, venue_id, type, ref_id, actor_id, payload, created_at')
    .eq('master_id', s.masterId).in('venue_id', s.venueIds).gt('created_at', since).order('created_at').limit(30);
  if (error || !data?.length) return { events: [], cursor: since };
  const person = (id?: string | null, name?: string | null) =>
    (id && people.get(String(id))) || (name ? { name: String(name) } : undefined);
  // aviso de lead novo ou agendamento de um funil que nao conta tambem fica de fora
  const outside = new Set<string>();
  const counted = funnelFilter(s.rules);
  if (counted.active) {
    const appointmentIds = data.filter((e: any) => e.type === 'visit' || e.type === 'tasting').map((e: any) => String(e.ref_id));
    const { data: marked } = appointmentIds.length
      ? await db().from('appointments').select('id, lead_id').in('venue_id', s.venueIds).in('id', appointmentIds)
      : { data: [] as any[] };
    const leadOf = new Map<string, string>(data.filter((e: any) => e.type === 'new_lead').map((e: any) => [String(e.ref_id), String(e.ref_id)]));
    (marked || []).forEach((a: any) => leadOf.set(String(a.id), String(a.lead_id)));
    const leadIds = Array.from(new Set(leadOf.values()));
    const { data: rows } = leadIds.length
      ? await db().from('leads').select('id, funnel_id, entry_funnel_id').eq('master_id', s.masterId).in('id', leadIds)
      : { data: [] as any[] };
    const hidden = new Set((rows || []).filter((l: any) => !counted.entry(l)).map((l: any) => String(l.id)));
    leadOf.forEach((leadId, ref) => { if (hidden.has(leadId)) outside.add(ref); });
  }
  const events = data.filter((e: any) => s.rules.alerts[e.type as TvEvent['type']]?.enabled && !outside.has(String(e.ref_id))).map((e: any) => {
    const p = e.payload || {};
    const sale = e.type === 'sale';
    return {
      id: e.id, type: e.type,
      actor: sale ? person(p.closer_id, p.closer_name) : person(e.actor_id, p.actor_name),
      partner: sale && p.sdr_id && p.sdr_id !== p.closer_id ? person(p.sdr_id, p.sdr_name) : undefined,
      clientName: clientName(p.client_name, s.rules),
      eventTitle: s.rules.showClientNames ? p.event_title || undefined : undefined,
      amount: s.rules.showValues && p.amount ? Number(p.amount) : undefined,
      date: p.date, time: p.time ? String(p.time).slice(0, 5) : undefined, pax: p.pax || undefined,
    };
  });
  return { events, cursor: String((data[data.length - 1] as any).created_at) };
}

/** Quem esta no editor: pessoa ativa da conta, de Master, Diretoria ou Gerencia. */
async function editorOf(req: VercelRequest): Promise<{ masterId: string; venueIds: string[] | null } | null> {
  const header = String(req.headers.authorization || '');
  const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
  if (!token) return null;
  const { data: auth } = await db().auth.getUser(token);
  const user = auth?.user;
  if (!user) return null;
  const email = (user.email || '').trim().toLowerCase();
  const { data: rows } = await db().from('collaborators')
    .select('id, role, department, sectors, permissions, master_id, venue_ids, is_dev, active, is_agent')
    .or(`id.eq.${user.id}${email ? `,email.eq.${email}` : ''}`).limit(100);
  const space = await activeMasterId(token);
  const me: any = (rows || []).find((r: any) => !r.is_agent && r.active !== false && String(r.master_id || r.id) === space && (r.is_dev
    || ['master', 'admin', 'gerencia', 'gerente', 'diretor', 'diretoria'].includes(String(r.role || '').toLowerCase())
    || ['diretoria', 'gerencia'].includes(String(r.department || '').toLowerCase())
    || (r.sectors || []).some((x: string) => x === 'diretoria' || x === 'gerencia')
    || (Array.isArray(r.permissions) && r.permissions.some((p: unknown) => /^(sector|dept|jobrole):(diretoria|gerencia)/.test(String(p))))));
  if (!me) return null;
  const wide = me.is_dev || ['master', 'diretor', 'diretoria'].includes(String(me.role || '').toLowerCase());
  return { masterId: String(me.master_id || me.id), venueIds: wide || !me.venue_ids?.length ? null : me.venue_ids.map(String) };
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'POST') return send(res, 405, { error: 'Método não permitido.' });
  try {
    const body: any = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : req.body || {};

    if (body.preview) {
      const editor = await editorOf(req);
      if (!editor) return send(res, 401, { error: 'Sem permissão para o Modo TV.' });
      const asked = (Array.isArray(body.preview.venueIds) ? body.preview.venueIds : []).map(String)
        .filter((id: string) => !editor.venueIds || editor.venueIds.includes(id));
      const scope: Scope = {
        masterId: editor.masterId, venueIds: await venuesOf(editor.masterId, asked),
        rules: mergeRules(body.preview.rules), slides: Array.isArray(body.preview.slides) ? body.preview.slides : [],
      };
      if (!scope.venueIds.length) return send(res, 400, { error: 'Escolha ao menos uma unidade.' });
      const people = await team(scope.masterId);
      const waiting = await waitingList(scope, people);
      const calendar = await tastingCalendar(scope, dayOf(new Date().toISOString()));
      const base = await buildData(scope, people, waiting.length, calendar);
      return send(res, 200, { data: await withScoped(scope, people, base), waiting, fills: fillsOf(calendar) });
    }

    const token = String(body.token || '');
    if (!/^[a-f0-9]{48,80}$/.test(token)) return send(res, 404, { error: 'Link inválido.' });
    const { data: row } = await db().from('tv_screens')
      .select('master_id, name, venue_ids, theme, slides, rules, audio_url, audio_volume')
      .eq('share_token', token).eq('link_enabled', true).maybeSingle();
    if (!row) return send(res, 404, { error: 'Link inválido ou desativado.' });
    const screen: TvScreenView = {
      name: row.name, theme: row.theme === 'light' ? 'light' : 'dark',
      slides: Array.isArray(row.slides) ? row.slides : [], rules: mergeRules(row.rules),
      audioUrl: row.audio_url || undefined, audioVolume: row.audio_volume ?? 40,
    };
    const scope: Scope = {
      masterId: row.master_id, venueIds: await venuesOf(row.master_id, (row.venue_ids || []).map(String)),
      rules: screen.rules, slides: screen.slides,
    };
    if (!scope.venueIds.length) return send(res, 404, { error: 'Esta tela está sem unidade.' });
    const people = await team(scope.masterId);
    const waiting = await waitingList(scope, people);
    // na primeira chamada o cursor e "agora": a TV nao repete avisos antigos
    const since = typeof body.since === 'string' && !Number.isNaN(Date.parse(body.since)) ? body.since : new Date().toISOString();
    const { events, cursor } = await eventsSince(scope, since, people);
    const needsCalendar = scope.rules.alerts.fill.enabled
      || (body.part !== 'live' && scope.slides.some(sl => sl.blocks.some(b => b.type === 'tastingDates')));
    const calendar = needsCalendar ? await tastingCalendar(scope, dayOf(new Date().toISOString())) : [];
    const fills = scope.rules.alerts.fill.enabled ? fillsOf(calendar) : [];
    if (body.part === 'live') return send(res, 200, { waiting, events, cursor, fills });
    // canal do sinal instantaneo (migration 20261231320000): o banco calcula o mesmo hash do token
    const channel = `tv:${createHash('sha256').update(token).digest('hex')}`;
    const base = await buildData(scope, people, waiting.length, calendar);
    return send(res, 200, { channel, screen, data: await withScoped(scope, people, base), waiting, events, cursor, fills });
  } catch (err: any) {
    console.error('[tv]', err?.message || err);
    return send(res, 500, { error: 'Não foi possível carregar a tela.' });
  }
}
