import { supabase } from '../lib/supabase';
import type { CampaignConfig } from '../../api/_handlers/followup-rules';

/**
 * Campanhas de follow-up. Leitura direto no banco (RLS por conta, e sempre filtrando por master_id);
 * criar, conversar, salvar e iniciar passam pelo servidor (/api/mcp?action=admin, só Gerência/Diretoria/Master).
 */

export type { CampaignConfig };
export type CampaignStatus = 'draft' | 'running' | 'paused' | 'finished' | 'canceled';

export interface CampaignRow {
  id: string; name: string; status: CampaignStatus; pause_reason: string | null; config: Partial<CampaignConfig>;
  agent_id: string; created_by_name: string | null; created_at: string; chat_waiting_since: string | null;
}
export interface ChatMessage { id: string; author: 'user' | 'agent' | 'system'; author_name: string | null; text: string; options: string[] | null; created_at: string }
export interface TargetRow {
  id: string; lead_id: string; status: 'waiting' | 'queued' | 'replied' | 'finished' | 'exited' | 'failed'; reason: string | null;
  steps_sent: number; next_at: string | null; source_id: string | null; last_text: string | null; last_sent_at: string | null;
  leads: { name: string | null; code: string | null } | null;
}
export interface CampaignDetails {
  campaign: { id: string; name: string; status: CampaignStatus; pause_reason: string | null; config: CampaignConfig };
  context: {
    funnel: { id: string; name: string };
    stages: { id: string; name: string; total: number }[];
    numbers: { id: string; name: string; phone: string | null; connected: boolean }[];
  };
  missing: string[];
  audience: { total: number; leads: { id: string; code: string | null; name: string }[]; skipped: { key: string; label: string; total: number }[] } | null;
}

async function call<T>(op: string, payload: Record<string, unknown>): Promise<T> {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) throw new Error('Sessão expirada. Entre novamente.');
  const res = await fetch('/api/mcp?action=admin', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', authorization: `Bearer ${token}` },
    body: JSON.stringify({ op, ...payload }),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body?.error || `Falha (HTTP ${res.status}).`);
  return body as T;
}

export const followupCampaignService = {
  async list(masterId: string, funnelId: string): Promise<CampaignRow[]> {
    const { data, error } = await supabase.from('followup_campaigns')
      .select('id, name, status, pause_reason, config, agent_id, created_by_name, created_at, chat_waiting_since')
      .eq('master_id', masterId).eq('funnel_id', funnelId).order('created_at', { ascending: false }).limit(50);
    if (error) throw new Error('Não foi possível carregar as campanhas.');
    return (data || []) as CampaignRow[];
  },
  async messages(masterId: string, campaignId: string): Promise<ChatMessage[]> {
    const { data } = await supabase.from('followup_chat_messages').select('id, author, author_name, text, options, created_at')
      .eq('master_id', masterId).eq('campaign_id', campaignId).order('created_at', { ascending: false }).limit(100);
    return ((data || []) as ChatMessage[]).reverse();
  },
  async targets(masterId: string, campaignId: string): Promise<TargetRow[]> {
    const { data } = await supabase.from('followup_targets')
      .select('id, lead_id, status, reason, steps_sent, next_at, source_id, last_text, last_sent_at, leads(name, code)')
      .eq('master_id', masterId).eq('campaign_id', campaignId).order('updated_at', { ascending: false }).limit(1000);
    return (data || []) as unknown as TargetRow[];
  },
  create: (funnelId: string, agentId: string, leadIds: string[]) => call<{ id: string }>('campaign_create', { funnelId, agentId, leadIds }),
  get: (campaignId: string) => call<CampaignDetails>('campaign_get', { campaignId }),
  send: (campaignId: string, text: string) => call<{ ok: true }>('campaign_chat_send', { campaignId, text }),
  save: (campaignId: string, draft: CampaignConfig, name: string) => call<CampaignDetails>('campaign_save', { campaignId, draft, name }),
  start: (campaignId: string) => call<{ total: number }>('campaign_start', { campaignId }),
  pause: (campaignId: string) => call('campaign_pause', { campaignId }),
  resume: (campaignId: string) => call('campaign_resume', { campaignId }),
  cancel: (campaignId: string) => call('campaign_cancel', { campaignId }),
  remove: (campaignId: string) => call('campaign_delete', { campaignId }),
  processNow: (campaignId: string) => call<{ released: number }>('campaign_process_now', { campaignId }),
  async setOptOut(masterId: string, leadId: string, blocked: boolean): Promise<void> {
    const { error } = await supabase.from('leads')
      .update({ followup_opt_out_at: blocked ? new Date().toISOString() : null, followup_opt_out_reason: blocked ? 'Marcado pela equipe' : null })
      .eq('master_id', masterId).eq('id', leadId);
    if (error) throw new Error('Não foi possível salvar.');
  },
  async getOptOut(masterId: string, leadId: string): Promise<{ at: string; reason: string | null } | null> {
    const { data } = await supabase.from('leads').select('followup_opt_out_at, followup_opt_out_reason')
      .eq('master_id', masterId).eq('id', leadId).maybeSingle();
    return data?.followup_opt_out_at ? { at: data.followup_opt_out_at, reason: data.followup_opt_out_reason } : null;
  },
};
