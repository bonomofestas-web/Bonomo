// Aba Comparativo: de 2 a 4 pessoas (ou avatares de IA) lado a lado, no formato de tabela de planos.
// Cada número é calculado a partir de uma lista, e clicar nele abre exatamente essa lista.
import React, { useEffect, useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, Check, Lock, Minus } from 'lucide-react';
import type { CommercialDashboardData } from '../../../hooks/useCommercialDashboardData';
import { useAdminState } from '../../../context/AdminStateContext';
import { useIsMobile } from '../../../hooks/useIsMobile';
import type { DashCall } from '../../../utils/dashboardToday';
import type { DashboardProposal } from '../../../services/proposalService';
import type { DrillItem, DrillResult } from '../../../utils/dashboardDrill';
import { inRange } from '../../../utils/dashboardPeriod';
import { isServices } from '../../../utils/segment';
import { formatClock } from '../../../services/callService';
import { supabase, isSupabaseConfigured } from '../../../lib/supabase';
import { BOT_COLOR } from '../aiAgents/AgentStatus';
import { AiTag } from './AiTag';
import { EmptyHint, Panel, formatBRL, formatMinutes } from './DashboardKpi';
import { DrillProvider, DrillTarget } from './DrillDown';
import { Avatar } from './TeamPodiums';
import { FieldHelp } from '../../ui/FieldHelp';
import { COMPARE_HELP as HELP } from './compareHelp';

const MIN = 2;
const MAX = 4;
const DAY = 86_400_000;
const muted: React.CSSProperties = { fontSize: '0.72rem', color: 'var(--adm-text-muted)', fontVariantNumeric: 'tabular-nums' };
const title: React.CSSProperties = { color: 'var(--adm-text-title)', fontVariantNumeric: 'tabular-nums' };

/** Entrada de um lead: para quem a distribuição mandou ao chegar (gravado no banco; não muda se alguém assumir depois). */
interface Intake { lead_id: string; venue_id: string | null; receiver_id: string | null; is_agent: boolean; off_hours: boolean; estimated: boolean; received_at: string }

function useIntake(masterId: string, start: number, end: number) {
  const key = `${masterId}|${start}|${end}`;
  const [state, setState] = useState<{ key: string; rows: Intake[]; failed: boolean }>({ key: '', rows: [], failed: false });
  useEffect(() => {
    let cancelled = false;
    if (!isSupabaseConfigured || !masterId) { setState({ key, rows: [], failed: false }); return; }
    void (async () => {
      const rows: Intake[] = [];
      for (let at = 0; at < 50_000; at += 1000) {
        const { data, error } = await supabase.from('lead_intake').select('lead_id, venue_id, receiver_id, is_agent, off_hours, estimated, received_at')
          .eq('master_id', masterId).gte('received_at', new Date(start).toISOString()).lte('received_at', new Date(end).toISOString())
          .order('received_at', { ascending: false }).order('lead_id').range(at, at + 999);
        if (error) throw error;
        rows.push(...((data || []) as Intake[]));
        if ((data?.length || 0) < 1000) break;
      }
      if (!cancelled) setState({ key, rows, failed: false });
    })().catch(e => { console.error('[comparativo] entrada de leads', e); if (!cancelled) setState({ key, rows: [], failed: true }); });
    return () => { cancelled = true; };
  }, [masterId, start, end, key]);
  return { rows: state.rows, failed: state.failed, loading: state.key !== key };
}

interface Entry { id: string; name: string; avatarUrl?: string; ai: boolean; cargo: string }
interface Cell { value: number | null; text: string; sub?: string; items?: () => DrillItem[]; note?: string; locked?: boolean; unit?: 'money' | 'time' | 'clock' | 'pct' }
/** better: qual lado é o melhor ('none' = só informa a diferença). */
interface Metric { label: string; better: 'high' | 'low' | 'none'; get: (e: Entry) => Cell; peopleOnly?: boolean }

const shortDay = (iso: string) => new Date(iso.length === 10 ? `${iso}T12:00:00` : iso).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' });
const int = (v: number) => v.toLocaleString('pt-BR');
const share = (part: number, total: number) => (total ? Math.round((part / total) * 100) : null);
const none: Cell = { value: null, text: '—' };
const locked = (why: string): Cell => ({ value: null, text: why, locked: true });

