// Agentes de IA: horários livres e agendamento de VISITA e DEGUSTAÇÃO, com os mesmos efeitos do agendamento feito
// por uma pessoa (AdminScheduleCommitmentModal + scheduleCommercialCommitment): compromisso no lead, Closer pelo
// rodízio da unidade, linha em appointments, nota no histórico, tarefa do Closer, Confirmação 1 e 2 para o SDR e
// aviso ao Closer no WhatsApp (se ligado na unidade).
// Unidade SEM configuração (ou sem horário em 30 dias) = "não é possível" (mesma frase da tela).
// Isolamento: o lead vem de loadLead (Master + funil do agente); a agenda e os appointments são da unidade do lead.
import { randomUUID } from 'crypto';
import { computeAvailableSlots, isCommitmentTypeConfigured } from '../../src/utils/agendaSlots.js';
import {
  AgentError, assertOwnership, db, insertActivity, isFinance, loadLead, normalizeNumber, sendWhatsAppMedia, tokenOf, UAZAPI_URL, type AgentCtx,
} from './mcp-scope.js';
import { putMedia, storageConfigured } from './storage.js';
import { renderReceiptPng, type ReceiptData } from './agent-receipt.js';

type CType = 'visit' | 'tasting';

export const NOT_POSSIBLE = 'Não é possível fazer agendamento pois não há datas e nem horários disponíveis. Acesse a central de planejamento ou fale com seu gestor.';
const TZ = 'America/Sao_Paulo';
const LABEL: Record<CType, string> = { visit: 'visita', tasting: 'degustação' };
const LABEL_CAP: Record<CType, string> = { visit: 'Visita', tasting: 'Degustação' };
const WEEKDAY = ['domingo', 'segunda-feira', 'terça-feira', 'quarta-feira', 'quinta-feira', 'sexta-feira', 'sábado'];

const parseType = (t: unknown): CType => {
  const v = String(t || '').toLowerCase();
  if (v === 'visit' || v === 'visita') return 'visit';
  if (v === 'tasting' || v === 'degustacao' || v === 'degustação') return 'tasting';
  throw new AgentError('type deve ser "visit" (visita) ou "tasting" (degustação).');
};

/** Data e hora agora no fuso das unidades (AAAA-MM-DD, HH:MM). */
function nowLocal(): { date: string; time: string } {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false })
    .formatToParts(new Date()).map(p => [p.type, p.value]));
  return { date: `${parts.year}-${parts.month}-${parts.day}`, time: `${parts.hour === '24' ? '00' : parts.hour}:${parts.minute}` };
}
const addDays = (date: string, n: number) => {
  const [y, m, d] = date.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + n));
  return dt.toISOString().slice(0, 10);
};
const daysBetween = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);
const minutesOf = (t: string) => { const [h, m] = t.split(':').map(Number); return h * 60 + m; };
const fmtBr = (date: string) => date.split('-').reverse().join('/');

/** Configuração da agenda da unidade, CRUA (sem as regras padrão que a tela completa): sem linha = não configurada. */
async function loadAgendaConfig(venueId: string): Promise<any | null> {
  const { data: row } = await db().from('venue_agenda_configs').select('*').eq('venue_id', venueId).maybeSingle();
  if (!row) return null;
  const { data: specRows } = await db().from('specialist_availability').select('user_id, venue_id, kind, active, weekly, blocked_dates, slot_minutes, buffer_minutes, max_people, max_families').eq('venue_id', venueId).eq('active', true);
  const specialists = (specRows || []).map((r: any) => ({ userId: r.user_id, venueId: r.venue_id, kind: r.kind, active: true, weekly: r.weekly || {}, blockedDates: r.blocked_dates || [], slotMinutes: r.slot_minutes, bufferMinutes: r.buffer_minutes, maxPeople: r.max_people, maxFamilies: r.max_families || 1 }));
  const blackout = Array.isArray(row.blackout_dates) ? row.blackout_dates : [];
  const visits = (row.visits_rule && typeof row.visits_rule === 'object') ? row.visits_rule : {};
  return {
    id: row.id,
    venueId,
    specialists,
    visitsRule: visits,
    tastingsRule: (row.tastings_rule && typeof row.tastings_rule === 'object') ? row.tastings_rule : {},
    blockRules: visits.blockRules || blackout.filter((i: any) => i && i.startDate && i.endDate),
    dateOverrides: blackout.filter((i: any) => i && !i.startDate),
    closerDistributionMode: row.closer_distribution_mode || visits.closerDistributionMode || 'round_robin',
    closerIds: Array.isArray(row.closer_ids) ? row.closer_ids : (Array.isArray(visits.closerIds) ? visits.closerIds : []),
    closerNextIndex: typeof row.closer_next_index === 'number' ? row.closer_next_index : (visits.closerNextIndex || 0),
    closerAutoNotify: row.closer_auto_notify !== undefined && row.closer_auto_notify !== null ? Boolean(row.closer_auto_notify) : visits.closerAutoNotify !== false,
  };
}

/** Agendamentos pendentes da unidade no período (para descontar vagas). */
/** Quem atende no modo livre desta unidade (para contar também os compromissos dele em outras unidades). */
function freeUserIds(config: any, type: CType): string[] {
  const rule = type === 'visit' ? config.visitsRule : config.tastingsRule;
  const free = rule?.mode === 'free' || (!rule?.mode && (rule?.isFreeMode || config.isFreeMode));
  return free ? (config.specialists || []).map((x: any) => x.userId) : [];
}

