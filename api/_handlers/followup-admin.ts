/**
 * Campanhas pela tela (chamado por mcp-admin, que já exigiu Gerência/Diretoria/Master e definiu o masterId).
 * Quem só acompanha lê direto do banco (RLS por conta) e não passa por aqui.
 */
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { isUuid } from './mcp-scope.js';
import { attempt, loadHooks, record, clearWebhookCache } from './agent-webhook.js';
import { tick, pump } from './agent-queue.js';
import {
  audience, campaignContext, CampaignError, dispatchDue, loadCampaign, saveDraft, setCampaignStatus, SKIP_LABELS, startCampaign, type Campaign,
} from './followup-engine.js';
import { missingToStart } from './followup-rules.js';

const SUPABASE_URL = process.env.VITE_SUPABASE_URL || '';
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || '';

let client: SupabaseClient | null = null;
const db = (): SupabaseClient => {
  if (!client) client = createClient(SUPABASE_URL, SERVICE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
  return client;
};

type Caller = { id: string; name: string; masterId: string };

async function details(campaign: Campaign) {
  const [context, preview] = await Promise.all([campaignContext(campaign), campaign.status === 'draft' ? audience(campaign) : Promise.resolve(null)]);
  return {
    campaign: { id: campaign.id, name: campaign.name, status: campaign.status, pause_reason: campaign.pause_reason, config: campaign.config },
    context,
    missing: missingToStart(campaign.config),
    audience: preview && {
      total: preview.eligible.length,
      leads: preview.eligible.slice(0, 300),
      skipped: Object.entries(preview.skipped).map(([k, total]) => ({ key: k, label: SKIP_LABELS[k] || k, total })),
    },
  };
}

/** Mensagem da gestão para o agente. A resposta chega depois, pela ferramenta reply_chat. */
async function askAgent(caller: Caller, agentId: string, text: string) {
  const { data: agent } = await db().from('collaborators').select('id, name, agent_funnel_ids, agent_config')
    .eq('id', agentId).eq('master_id', caller.masterId).eq('is_agent', true).maybeSingle();
  if (!agent) throw new CampaignError('Agente não encontrado nesta conta.');
  if (agent.agent_config?.mode === 'internal') throw new CampaignError('Agente Via API está em desenvolvimento.');
  const { data: msg, error } = await db().from('agent_chat_messages')
    .insert({ master_id: caller.masterId, agent_id: agentId, author: 'user', author_id: caller.id, author_name: caller.name, text }).select('id').single();
  if (error || !msg) throw new CampaignError('Falha ao enviar a mensagem.');

  clearWebhookCache(caller.masterId);
  const hook = (await loadHooks(caller.masterId)).find(h => h.collaborator_id === agentId);
  let failure: string | null = !hook ? 'O agente está desativado ou sem webhook. Configure em Configurações, na área de Agentes.'
    : !hook.enabled ? 'O webhook do agente está pausado. Reative em Configurações, na área de Agentes.' : null;
  if (hook && !failure) {
    const [{ data: funnels }, { data: campaigns }, { data: history }] = await Promise.all([
      db().from('commercial_funnels').select('id, name, is_post_sale').eq('master_id', caller.masterId).in('id', agent.agent_funnel_ids || []),
      db().from('followup_campaigns').select('id, name, status, funnel_id').eq('master_id', caller.masterId).eq('agent_id', agentId)
        .in('status', ['draft', 'running', 'paused']).order('created_at', { ascending: false }).limit(20),
      db().from('agent_chat_messages').select('author, author_name, text, campaign_id, created_at')
        .eq('master_id', caller.masterId).eq('agent_id', agentId).neq('id', msg.id).order('created_at', { ascending: false }).limit(20),
    ]);
    const res = await attempt(hook, 'agent.chat', {
      agent: { id: agentId, name: hook.agentName },
      message: { id: msg.id, text, from: caller.name },
      funnels: (funnels || []).map((f: any) => ({ id: f.id, name: f.name, area: f.is_post_sale ? 'pos_venda' : 'comercial' })),
      campaigns: campaigns || [],
      history: (history || []).reverse(),
      instructions: 'Quem escreve é a gestão, não um cliente. Responda com reply_chat. Para campanha: create_campaign, get_campaign_context, preview_audience e save_campaign_draft (informe "campaign" no reply_chat). Pergunte uma coisa por vez. Você não inicia campanha: quem inicia é a pessoa, no botão do cartão.',
    });
    await record(hook, res);
    if (!res.ok) failure = `Não consegui falar com o agente (${res.error || 'sem resposta'}).`;
  }
  if (failure) await db().from('agent_chat_messages').insert({ master_id: caller.masterId, agent_id: agentId, author: 'system', text: failure });
}

export async function campaignOp(op: string, body: any, caller: Caller): Promise<{ status: number; body: unknown }> {
  const ok = (data: unknown = { ok: true }) => ({ status: 200, body: data });
  try {
    if (op === 'agent_chat_send') {
      const text = String(body.text || '').trim().slice(0, 4000);
      if (!isUuid(body.agentId) || !text) throw new CampaignError('Escreva a mensagem.');
      await askAgent(caller, body.agentId, text);
      return ok();
    }

    if (!isUuid(body.campaignId)) throw new CampaignError('Campanha inválida.');
    const campaign = await loadCampaign(caller.masterId, body.campaignId);

    switch (op) {
      case 'campaign_get':
        return ok(await details(campaign));
      case 'campaign_save':
        await saveDraft(campaign, body.draft, body.name);
        return ok(await details(campaign));
      case 'campaign_start': {
        const out = await startCampaign(campaign);
        await tick().catch(e => console.error('[followup] tick', e)); // não espera o relógio para a primeira mensagem
        return ok(out);
      }
      case 'campaign_pause':
        await setCampaignStatus(campaign, 'pause');
        return ok();
      case 'campaign_resume':
        await setCampaignStatus(campaign, 'resume');
        return ok();
      case 'campaign_cancel':
        await setCampaignStatus(campaign, 'cancel');
        return ok();
      case 'campaign_delete': {
        if (campaign.status !== 'draft') throw new CampaignError('Só rascunhos podem ser excluídos.');
        await db().from('followup_campaigns').delete().eq('id', campaign.id).eq('master_id', caller.masterId).eq('status', 'draft');
        return ok();
      }
      case 'campaign_process_now': {
        // na branch não há relógio: libera o próximo passo na hora, só em simulação
        if (!campaign.config.simulate) throw new CampaignError('Disponível apenas em simulação.');
        const agents = await dispatchDue(campaign.id, true);
        for (const [agentId, masterId] of agents) await pump(masterId, agentId);
        await tick();
        return ok({ released: agents.size });
      }
      default:
        return { status: 400, body: { error: 'Operação desconhecida.' } };
    }
  } catch (e: any) {
    if (e instanceof CampaignError) return { status: 400, body: { error: e.message } };
    console.error('[followup-admin]', op, e);
    return { status: 500, body: { error: 'Erro ao processar a campanha.' } };
  }
}
