import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { CheckCheck, Check, Clock, AlertCircle, ExternalLink, Loader2, Send, Image as ImageIcon, FileText, Mic, Video } from 'lucide-react';
import { toast } from 'sonner';
import { useAdminState } from '../../context/AdminStateContext';
import { uazapiService, isUazapiNetworkError } from '../../services/uazapiService';
import { leadService, mergeAndSortActivities } from '../../services/leadService';
import { expandSharedVenueIds } from '../../services/venueSharingService';
import { isSupabaseConfigured } from '../../lib/supabase';
import { isMessagingPaused, MESSAGING_PAUSED_TEXT } from '../../utils/messagingPause';
import { isFinanceSource } from '../../utils/financeSource';
import {
  funnelSenders, leadCarriedSourceIds, lastIncomingSourceId, lastInteractionSourceId, lastSystemSentSourceId,
  readManualSender, recommendSender,
} from '../../utils/senderResolver';
import { isCollaboratorAssignedToLead, isManagerLike } from '../../utils/funnelResponsibility';
import { formatPhone } from '../../utils/phoneFormatter';
import { generateUuid } from '../../utils/uuid';
import type { Lead, LeadActivity } from '../../types/admin';

/**
 * Resposta rápida de WhatsApp a partir do Acesso Rápido (topo do portal).
 * Usa as mesmas regras de número do Workspace: só chips do funil do lead, sem trocar de número sozinho.
 * Texto apenas; para mídia, notas e demais recursos, "Abrir conversa completa".
 */

const drafts = new Map<string, string>();

const isIncoming = (a: LeadActivity) =>
  a.metadata?.fromMe === false || /recebid|compartilhad/i.test(a.title || '');

const tokenOf = (src: any): string =>
  String(src?.whatsappInstanceId || src?.configuration?.instanceToken || src?.configuration?.token || src?.configuration?.instanceKey || '').trim();

const isOnline = (src: any): boolean => {
  if (!src || src.status === 'inactive') return false;
  const c = src.configuration || {};
  if (c.connectionStatus === 'disconnected' || c.isConnected === false) return false;
  if (c.connectionStatus === 'connected' || c.isConnected === true) return true;
  return Boolean(c.connectedPhone);
};

const mediaLabel = (a: LeadActivity) => {
  switch (a.mediaType) {
    case 'image': return { icon: ImageIcon, label: 'Foto' };
    case 'video': return { icon: Video, label: 'Vídeo' };
    case 'audio': return { icon: Mic, label: 'Áudio' };
    case 'document': return { icon: FileText, label: 'Documento' };
    case 'sticker': return { icon: ImageIcon, label: 'Figurinha' };
    default: return null;
  }
};

interface Props {
  lead: Lead;
  anchor: DOMRect;
  onClose: () => void;
  onOpenFull: () => void;
  onMouseEnter: () => void;
  onMouseLeave: () => void;
}