async function loadAppointments(venueId: string, from: string, to: string, userIds: string[] = []) {
  const cols = 'id, title, category, date, time, status, pax, responsible_collaborator_id, venue_id';
  const { data } = await db().from('appointments').select(cols)
    .eq('venue_id', venueId).gte('date', from).lte('date', to).not('status', 'in', '(cancelled,no_show,rescheduled)');
  // a agenda de quem atende é uma só: o que ele tem em outras unidades também ocupa o horário
  const { data: others } = userIds.length
    ? await db().from('appointments').select(cols).in('responsible_collaborator_id', userIds).neq('venue_id', venueId).gte('date', from).lte('date', to).not('status', 'in', '(cancelled,no_show,rescheduled)')
    : { data: [] as any[] };
  return [...(data || []), ...(others || [])].map((a: any) => ({ ...a, responsibleCollaboratorId: a.responsible_collaborator_id || undefined, location: '', pax: a.pax ?? undefined, guestsCount: a.pax ?? undefined }));
}

function freeTimes(config: any, date: string, type: CType, appts: any[], now: { date: string; time: string }, pax = 1) {
  const r = computeAvailableSlots(config, date, type, appts as any, config.venueId, config.specialists || []);
  if (r.isBlocked) return [];
  // hoje: só horários com pelo menos 1 h de antecedência
  const minMin = date === now.date ? minutesOf(now.time) + 60 : -1;
  return r.slots.filter(s => s.isAvailable && s.remainingPax >= pax && minutesOf(s.time) >= minMin);
}

async function venueOfLead(ctx: AgentCtx, lead: any) {
  const venueId = lead.venue_id || ctx.funnel.venueId;
  if (!venueId) throw new AgentError('O lead não tem unidade definida: não dá para consultar a agenda.');
  const { data: venue } = await db().from('venues').select('id, name, address, google_maps_link, master_id, logo_url, logo_background').eq('id', venueId).maybeSingle();
  if (!venue || venue.master_id !== ctx.masterId) throw new AgentError('Unidade do lead não encontrada.');
  return venue;
}

/* ───────────────────────────── Horários livres ───────────────────────────── */

export async function getAvailableSlots(ctx: AgentCtx, leadRef: string, p: { type: unknown; from?: string; days?: number; pax?: number }) {
  const type = parseType(p.type);
  const lead = await loadLead(ctx, leadRef, 'id, venue_id');
  const venue = await venueOfLead(ctx, lead);
  const config = await loadAgendaConfig(venue.id);
  if (!config || !isCommitmentTypeConfigured(config, type)) {
    return { lead_id: lead.id, available: false, type, message: NOT_POSSIBLE, reason: `${LABEL_CAP[type]} não configurada nesta unidade.` };
  }
  const now = nowLocal();
  const from = p.from && /^\d{4}-\d{2}-\d{2}$/.test(p.from) && p.from > now.date ? p.from : now.date;
  const days = Math.min(Math.max(Number(p.days) || 14, 1), 30);
  const pax = Math.max(1, Math.min(Number(p.pax) || 1, 200));
  const to = addDays(from, days - 1);
  const appts = await loadAppointments(venue.id, from, to, freeUserIds(config, type));
  const out: Array<{ date: string; weekday: string; times: string[] }> = [];
  let total = 0;
  for (let i = 0; i < days && total < 60; i++) {
    const date = addDays(from, i);
    const times = freeTimes(config, date, type, appts, now, pax).map(s => s.time);
    if (times.length) {
      out.push({ date, weekday: WEEKDAY[new Date(`${date}T12:00:00Z`).getUTCDay()], times });
      total += times.length;
    }
  }
  if (out.length === 0) return { lead_id: lead.id, available: false, type, message: NOT_POSSIBLE, reason: 'Sem horário livre no período.' };
  return { lead_id: lead.id, available: true, type, venue: { name: venue.name, address: venue.address || null }, days: out };
}

/* ───────────────────────────── Requisitos (iguais à tela) ───────────────────────────── */

const REQ_LABEL: Record<string, string> = {
  event_type: 'Tipo do evento (update_lead.fields.event_type)',
  estimated_guests: 'Número de convidados (update_lead.fields.estimated_guests)',
  desired_period: 'Período desejado ou data do evento (update_lead.fields.desired_period ou event_date)',
  event_year: 'Ano do evento ou data do evento (update_lead.fields.event_year ou event_date)',
  decision_makers: 'Quem decide (update_lead.fields.decision_makers ou add_lead_contact com is_primary_decision_maker)',
  debutante_name: 'Nome do(a) aniversariante (add_lead_contact com role "debutante" ou "aniversariante")',
};

function scheduleMissing(l: any): string[] {
  const contacts: any[] = Array.isArray(l.contacts) ? l.contacts : [];
  const missing: string[] = [];
  if (!l.event_type) missing.push('event_type');
  if (!(Number(l.estimated_guests) > 0)) missing.push('estimated_guests');
  const hasDate = Boolean(l.event_date || l.party_date);
  if (!String(l.desired_period || '').trim() && !hasDate) missing.push('desired_period');
  if (!String(l.event_year || '').trim() && !hasDate) missing.push('event_year');
  if (!String(l.decision_makers || '').trim() && !contacts.some(c => c?.isPrimaryDecisionMaker)) missing.push('decision_makers');
  const deb = String(l.debutante_name || '').trim();
  if ((!deb || deb === 'Indicação Externa') && !contacts.some(c => c?.role === 'debutante' || c?.role === 'aniversariante')) missing.push('debutante_name');
  return missing;
}

/* ───────────────────────────── Closer (fixo do lead ou rodízio da unidade) ───────────────────────────── */

