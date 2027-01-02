import { agendaLook } from './agendaLook';
import { isUserManager, isUserMaster } from '../../../utils/accessPermissions';
import { useAvatars } from '../../../hooks/useAvatars';
// Junta as fontes da Agenda (tarefas, compromissos do lead, agendamentos, festas) em AgendaItem,
// deduplica visita/degustação (lead + appointment + tarefa do mural) e agrupa por data.
import { useMemo } from 'react';
import { useAdminState } from '../../../context/AdminStateContext';
import { useUnitScope } from '../../../hooks/useUnitScope';
import { AGENDA_KIND_COLORS, type AgendaItem, type AgendaPrefs } from './agendaTypes';
import { canSeeKindInVenue } from './agendaAccess';
import { useAgendaExtras } from './agendaSections';
import { buildAvailabilityBlocks } from './agendaBlocks';
import { personOn } from './agendaPeople';
import { viewableAgendaCollaborators } from '../../../utils/accessPermissions';
import { buildVenueAccentMap } from '../../../utils/venueColors';
import { formatEventType } from '../../../utils/roleLabels';
import type { AgendaMarks } from '../../../services/agendaMarkService';
import { markCoverId } from './coverCatalog';
import { eventFieldOn, useContractForm } from '../../../utils/contractForm';

const addMinutes = (time: string | undefined, min: number): string | undefined => {
  if (!time) return undefined;
  const [h, m] = time.split(':').map(Number);
  const t = h * 60 + m + min;
  return `${String(Math.floor(t / 60) % 24).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`;
};

const kindsWithOwner = new Set(['task', 'visit', 'tasting', 'appointment']);
const COMMITMENT_STATUS: Record<string, string> = { scheduled: 'Agendado', in_progress: 'Em andamento', completed: 'Concluído' };
const APPOINTMENT_STATUS: Record<string, string> = { scheduled: 'Agendado', confirmed: 'Confirmado', completed: 'Concluído', cancelled: 'Cancelado', rescheduled: 'Remarcado', no_show: 'Não compareceu' };
const EVENT_STATUS: Record<string, string> = { scheduled: 'Agendada', confirmed: 'Confirmada', completed: 'Concluída', cancelled: 'Cancelada' };
const PRIORITY: Record<string, string> = { none: 'Sem prioridade', low: 'Baixa', normal: 'Normal', medium: 'Média', high: 'Alta', urgent: 'Urgente' };
const TASK_STATUS: Record<string, string> = { todo: 'A fazer', in_progress: 'Em andamento', waiting: 'Aguardando', completed: 'Concluída', no_result: 'Sem resultado', no_show: 'Não compareceu' };

const compact = (rows: Array<[string, string | number | undefined | null]>) =>
  rows.filter(([, v]) => v !== undefined && v !== null && String(v).trim() !== '').map(([label, value]) => ({ label, value: String(value) }));
const uniq = (ids: Array<string | undefined>) => [...new Set(ids.filter(Boolean) as string[])];

/** Prazos e fechamentos aparecem sem precisar marcar (a seção do negócio é que liga ou desliga). */
export const DEFAULT_ON_KINDS = new Set(['deadline', 'closing']);

