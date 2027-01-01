import { sourceServesFunnel } from './funnelFamily';
import { toast } from 'sonner';
import { uazapiService, isUazapiNetworkError } from '../services/uazapiService';
import { leadService, mergeAndSortActivities } from '../services/leadService';
import { whatsappMediaService } from '../services/whatsappMediaService';
import { expandSharedVenueIds } from '../services/venueSharingService';
import { isSupabaseConfigured } from '../lib/supabase';
import { isMessagingPaused, MESSAGING_PAUSED_TEXT } from './messagingPause';
import { isFinanceSource } from './financeSource';
import { isCallsOnlySource } from './callSharing';
import {
  funnelSenders, leadCarriedSourceIds, lastIncomingSourceId, lastInteractionSourceId, lastSystemSentSourceId,
  readManualSender, recommendSender, isPostSaleCard, postSaleSenders, cardVenueIds, signForPartner,
} from './senderResolver';
import { cachedAttendantSourceId } from '../services/attendanceService';
import { generateUuid } from './uuid';
import type { Lead, LeadActivity } from '../types/admin';
import type { Source } from '../types/sources';

/**
 * Envio de WhatsApp fora do Workspace (Acesso Rápido, encaminhar). Mesmas regras do Workspace:
 * só números do funil do lead (e unidades liberadas), recomendação de número, nunca troca sozinho.
 */

export const senderTokenOf = (src: any): string =>
  String(src?.whatsappInstanceId || src?.configuration?.instanceToken || src?.configuration?.token || src?.configuration?.instanceKey || '').trim();

export const isSenderOnline = (src: any): boolean => {
  if (!src || src.status === 'inactive') return false;
  const c = src.configuration || {};
  if (c.connectionStatus === 'disconnected' || c.isConnected === false) return false;
  if (c.connectionStatus === 'connected' || c.isConnected === true) return true;
  return Boolean(c.connectedPhone);
};

export const cleanSenderName = (src: any) => String(src?.name || 'WhatsApp').replace(/\(?F5 System\)?/gi, '').trim() || 'WhatsApp';

export const resolveLeadSender = (lead: Lead, sources: Source[], funnels: any[], venueShareMembership: any): Source | null => {
  const all = (sources || []).filter(s => s.type === 'whatsapp_api' && !isFinanceSource(s) && !isCallsOnlySource(s) && Boolean(senderTokenOf(s) || (s.configuration as any)?.connectedPhone));
  const venueId = lead.venueId;
  const attendantId = cachedAttendantSourceId(lead);
  const carried = [...leadCarriedSourceIds(lead as any, lead.activities), ...(attendantId ? [attendantId] : [])];
  const byVenue = all.filter(s => carried.includes(s.id) || sourceServesFunnel(s, lead.funnelId) || ((venueId && venueId !== 'all' && venueId !== 'multi')
    ? expandSharedVenueIds(venueShareMembership, [venueId], 'connections').includes(s.venueId)
    : true));
  // Cliente e parceiro: numeros do pos-venda do negocio, sugerindo o que a pessoa usou (comercial so pela conversa aberta)
  if (isPostSaleCard(lead, funnels)) {
    const venues = expandSharedVenueIds(venueShareMembership, cardVenueIds(lead, funnels), 'connections');
    const post = postSaleSenders(all as any[], funnels, venues, () => true);
    if (post.length) {
      const incoming = lastIncomingSourceId(lead.activities);
      const id = post.some(s => s.id === incoming) ? incoming : recommendSender(post.map(s => s.id), {
        manualId: readManualSender(lead.id), attendantId, lastSentId: lastSystemSentSourceId(lead.activities), originId: lead.sourceId,
      })?.id;
      return (post.find(s => s.id === id) as Source) || null;
    }
  }
  const allowed = lead.funnelId
    ? funnelSenders(byVenue as any[], funnels.find(f => f.id === lead.funnelId) || { id: lead.funnelId }, () => true, carried)
    : byVenue;
  const rec = recommendSender(allowed.map(s => s.id), {
    manualId: readManualSender(lead.id),
    attendantId,
    lastInteractionId: lastInteractionSourceId(lead.activities),
    lastIncomingId: lastIncomingSourceId(lead.activities),
    lastSentId: lastSystemSentSourceId(lead.activities),
    originId: lead.sourceId,
  });
  return (allowed.find(s => s.id === rec?.id) as Source) || null;
};