async function pickCloser(ctx: AgentCtx, config: any, lead: any, date: string, time: string, allowed?: string[]): Promise<{ id: string; name: string; phone: string | null } | null> {
  // quem está de folga no dia do compromisso fica de fora
  const { data: offRows } = await db().from('collaborator_time_off').select('collaborator_id')
    .eq('master_id', ctx.masterId).lte('start_date', date).gte('end_date', date);
  const off = new Set((offRows || []).map((r: any) => r.collaborator_id));
  // e quem a escala não cobre nesse dia e horário (se sobrar alguém)
  const candidates = [...new Set([...(allowed || []), ...(config.closerIds || []), lead.closer_id].filter(Boolean))].filter((id: any) => !off.has(id)) as string[];
  const { data: onDuty } = await db().rpc('f5_on_duty_ids', { p_ids: candidates, p_at: `${date}T${time}:00-03:00` });
  if (Array.isArray(onDuty) && onDuty.length) for (const id of candidates) if (!(onDuty as string[]).includes(id)) off.add(id);
  const active = async (id: string) => {
    if (off.has(id)) return null;
    const { data } = await db().from('collaborators').select('id, name, phone, active, master_id, is_agent').eq('id', id).maybeSingle();
    return data && data.active !== false && !data.is_agent && (data.master_id === ctx.masterId || data.id === ctx.masterId) ? data : null;
  };
  // Modo livre: só quem tem aquele horário livre na própria agenda (o do lead primeiro, depois a ordem do rodízio)
  if (allowed?.length) {
    const rank = (id: string) => { const i = (config.closerIds || []).indexOf(id); return i < 0 ? 999 : i; };
    const order = [...allowed].sort((a, b) => (a === lead.closer_id ? -1 : b === lead.closer_id ? 1 : rank(a) - rank(b)));
    for (const id of order) {
      const c = await active(id);
      if (c) return { id: c.id, name: c.name, phone: c.phone || null };
    }
    return null;
  }
  // Closer já definido no lead continua (regra do "Closer fixo")
  if (lead.closer_id) {
    const c = await active(lead.closer_id);
    if (c) return { id: c.id, name: c.name, phone: c.phone || null };
  }
  if (config.closerDistributionMode !== 'round_robin' || !config.closerIds.length) return null;
  const queue: any[] = [];
  for (const id of config.closerIds) {
    const c = await active(id);
    if (c) queue.push(c);
  }
  if (!queue.length) return null;
  // avanço do ponteiro com trava otimista (duas marcações ao mesmo tempo não pegam o mesmo da vez)
  for (let attempt = 0; attempt < 3; attempt++) {
    const { data: row } = await db().from('venue_agenda_configs').select('closer_next_index').eq('venue_id', config.venueId).maybeSingle();
    const idx = typeof row?.closer_next_index === 'number' ? row.closer_next_index : 0;
    const chosen = queue[idx % queue.length];
    const { data: upd } = await db().from('venue_agenda_configs').update({ closer_next_index: (idx + 1) % queue.length, updated_at: new Date().toISOString() })
      .eq('venue_id', config.venueId).eq('closer_next_index', idx).select('id');
    if (upd?.length) return { id: chosen.id, name: chosen.name, phone: chosen.phone || null };
  }
  const c = queue[0];
  return { id: c.id, name: c.name, phone: c.phone || null };
}

/* ───────────────────────────── Marcar ───────────────────────────── */

