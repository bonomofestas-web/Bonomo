import type { VercelRequest, VercelResponse } from '@vercel/node';
import { createClient } from '@supabase/supabase-js';
import webhookHandler from '../whatsapp-webhook.js';

/**
 * Reprocessa eventos do WhatsApp que ficaram presos na caixa de entrada (whatsapp_inbox).
 *
 * - Pega eventos com status `received` (a função caiu/estourou o tempo no meio) ou `error`, com mais de 2 minutos
 *   e menos de 5 tentativas, e roda de novo o mesmo webhook. A deduplicação por messageId torna o reprocessamento seguro.
 * - Apaga registros concluídos (`done`) com mais de 7 dias.
 * - Segurança: exige `Authorization: Bearer <CRON_SECRET>` (a Vercel envia sozinha no cron quando CRON_SECRET existe).
 */

const SUPABASE_URL = process.env.VITE_SUPABASE_URL || '';
const SUPABASE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
const MAX_ATTEMPTS = 5;
const BATCH_LIMIT = 200;

export default async function handler(req: VercelRequest, res: VercelResponse) {
  const cronSecret = process.env.CRON_SECRET || '';
  const authHeader = String(req.headers.authorization || '');
  if (!cronSecret || authHeader !== `Bearer ${cronSecret}`) {
    return res.status(401).json({ error: 'Não autorizado.' });
  }
  if (!SUPABASE_URL || !SUPABASE_KEY) {
    return res.status(500).json({ error: 'Supabase (service role) não configurado.' });
  }

  const supabase = createClient(SUPABASE_URL, SUPABASE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
  const olderThan = new Date(Date.now() - 2 * 60 * 1000).toISOString();

  const { data: pending, error } = await supabase
    .from('whatsapp_inbox')
    .select('id, instance_token, payload, attempts')
    .neq('status', 'done')
    .lt('attempts', MAX_ATTEMPTS)
    .lt('created_at', olderThan)
    .order('created_at', { ascending: true })
    .limit(BATCH_LIMIT);

  if (error) return res.status(500).json({ error: 'Falha ao ler a fila.' });

  let reprocessed = 0;
  let failed = 0;
  for (const row of pending || []) {
    await supabase.from('whatsapp_inbox').update({ attempts: (row.attempts || 0) + 1 }).eq('id', row.id);

    let result: any = null;
    const fakeReq = {
      method: 'POST',
      body: row.payload,
      query: {},
      headers: {
        ...(row.instance_token ? { token: row.instance_token } : {}),
        'x-f5-inbox-id': row.id,
        // credencial da chamada interna: sem ela o webhook ignora x-f5-inbox-id e exige o segredo
        'x-f5-internal': cronSecret,
      },
    } as unknown as VercelRequest;
    const fakeRes = {
      setHeader: () => fakeRes,
      status: () => fakeRes,
      json: (body: any) => { result = body; return fakeRes; },
      end: () => fakeRes,
    } as unknown as VercelResponse;

    try {
      await webhookHandler(fakeReq, fakeRes);
      if (result?.success === false) failed++; else reprocessed++;
    } catch (err: any) {
      failed++;
      await supabase.from('whatsapp_inbox').update({ status: 'error', error: String(err?.message || err).slice(0, 1000) }).eq('id', row.id);
    }
  }

  const cutoff = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();
  const { count: purged } = await supabase
    .from('whatsapp_inbox')
    .delete({ count: 'exact' })
    .eq('status', 'done')
    .lt('created_at', cutoff);

  return res.status(200).json({ success: true, found: (pending || []).length, reprocessed, failed, purged: purged || 0 });
}
