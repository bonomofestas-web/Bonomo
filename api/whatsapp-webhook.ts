import type { VercelRequest, VercelResponse } from '@vercel/node';
import { createClient } from '@supabase/supabase-js';
import { putMedia, storageConfigured } from './_handlers/storage.js';
import { waitUntil } from '@vercel/functions';
import { notifyAgents } from './_handlers/agent-queue.js';
import { findFioreInstance, handleFioreMessage } from './_handlers/fiore.js';
import { openAd } from './_handlers/agent-ad.js';

const SUPABASE_URL = process.env.VITE_SUPABASE_URL || '';
const SUPABASE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.VITE_SUPABASE_ANON_KEY || '';

const supabase = createClient(SUPABASE_URL, SUPABASE_KEY);

// ── Segurança da entrada ──────────────────────────────────────────────────────
// Segredo na URL configurada nas instâncias (/api/whatsapp-webhook?k=...), aplicado por /api/uazapi-admin.
// Transição: enquanto WHATSAPP_WEBHOOK_SECRET_ENFORCE != '1', chamada sem segredo só gera aviso no log
// (instâncias ainda não reconfiguradas não perdem mensagem). Depois de reconfigurar, ligar o ENFORCE.
const WEBHOOK_SECRET = (process.env.WHATSAPP_WEBHOOK_SECRET || '').trim();
const ENFORCE_SECRET = process.env.WHATSAPP_WEBHOOK_SECRET_ENFORCE === '1';
const CRON_SECRET = (process.env.CRON_SECRET || '').trim();
/** Servidor de WhatsApp (UAZAPI, agora Orkesio): sempre da configuração do F5, nunca do payload (evita SSRF e vazamento do token). */
const UAZAPI_BASE_URL = String(process.env.UAZAPI_SERVER_URL || process.env.VITE_UAZAPI_SERVER_URL || 'https://f5system.orkesio.dev').trim().replace(/\/$/, '');
/** Valores que entram em filtros .or() do PostgREST: só caracteres seguros (vírgula/parênteses quebrariam o filtro). */
const TOKEN_RE = /^[A-Za-z0-9_-]{8,128}$/;
const MESSAGE_ID_RE = /^[A-Za-z0-9:_.@-]{4,200}$/;
const safeToken = (v: unknown): string => {
  const t = String(v ?? '').trim();
  return TOKEN_RE.test(t) ? t : '';
};
const safeMessageId = (v: unknown): string | undefined => {
  const t = String(v ?? '').trim();
  return t && MESSAGE_ID_RE.test(t) ? t : undefined;
};
const maskToken = (t?: string) => (t ? `***${String(t).slice(-4)}` : 'ausente');
function safeEqual(a: string, b: string): boolean {
  if (!a || !b || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

// ── Política de armazenamento de mídia (R2 Free: 10 GB) ───────────────────────
// Mantenha em sincronia com src/utils/mediaStoragePolicy.ts (funções serverless não importam de src/).
const MB = 1024 * 1024;
const AUTO_UPLOAD_MAX_BYTES: Record<string, number> = { image: 100 * MB, video: 200 * MB, audio: 100 * MB, document: 100 * MB, other: 100 * MB };
const MIME_EXT: Record<string, string> = {
  'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif',
  'video/mp4': 'mp4', 'video/quicktime': 'mov', 'video/webm': 'webm', 'video/3gpp': '3gp',
  'audio/ogg': 'ogg', 'audio/mpeg': 'mp3', 'audio/mp4': 'm4a', 'audio/aac': 'aac',
  'application/pdf': 'pdf', 'application/zip': 'zip', 'text/plain': 'txt',
};

function mediaKindOf(mediaType: string, mimetype?: string): string {
  const t = (mediaType || '').toLowerCase();
  const m = (mimetype || '').toLowerCase();
  if (t === 'image' || t === 'sticker' || m.startsWith('image/')) return 'image';
  if (t === 'video' || m.startsWith('video/')) return 'video';
  if (t === 'audio' || m.startsWith('audio/')) return 'audio';
  if (t === 'document' || m.startsWith('application/') || m.startsWith('text/')) return 'document';
  return 'other';
}

interface WebhookMediaContext {
  activityId: string;
  leadId: string;
  masterId?: string | null;
  venueId?: string | null;
  sourceId?: string;
  instanceToken?: string;
  baseUrl?: string;
  /** ids da UAZAPI em ordem de preferência (completo owner:messageid, depois curto) */
  messageIds: string[];
  mediaType: string;
  storedText: string;
  /** false = histórico: não baixa agora (fica pendente para a tela de migração/usuário decidir) */
  ingestNow: boolean;
}

/**
 * Aplica a política de peso: mídia leve vai para o R2 imediatamente (mesmo com o navegador fechado);
 * pesada ou com falha fica "pendente" com peso/motivo. Sempre registra em whatsapp_media e nunca derruba o webhook.
 */
async function handleWebhookMedia(ctx: WebhookMediaContext): Promise<void> {
  let status: 'stored' | 'pending' | 'unavailable' = 'pending';
  let failureReason: string | undefined;
  let sizeBytes: number | undefined;
  let mimetype: string | undefined;
  let fileName: string | undefined;
  let r2Key: string | undefined;
  let finalUrl: string | undefined;
  // F5 (agentes): link temporário já decifrado da UAZAPI (reserva se o R2 falhar) e transcrição do áudio
  let tempUrl: string | undefined;
  let transcription: string | undefined;

  try {
    const ready = ctx.ingestNow && ctx.instanceToken && ctx.baseUrl && ctx.messageIds.length > 0 && storageConfigured();
    if (!ready) {
      failureReason = ctx.ingestNow ? 'config' : 'history_pending';
    } else {
      // Roda depois da resposta (fila de mídia): tempo por arquivo, não mais 7 s para tudo dentro da requisição
      const abort = new AbortController();
      const timer = setTimeout(() => abort.abort(), 90_000);
      try {
        let fileURL = '';
        for (const id of ctx.messageIds) {
          const dl = await fetch(`${ctx.baseUrl}/message/download`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', token: ctx.instanceToken! },
            body: JSON.stringify({ id, generate_mp3: true, ...(/audio|voice|ptt/i.test(ctx.mediaType || '') ? { transcribe: true } : {}) }),
            signal: abort.signal,
          });
          if (dl.ok) {
            const body: any = await dl.json();
            fileURL = body.fileURL || '';
            mimetype = body.mimetype;
            fileName = body.fileName;
            if (typeof body.transcription === 'string' && body.transcription.trim()) transcription = body.transcription.trim().slice(0, 8000);
            break;
          }
          if (dl.status !== 404 && dl.status !== 400) { failureReason = dl.status >= 500 ? 'server' : 'unknown'; break; }
          failureReason = dl.status === 404 ? 'not_found' : 'no_media';
        }

        if (fileURL) {
          tempUrl = fileURL;
          const kind = mediaKindOf(ctx.mediaType, mimetype);
          const head = await fetch(fileURL, { method: 'HEAD', signal: abort.signal }).catch(() => null);
          const len = Number(head?.headers.get('content-length'));
          sizeBytes = Number.isFinite(len) && len > 0 ? len : undefined;
          const limit = AUTO_UPLOAD_MAX_BYTES[kind] ?? AUTO_UPLOAD_MAX_BYTES.other;
          // Peso desconhecido: áudio/documento passam (limite duro abaixo); foto/vídeo esperam decisão
          const unknownHeavy = false; // salva tudo (temporário): peso desconhecido também sobe

          if (unknownHeavy || (sizeBytes !== undefined && sizeBytes > limit)) {
            failureReason = 'heavy';
          } else {
            const file = await fetch(fileURL, { signal: abort.signal });
            if (!file.ok) throw new Error(`HTTP ${file.status}`);
            const buf = Buffer.from(await file.arrayBuffer());
            if (buf.length > limit) {
              sizeBytes = buf.length;
              failureReason = 'heavy';
            } else {
              sizeBytes = buf.length;
              const ext = MIME_EXT[(mimetype || '').split(';')[0].toLowerCase()] || 'bin';
              const safeId = ctx.messageIds[0].replace(/[^A-Za-z0-9_-]/g, '_');
              const ym = new Date().toISOString().slice(0, 7);
              r2Key = `whatsapp/${ctx.sourceId || 'default'}/${ym}/${safeId}_${Date.now()}.${ext}`;
              // Supabase Storage (bucket media); r2_key guarda a chave do arquivo para a limpeza por retenção
              finalUrl = await putMedia(r2Key, buf, mimetype || 'application/octet-stream');
              status = 'stored';
            }
          }
        } else if (!failureReason) {
          failureReason = 'no_media';
        }
      } finally {
        clearTimeout(timer);
      }
    }
  } catch (err: any) {
    failureReason = err?.name === 'AbortError' ? 'timeout' : 'network';
    console.warn('[Webhook][media] falha ao ingerir mídia:', err?.message || err);
  }

  // Atualiza a atividade: R2 substitui o link temporário; senão fica marcada para download manual com peso/motivo
  try {
    const { data: row } = await supabase.from('lead_activities').select('metadata, text').eq('id', ctx.activityId).maybeSingle();
    const meta = { ...((row?.metadata as any) || {}) };
    let text = row?.text ?? ctx.storedText;
    if (status === 'stored' && finalUrl) {
      // Com prefixo: troca o link; sem prefixo (payload sem URL na entrada): acrescenta, senão a tela não acha o arquivo
      text = /^\[media:[^\]]*\]/.test(String(text))
        ? String(text).replace(/^\[media:[^\]]*\]/, `[media:${finalUrl}|${ctx.mediaType}]`)
        : `[media:${finalUrl}|${ctx.mediaType}] ${String(text || '')}`.trim();
      meta.needsManualDownload = false;
      meta.permanentR2Url = finalUrl;
    } else {
      meta.needsManualDownload = true;
      if (sizeBytes) meta.mediaSizeBytes = sizeBytes;
      if (failureReason && failureReason !== 'heavy' && failureReason !== 'history_pending') meta.mediaError = failureReason;
    }
    meta.mediaSizeBytes = sizeBytes ?? meta.mediaSizeBytes;
    if (mimetype) meta.mediaMime = mimetype;
    if (fileName && !meta.fileName) meta.mediaFileName = fileName;
    if (transcription) meta.transcription = transcription;
    if (!finalUrl && tempUrl) meta.tempMediaUrl = tempUrl;
    await supabase.from('lead_activities').update({ metadata: meta, text }).eq('id', ctx.activityId);
  } catch (err) {
    console.warn('[Webhook][media] falha ao atualizar atividade:', err);
  }

  // Registro de controle (whatsapp_media): base do medidor de uso e da limpeza sazonal
  if (ctx.masterId) {
    try {
      const row = {
        master_id: ctx.masterId,
        venue_id: ctx.venueId && /^[0-9a-f-]{36}$/i.test(ctx.venueId) ? ctx.venueId : null,
        source_id: ctx.sourceId || null,
        lead_id: ctx.leadId,
        activity_id: ctx.activityId,
        message_id: ctx.messageIds[ctx.messageIds.length - 1] || null,
        kind: mediaKindOf(ctx.mediaType, mimetype),
        mimetype: mimetype || null,
        file_name: fileName || null,
        size_bytes: sizeBytes ?? null,
        r2_key: r2Key || null,
        public_url: finalUrl || null,
        status,
        failure_reason: status === 'stored' ? null : (failureReason || null),
      };
      const { data: existing } = row.message_id
        ? await supabase.from('whatsapp_media').select('id').eq('master_id', ctx.masterId).eq('message_id', row.message_id).maybeSingle()
        : { data: null as any };
      if (existing?.id) await supabase.from('whatsapp_media').update(row).eq('id', existing.id);
      else await supabase.from('whatsapp_media').insert([row]);
    } catch (err) {
      console.warn('[Webhook][media] falha ao registrar whatsapp_media:', err);
    }
  }
}

/** Mesma regra de public.phone_match_key: sem DDI 55 e sem o 9 extra → DDD + 8 dígitos ('' se não for número BR). */
function phoneMatchKey(p?: string): string {
  let d = String(p || '').replace(/\D/g, '');
  if ((d.length === 12 || d.length === 13) && d.startsWith('55')) d = d.slice(2);
  if (d.length === 11 && d[2] === '9') d = d.slice(0, 2) + d.slice(3);
  return d.length === 10 ? d : '';
}

/** A busca por "últimos 8 dígitos" traz números de outro DDD; aqui confirma o número inteiro quando dá para comparar. */
function isSamePhoneCandidate(candidatePhone: string | undefined, searchPhone: string): boolean {
  const a = phoneMatchKey(candidatePhone);
  const b = phoneMatchKey(searchPhone);
  return a && b ? a === b : true;
}

/** Igualdade estrita: os dois lados preenchidos. Para quando o telefone, sozinho, define quem é a pessoa. */
function isExactPhone(candidatePhone: string | undefined, searchPhone: string): boolean {
  const a = phoneMatchKey(candidatePhone);
  const b = phoneMatchKey(searchPhone);
  if (a || b) return a === b;
  const digits = String(candidatePhone || '').replace(/\D/g, '');
  return digits.length >= 8 && digits === String(searchPhone || '').replace(/\D/g, '');
}

function isLidIdentifier(id?: string): boolean {
  if (!id) return false;
  if (typeof id === 'string' && id.includes('@lid')) return true;
  const digits = String(id).replace(/\D/g, '');
  if (!digits) return false;
  // Mesma regra de src/utils/phoneFormatter.ts: @lid ou 14+ dígitos (número estrangeiro de 11 a 13 dígitos não é LID)
  return digits.length >= 14;
}

function extractRealWhatsAppPhone(msg: any, payload?: any): string {
  const candidates: any[] = [
    msg?.chatid,
    msg?.wa_chatid,
    msg?.chatId,
    msg?.chat,
    payload?.chatid,
    payload?.wa_chatid,
    payload?.chatId,
    msg?.key?.participantPn,
    msg?.key?.remoteJidPn,
    msg?.participantPn,
    msg?.remoteJidPn,
    msg?.senderPhone,
    msg?.phone,
    payload?.phone,
    payload?.senderPhone,
    payload?.sender_phone,
    msg?.sender_phone,
    msg?.sender,
    msg?.from,
    msg?.key?.participant,
    msg?.participant,
    msg?.author,
    payload?.sender,
    payload?.from,
    msg?.key?.remoteJid,
    msg?.remoteJid,
  ];

  for (const c of candidates) {
    if (!c || typeof c !== 'string') continue;
    if (c.includes('@lid')) continue;
    const withoutDevice = c.replace(/:\d+@/, '@');
    const clean = withoutDevice.replace(/@.*$/, '').replace(/\D/g, '');
    if (clean.length >= 10 && clean.length <= 13 && !isLidIdentifier(clean)) {
      return clean;
    }
  }

  for (const c of candidates) {
    if (!c || typeof c !== 'string') continue;
    if (c.includes('@lid')) continue;
    const clean = c.replace(/:\d+@/, '@').replace(/@.*$/, '').replace(/\D/g, '');
    if (clean.length >= 8 && clean.length <= 14 && !isLidIdentifier(clean)) {
      return clean;
    }
  }

  for (const c of candidates) {
    if (!c || typeof c !== 'string') continue;
    const clean = c.replace(/:\d+@/, '@').replace(/@.*$/, '').replace(/\D/g, '');
    if (clean.length >= 8) {
      return clean;
    }
  }

  return '';
}