export async function bookAppointment(ctx: AgentCtx, leadRef: string, p: { type: unknown; date: string; time: string; pax?: number; notes?: string }) {
  const type = parseType(p.type);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(p.date || ''))) throw new AgentError('date deve ser AAAA-MM-DD.');
  if (!/^\d{2}:\d{2}$/.test(String(p.time || ''))) throw new AgentError('time deve ser HH:MM (um dos horários de get_available_slots).');
  const pax = Math.max(1, Math.min(Number(p.pax) || 2, 200));
  const notes = p.notes ? String(p.notes).trim().slice(0, 1000) : '';

  const lead = await loadLead(ctx, leadRef,
    'id, name, phone, venue_id, event_type, estimated_guests, desired_period, event_date, party_date, event_year, decision_makers, contacts, debutante_name, sdr_id, sdr_name, closer_id, visit_commitment, tasting_commitment');
  await assertOwnership(ctx, lead.id, false, true);

  const missing = scheduleMissing(lead);
  if (missing.length) {
    return { lead_id: lead.id, booked: false, reason: 'faltam_dados', message: 'Antes de marcar, pergunte ao cliente e preencha:', missing: missing.map(k => REQ_LABEL[k]) };
  }
  const current = type === 'visit' ? lead.visit_commitment : lead.tasting_commitment;
  const now = nowLocal();
  if (current && current.status === 'scheduled' && current.date >= now.date) {
    return { lead_id: lead.id, booked: false, reason: 'ja_agendado', message: `Este cliente já tem ${LABEL[type]} marcada em ${fmtBr(current.date)} às ${current.time}. Para remarcar ou cancelar, use handoff_to_human com kind "agendamento".` };
  }

  // a mesma família pode ter outra ficha (um número em comum): não marca duas vezes
  const tails = (l: any): string[] => [l.phone, ...(Array.isArray(l.contacts) ? l.contacts.map((c: any) => c?.phone) : [])]
    .map(v => String(v || '').replace(/\D/g, '').slice(-8)).filter(v => v.length === 8);
  const mine = new Set(tails(lead));
  const column = type === 'visit' ? 'visit_commitment' : 'tasting_commitment';
  const { data: booked } = await db().from('leads').select(`id, code, name, phone, contacts, ${column}`)
    .eq('master_id', ctx.masterId).eq('funnel_id', lead.funnel_id).neq('id', lead.id).not(column, 'is', null);
  const twin: any = (booked || []).find((l: any) => l[column]?.status === 'scheduled' && l[column]?.date >= now.date && tails(l).some(t => mine.has(t)));
  if (twin) {
    return { lead_id: lead.id, booked: false, reason: 'ja_agendado', message: `A ficha ${twin.code} (${twin.name}) é da mesma família (mesmo telefone) e já tem ${LABEL[type]} em ${fmtBr(twin[column].date)} às ${twin[column].time}. Não marque outra; use handoff_to_human com kind "agendamento" para a equipe unir as fichas.` };
  }

  const venue = await venueOfLead(ctx, lead);
  const config = await loadAgendaConfig(venue.id);
  if (!config || !isCommitmentTypeConfigured(config, type)) return { lead_id: lead.id, booked: false, reason: 'sem_agenda', message: NOT_POSSIBLE };
  if (p.date < now.date) throw new AgentError('Data no passado.');

  // revalida a vaga na hora (outra pessoa pode ter marcado no meio da conversa)
  const appts = await loadAppointments(venue.id, p.date, p.date, freeUserIds(config, type));
  const slot = freeTimes(config, p.date, type, appts, now, pax).find(s => s.time === p.time);
  if (!slot) {
    const alt = freeTimes(config, p.date, type, appts, now, pax).map(s => s.time);
    return { lead_id: lead.id, booked: false, reason: 'horario_indisponivel', message: 'Esse horário não está mais livre.', other_times_same_day: alt };
  }

  const closer = await pickCloser(ctx, config, lead, p.date, slot.time, slot.specialistIds);
  const sdrId: string | null = lead.sdr_id || null;
  const sdrName: string | null = lead.sdr_name || null;
  const duration = slot.durationMinutes || (type === 'visit' ? 45 : 60);
  const commitment = {
    id: randomUUID(), type, date: p.date, time: p.time, durationMinutes: duration, pax, status: 'scheduled',
    responsibleCollaboratorId: closer?.id, responsibleName: closer?.name, notes: notes || undefined, venueId: venue.id,
    createdAt: new Date().toISOString(), createdVia: 'ai_agent', createdById: ctx.agentId, createdByName: `Agente ${ctx.agentName}`,
  };

  // 1) agenda central (calendário e vagas)
  const { data: appt, error: apptErr } = await db().from('appointments').insert({
    title: `${type === 'visit' ? 'Visita Comercial' : 'Degustação Gastronômica'} • ${lead.name}`,
    category: type === 'visit' ? 'Visita Técnica / Apresentação' : 'Buffet & Degustação',
    commitment_type: type,
    date: p.date, time: p.time, location: venue.name || 'Casa de Festas', address: venue.address || null,
    status: 'scheduled', lead_id: lead.id, lead_name: lead.name, venue_id: venue.id, target_type: 'lead', pax,
    responsible_collaborator_id: closer?.id || null, responsible_name: closer?.name || null, notes: notes || null,
    scheduled_by_name: `Agente ${ctx.agentName}`, scheduled_by_id: ctx.agentId,
  }).select('id').single();
  if (apptErr || !appt) throw new AgentError('Falha ao gravar o agendamento.');
  // quem agendou (aparece na ficha do vendedor); coluna nova, então a falha nunca derruba o agendamento
  await db().from('appointments').update({ scheduled_by_name: `Agente ${ctx.agentName}`, scheduled_by_id: ctx.agentId }).eq('id', appt.id).then(() => undefined, () => undefined);

  // SDR de apoio como ponto de partida; o gatilho trg_appointment_sign_credit passa o crédito ao agente (dentro do expediente ou se ele conduziu a conversa)
  if (sdrId) await db().from('appointments').update({ sdr_id: sdrId }).eq('id', appt.id).then(() => undefined, () => undefined);

  // 2) lead: compromisso + Closer
  const leadPatch: Record<string, unknown> = { [type === 'visit' ? 'visit_commitment' : 'tasting_commitment']: commitment, updated_at: new Date().toISOString() };
  if (closer) { leadPatch.closer_id = closer.id; leadPatch.closer_name = closer.name; }
  const { error: leadErr } = await db().from('leads').update(leadPatch).eq('id', lead.id).eq('master_id', ctx.masterId).eq('funnel_id', lead.funnel_id);
  if (leadErr) {
    await db().from('appointments').delete().eq('id', appt.id);
    throw new AgentError('Falha ao registrar o agendamento no lead.');
  }

  // 3) histórico
  await insertActivity(ctx, lead.id, {
    type: 'note',
    title: `${ctx.agentName} (Agendamento)`,
    text: `Foi agendado uma ${LABEL[type]} na data ${fmtBr(p.date)}, às ${p.time}, com ${pax} convidados, e o responsável por receber o cliente vai ser o ${closer?.name || 'Responsável'}.${notes ? ` Observações: "${notes}".` : ''}`,
    metadata: { appointmentId: appt.id, commitmentType: type },
  });

  // 4) tarefas (iguais às do agendamento feito por uma pessoa)
  const code = `#${type === 'visit' ? 'AGV' : 'AGD'}-${Math.floor(10000 + Math.random() * 90000)}`;
  // lead_name não é coluna de admin_tasks: o nome vai em custom_properties.leadName
  const base = { master_id: ctx.masterId, lead_id: lead.id, venue_id: venue.id, status: 'todo', priority: 'high', created_by_id: ctx.agentId, created_by_name: ctx.agentName };
  const tasks: any[] = [{
    ...base, id: randomUUID(),
    title: `${type === 'visit' ? 'Visita Comercial' : 'Degustação Gastronômica'}: ${lead.name} (${venue.name || 'Unidade'})`,
    description: `Agendamento confirmado (${code})\nLocal: ${venue.name}\nHorário: ${p.time}\nAcompanhantes: Até ${pax} pessoas\nEspecialista: ${closer?.name || 'Equipe'}\nSDR: ${sdrName || 'Equipe'}\nObs: ${notes || 'Sem observações.'}\nAgendado pelo Avatar de IA ${ctx.agentName}.`,
    due_date: p.date, due_time: p.time, database_id: 'db_visits_tastings', type: 'meeting', custom_type: LABEL_CAP[type],
    assigned_to_ids: closer ? [closer.id] : (sdrId ? [sdrId] : []),
    custom_properties: { masterId: ctx.masterId, createdVia: 'ai_agent', leadId: lead.id, leadName: lead.name, leadPhone: lead.phone, commitmentType: type, scheduledTime: p.time, pax, receiptCode: code, venueName: venue.name, venueAddress: venue.address, closerId: closer?.id, closerName: closer?.name, sdrId, sdrName, appointmentId: appt.id },
  }];
  // Confirmação 1 (1 dia antes, 10:00) e 2 (2 h antes) para o SDR, só quando cabem no tempo até o compromisso
  const daysUntil = daysBetween(now.date, p.date);
  const confirm1Time = '10:00';
  const maxDays = daysUntil > 0 ? (confirm1Time > now.time ? daysUntil : daysUntil - 1) : 0;
  const minsUntil = daysUntil * 1440 + minutesOf(p.time) - minutesOf(now.time);
  const hours2 = Math.min(2, Math.floor(minsUntil / 60));
  const sdrAssignees = sdrId ? [sdrId] : [];
  if (sdrAssignees.length && daysUntil > 0 && maxDays >= 1) {
    tasks.push({
      ...base, id: randomUUID(),
      title: `Confirmação 1 (1d antes): ${LABEL_CAP[type]} • ${lead.name}`,
      description: `Primeira confirmação (1 dia antes) com ${lead.name} para ${fmtBr(p.date)} às ${p.time} (${venue.name || 'Unidade'}).\nEspecialista: ${closer?.name || 'Equipe'}\nOrientações: Confirmar presença e lembrar endereço da unidade.`,
      due_date: addDays(p.date, -1), due_time: confirm1Time, database_id: 'db_follow_ups', type: 'call', custom_type: 'Confirmação 1', assigned_to_ids: sdrAssignees,
      custom_properties: { masterId: ctx.masterId, createdVia: 'ai_agent', isFollowUp: true, confirmationStep: 1, commitmentType: type, commitmentDate: p.date, commitmentTime: p.time, closerName: closer?.name, sdrName, leadPhone: lead.phone },
    });
  }
  if (sdrAssignees.length && hours2 >= 1) {
    const at = Date.parse(`${p.date}T${p.time}:00Z`) - hours2 * 3600_000;
    const dt = new Date(at).toISOString();
    tasks.push({
      ...base, id: randomUUID(),
      title: `Confirmação 2 (${hours2}h antes): ${LABEL_CAP[type]} • ${lead.name}`,
      description: `Reforço final (${hours2} hora(s) antes) com ${lead.name} para ${fmtBr(p.date)} às ${p.time} (${venue.name || 'Unidade'}).\nEspecialista: ${closer?.name || 'Equipe'}\nOrientações: Enviar mensagem de confirmação e localização.`,
      due_date: dt.slice(0, 10), due_time: dt.slice(11, 16), database_id: 'db_follow_ups', type: 'call', custom_type: 'Confirmação 2', assigned_to_ids: sdrAssignees,
      custom_properties: { masterId: ctx.masterId, createdVia: 'ai_agent', isFollowUp: true, confirmationStep: 2, commitmentType: type, commitmentDate: p.date, commitmentTime: p.time, closerName: closer?.name, sdrName, leadPhone: lead.phone },
    });
  }
  for (const t of tasks) t.custom_properties = { ...t.custom_properties, leadName: lead.name };
  const { error: taskErr } = await db().from('admin_tasks').insert(tasks);
  if (taskErr) console.error('[agent-agenda] tarefas', taskErr.message);
  // a tela só avisa com alguém logado: o servidor avisa Closer e SDR
  const notices = tasks.flatMap(t => (t.assigned_to_ids as string[]).map(rid => ({
    master_id: ctx.masterId, venue_id: venue.id, recipient_id: rid, type: 'task', title: t.database_id === 'db_visits_tastings' ? `Nova ${LABEL[type]} agendada` : 'Nova tarefa',
    body: t.title, entity_type: 'task', entity_id: t.id, payload: { taskId: t.id, leadId: lead.id }, dedupe_key: `task:${t.id}:${rid}`,
  })));
  if (notices.length) await db().from('notifications').upsert(notices, { onConflict: 'recipient_id,dedupe_key', ignoreDuplicates: true });

  // 5) o aviso privado ao Closer (ficha completa) agora é do Fiore: o gatilho do agendamento o dispara
  const closerNotified = true;

  // Degustação: o comprovante em imagem vai ao cliente na hora (fecha o agendamento). Visita: o agente envia com send_appointment_receipt quando fizer sentido.
  let receipt: Record<string, unknown> | undefined;
  if (type === 'tasting') {
    const card = await closerCard(closer?.id);
    receipt = await deliverReceipt(ctx, lead, {
      type, code, leadName: lead.name, leadPhone: lead.phone, venueName: venue.name || 'Unidade', venueAddress: venue.address, venueLogoUrl: venue.logo_url, venueLogoBackground: venue.logo_background,
      dateStr: p.date, timeStr: p.time, pax, closerName: closer?.name || 'Equipe Comercial', closerRoleTitle: card.role, closerPhotoUrl: card.photo,
      createdByName: ctx.agentName, createdAtStr: stampBr(),
    }, venue.id);
  }

  return {
    lead_id: lead.id,
    booked: true,
    type,
    code,
    ...(receipt ? { receipt_sent: receipt, ...(receipt.sent === false ? { receipt_tip: 'O comprovante não foi enviado: chame send_appointment_receipt para tentar de novo.' } : {}) } : {}),
    date: p.date,
    weekday: WEEKDAY[new Date(`${p.date}T12:00:00Z`).getUTCDay()],
    time: p.time,
    duration_minutes: duration,
    pax,
    venue: { name: venue.name, address: venue.address || null, maps: venue.google_maps_link || null },
    closer: closer ? { name: closer.name } : null,
    closer_notified: closerNotified,
    tip: type === 'tasting' ? 'O comprovante em imagem já foi enviado ao cliente (receipt_sent). Confirme em texto data, horário e quem vai recebê-lo, sem repetir todos os dados.' : 'Confirme ao cliente data, horário, endereço e quem vai recebê-lo. Se quiser, envie o comprovante com send_appointment_receipt.',
  };
}


