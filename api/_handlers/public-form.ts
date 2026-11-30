import type { VercelRequest, VercelResponse } from '@vercel/node';
import { createClient } from '@supabase/supabase-js';
import { randomUUID } from 'crypto';

/**
 * POST /api/public-form — envio do formulário público de uma origem (link /f/:slug).
 *
 * O visitante não tem login, então não pode gravar direto em `leads` (acesso anônimo fechado por segurança).
 * Esta rota usa a service role e confia só no banco: a origem é buscada pelo slug (ativa), e unidade, funil e
 * Master vêm dela, nunca do navegador. Cria o lead na primeira etapa do funil e registra os eventos da origem.
 * Body: { slug: string, formData: Record<string, string> }
 */

const CODE_CHARS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';
const code = (prefix: string): string => {
  let out = '';
  for (let i = 0; i < 8; i++) out += CODE_CHARS.charAt(Math.floor(Math.random() * CODE_CHARS.length));
  return `${prefix}-${out}`;
};

// Limite anti-abuso por IP (memória da instância serverless, best-effort)
const IP_WINDOW_MS = 10 * 60 * 1000;
const IP_MAX = 20;
const ipHits = new Map<string, number[]>();
const clientIp = (req: VercelRequest): string => {
  const fwd = req.headers?.['x-forwarded-for'];
  const first = (Array.isArray(fwd) ? fwd[0] : fwd || '').split(',')[0].trim();
  return first || String(req.socket?.remoteAddress || 'unknown');
};
const ipLimited = (ip: string): boolean => {
  const now = Date.now();
  const hits = (ipHits.get(ip) || []).filter(t => now - t < IP_WINDOW_MS);
  hits.push(now);
  ipHits.set(ip, hits);
  return hits.length > IP_MAX;
};

const clip = (v: unknown, max: number): string => String(v ?? '').trim().slice(0, max);

export default async function handler(req: VercelRequest, res: VercelResponse) {
  res.setHeader('Content-Type', 'application/json');
  if (req.method !== 'POST') return res.status(405).json({ ok: false, error: 'Use POST.' });

  const url = process.env.VITE_SUPABASE_URL || '';
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
  if (!url || !key) return res.status(500).json({ ok: false, error: 'Servidor sem configuração.' });
  if (ipLimited(clientIp(req))) return res.status(429).json({ ok: false, error: 'Muitos envios. Tente novamente em alguns minutos.' });

  const body = (req.body && typeof req.body === 'object') ? req.body : {};
  const slug = clip(body.slug, 120).toLowerCase();
  const rawForm = (body.formData && typeof body.formData === 'object') ? body.formData as Record<string, unknown> : {};
  if (!slug) return res.status(400).json({ ok: false, error: 'Formulário inválido.' });

  // Só campos de texto curtos (no máximo 40 campos)
  const formData: Record<string, string> = {};
  Object.entries(rawForm).slice(0, 40).forEach(([k, v]) => { formData[clip(k, 60)] = clip(v, 2000); });

  const supabase = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });

  const { data: source } = await supabase
    .from('sources')
    .select('id, venue_id, funnel_id, status, slug')
    .eq('slug', slug)
    .eq('status', 'active')
    .maybeSingle();
  if (!source) return res.status(404).json({ ok: false, error: 'Formulário não encontrado ou desativado.' });

  const { data: venue } = await supabase.from('venues').select('master_id').eq('id', source.venue_id).maybeSingle();
  const masterId = venue?.master_id || null;
  if (!masterId) return res.status(400).json({ ok: false, error: 'Formulário sem unidade configurada.' });

  let stage = 'new_lead';
  if (source.funnel_id) {
    const { data: f } = await supabase.from('commercial_funnels').select('stages').eq('id', source.funnel_id).maybeSingle();
    const stages = Array.isArray(f?.stages) ? [...f.stages] : [];
    stages.sort((a: any, b: any) => (a?.order ?? 0) - (b?.order ?? 0));
    const first = stages.find((s: any) => s && !s.isLoss && !s.isWon);
    if (first?.id) stage = String(first.id);
  }

  const name = formData['name'] || formData['nome'] || 'Novo contato do formulário';
  const phone = formData['phone'] || formData['whatsapp'] || formData['telefone'] || '';
  const email = formData['email'] || null;
  const leadId = randomUUID();

  const { error: leadErr } = await supabase.from('leads').insert({
    id: leadId,
    master_id: masterId,
    venue_id: source.venue_id,
    funnel_id: source.funnel_id || null,
    source_id: source.id,
    source_name: 'outro',
    name,
    phone,
    email,
    stage,
    notes: JSON.stringify(formData, null, 2),
    commercial_code: code('LEAD'),
  });
  if (leadErr) return res.status(500).json({ ok: false, error: 'Não foi possível enviar. Tente novamente.' });

  const now = new Date().toISOString();
  const meta = { slug, userAgent: clip(req.headers?.['user-agent'], 300), timestamp: now };
  await supabase.from('source_events').insert([
    { id: randomUUID(), source_id: source.id, venue_id: source.venue_id, event_type: 'form_submit', lead_id: leadId, metadata: { ...meta, submittedData: formData } },
    { id: randomUUID(), source_id: source.id, venue_id: source.venue_id, event_type: 'lead_created', lead_id: leadId, metadata: { ...meta, leadName: name, leadPhone: phone, funnelId: source.funnel_id } },
  ]);

  return res.status(200).json({ ok: true });
}