/** Quando cada um escreveu pela primeira vez em cada lead (`autor|lead`) e as passagens de avatar para a equipe. */
function useConversationFacts(masterId: string, authorIds: string[], leadIds: string[], from: number, to: number) {
  const [state, setState] = useState<{ first: Map<string, number>; handoffs: { leadId: string; agentId: string; at: string }[]; key: string }>({ first: new Map(), handoffs: [], key: '' });
  const key = `${masterId}#${[...authorIds].sort().join(',')}#${[...leadIds].sort().join(',')}#${from}#${to}`;
  useEffect(() => {
    let cancelled = false;
    const [master, a, l, start, end] = key.split('#');
    const authors = a ? a.split(',') : [];
    const leads = l ? l.split(',') : [];
    const first = new Map<string, number>();
    const handoffs: { leadId: string; agentId: string; at: string }[] = [];
    if (!isSupabaseConfigured || !master) { setState({ first, handoffs, key }); return; }
    void (async () => {
      for (let i = 0; authors.length && i < leads.length; i += 100) {
        for (let at = 0; ; at += 1000) {
          const { data, error } = await supabase.from('lead_activities')
            .select('lead_id, author_id, timestamp, end:metadata->>isSessionEnd')
            .in('lead_id', leads.slice(i, i + 100)).in('author_id', authors).eq('type', 'contact')
            .order('timestamp', { ascending: true }).order('id', { ascending: true }).range(at, at + 999);
          if (cancelled || error) break;
          (data || []).forEach((r: any) => {
            const k = `${r.author_id}|${r.lead_id}`;
            if (!r.end && !first.has(k)) first.set(k, new Date(r.timestamp).getTime());
          });
          if ((data?.length || 0) < 1000) break;
        }
        if (cancelled) return;
      }
      for (let at = 0; at < 10_000; at += 1000) {
        const { data } = await supabase.from('lead_activities').select('lead_id, author_id, timestamp')
          .eq('master_id', master).eq('type', 'note').eq('title', 'Agente passou para a equipe')
          .gte('timestamp', new Date(Number(start)).toISOString()).lte('timestamp', new Date(Number(end)).toISOString())
          .order('timestamp', { ascending: false }).order('id').range(at, at + 999);
        if (cancelled) return;
        (data || []).forEach((r: any) => handoffs.push({ leadId: r.lead_id, agentId: r.author_id || '', at: r.timestamp }));
        if ((data?.length || 0) < 1000) break;
      }
      setState({ first, handoffs, key });
    })().catch(() => { if (!cancelled) setState({ first, handoffs, key }); });
    return () => { cancelled = true; };
  }, [key]);
  return { first: state.first, handoffs: state.handoffs, loading: state.key !== key };
}

interface Props {
  data: CommercialDashboardData; calls: DashCall[]; proposals: DashboardProposal[];
  masterId: string; onOpenLead?: (leadId: string) => void;
}