/** Encerra o compromisso aberto do lead (cancelado, não compareceu ou remarcado): agenda, ficha, tarefas e nota no histórico. */
async function closeCommitment(ctx: AgentCtx, lead: any, type: CType, status: 'cancelled' | 'no_show' | 'rescheduled', reason: string) {
  const column = type === 'visit' ? 'visit_commitment' : 'tasting_commitment';
  const current = lead[column];
  if (!current || current.status !== 'scheduled') return null;
  const closed = { ...current, status, cancelledAt: new Date().toISOString(), notes: reason ? `${current.notes || ''} [${status === 'no_show' ? 'Não compareceu' : status === 'rescheduled' ? 'Remarcado' : 'Cancelamento'}: ${reason}]`.trim() : current.notes };
  const { error } = await db().from('leads').update({ [column]: closed, updated_at: new Date().toISOString() }).eq('id', lead.id).eq('master_id', ctx.masterId).eq('funnel_id', lead.funnel_id);
  if (error) throw new AgentError('Falha ao atualizar o compromisso do lead.');
  const { data: appts } = await db().from('appointments').select('id, date, commitment_type').eq('lead_id', lead.id).eq('venue_id', current.venueId || lead.venue_id).eq('commitment_type', type).not('status', 'in', '(cancelled,no_show,rescheduled,completed)');
  for (const a of appts || []) await db().from('appointments').update({ status }).eq('id', a.id);
  if (status !== 'no_show') {
    const { data: tasks } = await db().from('admin_tasks').select('id, custom_properties').eq('master_id', ctx.masterId).eq('lead_id', lead.id).neq('status', 'completed');
    const ids = (tasks || []).filter((t: any) => t.custom_properties?.commitmentType === type && (t.custom_properties?.createdVia === 'ai_agent' || t.custom_properties?.isFollowUp || t.custom_properties?.scheduledTime)).map((t: any) => t.id);
    if (ids.length) await db().from('admin_tasks').delete().in('id', ids).eq('master_id', ctx.masterId);
  }
  const verb = status === 'no_show' ? 'não compareceu' : status === 'rescheduled' ? 'remarcada' : 'cancelada';
  await insertActivity(ctx, lead.id, {
    type: 'note',
    title: `${LABEL_CAP[type]} ${verb}`,
    text: `${LABEL_CAP[type]} de ${fmtBr(current.date)} às ${current.time} ${verb} por Agente ${ctx.agentName} em ${stampBr()}.${reason ? ` Motivo: ${reason}.` : ''}`,
    metadata: { commitmentType: type, commitmentStatus: status, via: 'ai_agent' },
  });
  return { previous: current, column };
}