export interface LeadMessagingCtx {
  sources: Source[];
  funnels: any[];
  venueShareMembership: any;
  currentUser: { id?: string; name?: string; avatarUrl?: string } | null;
  updateLeadData: (leadId: string, data: Partial<Lead>) => void;
  updateLeadActivity: (leadId: string, activityId: string, updates: Partial<LeadActivity>) => void;
}

export type LeadSendKind = 'text' | 'image' | 'video' | 'audio' | 'voice' | 'document';

export interface LeadSendInput {
  kind: LeadSendKind;
  text?: string;
  /** Arquivo novo (vai para o R2 antes do envio) */
  file?: File | Blob;
  /** Arquivo já hospedado (encaminhar) */
  mediaUrl?: string;
  fileName?: string;
  forward?: boolean;
  durationMs?: number;
}

const titleFor = (kind: LeadSendKind, fileName?: string) => {
  switch (kind) {
    case 'image': return 'Foto enviada';
    case 'video': return 'Vídeo enviado';
    case 'audio': return 'Áudio enviado';
    case 'voice': return 'Áudio enviado';
    case 'document': return `Documento: ${fileName || 'arquivo'}`;
    default: return 'Mensagem enviada via WhatsApp';
  }
};

export const mediaKindOfFile = (file: File): LeadSendKind => {
  const t = (file.type || '').toLowerCase();
  if (t.startsWith('image/')) return 'image';
  if (t.startsWith('video/')) return 'video';
  if (t.startsWith('audio/')) return 'audio';
  return 'document';
};