export const useAgendaItems = (prefs: AgendaPrefs, visibleDates: string[], marks: AgendaMarks = {}) => {
  const { tasks, appointments, venueEvents, leads, currentUser, viewingAsCollaborator, venues, collaborators, venueAgendaConfigs, appointmentTypeLabel, appointmentTypes } = useAdminState() as any;
  const me = viewingAsCollaborator || currentUser;
  const meId: string | undefined = me?.id;
  const { unitId } = useUnitScope();
  const viewable = useMemo(() => viewableAgendaCollaborators(me, collaborators || []), [me, collaborators]);
  const { sections, milestones } = useAgendaExtras(currentUser?.masterId || currentUser?.id);
  const avatars = useAvatars();
  const form = useContractForm();
  const avatarIds = useMemo(() => new Set(avatars.map(a => a.id)), [avatars]);
  const seesAvatars = isUserMaster(me) || isUserManager(me);

  const all = useMemo(() => {
    const items: AgendaItem[] = [];
    if (!meId) return items;
    const venueNameOf = (id?: string) => (venues || []).find((v: any) => v.id === id)?.name;
    const accents = buildVenueAccentMap(venues || []);
    const nameOf = (id?: string) => (collaborators || []).find((c: any) => c.id === id)?.name;
    /** Capa de um agendamento: a definida no tipo ou a automática pelo nome. */
    const coverOf = (venueId: string | undefined, typeKey: string, label: string) => {
      const def = (appointmentTypes || []).find((t: any) => t.venueId === venueId && t.key === typeKey);
      return { ...agendaLook(def?.settings?.receipt, def?.cover), coverAuto: markCoverId(typeKey === 'visit' ? 'visita' : typeKey === 'tasting' ? 'degustação' : def?.label || label), markKey: `${venueId}:${typeKey}` };
    };

    // 1. Compromissos do lead são a fonte principal de visitas e degustações.
    const seenAppointmentIds = new Set<string>();
    const seenSlots = new Set<string>(); // leadId|date|time|type
    const apptById = new Map<string, any>((appointments || []).map((a: any) => [a.id, a] as [string, any]));
    for (const lead of (leads || [])) {
      const extraKeys = Object.keys(lead.extraCommitments || {});
      for (const c of [lead.visitCommitment, lead.tastingCommitment, ...extraKeys.map(k => ({ ...lead.extraCommitments[k], type: k }))] as any[]) {
        if (!c || !c.date) continue;
        if (!['scheduled', 'in_progress', 'completed'].includes(c.status)) continue;
        const customKey = c.type && c.type !== 'visit' && c.type !== 'tasting' ? String(c.type) : '';
        const kind = customKey ? 'appointment' : c.type === 'tasting' ? 'tasting' : 'visit';
        const kindLabel = customKey ? (appointmentTypeLabel?.(customKey, c.venueId || lead.venueId) || customKey) : kind === 'tasting' ? 'Degustação' : 'Visita';
        if (c.appointmentId) seenAppointmentIds.add(c.appointmentId);
        seenSlots.add(`${lead.id}|${c.date}|${c.time || ''}|${customKey || kind}`);
        const resp = c.responsibleCollaboratorId || c.responsibleId;
        const owners = uniq([resp, lead.sdrId, lead.closerId]);
        const vId = c.venueId || lead.venueId;
        const bookedBy: string | undefined = apptById.get(c.appointmentId || '')?.scheduledById;
        items.push({
          ...coverOf(vId, customKey || kind, kindLabel),
          creatorId: bookedBy, ai: avatarIds.has(bookedBy || ''),
          id: `lead:${lead.id}:${customKey || kind}`, kind,
          title: `${kindLabel} · ${lead.name || 'Lead'}`,
          subtitle: customKey ? kindLabel : kind === 'tasting' ? 'Degustação' : 'Visita comercial',
          date: c.date, startTime: c.time, endTime: addMinutes(c.time, c.durationMinutes || 60),
          allDay: !c.time, venueId: vId,
          ownerIds: owners, mine: owners.includes(meId), calendarId: `venue:${vId}`,
          color: AGENDA_KIND_COLORS[kind], done: c.status === 'completed', statusLabel: (c.status === 'scheduled' && apptById.get(c.appointmentId || '')?.status === 'confirmed') ? 'Confirmado' : COMMITMENT_STATUS[c.status],
          details: compact([['Lead', lead.name], ['Telefone', lead.phone], ['Pessoas (PAX)', c.pax || undefined], ['Responsável', c.responsibleName || nameOf(resp)], ['SDR', lead.sdrName], ['Closer', lead.closerName], ['Observações', c.notes]]),
          source: { type: 'lead', id: lead.id },
          statusKey: c.status === 'completed' ? 'completed' : (apptById.get(c.appointmentId || '') as any)?.status === 'confirmed' ? 'confirmed' : 'scheduled', apptId: c.appointmentId || undefined, apptStatus: (apptById.get(c.appointmentId || '') as any)?.status, leadId: lead.id, actors: uniq([resp, lead.sdrId, lead.closerId]),
        });
      }
    }

    // 2. Agendamentos (descarta os já cobertos pelo lead).
    for (const a of (appointments || [])) {
      if (!a.date) continue;
      if (seenAppointmentIds.has(a.id)) continue;
      const cat = String(a.category || '').toLowerCase();
      const kind = cat.includes('degust') || cat === 'tasting' ? 'tasting' : cat.includes('visit') ? 'visit' : 'appointment';
      if (a.leadId && kind !== 'appointment' && seenSlots.has(`${a.leadId}|${a.date}|${a.time || ''}|${kind}`)) continue;
      // o SDR do agendamento tambem enxerga (cancelados e remarcados saem so por aqui)
      const owners = uniq([a.responsibleCollaboratorId, a.sdrId]);
      const typeKey = cat.startsWith('tipo:') ? cat.slice(5) : kind === 'appointment' ? 'other' : kind;
      items.push({
        ...coverOf(a.venueId, typeKey, a.title || ''),
        id: `appt:${a.id}`, kind, creatorId: a.createdById || a.scheduledById || undefined, ai: avatarIds.has(a.createdById || a.scheduledById), title: a.title || 'Compromisso', subtitle: kind === 'tasting' && !cat.startsWith('tipo:') ? 'Degustação' : a.category ? (cat.startsWith('tipo:') ? (appointmentTypeLabel?.(cat.slice(5), a.venueId) || cat.slice(5)) : String(a.category)) : undefined,
        date: a.date, startTime: a.time || undefined, endTime: addMinutes(a.time, 60),
        allDay: !a.time, venueId: a.venueId, ownerIds: owners, mine: owners.includes(meId), calendarId: `venue:${a.venueId}`,
        color: AGENDA_KIND_COLORS[kind], done: a.status === 'completed',
        inactive: ['cancelled', 'rescheduled', 'no_show'].includes(a.status), statusLabel: APPOINTMENT_STATUS[a.status],
        details: compact([['Lead', a.leadName], ['Debutante', a.debutanteName], ['Local', a.location], ['Responsável', a.responsibleName], ['Marcado por', a.scheduledByName], ['Convidados', a.guestsCount || a.pax], ['Observações', a.notes]]),
        source: { type: 'appointment', id: a.id },
        statusKey: a.status === 'reschedule_target' || a.status === 'in_progress' ? 'scheduled' : a.status, apptId: a.id, leadId: a.leadId || undefined, apptStatus: a.status, actors: uniq([a.responsibleCollaboratorId, a.sdrId]),
      });
    }

    // 3. Tarefas com data (a do mural visitas/degustações duplicada do lead é descartada).
    for (const t of (tasks || [])) {
      if (!t.dueDate || t.status === 'cancelled') continue;
      if (t.databaseId === 'db_visits_tastings' && t.leadId) {
        const k = t.customProperties?.commitmentType === 'tasting' || /degust/i.test(String(t.customType || t.title || '')) ? 'tasting' : 'visit';
        if (seenSlots.has(`${t.leadId}|${t.dueDate}|${t.dueTime || ''}|${k}`)) continue;
      }
      const owners: string[] = t.assignedToIds || [];
      // tarefa de avatar é a que está COM ele; a que ele criou para uma pessoa é da pessoa
      const agentId = avatarIds.has(owners[0]) ? owners[0] : undefined;
      // pedida por um avatar a uma pessoa: leva o selo IA na agenda dela, mas não entra na agenda do avatar
      const fromAvatar = !agentId && avatarIds.has(t.createdById);
      const overdue = !['completed', 'no_result', 'no_show'].includes(t.status)
        && `${t.dueDate}T${(t.dueTime || '23:59').slice(0, 5)}` < new Date().toLocaleString('sv-SE').slice(0, 16).replace(' ', 'T');
      const personal = Boolean(t.customProperties?.personal) || (!t.leadId && !t.clientId && !t.debutanteId && owners.length === 1 && owners[0] === meId && t.createdById === meId);
      items.push({
        id: `task:${t.id}`, kind: 'task', creatorId: t.createdById || undefined, personal, title: t.title, subtitle: personal ? 'Tarefa pessoal' : fromAvatar ? 'Tarefa pedida por avatar' : 'Tarefa',
        date: t.dueDate, endDate: t.endDate, startTime: t.dueTime, endTime: t.endTime,
        allDay: !t.dueTime, venueId: t.venueId, ownerIds: owners, mine: owners.includes(meId), calendarId: `venue:${t.venueId}`,
        agentId, ai: Boolean(agentId) || fromAvatar, color: personal ? AGENDA_KIND_COLORS.personal : AGENDA_KIND_COLORS.task, done: t.status === 'completed', statusLabel: overdue ? 'Atrasada' : TASK_STATUS[t.status],
        details: compact([['Prioridade', PRIORITY[t.priority]], ['Lead', t.leadName], ['Cliente', t.clientName], ['Responsável', avatars.find(a => a.id === owners[0])?.name || t.assignedToName], [fromAvatar ? 'Solicitada pelo avatar' : 'Criada por', t.createdByName], ['Descrição', t.description ? String(t.description).slice(0, 160) : undefined]]),
        source: { type: 'task', id: t.id, leadId: t.leadId },
      });
    }

    // 4. Festas (não entram na Minha agenda).
    for (const ev of (venueEvents || [])) {
      if (ev.status === 'cancelled' || !ev.eventDate || !sections(ev.venueId).events.on) continue;
      const typed_ = eventFieldOn(form, 'eventType');
      const sectionName = sections(ev.venueId).events.label;
      const tipo = typed_ ? formatEventType(ev.eventType, 'Evento') : sectionName;
      // o evento herda a capa escolhida no tipo do contrato
      const typed = form.eventTypes.find(t => t.value === ev.eventType || t.label === ev.eventType || t.label === tipo);
      items.push({
        cover: typed?.cover || null, markKey: `${ev.venueId}:party`,
        id: `event:${ev.id}`, kind: 'party', title: ev.title || sectionName, subtitle: tipo,
        date: ev.eventDate, startTime: ev.startTime || undefined, endTime: ev.endTime || undefined,
        allDay: !ev.startTime, venueId: ev.venueId, ownerIds: [], calendarId: `venue:${ev.venueId}`,
        color: AGENDA_KIND_COLORS.party, done: ev.status === 'completed', statusLabel: EVENT_STATUS[ev.status],
        details: compact([[form.eventBlock.label === 'Festa' ? 'Tipo da festa' : form.eventBlock.fields.eventType.label, typed_ ? tipo : undefined], ['Cliente', ev.clientName], [form.eventBlock.fields.guestCount.label, eventFieldOn(form, 'guestCount') ? ev.guestCount : undefined], ['Negócio', venueNameOf(ev.venueId)], ['Observações', ev.notes]]),
        source: { type: 'event', id: ev.id },
      });
    }

    // 5. Datas dos contratos: prazos e, se o negócio ligar, o fechamento
    for (const m of milestones) {
      const vId = m.venueId || undefined;
      const sec = sections(vId)[m.kind === 'closing' ? 'closings' : 'deadlines'];
      if (!sec.on) continue;
      const late = m.kind === 'deadline' && !m.doneAt && m.date < new Date().toLocaleDateString('en-CA');
      const field = form.fields.find(f => f.id === m.fieldId);
      items.push({
        ...(m.kind === 'deadline' ? { cover: field?.agenda?.cover || null, coverAuto: /entreg/i.test(`${field?.label || ''} ${m.title}`) ? 'entrega' : 'padrao', markKey: `${vId}:deadline` } : {}),
        id: `mile:${m.id}`, kind: m.kind, title: m.title, subtitle: sec.label, date: m.date, allDay: true, venueId: vId, ownerIds: [], calendarId: `venue:${vId}`,
        color: late ? '#DC2626' : m.color || AGENDA_KIND_COLORS[m.kind], done: Boolean(m.doneAt), statusLabel: m.doneAt ? 'Concluído' : late ? 'Atrasado' : undefined,
        details: compact([['Negócio', venueNameOf(vId)]]),
        source: { type: 'contract', id: m.contractId },
      });
    }

    const collabById = new Map<string, any>([...(collaborators || []), ...avatars].map((c: any) => [c.id, c] as [string, any]));
    for (const it of items) {
      it.owners = it.ownerIds.map(id => collabById.get(id)).filter(Boolean).map((c: any) => ({ id: c.id, name: c.name, avatarUrl: c.avatarUrl }));
      if (it.venueId) { const a = accents.get(it.venueId); if (a) { it.venueColor = a.color; it.venueName = a.label; } }
    }
    // remarcados e cancelados não entram no calendário (ficam na Tabela de agendamentos)
    return items.filter(it => it.statusKey !== 'cancelled' && it.statusKey !== 'rescheduled');
  }, [tasks, appointments, venueEvents, leads, meId, venues, collaborators, sections, milestones, appointmentTypes, form, avatars, avatarIds]);

  const visible = useMemo(() => {
    const cal = prefs.calendars;
    const allowed = new Set<string>(viewable.map((c: any) => c.id));
    if (seesAvatars) for (const a of avatars) allowed.add(a.id);
    const venueIds: string[] = (venues || []).map((v: any) => v.id);
    // marcação por negócio; item sem negócio aparece se a pessoa estiver marcada em algum
    const marked = (it: AgendaItem, id: string, mode: 'done' | 'made') =>
      allowed.has(id) && (it.venueId ? personOn(cal, it.venueId, id, mode) : venueIds.some(v => personOn(cal, v, id, mode)));
    const shown = all.filter(it => {
      if (it.done && !prefs.showCompleted) return false;
      // Negócio escolhida no topo: some tudo que é de outra unidade (inclusive tarefas dos colaboradores); sem unidade fica
      if (unitId && it.venueId && it.venueId !== unitId) return false;
      const only = prefs.only;
      if (only && ((only.venueId && it.venueId !== only.venueId) || (only.type && !(only.type === 'padrao' ? it.markKey?.includes(':padrao') : it.markKey?.endsWith(`:${only.type}`)))
        || (only.mine && !it.mine) || (only.ownerId && !it.ownerIds.includes(only.ownerId)))) return false;
      if (it.statusKey) {
        const legacyOff = prefs.showCanceled === false && ['cancelled', 'rescheduled', 'no_show'].includes(it.statusKey);
        if (prefs.statuses ? prefs.statuses[it.statusKey] === false : legacyOff) return false;
      }
      const meKey = it.kind === 'task' && it.personal ? 'me:personal' : `me:${it.kind}`;
      // Situação desligada dentro de uma agenda ("st:<agenda>:<situação>") vale só para ela
      const off = (calKey: string) => Boolean(it.statusKey) && cal[`st:${calKey}:${it.statusKey}`] === false;
      if (it.mine && it.kind !== 'party' && cal[meKey] !== false && !off(meKey)) return true;
      const venueKey = `venue:${it.venueId}:${it.kind}`;
      const venueOn = DEFAULT_ON_KINDS.has(it.kind) ? cal[venueKey] !== false : cal[venueKey];
      if (it.venueId && it.kind !== 'task' && venueOn && !off(venueKey) && canSeeKindInVenue(me, it.kind)) return true;
      if (it.personal || !kindsWithOwner.has(it.kind)) return false;
      if (it.ownerIds.some(o => marked(it, o, 'done'))) return true;
      // "criado por": quem não é gestor só vê o que é de quem ele já pode ver
      if (it.creatorId && marked(it, it.creatorId, 'made') && (seesAvatars || it.ownerIds.every(o => o === meId || allowed.has(o)))) return true;
      return false;
    });
    // todo agendamento vem com capa; a pessoa (ou o padrão do espaço) pode deixar em linha ou ocultar
    const modeOf = (it: AgendaItem) => (it.markKey && marks[it.markKey]) || 'card';
    // logo da casa no início do cartão (padrão: solta, pintada quando some no fundo)
    const logoOf = (venueId?: string) => {
      const venue: any = (venues || []).find((v: any) => v.id === venueId);
      const mode = marks.logo || 'plain';
      return venue?.logoUrl && mode !== 'off' ? { src: venue.logoUrl, background: venue.logoBackground, box: mode === 'box', band: mode === 'band' } : undefined;
    };
    return shown.filter(it => modeOf(it) !== 'off').map(it => (it.markKey && !it.inactive && modeOf(it) !== 'line' ? { ...it, milestone: true, compact: modeOf(it) === 'compact', look: { ...it.look, logo: logoOf(it.venueId) } } : it));
  }, [all, prefs, me, meId, viewable, unitId, seesAvatars, avatars, venues, marks]);

  const blocks = useMemo(() => {
    const out: AgendaItem[] = [];
    const partyDays = new Map<string, Set<string>>();
    for (const ev of (venueEvents || [])) {
      if (ev.status === 'cancelled' || !ev.blocksVenueDay) continue;
      if (!partyDays.has(ev.venueId)) partyDays.set(ev.venueId, new Set());
      partyDays.get(ev.venueId)!.add(ev.eventDate);
    }
    for (const v of (venues || [])) {
      for (const type of ['visit', 'tasting'] as const) {
        if (!prefs.calendars[`venue:${v.id}:${type}`] || !canSeeKindInVenue(me, type)) continue;
        const cfg = (venueAgendaConfigs || []).find((c: any) => c.venueId === v.id) || null;
        out.push(...buildAvailabilityBlocks(visibleDates, v.id, type, cfg, appointments || [], d => Boolean(partyDays.get(v.id)?.has(d))));
      }
    }
    return out;
  }, [prefs.calendars, venues, venueAgendaConfigs, appointments, venueEvents, visibleDates, me]);

  const byDate = useMemo(() => {
    const map = new Map<string, AgendaItem[]>();
    for (const it of [...visible, ...blocks]) {
      const list = map.get(it.date);
      if (list) list.push(it); else map.set(it.date, [it]);
    }
    map.forEach(list => list.sort((a, b) => (a.startTime || '00:00').localeCompare(b.startTime || '00:00')));
    return map;
  }, [visible, blocks]);

  return { items: visible, allItems: all, blocks, byDate, collaborators: viewable, avatars: seesAvatars ? avatars : [], sections };
};