export async function cancelAppointment(ctx: AgentCtx, leadRef: string, p: { type: unknown; reason?: string; no_show?: boolean }) {
  const type = parseType(p.type);
  const lead = await loadLead(ctx, leadRef, 'id, name, venue_id, visit_commitment, tasting_commitment');
  await assertOwnership(ctx, lead.id, false, true);
  const done = await closeCommitment(ctx, lead, type, p.no_show ? 'no_show' : 'cancelled', String(p.reason || '').trim().slice(0, 500));
  if (!done) return { lead_id: lead.id, cancelled: false, message: `Este cliente não tem ${LABEL[type]} marcada em aberto.` };
  return { lead_id: lead.id, cancelled: true, type, tip: 'Vaga liberada e tarefas de confirmação removidas. Se o cliente ainda quiser, ofereça novo horário (get_available_slots + book_appointment).' };
}

export async function rescheduleAppointment(ctx: AgentCtx, leadRef: string, p: { type: unknown; date: string; time: string; pax?: number; reason?: string; notes?: string }) {
  const type = parseType(p.type);
  const lead = await loadLead(ctx, leadRef, 'id, name, venue_id, visit_commitment, tasting_commitment');
  await assertOwnership(ctx, lead.id, false, true);
  const column = type === 'visit' ? 'visit_commitment' : 'tasting_commitment';
  const current = lead[column];
  if (!current || current.status !== 'scheduled') return { lead_id: lead.id, rescheduled: false, message: `Não há ${LABEL[type]} em aberto para remarcar. Use book_appointment para marcar uma nova.` };
  // confere a vaga ANTES de soltar a atual: se não houver, o cliente continua com o horário que tinha
  const probe = await getAvailableSlots(ctx, lead.id, { type, from: p.date, days: 1, pax: p.pax || current.pax });
  const day: any = (probe as any)?.days?.find?.((d: any) => d.date === p.date) || (probe as any)?.slots?.filter?.((s: any) => s.date === p.date);
  const times: string[] = Array.isArray(day) ? day.map((s: any) => s.time) : (day?.times || []);
  if (!times.includes(p.time)) return { lead_id: lead.id, rescheduled: false, reason: 'horario_indisponivel', message: 'Esse horário não está livre. O cliente continua com o horário anterior.', other_times_same_day: times };
  await closeCommitment(ctx, lead, type, 'rescheduled', String(p.reason || '').trim().slice(0, 500));
  const res: any = await bookAppointment(ctx, lead.id, { type, date: p.date, time: p.time, pax: p.pax || current.pax, notes: p.notes });
  if (!res?.booked) {
    // não conseguiu: devolve o horário anterior
    await db().from('leads').update({ [column]: current }).eq('id', lead.id).eq('master_id', ctx.masterId);
    await db().from('appointments').update({ status: 'scheduled' }).eq('lead_id', lead.id).eq('commitment_type', type).eq('status', 'rescheduled').eq('date', current.date);
    return { ...res, rescheduled: false, message: `${res?.message || 'Não foi possível remarcar.'} O cliente continua com o horário anterior.` };
  }
  return { ...res, rescheduled: true, previous: { date: current.date, time: current.time } };
}

