import type { VercelRequest, VercelResponse } from '@vercel/node';
import { createClient } from '@supabase/supabase-js';
import { timingSafeEqual } from 'node:crypto';

/**
 * /api/wa-events — webhook novo (v3) da Orkesio, AO LADO do atual. Regras de ouro:
 * - NUNCA cria lead nem atividade de mensagem (isso continua só em api/whatsapp-webhook.ts).
 * - Só completa o que já existe: anúncio no lead (referral), status de entrega/leitura e falha de mensagem.
 * - Autenticação: chave própria na URL (WA_EVENTS_KEY) comparada em tempo constante. Origem achada por inbox.id.
 * - Quando o lead ou a mensagem ainda não existe, responde 503 para a Orkesio tentar de novo.
 * Desligar este webhook na Orkesio não afeta receber nem enviar.
 */

const SUPABASE_URL = process.env.VITE_SUPABASE_URL || '';
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
const KEY = (process.env.WA_EVENTS_KEY || '').trim();
const RANK: Record<string, number> = { sent: 1, delivered: 2, read: 3 };

const same = (a: string, b: string) => { const x = Buffer.from(a), y = Buffer.from(b); return x.length === y.length && timingSafeEqual(x, y); };
const digits = (v: unknown) => String(v || '').replace(/\D/g, '');
const done = (res: VercelResponse, status: number, body: unknown) => { res.statusCode = status; res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify(body)); };

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'POST') return done(res, 405, { error: 'Use POST.' });
  if (!KEY || !SUPABASE_URL || !SERVICE_KEY) return done(res, 503, { error: 'Não configurado.' });
  if (!same(String(req.query.key || ''), KEY)) return done(res, 401, { error: 'Não autorizado.' });
  const ev: any = typeof req.body === 'string' ? (() => { try { return JSON.parse(req.body as string); } catch { return null; } })() : req.body;
  if (!ev || typeof ev.type !== 'string') return done(res, 400, { error: 'Evento inválido.' });

  const svc = createClient(SUPABASE_URL, SERVICE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
  try {
    // origem pelo id da instância (guardado ao abrir a primeira ligação ou pelo script de preenchimento)
    const inboxId = String(ev.inbox?.id || '');
    if (!inboxId) return done(res, 200, { ignored: 'sem inbox' });
    const { data: src } = await svc.from('sources').select('id, master_id, venue_id').eq('configuration->>inbox_id', inboxId).limit(1).maybeSingle();
    if (!src) return done(res, 200, { ignored: 'origem desconhecida' });
    let masterId: string | null = src.master_id || null;
    if (!masterId) {
      const { data: v } = await svc.from('venues').select('master_id').eq('id', String(src.venue_id)).maybeSingle();
      masterId = v?.master_id || null;
    }
    if (!masterId) return done(res, 200, { ignored: 'sem master' });

    const msg = ev.data?.message || {};

    // 1) Anúncio no lead (primeiro toque; nunca cria lead)
    if (ev.type === 'message.received' && msg.referral && msg.direction !== 'out') {
      const ref = msg.referral;
      const phone = digits(msg.author?.phone || ev.data?.chat?.phone);
      if (phone.length < 8) return done(res, 200, { ignored: 'sem telefone' });
      const { data: lead } = await svc.from('leads').select('id, ad_first_seen_at').eq('master_id', masterId).ilike('phone', `%${phone.slice(-8)}`).order('created_at', { ascending: true }).limit(1).maybeSingle();
      if (!lead) return done(res, 503, { retry: 'lead ainda não existe' });
      if (!lead.ad_first_seen_at) {
        await svc.from('leads').update({
          from_traffic: true, ad_source_id: ref.source_id ? String(ref.source_id) : null, ad_headline: ref.headline || null, ad_body: ref.body || null,
          ad_source_url: ref.source_url || null, ad_media_url: ref.media_url || null, ad_ctwa_clid: ref.ctwa_clid || null,
          ad_first_seen_at: new Date().toISOString(),
        }).eq('id', lead.id).eq('master_id', masterId).is('ad_first_seen_at', null);
      }
      return done(res, 200, { ok: true });
    }

    // 2) Entregue / lido / falhou: só sobe o estado de uma mensagem que já existe
    if (ev.type === 'message.status' || ev.type === 'message.failed') {
      const waId = String(msg.id || ev.data?.id || '');
      const status = ev.type === 'message.failed' ? 'failed' : String(ev.data?.status || msg.status || '');
      if (!waId || !(status in RANK || status === 'failed')) return done(res, 200, { ignored: 'sem dado' });
      const { data: act } = await svc.from('lead_activities').select('id, status').eq('master_id', masterId).eq('metadata->>messageId', waId).limit(1).maybeSingle();
      if (!act) return done(res, 503, { retry: 'mensagem ainda não existe' });
      const cur = String(act.status || '');
      if (status === 'failed' ? cur !== 'failed' : (RANK[status] || 0) > (RANK[cur] || 0)) {
        await svc.from('lead_activities').update({ status, ...(status === 'failed' ? { error_message: String(ev.data?.error?.message || ev.data?.reason || 'Falha no envio').slice(0, 300) } : {}) }).eq('id', act.id);
      }
      return done(res, 200, { ok: true });
    }
    return done(res, 200, { ignored: ev.type });
  } catch (err: any) {
    console.error('[api/wa-events]', err?.message || err);
    return done(res, 500, { error: 'Erro no servidor.' });
  }
}
