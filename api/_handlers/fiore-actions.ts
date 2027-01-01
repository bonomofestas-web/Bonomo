import { randomUUID } from 'crypto';
import { db } from './mcp-scope.js';
import { activateLead } from './agent-queue.js';

/**
 * Fiore Construtor, ações do dia a dia (cadastrar lead, ativar avatar, agendar tarefa de avatar, trocar responsáveis).
 * Mesmo caminho das configurações: o Fiore só propõe; o F5 resolve QUEM será afetado, mostra o resumo e só executa
 * depois que a pessoa aprova com o código. Isolamento: tudo filtrado por master_id e pelas unidades da pessoa.
 */

export class ActionError extends Error {}
const fail = (m: string): never => { throw new ActionError(m); };

export interface ActionCtx { masterId: string; contactId: string; venueIds: string[] | null }

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_LEADS = 200;
const MAX_ACTIVATE = 50;
/** intervalo entre um envio e outro num pedido em massa: rajada de mensagens derruba o número no WhatsApp */
const STAGGER_MIN = 2;
const TZ = 'America/Sao_Paulo';

type When = { date?: string; time?: string; inMinutes?: number };
export type Action =
  | { kind: 'reassign'; items: { id: string; leadId: string | null }[]; toId: string; toName: string; label: string }
  | { kind: 'create_lead'; name: string; phone: string; funnelId: string; venueId: string | null; stage: string; agentId: string | null; instructions: string | null; when: When; label: string }
  | { kind: 'activate'; items: { leadId: string; agentId: string }[]; label: string }
  | { kind: 'task'; items: { leadId: string; agentId: string; venueId: string | null }[]; title: string; instructions: string; when: When; label: string }
  | { kind: 'update_leads'; leadIds: string[]; patch: Record<string, unknown>; label: string }
  | { kind: 'cancel_tasks'; taskIds: string[]; label: string };

const norm = (s: unknown) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').trim().toLowerCase();
const str = (v: unknown, max = 120) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max);

function match<T extends { id: string; name: string }>(list: T[], value: unknown, what: string): T {
  const v = norm(value);
  if (!v) fail(`Informe ${what}.`);
  const exact = list.filter(x => x.id === String(value) || norm(x.name) === v);
  const hits = exact.length ? exact : list.filter(x => norm(x.name).startsWith(v));
  if (hits.length === 1) return hits[0];
  if (hits.length > 1) fail(`Há mais de um(a) ${what} parecido(a) com "${value}": ${hits.map(h => h.name).join(', ')}. Qual?`);
  return fail(`${what} "${value}" não encontrado(a). Existem: ${list.map(x => x.name).join(', ') || 'nenhum'}.`);
}

const nowBr = () => {
  const [date, time] = new Intl.DateTimeFormat('sv-SE', { timeZone: TZ, dateStyle: 'short', timeStyle: 'short' }).format(new Date()).split(' ');
  return { date, time };
};
const brDay = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;
/** Horário de Brasília (UTC-3, sem horário de verão) somado de minutos. */
const addMinutes = (date: string, time: string, min: number) => {
  const d = new Date(Date.parse(`${date}T${time}:00Z`) + min * 60_000).toISOString();
  return { date: d.slice(0, 10), time: d.slice(11, 16) };
};

interface World {
  ctx: ActionCtx;
  funnels: { id: string; name: string; venue_id: string | null; stages: { id: string; name: string }[]; rules: any }[];
  venues: { id: string; name: string }[];
  people: { id: string; name: string }[];
  avatars: { id: string; name: string; funnels: string[] }[];
}

async function loadWorld(ctx: ActionCtx): Promise<World> {
  const m = ctx.masterId;
  const [f, v, c] = await Promise.all([
    db().from('commercial_funnels').select('id, name, venue_id, stages, agent_rules, is_hidden').eq('master_id', m),
    db().from('venues').select('id, name').eq('master_id', m),
    db().from('collaborators').select('id, name, is_agent, active, agent_funnel_ids, agent_config').or(`master_id.eq.${m},id.eq.${m}`),
  ]);
  if (f.error || v.error || c.error) fail('Não consegui ler a conta agora.');
  const active = (c.data || []).filter((x: any) => x.active !== false);
  const mine = (id: string | null) => !ctx.venueIds || (!!id && ctx.venueIds.includes(id));
  return {
    ctx,
    funnels: (f.data || []).filter((x: any) => !x.is_hidden && mine(x.venue_id)).map((x: any) => ({ id: x.id, name: x.name, venue_id: x.venue_id, stages: Array.isArray(x.stages) ? x.stages : [], rules: x.agent_rules || {} })),
    venues: (v.data || []).filter((x: any) => mine(x.id)) as any[],
    people: active.filter((x: any) => !x.is_agent).map((x: any) => ({ id: x.id, name: x.name })),
    avatars: active.filter((x: any) => x.is_agent && x.agent_config?.role !== 'summarizer').map((x: any) => ({ id: x.id, name: x.name, funnels: x.agent_funnel_ids || [] })),
  };
}