/* ───────────────────────────── Comprovante em imagem ───────────────────────────── */

const stampBr = () => new Intl.DateTimeFormat('pt-BR', { timeZone: TZ, day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }).format(new Date()).replace(', ', ' às ');

/** Gera o comprovante (mesmo desenho da tela), guarda no armazenamento e envia ao cliente pelo WhatsApp do funil. */
async function deliverReceipt(ctx: AgentCtx, lead: { id: string; name: string; phone?: string | null }, data: ReceiptData, venueId: string) {
  if (!ctx.scopes.includes('whatsapp:send')) return { sent: false, reason: 'O agente não tem permissão de enviar WhatsApp (whatsapp:send).' };
  if (!storageConfigured()) return { sent: false, reason: 'Armazenamento indisponível.' };
  try {
    const { data: typeRow } = await db().from('appointment_types').select('cover, settings').eq('master_id', ctx.masterId).eq('venue_id', venueId).eq('key', data.type).maybeSingle();
    const png = await renderReceiptPng({ ...data, cover: typeRow?.cover || null, look: typeRow?.settings?.receipt || null });
    const clean = data.code.replace(/[^a-zA-Z0-9_-]/g, '') || 'agendamento';
    const key = `whatsapp/receipts/${venueId}/${new Date().toISOString().slice(0, 7)}/comprovante_${clean}_${Date.now()}.png`;
    const url = await putMedia(key, png, 'image/png');
    const label = data.type === 'tasting' ? 'Degustação Gastronômica' : 'Visita Comercial';
    const caption = `Olá, ${lead.name}! Segue o seu comprovante oficial de agendamento de ${label} (${data.code.startsWith('#') ? data.code : '#' + data.code}) na ${data.venueName}.`;
    const out: any = await sendWhatsAppMedia(ctx, lead.id, { type: 'image', url, caption, fileName: `comprovante_${clean}.png`, contentType: 'image/png' });
    return { sent: true, url, ...(out?.simulated ? { simulated: true } : {}) };
  } catch (e: any) {
    console.error('[F5-COMPROVANTE-FALHOU]', e?.message || e);
    // o motivo técnico fica na ficha: o log do servidor some em horas e a equipe precisa saber o que falhou
    await insertActivity(ctx, lead.id, {
      type: 'note', title: 'Comprovante não enviado',
      text: `Falha ao gerar ou enviar o comprovante ${data.code}. Envie o comprovante manualmente ao cliente. Motivo técnico: ${String(e?.message || e).slice(0, 300)}`,
      metadata: { receiptFailed: true, code: data.code },
    }).catch(() => undefined);
    return { sent: false, reason: e instanceof AgentError ? e.message : 'Não consegui gerar ou enviar o comprovante agora.' };
  }
}

async function closerCard(id: string | null | undefined) {
  if (!id) return { photo: null as string | null, role: null as string | null };
  const { data } = await db().from('collaborators').select('avatar_url, custom_job_title, role').eq('id', id).maybeSingle();
  const ROLES: Record<string, string> = { closer: 'Closer', sdr: 'SDR', master: 'Diretoria', diretor: 'Diretoria', gerencia: 'Gerência' };
  return { photo: (data as any)?.avatar_url || null, role: (data as any)?.custom_job_title || ROLES[String((data as any)?.role || '')] || 'Anfitrião' };
}

/** Reenvia (ou envia) o comprovante do compromisso marcado: o mais recente do lead, ou do tipo pedido. */
export async function sendAppointmentReceipt(ctx: AgentCtx, leadRef: string, p: { type?: unknown } = {}) {
  const lead = await loadLead(ctx, leadRef, 'id, name, phone, venue_id, visit_commitment, tasting_commitment');
  await assertOwnership(ctx, lead.id);
  const wanted: CType | null = p.type ? parseType(p.type) : null;
  const pick = (t: CType) => { const c = t === 'visit' ? lead.visit_commitment : lead.tasting_commitment; return c && c.status === 'scheduled' ? { t, c } : null; };
  const found = (wanted ? [pick(wanted)] : [pick('tasting'), pick('visit')]).find(Boolean);
  if (!found) return { lead_id: lead.id, sent: false, reason: 'sem_agendamento', message: 'Este lead não tem visita ou degustação marcada para gerar o comprovante.' };
  const { t: type, c } = found;
  const venue = await venueOfLead(ctx, lead);
  const { data: tk } = await db().from('admin_tasks').select('custom_properties').eq('master_id', ctx.masterId).eq('lead_id', lead.id).eq('database_id', 'db_visits_tastings')
    .eq('custom_properties->>commitmentType', type).order('created_at', { ascending: false }).limit(1).maybeSingle();
  const code = String((tk?.custom_properties as any)?.receiptCode || `#${type === 'visit' ? 'AGV' : 'AGD'}-${String(c.id || '').replace(/\D/g, '').slice(0, 5).padEnd(5, '0')}`);
  const card = await closerCard(c.responsibleCollaboratorId);
  const sent = await deliverReceipt(ctx, lead, {
    type, code, leadName: lead.name, leadPhone: lead.phone, venueName: venue.name || 'Unidade', venueAddress: venue.address, venueLogoUrl: venue.logo_url, venueLogoBackground: venue.logo_background,
    dateStr: c.date, timeStr: c.time, pax: Number(c.pax) || 2, closerName: c.responsibleName || 'Equipe Comercial', closerRoleTitle: card.role, closerPhotoUrl: card.photo,
    createdByName: ctx.agentName, createdAtStr: stampBr(),
  }, venue.id);
  return { lead_id: lead.id, type, code, ...sent };
}