export const QuickLeadChat: React.FC<Props> = ({ lead, anchor, onClose, onOpenFull, onMouseEnter, onMouseLeave }) => {
  const {
    sources, funnels, venueShareMembership, currentUser, viewingAsCollaborator,
    updateLeadData, updateLeadActivity, markLeadAsRead, prefetchLeadConversations,
  } = useAdminState();
  const effectiveUser = viewingAsCollaborator || currentUser;
  const [text, setText] = useState(() => drafts.get(lead.id) || '');
  const [loading, setLoading] = useState(!(lead.activities && lead.activities.length > 0));
  const scrollRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  // Conversa carregada + marcada como lida ao abrir
  useEffect(() => {
    if ((lead.unreadCount || 0) > 0) void markLeadAsRead(lead.id);
    if (!(lead.activities && lead.activities.length > 0)) {
      prefetchLeadConversations([lead.id], 30).finally(() => setLoading(false));
    }
    requestAnimationFrame(() => inputRef.current?.focus());
  }, [lead.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // Mensagens novas chegando com o pop-up aberto também contam como lidas
  useEffect(() => {
    if ((lead.unreadCount || 0) > 0) void markLeadAsRead(lead.id);
  }, [lead.unreadCount]); // eslint-disable-line react-hooks/exhaustive-deps

  const messages = useMemo(
    () => (lead.activities || []).filter(a => a.type === 'contact').slice(-30),
    [lead.activities],
  );

  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages.length]);

  // Número de envio: mesmo critério do Workspace (funil do lead, unidade/compartilhamento, recomendação)
  const sender = useMemo(() => {
    const all = (sources || []).filter(s => s.type === 'whatsapp_api' && !isFinanceSource(s) && Boolean(tokenOf(s) || (s.configuration as any)?.connectedPhone));
    const venueId = lead.venueId;
    const byVenue = all.filter(s => (venueId && venueId !== 'all' && venueId !== 'multi')
      ? expandSharedVenueIds(venueShareMembership, [venueId], 'connections').includes(s.venueId)
      : true);
    const allowed = lead.funnelId
      ? funnelSenders(byVenue, funnels.find(f => f.id === lead.funnelId) || { id: lead.funnelId }, () => true, leadCarriedSourceIds(lead as any, lead.activities))
      : byVenue;
    const rec = recommendSender(allowed.map(s => s.id), {
      manualId: readManualSender(lead.id),
      lastInteractionId: lastInteractionSourceId(lead.activities),
      lastIncomingId: lastIncomingSourceId(lead.activities),
      lastSentId: lastSystemSentSourceId(lead.activities),
      originId: lead.sourceId,
    });
    return allowed.find(s => s.id === rec?.id) || null;
  }, [sources, funnels, venueShareMembership, lead]);

  const canSend = Boolean(effectiveUser && (isManagerLike(effectiveUser) || isCollaboratorAssignedToLead(lead, effectiveUser)));

  const send = async () => {
    const body = text.trim();
    if (!body) return;
    if (isMessagingPaused()) { toast.error(MESSAGING_PAUSED_TEXT); return; }
    if (!canSend) { toast.warning('Só o responsável pelo lead (ou a gestão) pode responder.'); return; }
    const token = tokenOf(sender);
    if (!sender || !token) { toast.warning('Nenhum WhatsApp habilitado para envio neste funil.'); return; }
    if (!isOnline(sender)) { toast.error(`O WhatsApp ${sender.name} está desconectado. Abra a conversa completa para escolher outro número.`); return; }
    const phone = lead.phone;
    if (!phone) { toast.error('Lead sem telefone.'); return; }

    setText('');
    drafts.delete(lead.id);
    const lastTime = (lead.activities || []).reduce((max, a) => Math.max(max, new Date(a.timestamp || 0).getTime()), 0);
    const ts = new Date(Math.max(Date.now(), lastTime + 1000)).toISOString();
    const cfg = (sender.configuration as any) || {};
    const activity: LeadActivity = {
      id: generateUuid(),
      leadId: lead.id,
      timestamp: ts,
      type: 'contact',
      title: 'Mensagem enviada via WhatsApp',
      text: body,
      authorName: currentUser?.name || 'Equipe',
      authorId: currentUser?.id,
      authorAvatarUrl: currentUser?.avatarUrl,
      status: 'sending',
      instanceId: sender.id,
      metadata: {
        sentFromApp: true,
        instanceId: sender.id,
        recipientPhone: phone,
        senderSourceId: sender.id,
        senderSourceName: String(sender.name || 'WhatsApp').replace(/\(?F5 System\)?/gi, '').trim() || 'WhatsApp',
        senderPhone: cfg.connectedPhone || cfg.whatsappNumber || '',
        senderAvatar: cfg.profilePicUrl || cfg.avatarUrl || '',
        senderProfileName: cfg.connectedProfileName || '',
        quickReply: true,
        isOptimistic: true,
      },
    };
    const leadPatch = {
      updatedAt: new Date().toISOString().split('T')[0],
      lastInteractionAt: ts,
      lastMessageDirection: 'outgoing' as const,
      lastMessageText: body.slice(0, 200),
      lastMessageAt: ts,
    };
    updateLeadData(lead.id, { activities: mergeAndSortActivities(lead.activities || [], [activity], lead.id), ...leadPatch });

    const persist = (a: LeadActivity, alsoLead: boolean) => {
      if (!isSupabaseConfigured) return;
      leadService.addActivity(lead.id, a).catch(err => console.error('Erro ao salvar mensagem:', err));
      if (alsoLead) leadService.update(lead.id, leadPatch).catch(() => { });
    };

    try {
      const res: any = await uazapiService.sendText(token, {
        number: phone,
        text: body,
        readchat: true,
        track_source: 'f5_system',
        track_id: `msg_${Date.now()}`,
      });
      if (res?.error || res?.status === 'error') throw new Error(res?.message || res?.error || 'Erro do WhatsApp');
      const messageId = res?.messageId || res?.key?.id || res?.id || undefined;
      updateLeadActivity(lead.id, activity.id, { status: 'sent', errorMessage: undefined, messageId });
      persist({ ...activity, status: 'sent', messageId }, true);
    } catch (err: any) {
      // Sem resposta do servidor a mensagem pode ter saído: confere antes de marcar falha
      let confirmedId: string | null = null;
      if (isUazapiNetworkError(err)) {
        try {
          const recent = await uazapiService.fetchChatMessages(token, phone.replace(/\D/g, ''), 10);
          const mine = [...recent].reverse().find((m: any) => (m?.fromMe === true || m?.key?.fromMe === true)
            && String(m?.text || m?.content?.text || m?.body || m?.message?.conversation || '').trim() === body);
          confirmedId = mine ? String((mine as any).messageid || (mine as any).key?.id || (mine as any).id || '') || null : null;
        } catch { /* segue como falha */ }
      }
      if (confirmedId) {
        updateLeadActivity(lead.id, activity.id, { status: 'sent', errorMessage: undefined, messageId: confirmedId });
        persist({ ...activity, status: 'sent', messageId: confirmedId }, true);
        return;
      }
      const errMsg = err?.message || 'Falha ao enviar pelo WhatsApp';
      updateLeadActivity(lead.id, activity.id, { status: 'failed', errorMessage: errMsg });
      persist({ ...activity, status: 'failed', errorMessage: errMsg }, false);
      toast.error('Mensagem não enviada. Abra a conversa completa para reenviar.');
    }
  };

  // Posição: abaixo do círculo, sem sair da tela
  const width = 360;
  const left = Math.max(8, Math.min(anchor.left + anchor.width / 2 - width / 2, window.innerWidth - width - 8));
  const top = anchor.bottom + 8;

  return (
    <div
      onMouseEnter={onMouseEnter}
      onMouseLeave={onMouseLeave}
      onKeyDown={e => { if (e.key === 'Escape') onClose(); }}
      style={{
        position: 'fixed', top, left, width, height: 440, zIndex: 1050, display: 'flex', flexDirection: 'column',
        background: 'var(--adm-bg-card)', border: '1px solid var(--adm-border)', borderRadius: 14, overflow: 'hidden',
        boxShadow: '0 18px 48px rgba(0,0,0,0.38)', fontFamily: "'Inter', sans-serif",
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '10px 12px', borderBottom: '1px solid var(--adm-border)' }}>
        {lead.avatarUrl ? (
          <img src={lead.avatarUrl} alt={lead.name} style={{ width: 32, height: 32, borderRadius: '50%', objectFit: 'cover' }} />
        ) : (
          <div style={{ width: 32, height: 32, borderRadius: '50%', background: 'rgba(16,185,129,0.15)', color: '#10B981', display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 800, fontSize: '0.72rem' }}>
            {(lead.name || 'L').trim().split(/\s+/).slice(0, 2).map(p => p[0]).join('').toUpperCase()}
          </div>
        )}
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontWeight: 800, fontSize: '0.86rem', color: 'var(--adm-text-title)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{lead.name || lead.code}</div>
          <div style={{ fontSize: '0.68rem', color: 'var(--adm-text-muted)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            {formatPhone(lead.phone || '')}{sender ? ` · via ${String(sender.name || '').replace(/\(?F5 System\)?/gi, '').trim()}` : ''}
          </div>
        </div>
        <button
          type="button"
          onClick={onOpenFull}
          title="Abrir conversa completa"
          style={{ display: 'inline-flex', alignItems: 'center', gap: 4, padding: '5px 8px', borderRadius: 8, border: '1px solid var(--adm-border)', background: 'var(--adm-bg-input)', color: 'var(--adm-text-title)', fontSize: '0.7rem', fontWeight: 700, cursor: 'pointer' }}
        >
          <ExternalLink size={12} /> Completa
        </button>
      </div>

      <div ref={scrollRef} style={{ flex: 1, overflowY: 'auto', padding: '10px 12px', display: 'flex', flexDirection: 'column', gap: 4, background: 'var(--adm-bg-app)' }}>
        {loading && messages.length === 0 && (
          <div style={{ display: 'flex', justifyContent: 'center', padding: 20, color: 'var(--adm-text-muted)' }}><Loader2 size={16} className="animate-spin" /></div>
        )}
        {!loading && messages.length === 0 && (
          <div style={{ textAlign: 'center', fontSize: '0.78rem', color: 'var(--adm-text-muted)', padding: 20 }}>Sem mensagens ainda.</div>
        )}
        {messages.map(m => {
          const incoming = isIncoming(m);
          const media = mediaLabel(m);
          const MediaIcon = media?.icon;
          const time = new Date(m.timestamp).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
          return (
            <div key={m.id} style={{ display: 'flex', justifyContent: incoming ? 'flex-start' : 'flex-end' }}>
              <div style={{
                maxWidth: '82%', padding: '6px 10px', borderRadius: incoming ? '12px 12px 12px 4px' : '12px 12px 4px 12px',
                background: incoming ? 'var(--adm-bg-card)' : 'rgba(16,185,129,0.16)', border: '1px solid var(--adm-border)',
                color: 'var(--adm-text-title)', fontSize: '0.8rem', lineHeight: 1.4, whiteSpace: 'pre-wrap', wordBreak: 'break-word',
              }}>
                {media && MediaIcon && (
                  <div style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: '0.72rem', color: 'var(--adm-text-muted)', marginBottom: m.text ? 3 : 0 }}>
                    <MediaIcon size={12} /> {media.label}
                  </div>
                )}
                {m.text && <div>{m.text}</div>}
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: 3, fontSize: '0.62rem', color: 'var(--adm-text-muted)', marginTop: 2 }}>
                  {time}
                  {!incoming && (m.status === 'sending' ? <Clock size={11} /> : m.status === 'failed' ? <AlertCircle size={11} color="#EF4444" /> : m.status === 'read' ? <CheckCheck size={11} color="#14A9D7" /> : m.status === 'delivered' ? <CheckCheck size={11} /> : <Check size={11} />)}
                </div>
              </div>
            </div>
          );
        })}
      </div>

      <div style={{ display: 'flex', alignItems: 'flex-end', gap: 6, padding: 10, borderTop: '1px solid var(--adm-border)' }}>
        <textarea
          ref={inputRef}
          value={text}
          rows={1}
          disabled={!canSend}
          placeholder={canSend ? 'Resposta rápida (Enter envia)' : 'Somente o responsável pode responder'}
          onChange={e => { setText(e.target.value); drafts.set(lead.id, e.target.value); }}
          onKeyDown={e => {
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void send(); }
          }}
          style={{
            flex: 1, resize: 'none', maxHeight: 110, minHeight: 36, padding: '8px 10px', borderRadius: 10, boxSizing: 'border-box',
            border: '1px solid var(--adm-border)', background: 'var(--adm-bg-input)', color: 'var(--adm-text-title)',
            fontSize: '0.82rem', fontFamily: 'inherit', outline: 'none',
          }}
        />
        <button
          type="button"
          onClick={() => void send()}
          disabled={!text.trim() || !canSend}
          title="Enviar"
          style={{ width: 36, height: 36, borderRadius: '50%', border: 'none', background: '#10B981', color: '#FFF', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', opacity: !text.trim() || !canSend ? 0.5 : 1, flexShrink: 0 }}
        >
          <Send size={15} />
        </button>
      </div>
    </div>
  );
};