const LEAD_COLS = 'id, name, phone, code, funnel_id, venue_id, stage, sdr_id, closer_id, followup_opt_out_at';

/** Leads alvo: por referências (código, telefone, nome ou id) ou por filtro (funil, unidade, etapa, entrada recente). */
async function selectLeads(w: World, sel: any): Promise<any[]> {
  const base = () => {
    let q: any = db().from('leads').select(LEAD_COLS).eq('master_id', w.ctx.masterId).eq('is_archived', false);
    if (w.ctx.venueIds) q = q.in('venue_id', w.ctx.venueIds);
    return q;
  };
  const refs: string[] = (Array.isArray(sel?.refs) ? sel.refs : typeof sel === 'string' ? [sel] : []).map((r: unknown) => str(r)).filter(Boolean);
  if (refs.length) {
    if (refs.length > MAX_LEADS) fail(`No máximo ${MAX_LEADS} leads por pedido.`);
    const out: any[] = [];
    for (const ref of refs) {
      const digits = ref.replace(/\D/g, '');
      const q = UUID.test(ref) ? base().eq('id', ref)
        : /^lead-/i.test(ref) ? base().or(`code.ilike.${ref.replace(/[^\w-]/g, '')},commercial_code.ilike.${ref.replace(/[^\w-]/g, '')}`)
        : digits.length >= 8 && /^[\d\s()+-]+$/.test(ref) ? base().ilike('phone', `%${digits.slice(-8).split('').join('%')}`)
        : base().ilike('name', `%${ref.replace(/[%_]/g, '')}%`);
      const { data } = await q.limit(6);
      if (!data?.length) fail(`Não achei o lead "${ref}".`);
      if (data.length > 1) fail(`Há mais de um lead para "${ref}": ${data.map((l: any) => `${l.name} (${l.code})`).join(', ')}. Qual? Use o código.`);
      out.push(data[0]);
    }
    return out;
  }
  const funnel = sel?.funnel ? match(w.funnels, sel.funnel, 'funil') : null;
  const venue = sel?.unit ? match(w.venues, sel.unit, 'unidade') : null;
  const days = Number(sel?.created_last_days) || 0;
  if (!funnel && !venue && !days && !sel?.stage) fail('Diga quais leads: refs (nome, telefone ou código) ou um filtro (funnel, unit, stage, created_last_days).');
  let stageIds: string[] | null = null;
  if (sel?.stage) {
    stageIds = (funnel ? [funnel] : w.funnels).flatMap(f => f.stages.filter(s => norm(s.name) === norm(sel.stage)).map(s => s.id));
    if (!stageIds.length) fail(`Não existe etapa "${sel.stage}".`);
  }
  let q = base();
  if (funnel) q = q.eq('funnel_id', funnel.id);
  if (venue) q = q.eq('venue_id', venue.id);
  if (stageIds) q = q.in('stage', stageIds);
  if (days) q = q.gte('created_at', new Date(Date.now() - days * 86400_000).toISOString());
  if (!sel?.include_lost && !stageIds) q = q.neq('stage', 'lost');
  const { data, error } = await q.order('created_at', { ascending: false }).limit(MAX_LEADS + 1);
  if (error) fail('Não consegui buscar os leads.');
  if (!data?.length) fail('Nenhum lead encontrado com esse filtro.');
  if (data.length > MAX_LEADS) fail(`O filtro traz mais de ${MAX_LEADS} leads. Divida o pedido (por funil, unidade ou menos dias).`);
  return data;
}

const sample = (leads: any[]) => `${leads.slice(0, 5).map(l => l.name).join(', ')}${leads.length > 5 ? ` e mais ${leads.length - 5}` : ''}`;