/** Envia para o lead e registra na conversa. Devolve true se saiu (ou foi confirmado). */
export async function sendToLead(ctx: LeadMessagingCtx, lead: Lead, input: LeadSendInput): Promise<boolean> {
  if (isMessagingPaused()) { toast.error(MESSAGING_PAUSED_TEXT); return false; }
  const sender = resolveLeadSender(lead, ctx.sources, ctx.funnels, ctx.venueShareMembership);
  const token = senderTokenOf(sender);
  if (!sender || !token) { toast.warning(`Nenhum WhatsApp habilitado para envio no funil de ${lead.name || 'este lead'}.`); return false; }
  if (!isSenderOnline(sender)) { toast.error(`O WhatsApp ${cleanSenderName(sender)} está desconectado.`); return false; }
  const phone = lead.phone;
  if (!phone) { toast.error('Lead sem telefone.'); return false; }

  const body = signForPartner((input.text || '').trim(), lead, ctx.funnels, ctx.currentUser?.name);
  const isMedia = input.kind !== 'text';
  if (!isMedia && !body) return false;

  const lastTime = (lead.activities || []).reduce((max, a) => Math.max(max, new Date(a.timestamp || 0).getTime()), 0);
  const ts = new Date(Math.max(Date.now(), lastTime + 1000)).toISOString();
  const cfg = (sender.configuration as any) || {};
  const fileName = input.fileName || (input.file as File | undefined)?.name || undefined;
  const mediaType = input.kind === 'voice' ? 'audio' : (isMedia ? input.kind : undefined);

  const activity: LeadActivity = {
    id: generateUuid(),
    leadId: lead.id,
    timestamp: ts,
    type: 'contact',
    title: titleFor(input.kind, fileName),
    text: body,
    authorName: ctx.currentUser?.name || 'Equipe',
    authorId: ctx.currentUser?.id,
    authorAvatarUrl: ctx.currentUser?.avatarUrl,
    status: 'sending',
    instanceId: sender.id,
    ...(isMedia ? { mediaUrl: input.mediaUrl, mediaType: mediaType as any } : {}),
    metadata: {
      sentFromApp: true,
      instanceId: sender.id,
      recipientPhone: phone,
      senderSourceId: sender.id,
      senderSourceName: cleanSenderName(sender),
      senderPhone: cfg.connectedPhone || cfg.whatsappNumber || '',
      senderAvatar: cfg.profilePicUrl || cfg.avatarUrl || '',
      senderProfileName: cfg.connectedProfileName || '',
      ...(fileName ? { fileName } : {}),
      ...(input.forward ? { isForwarded: true } : {}),
      ...(input.durationMs ? { mediaDuration: Math.round(input.durationMs / 1000) } : {}),
      isOptimistic: true,
    },
  };
  const preview = body || (input.kind === 'image' ? 'Foto' : input.kind === 'video' ? 'Vídeo' : input.kind === 'document' ? 'Documento' : 'Áudio');
  const leadPatch = {
    updatedAt: new Date().toISOString().split('T')[0],
    lastInteractionAt: ts,
    lastMessageDirection: 'outgoing' as const,
    lastMessageText: preview.slice(0, 200),
    lastMessageAt: ts,
  };
  ctx.updateLeadData(lead.id, { activities: mergeAndSortActivities(lead.activities || [], [activity], lead.id), ...leadPatch });

  const persist = (a: LeadActivity, alsoLead: boolean) => {
    if (!isSupabaseConfigured) return;
    leadService.addActivity(lead.id, a).catch(err => console.error('Erro ao salvar mensagem:', err));
    if (alsoLead) leadService.update(lead.id, leadPatch).catch(() => { });
  };

  let url = input.mediaUrl;
  try {
    if (isMedia && input.file && !url) {
      url = (await whatsappMediaService.uploadOutboundMedia(input.file, token)).publicUrl;
      ctx.updateLeadActivity(lead.id, activity.id, { mediaUrl: url, mediaType: mediaType as any });
    }
    let res: any;
    if (!isMedia) {
      res = await uazapiService.sendText(token, {
        number: phone, text: body, readchat: true, track_source: 'f5_system', track_id: `msg_${Date.now()}`,
        ...(input.forward ? { forward: true } : {}),
      });
    } else {
      if (!url) throw new Error('Arquivo indisponível');
      const type = input.kind === 'voice' ? 'myaudio' : input.kind === 'audio' ? 'audio' : input.kind;
      res = await uazapiService.sendMedia(token, {
        number: phone,
        type: type as any,
        file: url,
        text: body || undefined,
        fileName,
        ...(input.kind === 'document' ? { docName: fileName } : {}),
        ptt: input.kind === 'voice',
        delay: 0,
        ...(input.forward ? { forward: true } : {}),
      });
    }
    if (res?.error || res?.status === 'error') throw new Error(res?.message || res?.error || 'Erro do WhatsApp');
    const messageId = res?.messageId || res?.key?.id || res?.id || undefined;
    ctx.updateLeadActivity(lead.id, activity.id, { status: 'sent', errorMessage: undefined, messageId });
    persist({ ...activity, mediaUrl: url, status: 'sent', messageId }, true);
    return true;
  } catch (err: any) {
    // Texto sem resposta do servidor pode ter saído: confere antes de marcar falha
    if (!isMedia && isUazapiNetworkError(err)) {
      try {
        const recent = await uazapiService.fetchChatMessages(token, phone.replace(/\D/g, ''), 10);
        const mine: any = [...recent].reverse().find((m: any) => (m?.fromMe === true || m?.key?.fromMe === true)
          && String(m?.text || m?.content?.text || m?.body || m?.message?.conversation || '').trim() === body);
        const confirmedId = mine ? String(mine.messageid || mine.key?.id || mine.id || '') || null : null;
        if (confirmedId) {
          ctx.updateLeadActivity(lead.id, activity.id, { status: 'sent', errorMessage: undefined, messageId: confirmedId });
          persist({ ...activity, status: 'sent', messageId: confirmedId }, true);
          return true;
        }
      } catch { /* segue como falha */ }
    }
    const errMsg = err?.message || 'Falha ao enviar pelo WhatsApp';
    ctx.updateLeadActivity(lead.id, activity.id, { status: 'failed', errorMessage: errMsg });
    persist({ ...activity, mediaUrl: url, status: 'failed', errorMessage: errMsg }, false);
    toast.error(`Mensagem para ${lead.name || 'o lead'} não enviada.`);
    return false;
  }
}

