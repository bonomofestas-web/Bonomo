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
import { DEFAULT_CONFIG, mergeConfig, missingToStart } from './followup-rules.js';

const SUPABASE_URL = process.env.VITE_SUPABASE_URL || '';
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
const STAGING_REF = 'zwozhktkapedthteckai';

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

async function askAgent(caller: Caller, campaign: Campaign, text: string) {
  const { data: msg, error } = await db().from('followup_chat_messages')
    .insert({ master_id: caller.masterId, campaign_id: campaign.id, author: 'user', author_name: caller.name, text }).select('id').single();
  if (error || !msg) throw new CampaignError('Falha ao enviar a mensagem.');
  await db().from('followup_campaigns').update({ chat_waiting_since: new Date().toISOString() }).eq('id', campaign.id).eq('master_id', caller.masterId);

  clearWebhookCache(caller.masterId);
  const hook = (await loadHooks(caller.masterId)).find(h => h.collaborator_id === campaign.agent_id);
  let failure: string | null = !hook || !hook.enabled ? 'O agente está sem webhook ativo. Configure em Equipe, na área de Agentes de IA.' : null;
  if (hook && !failure) {
    const context = await campaignContext(campaign);
    const { data: history } = await db().from('followup_chat_messages').select('author, text, created_at')
      .eq('campaign_id', campaign.id).eq('master_id', caller.masterId).neq('id', msg.id).order('created_at', { ascending: false }).limit(20);
    const res = await attempt(hook, 'campaign.chat', {
      agent: { id: campaign.agent_id, name: hook.agentName },
      campaign: { id: campaign.id, name: campaign.name, status: campaign.status, draft: campaign.config, missing: missingToStart(campaign.config) },
      funnel: context.funnel,
      numbers: context.numbers,
      message: { id: msg.id, text, from: caller.name },
      history: (history || []).reverse(),
      instructions: 'Ajude o gestor a montar a campanha. Pergunte uma coisa por vez. Use get_campaign_context, preview_audience e save_campaign_draft, e responda com reply_campaign_chat. Você não inicia a campanha: quem inicia é a pessoa, na tela.',
    });
    await record(hook, res);
    if (!res.ok) failure = `Não consegui falar com o agente (${res.error || 'sem resposta'}).`;
  }
  if (failure) {
    await db().from('followup_chat_messages').insert({ master_id: caller.masterId, campaign_id: campaign.id, author: 'system', text: failure });
    await db().from('followup_campaigns').update({ chat_waiting_since: null }).eq('id', campaign.id).eq('master_id', caller.masterId);
  }
}

export async function campaignOp(op: string, body: any, caller: Caller): Promise<{ status: number; body: unknown }> {
  const ok = (data: unknown = { ok: true }) => ({ status: 200, body: data });
  try {
    if (op === 'campaign_create') {
      const { funnelId, agentId } = body;
      if (!isUuid(funnelId) || !isUuid(agentId)) throw new CampaignError('Escolha o funil e o agente.');
      const { data: agent } = await db().from('collaborators').select('id, agent_funnel_ids, agent_config, active')
        .eq('id', agentId).eq('master_id', caller.masterId).eq('is_agent', true).maybeSingle();
      if (!agent || agent.active === false || !(agent.agent_funnel_ids || []).includes(funnelId)) throw new CampaignError('Este agente não atende o funil.');
      if (agent.agent_config?.mode === 'internal') throw new CampaignError('Agente Via API está em desenvolvimento. Escolha um agente externo.');
      const { data: funnel } = await db().from('commercial_funnels').select('id, is_post_sale').eq('id', funnelId).eq('master_id', caller.masterId).maybeSingle();
      if (!funnel || funnel.is_post_sale) throw new CampaignError('Campanhas estão disponíveis nos funis comerciais.');
      const config = mergeConfig(DEFAULT_CONFIG, {
        leadIds: Array.isArray(body.leadIds) ? body.leadIds.filter(isUuid) : [],
        simulate: SUPABASE_URL.includes(STAGING_REF), // na branch os números são reais: começa em simulação
      });
      const { data, error } = await db().from('followup_campaigns').insert({
        master_id: caller.masterId, funnel_id: funnelId, agent_id: agentId, config, created_by: caller.id, created_by_name: caller.name,
      }).select('id').single();
      if (error || !data) throw new CampaignError('Falha ao criar a campanha.');
      return ok({ id: data.id });
    }

    if (!isUuid(body.campaignId)) throw new CampaignError('Campanha inválida.');
    const campaign = await loadCampaign(caller.masterId, body.campaignId);

    switch (op) {
      case 'campaign_get':
        return ok(await details(campaign));
      case 'campaign_chat_send': {
        const text = String(body.text || '').trim().slice(0, 4000);
        if (!text) throw new CampaignError('Escreva a mensagem.');
        await askAgent(caller, campaign, text);
        return ok();
      }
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