/** Avatar de cada lead: o pedido (se atende o funil), o que já está no lead ou o primeiro do funil. */
async function avatarsFor(w: World, leads: any[], wanted: unknown) {
  const chosen = wanted ? match(w.avatars, wanted, 'avatar') : null;
  const current = new Map<string, string>();
  for (let i = 0; i < leads.length; i += 100) {
    const { data } = await db().from('agent_lead_state').select('lead_id, agent_id').eq('master_id', w.ctx.masterId).in('lead_id', leads.slice(i, i + 100).map(l => l.id));
    for (const s of data || []) current.set(s.lead_id, s.agent_id);
  }
  const ok: { lead: any; agent: World['avatars'][number] }[] = [];
  const skipped: string[] = [];
  for (const lead of leads) {
    const serves = w.avatars.filter(a => a.funnels.includes(lead.funnel_id));
    const agent = chosen ? serves.find(a => a.id === chosen.id) : serves.find(a => a.id === current.get(lead.id)) || serves[0];
    if (agent) ok.push({ lead, agent }); else skipped.push(lead.name);
  }
  if (!ok.length) fail(chosen ? `${chosen.name} não atende o funil desses leads.` : 'Nenhum avatar atende o funil desses leads.');
  return { ok, skipped };
}

const names = (list: { agent: { name: string } }[]) => [...new Set(list.map(x => x.agent.name))].join(', ');

function whenOf(op: any): When {
  if (op.in_minutes !== undefined) {
    const n = Math.round(Number(op.in_minutes));
    if (!(n >= 0 && n <= 43200)) fail('in_minutes deve estar entre 0 e 43200.');
    return { inMinutes: n };
  }
  if (op.date && !/^\d{4}-\d{2}-\d{2}$/.test(op.date)) fail('date deve ser AAAA-MM-DD.');
  if (op.time && !/^\d{2}:\d{2}$/.test(op.time)) fail('time deve ser HH:MM.');
  if (op.date && op.date < nowBr().date) fail('Essa data já passou.');
  return { date: op.date, time: op.time };
}
const whenText = (w: When) => w.inMinutes !== undefined ? (w.inMinutes ? `${w.inMinutes} min depois de você aprovar` : 'assim que você aprovar') : w.date || w.time ? `${w.date ? brDay(w.date) : 'hoje'}${w.time ? ` às ${w.time}` : ''}` : 'assim que você aprovar';