function extractSenderName(msg: any, payload?: any): string {
  const candidates = [
    msg?.pushName,
    msg?.notifyName,
    msg?.verifiedBizName,
    msg?.senderName,
    msg?.name,
    payload?.pushName,
    payload?.notifyName,
    payload?.verifiedBizName,
    payload?.senderName,
    payload?.name,
    msg?.key?.pushName,
    msg?.authorName,
  ];

  for (const c of candidates) {
    if (typeof c === 'string' && c.trim().length > 0) {
      const trimmed = c.trim();
      if (!/^\d+$/.test(trimmed) && !trimmed.includes('@')) {
        return trimmed;
      }
    }
  }
  return '';
}

// Prévia curta da última mensagem para a lista lateral (mídia vira marcador legível pelo front)
function lastMessagePreview(text: string, mediaUrl?: string, mediaType?: string): string {
  const label: Record<string, string> = { image: '[Foto]', sticker: '[Figurinha]', video: '[Vídeo]', audio: '[Áudio]', document: '[Documento]', vcard: '[Contato]' };
  const base = (text || '').trim();
  const prefix = mediaUrl ? (label[mediaType || ''] || '[Documento]') : (mediaType === 'vcard' ? '[Contato]' : '');
  return `${prefix} ${base}`.trim().slice(0, 200);
}

/**
 * Mensagem no número do Financeiro: grava no lead (ou cliente) mais recente do MESMO Master com o mesmo telefone.
 * Nunca cria lead. Duplicata (mesma origem + messageId) é barrada pelo índice único.
 */
async function recordFinanceMessage(ctx: {
  source: any; msg: any; isFromMe: boolean; isHistory: boolean; text: string; mediaUrl?: string; mediaType: string;
  senderName: string; cleanPhone: string; waMessageId?: string; isForwarded: boolean; messageType?: string | null;
}): Promise<void> {
  const digits = String(ctx.cleanPhone || '').replace(/\D/g, '');
  if (digits.length < 10 || isLidIdentifier(digits)) return;
  let masterId: string | null = ctx.source?.master_id || null;
  if (!masterId && ctx.source?.venue_id) {
    const { data: v } = await supabase.from('venues').select('master_id').eq('id', ctx.source.venue_id).maybeSingle();
    masterId = v?.master_id || null;
  }
  if (!masterId) return;
  const last8 = digits.slice(-8);

  const { data: leadRows } = await supabase
    .from('leads')
    .select('id, phone, master_id, last_message_at')
    .eq('master_id', masterId)
    .ilike('phone', `%${last8}%`)
    .order('last_interaction_at', { ascending: false, nullsFirst: false })
    .limit(20);
  const lead = (leadRows || []).find((l: any) => isSamePhoneCandidate(l.phone, digits)) || null;
  let client: any = null;
  if (!lead) {
    const { data: clientRows } = await supabase
      .from('clients')
      .select('id, payer_phone, master_id')
      .eq('master_id', masterId)
      .ilike('payer_phone', `%${last8}%`)
      .order('updated_at', { ascending: false })
      .limit(20);
    client = (clientRows || []).find((c: any) => isSamePhoneCandidate(c.payer_phone, digits)) || null;
  }
  const targetId: string | null = lead?.id || client?.id || null;
  if (!targetId) {
    console.log(`[Webhook][financeiro] ${digits.slice(0, 4)}*** não é lead/cliente do Master: conversa não registrada.`);
    return;
  }

  const rawTs = Number(ctx.msg?.messageTimestamp || ctx.msg?.timestamp || 0);
  const tsMs = rawTs > 0 ? (rawTs > 1e11 ? rawTs : rawTs * 1000) : 0;
  const iso = tsMs > 0 && tsMs <= Date.now() + 5 * 60 * 1000 ? new Date(tsMs).toISOString() : new Date().toISOString();
  let stored = String(ctx.text || '').trim();
  if (ctx.mediaUrl && !stored.startsWith('[media:')) stored = `[media:${ctx.mediaUrl}|${ctx.mediaType !== 'text' ? ctx.mediaType : 'document'}] ${stored}`.trim();

  const { error } = await insertActivity({
    message_type: ctx.messageType || undefined,
    id: crypto.randomUUID(),
    lead_id: targetId,
    timestamp: iso,
    type: 'contact',
    title: ctx.isFromMe ? 'Mensagem enviada pelo Financeiro (Celular/Web)' : 'Mensagem recebida no Financeiro',
    text: stored || 'Mensagem',
    author_name: ctx.isFromMe ? 'WhatsApp App / Web' : (ctx.senderName || 'Cliente (WhatsApp)'),
    author_id: null,
    author_avatar_url: ctx.isFromMe ? 'whatsapp_brand' : '',
    status: ctx.isFromMe ? 'sent' : 'delivered',
    metadata: {
      messageId: ctx.waMessageId || undefined,
      senderSourceId: ctx.source?.id,
      senderSourceName: ctx.source?.name,
      sourceRole: 'financeiro',
      fromPhone: digits,
      ...(ctx.isForwarded ? { isForwarded: true } : {}),
    },
  });
  if (error) {
    if (error.code !== '23505') console.error('[Webhook][financeiro] erro ao gravar mensagem:', error.message);
    return;
  }
  if (ctx.isHistory) return;
  if (lead) {
    if (new Date(iso).getTime() >= (new Date(lead.last_message_at || 0).getTime() || 0)) {
      await supabase.from('leads').update({
        last_interaction_at: iso,
        last_message_at: iso,
        last_message_direction: ctx.isFromMe ? 'outgoing' : 'incoming',
        last_message_text: lastMessagePreview(ctx.text, ctx.mediaUrl, ctx.mediaType) || null,
        updated_at: new Date().toISOString(),
        // Resposta nossa (sistema, celular ou WhatsApp Web) = tudo antes dela foi visto
        ...(ctx.isFromMe ? { unread_count: 0 } : {}),
      }).eq('id', lead.id);
    }
    if (!ctx.isFromMe) await supabase.rpc('wa_increment_unread', { p_lead: lead.id, p_by: 1 });
  } else {
    await supabase.from('clients').update({ updated_at: new Date().toISOString() }).eq('id', client.id);
  }
}

// ── Tipo da mensagem (primeira coisa verificada) ─────────────────────────────────────────
// Vem da marcação do WhatsApp (messageType da UAZAPI ou a chave da mensagem no formato Baileys),
// nunca do formato do arquivo. Vai para lead_activities.message_type e decide o resto do processamento.
export type WaMessageType =
  | 'text' | 'image' | 'video' | 'gif' | 'audio' | 'voice' | 'document' | 'sticker' | 'contact'
  | 'location' | 'reaction' | 'poll' | 'edit' | 'revoke' | 'button_reply' | 'unknown';

function classifyWhatsAppType(msg: any, payload: any): WaMessageType | null {
  const raw = String(msg?.messageType || msg?.type || payload?.messageType || '').toLowerCase().replace(/[^a-z]/g, '');
  const content = (msg?.content && typeof msg.content === 'object') ? msg.content : {};
  const isPtt = Boolean(content.PTT ?? content.ptt ?? msg?.ptt ?? (String(msg?.mediaType || '').toLowerCase() === 'ptt'));
  const isGif = Boolean(content.gifPlayback ?? content.GifPlayback ?? msg?.gifPlayback);
  if (raw) {
    if (raw.includes('sticker')) return 'sticker';
    if (raw.includes('reaction')) return 'reaction';
    if (raw.includes('protocol') || raw.includes('revoke')) return 'revoke';
    if (raw.includes('edited') || raw === 'editmessage') return 'edit';
    if (raw.includes('poll')) return 'poll';
    if (raw.includes('location')) return 'location';
    if (raw.includes('contact') || raw.includes('vcard')) return 'contact';
    if (raw.includes('ptt') || raw.includes('voice')) return 'voice';
    if (raw.includes('audio')) return isPtt ? 'voice' : 'audio';
    if (raw.includes('ptv')) return 'video';
    if (raw.includes('video')) return isGif ? 'gif' : 'video';
    if (raw.includes('image')) return 'image';
    if (raw.includes('document')) return 'document';
    if (raw.includes('buttonsresponse') || raw.includes('listresponse') || raw.includes('templatebuttonreply')) return 'button_reply';
    if (raw === 'conversation' || raw.includes('extendedtext') || raw === 'text' || raw === 'chat') return 'text';
  }
  const m = (msg?.message && typeof msg.message === 'object') ? msg.message : null;
  if (m) {
    const inner = m.viewOnceMessage?.message || m.viewOnceMessageV2?.message || m.ephemeralMessage?.message || m;
    if (inner.stickerMessage) return 'sticker';
    if (inner.reactionMessage) return 'reaction';
    if (inner.protocolMessage) return 'revoke';
    if (inner.editedMessage) return 'edit';
    if (inner.pollCreationMessage || inner.pollCreationMessageV3 || inner.pollUpdateMessage) return 'poll';
    if (inner.locationMessage || inner.liveLocationMessage) return 'location';
    if (inner.contactMessage || inner.contactsArrayMessage) return 'contact';
    if (inner.audioMessage) return inner.audioMessage.ptt ? 'voice' : 'audio';
    if (inner.videoMessage) return inner.videoMessage.gifPlayback ? 'gif' : 'video';
    if (inner.imageMessage) return 'image';
    if (inner.documentMessage || inner.documentWithCaptionMessage) return 'document';
    if (inner.buttonsResponseMessage || inner.listResponseMessage || inner.templateButtonReplyMessage) return 'button_reply';
    if (inner.conversation || inner.extendedTextMessage) return 'text';
  }
  return null; // sem marcação: o banco estima (message_type_estimated)
}

/**
 * Grava a mensagem com o tipo. Se o banco ainda não tem a coluna message_type (migração pendente),
 * grava sem ela: nunca perder mensagem por causa da coluna nova.
 */
/* ───────────── Parceiros: colaboradores e fornecedores do Master ─────────────
 * Quem é colaborador ou fornecedor cadastrado (Central de Contatos, mesmo Master) conversa num funil próprio do pós-venda,
 * qualquer que seja o número que recebeu a mensagem. Só os números do pós-venda podem responder. Nada existente é movido. */
const PARTNER_FUNNEL_NAME = 'Colaboradores e Fornecedores';
const PARTNER_STAGES = [
  { id: 'new_lead', name: 'Entrada', color: '#3B82F6', isFixed: true, order: 0 },
  { id: 'parceiro_colaborador', name: 'Colaboradores', color: '#06B6D4', order: 1 },
  { id: 'parceiro_fornecedor', name: 'Fornecedores', color: '#F59E0B', order: 2 },
];

async function findPartnerContact(masterId: string, phone: string): Promise<{ role: 'colaborador' | 'fornecedor'; name: string } | null> {
  const digits = phone.replace(/\D/g, '');
  if (!masterId || digits.length < 8) return null;
  const { data } = await supabase
    .from('contacts')
    .select('name, primary_phone, secondary_phone, is_supplier, is_collaborator')
    .eq('master_id', masterId)
    .is('deleted_at', null)
    .or('is_supplier.eq.true,is_collaborator.eq.true')
    .or(`primary_phone.ilike.%${digits.slice(-4)}%,secondary_phone.ilike.%${digits.slice(-4)}%`)
    .limit(50);
  const hit = (data || []).find((c: any) => isExactPhone(c.primary_phone, phone) || isExactPhone(c.secondary_phone, phone));
  if (!hit) return null;
  return { role: hit.is_collaborator ? 'colaborador' : 'fornecedor', name: hit.name };
}

/** Funil de parceiros da unidade (criado na primeira vez). Só os números do pós-venda ficam liberados para envio. */
async function ensurePartnerFunnel(masterId: string, venueId: string): Promise<{ id: string; row: any } | null> {
  const { data: funnels } = await supabase.from('commercial_funnels').select('id, name, is_post_sale, category, stages, is_entry_stage_active, venue_id, master_id, duplicate_rule_config')
    .eq('master_id', masterId).eq('venue_id', venueId).eq('name', PARTNER_FUNNEL_NAME).limit(1);
  const { data: srcs } = await supabase.from('sources').select('id, funnel_id').eq('master_id', masterId);
  const { data: ps } = await supabase.from('commercial_funnels').select('id, post_sale_channels').eq('master_id', masterId).eq('is_post_sale', true).neq('name', PARTNER_FUNNEL_NAME);
  const psIds = new Set((ps || []).map((f: any) => f.id));
  const psSources = new Set<string>();
  (ps || []).forEach((f: any) => (Array.isArray(f.post_sale_channels) ? f.post_sale_channels : []).forEach((ch: any) => ch?.instanceId && psSources.add(ch.instanceId)));
  (srcs || []).forEach((x: any) => { if (x.funnel_id && psIds.has(x.funnel_id)) psSources.add(x.id); });
  const blocked = (srcs || []).map((x: any) => x.id).filter((id: string) => !psSources.has(id));

  let row: any = funnels?.[0];
  if (!row) {
    const id = crypto.randomUUID();
    const insert = {
      id, name: PARTNER_FUNNEL_NAME, category: 'Pós-Venda', description: 'Conversas com colaboradores e fornecedores. Só os números do pós-venda respondem.',
      venue_id: venueId, master_id: masterId, is_post_sale: true, stages: PARTNER_STAGES, stages_count: PARTNER_STAGES.length,
      is_entry_stage_active: false, badge: 'Parceiros', badge_color: '#06B6D4', icon: 'users',
      duplicate_rule_config: { _sendDisabledSourceIds: blocked },
    };
    const { error } = await supabase.from('commercial_funnels').insert(insert);
    if (error) { console.warn('[Webhook][parceiros] não criou o funil:', error.message); return null; }
    return { id, row: insert };
  }
  const current = JSON.stringify(((row.duplicate_rule_config || {}) as any)._sendDisabledSourceIds || []);
  if (current !== JSON.stringify(blocked)) {
    await supabase.from('commercial_funnels').update({ duplicate_rule_config: { ...(row.duplicate_rule_config || {}), _sendDisabledSourceIds: blocked } }).eq('id', row.id);
  }
  return { id: row.id, row };
}

async function insertActivity(record: Record<string, any>) {
  const first = await supabase.from('lead_activities').insert([record]);
  if (first.error && /message_type/i.test(String(first.error.message || '')) && 'message_type' in record) {
    const { message_type: _omit, ...rest } = record;
    return supabase.from('lead_activities').insert([rest]);
  }
  return first;
}

/** Tipo de mídia gravado em [media:url|tipo] a partir do tipo da mensagem. */
function mediaTypeOfMessageType(t: WaMessageType | null): string | null {
  switch (t) {
    case 'image': return 'image';
    case 'video': case 'gif': return 'video';
    case 'audio': case 'voice': return 'audio';
    case 'document': return 'document';
    case 'sticker': return 'sticker';
    case 'contact': return 'vcard';
    default: return null;
  }
}

// ── Recibos (messages_update): entregue/lido/falha, sem nunca regredir ─────────────────────
const RECEIPT_RANK: Record<string, number> = { pending: 0, sending: 0, sent: 1, delivered: 2, read: 3 };
function receiptStatusOf(raw: unknown): 'sent' | 'delivered' | 'read' | 'failed' | null {
  const v = String(raw ?? '').toLowerCase().trim();
  if (!v) return null;
  if (['read', 'readself', 'played', 'viewed', '4', '5', 'read_ack'].includes(v) || v.includes('read') || v.includes('play')) return 'read';
  if (['delivered', 'delivery', 'delivery_ack', '3', 'received'].includes(v) || v.includes('deliver')) return 'delivered';
  if (['sent', 'server', 'server_ack', '2'].includes(v)) return 'sent';
  if (['failed', 'error', 'expired', 'canceled', 'cancelled'].includes(v)) return 'failed';
  return null;
}