/* ───────────────────────────── Agenda de festas (datas de evento) ───────────────────────────── */

const SHIFTS = ['manha', 'tarde', 'noite'] as const;
type Shift = typeof SHIFTS[number] | 'dia_inteiro';
const SHIFT_LABEL: Record<string, string> = { manha: 'manhã', tarde: 'tarde', noite: 'noite', dia_inteiro: 'dia inteiro' };
const parseShift = (v: unknown): Shift => {
  const k = String(v || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase().replace(/\s+/g, '_');
  if (k === 'manha' || k === 'morning') return 'manha';
  if (k === 'tarde' || k === 'afternoon') return 'tarde';
  if (k === 'dia_inteiro' || k === 'full_day' || k === 'dia') return 'dia_inteiro';
  return 'noite';
};
const weekdayOf = (date: string) => new Date(`${date}T12:00:00Z`).getUTCDay();

type DayStatus = 'livre' | 'ocupado' | 'pre_reservado';
/** Ocupação por dia e turno da unidade (sem dados de clientes). "dia_inteiro" ocupa os três turnos. */
async function occupancy(ctx: AgentCtx, venueId: string, from: string, to: string): Promise<Map<string, Record<string, DayStatus>>> {
  const { data, error } = await db().rpc('f5_event_days', { p_master: ctx.masterId, p_venue: venueId, p_from: from, p_to: to });
  if (error) throw new AgentError('Não foi possível ler a agenda de eventos agora.');
  const map = new Map<string, Record<string, DayStatus>>();
  for (const r of (data || []) as Array<{ event_date: string; shift: string; status: DayStatus }>) {
    const day = map.get(r.event_date) || { manha: 'livre', tarde: 'livre', noite: 'livre' };
    const shifts = r.shift === 'dia_inteiro' ? SHIFTS : [r.shift as typeof SHIFTS[number]];
    for (const sh of shifts) if (sh in day && day[sh] !== 'ocupado') day[sh] = r.status;
    map.set(r.event_date, day);
  }
  return map;
}
const isFree = (day: Record<string, DayStatus> | undefined, shift: Shift) =>
  !day || (shift === 'dia_inteiro' ? SHIFTS.every(sh => day[sh] === 'livre') : day[shift] === 'livre');

/**
 * Datas de festa da unidade do lead: livre / ocupado / pré-reservado por turno, para o agente negociar a data
 * (ex.: sábado ocupado -> oferecer domingo ou dia de semana). Condições comerciais ficam nas instruções do agente.
 */
export async function getEventDates(ctx: AgentCtx, leadRef: string, p: { date?: string; shift?: string; from?: string; days?: number }) {
  const lead = await loadLead(ctx, leadRef, 'id, venue_id, event_date, party_date, desired_period');
  const venue = await venueOfLead(ctx, lead);
  const today = nowLocal().date;
  const wanted = p.date && /^\d{4}-\d{2}-\d{2}$/.test(p.date) ? p.date : (lead.event_date || lead.party_date || null);
  const shift = parseShift(p.shift || lead.desired_period);
  const from = p.from && /^\d{4}-\d{2}-\d{2}$/.test(p.from) && p.from >= today ? p.from : (wanted && wanted > today ? addDays(wanted, -21) : today);
  const start = from < today ? today : from;
  const days = Math.max(7, Math.min(Number(p.days) || 60, 120));
  const end = addDays(start, days);
  const occ = await occupancy(ctx, venue.id, start, wanted && wanted > end ? wanted : end);

  const dayInfo = (date: string) => {
    const wd = weekdayOf(date);
    const d = occ.get(date);
    return { date, weekday: WEEKDAY[wd], weekend: wd === 0 || wd === 6, friday: wd === 5, shifts: d || { manha: 'livre', tarde: 'livre', noite: 'livre' }, free_for_shift: isFree(d, shift) };
  };
  const busy = Array.from(occ.keys()).filter(d => d >= start && d <= end).sort().map(dayInfo);

  let requested: ReturnType<typeof dayInfo> | null = null;
  const alternatives: Record<string, string[]> = { same_week: [], weekends: [], weekdays: [] };
  if (wanted && wanted >= today) {
    requested = dayInfo(wanted);
    if (!requested.free_for_shift) {
      for (let i = -6; i <= 6 && alternatives.same_week.length < 4; i++) {
        const d = addDays(wanted, i);
        if (i !== 0 && d >= today && isFree(occ.get(d), shift)) alternatives.same_week.push(d);
      }
    }
    for (let i = -28; i <= 42; i++) {
      const d = addDays(wanted, i);
      if (d < today || d === wanted || !isFree(occ.get(d), shift)) continue;
      const wd = weekdayOf(d);
      if ((wd === 0 || wd === 6) && alternatives.weekends.length < 6) alternatives.weekends.push(d);
      if (wd >= 1 && wd <= 4 && alternatives.weekdays.length < 6) alternatives.weekdays.push(d);
    }
  }
  return {
    lead_id: lead.id,
    venue: venue.name,
    shift: SHIFT_LABEL[shift],
    period: { from: start, to: end },
    requested,
    alternatives: requested ? Object.fromEntries(Object.entries(alternatives).map(([k, v]) => [k, v.map(d => ({ date: d, weekday: WEEKDAY[weekdayOf(d)] }))])) : null,
    busy_days: busy,
    note: 'Dias fora de busy_days estão livres. Negocie a data com o cliente usando as condições das suas instruções (ex.: dia de semana mais econômico).',
  };
}