/** Marca a conversa como encerrada (mesmo registro do Workspace: "Conversa Encerrada") */
export function closeLeadConversation(ctx: LeadMessagingCtx, lead: Lead) {
  const lastTime = (lead.activities || []).reduce((max, a) => Math.max(max, new Date(a.timestamp || 0).getTime()), 0);
  const ts = new Date(Math.max(Date.now(), lastTime + 1000)).toISOString();
  const act: LeadActivity = {
    id: generateUuid(),
    leadId: lead.id,
    type: 'contact',
    title: 'Conversa Encerrada',
    text: `Atendimento encerrado por ${ctx.currentUser?.name || 'Equipe'}`,
    authorName: ctx.currentUser?.name || 'Equipe',
    authorId: ctx.currentUser?.id || 'team',
    authorAvatarUrl: ctx.currentUser?.avatarUrl,
    timestamp: ts,
    status: 'read',
  };
  (act as any).metadata = {
    isSessionEnd: true, closedById: ctx.currentUser?.id, closedByName: ctx.currentUser?.name,
    recipientPhone: lead.phone, phone: lead.phone, fromMe: true,
  };
  ctx.updateLeadData(lead.id, { activities: [...(lead.activities || []), act], updatedAt: ts, unreadCount: 0, lastMessageDirection: 'outgoing' });
  if (isSupabaseConfigured) {
    leadService.addActivity(lead.id, act).catch(err => console.error('Erro ao encerrar conversa:', err));
    leadService.update(lead.id, { updatedAt: ts, unreadCount: 0, lastMessageDirection: 'outgoing' }).catch(() => { });
  }
}

/** Reage (emoji) a uma mensagem recebida. Emoji igual ao atual remove a reação. */
export async function reactToLeadMessage(
  ctx: LeadMessagingCtx & { sources: Source[] }, lead: Lead, act: LeadActivity, emoji: string,
): Promise<boolean> {
  if (isMessagingPaused()) { toast.error(MESSAGING_PAUSED_TEXT); return false; }
  const msgId = String(act.messageId || act.metadata?.messageId || '').split(':').pop() || '';
  if (!msgId) { toast.warning('Esta mensagem ainda não tem identificação do WhatsApp para receber reação.'); return false; }
  const srcId = act.instanceId || act.metadata?.instanceId || act.metadata?.senderSourceId || act.metadata?.sourceId;
  const src = (ctx.sources || []).find(s => s.id === srcId) || resolveLeadSender(lead, ctx.sources, ctx.funnels, ctx.venueShareMembership);
  const token = senderTokenOf(src);
  if (!token) { toast.warning('Número de WhatsApp desta conversa indisponível.'); return false; }
  const current = act.metadata?.reactions?.me as string | undefined;
  const next = current === emoji ? '' : emoji;
  const ok = await uazapiService.reactMessage(token, { id: msgId, text: next }).catch(() => false);
  if (!ok) { toast.error('Não foi possível reagir (o WhatsApp só aceita reação em mensagens de até 7 dias).'); return false; }
  const reactions = { ...(act.metadata?.reactions || {}) };
  if (next) reactions.me = next; else delete reactions.me;
  const metadata = { ...(act.metadata || {}), reactions };
  ctx.updateLeadActivity(lead.id, act.id, { metadata } as any);
  if (isSupabaseConfigured) void leadService.updateActivity(act.id, { metadata } as any);
  return true;
}
