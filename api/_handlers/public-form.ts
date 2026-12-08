import type { VercelRequest, VercelResponse } from '@vercel/node';
import { createClient } from '@supabase/supabase-js';
import { randomUUID } from 'crypto';

/**
 * POST /api/public-form — envio do formulário de uma origem: página /f/:slug, código incorporado no site
 * ou formulário próprio montado por agente de IA (aceita chamada de qualquer domínio).
 *
 * O visitante não tem login, então não pode gravar direto em `leads` (acesso anônimo fechado por segurança).
 * Esta rota usa a service role e confia só no banco: a origem é buscada pelo slug (ativa), e unidade, funil e
 * Master vêm dela, nunca do navegador. Cria o lead na primeira etapa do funil e registra os eventos da origem.
 *
 * Body (JSON, enviado como application/json ou text/plain para evitar preflight de CORS):
 *   { slug, formData: { name, phone, email, eventType, eventDate, estimatedGuests, desiredPeriod, notes, cf_<id> }, pageUrl?, referrer? }
 * Também aceita POST de <form> HTML comum (application/x-www-form-urlencoded) com o campo `_slug` ou ?slug=.
 * Resposta: { ok, lead_code, message, redirect_url? } (no POST de <form> comum: redireciona ou mostra a mensagem).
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

const clip = (v: unknown, max: number): string => String(Array.isArray(v) ? v.join(', ') : (v ?? '')).trim().slice(0, max);
const header = (req: VercelRequest, k: string): string => { const v = req.headers?.[k]; return String(Array.isArray(v) ? v[0] : v || ''); };

const normalizePhone = (raw: string): string => {
  const d = raw.replace(/\D/g, '');
  return d.length === 10 || d.length === 11 ? `55${d}` : d;
};

// Data AAAA-MM-DD ou DD/MM/AAAA
const toIsoDate = (v: string): string | null => {
  if (/^\d{4}-\d{2}-\d{2}$/.test(v)) return v;
  const m = v.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  return m ? `${m[3]}-${m[2]}-${m[1]}` : null;
};

const safeUrl = (v: string): string => {
  try { const u = new URL(v); return u.protocol === 'http:' || u.protocol === 'https:' ? u.toString().slice(0, 1000) : ''; } catch { return ''; }
};

const escHtml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

type FieldCfg = { id: string; label?: string; type?: string; required?: boolean };

// Campos da ficha do lead -> coluna e formato (mesma lista de NATIVE_FORM_FIELDS em src/utils/formSource.ts)
type Kind = 'text' | 'date' | 'int' | 'money' | 'bool' | 'relation';
const NATIVE_COLUMNS: Record<string, { col: string; kind: Kind; max?: number }> = {
  email: { col: 'email', kind: 'text', max: 200 },
  cpf: { col: 'cpf', kind: 'text', max: 20 },
  primaryContactRole: { col: 'primary_contact_role', kind: 'relation' },
  birthday: { col: 'birthday', kind: 'date' },
  profession: { col: 'profession', kind: 'text', max: 120 },
  neighborhood: { col: 'neighborhood', kind: 'text', max: 120 },
  address: { col: 'address', kind: 'text', max: 300 },
  debutanteName: { col: 'debutante_name', kind: 'text', max: 200 },
  debutanteBirthDate: { col: 'debutante_birth_date', kind: 'date' },
  eventType: { col: 'event_type', kind: 'text', max: 80 },
  eventDate: { col: 'event_date', kind: 'date' },
  eventYear: { col: 'event_year', kind: 'text', max: 20 },
  desiredPeriod: { col: 'desired_period', kind: 'text', max: 200 },
  estimatedGuests: { col: 'estimated_guests', kind: 'int' },
  estimatedBudget: { col: 'estimated_budget', kind: 'money' },
  interestService: { col: 'interest_service', kind: 'text', max: 200 },
  packageSold: { col: 'package_sold', kind: 'text', max: 200 },
  paymentMethod: { col: 'payment_method', kind: 'text', max: 120 },
  downPayment: { col: 'down_payment', kind: 'money' },
  installments: { col: 'installments', kind: 'int' },
  hasCreditCard: { col: 'has_credit_card', kind: 'bool' },
  decisionMakers: { col: 'decision_makers', kind: 'text', max: 300 },
  urgencyLevel: { col: 'urgency_level', kind: 'text', max: 120 },
};
const RELATION_CODES: Record<string, string> = {
  'mãe': 'mae', mae: 'mae', pai: 'pai', 'própria aniversariante': 'aniversariante', 'propria aniversariante': 'aniversariante',
  'responsável': 'responsavel', responsavel: 'responsavel', 'noivo(a)': 'noivo', 'tio(a)': 'tio', outro: 'outro',
};
// "R$ 25.000,50" -> 25000.5
const toMoney = (v: string): number | null => {
  const t = v.replace(/[^\d,.-]/g, '');
  if (!t) return null;
  const n = Number(t.includes(',') ? t.replace(/\./g, '').replace(',', '.') : t.replace(/\.(?=\d{3}(\D|$))/g, ''));
  return Number.isFinite(n) && n >= 0 ? n : null;
};
// Primeiro número do texto: "De R$ 10.000 a R$ 25.000" -> 10000; "50 a 100 convidados" -> 50; "10x" -> 10
const firstNumber = (v: string): number | null => {
  const m = v.match(/\d[\d.,]*/);
  return m ? toMoney(m[0]) : null;
};
const convert = (kind: Kind, v: string, max = 500): unknown => {
  switch (kind) {
    case 'date': return toIsoDate(v);
    case 'int': { const n = firstNumber(v); return n === null ? null : Math.round(n); }
    case 'money': return firstNumber(v);
    case 'bool': return /^(sim|s|yes|true|1)$/i.test(v) ? true : /^(n[aã]o|n|no|false|0)$/i.test(v) ? false : null;
    case 'relation': return RELATION_CODES[v.toLowerCase()] || 'outro';
    default: return v.slice(0, max);
  }
};