export async function planActions(ctx: ActionCtx, operations: any[]): Promise<{ actions: Action[]; summary: string }> {
  if (!operations.length) fail('Informe as ações em "actions".');
  if (operations.length > 10) fail('No máximo 10 ações por vez.');
  const w = await loadWorld(ctx);
  const actions: Action[] = [];
  for (const op of operations) {
    switch (op?.action) {
      case 'create_lead': {
        const name = str(op.name) || fail('Qual o nome da pessoa?');
        let phone = str(op.phone).replace(/\D/g, '');
        if (phone.length === 10 || phone.length === 11) phone = `55${phone}`;
        if (phone.length < 12 || phone.length > 15) fail('Telefone inválido: informe com DDD.');
        const funnel = match(w.funnels, op.funnel, 'funil');
        const venue = funnel.venue_id ? w.venues.find(v => v.id === funnel.venue_id) : op.unit ? match(w.venues, op.unit, 'unidade') : w.venues.length === 1 ? w.venues[0] : fail('Para qual unidade é o lead? Informe unit.');
        const { data: dup } = await db().from('leads').select('name, code').eq('master_id', ctx.masterId).eq('funnel_id', funnel.id).eq('is_archived', false).ilike('phone', `%${phone.slice(-8).split('').join('%')}`).limit(1);
        if (dup?.length) fail(`Esse telefone já é o lead ${dup[0].name} (${dup[0].code}) neste funil. Para ativar o avatar nele use activate_avatar.`);
        if (!funnel.stages.length) fail('Esse funil não tem etapas.');
        let agent: World['avatars'][number] | null = null;
        if (op.avatar || op.instructions) {
          const serves = w.avatars.filter(a => a.funnels.includes(funnel.id));
          agent = op.avatar ? match(serves, op.avatar, 'avatar deste funil') : serves[0] || fail('Nenhum avatar atende este funil.');
        }
        const instructions = op.instructions ? str(op.instructions, 2000) : null;
        const when = whenOf(op);
        actions.push({ kind: 'create_lead', name, phone, funnelId: funnel.id, venueId: venue?.id || null, stage: funnel.stages[0].id, agentId: agent?.id || null, instructions, when,
          label: `Cadastrar ${name} (${phone}) no funil ${funnel.name}, etapa ${funnel.stages[0].name}${agent ? `; ${agent.name} ${instructions ? `faz o que você pediu ${whenText(when)}: "${instructions}"` : 'assume o atendimento'}` : ''}.` });
        break;
      }
      case 'activate_avatar': {
        const leads = await selectLeads(w, op.leads);
        const { ok, skipped } = await avatarsFor(w, leads, op.avatar);
        if (ok.length > MAX_ACTIVATE) fail(`Ativar mais de ${MAX_ACTIVATE} de uma vez sobrecarrega a fila do avatar. Para falar com muitos use avatar_task.`);
        actions.push({ kind: 'activate', items: ok.map(x => ({ leadId: x.lead.id, agentId: x.agent.id })),
          label: `Ativar ${names(ok)} em ${ok.length} lead(s): ${sample(ok.map(x => x.lead))}. O avatar passa a conversar com eles.${skipped.length ? ` ${skipped.length} ficam de fora (funil sem avatar).` : ''}` });
        break;
      }
      case 'avatar_task': {
        const instructions = str(op.instructions, 2000) || fail('O que o avatar deve fazer? Informe instructions.');
        const found = await selectLeads(w, op.leads);
        const leads = found.filter(l => !l.followup_opt_out_at && l.phone);
        if (!leads.length) fail('Nenhum desses leads pode receber mensagem (sem telefone ou pediu para parar).');
        const { ok, skipped } = await avatarsFor(w, leads, op.avatar);
        const when = whenOf(op);
        const left = found.length - leads.length;
        actions.push({ kind: 'task', items: ok.map(x => ({ leadId: x.lead.id, agentId: x.agent.id, venueId: x.lead.venue_id })), title: str(op.title, 120) || instructions.slice(0, 80), instructions, when,
          label: `Tarefa para ${names(ok)} em ${ok.length} lead(s): ${sample(ok.map(x => x.lead))}.\nQuando: ${whenText(when)}${ok.length > 1 ? `, um a cada ${STAGGER_MIN} min (termina em cerca de ${ok.length * STAGGER_MIN < 60 ? `${ok.length * STAGGER_MIN} min` : `${Math.ceil(ok.length * STAGGER_MIN / 60)} h`})` : ''}; mensagens só saem no horário de envio do funil.\nO que fazer: "${instructions}"${skipped.length ? `\n${skipped.length} sem avatar no funil ficam de fora.` : ''}${left ? `\n${left} sem telefone ou que pediram para parar ficam de fora.` : ''}` });
        break;
      }
      case 'reassign_appointments': {
        const date = /^\d{4}-\d{2}-\d{2}$/.test(op.date) ? op.date as string : fail('date deve ser AAAA-MM-DD.');
        const to = match(w.people, op.to, 'pessoa');
        const from = op.from ? match(w.people, op.from, 'pessoa') : null;
        const venue = op.unit ? match(w.venues, op.unit, 'unidade') : null;
        const venueIds = venue ? [venue.id] : w.venues.map(v => v.id);
        let q: any = db().from('appointments').select('id, lead_id, lead_name, title, time, status, responsible_collaborator_id, responsible_name').in('venue_id', venueIds).eq('date', date);
        if (from) q = q.eq('responsible_collaborator_id', from.id);
        const { data, error } = await q.order('time').limit(MAX_LEADS);
        if (error) fail('Não consegui ler a agenda.');
        const list = (data || []).filter((a: any) => !/cancel/i.test(a.status || '') && a.responsible_collaborator_id !== to.id);
        if (!list.length) fail(`Não há agendamento para trocar em ${brDay(date)}.`);
        actions.push({ kind: 'reassign', items: list.map((a: any) => ({ id: a.id, leadId: a.lead_id })), toId: to.id, toName: to.name,
          label: `Passar ${list.length} agendamento(s) de ${brDay(date)}${venue ? ` (${venue.name})` : ''} para ${to.name}:\n${list.slice(0, 15).map((a: any) => `- ${String(a.time).slice(0, 5)} ${a.lead_name || a.title} (hoje com ${a.responsible_name || 'ninguém'})`).join('\n')}${list.length > 15 ? `\n- e mais ${list.length - 15}` : ''}` });
        break;
      }
      case 'update_leads': {
        const leads = await selectLeads(w, op.leads);
        const patch: Record<string, unknown> = {};
        const what: string[] = [];
        if (op.stage) {
          const funnelIds = [...new Set(leads.map(l => l.funnel_id))];
          if (funnelIds.length !== 1) fail('Para mudar de etapa, os leads precisam ser do mesmo funil.');
          const stage = match(w.funnels.find(f => f.id === funnelIds[0])?.stages || [], op.stage, 'etapa');
          if (stage.id === 'deal_closed') fail('Venda fechada passa pela aprovação do financeiro: não faço por aqui.');
          patch.stage = stage.id; what.push(`etapa ${stage.name}`);
        }
        if (op.sdr) { const p = match(w.people, op.sdr, 'pessoa'); patch.sdr_id = p.id; patch.sdr_name = p.name; patch.assigned_to = p.name; what.push(`SDR ${p.name}`); }
        if (op.closer) { const p = match(w.people, op.closer, 'pessoa'); patch.closer_id = p.id; patch.closer_name = p.name; what.push(`especialista ${p.name}`); }
        if (!what.length) fail('O que mudar? Informe stage, sdr ou closer.');
        actions.push({ kind: 'update_leads', leadIds: leads.map(l => l.id), patch, label: `Mudar ${what.join(', ')} em ${leads.length} lead(s): ${sample(leads)}.` });
        break;
      }
      case 'cancel_avatar_tasks': {
        const leads = await selectLeads(w, op.leads);
        const ids: string[] = [];
        for (let i = 0; i < leads.length; i += 100) {
          const { data } = await db().from('admin_tasks').select('id').eq('master_id', ctx.masterId).eq('agent_wake', true).is('agent_notified_at', null).in('status', ['todo', 'in_progress']).in('lead_id', leads.slice(i, i + 100).map(l => l.id));
          ids.push(...(data || []).map((t: any) => t.id));
        }
        if (!ids.length) fail('Não há tarefa de avatar pendente nesses leads.');
        actions.push({ kind: 'cancel_tasks', taskIds: ids, label: `Cancelar ${ids.length} tarefa(s) de avatar pendente(s) em ${leads.length} lead(s): ${sample(leads)}.` });
        break;
      }
      default:
        fail(`Ação desconhecida: ${op?.action}. Use create_lead, activate_avatar, avatar_task, reassign_appointments, update_leads ou cancel_avatar_tasks.`);
    }
  }
  return { actions, summary: actions.map(a => a.label).join('\n\n') };
}