export const CompareTab: React.FC<Props> = ({ data, calls, proposals, masterId, onOpenLead }) => {
  const { acrossVenues, venues } = useAdminState();
  const isMobile = useIsMobile();
  // tarefas dos negócios escolhidos (as sem negócio contam sempre)
  const tasks = useMemo(() => {
    if (data.base.venueIds.length >= venues.length) return acrossVenues.tasks;
    const wanted = new Set(data.base.venueIds);
    const ofEntity = new Map([...acrossVenues.dashboardLeads, ...acrossVenues.clients].map(x => [x.id, x.venueId]));
    return acrossVenues.tasks.filter(t => { const v = t.venueId || ofEntity.get(t.leadId || t.clientId || ''); return !v || wanted.has(v); });
  }, [acrossVenues, venues.length, data.base.venueIds]);
  const { compare, base, resolved } = data;
  const current = resolved.current;

  // avatares primeiro, os que mais trabalharam no período na frente
  const entries = useMemo<Entry[]>(() => [
    ...[...data.agents].sort((a, b) => (b.all.total + b.leadsTalked) - (a.all.total + a.leadsTalked))
      .map(a => ({ id: a.id, name: a.name, avatarUrl: a.avatarUrl, ai: true, cargo: 'Avatar de IA' })),
    ...data.collaborators.filter(c => !c.isAgent && !data.agents.some(a => a.id === c.id))
      .map(c => ({ id: c.id, name: c.name, avatarUrl: c.avatarUrl, ai: false, cargo: c.cargo })),
  ], [data.agents, data.collaborators]);
  const [picked, setPicked] = useState<string[] | null>(null);
  const suggestion = useMemo(() => {
    const ai = entries.filter(e => e.ai).slice(0, 1);
    return [...ai, ...entries.filter(e => !e.ai)].slice(0, MIN).map(e => e.id);
  }, [entries]);
  const ids = (picked || suggestion).filter(id => entries.some(e => e.id === id));
  const chosen = entries.filter(e => ids.includes(e.id)).sort((a, b) => Number(b.ai) - Number(a.ai));
  const toggle = (id: string) => setPicked(ids.includes(id) ? ids.filter(x => x !== id) : ids.length < MAX ? [...ids, id] : ids);

  const factLeads = useMemo(() => [...new Set([...compare.bookings.map(b => b.leadId), ...compare.sales.map(s => s.leadId).filter(Boolean)])], [compare]);
  const { first, handoffs, loading } = useConversationFacts(masterId, ids, factLeads, current.start.getTime(), current.end.getTime());

  const venueHandoffs = handoffs.filter(h => base.venueIds.includes(compare.leadById(h.leadId)?.venueId || ''));

  const intake = useIntake(masterId, current.start.getTime(), current.end.getTime());
  const intakeRows = useMemo(() => (data.base.venueIds.length >= venues.length ? intake.rows : intake.rows.filter(r => data.base.venueIds.includes(r.venue_id || ''))), [intake.rows, data.base.venueIds, venues.length]);

  /* ───── listas ───── */
  const nameLead = (leadId: string | null) => { const l = leadId ? compare.leadById(leadId) : undefined; return l ? base.leadLabel(l) : 'Sem lead vinculado'; };
  const leadRow = (leadId: string, extra: Partial<DrillItem> = {}): DrillItem => {
    const l = compare.leadById(leadId);
    return l ? base.leadItem(l, extra) : { id: leadId, name: 'Lead não encontrado', ...extra };
  };
  const eventRows = (list: { event: (typeof compare.bookings)[number]['event'] }[]) => () => list.map(x => {
    const item = base.eventItem(x.event);
    const status = x.event.done ? 'compareceu' : x.event.status === 'no_show' ? 'não compareceu' : /cancel/i.test(x.event.status) ? 'cancelado' : /resched/i.test(x.event.status) ? 'remarcado' : 'sem resultado';
    return { ...item, detail: `${item.detail} · ${status}` };
  });
  const count = (list: unknown[], items: () => DrillItem[], sub?: string, note?: string): Cell => ({ value: list.length, text: int(list.length), sub, note, items: list.length ? items : undefined });
  const events = (list: { event: (typeof compare.bookings)[number]['event'] }[], sub?: string) => count(list, eventRows(list), sub);
  // lista de leads conta cada lead uma vez (o mesmo pode ter sido passado ou recuperado mais de uma vez)
  const leadsCell = (raw: string[], detail?: string, note?: string) => {
    const leadIds = [...new Set(raw)];
    return count(leadIds, () => leadIds.map((id, i) => leadRow(id, detail ? { id: `${id}|${i}`, detail } : { id: `${id}|${i}` })), undefined, note);
  };
  const salesCell = (list: typeof compare.sales) => count(list, () => list.map(base.saleItem));
  const money = (value: number, items: () => DrillItem[], sub?: string): Cell => ({ value, text: formatBRL(value), sub, unit: 'money', items: value ? items : undefined });
  const rate = (part: number, total: number, items: () => DrillItem[]): Cell => {
    const p = share(part, total);
    return p === null ? none : { value: p, text: `${p}%`, unit: 'pct', sub: `${int(part)} de ${int(total)}`, items };
  };
  const taskRows = (list: typeof tasks) => () => list.map(t => ({ id: t.id, name: t.title, detail: t.status === 'completed' ? 'Concluída' : 'Em aberto', when: t.completedAt || t.dueDate || t.createdAt, leadId: (t as { leadId?: string }).leadId }));

  const stats = (e: Entry) => {
    const id = e.id;
    const agent = e.ai ? data.agents.find(a => a.id === id) : undefined;
    const person = e.ai ? undefined : data.collaborators.find(c => c.id === id);
    const wrote = (leadId: string, until: number) => (first.get(`${id}|${leadId}`) ?? Infinity) <= until;
    const own = compare.bookings.filter(b => b.creditId === id);
    const helped = compare.bookings.filter(b => b.creditId !== id && (b.bookedById === id || wrote(b.leadId, b.createdAt + 300_000)));
    const inWindow = (iso?: string) => inRange(iso, current);
    const mineCalls = calls.filter(c => c.collaboratorId === id && inWindow(c.startedAt));
    const answered = mineCalls.filter(c => c.status === 'ended');
    const closerAttended = [...new Set(base.events.filter(ev => ev.done && inWindow(ev.date) && compare.leadById(ev.leadId)?.closerId === id).map(ev => ev.leadId))];
    const soldIds = new Set(compare.sales.map(s => s.leadId));
    const myTasks = tasks.filter(t => (t.assignedToIds || []).includes(id));
    const today = new Date().toLocaleDateString('sv-SE');
    return {
      agent, person, own, helped, all: [...own, ...helped],
      canceled: compare.canceled.filter(x => x.creditId === id),
      rebooked: compare.rebooked.filter(x => x.creditId === id),
      newLeads: compare.newLeads.filter(n => (e.ai ? n.botId === id : n.sdrId === id || n.closerId === id)).map(n => n.lead.id),
      talked: compare.leadsTalked[id] || [],
      messages: agent ? agent.messages : person?.messages ?? 0,
      firstReply: compare.responses.filter(p => p.responderId === id && p.isFirst),
      replies: compare.responses.filter(p => p.responderId === id && !p.isFirst),
      recovered: compare.recoveries.filter(r => r.byId === id),
      passed: venueHandoffs.filter(h => h.agentId === id),
      received: venueHandoffs.filter(h => { const l = compare.leadById(h.leadId); return l?.sdrId === id || l?.closerId === id; }),
      // tarefa fechada em lote pela limpeza do sistema não é trabalho de ninguém
      tasksDone: myTasks.filter(t => t.status === 'completed' && !(t.customProperties as { closedInBulk?: boolean } | undefined)?.closedInBulk && inWindow(t.completedAt)),
      tasksLate: myTasks.filter(t => t.status !== 'completed' && t.status !== 'cancelled' && !!t.dueDate && t.dueDate < today),
      proposals: proposals.filter(p => (p.closerId === id || p.sdrId === id) && inWindow(p.createdAt)),
      closerAttended, closerSold: closerAttended.filter(x => soldIds.has(x)),
      asCloser: compare.sales.filter(s => s.closerId === id),
      asSdr: compare.sales.filter(s => s.sdrId === id && s.closerId !== id),
      touched: compare.sales.filter(s => wrote(s.leadId, compare.until) || compare.bookings.some(b => b.leadId === s.leadId && (b.creditId === id || b.bookedById === id))),
      calls: mineCalls, answered, callSeconds: answered.reduce((a, c) => a + c.durationSeconds, 0),
      usage: compare.usageDays[id] || [],
    };
  };
  const cache = new Map<string, ReturnType<typeof stats>>();
  const s = (e: Entry) => cache.get(e.id) || cache.set(e.id, stats(e)).get(e.id)!;

  const pairs = (list: typeof compare.responses) => () => [...list].sort((a, b) => b.minutes - a.minutes)
    .map((p, i) => leadRow(p.leadId, { id: `${p.leadId}|${i}`, detail: `respondeu em ${formatMinutes(Math.round(p.minutes))}`, when: new Date(p.clientAt).toISOString() }));
  const time = (value: number | null, list: typeof compare.responses, humanRule: boolean): Cell => ({
    value, unit: 'time', text: formatMinutes(value === null ? null : Math.round(value)), items: list.length ? pairs(list) : undefined,
    note: humanRule ? 'Do mais demorado para o mais rápido. O número é o típico (mediana), das 8h às 20h.' : 'Do mais demorado para o mais rápido. O número é o típico (mediana), em tempo real.',
  });
  const callRows = (list: DashCall[]) => () => list.map(c => ({
    id: c.id, leadId: c.leadId || undefined, name: nameLead(c.leadId), when: c.startedAt,
    detail: `${c.direction === 'out' ? 'Realizada' : 'Recebida'} · ${c.status === 'ended' ? formatClock(c.durationSeconds) : 'sem conversa'}`,
  }));
  const clock = (seconds: number, list: DashCall[]): Cell => ({ value: seconds, unit: 'clock', text: formatClock(seconds), items: list.length ? callRows(list) : undefined });

  // o avatar fica disponível 24h: cada dia do período que já começou
  const aiDays = () => {
    const end = Math.min(Date.now(), current.end.getTime());
    const days: { day: string; hours: number }[] = [];
    for (let t = current.start.getTime(); t <= end && days.length < 400; t += DAY) days.push({ day: new Date(t).toLocaleDateString('sv-SE'), hours: Math.min(24, (end - t) / 3_600_000) });
    return days;
  };
  const presence = (e: Entry, kind: 'online' | 'productive' | 'daily'): Cell => {
    if (e.ai) {
      const days = aiDays();
      const minutes = days.reduce((a, d) => a + d.hours * 60, 0);
      const value = kind === 'daily' ? (days.length ? 24 * 60 : 0) : minutes;
      return { value, unit: 'time', text: kind === 'daily' ? '24h' : formatMinutes(Math.round(value)), sub: '24h por dia', items: days.length ? () => days.map(d => ({ id: d.day, name: shortDay(d.day), detail: `disponível ${formatMinutes(Math.round(d.hours * 60))}` })) : undefined };
    }
    const p = s(e).person!;
    const value = kind === 'productive' ? p.productiveMinutes : kind === 'daily' ? (p.activeMinutes !== null && p.activeDays ? p.activeMinutes / p.activeDays : null) : p.activeMinutes;
    const days = s(e).usage;
    return {
      value: value ?? null, unit: 'time', text: value === null ? 'sem medição' : formatMinutes(Math.round(value)),
      sub: kind === 'productive' && value !== null && data.usageWindow.productivePartial ? 'medido desde 14/12' : undefined,
      items: value ? () => days.map(d => ({ id: d.day, name: shortDay(d.day), detail: `online ${d.online === null ? 'sem medição' : formatMinutes(Math.round(d.online / 60))} · produtivo ${d.productive === null ? 'sem medição' : formatMinutes(Math.round(d.productive / 60))}` })) : undefined,
    };
  };
  const isItself = 'é a própria IA';
  const services = isServices();

  const intakeItems = (list: Intake[]) => () => list.map((r, i) => leadRow(r.lead_id, {
    id: `${r.lead_id}|${i}`, when: r.received_at,
    detail: `${r.off_hours ? 'pós-expediente' : 'no expediente'}${r.estimated ? ' · responsável aproximado' : ''}`,
  }));
  const intakeCell = (list: Intake[], total: number): Cell => {
    if (intake.failed) return { value: null, text: 'sem medição' };
    const p = share(list.length, total);
    return count(list, intakeItems(list), p === null ? undefined : `${p}% de ${int(total)} que chegaram`);
  };
  const offHoursRows = intakeRows.filter(r => r.off_hours);
  const inHoursRows = intakeRows.filter(r => !r.off_hours);
  const mineOf = (id: string, list: Intake[]) => list.filter(r => r.receiver_id === id);
  // quadro geral: todo mundo que recebeu, mesmo quem não está na comparação
  const receivers = [...new Set(intakeRows.map(r => r.receiver_id || ''))]
    .map(id => ({ id, inHours: mineOf(id, inHoursRows.map(r => ({ ...r, receiver_id: r.receiver_id || '' }))), off: mineOf(id, offHoursRows.map(r => ({ ...r, receiver_id: r.receiver_id || '' }))) }))
    .sort((a, b) => Number(!a.id) - Number(!b.id) || (b.inHours.length + b.off.length) - (a.inHours.length + a.off.length));
  const receiverName = (id: string) => (id ? entries.find(e => e.id === id)?.name || base.nameOf(id) : 'Sem responsável na entrada');
  const intakeList = (key: string): Intake[] => {
    const [, id, kind] = key.split('|');
    const list = kind === 'in' ? inHoursRows : kind === 'off' ? offHoursRows : intakeRows;
    return id === '*' ? list : list.filter(r => (r.receiver_id || '') === id);
  };

  const sections: { label: string; metrics: Metric[] }[] = [
    { label: 'Leads e atendimento', metrics: [
      { label: 'Leads atendidos', better: 'high', get: e => leadsCell(s(e).talked) },
      { label: 'Leads atendidos do período', better: 'high', get: e => leadsCell(s(e).talked.filter(id => inRange(compare.leadById(id)?.createdAt, current))) },
      { label: 'Recebidos na entrada', better: 'none', get: e => intakeCell(mineOf(e.id, intakeRows), intakeRows.length) },
      { label: 'Recebidos no expediente', better: 'none', get: e => intakeCell(mineOf(e.id, inHoursRows), inHoursRows.length) },
      { label: 'Recebidos pós-expediente', better: 'none', get: e => intakeCell(mineOf(e.id, offHoursRows), offHoursRows.length) },
      { label: 'Leads novos na carteira', better: 'high', get: e => leadsCell(s(e).newLeads, undefined, e.ai ? 'Criados no período e que estão com o avatar agora.' : 'Criados no período, com a pessoa como SDR ou Closer.') },
      { label: 'Mensagens enviadas', better: 'high', get: e => { const n = s(e).messages; const list = s(e).talked; return { value: n, text: int(n), items: n && list.length ? () => list.map(id => leadRow(id)) : undefined, note: `${int(n)} mensagens nestas conversas.` }; } },
      { label: 'Mensagens por lead atendido', better: 'none', get: e => { const list = s(e).talked; if (!list.length) return none; const v = Math.round((s(e).messages / list.length) * 10) / 10; return { value: v, text: v.toLocaleString('pt-BR'), items: v ? () => list.map(id => leadRow(id)) : undefined }; } },
      { label: '1ª resposta', better: 'low', get: e => time(e.ai ? s(e).agent!.firstMinutes : s(e).person!.avgResponseMinutes, s(e).firstReply, !e.ai) },
      { label: 'Tempo de resposta', better: 'low', get: e => time(e.ai ? s(e).agent!.replyMinutes : s(e).person!.avgReplyMinutes, s(e).replies, !e.ai) },
      { label: 'Leads recuperados (voltaram a conversar)', better: 'high', get: e => leadsCell(s(e).recovered.map(r => r.leadId)) },
      { label: 'Recuperados que agendaram', better: 'high', get: e => leadsCell(s(e).recovered.filter(r => r.scheduled).map(r => r.leadId)) },
      { label: 'Recuperados que fecharam', better: 'high', get: e => leadsCell(s(e).recovered.filter(r => r.won).map(r => r.leadId)) },
      { label: 'Leads assumidos pelo avatar por demora', better: 'low', get: e => (e.ai ? locked(isItself) : leadsCell((compare.lostToAgent[e.id] || []).map(l => l.id))) },
      { label: 'Recebidos do avatar', better: 'none', get: e => (e.ai ? locked(isItself) : leadsCell(s(e).received.map(h => h.leadId), 'o avatar passou para a equipe')) },
      { label: 'Passados para a equipe', better: 'none', get: e => (e.ai ? leadsCell(s(e).passed.map(h => h.leadId), 'passado para a equipe') : locked('só avatar')) },
      { label: 'Tarefas concluídas', better: 'high', get: e => count(s(e).tasksDone, taskRows(s(e).tasksDone)) },
      { label: 'Tarefas atrasadas (hoje)', better: 'low', get: e => count(s(e).tasksLate, taskRows(s(e).tasksLate)) },
    ] },
    { label: 'Ligações', metrics: [
      { label: 'Ligações no total', better: 'high', get: e => count(s(e).calls, callRows(s(e).calls)) },
      { label: 'Ligações feitas', better: 'high', get: e => { const l = s(e).calls.filter(c => c.direction === 'out'); return count(l, callRows(l)); } },
      { label: 'Ligações recebidas', better: 'high', get: e => { const l = s(e).calls.filter(c => c.direction === 'in'); return count(l, callRows(l)); } },
      { label: 'Ligações atendidas', better: 'high', get: e => count(s(e).answered, callRows(s(e).answered)) },
      { label: 'Sem conversa', better: 'low', get: e => { const l = s(e).calls.filter(c => c.status !== 'ended'); return count(l, callRows(l)); } },
      { label: 'Taxa de atendimento', better: 'high', get: e => rate(s(e).answered.length, s(e).calls.length, callRows(s(e).calls)) },
      { label: 'Tempo total em ligação', better: 'high', get: e => clock(s(e).callSeconds, s(e).answered) },
      { label: 'Tempo médio de ligação', better: 'high', get: e => (s(e).answered.length ? clock(Math.round(s(e).callSeconds / s(e).answered.length), s(e).answered) : none) },
    ] },
    { label: 'Agendamentos', metrics: [
      { label: 'Agendamentos marcados', better: 'high', get: e => events(s(e).own) },
      { label: 'Visitas marcadas', better: 'high', get: e => events(s(e).own.filter(b => b.event.type === 'visit')) },
      ...(services ? [] : [{ label: 'Degustações marcadas', better: 'high' as const, get: (e: Entry) => events(s(e).own.filter(b => b.event.type === 'tasting')) }]),
      { label: 'Agendamentos com participação de IA', better: 'none', get: e => { if (e.ai) return locked(isItself); const list = s(e).all.filter(b => b.withAi); const p = share(list.length, s(e).all.length); return events(list, p === null ? undefined : `${p}% dos que participou`); } },
      { label: 'Agendamentos sem IA (só da pessoa)', better: 'high', get: e => (e.ai ? locked(isItself) : events(s(e).own.filter(b => !b.withAi))) },
      { label: 'Ajudou em agendamento de outros', better: 'high', get: e => events(s(e).helped) },
      { label: 'Participação em agendamentos (total)', better: 'high', get: e => { const p = share(s(e).all.length, compare.bookings.length); return events(s(e).all, p === null ? undefined : `${p}% de ${int(compare.bookings.length)} marcados`); } },
      { label: 'Compareceram', better: 'high', get: e => events(s(e).own.filter(b => b.event.done)) },
      { label: 'Não compareceram', better: 'low', get: e => events(s(e).own.filter(b => b.event.status === 'no_show')) },
      { label: 'Ainda sem resultado', better: 'none', get: e => events(s(e).own.filter(b => !b.event.done && b.event.status !== 'no_show')) },
      { label: 'Taxa de comparecimento', better: 'high', get: e => { const list = s(e).own.filter(b => b.event.done || b.event.status === 'no_show'); return rate(list.filter(b => b.event.done).length, list.length, eventRows(list)); } },
      { label: 'Faltas remarcadas', better: 'high', get: e => events(s(e).rebooked) },
      { label: 'Cancelados e remarcados', better: 'low', get: e => events(s(e).canceled) },
    ] },
    { label: 'Vendas', metrics: [
      { label: 'Orçamentos enviados', better: 'high', get: e => { const list = s(e).proposals; return count(list, () => list.map(p => ({ id: p.id, leadId: p.leadId || undefined, name: p.title || nameLead(p.leadId), detail: nameLead(p.leadId), when: p.createdAt, value: p.total }))); } },
      { label: 'Valor orçado', better: 'high', get: e => { const list = s(e).proposals; return money(list.reduce((a, p) => a + p.total, 0), () => list.map(p => ({ id: p.id, leadId: p.leadId || undefined, name: p.title || nameLead(p.leadId), when: p.createdAt, value: p.total }))); } },
      { label: 'Atendidos que compareceram (closer)', better: 'high', get: e => leadsCell(s(e).closerAttended) },
      { label: 'Desses, compraram', better: 'high', get: e => leadsCell(s(e).closerSold) },
      { label: 'Conversão de quem compareceu', better: 'high', get: e => rate(s(e).closerSold.length, s(e).closerAttended.length, () => s(e).closerAttended.map(id => leadRow(id, { detail: s(e).closerSold.includes(id) ? 'comprou' : 'não comprou' }))) },
      { label: 'Vendas como closer', better: 'high', get: e => salesCell(s(e).asCloser) },
      { label: 'Faturamento como closer', better: 'high', get: e => money(s(e).asCloser.reduce((a, x) => a + x.total, 0), () => s(e).asCloser.map(base.saleItem)) },
      { label: 'Ticket médio', better: 'high', get: e => { const list = s(e).asCloser; return list.length ? money(list.reduce((a, x) => a + x.total, 0) / list.length, () => list.map(base.saleItem)) : none; } },
      { label: 'Vendas como SDR', better: 'high', get: e => salesCell(s(e).asSdr) },
      { label: 'Vendas em leads que atendeu', better: 'high', get: e => salesCell(s(e).touched) },
      { label: 'Valor dessas vendas', better: 'high', get: e => money(s(e).touched.reduce((a, x) => a + x.total, 0), () => s(e).touched.map(base.saleItem)) },
      { label: 'Meta do período', better: 'high', get: e => { const p = s(e).person; if (e.ai) return locked('sem meta'); return p?.goalPct === null || p?.goalPct === undefined ? { value: null, text: 'sem meta' } : { unit: 'pct', value: p.goalPct, text: `${p.goalPct}%`, sub: p.goalDetail || undefined, items: () => (s(e).asCloser.length ? s(e).asCloser.map(base.saleItem) : eventRows(s(e).own)()) }; } },
    ] },
    { label: 'Presença', metrics: [
      { label: 'Tempo online', better: 'high', peopleOnly: true, get: e => presence(e, 'online') },
      { label: 'Tempo produtivo', better: 'high', peopleOnly: true, get: e => presence(e, 'productive') },
      { label: 'Média online por dia', better: 'high', peopleOnly: true, get: e => presence(e, 'daily') },
      { label: 'Aproveitamento (produtivo / online)', better: 'high', peopleOnly: true, get: e => {
        if (e.ai) return { value: 100, unit: 'pct', text: '100%', sub: '24h por dia', items: presence(e, 'online').items };
        // só dias que têm as duas medidas, senão o percentual sai menor do que é
        const days = s(e).usage.filter(d => d.online !== null && d.productive !== null);
        const online = days.reduce((a, d) => a + (d.online || 0), 0);
        if (!online) return none;
        const v = Math.min(100, Math.round((days.reduce((a, d) => a + (d.productive || 0), 0) / online) * 100));
        return { value: v, unit: 'pct', text: `${v}%`, items: presence(e, 'online').items };
      } },
    ] },
  ];

  const ready = chosen.length >= MIN;
  // nada aparece pela metade: zero de dado que ainda não chegou parece resultado
  const calculating = loading || data.loadingPresence || data.loadingResponses || intake.loading;
  const rows = ready && !calculating ? sections.map(sec => ({ label: sec.label, metrics: sec.metrics.map(m => ({ ...m, cells: chosen.map(m.get) })) })) : [];

  // detalhe de cada número: `linha|pessoa`
  const drill = (key: string): DrillResult | null => {
    if (key.startsWith('entrada|')) {
      const [, id, kind] = key.split('|');
      const list = intakeList(key);
      return { title: `${id === '*' ? 'Leads que chegaram' : receiverName(id)}${kind === 'in' ? ' · no expediente' : kind === 'off' ? ' · pós-expediente' : ''}`, items: intakeItems(list)() };
    }
    const [label, id] = key.split('|');
    const i = chosen.findIndex(e => e.id === id);
    const cell = rows.flatMap(r => r.metrics).find(m => m.label === label)?.cells[i];
    if (!cell?.items) return null;
    return { title: `${label}: ${chosen[i].name}`, items: cell.items(), note: cell.note, ai: chosen[i].ai, sumValue: cell.text.startsWith('R$') };
  };

  /** Diferença contra a média de quem está na tabela e tem o número. A média aparece escrita. */
  const difference = (cell: Cell, cells: Cell[], m: Metric, ai: boolean) => {
    // em presença o avatar (24h) não entra na conta das pessoas
    if (m.peopleOnly && ai) return null;
    const values = cells.filter((_, i) => !(m.peopleOnly && chosen[i].ai)).map(c => c.value).filter((v): v is number => v !== null);
    if (cell.value === null || values.length < 2) return null;
    const mean = values.reduce((a, b) => a + b, 0) / values.length;
    if (!mean) return null;
    const unit = cells.find(c => c.unit)?.unit;
    const shown = unit === 'money' ? formatBRL(mean) : unit === 'time' ? formatMinutes(Math.round(mean)) : unit === 'clock' ? formatClock(Math.round(mean))
      : unit === 'pct' ? `${Math.round(mean)}%` : (Math.round(mean * 10) / 10).toLocaleString('pt-BR');
    // porcentagem se compara em pontos; o resto, em porcentagem da média
    const delta = unit === 'pct' ? Math.round(cell.value - mean) : Math.round(((cell.value - mean) / mean) * 100);
    const { better } = m;
    const top = better === 'low' ? Math.min(...values) : Math.max(...values);
    const best = better !== 'none' && cell.value === top && values.some(v => v !== top);
    const color = delta === 0 || better === 'none' ? '#64748B' : (better === 'low' ? delta < 0 : delta > 0) ? '#10B981' : '#EF4444';
    const Icon = delta === 0 ? Minus : delta > 0 ? ArrowUp : ArrowDown;
    const size = unit === 'pct' ? `${Math.abs(delta)} ${Math.abs(delta) === 1 ? 'ponto' : 'pontos'}` : `${Math.abs(delta)}%`;
    return {
      best,
      node: (
        <span style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 1 }}>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 3, fontSize: '0.68rem', fontWeight: 800, color }}>
            <Icon size={12} />{delta === 0 ? 'na média' : `${size} ${delta > 0 ? 'acima' : 'abaixo'}`}
          </span>
          <span style={{ ...muted, fontSize: '0.62rem' }}>média {shown}</span>
        </span>
      ),
    };
  };

  const wins = chosen.map((_, i) => rows.reduce((total, r) => total + r.metrics.filter(m => difference(m.cells[i], m.cells, m, chosen[i].ai)?.best).length, 0));
  const measured = rows.reduce((total, r) => total + r.metrics.filter(m => m.better !== 'none').length, 0);

  const columns = `minmax(180px, 1.3fr) repeat(${chosen.length}, minmax(150px, 1fr))`;
  const line: React.CSSProperties = { display: 'grid', gridTemplateColumns: columns, borderTop: '1px solid var(--adm-border)' };
  const intakeLine: React.CSSProperties = { display: 'grid', gridTemplateColumns: 'minmax(170px, 1.6fr) 1fr 1fr 0.7fr 1.4fr', gap: 10, alignItems: 'center', padding: '7px 0', borderTop: '1px solid var(--adm-border)' };
  const cellBox = (ai: boolean): React.CSSProperties => ({ padding: '10px 12px', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 2, textAlign: 'center', background: ai ? `${BOT_COLOR}14` : 'transparent', borderLeft: `1px solid ${ai ? `${BOT_COLOR}40` : 'var(--adm-border)'}` });

  return (
    <DrillProvider drill={drill} onOpenLead={onOpenLead}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
        <Panel style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <span style={muted}>Escolha de {MIN} a {MAX} para comparar ({chosen.length} selecionados)</span>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
            {entries.map(e => {
              const on = ids.includes(e.id);
              const accent = e.ai ? BOT_COLOR : 'var(--adm-accent)';
              const blocked = !on && ids.length >= MAX;
              return (
                <button key={e.id} type="button" aria-pressed={on} disabled={blocked} onClick={() => toggle(e.id)} style={{
                  display: 'inline-flex', alignItems: 'center', gap: 8, padding: '5px 12px 5px 6px', borderRadius: 999, fontFamily: 'inherit', fontSize: '0.78rem', fontWeight: 800,
                  cursor: blocked ? 'not-allowed' : 'pointer', opacity: blocked ? 0.45 : 1, color: 'var(--adm-text-title)',
                  border: `1.5px solid ${on ? accent : e.ai ? `${BOT_COLOR}55` : 'var(--adm-border)'}`, background: e.ai ? `${BOT_COLOR}14` : on ? 'var(--adm-bg-input)' : 'transparent',
                }}>
                  <Avatar name={e.name} url={e.avatarUrl} size={24} />
                  {e.name}{e.ai && <AiTag />}
                  {on && <Check size={14} color={e.ai ? BOT_COLOR : 'var(--adm-accent)'} />}
                </button>
              );
            })}
          </div>
        </Panel>
        {!intake.loading && !intake.failed && (
          <Panel style={{ padding: '14px 16px', overflowX: 'auto' }}>
            <div style={{ minWidth: 460 }}>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 2, paddingBottom: 8 }}>
                <strong style={{ ...title, fontSize: '0.92rem' }}>Entrada de leads</strong>
                <span style={muted}>Para quem a distribuição mandou cada lead quando ele chegou. Lead assumido depois não muda de dono aqui.</span>
              </div>
              <div style={{ ...intakeLine, ...muted, fontWeight: 800 }}>
                <span>Quem recebeu</span><span>No expediente</span><span>Pós-expediente</span><span>Total</span><span>Parte do expediente</span>
              </div>
              {[{ id: '*', inHours: inHoursRows, off: offHoursRows }, ...receivers].map(r => {
                const all = r.id === '*';
                const value = (list: Intake[], kind: string) => <span style={{ ...title, fontWeight: 800 }}><DrillTarget k={list.length ? `entrada|${r.id}|${kind}` : undefined}>{int(list.length)}</DrillTarget></span>;
                const part = share(r.inHours.length, inHoursRows.length);
                return (
                  <div key={r.id || 'sem'} style={{ ...intakeLine, fontSize: '0.8rem', fontWeight: all ? 800 : 700, color: 'var(--adm-text-title)' }}>
                    <span style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
                      {all ? 'Chegaram' : <><Avatar name={receiverName(r.id)} url={entries.find(e => e.id === r.id)?.avatarUrl} size={22} />{receiverName(r.id)}{data.agents.some(a => a.id === r.id) && <AiTag />}</>}
                    </span>
                    {value(r.inHours, 'in')}{value(r.off, 'off')}{value([...r.inHours, ...r.off], 'all')}
                    <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      {!all && part !== null && <><span style={{ flex: 1, height: 6, borderRadius: 3, background: 'var(--adm-bg-input)', overflow: 'hidden' }}><span style={{ display: 'block', width: `${part}%`, height: '100%', background: data.agents.some(a => a.id === r.id) ? BOT_COLOR : 'var(--adm-accent)' }} /></span><span style={muted}>{part}%</span></>}
                    </span>
                  </div>
                );
              })}
              {intakeRows.some(r => r.estimated) && <span style={{ ...muted, display: 'block', paddingTop: 8 }}>{int(intakeRows.filter(r => r.estimated).length)} leads antigos tiveram o responsável alterado antes de existir este registro: para eles vale o responsável atual.</span>}
            </div>
          </Panel>
        )}
        {intake.failed && <Panel><EmptyHint>Não foi possível carregar a entrada de leads.</EmptyHint></Panel>}
        {!ready ? <Panel><EmptyHint>Selecione pelo menos {MIN} para comparar.</EmptyHint></Panel> : calculating ? <Panel><EmptyHint>Calculando os números...</EmptyHint></Panel> : (
          <Panel style={{ padding: 0, overflowX: isMobile ? 'auto' : 'visible' }}>
            <div style={{ minWidth: 180 + chosen.length * 150 }}>
              {/* fotos e nomes acompanham a rolagem */}
              <div style={{ display: 'grid', gridTemplateColumns: columns, position: 'sticky', top: 0, zIndex: 5, background: 'var(--adm-bg-card)', borderBottom: '1px solid var(--adm-border)', borderRadius: '14px 14px 0 0' }}>
                <span />
                {chosen.map((e, i) => (
                  <div key={e.id} style={{ ...cellBox(e.ai), padding: '10px 12px 8px', gap: 3, justifyContent: 'flex-start' }}>
                    <Avatar name={e.name} url={e.avatarUrl} size={48} ring={e.ai ? BOT_COLOR : undefined} />
                    <span style={{ ...title, fontSize: '0.92rem', fontWeight: 800 }}>{e.name}</span>
                    {e.ai ? <AiTag label="Avatar de IA" block /> : e.cargo && <span style={muted}>{e.cargo}</span>}
                    <span style={{ ...muted, fontWeight: 800 }}>lidera {wins[i]} de {measured}</span>
                  </div>
                ))}
              </div>
              {rows.map(section => (
                <React.Fragment key={section.label}>
                  <div style={line}>
                    <span style={{ ...title, padding: '14px 16px 8px', fontSize: '0.72rem', fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.05em' }}>{section.label}</span>
                    {chosen.map(e => <span key={e.id} style={cellBox(e.ai)} />)}
                  </div>
                  {section.metrics.map(m => (
                    <div key={m.label} style={line}>
                      <span style={{ padding: '10px 16px', fontSize: '0.78rem', fontWeight: 700, color: 'var(--adm-text-muted)', alignSelf: 'center', display: 'flex', alignItems: 'center', gap: 6 }}>{m.label}<FieldHelp text={HELP[m.label]} /></span>
                      {chosen.map((e, i) => {
                        const cell = m.cells[i];
                        const diff = difference(cell, m.cells, m, e.ai);
                        if (cell.locked) return <div key={e.id} style={cellBox(e.ai)}><span style={{ ...muted, display: 'inline-flex', alignItems: 'center', gap: 5 }}><Lock size={12} />{cell.text}</span></div>;
                        return (
                          <div key={e.id} style={cellBox(e.ai)}>
                            <span style={{ fontSize: diff?.best ? '1.15rem' : '1rem', fontWeight: 800, color: diff?.best ? (e.ai ? BOT_COLOR : '#10B981') : title.color, fontVariantNumeric: 'tabular-nums' }}>
                              <DrillTarget k={cell.items ? `${m.label}|${e.id}` : undefined}>{cell.text}</DrillTarget>
                            </span>
                            {cell.sub && <span style={{ ...muted, fontSize: '0.66rem' }}>{cell.sub}</span>}
                            {diff?.node}
                          </div>
                        );
                      })}
                    </div>
                  ))}
                </React.Fragment>
              ))}
            </div>
          </Panel>
        )}
        {data.presenceTruncated && <span style={{ ...muted, color: '#EF4444', fontWeight: 800 }}>O período tem registros demais: mensagens e leads atendidos estão incompletos. Escolha um período menor.</span>}
        <span style={muted}>
          Clique em um número para ver a lista. Acima e abaixo: contra a média de quem está na tabela, escrita abaixo de cada número (nas linhas de presença, só a média das pessoas). Tempo de resposta das pessoas considera das 8h às 20h.
          Mensagens e participação de pessoas contam só o que foi enviado pelo F5 (mensagem digitada direto no celular não identifica quem enviou).
        </span>
      </div>
    </DrillProvider>
  );
};
