/**
 * Motor das campanhas de follow-up: contexto do funil, público, rascunho, início, liberação dos passos no ritmo
 * certo e ações finais. Quem ESCREVE a mensagem é o agente externo; o F5 decide quem, quando e por qual número.
 * Tudo escopado por master_id. Não importa agent-queue (é a fila que chama o motor).
 */
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { randomUUID } from 'crypto';
import {
  mergeConfig, missingToStart, nextInWindow, pacingDelayMs, phoneKey, pickNumber, spDay, stepAt, waitMs,
  type CampaignConfig,
} from './followup-rules.js';

const SUPABASE_URL = process.env.VITE_SUPABASE_URL || '';
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
const MAX_ATTEMPTS = 3;
const RETRY_MS = 10 * 60_000;
const DISPATCH_PER_RUN = 20;

let client: SupabaseClient | null = null;
const db = (): SupabaseClient => {
  if (!client) client = createClient(SUPABASE_URL, SERVICE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
  return client;
};

export class CampaignError extends Error {}

export interface Campaign {
  id: string; master_id: string; funnel_id: string; agent_id: string; name: string;
  status: 'draft' | 'running' | 'paused' | 'finished' | 'canceled'; pause_reason: string | null; config: CampaignConfig;
}

const nowIso = () => new Date().toISOString();

export async function loadCampaign(masterId: string, id: string): Promise<Campaign> {
  const { data } = await db().from('followup_campaigns')
    .select('id, master_id, funnel_id, agent_id, name, status, pause_reason, config')
    .eq('id', id).eq('master_id', masterId).maybeSingle();
  if (!data) throw new CampaignError('Campanha não encontrada.');
  return { ...(data as any), config: mergeConfig((data as any).config, {}) };
}

/* ───────────────────────────── Funil e números ───────────────────────────── */

const tokenOf = (s: any) => String(s?.whatsapp_instance_id || s?.configuration?.instanceToken || s?.configuration?.token || s?.configuration?.instanceKey || '').trim();

export interface CampaignNumber { id: string; name: string; phone: string | null; connected: boolean }

async function loadFunnel(masterId: string, funnelId: string) {
  const { data } = await db().from('commercial_funnels').select('id, name, venue_id, stages, duplicate_rule_config')
    .eq('id', funnelId).eq('master_id', masterId).maybeSingle();
  if (!data) throw new CampaignError('Funil não encontrado nesta conta.');
  return data as any;
}

/** Números que podem enviar por este funil (um número pertence a um funil só). */
export async function funnelNumbers(masterId: string, funnelId: string, agentId: string): Promise<CampaignNumber[]> {
  const funnel = await loadFunnel(masterId, funnelId);
  const { data: venues } = await db().from('venues').select('id').eq('master_id', masterId);
  const venueIds = (venues || []).map((v: any) => String(v.id));
  if (!venueIds.length) return [];
  const { data: srcs } = await db().from('sources').select('id, name, funnel_id, whatsapp_instance_id, configuration, status')
    .eq('type', 'whatsapp_api').in('venue_id', venueIds);
  const disabled: string[] = funnel.duplicate_rule_config?._sendDisabledSourceIds || [];
  let own = (srcs || []).filter((s: any) => s.funnel_id === funnelId);
  if (!own.length) {
    const { data: mine } = await db().from('funnel_attendant_numbers').select('source_id')
      .eq('master_id', masterId).eq('funnel_id', funnelId).eq('collaborator_id', agentId);
    const ids = (mine || []).map((x: any) => x.source_id);
    own = (srcs || []).filter((s: any) => ids.includes(s.id));
  }
  return own
    .filter((s: any) => s.status !== 'inactive' && tokenOf(s) && !disabled.includes(s.id)
      && s.configuration?.role !== 'financeiro' && s.configuration?.role !== 'calls' && !String(s.name || '').startsWith('Financeiro • '))
    .map((s: any) => ({
      id: s.id as string, name: String(s.name || 'WhatsApp'),
      phone: s.configuration?.connectedPhone || null,
      connected: s.configuration?.isConnected !== false && !/disconnected|close|hibernated/i.test(String(s.configuration?.connectionStatus || '')),
    }));
}

export async function campaignContext(campaign: Campaign) {
  const funnel = await loadFunnel(campaign.master_id, campaign.funnel_id);
  const numbers = await funnelNumbers(campaign.master_id, campaign.funnel_id, campaign.agent_id);
  const { data: leads } = await db().from('leads').select('stage, tags, temperature, event_type')
    .eq('master_id', campaign.master_id).eq('funnel_id', campaign.funnel_id).or('is_archived.is.null,is_archived.eq.false').limit(5000);
  const count = (values: (string | null | undefined)[]) => {
    const map = new Map<string, number>();
    for (const v of values) if (v) map.set(v, (map.get(v) || 0) + 1);
    return Array.from(map, ([value, total]) => ({ value, total })).sort((a, b) => b.total - a.total).slice(0, 60);
  };
  const stages = (Array.isArray(funnel.stages) ? funnel.stages : []).filter((s: any) => s?.id)
    .map((s: any) => ({ id: String(s.id), name: String(s.name || s.id), total: (leads || []).filter((l: any) => l.stage === s.id).length }));
  return {
    funnel: { id: funnel.id as string, name: String(funnel.name) },
    stages,
    tags: count((leads || []).flatMap((l: any) => l.tags || [])),
    temperatures: count((leads || []).map((l: any) => l.temperature)),
    event_types: count((leads || []).map((l: any) => l.event_type)),
    numbers,
  };
}

/* ───────────────────────────── Público ───────────────────────────── */

export interface AudienceLead { id: string; code: string | null; name: string; phone: string; stage: string; last_message_at: string | null }

export const SKIP_LABELS: Record<string, string> = {
  sem_conversa: 'Sem telefone válido para WhatsApp', recente: 'Interagiu há pouco tempo', ganho: 'Já ganho', perdido: 'Perdido',
  opt_out: 'Pediu para não ser contatado', agendado: 'Com visita ou degustação marcada', em_campanha: 'Já está em outra campanha',
  repetido: 'Telefone repetido', removido: 'Retirado por você',
};

export async function audience(campaign: Campaign, config: CampaignConfig = campaign.config) {
  const { master_id: masterId, funnel_id: funnelId } = campaign;
  const f = config.filters;
  const rows: any[] = [];
  for (let from = 0; from < 5000; from += 1000) {
    let q = db().from('leads')
      .select('id, code, name, phone, stage, tags, temperature, event_type, event_date, last_message_at, followup_opt_out_at')
      .eq('master_id', masterId).eq('funnel_id', funnelId).or('is_archived.is.null,is_archived.eq.false');
    if (config.leadIds.length) q = q.in('id', config.leadIds.slice(0, 500));
    const { data, error } = await q.order('last_message_at', { ascending: false, nullsFirst: false }).order('id').range(from, from + 999);
    if (error) throw new CampaignError('Falha ao montar o público.');
    rows.push(...(data || []));
    if ((data || []).length < 1000) break;
  }

  const { data: active } = await db().from('followup_targets').select('lead_id, phone_key, campaign_id')
    .eq('master_id', masterId).in('status', ['waiting', 'queued']).limit(10000);
  const busyLead = new Set((active || []).filter((t: any) => t.campaign_id !== campaign.id).map((t: any) => t.lead_id));
  const busyPhone = new Set((active || []).filter((t: any) => t.campaign_id !== campaign.id).map((t: any) => t.phone_key));

  let scheduled = new Set<string>();
  if (f.excludeScheduled) {
    const { data: appts } = await db().from('appointments').select('lead_id, status')
      .gte('date', spDay(new Date())).not('lead_id', 'is', null).limit(5000);
    const here = new Set(rows.map(r => r.id));
    scheduled = new Set((appts || []).filter((a: any) => here.has(a.lead_id) && !/cancel|complet|realiz|no.?show/i.test(String(a.status || ''))).map((a: any) => a.lead_id));
  }

  const limitDate = Date.now() - f.inactiveDays * 86_400_000;
  const excluded = new Set(config.excludedLeadIds);
  const eligible: AudienceLead[] = [];
  const skipped: Record<string, number> = {};
  const seenPhone = new Set<string>();
  const skip = (k: string) => { skipped[k] = (skipped[k] || 0) + 1; };

  for (const l of rows) {
    // filtros escolhidos: quem não bate nem entra na conta dos "ficaram fora"
    if (f.stageIds.length && !f.stageIds.includes(l.stage)) continue;
    if (f.tags.length && !(l.tags || []).some((t: string) => f.tags.includes(t))) continue;
    if (f.temperatures.length && !f.temperatures.includes(l.temperature)) continue;
    if (f.eventTypes.length && !f.eventTypes.includes(l.event_type)) continue;
    if (f.eventFrom && !(l.event_date && String(l.event_date).slice(0, 10) >= f.eventFrom)) continue;
    if (f.eventTo && !(l.event_date && String(l.event_date).slice(0, 10) <= f.eventTo)) continue;

    const key = phoneKey(l.phone);
    if (l.stage === 'deal_closed') skip('ganho');
    else if (l.stage === 'lost' && !f.includeLost && !f.stageIds.includes('lost')) skip('perdido');
    else if (l.followup_opt_out_at) skip('opt_out');
    else if (!key || String(l.phone).includes('@g.us')) skip('sem_conversa');
    else if (l.last_message_at && new Date(l.last_message_at).getTime() > limitDate) skip('recente');
    else if (scheduled.has(l.id)) skip('agendado');
    else if (busyLead.has(l.id) || busyPhone.has(key)) skip('em_campanha');
    else if (excluded.has(l.id)) skip('removido');
    else if (seenPhone.has(key)) skip('repetido');
    else {
      seenPhone.add(key);
      eligible.push({ id: l.id, code: l.code, name: l.name || l.phone, phone: l.phone, stage: l.stage, last_message_at: l.last_message_at });
    }
  }
  return { eligible, skipped };
}

/* ───────────────────────────── Rascunho e ciclo de vida ───────────────────────────── */

/** Salva o rascunho (agente ou tela). Recusa número, etapa ou lead de fora do funil. */
export async function saveDraft(campaign: Campaign, patch: any, name?: string): Promise<CampaignConfig> {
  if (campaign.status !== 'draft' && campaign.status !== 'paused') throw new CampaignError('Só dá para alterar campanha em rascunho ou pausada.');
  const config = mergeConfig(campaign.config, patch);
  const ctx = await campaignContext(campaign);
  const stageIds = new Set(ctx.stages.map((s: any) => s.id));
  for (const id of [...config.filters.stageIds, config.onReply.stageId, config.onNoReply.stageId]) {
    if (id && !stageIds.has(id)) throw new CampaignError(`Etapa "${id}" não existe neste funil. Use os ids de get_campaign_context.`);
  }
  const numberIds = new Set(ctx.numbers.map(n => n.id));
  const bad = config.numbers.sourceIds.find(id => !numberIds.has(id));
  if (bad) throw new CampaignError('Número de WhatsApp que não pertence a este funil. Use os ids de get_campaign_context.');
  const leadIds = Array.from(new Set([...config.leadIds, ...config.excludedLeadIds]));
  for (let i = 0; i < leadIds.length; i += 200) {
    const slice = leadIds.slice(i, i + 200);
    const { data, error } = await db().from('leads').select('id').eq('master_id', campaign.master_id).eq('funnel_id', campaign.funnel_id).in('id', slice);
    if (error || (data || []).length !== slice.length) throw new CampaignError('Há lead que não é deste funil.');
  }
  const cleanName = String(name || '').trim().slice(0, 120);
  await db().from('followup_campaigns').update({ config, ...(cleanName ? { name: cleanName } : {}), updated_at: nowIso() })
    .eq('id', campaign.id).eq('master_id', campaign.master_id);
  campaign.config = config;
  return config;
}

export async function startCampaign(campaign: Campaign): Promise<{ total: number }> {
  if (campaign.status !== 'draft') throw new CampaignError('Esta campanha já foi iniciada.');
  const config = campaign.config;
  const missing = missingToStart(config);
  if (missing.length) throw new CampaignError(`Falta definir: ${missing.join(', ')}.`);
  const { data: hook } = await db().from('agent_webhooks').select('enabled')
    .eq('master_id', campaign.master_id).eq('collaborator_id', campaign.agent_id).maybeSingle();
  if (!hook?.enabled) throw new CampaignError('O agente precisa de um webhook ativo.');
  const { eligible } = await audience(campaign);
  if (!eligible.length) throw new CampaignError('Nenhum lead se encaixa no público escolhido.');

  const first = nextInWindow(new Date(Date.now() + waitMs(config.steps[0])), config.window).toISOString();
  const rows = eligible.map(l => ({ master_id: campaign.master_id, campaign_id: campaign.id, lead_id: l.id, phone_key: phoneKey(l.phone), next_at: first }));
  let total = 0;
  for (let i = 0; i < rows.length; i += 200) {
    const slice = rows.slice(i, i + 200);
    const { error } = await db().from('followup_targets').insert(slice);
    if (!error) { total += slice.length; continue; }
    // outra campanha pegou algum deles no meio do caminho: entra um a um
    for (const row of slice) if (!(await db().from('followup_targets').insert(row)).error) total++;
  }
  await db().from('followup_campaigns').update({ status: 'running', pause_reason: null, started_at: nowIso(), updated_at: nowIso() })
    .eq('id', campaign.id).eq('master_id', campaign.master_id);
  return { total };
}

const dropQueued = (campaignId: string) =>
  db().from('followup_targets').select('id').eq('campaign_id', campaignId).eq('status', 'queued').then(async ({ data }) => {
    const ids = (data || []).map((t: any) => t.id);
    if (!ids.length) return;
    await db().from('agent_queue').delete().in('target_id', ids).eq('status', 'queued');
    await db().from('followup_targets').update({ status: 'waiting', next_at: nowIso(), updated_at: nowIso() }).in('id', ids);
  });

export async function setCampaignStatus(campaign: Campaign, action: 'pause' | 'resume' | 'cancel', reason?: string) {
  const to = action === 'pause' ? 'paused' : action === 'resume' ? 'running' : 'canceled';
  const from = action === 'pause' ? ['running'] : action === 'resume' ? ['paused'] : ['draft', 'running', 'paused'];
  if (!from.includes(campaign.status)) throw new CampaignError('A campanha não está em situação que permita essa ação.');
  await db().from('followup_campaigns').update({ status: to, pause_reason: reason || null, updated_at: nowIso(), ...(to === 'canceled' ? { finished_at: nowIso() } : {}) })
    .eq('id', campaign.id).eq('master_id', campaign.master_id);
  if (action !== 'resume') await dropQueued(campaign.id);
  if (action === 'cancel') {
    await db().from('followup_targets').update({ status: 'exited', reason: 'encerrada', next_at: null, updated_at: nowIso() })
      .eq('campaign_id', campaign.id).in('status', ['waiting', 'queued']);
  }
}

/* ───────────────────────────── Liberação dos passos ───────────────────────────── */

const exit = (id: string, reason: string) =>
  db().from('followup_targets').update({ status: 'exited', reason, next_at: null, updated_at: nowIso() }).eq('id', id);
const postpone = (id: string, at: Date) =>
  db().from('followup_targets').update({ next_at: at.toISOString(), updated_at: nowIso() }).eq('id', id);

async function conversationNumber(leadId: string, fallback: string | null): Promise<{ has: boolean; sourceId: string | null }> {
  const { data } = await db().from('lead_activities').select('metadata').eq('lead_id', leadId).eq('type', 'contact')
    .order('timestamp', { ascending: false }).limit(20);
  const hit = (data || []).find((a: any) => a.metadata?.senderSourceId || a.metadata?.instanceId);
  return { has: (data || []).length > 0, sourceId: (hit as any)?.metadata?.senderSourceId || (hit as any)?.metadata?.instanceId || fallback };
}

/** Passos vencidos → fila do agente. No máximo 1 envio por número a cada rodada. Devolve quem precisa ser chamado. */
export async function dispatchDue(onlyCampaignId?: string, ignoreClock = false): Promise<Map<string, string>> {
  const agents = new Map<string, string>(); // agentId → masterId
  let q = db().from('followup_campaigns').select('id, master_id, funnel_id, agent_id, name, status, pause_reason, config').eq('status', 'running').limit(100);
  if (onlyCampaignId) q = q.eq('id', onlyCampaignId);
  const { data: campaigns } = await q;
  let released = 0;

  for (const raw of campaigns || []) {
    const campaign: Campaign = { ...(raw as any), config: mergeConfig((raw as any).config, {}) };
    const config = campaign.config;
    const clock = ignoreClock && config.simulate; // "Processar agora" só existe em simulação
    const now = new Date();
    let due = db().from('followup_targets').select('id, lead_id, steps_sent, source_id, status')
      .eq('campaign_id', campaign.id).eq('status', 'waiting').order('next_at', { ascending: true }).limit(DISPATCH_PER_RUN);
    if (!clock) due = due.lte('next_at', now.toISOString());
    const { data: targets } = await due;
    if (!targets?.length) { await finishIfDone(campaign); continue; }

    const { data: agent } = await db().from('collaborators').select('active, agent_funnel_ids')
      .eq('id', campaign.agent_id).eq('master_id', campaign.master_id).eq('is_agent', true).maybeSingle();
    const { data: hook } = await db().from('agent_webhooks').select('enabled').eq('collaborator_id', campaign.agent_id).eq('master_id', campaign.master_id).maybeSingle();
    if (!agent || agent.active === false || !(agent.agent_funnel_ids || []).includes(campaign.funnel_id) || !hook?.enabled) {
      await setCampaignStatus(campaign, 'pause', 'O agente está indisponível ou sem webhook ativo.');
      continue;
    }
    const numbers = await funnelNumbers(campaign.master_id, campaign.funnel_id, campaign.agent_id);
    const usable = numbers.filter(n => config.numbers.sourceIds.includes(n.id) && (n.connected || config.simulate)).map(n => n.id);
    if (!usable.length) {
      await setCampaignStatus(campaign, 'pause', 'Nenhum número escolhido está conectado.');
      continue;
    }
    const { data: pace } = await db().from('followup_number_pace').select('source_id, next_allowed_at, day, sent_today')
      .eq('master_id', campaign.master_id).in('source_id', usable);
    const today = spDay(now);
    const freeAt: Record<string, number> = {};
    const sentToday: Record<string, number> = {};
    for (const p of pace || []) {
      freeAt[p.source_id] = clock ? 0 : new Date(p.next_allowed_at).getTime();
      sentToday[p.source_id] = p.day === today ? p.sent_today : 0;
    }

    for (const t of targets) {
      if (released >= DISPATCH_PER_RUN) break;
      if (!clock) {
        const open = nextInWindow(now, config.window);
        if (open.getTime() > now.getTime()) { await postpone(t.id, open); continue; }
      }
      const step = stepAt(config, t.steps_sent);
      if (!step) { await finishTarget(campaign, t.id, t.lead_id); continue; }

      const { data: lead } = await db().from('leads').select('id, funnel_id, stage, is_archived, source_id, followup_opt_out_at')
        .eq('id', t.lead_id).eq('master_id', campaign.master_id).maybeSingle();
      if (!lead || lead.is_archived) { await exit(t.id, 'arquivado'); continue; }
      if (lead.funnel_id !== campaign.funnel_id) { await exit(t.id, 'mudou_de_funil'); continue; }
      if (lead.stage === 'deal_closed') { await exit(t.id, 'ganho'); continue; }
      if (lead.followup_opt_out_at) { await exit(t.id, 'opt_out'); continue; }
      const convo = await conversationNumber(lead.id, lead.source_id || null);

      const sourceId = pickNumber({
        usable, fixed: t.source_id, conversation: convo.sourceId, keepConversation: config.numbers.keepConversation,
        freeAt, sentToday, dailyCap: config.numbers.dailyCap, now: now.getTime(),
      });
      if (!sourceId) continue; // número ocupado ou no teto: fica para a próxima rodada

      if (!config.simulate) {
        // o agente da campanha assume (mesmo de quem esperava humano ou de outro agente); guarda o anterior
        if (t.steps_sent === 0) {
          const { data: before } = await db().from('agent_lead_state').select('agent_id, owner, state, reason, task_id, taken_by')
            .eq('lead_id', lead.id).eq('master_id', campaign.master_id).maybeSingle();
          await db().from('followup_targets').update({ previous_state: before || { none: true } }).eq('id', t.id);
        }
        const { data: ok } = await db().rpc('f5_followup_take', { p_lead: lead.id, p_agent: campaign.agent_id });
        if (!ok) { await exit(t.id, 'agente_sem_acesso'); continue; }
      }
      const { data: mine } = await db().from('followup_targets').update({ status: 'queued', source_id: sourceId, updated_at: nowIso() })
        .eq('id', t.id).eq('status', 'waiting').select('id');
      if (!mine?.length) continue;
      const { error } = await db().from('agent_queue').insert({
        master_id: campaign.master_id, agent_id: campaign.agent_id, lead_id: lead.id, kind: 'followup', target_id: t.id,
      });
      if (error) { // o cliente já está na fila (mensagem dele): o follow-up espera
        await restoreAttendance(campaign.master_id, t.id);
        await db().from('followup_targets').update({ status: 'waiting', next_at: new Date(Date.now() + RETRY_MS).toISOString() }).eq('id', t.id);
        continue;
      }
      freeAt[sourceId] = now.getTime() + pacingDelayMs(config);
      sentToday[sourceId] = (sentToday[sourceId] || 0) + 1;
      await db().from('followup_number_pace').upsert({
        master_id: campaign.master_id, source_id: sourceId, next_allowed_at: new Date(freeAt[sourceId]).toISOString(), day: today, sent_today: sentToday[sourceId],
      }, { onConflict: 'master_id,source_id' });
      agents.set(campaign.agent_id, campaign.master_id);
      released++;
    }
  }
  return agents;
}

async function finishIfDone(campaign: Campaign) {
  const { count } = await db().from('followup_targets').select('id', { count: 'exact', head: true })
    .eq('campaign_id', campaign.id).in('status', ['waiting', 'queued']);
  if (count === 0) {
    await db().from('followup_campaigns').update({ status: 'finished', finished_at: nowIso(), updated_at: nowIso() })
      .eq('id', campaign.id).eq('status', 'running');
  }
}

/* ───────────────────────────── Vez do agente ───────────────────────────── */

/** Dados do passo para o webhook `followup.requested`. null = não vale mais (campanha parada, alvo saiu). */
export async function followupPayload(masterId: string, targetId: string) {
  const { data: t } = await db().from('followup_targets').select('id, campaign_id, lead_id, status, steps_sent, source_id, last_text, last_sent_at, previous_state')
    .eq('id', targetId).eq('master_id', masterId).maybeSingle();
  if (!t || t.status !== 'queued') return null;
  const before = (t as any).previous_state;
  const previousAttendance = !before || before.none ? 'ninguem'
    : before.owner === 'human' ? (before.state === 'needs_human' ? 'aguardando_humano' : 'humano')
      : 'agente';
  const campaign = await loadCampaign(masterId, t.campaign_id);
  if (campaign.status !== 'running') return null;
  const step = stepAt(campaign.config, t.steps_sent);
  if (!step) return null;
  const { data: lead } = await db().from('leads').select('id, code, name, stage, event_type, event_date, temperature, tags')
    .eq('id', t.lead_id).eq('master_id', masterId).maybeSingle();
  if (!lead) return null;
  const funnel = await loadFunnel(masterId, campaign.funnel_id);
  const stageName = (Array.isArray(funnel.stages) ? funnel.stages : []).find((s: any) => s?.id === lead.stage)?.name || lead.stage;
  return {
    campaign: { id: campaign.id, name: campaign.name, objective: campaign.config.objective, simulation: campaign.config.simulate },
    step: { number: t.steps_sent + 1, total: campaign.config.repeatLast ? null : campaign.config.steps.length, guidance: step.guidance, previous_message: t.last_text || null, previous_sent_at: t.last_sent_at || null },
    funnel: { id: campaign.funnel_id, name: funnel.name },
    previous_attendance: previousAttendance,
    lead: { id: lead.id, code: lead.code, name: lead.name, stage: lead.stage, stage_name: stageName, event_type: lead.event_type, event_date: lead.event_date, temperature: lead.temperature, tags: lead.tags || [] },
    instructions: 'Leia a conversa com get_conversation antes de escrever; se não houver mensagens, é um primeiro contato: apresente-se. Envie UMA mensagem personalizada com send_whatsapp_text ou send_whatsapp_media. O F5 já passou o lead para você, mesmo que antes estivesse com uma pessoa ou outro agente (previous_attendance). Pelo histórico, decida se cabe a recuperação: se houver pendência que só uma pessoa resolve ou não fizer sentido contatar, chame finish_turn e o lead volta para quem atendia.',
  };
}

/** Envio em curso deste lead, se for de campanha: número obrigatório e se é simulação. */
export async function activeFollowup(masterId: string, agentId: string, leadId: string) {
  const { data: item } = await db().from('agent_queue').select('target_id')
    .eq('master_id', masterId).eq('agent_id', agentId).eq('lead_id', leadId).eq('kind', 'followup').eq('status', 'active').maybeSingle();
  if (!item?.target_id) return null;
  const { data: t } = await db().from('followup_targets').select('id, campaign_id, source_id, status').eq('id', item.target_id).eq('master_id', masterId).maybeSingle();
  if (!t || t.status !== 'queued') return null;
  const campaign = await loadCampaign(masterId, t.campaign_id);
  if (campaign.status !== 'running') return null;
  return { targetId: t.id as string, sourceId: t.source_id as string, simulate: campaign.config.simulate };
}

/** O agente enviou (ou simulou): avança o passo e agenda o próximo. */
export async function followupSent(masterId: string, targetId: string, sentText: string) {
  const { data: t } = await db().from('followup_targets').select('id, campaign_id, steps_sent, status').eq('id', targetId).eq('master_id', masterId).maybeSingle();
  if (!t || t.status !== 'queued') return;
  const campaign = await loadCampaign(masterId, t.campaign_id);
  const sent = t.steps_sent + 1;
  const next = stepAt(campaign.config, sent);
  const at = next
    ? nextInWindow(new Date(Date.now() + waitMs(next)), campaign.config.window)
    : new Date(Date.now() + campaign.config.onNoReply.waitHours * 3_600_000); // espera uma resposta antes de dar por encerrado
  await db().from('followup_targets').update({
    status: 'waiting', steps_sent: sent, next_at: at.toISOString(), attempts: 0, reason: null,
    last_sent_at: nowIso(), last_text: sentText.slice(0, 4000), updated_at: nowIso(),
  }).eq('id', t.id).eq('status', 'queued');
}

/** Nada foi enviado por esta campanha: o lead volta para quem atendia (pessoa, outro agente ou ninguém). */
export async function restoreAttendance(masterId: string, targetId: string) {
  const { data: t } = await db().from('followup_targets').select('lead_id, campaign_id, steps_sent, previous_state').eq('id', targetId).eq('master_id', masterId).maybeSingle();
  const before = t?.previous_state as any;
  if (!t || !before || t.steps_sent > 0) return;
  const campaign = await loadCampaign(masterId, t.campaign_id);
  // só desfaz se o lead ainda está como a campanha deixou (ninguém mexeu depois)
  const mine = { lead_id: t.lead_id, master_id: masterId, agent_id: campaign.agent_id, owner: 'bot' };
  if (before.none) await db().from('agent_lead_state').delete().match(mine);
  else await db().from('agent_lead_state').update({ ...before, queued_at: null, updated_at: nowIso() }).match(mine);
  await db().from('followup_targets').update({ previous_state: null }).eq('id', targetId);
}

/** A vez terminou sem envio: o agente preferiu não falar (skip) ou houve falha (tenta de novo depois). */
export async function followupNotSent(masterId: string, targetId: string, outcome: 'skip' | 'fail', error?: string) {
  const { data: t } = await db().from('followup_targets').select('id, campaign_id, attempts, status').eq('id', targetId).eq('master_id', masterId).maybeSingle();
  if (!t || t.status !== 'queued') return;
  await restoreAttendance(masterId, t.id);
  if (outcome === 'skip') { await exit(t.id, 'agente_nao_enviou'); return; }
  const attempts = t.attempts + 1;
  await db().from('followup_targets').update(attempts >= MAX_ATTEMPTS
    ? { status: 'failed', attempts, reason: error || 'sem_resposta_do_agente', next_at: null, updated_at: nowIso() }
    : { status: 'waiting', attempts, reason: error || null, next_at: new Date(Date.now() + RETRY_MS).toISOString(), updated_at: nowIso() },
  ).eq('id', t.id);
  if (attempts < MAX_ATTEMPTS) return;
  // muitas falhas seguidas: para tudo antes de queimar o público
  const { data: last } = await db().from('followup_targets').select('status').eq('campaign_id', t.campaign_id)
    .or('status.eq.failed,last_sent_at.not.is.null').order('updated_at', { ascending: false }).limit(5);
  if (last?.length === 5 && last.every((x: any) => x.status === 'failed')) {
    const campaign = await loadCampaign(masterId, t.campaign_id);
    if (campaign.status === 'running') await setCampaignStatus(campaign, 'pause', 'Cinco falhas seguidas do agente.');
  }
}

/* ───────────────────────────── Ações finais ───────────────────────────── */

async function leadActions(campaign: Campaign, leadId: string, stageId: string | null, tag: string | null) {
  if (!stageId && !tag) return;
  const { data: lead } = await db().from('leads').select('id, stage, tags').eq('id', leadId).eq('master_id', campaign.master_id).eq('funnel_id', campaign.funnel_id).maybeSingle();
  if (!lead) return;
  const patch: Record<string, unknown> = {};
  if (stageId && lead.stage !== stageId && lead.stage !== 'deal_closed') patch.stage = stageId;
  if (tag && !(lead.tags || []).includes(tag)) patch.tags = [...(lead.tags || []), tag];
  if (Object.keys(patch).length) await db().from('leads').update({ ...patch, updated_at: nowIso() }).eq('id', lead.id).eq('master_id', campaign.master_id);
}

async function managersOf(masterId: string): Promise<string[]> {
  const { data } = await db().from('collaborators').select('id').eq('master_id', masterId).eq('is_agent', false)
    .neq('active', false).in('role', ['diretor', 'admin', 'gerencia']).limit(20);
  return Array.from(new Set([masterId, ...(data || []).map((c: any) => c.id)]));
}

async function task(campaign: Campaign, leadId: string, title: string, description: string) {
  const { data: lead } = await db().from('leads').select('id, name, venue_id, sdr_id, closer_id').eq('id', leadId).eq('master_id', campaign.master_id).maybeSingle();
  if (!lead) return;
  const candidates = [lead.closer_id, lead.sdr_id].filter(Boolean) as string[];
  const { data: people } = candidates.length
    ? await db().from('collaborators').select('id').eq('master_id', campaign.master_id).eq('is_agent', false).neq('active', false).in('id', candidates)
    : { data: [] as any[] };
  const assignee = candidates.find(id => (people || []).some((p: any) => p.id === id)) || campaign.master_id;
  const taskId = randomUUID();
  const { error } = await db().from('admin_tasks').insert({
    id: taskId, master_id: campaign.master_id, lead_id: lead.id, venue_id: lead.venue_id,
    title: `${title}: ${lead.name || 'cliente'}`.slice(0, 200), description, due_date: spDay(new Date()),
    status: 'todo', priority: 'high', type: 'followup', created_by_id: campaign.agent_id, created_by_name: 'Campanha de follow-up',
    assigned_to_ids: [assignee], custom_properties: { masterId: campaign.master_id, createdVia: 'followup_campaign', campaignId: campaign.id },
  });
  if (error) { console.error('[followup] tarefa', error.message); return; }
  await db().from('notifications').upsert({
    master_id: campaign.master_id, venue_id: lead.venue_id, recipient_id: assignee, type: 'task', title: `Campanha ${campaign.name}`,
    body: `${title}: ${lead.name || 'cliente'}`, entity_type: 'task', entity_id: taskId, payload: { taskId, leadId: lead.id }, dedupe_key: `task:${taskId}`,
  }, { onConflict: 'recipient_id,dedupe_key', ignoreDuplicates: true });
}

/** Sequência completa sem resposta. */
async function finishTarget(campaign: Campaign, targetId: string, leadId: string) {
  const { data } = await db().from('followup_targets').update({ status: 'finished', next_at: null, updated_at: nowIso() })
    .eq('id', targetId).eq('status', 'waiting').select('id');
  if (!data?.length || campaign.config.simulate) return;
  const a = campaign.config.onNoReply;
  if (a.action === 'stage') await leadActions(campaign, leadId, a.stageId, null);
  if (a.action === 'tag') await leadActions(campaign, leadId, null, a.tag);
  if (a.action === 'task') await task(campaign, leadId, 'Sem resposta na campanha', `O cliente não respondeu à campanha "${campaign.name}".`);
}

/** Aplica o que foi configurado para quem respondeu (a sequência já parou no gatilho do banco). */
export async function handleReplies(): Promise<number> {
  const { data } = await db().from('followup_targets').select('id, master_id, campaign_id, lead_id').eq('action_pending', true).limit(50);
  for (const t of data || []) {
    const { data: mine } = await db().from('followup_targets').update({ action_pending: false, updated_at: nowIso() }).eq('id', t.id).eq('action_pending', true).select('id');
    if (!mine?.length) continue;
    try {
      const campaign = await loadCampaign(t.master_id, t.campaign_id);
      if (campaign.config.simulate) continue;
      const r = campaign.config.onReply;
      await leadActions(campaign, t.lead_id, r.stageId, r.tag);
      if (r.mode === 'human') {
        await task(campaign, t.lead_id, 'Cliente respondeu à campanha', `Continue a conversa: o cliente respondeu à campanha "${campaign.name}".`);
        await db().rpc('f5_agent_set_human', { p_lead: t.lead_id, p_reason: 'campanha_respondida' });
      } else {
        // agente continua; o responsável humano do lead é avisado
        const { data: lead } = await db().from('leads').select('name, venue_id, sdr_id, closer_id').eq('id', t.lead_id).eq('master_id', t.master_id).maybeSingle();
        const recipients = new Set<string>([lead?.closer_id || lead?.sdr_id].filter(Boolean) as string[]);
        if (r.notifyManagers) (await managersOf(t.master_id)).forEach(id => recipients.add(id));
        for (const recipient of recipients) await notify(campaign, recipient, lead, t);
        continue;
      }
      if (r.notifyManagers) {
        const { data: lead } = await db().from('leads').select('name, venue_id').eq('id', t.lead_id).eq('master_id', t.master_id).maybeSingle();
        for (const id of await managersOf(t.master_id)) await notify(campaign, id, lead, t);
      }
    } catch (e) {
      console.error('[followup] ação de resposta', e);
    }
  }
  return (data || []).length;
}

const notify = (campaign: Campaign, recipient: string, lead: any, t: { id: string; lead_id: string }) =>
  db().from('notifications').upsert({
    master_id: campaign.master_id, venue_id: lead?.venue_id || null, recipient_id: recipient, type: 'task', title: 'Resposta de campanha',
    body: `${lead?.name || 'Um cliente'} respondeu à campanha "${campaign.name}".`, entity_type: 'lead', entity_id: t.lead_id,
    payload: { leadId: t.lead_id }, dedupe_key: `followup:${t.id}`,
  }, { onConflict: 'recipient_id,dedupe_key', ignoreDuplicates: true });