/* ───────────── executar ───────────── */

interface Actor { masterId: string; collaboratorId: string; name: string }

async function activate(a: Actor, leadId: string, agentId: string) {
  const { error } = await db().from('agent_lead_state').upsert({
    lead_id: leadId, master_id: a.masterId, agent_id: agentId, owner: 'bot', state: 'waiting', reason: 'liberado',
    task_id: null, cause_activity_id: null, taken_by: null, queued_at: null, takeover_due_at: null, since: new Date().toISOString(), updated_at: new Date().toISOString(),
  }, { onConflict: 'lead_id' });
  if (error) throw new Error(error.message);
  await activateLead({ masterId: a.masterId, leadId, by: { id: a.collaboratorId, name: a.name } });
}

/** Tarefas delegadas ao avatar (roda no horário mesmo com o lead com a equipe), espaçadas e dentro das 9h às 21h. */
async function createTasks(a: Actor, items: { leadId: string; agentId: string; venueId: string | null }[], title: string, instructions: string, when: When) {
  const now = nowBr();
  let at = when.inMinutes !== undefined ? addMinutes(now.date, now.time, when.inMinutes) : { date: when.date || now.date, time: when.time || now.time };
  const rows = items.map((it, i) => {
    if (i) at = addMinutes(at.date, at.time, STAGGER_MIN);
    if (at.time >= '21:00') at = { date: addMinutes(at.date, '12:00', 1440).date, time: '09:00' };
    else if (at.time < '09:00' && items.length > 1) at = { date: at.date, time: '09:00' };
    return {
      id: randomUUID(), master_id: a.masterId, lead_id: it.leadId, venue_id: it.venueId, title, description: instructions,
      due_date: at.date, due_time: at.time, status: 'todo', priority: 'normal', type: 'general',
      created_by_id: a.collaboratorId, created_by_name: a.name, assigned_to_ids: [it.agentId], delegated_by: a.collaboratorId,
      agent_wake: true, cancel_on: ['opt_out'], custom_properties: { masterId: a.masterId, createdVia: 'fiore' },
    };
  });
  for (let i = 0; i < rows.length; i += 50) {
    const { error } = await db().from('admin_tasks').insert(rows.slice(i, i + 50));
    if (error) throw new Error(error.message);
  }
}