export default async function handler(req: VercelRequest, res: VercelResponse) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') { res.status(204); return res.end(); }
  res.setHeader('Content-Type', 'application/json');
  if (req.method !== 'POST') return res.status(405).json({ ok: false, error: 'Use POST.' });

  const url = process.env.VITE_SUPABASE_URL || '';
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
  if (!url || !key) return res.status(500).json({ ok: false, error: 'Servidor sem configuração.' });
  if (ipLimited(clientIp(req))) return res.status(429).json({ ok: false, error: 'Muitos envios. Tente novamente em alguns minutos.' });

  // Corpo: objeto (JSON/urlencoded já interpretados) ou texto JSON (text/plain)
  let body: Record<string, any> = {};
  if (typeof req.body === 'string') { try { body = JSON.parse(req.body); } catch { body = {}; } }
  else if (req.body && typeof req.body === 'object') body = req.body;
  const isHtmlPost = header(req, 'content-type').includes('application/x-www-form-urlencoded');

  const slug = clip(body.slug || body._slug || req.query?.slug, 120).toLowerCase();
  let rawForm: Record<string, unknown> = (body.formData && typeof body.formData === 'object') ? body.formData : {};
  if (!body.formData && isHtmlPost) {
    rawForm = { ...body };
    ['slug', '_slug', 'pageUrl', 'referrer'].forEach(k => delete rawForm[k]);
  }
  if (!slug) return res.status(400).json({ ok: false, error: 'Formulário inválido.' });

  // Só campos de texto curtos (no máximo 40 campos)
  const formData: Record<string, string> = {};
  Object.entries(rawForm).slice(0, 40).forEach(([k, v]) => { formData[clip(k, 60)] = clip(v, 2000); });

  const supabase = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });

  const { data: source } = await supabase
    .from('sources')
    .select('id, name, venue_id, funnel_id, status, slug, type, configuration')
    .eq('slug', slug)
    .eq('status', 'active')
    .maybeSingle();
  if (!source || (source.type && source.type !== 'form')) return res.status(404).json({ ok: false, error: 'Formulário não encontrado ou desativado.' });

  const cfg = (source.configuration && typeof source.configuration === 'object') ? source.configuration as Record<string, any> : {};
  const redirectUrl = cfg.afterSubmit === 'redirect' ? safeUrl(String(cfg.redirectUrl || '')) : '';
  const message = String(cfg.successMessage || 'Recebemos seus dados. Em breve entraremos em contato.');

  const reply = (status: number, payload: Record<string, unknown>) => {
    if (!isHtmlPost) return res.status(status).json(payload);
    if (payload.ok && redirectUrl) { res.setHeader('Location', redirectUrl); res.status(303); return res.end(); }
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.status(status);
    return res.end(`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><body style="font-family:sans-serif;display:flex;align-items:center;justify-content:center;min-height:90vh;padding:24px;text-align:center"><p>${escHtml(String(payload.ok ? payload.message : payload.error))}</p></body>`);
  };

  // Robô: campo oculto preenchido. Responde sucesso sem gravar.
  if (formData['_hp']) return reply(200, { ok: true, message, ...(redirectUrl ? { redirect_url: redirectUrl } : {}) });
  delete formData['_hp'];

  const fields: FieldCfg[] = Array.isArray(cfg.fields) ? cfg.fields.filter((f: any) => f && typeof f.id === 'string') : [];
  // Campos antigos: guestsCount -> estimatedGuests
  if (formData.guestsCount && !formData.estimatedGuests) formData.estimatedGuests = formData.guestsCount;
  const byId = new Map(fields.map(f => [f.id === 'guestsCount' ? 'estimatedGuests' : f.id, f]));

  const name = formData.name || formData.nome || '';
  const phoneRaw = formData.phone || formData.whatsapp || formData.telefone || '';
  const phone = normalizePhone(phoneRaw);
  const missing = fields.filter(f => f.required && !['name', 'phone'].includes(f.id) && !formData[f.id === 'guestsCount' ? 'estimatedGuests' : f.id]).map(f => f.label || f.id);
  if (!name) missing.unshift('Nome');
  if (phone.length < 10) missing.unshift('Telefone');
  if (missing.length) return reply(400, { ok: false, error: `Preencha: ${missing.join(', ')}.` });

  const { data: venue } = await supabase.from('venues').select('master_id').eq('id', source.venue_id).maybeSingle();
  const masterId = venue?.master_id || null;
  if (!masterId) return reply(400, { ok: false, error: 'Formulário sem unidade configurada.' });

  let stage = 'new_lead';
  // Campos numéricos do funil (no formulário podem virar lista de opções; na ficha seguem número)
  const NUMERIC_CUSTOM = new Set<string>();
  if (source.funnel_id) {
    const { data: f } = await supabase.from('commercial_funnels').select('stages, custom_fields').eq('id', source.funnel_id).maybeSingle();
    (Array.isArray(f?.custom_fields) ? f.custom_fields : []).forEach((cf: any) => { if (cf?.id && cf.type === 'number') NUMERIC_CUSTOM.add(`cf_${cf.id}`); });
    const stages = Array.isArray(f?.stages) ? [...f.stages] : [];
    stages.sort((a: any, b: any) => (a?.order ?? 0) - (b?.order ?? 0));
    const first = stages.find((s: any) => s && !s.isLoss && !s.isWon);
    if (first?.id) stage = String(first.id);
  }

  // Página onde o lead foi captado (enviada pelo formulário; senão, o Referer) e UTMs dela
  const pageUrl = safeUrl(clip(body.pageUrl, 1000)) || safeUrl(header(req, 'referer'));
  const referrer = safeUrl(clip(body.referrer, 1000));
  const tracking: Record<string, string> = {};
  if (pageUrl) {
    tracking.formPageUrl = pageUrl;
    try {
      const sp = new URL(pageUrl).searchParams;
      ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term', 'gclid', 'fbclid'].forEach(k => { const v = sp.get(k); if (v) tracking[k] = v.slice(0, 200); });
    } catch { /* URL já validada */ }
  }
  if (referrer) tracking.formReferrer = referrer;

  // Campos do funil (cf_<id>) vão para custom_field_values
  const customValues: Record<string, unknown> = {};
  Object.entries(formData).forEach(([k, v]) => {
    if (!k.startsWith('cf_') || !v) return;
    const f = byId.get(k);
    customValues[k.slice(3)] = f?.type === 'multi_select' ? v.split(',').map(s => s.trim()).filter(Boolean)
      : (f?.type === 'number' || NUMERIC_CUSTOM.has(k)) ? (firstNumber(v) ?? v) : v;
  });

  // Campos da ficha: cada um na sua coluna, no formato certo (valor inválido fica só nas observações)
  const columns: Record<string, unknown> = {};
  Object.entries(NATIVE_COLUMNS).forEach(([id, c]) => {
    const v = formData[id];
    if (!v) return;
    const out = convert(c.kind, v, c.max);
    if (out !== null && out !== '') columns[c.col] = out;
  });

  // Observações legíveis: página, observação do visitante e todas as respostas
  const answers = Object.entries(formData).filter(([, v]) => v).map(([k, v]) => `${byId.get(k)?.label || k}: ${v}`);
  const notes = [
    `Formulário: ${source.name}`,
    pageUrl ? `Página: ${pageUrl}` : '',
    formData.notes ? `Observações: ${formData.notes}` : '',
    '',
    ...answers,
  ].filter((l, i, arr) => l || (i > 0 && arr[i - 1])).join('\n').trim();

  const leadId = randomUUID();
  const leadCode = code('LEAD');
  const { error: leadErr } = await supabase.from('leads').insert({
    id: leadId,
    master_id: masterId,
    venue_id: source.venue_id,
    funnel_id: source.funnel_id || null,
    source_id: source.id,
    source_name: 'outro',
    sub_source: source.name,
    name: name.slice(0, 200),
    phone,
    stage,
    notes,
    ...columns,
    custom_field_values: { ...customValues, ...tracking },
    commercial_code: leadCode,
  });
  if (leadErr) return reply(500, { ok: false, error: 'Não foi possível enviar. Tente novamente.' });

  const now = new Date().toISOString();
  const meta = { slug, userAgent: clip(req.headers?.['user-agent'], 300), timestamp: now, pageUrl: pageUrl || null, referrer: referrer || null, ...tracking };
  await supabase.from('source_events').insert([
    { id: randomUUID(), source_id: source.id, venue_id: source.venue_id, event_type: 'form_submit', lead_id: leadId, metadata: { ...meta, submittedData: formData } },
    { id: randomUUID(), source_id: source.id, venue_id: source.venue_id, event_type: 'lead_created', lead_id: leadId, metadata: { ...meta, leadName: name, leadPhone: phone, funnelId: source.funnel_id } },
  ]);

  return reply(200, { ok: true, lead_code: leadCode, message, ...(redirectUrl ? { redirect_url: redirectUrl } : {}) });
}