/** Atualiza o status das mensagens citadas no recibo. Ids saneados (entram em filtro). */
async function applyReceipts(payload: any): Promise<number> {
  const items: any[] = ([] as any[]).concat(
    Array.isArray(payload?.messages) ? payload.messages : [],
    Array.isArray(payload?.data) ? payload.data : [],
    Array.isArray(payload?.updates) ? payload.updates : [],
    payload?.message && !Array.isArray(payload.message) ? [payload.message] : [],
    payload?.data && !Array.isArray(payload.data) ? [payload.data] : [],
    // UAZAPI: { EventType: 'messages_update', event: { MessageIDs: [...], Type: 'read' | '' }, state: 'Read' | 'Delivered' }
    payload?.event && typeof payload.event === 'object' && !Array.isArray(payload.event) ? [payload.event] : [],
  );
  if (items.length === 0) items.push(payload);
  // Ids gravados vêm como "dono:ID" (dono = número da instância); o recibo traz só o ID curto.
  const owner = String(payload?.owner || payload?.event?.owner || '').replace(/\D/g, '');
  let changed = 0;
  for (const it of items) {
    // Primeiro valor reconhecível (o recibo de entregue chega com Type vazio e state 'Delivered').
    const status = [it?.status, it?.state, it?.Type, it?.type, it?.update?.status, payload?.state, payload?.status]
      .map(receiptStatusOf).find(Boolean) || null;
    if (!status) continue;
    const ids = ([] as unknown[]).concat(
      it?.messageid, it?.messageId, it?.id, it?.key?.id,
      Array.isArray(it?.MessageIDs) ? it.MessageIDs : [], Array.isArray(it?.messageIds) ? it.messageIds : [],
    ).map(safeMessageId).filter(Boolean) as string[];
    const variants = ids.flatMap(x => {
      const short = x.includes(':') ? x.split(':').pop() as string : x;
      return [x, short, owner ? `${owner}:${short}` : short];
    });
    for (const id of Array.from(new Set(variants))) {
      const { data: rows } = await supabase
        .from('lead_activities')
        .select('id, status')
        .or(`metadata->>messageId.eq.${id},metadata->>message_id.eq.${id}`)
        .limit(5);
      for (const r of rows || []) {
        const cur = String(r.status || 'sent');
        const upgrade = status === 'failed'
          ? (cur === 'sent' || cur === 'pending' || cur === 'sending')
          : (RECEIPT_RANK[status] ?? 0) > (RECEIPT_RANK[cur] ?? (cur === 'failed' ? -1 : 0));
        if (!upgrade) continue;
        const { error } = await supabase.from('lead_activities').update({ status }).eq('id', r.id);
        if (!error) changed++;
      }
    }
  }
  return changed;
}

// ── Pausa geral de mensagens (chave remota `whatsapp_messaging` em system_feature_flags) ──
// Cache curto em memoria para nao consultar o banco a cada evento (cota do Supabase).
let pauseCache = { paused: false, at: 0 };
async function isMessagingPausedServer(): Promise<boolean> {
  if (Date.now() - pauseCache.at < 15_000) return pauseCache.paused;
  try {
    const { data, error } = await supabase
      .from('system_feature_flags')
      .select('status')
      .eq('feature_id', 'whatsapp_messaging')
      .maybeSingle();
    if (!error) pauseCache = { paused: data?.status === 'disabled' || data?.status === 'coming_soon', at: Date.now() };
    else pauseCache = { ...pauseCache, at: Date.now() };
  } catch {
    pauseCache = { ...pauseCache, at: Date.now() };
  }
  return pauseCache.paused;
}

/**
 * Dados do anúncio (Meta "clique para o WhatsApp") em qualquer lugar do pacote. Guardados na mensagem para o
 * rastreamento futuro. Só texto e links (nunca imagem em base64 no banco).
 */
/** Guarda uma cópia da imagem do anúncio no nosso armazenamento (o link do Facebook/Instagram expira). */
async function persistAdImage(ad: Record<string, string>, sourceId: string | undefined, messageId: string): Promise<string | undefined> {
  const src = ad.originalImageUrl || ad.thumbnailUrl;
  if (!src || !storageConfigured()) return undefined;
  try {
    const url = new URL(src);
    // só imagens servidas pela Meta (nunca um endereço arbitrário vindo do pacote)
    if (url.protocol !== 'https:' || !/(\.fbcdn\.net|\.cdninstagram\.com|\.facebook\.com)$/i.test(url.hostname)) return undefined;
    const res = await fetch(url, { signal: AbortSignal.timeout(6000) });
    const type = String(res.headers.get('content-type') || '').split(';')[0];
    if (!res.ok || !type.startsWith('image/')) return undefined;
    const buf = Buffer.from(await res.arrayBuffer());
    if (!buf.length || buf.length > 5 * 1024 * 1024) return undefined;
    const key = `whatsapp/${sourceId || 'default'}/ads/${messageId.replace(/[^A-Za-z0-9_-]/g, '_')}.${type.split('/')[1].replace(/[^a-z0-9]/gi, '') || 'jpg'}`;
    return await putMedia(key, buf, type);
  } catch (e: any) {
    console.warn('[Webhook][anuncio] imagem não salva:', e?.message || e);
    return undefined;
  }
}

function findAdReferral(node: unknown, depth = 0): Record<string, string> | null {
  if (!node || depth > 7) return null;
  if (typeof node === 'string') {
    if (node.length < 2 || node[0] !== '{' || !node.includes('externalAdReply')) return null;
    try { return findAdReferral(JSON.parse(node), depth + 1); } catch { return null; }
  }
  if (typeof node !== 'object') return null;
  const o = node as Record<string, any>;
  const ad = o.externalAdReply || o.ctwaContext || o.referral || o.adReply || (o.ctwaClid || o.ctwa_clid ? o : null);
  if (ad && typeof ad === 'object') {
    const out: Record<string, string> = {};
    // a UAZAPI manda "sourceURL", "sourceID", "thumbnailURL"; o formato da Meta usa source_url, headline, image_url...: lê sem depender de caixa ou sublinhado
    const norm = (k: string) => k.toLowerCase().replace(/[_-]/g, '');
    const byLower = new Map(Object.entries(ad as Record<string, unknown>).map(([k, v]) => [norm(k), v]));
    const ALIAS: Record<string, string[]> = {
      title: ['title', 'headline'], body: ['body'], sourceUrl: ['sourceurl'], sourceId: ['sourceid', 'adid'], sourceType: ['sourcetype'], sourceApp: ['sourceapp'],
      mediaType: ['mediatype'], mediaUrl: ['mediaurl'], thumbnailUrl: ['thumbnailurl', 'thumburl'], originalImageUrl: ['originalimageurl', 'imageurl'], videoUrl: ['videourl'],
      ctwaClid: ['ctwaclid'], description: ['description'],
    };
    const onlyClid = ad === o; // chave solta no pacote: só o identificador do clique, nunca campos genéricos da mensagem
    for (const [key, names] of Object.entries(ALIAS)) {
      if (onlyClid && key !== 'ctwaClid') continue;
      for (const n of names) {
        const v = byLower.get(n);
        if ((typeof v === 'string' || typeof v === 'number') && String(v).length > 0 && String(v).length < 3000) { out[key] = String(v); break; }
      }
    }
    if (Object.keys(out).length) return out;
  }
  for (const v of Object.values(o)) {
    const found = findAdReferral(v, depth + 1);
    if (found) return found;
  }
  return null;
}