async function applyOne(a: Actor, x: Action): Promise<string> {
  const m = a.masterId;
  if (x.kind === 'create_lead') {
    const id = randomUUID();
    const { error } = await db().from('leads').insert({
      id, master_id: m, venue_id: x.venueId, funnel_id: x.funnelId, name: x.name, phone: x.phone, stage: x.stage,
      source_name: 'outro', sub_source: 'Fiore', created_by: a.collaboratorId, created_by_name: a.name, commercial_code: `LEAD-${randomUUID().replace(/-/g, '').slice(0, 8).toUpperCase()}`,
    });
    if (error) throw new Error(error.message);
    if (x.agentId && x.instructions) await createTasks(a, [{ leadId: id, agentId: x.agentId, venueId: x.venueId }], x.instructions.slice(0, 80), x.instructions, x.when);
    else if (x.agentId) await activate(a, id, x.agentId);
    return `${x.name} cadastrado(a)`;
  }
  if (x.kind === 'activate') {
    let n = 0;
    for (const it of x.items) { try { await activate(a, it.leadId, it.agentId); n++; } catch (e) { console.error('[fiore] ativar', it.leadId, (e as Error).message); } }
    if (!n) throw new Error('não consegui ativar o avatar');
    return `avatar ativado em ${n} de ${x.items.length} lead(s)`;
  }
  if (x.kind === 'task') { await createTasks(a, x.items, x.title, x.instructions, x.when); return `${x.items.length} tarefa(s) agendada(s) para o avatar`; }
  if (x.kind === 'reassign') {
    const ids = x.items.map(i => i.id);
    const { data: before } = await db().from('appointments').select('id, lead_id, responsible_collaborator_id').in('id', ids);
    const { data: p } = await db().from('collaborators').select('phone, role').eq('id', x.toId).maybeSingle();
    const { error } = await db().from('appointments').update({ responsible_collaborator_id: x.toId, responsible_name: x.toName, responsible_phone: (p as any)?.phone || null, responsible_role: (p as any)?.role || null }).in('id', ids);
    if (error) throw new Error(error.message);
    // o especialista do lead acompanha, quando era o mesmo do agendamento (ou não havia)
    for (const old of before || []) {
      if (!old.lead_id) continue;
      let q: any = db().from('leads').update({ closer_id: x.toId, closer_name: x.toName }).eq('id', old.lead_id).eq('master_id', m);
      q = old.responsible_collaborator_id ? q.or(`closer_id.is.null,closer_id.eq.${old.responsible_collaborator_id}`) : q.is('closer_id', null);
      await q;
    }
    return `${ids.length} agendamento(s) com ${x.toName}`;
  }
  if (x.kind === 'update_leads') {
    const { error } = await db().from('leads').update(x.patch).in('id', x.leadIds).eq('master_id', m);
    if (error) throw new Error(error.message);
    return `${x.leadIds.length} lead(s) atualizado(s)`;
  }
  const { error } = await db().from('admin_tasks').update({ status: 'cancelled', agent_wake: false, mandatory_feedback: `Cancelada pelo Fiore a pedido de ${a.name}.` }).in('id', x.taskIds).eq('master_id', m);
  if (error) throw new Error(error.message);
  return `${x.taskIds.length} tarefa(s) cancelada(s)`;
}

export async function applyActions(masterId: string, contactId: string, actions: Action[]): Promise<string> {
  const { data: contact } = await db().from('fiore_contacts').select('name, collaborator_id').eq('id', contactId).eq('master_id', masterId).maybeSingle();
  const actor: Actor = { masterId, collaboratorId: (contact as any)?.collaborator_id || masterId, name: (contact as any)?.name || 'Fiore' };
  const done: string[] = [];
  for (const x of actions) {
    try { done.push(await applyOne(actor, x)); }
    catch (e) { fail(`${(e as Error).message}${done.length ? ` (já feito antes do erro: ${done.join(', ')})` : ''}`); }
  }
  return done.join(', ');
}