/** Anúncio que ninguém reconheceu: guarda as chaves cruas (curtas) para diagnóstico, nunca o pacote inteiro. */
function findRawAd(node: unknown, depth = 0): Record<string, string> | null {
  if (!node || typeof node !== 'object' || depth > 6) return null;
  for (const [k, v] of Object.entries(node as Record<string, unknown>)) {
    if (/externalAdReply|ctwa|adReply|referral/i.test(k) && v && typeof v === 'object') {
      const out: Record<string, string> = {};
      for (const [kk, vv] of Object.entries(v as Record<string, unknown>).slice(0, 25)) out[kk] = typeof vv === 'object' ? '[objeto]' : String(vv).slice(0, 160);
      return out;
    }
    const found = findRawAd(v, depth + 1);
    if (found) return found;
  }
  return null;
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  // Servidor a servidor: sem CORS (navegador nenhum precisa chamar este endereço)

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  if (req.method === 'GET') {
    return res.status(200).json({ status: 'active', message: 'F5 System UAZAPI Webhook Endpoint' });
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Método não permitido. Use POST.' });
  }

  // Chamada interna do reprocessamento (/api/whatsapp-replay): credencial própria (CRON_SECRET).
  const isInternalReplay = Boolean(CRON_SECRET) && safeEqual(String(req.headers['x-f5-internal'] || ''), CRON_SECRET);

  // Segredo do webhook (ver WEBHOOK_SECRET acima)
  if (WEBHOOK_SECRET && !isInternalReplay) {
    const provided = String((req.query as any)?.k || '');
    if (!safeEqual(provided, WEBHOOK_SECRET)) {
      if (ENFORCE_SECRET) return res.status(401).json({ error: 'Não autorizado.' });
      console.warn('[UAZAPI Webhook] Chamada sem o segredo do webhook (instância ainda não reconfigurada?).');
    }
  }

  // Caixa de entrada (whatsapp_inbox): id do registro bruto deste evento, para marcar done/error ao final.
  // No reprocessamento (/api/whatsapp-replay) o id vem no header e nenhum registro novo é criado (só vale na chamada interna).
  let inboxId: string | null = isInternalReplay ? ((req.headers['x-f5-inbox-id'] as string) || null) : null;
  let heldByLimit = false;
  let inboxMasterId: string | null = null;
  // Mídias para baixar e salvar no R2 DEPOIS de responder (a UAZAPI não reenvia evento que demora/falha)
  const mediaJobs: Array<() => Promise<void>> = [];
  const runMediaJobs = async () => {
    for (const job of mediaJobs) {
      try { await job(); } catch (err: any) { console.warn('[Webhook][media] falha na fila:', err?.message || err); }
    }
  };
  // Avisos de mensagem recebida para o webhook dos agentes de IA (roda DEPOIS de responder; nunca no replay nem no histórico)
  const agentJobs: Array<() => Promise<void>> = [];
  const queueAgentNotify = (masterId: string | null | undefined, leadId: string, activityId: string, fromMe: boolean, history: boolean) => {
    if (fromMe || history || isInternalReplay || !masterId) return;
    agentJobs.push(() => notifyAgents({ masterId, leadId, activityId }));
  };
  let inboxSourceId: string | null = null;

  // 2. Processamento assíncrono antes de encerrar a resposta no serverless
  try {
    const payload = req.body;
    if (!payload) {
      return res.status(200).json({ success: true, empty: true });
    }

    const eventType = (payload.EventType || payload.event || payload.type || '').toString().toLowerCase();
    // Token só com caracteres seguros: ele entra em filtros .or() (um valor com vírgula casaria com qualquer origem)
    const instanceToken = safeToken(payload.token || (req.headers['token'] as string));
    const instanceName = payload.instanceName || payload.instance;

    console.log(`[UAZAPI Webhook] Evento recebido: ${eventType} | Instância: ${instanceName || maskToken(instanceToken)}`);

    // Número do Fiore (instância própria da F5): nunca entra no fluxo de origens/leads dos clientes.
    const fioreInst = instanceToken ? await findFioreInstance(instanceToken) : null;

    // ── 1. TRATAMENTO DE STATUS DE CONEXÃO (100% REATIVO VIA PUSH - ZERO POLLING) ───
    if (
      eventType === 'connection' || 
      eventType === 'connection.update' || 
      eventType === 'status' || 
      eventType === 'instance.status' ||
      eventType.includes('connection')
    ) {
      const rawStatus = (
        payload.status || 
        payload.state || 
        payload.data?.status || 
        payload.data?.state || 
        payload.event?.state || 
        (payload.connected === true ? 'connected' : payload.connected === false ? 'disconnected' : '')
      );

      const statusNormalized = typeof rawStatus === 'string' ? rawStatus.toLowerCase() : '';
      const isConnected = statusNormalized === 'connected' || statusNormalized === 'open';
      const isDisconnected = statusNormalized === 'disconnected' || statusNormalized === 'close' || statusNormalized === 'hibernated';

      console.log(`[UAZAPI Webhook Connection] Token: ${maskToken(instanceToken)} | Status bruto: ${rawStatus} (Conectado: ${isConnected})`);

      if (fioreInst) {
        if (isConnected || isDisconnected) {
          const ph = String(payload.phone || payload.owner || payload.data?.phone || '').replace(/\D/g, '');
          await supabase.from('fiore_instances').update({ status: isConnected ? 'connected' : 'disconnected', ...(ph ? { phone: ph } : {}), updated_at: new Date().toISOString() }).eq('id', fioreInst.id);
        }
        return res.status(200).json({ success: true, connection: true, fiore: true });
      }
      // Só pelo token (a UAZAPI sempre envia): pelo nome, uma origem homônima de outro Master teria o status trocado.
      if (instanceToken) {
        const query = supabase.from('sources').select('id, configuration, status')
          .or(`whatsapp_instance_id.eq.${instanceToken},configuration->>token.eq.${instanceToken},configuration->>instanceToken.eq.${instanceToken}`);

        const { data: matchedSources, error: findErr } = await query;
        if (!findErr && matchedSources && matchedSources.length > 0) {
          for (const src of matchedSources) {
            const currentConfig = (src.configuration as any) || {};
            const phone = payload.phone || payload.owner || payload.data?.phone || currentConfig.connectedPhone;
            const profileName = payload.profileName || payload.data?.profileName || currentConfig.connectedProfileName;
            const avatar = payload.profilePicUrl || payload.avatar || payload.data?.profilePicUrl || currentConfig.connectedAvatar;

            const updatedConfig = {
              ...currentConfig,
              connectionStatus: isConnected ? 'connected' : (isDisconnected ? 'disconnected' : currentConfig.connectionStatus),
              isConnected: isConnected ? true : (isDisconnected ? false : currentConfig.isConnected),
              ...(isConnected || isDisconnected ? { sessionPaused: statusNormalized === 'hibernated' } : {}),
              ...(phone ? { connectedPhone: String(phone).replace(/\D/g, '') } : {}),
              ...(profileName ? { connectedProfileName: profileName } : {}),
              ...(avatar ? { connectedAvatar: avatar } : {}),
            };

            // Reconexão dá outro id ao número no servidor: guarda o atual, senão a ligação não abre
            if (isConnected && currentConfig.inbox_id) {
              const me: any = await fetch(`${UAZAPI_BASE_URL}/access/me`, { signal: AbortSignal.timeout(5_000), headers: { token: instanceToken } })
                .then(r => (r.ok ? r.json() : null)).catch(() => null);
              const inboxId = String(me?.inbox_id || me?.inboxes?.[0]?.inbox_id || '');
              if (/^[A-Za-z0-9_-]{4,80}$/.test(inboxId)) Object.assign(updatedConfig, { inbox_id: inboxId });
            }

            const save = (configuration: Record<string, unknown>) => supabase
              .from('sources')
              .update({
                configuration,
                status: isConnected ? 'active' : src.status,
                updated_at: new Date().toISOString(),
              })
              .eq('id', src.id);
            const { error: saveErr } = await save(updatedConfig);
            if (saveErr?.code === '23505') {
              // telefone já conectado em outra instância: grava só o status, sem o telefone
              console.warn(`[UAZAPI Webhook] Origem ${src.id}: número já conectado em outra instância.`);
              await save({ ...updatedConfig, connectedPhone: currentConfig.connectedPhone || '' });
            }

            console.log(`[UAZAPI Webhook] Origem ${src.id} atualizada com status: ${updatedConfig.connectionStatus}`);
          }
        }
      }
      // Responde sempre: sem resposta a função fica pendurada até o timeout e a UAZAPI reenvia o evento.
      return res.status(200).json({ success: true, connection: true });
    }

    // ── PAUSA GERAL DE MENSAGENS (chave remota whatsapp_messaging) ────────────
    // Conexao/status (acima) continua funcionando; qualquer mensagem e descartada com 200 (nada e gravado).
    if (await isMessagingPausedServer()) {
      console.log(`[UAZAPI Webhook] Mensagens pausadas (whatsapp_messaging). Evento ${eventType} descartado.`);
      return res.status(200).json({ success: true, paused: true });
    }

    // ── 1.4 RECIBOS (entregue / lido / falha) ─────────────────────────────────
    if (eventType === 'messages_update' || eventType === 'messages.update' || eventType === 'message_update' || eventType.includes('receipt')) {
      const changed = await applyReceipts(payload);
      return res.status(200).json({ success: true, receipts: changed });
    }

    // ── 1.5 HISTÓRICO (sincronização de pareamento / history-sync) ───────────
    // Só mensagens (`event: "messages"`) são importadas; lotes de chats/status apenas registram progresso.
    const isHistory = eventType === 'history';
    if (isHistory && String(payload.event || '').toLowerCase() !== 'messages') {
      console.log(`[Webhook][history] lote ${payload.batchNumber ?? '?'}/${payload.batchTotal ?? '?'} evento=${payload.event} status=${payload.batchHistoryStatus ?? '-'} request=${payload.request_id ?? '-'}`);
      return res.status(200).json({ success: true, history: payload.event || 'ignored' });
    }

    // ── 2. PROCESSAMENTO DE MENSAGENS RECEBIDAS ──────────────────────────────
    if (eventType === 'messages' || eventType === 'messages.upsert' || !eventType || isHistory) {
      // Grava o evento bruto antes de processar (histórico fica de fora: lotes grandes e reimportáveis).
      // Falha ao gravar (ex.: tabela ainda não migrada) não impede o processamento.
      if (!inboxId && !isHistory) {
        const firstMsg = Array.isArray(payload.messages) ? payload.messages[0] : Array.isArray(payload.data) ? payload.data[0] : (payload.message || payload);
        const firstMsgId = safeMessageId(firstMsg?.key?.id || firstMsg?.id || firstMsg?.messageid || payload?.messageId) || null;
        const { data: inboxRow } = await supabase
          .from('whatsapp_inbox')
          .insert([{ instance_token: instanceToken || null, event_type: eventType || null, message_id: firstMsgId ? String(firstMsgId) : null, payload }])
          .select('id')
          .maybeSingle();
        inboxId = inboxRow?.id || null;
      }

      const messagesList = Array.isArray(payload.messages)
        ? payload.messages 
        : Array.isArray(payload.data) 
          ? payload.data 
          : [payload.message || payload];

      for (const msg of messagesList) {
        if (!msg) continue;

        // REGRA DE OURO: Ignora mensagens originadas pela própria API para não duplicar
        if (msg.wasSentByApi === true || payload.wasSentByApi === true) continue;

        // Verifica se foi enviado externamente pelo celular/WhatsApp Web (fromMe: true)
        const isFromMe = Boolean(
          msg.fromMe === true || msg.fromMe === 'true' || msg.fromMe === 1 ||
          msg.key?.fromMe === true || msg.key?.fromMe === 'true' || msg.key?.fromMe === 1 ||
          payload.fromMe === true || payload.fromMe === 'true' || payload.fromMe === 1 ||
          payload.key?.fromMe === true || payload.key?.fromMe === 'true' || payload.key?.fromMe === 1 ||
          msg.direction === 'outgoing' || msg.direction === 'outbound' ||
          payload.direction === 'outgoing' || payload.direction === 'outbound' ||
          msg.sender === 'me' || msg.source === 'fromMe' ||
          payload.event === 'message.sent' || payload.event === 'messages.sent'
        );

        // Detecta se a mensagem foi encaminhada (mensagem de terceiro repassada pelo contato)
        const isForwarded = Boolean(
          msg.isForwarded === true || msg.isForwarded === 'true' ||
          msg.contextInfo?.isForwarded === true || msg.contextInfo?.isForwarded === 'true' ||
          msg.content?.contextInfo?.isForwarded === true || msg.content?.contextInfo?.isForwarded === 'true' ||
          msg.message?.extendedTextMessage?.contextInfo?.isForwarded === true ||
          msg.message?.imageMessage?.contextInfo?.isForwarded === true ||
          msg.message?.videoMessage?.contextInfo?.isForwarded === true ||
          msg.message?.documentMessage?.contextInfo?.isForwarded === true
        );

        // REGRA CRÍTICA: Ignora mensagens de grupos (@g.us), canais (@newsletter) e status broadcast
        const remoteJid = msg.key?.remoteJid || msg.remoteJid || msg.from || msg.to || msg.chat || msg.chatid || '';
        const isGroup = msg.isGroup === true || payload.isGroup === true || remoteJid.includes('@g.us') || remoteJid.includes('@newsletter') || remoteJid.includes('@broadcast') || remoteJid === 'status@broadcast';
        if (isGroup) continue;

        // Extrai telefone: se fromMe=true pega destinatário (chatid/to), se false pega remetente
        let cleanPhone = '';
        if (isFromMe) {
          const rawChat = msg.chatid || msg.chatId || msg.to || msg.recipient || remoteJid || '';
          cleanPhone = rawChat.replace(/:\d+.*$/, '').replace(/:\d+@/, '@').replace(/@.*$/, '').replace(/\D/g, '');
        } else {
          cleanPhone = extractRealWhatsAppPhone(msg, payload);
          if (!cleanPhone && remoteJid) {
            cleanPhone = remoteJid.replace(/:\d+.*$/, '').replace(/:\d+@/, '@').replace(/@.*$/, '').replace(/\D/g, '');
          }
        }

        if (!cleanPhone || cleanPhone.length < 8) continue;

        const senderName = isFromMe ? 'WhatsApp App / Web' : (extractSenderName(msg, payload) || 'Cliente (WhatsApp)');

        // 1º passo: o TIPO da mensagem (marcação do WhatsApp). O restante se apoia nele.
        const messageType = classifyWhatsAppType(msg, payload);

        // Extrai conteúdo do texto e mídias
        let text = '';
        let mediaUrl = msg.fileURL || msg.mediaUrl || msg.file || payload?.fileURL || payload?.mediaUrl || undefined;
        let mediaType = 'text';
        let vcardData: { contactName: string; contactPhone: string; vcard?: string } | null = null;

        const rawMime = String(msg.mimetype || msg.mime || payload?.mimetype || payload?.mime || '').toLowerCase();
        const msgType = String(msg.messageType || msg.type || payload?.messageType || '').toLowerCase();
        // Tipo vem da marcação do webhook (messageType). Figurinha primeiro: o mimetype dela é image/webp.
        if (msgType.includes('sticker')) {
          mediaType = 'sticker';
          text = 'Figurinha';
        } else if (msgType.includes('image') || rawMime.startsWith('image/')) {
          mediaType = 'image';
          text = msg.text || msg.caption || 'Foto';
        } else if (msgType.includes('video') || msgType.includes('ptv') || rawMime.startsWith('video/')) {
          mediaType = 'video';
          text = msg.text || msg.caption || 'Vídeo';
        } else if (msgType.includes('audio') || msgType.includes('myaudio') || msgType.includes('ptt') || msgType.includes('voice') || rawMime.startsWith('audio/')) {
          mediaType = 'audio';
          text = 'Mensagem de voz';
        } else if (msgType.includes('document') || rawMime.startsWith('application/') || rawMime.startsWith('text/')) {
          mediaType = 'document';
          text = msg.fileName ? `Documento: ${msg.fileName}` : (msg.text || 'Documento');
        } else if (msgType.includes('sticker')) {
          mediaType = 'sticker';
          text = 'Figurinha';
        } else if (
          msgType.includes('contact') || msgType.includes('vcard') ||
          Boolean(msg.content?.displayName || msg.content?.vcard || msg.message?.contactMessage || msg.message?.contactsArrayMessage) ||
          (typeof msg.text === 'string' && (msg.text.includes('BEGIN:VCARD') || /(?:^|\n)(?:Phone|Telefone|Tel|Celular)(?:\s*\([^)]*\))?\s*:\s*\+?\d+/i.test(msg.text)))
        ) {
          mediaType = 'vcard';
          const cm = msg.content || msg.message?.contactMessage || msg.message?.contactsArrayMessage?.contacts?.[0] || msg;
          const rawVcard = cm?.vcard || msg.vcard || (typeof msg.text === 'string' && msg.text.includes('BEGIN:VCARD') ? msg.text : '');
          let cName = cm?.displayName || cm?.name || msg.contactName || '';
          let cPhone = (cm?.phone || cm?.phoneNumber || msg.contactPhone || msg.phone || '').replace(/\D/g, '');

          if (rawVcard) {
            if (!cName) cName = rawVcard.match(/FN:(.+)/i)?.[1]?.trim() || '';
            if (!cPhone) {
              const waid = rawVcard.match(/waid=(\d+)/i)?.[1];
              const tel = rawVcard.match(/TEL[^:]*:(.+)/i)?.[1]?.replace(/\D/g, '');
              cPhone = waid || tel || '';
            }
          }

          if (!cName || !cPhone) {
            const rawT = typeof msg.text === 'string' ? msg.text : '';
            const phoneLabelRegex = /(?:^|\n)(?:Phone|Telefone|Tel|Celular)(?:\s*\([^)]*\))?\s*:\s*(\+?\d[\d\s-]*\d|\d+)/i;
            const pMatch = rawT.match(phoneLabelRegex);
            if (pMatch && !cPhone) cPhone = pMatch[1].replace(/\D/g, '');
            if (!cName && rawT) {
              const lines = rawT.split('\n').map((l: string) => l.trim()).filter(Boolean);
              cName = lines.find((l: string) => !phoneLabelRegex.test(l) && !l.toLowerCase().startsWith('phone') && !l.toLowerCase().startsWith('tel')) || '';
            }
          }

          cName = cName || 'Contato';
          text = `Contato: ${cName}${cPhone ? ` (${cPhone})` : ''}`;
          vcardData = { contactName: cName, contactPhone: cPhone, vcard: rawVcard };
        }

        // Se o texto vier como JSON em string contendo URL/caption da UAZAPI
        const candidateRaw = typeof msg.text === 'string' ? msg.text : typeof msg.body === 'string' ? msg.body : typeof msg.content === 'string' ? msg.content : '';
        if (candidateRaw && candidateRaw.startsWith('{') && (candidateRaw.includes('URL') || candidateRaw.includes('mimetype') || candidateRaw.includes('caption'))) {
          try {
            const parsed = JSON.parse(candidateRaw);
            const foundUrl = parsed.URL || parsed.url || parsed.fileURL || parsed.mediaUrl;
            if (foundUrl) mediaUrl = foundUrl;
            const parsedMime = String(parsed.mimetype || parsed.mime || '').toLowerCase();
            if (mediaType === 'sticker' || candidateRaw.includes('stickerMessage')) mediaType = 'sticker';
            else if (parsedMime.includes('image') || candidateRaw.includes('imageMessage')) mediaType = 'image';
            else if (parsedMime.includes('video') || candidateRaw.includes('videoMessage')) mediaType = 'video';
            else if (parsedMime.includes('audio') || candidateRaw.includes('audioMessage')) mediaType = 'audio';
            else if (parsedMime.includes('document') || candidateRaw.includes('documentMessage')) mediaType = 'document';
            if (parsed.caption) text = parsed.caption;
            else if (parsed.text) text = parsed.text;
          } catch {
            // mantém candidateRaw se não for JSON válido
          }
        }

        if (typeof msg.text === 'string' && msg.text.trim() && mediaType !== 'vcard') {
          text = msg.text;
        } else if (typeof msg.body === 'string' && msg.body.trim()) {
          text = msg.body;
        } else if (typeof msg.content === 'string' && msg.content.trim()) {
          text = msg.content;
        } else if (typeof msg.conversation === 'string' && msg.conversation.trim()) {
          text = msg.conversation;
        } else if (msg.message) {
          const m = msg.message;
          if (typeof m === 'string') text = m;
          else if (m.conversation) text = m.conversation;
          else if (m.extendedTextMessage?.text) text = m.extendedTextMessage.text;
          else if (m.imageMessage) {
            mediaType = 'image';
            text = m.imageMessage.caption || text || 'Foto';
            mediaUrl = mediaUrl || m.imageMessage.url;
          } else if (m.videoMessage) {
            mediaType = 'video';
            const isGif = m.videoMessage.gifPlayback === true;
            text = m.videoMessage.caption || text || (isGif ? 'GIF' : 'Vídeo');
            mediaUrl = mediaUrl || m.videoMessage.url;
          } else if (m.audioMessage) {
            mediaType = 'audio';
            text = text || 'Mensagem de voz';
            mediaUrl = mediaUrl || m.audioMessage.url;
          } else if (m.documentMessage) {
            mediaType = 'document';
            text = m.documentMessage.fileName ? `Documento: ${m.documentMessage.fileName}` : (text || 'Documento');
            mediaUrl = mediaUrl || m.documentMessage.url;
          } else if (m.stickerMessage) {
            mediaType = 'sticker';
            text = text || 'Figurinha';
            mediaUrl = mediaUrl || m.stickerMessage.url;
          } else if (m.contactMessage) {
            mediaType = 'vcard';
            const v = m.contactMessage;
            const cName = v.displayName || v.vcard?.match(/FN:(.+)/i)?.[1]?.trim() || 'Contato';
            const cPhone = v.vcard?.match(/waid=(\d+)/i)?.[1] || v.vcard?.match(/TEL[^:]*:(.+)/i)?.[1]?.replace(/\D/g, '') || '';
            text = `Contato: ${cName}${cPhone ? ` (${cPhone})` : ''}`;
            vcardData = { contactName: cName, contactPhone: cPhone, vcard: v.vcard };
          } else if (m.contactsArrayMessage) {
            mediaType = 'vcard';
            const first = m.contactsArrayMessage.contacts?.[0];
            const cName = first?.displayName || first?.vcard?.match(/FN:(.+)/i)?.[1]?.trim() || 'Contato';
            const cPhone = first?.vcard?.match(/waid=(\d+)/i)?.[1] || first?.vcard?.match(/TEL[^:]*:(.+)/i)?.[1]?.replace(/\D/g, '') || '';
            text = `Contato: ${cName}${cPhone ? ` (${cPhone})` : ''}`;
            vcardData = { contactName: cName, contactPhone: cPhone, vcard: first?.vcard };
          } else if (m.viewOnceMessage?.message) {
            const vo = m.viewOnceMessage.message;
            if (vo.imageMessage) {
              mediaType = 'image';
              text = vo.imageMessage.caption || text || 'Foto';
              mediaUrl = mediaUrl || vo.imageMessage.url;
            } else if (vo.videoMessage) {
              mediaType = 'video';
              text = vo.videoMessage.caption || text || 'Vídeo';
              mediaUrl = mediaUrl || vo.videoMessage.url;
            }
          } else if (m.viewOnceMessageV2?.message) {
            const vo = m.viewOnceMessageV2.message;
            if (vo.imageMessage) {
              mediaType = 'image';
              text = vo.imageMessage.caption || text || 'Foto';
              mediaUrl = mediaUrl || vo.imageMessage.url;
            } else if (vo.videoMessage) {
              mediaType = 'video';
              text = vo.videoMessage.caption || text || 'Vídeo';
              mediaUrl = mediaUrl || vo.videoMessage.url;
            }
          } else if (m.ephemeralMessage?.message) {
            const eph = m.ephemeralMessage.message;
            if (eph.conversation) text = eph.conversation;
            else if (eph.extendedTextMessage?.text) text = eph.extendedTextMessage.text;
          }
        }

        // Se ainda não tiver texto, verifica nos campos de nível superior do payload
        if (!text) {
          if (typeof payload?.text === 'string' && payload.text.trim()) text = payload.text;
          else if (typeof payload?.body === 'string' && payload.body.trim()) text = payload.body;
          else if (typeof payload?.content === 'string' && payload.content.trim()) text = payload.content;
          else if (typeof payload?.data?.text === 'string' && payload.data.text.trim()) text = payload.data.text;
          else if (typeof payload?.data?.body === 'string' && payload.data.body.trim()) text = payload.data.body;
          else if (typeof payload?.data?.content === 'string' && payload.data.content.trim()) text = payload.data.content;
          else if (typeof payload?.data?.message?.conversation === 'string') text = payload.data.message.conversation;
          else if (typeof payload?.data?.message?.extendedTextMessage?.text === 'string') text = payload.data.message.extendedTextMessage.text;
        }

        if (!vcardData && (payload.contact || msg.contact || payload.type === 'contact')) {
          const c = payload.contact || msg.contact || payload;
          const cName = c.name || c.contactName || c.displayName || 'Contato';
          const cPhone = (c.phone || c.phoneNumber || c.contactPhone || '').replace(/\D/g, '');
          if (cName || cPhone) {
            mediaType = 'vcard';
            text = `Contato: ${cName}${cPhone ? ` (${cPhone})` : ''}`;
            vcardData = { contactName: cName, contactPhone: cPhone, vcard: c.vcard };
          }
        }

        // O tipo da marcação vence qualquer heurística (mimetype, extensão, texto)
        const typedMedia = mediaTypeOfMessageType(messageType);
        if (typedMedia && mediaType !== 'vcard') mediaType = typedMedia;
        if (messageType === 'sticker' && (!text || /^foto$/i.test(String(text).trim()))) text = 'Figurinha';
        if (messageType === 'gif' && (!text || /^v[ií]deo$/i.test(String(text).trim()))) text = 'GIF';

        // Sem marcação: resolve por extensão da URL
        if (mediaUrl && mediaType === 'text') {
          const lowerUrl = mediaUrl.toLowerCase();
          if (/\.(jpg|jpeg|png|webp|gif)(\?.*)?$/i.test(lowerUrl)) {
            mediaType = 'image';
          } else if (/\.(mp4|mov|avi|webm)(\?.*)?$/i.test(lowerUrl)) {
            mediaType = 'video';
          } else if (/\.(pdf|docx?|xlsx?|pptx?|txt|zip)(\?.*)?$/i.test(lowerUrl)) {
            mediaType = 'document';
          } else if (/\.(ogg|mp3|opus|wav|m4a|aac)(\?.*)?$/i.test(lowerUrl)) {
            mediaType = 'audio';
          }
        }

        // Se tiver mídia mas nenhum texto foi extraído, define rótulo descritivo
        if (!text && mediaUrl) {
          if (mediaType === 'audio') text = 'Mensagem de voz';
          else if (mediaType === 'image') text = 'Foto';
          else if (mediaType === 'sticker') text = 'Figurinha';
          else if (mediaType === 'video') text = 'Vídeo';
          else if (mediaType === 'document') text = 'Documento';
          else text = 'Arquivo de mídia';
        }

        const adReferral = findAdReferral(msg);
        if (adReferral) {
          const stored = await persistAdImage(adReferral, String(msg.owner || payload.owner || '').replace(/\D/g, '') || undefined, String(msg.messageid || msg.id || Date.now()));
          if (stored) adReferral.storedImageUrl = stored;
          // abre o anúncio para o agente (texto da página, imagem e vídeo guardados); no máximo 9 s para não atrasar a mensagem
          const opened = await Promise.race([
            openAd(adReferral, String(msg.owner || payload.owner || '').replace(/\D/g, '') || 'default', String(msg.messageid || msg.id || Date.now())).catch(() => null),
            new Promise<null>(r => setTimeout(() => r(null), 9000)),
          ]);
          if (opened) Object.assign(adReferral, { ...(opened.page ? { page: opened.page } : {}), ...(opened.storedImageUrl ? { storedImageUrl: opened.storedImageUrl } : {}), ...(opened.storedVideoUrl ? { storedVideoUrl: opened.storedVideoUrl } : {}) });
        }
        const adRaw = !adReferral ? findRawAd(msg) : null;
        // mensagem de anúncio pode chegar sem texto: não descartar (é a origem do lead)
        if (!text && adReferral) text = adReferral.body || adReferral.title || adReferral.description || 'Mensagem enviada a partir de um anúncio';

        // Toque em botão, opção de lista ou voto em enquete: sem texto, a resposta do cliente se perderia
        if (!text && !mediaUrl) {
          const m = msg.message || {};
          text = String(msg.vote || m.buttonsResponseMessage?.selectedDisplayText || m.listResponseMessage?.title || m.templateButtonReplyMessage?.selectedDisplayText || msg.buttonOrListid || '').trim();
        }

        // Fiore Construtor: o toque no botão pode chegar só com o id da escolha
        if (fioreInst) {
          const choice = String(msg.buttonOrListid || msg.message?.buttonsResponseMessage?.selectedButtonId || msg.message?.templateButtonReplyMessage?.selectedId || '');
          if (/^(APROVAR|RECUSAR) \d{4}$/.test(choice)) text = choice;
        }
        if (!text && !mediaUrl && messageType !== 'reaction') continue;

        // Número do Fiore: entra na fila do Fiore (só cadastrados) e nunca vira lead.
        if (fioreInst) {
          if (!isFromMe) {
            const fioreMsgId = safeMessageId(msg.key?.id || msg.id || msg.messageid || payload?.messageId || payload?.id);
            const fiorePhone = extractRealWhatsAppPhone(msg, payload);
            if (fiorePhone) {
              waitUntil(handleFioreMessage(fioreInst, {
                phone: fiorePhone, text: String(text || ''), mediaUrl: mediaUrl || null, mediaType: mediaType === 'text' ? null : mediaType, messageId: fioreMsgId || null,
                messageIds: [msg.id, msg.messageid, msg.key?.id, payload?.messageId, payload?.id].map(safeMessageId).filter((v, i, a): v is string => !!v && a.indexOf(v) === i),
                pushName: msg.senderName || msg.pushName || payload.senderName || null,
              }).catch((e: any) => console.error('[fiore]', e?.message)));
            }
          }
          continue;
        }

        // 1. Busca a Origem associada à instância
        let matchedSource: any = null;
        const candidateToken = (instanceToken || '').trim();
        const candidateInstanceName = (instanceName || '').trim();
        const candidateOwner = (payload.owner || payload.phone || payload.connectedPhone || payload.fromMePhone || '').replace(/\D/g, '');

        if (candidateToken) {
          const { data: srcs } = await supabase
            .from('sources')
            .select('*')
            .or(`whatsapp_instance_id.eq.${candidateToken},configuration->>token.eq.${candidateToken},configuration->>instanceToken.eq.${candidateToken},configuration->>instanceKey.eq.${candidateToken}`)
            .order('created_at', { ascending: true })
            .limit(10);
          // Prioridade: token canônico (whatsapp_instance_id, gravado ao conectar) > origem ativa > mais antiga.
          // Token velho esquecido em `configuration` de outra origem não pode desviar a mensagem para outro funil.
          const list = srcs || [];
          matchedSource =
            list.find((s: any) => s.whatsapp_instance_id === candidateToken && s.status === 'active') ||
            list.find((s: any) => s.whatsapp_instance_id === candidateToken) ||
            list.find((s: any) => s.status === 'active') ||
            list[0] || null;
          if (list.length > 1) {
            console.warn(`[Webhook] ${list.length} origens com o mesmo token (***${candidateToken.slice(-4)}): ${list.map((s: any) => s.id).join(', ')}. Usando ${matchedSource?.id}.`);
          }
        }

        if (!matchedSource && candidateOwner) {
          const { data: srcs } = await supabase
            .from('sources')
            .select('*')
            .or(`whatsapp_instance_id.eq.${candidateOwner},configuration->>connectedPhone.eq.${candidateOwner}`)
            .order('created_at', { ascending: true })
            .limit(10);
          // Isolamento: o mesmo numero pode estar em contas (Masters) diferentes; so roteia por telefone se for de uma conta so.
          const ownerMasters = new Set((srcs || []).map((s: any) => s.master_id || s.venue_id));
          matchedSource = ownerMasters.size === 1 ? (srcs?.[0] || null) : null;
        }

        if (!matchedSource && candidateInstanceName) {
          const { data: srcs } = await supabase
            .from('sources')
            .select('*')
            .eq('type', 'whatsapp_api')
            .order('created_at', { ascending: true });
          const normName = candidateInstanceName.toLowerCase().trim();
          const nameMatches = (srcs || []).filter((s: any) =>
            s.whatsapp_instance_id === candidateInstanceName ||
            (s.configuration?.instanceName && String(s.configuration.instanceName).toLowerCase().trim() === normName) ||
            (s.name && String(s.name).toLowerCase().trim() === normName) ||
            (s.whatsapp_instance_id && s.whatsapp_instance_id.toLowerCase().trim() === normName) ||
            (candidateOwner && (s.configuration?.connectedPhone || '').replace(/\D/g, '') === candidateOwner)
          );
          // Isolamento: nome que casa com origens de Masters DIFERENTES nao roteia. Mesmo Master (varias casas): mantem o comportamento anterior (primeira origem).
          if (nameMatches.length === 1) {
            matchedSource = nameMatches[0];
          } else if (nameMatches.length > 1) {
            const venueIds = Array.from(new Set(nameMatches.map((s: any) => s.venue_id).filter(Boolean)));
            const { data: vRows } = venueIds.length
              ? await supabase.from('venues').select('id, master_id').in('id', venueIds)
              : { data: [] as any[] };
            const masters = new Set((vRows || []).map((v: any) => v.master_id).filter(Boolean));
            if (masters.size <= 1) {
              matchedSource = nameMatches[0];
            } else {
              console.warn(`[Webhook] instanceName "${candidateInstanceName}" casa com origens de ${masters.size} Masters. Ignorado por seguranca.`);
            }
          }
        }

        if (matchedSource) {
          inboxSourceId = matchedSource.id || inboxSourceId;
          inboxMasterId = matchedSource.master_id || inboxMasterId;
        }

        // Instância sem origem cadastrada: ignora. Nunca busca nem cria lead "no sistema inteiro" (isolamento por Master).
        if (!matchedSource) {
          console.warn(`[Webhook] Mensagem de instância sem origem cadastrada (token ${candidateToken ? '***' + candidateToken.slice(-4) : 'ausente'}, instanceName "${candidateInstanceName}"). Ignorada.`);
          continue;
        }

        // Número só de ligação: mensagem não vira lead nem conversa
        if (matchedSource.configuration?.role === 'calls') continue;

        // DEDUPLICAÇÃO DE MENSAGEM: o mesmo wamid só é duplicata se já foi gravado POR ESTA MESMA ORIGEM/INSTÂNCIA.
        // Nunca descarta mensagem só porque o contato é lead em outro funil.
        const waMessageId = safeMessageId(msg.key?.id || msg.id || msg.messageid || payload?.messageId || payload?.id);
        if (waMessageId) {
          const { data: dupRows } = await supabase
            .from('lead_activities')
            .select('id, lead_id, metadata')
            .or(`metadata->>messageId.eq.${waMessageId},metadata->>message_id.eq.${waMessageId}`)
            .limit(5);
          // Duplicata: já gravada por esta mesma origem, ou gravada sem origem (ex.: enviada pelo sistema) num lead
          // do MESMO Master da origem. Mensagem sem origem em lead de outra conta não bloqueia esta.
          const noSrcLeadIds = (dupRows || []).filter((r: any) => !r?.metadata?.senderSourceId).map((r: any) => r.lead_id).filter(Boolean);
          let sameTenantNoSrc = false;
          if (noSrcLeadIds.length && matchedSource?.master_id) {
            const { data: dupLeads } = await supabase.from('leads').select('id').in('id', noSrcLeadIds).eq('master_id', matchedSource.master_id).limit(1);
            sameTenantNoSrc = Boolean(dupLeads?.length);
          } else if (noSrcLeadIds.length) {
            sameTenantNoSrc = true; // origem sem master_id (legado): mantém o comportamento anterior
          }
          const isDup = sameTenantNoSrc || (dupRows || []).some((r: any) => {
            const srcId = r?.metadata?.senderSourceId;
            return Boolean(matchedSource?.id && srcId && srcId === matchedSource.id);
          });
          if (isDup) {
            console.log(`[Webhook Deduplicação] Mensagem ${waMessageId} já gravada para esta origem. Ignorando duplicata.`);
            continue;
          }
        }

        // 2. Identificação do Funil Alvo da Origem (targetFunnelId)
        let targetFunnelId = matchedSource?.funnel_id;
        if (!targetFunnelId && matchedSource?.id) {
          // Isolamento: só funis de pós-venda do mesmo Master da origem (funis antigos sem master_id continuam elegíveis).
          let psQuery = supabase
            .from('commercial_funnels')
            .select('id, post_sale_channels')
            .eq('is_post_sale', true);
          if (matchedSource?.master_id) psQuery = psQuery.or(`master_id.eq.${matchedSource.master_id},master_id.is.null`);
          const { data: psFunnels } = await psQuery;
          const foundF = (psFunnels || []).find((f: any) =>
            Array.isArray(f.post_sale_channels) && f.post_sale_channels.some((ch: any) => ch.instanceId === matchedSource.id)
          );
          if (foundF) targetFunnelId = foundF.id;
        }

        // Número do Financeiro (sem funil por desenho): só registra a conversa de quem JÁ é lead/cliente do Master,
        // nunca abre oportunidade. Antes caía no "sem funil" abaixo e a mensagem se perdia.
        if (!targetFunnelId && (matchedSource?.configuration as any)?.role === 'financeiro') {
          await recordFinanceMessage({
            source: matchedSource, msg, isFromMe, isHistory, text, mediaUrl, mediaType, senderName,
            cleanPhone: extractRealWhatsAppPhone(msg, payload) || cleanPhone, waMessageId, isForwarded, messageType,
          });
          continue;
        }

        if (!targetFunnelId) {
          console.warn(`[Webhook] Origem ${matchedSource.name || matchedSource.id} não possui funil associado. Ignorando.`);
          continue;
        }

        const { data: targetFunnelRow } = await supabase
          .from('commercial_funnels')
          .select('id, name, is_post_sale, category, stages, is_entry_stage_active, venue_id, master_id')
          .eq('id', targetFunnelId)
          .maybeSingle();

        const isPostSaleTarget = Boolean(
          targetFunnelRow?.is_post_sale || 
          targetFunnelRow?.category === 'Pós-Venda' || 
          targetFunnelRow?.category === 'pos_venda'
        );

        // Isolamento: a mensagem pertence SEMPRE à unidade da origem. Sem unidade, ou com origem/unidade/funil de
        // Masters diferentes, a mensagem é descartada (nunca cai na unidade do funil de outra conta).
        const targetVenueId = matchedSource?.venue_id || null;
        if (!targetVenueId) {
          console.warn(`[Webhook][isolamento] Origem ${matchedSource.name || matchedSource.id} sem unidade. Mensagem ignorada.`);
          continue;
        }
        {
          const { data: srcVenue } = await supabase.from('venues').select('master_id').eq('id', targetVenueId).maybeSingle();
          const venueMaster = srcVenue?.master_id || null;
          const sourceMaster = matchedSource?.master_id || venueMaster;
          const funnelMaster = targetFunnelRow?.master_id || null;
          if (!venueMaster || sourceMaster !== venueMaster || (funnelMaster && funnelMaster !== venueMaster)) {
            console.error(`[Webhook][isolamento] Origem ${matchedSource.name || matchedSource.id}: Master da origem/unidade/funil não batem (${sourceMaster} / ${venueMaster} / ${funnelMaster}). Mensagem ignorada.`);
            continue;
          }
        }

        // Identifica o tenant (master_id e todas as unidades da rede)
        let tenantMasterId: string | null = null;
        let tenantVenueIds: string[] = targetVenueId ? [targetVenueId] : [];
        if (targetVenueId) {
          const { data: vRow } = await supabase.from('venues').select('master_id').eq('id', targetVenueId).maybeSingle();
          if (vRow?.master_id) {
            tenantMasterId = vRow.master_id;
            const { data: allTenantVenues } = await supabase.from('venues').select('id').eq('master_id', vRow.master_id);
            if (allTenantVenues && allTenantVenues.length > 0) {
              tenantVenueIds = Array.from(new Set([...tenantVenueIds, ...allTenantVenues.map((v: any) => v.id)]));
            }
          }
        }
        if (!tenantMasterId && targetFunnelRow?.master_id) {
          tenantMasterId = targetFunnelRow.master_id;
        }

        // Reação (emoji) a uma mensagem: não vira mensagem nova; fica gravada na mensagem reagida
        // (metadata.reactions = { contact?: emoji, me?: emoji }). Emoji vazio = reação removida.
        if (messageType === 'reaction') {
          try {
            const content = (msg?.content && typeof msg.content === 'object') ? msg.content : {};
            const rx = msg?.message?.reactionMessage || content?.reactionMessage || content || {};
            const rawTarget = String(
              (typeof msg?.reaction === 'string' && msg.reaction) || rx?.key?.id || content?.key?.id || ''
            );
            const targetId = (rawTarget.includes(':') ? rawTarget.split(':').pop() || '' : rawTarget).replace(/[^A-Za-z0-9_-]/g, '');
            const emoji = String(rx?.text ?? msg?.text ?? (typeof msg?.content === 'string' ? msg.content : '') ?? '').trim();
            if (targetId && tenantMasterId) {
              const { data: rows } = await supabase
                .from('lead_activities')
                .select('id, metadata')
                .eq('master_id', tenantMasterId)
                .or(`metadata->>messageId.eq.${targetId},metadata->>messageId.like.%:${targetId}`)
                .limit(1);
              const row: any = rows?.[0];
              if (row) {
                const meta = (row.metadata && typeof row.metadata === 'object') ? { ...row.metadata } : {};
                const reactions = { ...((meta as any).reactions || {}) };
                const who = isFromMe ? 'me' : 'contact';
                if (emoji) reactions[who] = emoji; else delete reactions[who];
                await supabase.from('lead_activities')
                  .update({ metadata: { ...meta, reactions, reactionsUpdatedAt: new Date().toISOString() } })
                  .eq('id', row.id);
              }
            }
          } catch (e) {
            console.warn('[Webhook] Falha ao gravar reação:', e);
          }
          continue;
        }

        // 3. Extração do identificador de telefone / LID
        const isLid = isLidIdentifier(cleanPhone) || cleanPhone.length >= 14 || remoteJid.includes('@lid');
        let existingLead: any = null;
        let resolvedPhone = (!isLid && cleanPhone.length <= 13) ? cleanPhone : '';

        // Se for LID, tenta extrair o telefone real dos campos do payload ou UAZAPI
        if (isLid) {
          if (remoteJid && remoteJid.includes('@s.whatsapp.net')) {
            const p = remoteJid.replace(/:\d+@/, '@').replace(/@.*$/, '').replace(/\D/g, '');
            if (p && p.length >= 10 && p.length <= 13 && !isLidIdentifier(p)) {
              resolvedPhone = p;
            }
          }

          if (!resolvedPhone) {
            const rawExtracted = extractRealWhatsAppPhone(msg, payload);
            if (rawExtracted && !isLidIdentifier(rawExtracted) && rawExtracted.length >= 10 && rawExtracted.length <= 13) {
              resolvedPhone = rawExtracted;
            }
          }

          if (!resolvedPhone) {
            const uazapiUrl = UAZAPI_BASE_URL;
            const effectiveToken = candidateToken || matchedSource?.whatsapp_instance_id || (matchedSource?.configuration as any)?.token;
            if (effectiveToken) {
              try {
                const detailsRes = await fetch(`${uazapiUrl}/chat/details`, {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json', token: effectiveToken },
                  body: JSON.stringify({ number: cleanPhone }),
                });
                if (detailsRes.ok) {
                  const dData = await detailsRes.json();
                  const p = dData?.phone || dData?.wa_phone || dData?.number;
                  if (p && !isLidIdentifier(p)) {
                    const cleanP = String(p).replace(/\D/g, '');
                    if (cleanP.length >= 10 && cleanP.length <= 13) {
                      resolvedPhone = cleanP;
                    }
                  }
                }
              } catch (uazErr) {
                console.warn('Erro ao consultar /chat/details na UAZAPI:', uazErr);
              }
            }
          }
        }

        const targetSearchPhone = resolvedPhone || cleanPhone;
        const searchDigits = targetSearchPhone.replace(/\D/g, '');
        const last8 = searchDigits.length >= 8 ? searchDigits.slice(-8) : '';
        const part1 = last8 ? last8.slice(0, 4) : '';
        const part2 = last8 ? last8.slice(4) : '';

        // Onde cai a mensagem: card no funil da origem; senão o card que ENTROU por esse funil; senão o que já
        // conversou por este número (regra em public.wa_find_lead). Sem nenhum, abre lead novo no funil da origem.

        // Parceiro (colaborador/fornecedor do Master): a conversa vai para o funil de parceiros da unidade,
        // seja qual for o número que recebeu. Falha aqui nunca derruba a mensagem: segue o caminho normal.
        let partnerRole: 'colaborador' | 'fornecedor' | null = null;
        let partnerName: string | null = null;
        let partnerFunnelId: string | null = null;
        // Parceiro transformado em lead à mão: nos números do funil escolhido, a conversa é comercial
        let promotedLeadId: string | null = null;
        if (tenantMasterId && targetFunnelId && last8) {
          const { data: promoted } = await supabase.from('leads').select('id, phone, removed:custom_field_values->>is_removed_from_funnel')
            .eq('master_id', tenantMasterId)
            // o nome da origem é a segunda prova, caso os campos do card sejam regravados
            .or(`custom_field_values->>promotedFunnelId.eq.${targetFunnelId},and(funnel_id.eq.${targetFunnelId},source_name.eq."Parceiro transformado em lead")`)
            .or(`phone.ilike.%${last8}%,phone.ilike.%${part1}%${part2}%`).limit(5);
          // removido do funil deixa de valer: a conversa volta para Parceiros (excluído nem existe mais)
          promotedLeadId = (promoted || []).find((l: any) => l.removed !== 'true' && isSamePhoneCandidate(l.phone, targetSearchPhone))?.id || null;
        }
        if (!promotedLeadId && tenantMasterId && targetVenueId && last8 && (matchedSource?.configuration as any)?.role !== 'financeiro') {
          try {
            const partner = await findPartnerContact(tenantMasterId, targetSearchPhone);
            if (partner) {
              const pf = await ensurePartnerFunnel(tenantMasterId, targetVenueId);
              if (pf) { partnerRole = partner.role; partnerName = partner.name; partnerFunnelId = pf.id; targetFunnelId = pf.id; }
            }
          } catch (pe) {
            console.warn('[Webhook][parceiros] falha ao rotear, segue o fluxo normal:', pe);
          }
        }

        // 3a. Se for Funil de Pós-Venda, busca primeiro se o cliente já existe NESTE FUNIL
        if (isPostSaleTarget && last8 && !partnerFunnelId) {
          const { data: clientCandidates } = await supabase
            .from('clients')
            .select('id, name, payer_name, payer_phone, stage, venue_id, funnel_id, master_id')
            .eq('funnel_id', targetFunnelId)
            .or(`payer_phone.ilike.%${last8}%,payer_phone.ilike.%${part1}%${part2}%`)
            .limit(10);
          const matchedClients = (clientCandidates || []).filter((c: any) => isSamePhoneCandidate(c.payer_phone, targetSearchPhone));

          if (matchedClients.length > 0) {
            existingLead = {
              id: matchedClients[0].id,
              name: matchedClients[0].payer_name || matchedClients[0].name || 'Cliente',
              phone: matchedClients[0].payer_phone,
              venue_id: matchedClients[0].venue_id,
              funnel_id: matchedClients[0].funnel_id,
              master_id: matchedClients[0].master_id,
              is_client: true,
            };
          }
        }

        // 3b. Busca na tabela 'leads' (o card acompanha a origem, mesmo movido de funil)
        if (!existingLead && (last8 || isLid)) {
          const leadSelect = 'id, name, phone, unread_count, venue_id, funnel_id, custom_field_values, master_id, is_client, last_message_at, source_id';
          let foundId: any = null;
          let findErr: any = null;
          if (promotedLeadId) {
            foundId = promotedLeadId;
          } else if (partnerFunnelId) {
            // Parceiro: só vale card do próprio funil de parceiros (nunca puxa lead comercial antigo)
            const { data: pRows } = await supabase.from('leads').select('id, phone').eq('funnel_id', partnerFunnelId).eq('master_id', tenantMasterId)
              .or(`phone.ilike.%${last8}%,phone.ilike.%${part1}%${part2}%`).limit(10);
            foundId = (pRows || []).find((l: any) => isSamePhoneCandidate(l.phone, targetSearchPhone))?.id || null;
          } else {
            const res = await supabase.rpc('wa_find_lead', {
              p_funnel: targetFunnelId,
              p_source: matchedSource?.id || null,
              p_phone: targetSearchPhone,
              p_lid: isLid ? cleanPhone : null,
            });
            foundId = res.data; findErr = res.error;
            // Card arquivado que volta a escrever é restaurado, em vez de virar um lead novo sem histórico
            if (!findErr && !foundId) {
              const { data: restored } = await supabase.rpc('wa_restore_trashed_lead', { p_funnel: targetFunnelId, p_phone: targetSearchPhone });
              foundId = restored || null;
            }
          }
          let query = supabase.from('leads').select(leadSelect);
          if (!findErr) {
            query = query.eq('id', foundId || '00000000-0000-0000-0000-000000000000');
          } else {
            // Banco ainda sem a função: busca estrita no funil da origem
            console.warn('[Webhook] wa_find_lead indisponível:', findErr.message);
            query = query.eq('funnel_id', targetFunnelId);
            if (last8 && isLid) {
              query = query.or(`phone.ilike.%${last8}%,phone.ilike.%${part1}%${part2}%,custom_field_values->>whatsappLid.eq.${cleanPhone},custom_field_values->>whatsapp_lid.eq.${cleanPhone}`);
            } else if (last8) {
              query = query.or(`phone.ilike.%${last8}%,phone.ilike.%${part1}%${part2}%`);
            } else if (isLid) {
              query = query.or(`custom_field_values->>whatsappLid.eq.${cleanPhone},custom_field_values->>whatsapp_lid.eq.${cleanPhone}`);
            }
          }

          const { data: candidateLeads } = await query
            .order('last_interaction_at', { ascending: false, nullsFirst: false })
            .limit(10);
          // LID vinculado vale direto; por telefone, descarta quem só bate nos 8 finais (outro DDD)
          const matchedLeads = (candidateLeads || []).filter((l: any) => {
            if (!findErr) return true;
            const cf = l.custom_field_values || {};
            if (isLid && (cf.whatsappLid === cleanPhone || cf.whatsapp_lid === cleanPhone)) return true;
            return isSamePhoneCandidate(l.phone, targetSearchPhone);
          });

          if (matchedLeads.length > 0) {
            existingLead = matchedLeads[0];

            // Vincula o LID ao lead encontrado para que as próximas mensagens batam de primeira
            // LID so e do lead quando o numero e o dele: mensagem de um contato da ficha nao pode trocar o LID do principal
            if (isLid && existingLead && (!resolvedPhone || isSamePhoneCandidate(existingLead.phone, targetSearchPhone))) {
              const updatedCustom = {
                ...(existingLead.custom_field_values || {}),
                whatsappLid: cleanPhone,
                whatsapp_lid: cleanPhone,
              };
              await supabase.from('leads').update({ custom_field_values: updatedCustom }).eq('id', existingLead.id);
            }
          }
        }

        // Rótulos sem emoji (regra do F5); mensagens antigas ainda podem ter o 🎵
        const isAudio = mediaType === 'audio' || (typeof text === 'string' && (text.includes('🎵') || /^mensagem de voz\b/i.test(text.trim())));

        // SEMPRE a hora REAL da mensagem (ms ou s). So cai no instante do recebimento se a mensagem nao trouxer hora
        // valida (ou vier no futuro). Assim mensagem atrasada/reentregue nao vira "agora" e a conversa nao ganha falsa urgencia.
        const rawMsgTs = Number(msg.messageTimestamp || msg.timestamp || 0);
        const msgTsMs = rawMsgTs > 0 ? (rawMsgTs > 1e11 ? rawMsgTs : rawMsgTs * 1000) : 0;
        const activityIso = (msgTsMs > 0 && msgTsMs <= Date.now() + 5 * 60 * 1000)
          ? new Date(msgTsMs).toISOString()
          : new Date().toISOString();
        // Ids para baixar a mídia depois (completo owner:messageid e curto) e origem do chip (nunca o token)
        const fullWaId = typeof msg.id === 'string' ? msg.id : undefined;
        const shortWaId = msg.messageid || (fullWaId && fullWaId.includes(':') ? fullWaId.split(':').pop() : undefined);
        const waIdsMeta = { waId: fullWaId, shortId: shortWaId, sourceId: matchedSource?.id };
        const mediaMessageIds = [fullWaId, shortWaId, waMessageId].filter((v, i, a) => !!v && a.indexOf(v) === i) as string[];
        const hasMedia = mediaType !== 'text';
        const mediaBaseUrl = UAZAPI_BASE_URL;

        if (existingLead) {
          // Atualiza o Lead existente com a nova atividade de mensagem na tabela lead_activities
          let storedText = text.trim();
          if (mediaUrl && !storedText.startsWith('[media:')) {
            storedText = `[media:${mediaUrl}|${mediaType !== 'text' ? mediaType : 'document'}] ${storedText}`.trim();
          }

          // DEDUPLICAÇÃO ESTRITA: Checa por ID único da mensagem do WhatsApp (wamid)
          if (waMessageId) {
            const { data: existingByMsgId } = await supabase
              .from('lead_activities')
              .select('id')
              .eq('lead_id', existingLead.id)
              .or(`metadata->>messageId.eq.${waMessageId},metadata->>message_id.eq.${waMessageId}`)
              .limit(1);

            if (existingByMsgId && existingByMsgId.length > 0) {
              console.log(`[Webhook] Mensagem com messageId ${waMessageId} já gravada no lead ${existingLead.id}, ignorando duplicata.`);
              // A atividade já existe (ex.: gravada pelo navegador antes do eco do webhook), mas o lead
              // ainda precisa refletir hora/direção/prévia da última mensagem.
              const dupPreview = lastMessagePreview(text, mediaUrl, mediaType);
              if (dupPreview && !isHistory) {
                // Eco do webhook: hora REAL da mensagem, e so avanca se for a mais nova
                const dupIso = activityIso;
                if (new Date(dupIso).getTime() >= (new Date(existingLead.last_message_at || 0).getTime() || 0)) {
                  await supabase
                    .from('leads')
                    .update({
                      last_interaction_at: dupIso,
                      last_message_direction: isFromMe ? 'outgoing' : 'incoming',
                      last_message_text: dupPreview,
                      last_message_at: dupIso,
                    })
                    .eq('id', existingLead.id);
                }
              }
              continue;
            }
          } else {
            // Apenas para payloads raros sem waMessageId: deduplicação defensiva rápida
            if (isAudio) {
              const fifteenSecsAgo = new Date(Date.now() - 15000).toISOString();
              const { data: recentAudio } = await supabase
                .from('lead_activities')
                .select('id')
                .eq('lead_id', existingLead.id)
                .gte('timestamp', fifteenSecsAgo)
                .ilike('title', '%voz%')
                .limit(1);

              if (recentAudio && recentAudio.length > 0) {
                console.log(`[Webhook] Áudio recente sem ID já registrado no lead ${existingLead.id}, ignorando duplicata.`);
                continue;
              }
            }
          }

          const activityId = crypto.randomUUID();
          const previewText = lastMessagePreview(text, mediaUrl, mediaType);
          const newActivityRecord = {
            message_type: messageType || undefined,
            id: activityId,
            lead_id: existingLead.id,
            timestamp: activityIso,
            type: 'contact',
            title: isFromMe 
              ? (isAudio ? 'Mensagem de voz enviada (Celular/Web)' : mediaType === 'vcard' ? 'Contato enviado (Celular/Web)' : mediaType === 'sticker' ? 'Figurinha enviada (Celular/Web)' : mediaType === 'image' ? 'Foto enviada (Celular/Web)' : mediaType === 'video' ? 'Vídeo enviado (Celular/Web)' : mediaType === 'document' ? 'Documento enviado (Celular/Web)' : 'Mensagem enviada via WhatsApp (Celular/Web)')
              : (isAudio ? 'Mensagem de voz recebida' : mediaType === 'vcard' ? 'Contato compartilhado' : mediaType === 'sticker' ? 'Figurinha recebida' : mediaType === 'image' ? 'Foto recebida' : mediaType === 'video' ? 'Vídeo recebido' : mediaType === 'document' ? 'Documento recebido' : 'Mensagem recebida no WhatsApp'),
            text: storedText,
            author_name: isFromMe ? 'WhatsApp App / Web' : (senderName || 'Cliente (WhatsApp)'),
            author_id: null,
            author_avatar_url: isFromMe ? 'whatsapp_brand' : '',
            status: isFromMe ? 'sent' : 'delivered',
            metadata: {
              messageId: waMessageId || undefined,
              ...waIdsMeta,
              senderSourceId: matchedSource?.id,
              fromPhone: resolvedPhone || cleanPhone,
              senderSourceName: matchedSource?.name,
              senderPhone: (matchedSource?.configuration as any)?.connectedPhone || (matchedSource?.configuration as any)?.whatsappNumber,
              senderAvatar: (matchedSource?.configuration as any)?.connectedAvatar || (matchedSource?.configuration as any)?.profilePicUrl,
              ...(isForwarded ? { isForwarded: true } : {}),
              ...(adReferral ? { adReferral } : {}),
              ...(adRaw ? { adRaw } : {}),
              ...(vcardData ? {
                isContactCard: true,
                contactName: vcardData.contactName,
                contactPhone: vcardData.contactPhone,
                vcard: vcardData.vcard,
              } : {}),
              // Preserva o nome original do arquivo de documentos para renderização no frontend
              ...(mediaType === 'document' && (msg.fileName || msg.message?.documentMessage?.fileName) ? {
                fileName: msg.fileName || msg.message?.documentMessage?.fileName,
              } : {}),
            },
          };

          const { error: actErr } = await insertActivity(newActivityRecord);
          if (actErr) {
            if (actErr.code === '23505' || actErr.message?.includes('duplicate key') || actErr.message?.includes('idx_lead_activities_unique_msg_id')) {
              console.log('[Webhook] Mensagem já processada anteriormente (dedup atômico):', waMessageId || activityId);
            } else {
              console.error('[Webhook] Erro ao inserir lead_activity para lead existente:', actErr);
            }
          } else if (hasMedia) {
            mediaJobs.push(() => handleWebhookMedia({
              activityId, leadId: existingLead.id, masterId: existingLead.master_id || tenantMasterId, venueId: existingLead.venue_id,
              sourceId: matchedSource?.id, instanceToken, baseUrl: mediaBaseUrl, messageIds: mediaMessageIds,
              mediaType, storedText, ingestNow: !isHistory,
            }));
          }

          if (!actErr) queueAgentNotify(existingLead.master_id || tenantMasterId, existingLead.id, activityId, isFromMe, isHistory);

          // Histórico antigo só grava a mensagem: não mexe em não-lidas, prévia nem horário do lead
          if (isHistory) continue;

          const updatePayload: Record<string, any> = {
            updated_at: new Date().toISOString(),
          };

          // Hora/previa/direcao da conversa so AVANCAM se esta mensagem for a mais nova (hora real da mensagem)
          const prevLastMs = new Date(existingLead.last_message_at || 0).getTime() || 0;
          if (new Date(activityIso).getTime() >= prevLastMs) {
            updatePayload.last_interaction_at = activityIso;
            updatePayload.last_message_direction = isFromMe ? 'outgoing' : 'incoming';
            // Resposta nossa (sistema, celular ou WhatsApp Web) = tudo antes dela foi visto
            if (isFromMe) updatePayload.unread_count = 0;
            if (previewText) {
              updatePayload.last_message_text = previewText;
              updatePayload.last_message_at = activityIso;
            }
          }


          if (matchedSource?.id && !existingLead.source_id) {
            updatePayload.source_id = matchedSource.id;
            updatePayload.source_name = matchedSource.name || 'WhatsApp Oficial';
          }

          if (existingLead.is_client) {
            await supabase
              .from('clients')
              .update({
                updated_at: new Date().toISOString(),
              })
              .eq('id', existingLead.id);
          } else {
            await supabase
              .from('leads')
              .update(updatePayload)
              .eq('id', existingLead.id);
            // Não lidas somadas no banco (duas mensagens simultâneas não perdem incremento)
            if (!isFromMe) await supabase.rpc('wa_increment_unread', { p_lead: existingLead.id, p_by: 1 });
          }
        } else {
          // Histórico de conversas desconhecidas só cria lead quando a origem está em modo migração (configuration.historyImport);
          // caso contrário um pareamento criaria leads de todo o passado sem o usuário revisar.
          if (isHistory && !(matchedSource?.configuration as any)?.historyImport) continue;

          // Cria um novo Lead automaticamente com telefone real na casa da instância do WhatsApp
          const finalPhone = resolvedPhone || cleanPhone;
          const searchDigits = (finalPhone || cleanPhone).replace(/\D/g, '');

          // Dupla checagem defensiva contra concorrência: verifica se algum processo acabou de criar o lead
          if (searchDigits.length >= 8) {
            const last8 = searchDigits.slice(-8);
            let doubleCheckQuery = supabase
              .from('leads')
              .select('id, name, phone, unread_count, venue_id, funnel_id, master_id')
              .or(`phone.ilike.%${last8}%,custom_field_values->>whatsappLid.eq.${searchDigits}`);
            // Concorrência só conta se for no MESMO funil da origem
            if (targetFunnelId) doubleCheckQuery = doubleCheckQuery.eq('funnel_id', targetFunnelId);
            const { data: doubleCheckRaw } = await doubleCheckQuery
              .order('created_at', { ascending: false })
              .limit(10);
            const doubleCheck = (doubleCheckRaw || []).filter((l: any) => isSamePhoneCandidate(l.phone, finalPhone));

            if (doubleCheck.length > 0) {
              const matchedLead = doubleCheck[0];
              if (!tenantMasterId || !matchedLead.master_id || matchedLead.master_id === tenantMasterId) {
                console.log(`[Webhook] Lead concorrente detectado (${matchedLead.id} - ${matchedLead.name}), vinculando mensagem a ele.`);
                const activityId = crypto.randomUUID();
                // `storedText` só existe no ramo de lead existente: aqui o texto armazenado é montado novamente
                let concStoredText = text.trim();
                if (mediaUrl && !concStoredText.startsWith('[media:')) {
                  concStoredText = `[media:${mediaUrl}|${mediaType !== 'text' ? mediaType : 'document'}] ${concStoredText}`.trim();
                }
                const newActivityRecord = {
                  message_type: messageType || undefined,
                  id: activityId,
                  lead_id: matchedLead.id,
                  timestamp: activityIso,
                  type: 'contact',
                  title: isFromMe 
                    ? (isAudio ? 'Mensagem de voz enviada (Celular/Web)' : mediaType === 'sticker' ? 'Figurinha enviada (Celular/Web)' : mediaType === 'image' ? 'Foto enviada (Celular/Web)' : mediaType === 'video' ? 'Vídeo enviado (Celular/Web)' : mediaType === 'document' ? 'Documento enviado (Celular/Web)' : 'Mensagem enviada via WhatsApp (Celular/Web)')
                    : (isAudio ? 'Mensagem de voz recebida' : mediaType === 'sticker' ? 'Figurinha recebida' : mediaType === 'image' ? 'Foto recebida' : mediaType === 'video' ? 'Vídeo recebido' : mediaType === 'document' ? 'Documento recebido' : 'Mensagem recebida no WhatsApp'),
                  text: concStoredText,
                  author_name: isFromMe ? 'WhatsApp App / Web' : (senderName || 'Cliente (WhatsApp)'),
                  author_id: null,
                  author_avatar_url: isFromMe ? 'whatsapp_brand' : '',
                  status: isFromMe ? 'sent' : 'delivered',
                  metadata: {
                    messageId: waMessageId || undefined,
                    ...waIdsMeta,
                    senderSourceId: matchedSource?.id,
                    senderSourceName: matchedSource?.name,
                    senderPhone: (matchedSource?.configuration as any)?.connectedPhone || (matchedSource?.configuration as any)?.whatsappNumber,
                    senderAvatar: (matchedSource?.configuration as any)?.connectedAvatar || (matchedSource?.configuration as any)?.profilePicUrl,
                    ...(isForwarded ? { isForwarded: true } : {}),
              ...(adReferral ? { adReferral } : {}),
              ...(adRaw ? { adRaw } : {}),
                    // Preserva o nome original do arquivo de documentos para renderização no frontend
                    ...(mediaType === 'document' && (msg.fileName || msg.message?.documentMessage?.fileName) ? {
                      fileName: msg.fileName || msg.message?.documentMessage?.fileName,
                    } : {}),
                  },
                };
                const { error: concActErr } = await insertActivity(newActivityRecord);
                if (concActErr) {
                  if (concActErr.code === '23505' || concActErr.message?.includes('duplicate key') || concActErr.message?.includes('idx_lead_activities_unique_msg_id')) {
                    console.log('[Webhook] Mensagem concorrente já inserida (dedup atômico):', waMessageId || activityId);
                  } else {
                    console.error('[Webhook] Erro ao inserir lead_activity concorrente:', concActErr);
                  }
                } else if (hasMedia) {
                  mediaJobs.push(() => handleWebhookMedia({
                    activityId, leadId: matchedLead.id, masterId: matchedLead.master_id || tenantMasterId, venueId: matchedLead.venue_id,
                    sourceId: matchedSource?.id, instanceToken, baseUrl: mediaBaseUrl, messageIds: mediaMessageIds,
                    mediaType, storedText: concStoredText, ingestNow: !isHistory,
                  }));
                }
                if (!concActErr) queueAgentNotify(matchedLead.master_id || tenantMasterId, matchedLead.id, activityId, isFromMe, isHistory);
                if (!isHistory) {
                  await supabase.from('leads').update({
                    updated_at: new Date().toISOString(),
                    last_interaction_at: activityIso,
                    last_message_at: activityIso,
                    last_message_direction: isFromMe ? 'outgoing' : 'incoming',
                    last_message_text: lastMessagePreview(text, mediaUrl, mediaType) || null,
                    ...(isFromMe ? { unread_count: 0 } : {}),
                  }).eq('id', matchedLead.id);
                  if (!isFromMe) await supabase.rpc('wa_increment_unread', { p_lead: matchedLead.id, p_by: 1 });
                }
                continue;
              }
            }
          }

          // Numero fixo do Financeiro nunca abre oportunidade: so conversa com quem ja e cliente/lead conhecido
          if ((matchedSource?.configuration as any)?.role === 'financeiro') continue;

          const leadId = crypto.randomUUID();
          const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
          let randomPart = '';
          for (let i = 0; i < 6; i++) {
            randomPart += alphabet[Math.floor(Math.random() * alphabet.length)];
          }
          const leadCode = `LEAD-${randomPart}`;
          const cleanLeadName = (senderName && senderName !== 'Cliente (WhatsApp)' && senderName !== 'WhatsApp App / Web') ? senderName.trim() : leadCode;
          let venueId = targetVenueId || 'v1';
          let funnelId = targetFunnelId;

          // Localiza o masterId da casa para garantir isolamento por tenant no banco
          let venueMasterId: string | null = tenantMasterId;
          if (!venueMasterId && venueId) {
            const { data: vRow } = await supabase.from('venues').select('master_id').eq('id', venueId).maybeSingle();
            if (vRow?.master_id) venueMasterId = vRow.master_id;
          }

          let creationStoredText = text.trim();
          if (mediaUrl && !creationStoredText.startsWith('[media:')) {
            creationStoredText = `[media:${mediaUrl}|${mediaType !== 'text' ? mediaType : 'document'}] ${creationStoredText}`.trim();
          }
          if (!creationStoredText) {
            creationStoredText = isAudio ? 'Mensagem de voz' : mediaType === 'sticker' ? 'Figurinha' : mediaType === 'image' ? 'Foto' : mediaType === 'video' ? 'Vídeo' : mediaType === 'document' ? 'Documento' : 'Mensagem recebida no WhatsApp';
          }

          const initialNoteText = text.trim() || (isAudio ? 'Mensagem de voz' : 'Mensagem no WhatsApp');

          let targetStage = 'new_lead';
          let isPostSaleTarget = false;
          if (funnelId && funnelId !== 'comercial') {
            const { data: fRow } = await supabase.from('commercial_funnels').select('stages, is_post_sale, category, name, is_entry_stage_active').eq('id', funnelId).maybeSingle();
            if (fRow) {
              isPostSaleTarget = Boolean(
                fRow.is_post_sale || 
                fRow.category === 'Pós-Venda' || 
                fRow.category === 'pos_venda'
              );
              const isEntryActive = fRow.is_entry_stage_active !== false;
              if (fRow.stages && Array.isArray(fRow.stages) && fRow.stages.length > 0) {
                if (isEntryActive) {
                  const hasNewLead = fRow.stages.some((s: any) => s.id === 'new_lead');
                  targetStage = hasNewLead ? 'new_lead' : (fRow.stages[0]?.id || 'in_negotiation');
                } else {
                  // Caixa de Entrada desativada: O lead entra DIRETAMENTE na 1ª etapa disponível
                  const nonEntry = fRow.stages.filter((s: any) => s.id !== 'new_lead' && !String(s.name || '').toLowerCase().includes('entrada'));
                  targetStage = nonEntry[0]?.id || fRow.stages[0]?.id || 'in_negotiation';
                }
              }
            }
          }

          if (partnerFunnelId) { isPostSaleTarget = true; targetStage = partnerRole === 'colaborador' ? 'parceiro_colaborador' : 'parceiro_fornecedor'; }

          // HERANÇA AUTOMÁTICA DE CONTRATO ENTRE FUNIS:
          // Se o telefone recebido pertence aos contatos/família de um contrato existente no tenant (master):
          // O novo lead herda automaticamente o contrato vinculado e tags de contrato!
          let autoContractId: string | null = null;
          let autoContractTitle: string | null = null;
          let autoContractCode: string | null = null;
          if (finalPhone && venueMasterId) {
            // Busca no banco (sem o antigo limite de 200 contratos; a coluna contracts.contacts não existe)
            const { data: cRows, error: contractErr } = await supabase.rpc('wa_find_contract_by_phone', { p_master: venueMasterId, p_phone: finalPhone });
            const found = Array.isArray(cRows) ? cRows[0] : cRows;
            if (contractErr) console.warn('[Webhook] Erro ao buscar herança de contrato:', contractErr.message);
            if (found?.id) {
              autoContractId = found.id;
              autoContractTitle = found.contract_title || null;
              autoContractCode = found.contract_code || null;
            }
          }

          // Distribuição Automática (Roleta / Round Robin) do funil comercial na criação pelo webhook
          let assignedSdrId: string | null = null;
          let assignedSdrName: string | null = null;
          let assignedParticipants: any[] = [];
          if (!isPostSaleTarget && funnelId) {
            try {
              const { data: fRow } = await supabase
                .from('commercial_funnels')
                .select('id, distribution_mode, assigned_sdr_ids, round_robin_next_index, venue_distribution_config, duplicate_rule_config')
                .eq('id', funnelId)
                .maybeSingle();
              if (fRow) {
                const venueDistMap = fRow.venue_distribution_config || (fRow.duplicate_rule_config as any)?._venueDistributionConfig || {};
                const venueCfg = venueId ? venueDistMap?.[venueId] : undefined;
                let targetSdrIds: string[] = [];
                let isRoundRobinActive = false;

                if (venueCfg) {
                  if (venueCfg.distributionMode === 'round_robin' && Array.isArray(venueCfg.assignedSdrIds) && venueCfg.assignedSdrIds.length > 0) {
                    targetSdrIds = venueCfg.assignedSdrIds;
                    isRoundRobinActive = true;
                  } else if (venueCfg.distributionMode === 'manual') {
                    isRoundRobinActive = false;
                  }
                }

                if (!isRoundRobinActive && (!venueCfg || venueCfg.distributionMode === 'inherit') && fRow.distribution_mode === 'round_robin' && Array.isArray(fRow.assigned_sdr_ids) && fRow.assigned_sdr_ids.length > 0) {
                  targetSdrIds = fRow.assigned_sdr_ids;
                  isRoundRobinActive = true;
                }

                // Fila mista (colaboradores e agentes): quem decide é o banco (f5_attendance_decide)
                const bankDecides = venueCfg?.distributionMode === 'round_robin' && Array.isArray(venueCfg.queue) && venueCfg.queue.length > 0;
                if (!bankDecides && isRoundRobinActive && targetSdrIds.length > 0) {
                  const { data: collabRows } = await supabase
                    .from('collaborators')
                    .select('id, name, role, avatar_url, active, is_agent')
                    .in('id', targetSdrIds);
                  // agente de IA nunca entra no split de SDR (ele tem campo próprio)
                  const activeById = new Map((collabRows || []).filter((c: any) => c.active !== false && !c.is_agent).map((c: any) => [c.id, c]));
                  // quem está de folga hoje é pulado
                  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date());
                  const { data: offRows } = await supabase.from('collaborator_time_off').select('collaborator_id')
                    .in('collaborator_id', targetSdrIds).lte('start_date', today).gte('end_date', today);
                  const off = new Set((offRows || []).map((r: any) => r.collaborator_id));
                  const working = targetSdrIds.filter(id => !off.has(id));
                  // fora do horário da escala também é pulado; se ninguém estiver no horário, o rodízio segue
                  const { data: onDuty } = await supabase.rpc('f5_on_duty_ids', { p_ids: working });
                  const eligibleSdrs = (Array.isArray(onDuty) && onDuty.length ? onDuty as string[] : working).map(id => activeById.get(id)).filter(Boolean) as any[];
                  if (eligibleSdrs.length > 0) {
                    // Posição da roleta avançada no próprio banco (dois leads simultâneos não caem no mesmo SDR)
                    const { data: rrPos } = await supabase.rpc('wa_next_round_robin', { p_funnel: fRow.id, p_count: eligibleSdrs.length });
                    const currentIndex = typeof rrPos === 'number' ? rrPos : (typeof fRow.round_robin_next_index === 'number' ? fRow.round_robin_next_index : 0);
                    const chosen = eligibleSdrs[currentIndex % eligibleSdrs.length];
                    assignedSdrId = chosen.id;
                    assignedSdrName = chosen.name;
                    assignedParticipants = [{
                      id: crypto.randomUUID(),
                      collaboratorId: chosen.id,
                      collaboratorName: chosen.name,
                      collaboratorRole: chosen.role || 'sdr',
                      collaboratorAvatarUrl: chosen.avatar_url || undefined,
                      action: 'round_robin',
                      timestamp: new Date().toISOString(),
                    }];
                  }
                }
              }
            } catch (rrErr: any) {
              console.warn('[Webhook] Erro na roleta automática de SDR:', rrErr?.message);
            }
          }

          const newLead: any = {
            id: leadId,
            code: partnerFunnelId ? `PAR-${randomPart}` : isPostSaleTarget ? `CLI-${randomPart}` : leadCode,
            name: partnerName || cleanLeadName,
            phone: finalPhone,
            venue_id: venueId,
            funnel_id: funnelId,
            master_id: venueMasterId,
            source_id: matchedSource?.id || null,
            source_name: matchedSource?.name || 'WhatsApp Oficial',
            // Chegou por anúncio: guarda o aplicativo (Instagram ou Facebook) para o card mostrar de onde veio
            ...(/^(instagram|facebook)$/i.test(adReferral?.sourceApp || '') ? { sub_source: /insta/i.test(adReferral!.sourceApp) ? 'Instagram' : 'Facebook' } : {}),
            // Anúncio de origem (clique para o WhatsApp): campos próprios do lead, para filtrar, exibir e medir por criativo
            ...(adReferral && (adReferral.sourceId || adReferral.ctwaClid || adReferral.sourceUrl) ? {
              from_traffic: true, ad_source_id: adReferral.sourceId || null, ad_headline: adReferral.title || null, ad_body: adReferral.body || null,
              ad_source_url: adReferral.sourceUrl || null, ad_media_url: adReferral.storedImageUrl || adReferral.thumbnailUrl || null,
              ad_ctwa_clid: adReferral.ctwaClid || null, ad_first_seen_at: new Date().toISOString(),
            } : {}),
            stage: targetStage,
            group: partnerFunnelId ? 'Parceiros' : isPostSaleTarget ? 'Pós-Venda' : 'WhatsApp',
            is_client: partnerFunnelId ? false : isPostSaleTarget,
            ...(assignedSdrId ? {
              sdr_id: assignedSdrId,
              sdr_name: assignedSdrName,
              assigned_to: assignedSdrName,
              participants: assignedParticipants,
            } : {}),
            tags: [
              ...(partnerFunnelId ? [partnerRole === 'colaborador' ? 'Colaborador' : 'Fornecedor'] : isPostSaleTarget ? ['Cliente'] : []),
              ...(autoContractId ? ['Contrato Vinculado'] : []),
            ],
            unread_count: (isFromMe || isHistory) ? 0 : 1,
            notes: isFromMe ? `Conversa iniciada via WhatsApp: "${initialNoteText}"` : `Primeira mensagem via WhatsApp: "${initialNoteText}"`,
            // Data de ENTRADA: a da mensagem real (historico nunca entra "hoje"); ao vivo e praticamente o mesmo instante
            created_at: activityIso,
            updated_at: new Date().toISOString(),
            last_interaction_at: activityIso,
            last_message_direction: isFromMe ? 'outgoing' : 'incoming',
            last_message_text: lastMessagePreview(text, mediaUrl, mediaType) || null,
            last_message_at: activityIso,
            migrated_to_contract_id: autoContractId,
            custom_field_values: {
              ...(isLid ? { whatsappLid: cleanPhone, whatsapp_lid: cleanPhone } : {}),
              ...(autoContractId ? {
                contractId: autoContractId,
                contractTitle: autoContractTitle,
                contractCode: autoContractCode,
                associated_contract_id: autoContractId,
              } : {}),
            },
          };

          // Criação atômica: trava por funil + número no banco; se outro evento acabou de criar o lead, reaproveita
          const { data: insRows, error: leadErr } = await supabase.rpc('wa_insert_lead_if_absent', {
            p_lead: newLead,
            p_lid: isLid ? cleanPhone : null,
          });
          const insRow = Array.isArray(insRows) ? insRows[0] : insRows;
          if (leadErr && String(leadErr.message || '').includes('LIMITE_DO_PLANO')) {
            // Acima do limite do plano (com a tolerância): o contato fica retido para a conta ver e liberar depois do upgrade
            await supabase.rpc('wa_hold_lead', {
              p_master: venueMasterId, p_venue: venueId, p_inbox: inboxId,
              p_phone: finalPhone || cleanPhone || null, p_name: senderName || null, p_preview: String(text || '').slice(0, 300),
            });
            heldByLimit = true;
            continue;
          }
          if (leadErr || !insRow?.lead_id) {
            // Sem lead não grava a mensagem solta (o evento fica na caixa de entrada para reprocessar)
            throw new Error(`Falha ao criar lead: ${leadErr?.message || 'sem retorno'}`);
          }
          const targetLeadId: string = insRow.lead_id;
          const leadWasCreated = insRow.created === true;
          if (!leadWasCreated) {
            console.log(`[Webhook] Lead ${targetLeadId} já existia no funil (criado por outro evento); mensagem vinculada a ele.`);
          }

          const newLeadActivityId = crypto.randomUUID();
          const { error: actErr } = await insertActivity({
            message_type: messageType || undefined,
            id: newLeadActivityId,
            lead_id: targetLeadId,
            timestamp: activityIso,
            type: 'contact',
            title: isFromMe 
              ? (isAudio ? 'Mensagem de voz enviada (Celular/Web)' : mediaType === 'vcard' ? 'Contato enviado (Celular/Web)' : mediaType === 'sticker' ? 'Figurinha enviada (Celular/Web)' : mediaType === 'image' ? 'Foto enviada (Celular/Web)' : mediaType === 'video' ? 'Vídeo enviado (Celular/Web)' : mediaType === 'document' ? 'Documento enviado (Celular/Web)' : 'Mensagem enviada via WhatsApp (Celular/Web)') 
              : (isAudio ? 'Mensagem de voz recebida' : mediaType === 'vcard' ? 'Contato compartilhado' : mediaType === 'sticker' ? 'Figurinha recebida' : mediaType === 'image' ? 'Foto recebida' : mediaType === 'video' ? 'Vídeo recebido' : mediaType === 'document' ? 'Documento recebido' : 'Mensagem recebida no WhatsApp'),
            text: creationStoredText,
            author_name: isFromMe ? 'WhatsApp App / Web' : (senderName || 'Cliente (WhatsApp)'),
            status: isFromMe ? 'sent' : 'delivered',
            metadata: {
              messageId: waMessageId || undefined,
              ...waIdsMeta,
              senderSourceId: matchedSource?.id,
              senderSourceName: matchedSource?.name,
              senderPhone: (matchedSource?.configuration as any)?.connectedPhone || (matchedSource?.configuration as any)?.whatsappNumber,
              senderAvatar: (matchedSource?.configuration as any)?.connectedAvatar || (matchedSource?.configuration as any)?.profilePicUrl,
              ...(isForwarded ? { isForwarded: true } : {}),
              ...(adReferral ? { adReferral } : {}),
              ...(adRaw ? { adRaw } : {}),
              ...(vcardData ? {
                isContactCard: true,
                contactName: vcardData.contactName,
                contactPhone: vcardData.contactPhone,
                vcard: vcardData.vcard,
              } : {}),
              // Preserva o nome original do arquivo de documentos para renderização no frontend
              ...(mediaType === 'document' && (msg.fileName || msg.message?.documentMessage?.fileName) ? {
                fileName: msg.fileName || msg.message?.documentMessage?.fileName,
              } : {}),
            },
          });
          if (actErr) {
            if (actErr.code === '23505' || actErr.message?.includes('duplicate key') || actErr.message?.includes('idx_lead_activities_unique_msg_id')) {
              console.log('[Webhook] Atividade de novo lead já inserida (dedup atômico):', waMessageId || newLeadActivityId);
            } else {
              console.error('[Webhook] Erro ao inserir lead_activity para novo lead:', actErr);
            }
          } else {
            queueAgentNotify(venueMasterId, targetLeadId, newLeadActivityId, isFromMe, isHistory);
            // Lead que já existia: a mensagem conta como não lida e atualiza a prévia da conversa
            if (!leadWasCreated && !isHistory) {
              await supabase.from('leads').update({
                updated_at: new Date().toISOString(),
                last_interaction_at: activityIso,
                last_message_at: activityIso,
                last_message_direction: isFromMe ? 'outgoing' : 'incoming',
                last_message_text: lastMessagePreview(text, mediaUrl, mediaType) || null,
                ...(isFromMe ? { unread_count: 0 } : {}),
              }).eq('id', targetLeadId);
              if (!isFromMe) await supabase.rpc('wa_increment_unread', { p_lead: targetLeadId, p_by: 1 });
            }
            if (hasMedia) mediaJobs.push(() => handleWebhookMedia({
              activityId: newLeadActivityId, leadId: targetLeadId, masterId: venueMasterId, venueId,
              sourceId: matchedSource?.id, instanceToken, baseUrl: mediaBaseUrl, messageIds: mediaMessageIds,
              mediaType, storedText: creationStoredText, ingestNow: !isHistory,
            }));
          }

        }
      }
    }

    if (inboxId && !heldByLimit) {
      await supabase.from('whatsapp_inbox').update({
        status: 'done', error: null, processed_at: new Date().toISOString(),
        ...(inboxMasterId ? { master_id: inboxMasterId } : {}),
        ...(inboxSourceId ? { source_id: inboxSourceId } : {}),
      }).eq('id', inboxId);
    }
    let mediaDone: Promise<void> = Promise.resolve();
    if (mediaJobs.length > 0) {
      if (isInternalReplay) await runMediaJobs();
      else { mediaDone = runMediaJobs(); waitUntil(mediaDone); }
    }
    // Agentes de IA: com mídia, avisa depois de o arquivo estar no R2 (link permanente no aviso), no máximo 25 s depois
    if (agentJobs.length > 0) {
      const waitMedia = Promise.race([mediaDone.catch(() => undefined), new Promise<void>(r => setTimeout(r, 25_000))]);
      waitUntil(waitMedia.then(() => Promise.all(agentJobs.map(job => job().catch(() => undefined)))).then(() => undefined));
    }
    return res.status(200).json({ success: true, processed: true });
  } catch (error: any) {
    console.error('[UAZAPI Webhook Error]:', error.message);
    if (inboxId) {
      await supabase.from('whatsapp_inbox').update({
        status: 'error', error: String(error?.message || error).slice(0, 1000),
        ...(inboxMasterId ? { master_id: inboxMasterId } : {}),
        ...(inboxSourceId ? { source_id: inboxSourceId } : {}),
      }).eq('id', inboxId);
    }
    return res.status(200).json({ success: false, error: error.message });
  }
}
