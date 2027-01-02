import { isSentMessage } from '../utils/sentMessage';
import { productivityService } from './productivityService';
import { isDemoMode } from '../demo/demoMode';
import { supabase, isSupabaseConfigured } from '../lib/supabase';
import { isUuid, generateUuid } from '../utils/uuid';
import { generateBase36Code, contactService } from './contactService';
import { isLidIdentifier, sanitizeBrazilianPhone, isInternationalPhone } from '../utils/phoneFormatter';
import { fetchAllRows } from '../utils/fetchAllRows';
import { chatCache } from '../utils/chatCache';
import { leadRowCache } from '../utils/leadRowCache';
import type { Lead, LeadActivity, LeadParticipant, WaMessageType } from '../types/admin';
import { WA_LABEL, documentLabel, isAudioLabel } from '../utils/whatsappMediaLabels';

export function mapLeadToDatabase(lead: Partial<Lead>): Record<string, any> {
  const payload: Record<string, any> = {};
  if (lead.code !== undefined) payload.code = lead.code;
  if (lead.name !== undefined) payload.name = lead.name;
  if (lead.phone !== undefined) {
    const rawP = typeof lead.phone === 'string' ? lead.phone.trim() : '';
    if (!rawP) {
      payload.phone = '';
    } else if (isLidIdentifier(rawP)) {
      payload.phone = rawP;
    } else {
      const cleanDigits = sanitizeBrazilianPhone(rawP);
      if (cleanDigits) {
        payload.phone = cleanDigits.length >= 10 && !cleanDigits.startsWith('55') && !isInternationalPhone(rawP)
          ? `55${cleanDigits}`
          : cleanDigits;
      } else {
        payload.phone = rawP;
      }
    }
  }
  if (lead.age !== undefined) payload.age = lead.age;
  if (lead.group !== undefined) payload.group = lead.group;
  if (lead.notes !== undefined) payload.notes = lead.notes;
  if (lead.stage !== undefined) payload.stage = lead.stage;
  if (lead.isValidated !== undefined) payload.is_validated = lead.isValidated;
  if (lead.pointsGranted !== undefined) payload.points_granted = lead.pointsGranted;
  if (lead.rejectionReason !== undefined) payload.rejection_reason = lead.rejectionReason;
  if (lead.funnelEnteredAt !== undefined) payload.funnel_entered_at = lead.funnelEnteredAt;
  
  if (lead.sourceId !== undefined) payload.source_id = isUuid(lead.sourceId) ? lead.sourceId : null;
  if (lead.sourceName !== undefined) {
    payload.source_name = lead.sourceName;
  } else if (lead.source !== undefined) {
    payload.source_name = String(lead.source);
  }
  if (lead.subSource !== undefined) payload.sub_source = lead.subSource;

  if (lead.mqlScore !== undefined) payload.mql_score = lead.mqlScore;
  if (lead.mqlLevel !== undefined) payload.mql_level = lead.mqlLevel;
  if (lead.mqlAnswers !== undefined) payload.mql_answers = lead.mqlAnswers;
  if (lead.mqlSnapshot !== undefined) payload.mql_snapshot = lead.mqlSnapshot;

  if (lead.sdrId !== undefined) payload.sdr_id = (lead.sdrId && isUuid(lead.sdrId)) ? lead.sdrId : null;
  if (lead.sdrName !== undefined) payload.sdr_name = lead.sdrName || null;
  if (lead.closerId !== undefined) payload.closer_id = (lead.closerId && isUuid(lead.closerId)) ? lead.closerId : null;
  if (lead.closerName !== undefined) payload.closer_name = lead.closerName || null;
  if (lead.assignedTo !== undefined) payload.assigned_to = lead.assignedTo || null;
  
  if (lead.dealValue !== undefined) payload.deal_value = lead.dealValue;
  if (lead.packageSold !== undefined) payload.package_sold = lead.packageSold;
  if (lead.productItemId !== undefined) payload.product_item_id = lead.productItemId || null;
  if (lead.productQty !== undefined) payload.product_qty = lead.productQty || null;
  if (lead.contractDate !== undefined) {
    const cd = typeof lead.contractDate === 'string' ? lead.contractDate.trim() : '';
    payload.contract_date = cd && cd !== 'null' && cd !== 'undefined' ? cd : null;
  }
  if (lead.partyDate !== undefined || lead.eventDate !== undefined) {
    const pd = typeof (lead.partyDate || lead.eventDate) === 'string' ? (lead.partyDate || lead.eventDate)!.trim() : '';
    payload.party_date = pd && pd !== 'null' && pd !== 'undefined' ? pd : null;
  }
  
  if (lead.venueId !== undefined) payload.venue_id = isUuid(lead.venueId) ? lead.venueId : null;
  if (lead.venueName !== undefined) payload.venue_name = lead.venueName;
  if ((lead as any).funnelId !== undefined) {
    const rawFId = (lead as any).funnelId;
    payload.funnel_id = isUuid(rawFId) ? rawFId : null;
  }
  if (lead.debutanteId !== undefined) payload.debutante_id = isUuid(lead.debutanteId) ? lead.debutanteId : null;
  if (lead.debutanteName !== undefined) payload.debutante_name = lead.debutanteName;
  if (lead.debutanteSlug !== undefined) payload.debutante_slug = lead.debutanteSlug;
  if (lead.masterId !== undefined) payload.master_id = isUuid(lead.masterId) ? lead.masterId : null;
  if (lead.contactId !== undefined) payload.contact_id = (lead.contactId && isUuid(lead.contactId)) ? lead.contactId : null;
  if ((lead as any).contact_id !== undefined) payload.contact_id = ((lead as any).contact_id && isUuid((lead as any).contact_id)) ? (lead as any).contact_id : null;
  if ((lead as any).contractId !== undefined) payload.contract_id = ((lead as any).contractId && isUuid((lead as any).contractId)) ? (lead as any).contractId : null;
  if ((lead as any).contract_id !== undefined) payload.contract_id = ((lead as any).contract_id && isUuid((lead as any).contract_id)) ? (lead as any).contract_id : payload.contract_id;
  if ((lead as any).associated_contract_id !== undefined) payload.contract_id = ((lead as any).associated_contract_id && isUuid((lead as any).associated_contract_id)) ? (lead as any).associated_contract_id : payload.contract_id;
  if (lead.isClient !== undefined) payload.is_client = Boolean(lead.isClient);
  if (lead.commercialCode !== undefined) payload.commercial_code = lead.commercialCode;
  if (lead.customFieldsData !== undefined) payload.custom_fields_data = lead.customFieldsData;

  if (lead.email !== undefined) payload.email = lead.email;
  if (lead.neighborhood !== undefined) payload.neighborhood = lead.neighborhood;
  if (lead.address !== undefined) payload.address = lead.address;
  if (lead.contacts !== undefined) payload.contacts = lead.contacts;
  if (lead.primaryContactRole !== undefined) payload.primary_contact_role = lead.primaryContactRole;
  if (lead.eventType !== undefined) payload.event_type = lead.eventType;
  if (lead.eventDate !== undefined) {
    const ed = typeof lead.eventDate === 'string' ? lead.eventDate.trim() : '';
    payload.event_date = ed && ed !== 'null' && ed !== 'undefined' ? ed : null;
  }
  if (lead.eventYear !== undefined) payload.event_year = String(lead.eventYear);
  if (lead.debutanteBirthDate !== undefined) {
    const bd = typeof lead.debutanteBirthDate === 'string' ? lead.debutanteBirthDate.trim() : '';
    payload.debutante_birth_date = bd && bd !== 'null' && bd !== 'undefined' ? bd : null;
  }
  if (lead.estimatedGuests !== undefined) payload.estimated_guests = lead.estimatedGuests;
  if (lead.desiredPeriod !== undefined) payload.desired_period = lead.desiredPeriod;
  if (lead.urgencyLevel !== undefined) payload.urgency_level = lead.urgencyLevel;
  if (lead.interestService !== undefined) payload.interest_service = lead.interestService;
  if (lead.estimatedBudget !== undefined) payload.estimated_budget = lead.estimatedBudget;
  if (lead.paymentMethod !== undefined) payload.payment_method = lead.paymentMethod;
  if (lead.downPayment !== undefined) payload.down_payment = lead.downPayment;
  if (lead.installments !== undefined) payload.installments = lead.installments;
  if (lead.installmentValue !== undefined) payload.installment_value = lead.installmentValue;
  if (lead.hasCreditCard !== undefined) payload.has_credit_card = lead.hasCreditCard;
  if (lead.profession !== undefined) payload.profession = lead.profession;
  if (lead.temperature !== undefined) {
    payload.temperature = lead.temperature || null;
  } else if (lead.name !== undefined || lead.phone !== undefined) {
    // Na criação ou sincronização de lead, garante que temperatura permaneça nula/em branco
    payload.temperature = null;
  }
  if (lead.tags !== undefined) payload.tags = lead.tags;
  if (lead.visitCommitment !== undefined) payload.visit_commitment = lead.visitCommitment;
  if (lead.tastingCommitment !== undefined) payload.tasting_commitment = lead.tastingCommitment;
  if (lead.extraCommitments !== undefined) payload.extra_commitments = lead.extraCommitments;
  if (lead.updatedAt !== undefined) payload.updated_at = lead.updatedAt;
  // Data de ENTRADA do lead: só grava quando vem com data E hora (ISO). Datas soltas (YYYY-MM-DD) nunca sobrescrevem
  // o horário real; leads criados por sincronização entram com a hora da primeira mensagem, não "agora".
  if (lead.createdAt && /T\d{2}:\d{2}/.test(String(lead.createdAt))) payload.created_at = lead.createdAt;

  if (lead.isArchived !== undefined) payload.is_archived = lead.isArchived;
  if (lead.archivedAt !== undefined) payload.archived_at = lead.archivedAt;
  if (lead.unreadCount !== undefined) payload.unread_count = lead.unreadCount;
  if (lead.lastInteractionAt !== undefined) payload.last_interaction_at = lead.lastInteractionAt;
  if (lead.lastMessageDirection !== undefined) payload.last_message_direction = lead.lastMessageDirection;
  if (lead.lastMessageText !== undefined) payload.last_message_text = lead.lastMessageText;
  if (lead.lastMessageAt !== undefined) payload.last_message_at = lead.lastMessageAt;

  // Preserva dualmente em custom_field_values para compatibilidade total
  payload.custom_field_values = {
    ...(lead.customFieldValues || {}),
    ...(lead.avatarUrl !== undefined ? { avatarUrl: lead.avatarUrl } : {}),
    ...(lead.whatsappJid !== undefined ? { whatsappJid: lead.whatsappJid } : {}),
    ...(lead.whatsappLid !== undefined ? { whatsappLid: lead.whatsappLid } : {}),
    ...(lead.urgencyLevel !== undefined ? { urgencyLevel: lead.urgencyLevel } : {}),
    ...(lead.eventYear !== undefined ? { eventYear: lead.eventYear } : {}),
    ...(lead.downPayment !== undefined ? { downPayment: lead.downPayment } : {}),
    ...(lead.installments !== undefined ? { installments: lead.installments } : {}),
    ...(lead.installmentValue !== undefined ? { installmentValue: lead.installmentValue } : {}),
    ...(lead.hasCreditCard !== undefined ? { hasCreditCard: lead.hasCreditCard } : {}),
    ...(lead.profession !== undefined ? { profession: lead.profession } : {}),
    ...(lead.decisionMakers !== undefined ? { decisionMakers: lead.decisionMakers } : {}),
    ...(lead.desiredPeriod !== undefined ? { desiredPeriod: lead.desiredPeriod } : {}),
    ...(lead.contacts !== undefined ? { contacts: lead.contacts } : {}),
    ...(lead.isArchived !== undefined ? { is_archived: lead.isArchived } : {}),
    ...(lead.archivedAt !== undefined ? { archived_at: lead.archivedAt } : {}),
    ...(lead.isRemovedFromFunnel !== undefined ? { is_removed_from_funnel: lead.isRemovedFromFunnel } : {}),
    ...(lead.removalReason !== undefined ? { removal_reason: lead.removalReason } : {}),
    ...(lead.removedAt !== undefined ? { removed_at: lead.removedAt } : {}),
    ...(lead.removedBy !== undefined ? { removed_by: lead.removedBy } : {}),
  };
  if (lead.createdBy !== undefined) payload.created_by = (lead.createdBy && isUuid(lead.createdBy)) ? lead.createdBy : null;
  if (lead.createdByName !== undefined) payload.created_by_name = lead.createdByName || null;
  if (lead.createdByAvatar !== undefined) payload.created_by_avatar = lead.createdByAvatar || null;
  if (lead.cpf !== undefined) payload.cpf = lead.cpf || null;
  if (lead.birthday !== undefined) {
    const by = typeof lead.birthday === 'string' ? lead.birthday.trim() : '';
    payload.birthday = by && by !== 'null' && by !== 'undefined' ? by : null;
  }

  return payload;

  return payload;
}

/**
 * Infere o tipo de mídia a partir da URL, nome do arquivo ou extensão
 */
export function inferMediaTypeFromUrlOrName(urlOrName?: string): 'image' | 'video' | 'audio' | 'document' {
  if (!urlOrName) return 'document';
  const clean = urlOrName.split('?')[0].toLowerCase();
  if (/\.(jpe?g|png|webp|gif|svg|bmp|ico|heic|heif)$/.test(clean)) return 'image';
  if (/\.(mp4|mov|webm|mkv|avi|m4v)$/.test(clean)) return 'video';
  if (/\.(mp3|ogg|wav|m4a|aac|opus|weba)$/.test(clean)) return 'audio';
  if (/\.(pdf|docx?|xlsx?|pptx?|txt|csv|zip|rar)$/.test(clean)) return 'document';
  return 'document';
}

/**
 * Normaliza messageId do WhatsApp removendo prefixos de instância/proprietário (ex: "5521996803826:3EB0..." -> "3EB0...")
 */
export function normalizeMessageId(id?: string | null): string {
  if (!id) return '';
  const trimmed = String(id).trim();
  const colonIdx = trimmed.lastIndexOf(':');
  if (colonIdx !== -1 && colonIdx < trimmed.length - 1) {
    return trimmed.slice(colonIdx + 1);
  }
  return trimmed;
}

/**
 * Converte um registro bruto de atividade do PostgreSQL / Supabase para o modelo LeadActivity
 */
export function formatActivityFromDb(a: any): LeadActivity {
  const rawText = a.text || '';
  let mediaUrl = (a as any).media_url;
  let mediaType = (a as any).media_type;
  let text = rawText;

  if (rawText.startsWith('[media:')) {
    const match = rawText.match(/^\[media:([^|\]]+)(?:\|([^\]]+))?\]\s*([\s\S]*)$/);
    if (match) {
      mediaUrl = match[1];
      const parsedType = match[2];
      // Se não especificou ou se disse audio mas a extensão é imagem/vídeo/documento, corrige pela URL
      if (!parsedType || parsedType === 'audio') {
        const inferred = inferMediaTypeFromUrlOrName(mediaUrl);
        mediaType = (inferred !== 'document' || !parsedType) ? inferred : parsedType;
      } else {
        mediaType = parsedType;
      }
      text = match[3] || '';
    }
  } else if (rawText.startsWith('{') && (rawText.includes('mimetype') || rawText.includes('audio') || rawText.includes('ptt') || rawText.includes('directPath') || rawText.includes('mmg.whatsapp.net'))) {
    try {
      const parsed = JSON.parse(rawText);
      const foundUrl = parsed.URL || parsed.url || parsed.fileURL || parsed.mediaUrl || parsed.directPath;
      const mimetype = String(parsed.mimetype || parsed.mime || '').toLowerCase();
      const captionText = parsed.caption || parsed.text || '';
      if (foundUrl) {
        mediaUrl = foundUrl;
        if (mimetype.includes('image') || rawText.includes('imageMessage')) {
          mediaType = 'image';
          text = captionText || WA_LABEL.image;
        } else if (mimetype.includes('video') || rawText.includes('videoMessage')) {
          mediaType = 'video';
          text = captionText || WA_LABEL.video;
        } else if (mimetype.includes('audio') || parsed.ptt || rawText.includes('ptt') || rawText.includes('audioMessage')) {
          mediaType = 'audio';
          text = WA_LABEL.audio;
        } else if (mimetype.includes('document') || mimetype.includes('pdf') || rawText.includes('documentMessage')) {
          mediaType = 'document';
          text = parsed.fileName ? documentLabel(parsed.fileName) : (captionText || WA_LABEL.document);
        } else {
          const inferred = inferMediaTypeFromUrlOrName(foundUrl);
          mediaType = inferred;
          text = captionText || (inferred === 'image' ? WA_LABEL.image : inferred === 'video' ? WA_LABEL.video : inferred === 'audio' ? WA_LABEL.audio : rawText);
        }
      }
    } catch {
      const urlMatch = rawText.match(/"URL"\s*:\s*"([^"]+)"/i) || rawText.match(/https:\/\/mmg\.whatsapp\.net[^\s"'}]+/i);
      if (urlMatch) {
        mediaUrl = urlMatch[1] || urlMatch[0];
        const mimeMatch = rawText.match(/"mimetype"\s*:\s*"([^"]+)"/i);
        const mime = mimeMatch ? mimeMatch[1].toLowerCase() : '';
        const capMatch = rawText.match(/"caption"\s*:\s*"([^"]+)"/i);
        const caption = capMatch ? capMatch[1] : '';

        if (mime.includes('image') || rawText.includes('imageMessage') || /\.(jpg|jpeg|png|webp|gif)/i.test(mediaUrl)) {
          mediaType = 'image';
          text = caption || WA_LABEL.image;
        } else if (mime.includes('video') || rawText.includes('videoMessage') || /\.(mp4|mov|webm)/i.test(mediaUrl)) {
          mediaType = 'video';
          text = caption || WA_LABEL.video;
        } else if (mime.includes('document') || mime.includes('pdf') || rawText.includes('documentMessage') || /\.(pdf|docx?|xlsx?)/i.test(mediaUrl)) {
          mediaType = 'document';
          text = caption || WA_LABEL.document;
        } else if (mime.includes('audio') || rawText.includes('ptt') || rawText.includes('audioMessage') || /\.(ogg|mp3|opus|wav)/i.test(mediaUrl)) {
          mediaType = 'audio';
          text = WA_LABEL.audio;
        } else {
          mediaType = inferMediaTypeFromUrlOrName(mediaUrl);
          text = caption || (mediaType === 'image' ? WA_LABEL.image : mediaType === 'video' ? WA_LABEL.video : WA_LABEL.audio);
        }
      }
    }
  } else if (!mediaUrl && rawText.startsWith('data:audio/')) {
    mediaUrl = rawText;
    mediaType = 'audio';
  } else if (!mediaUrl && rawText.startsWith('data:image/')) {
    mediaUrl = rawText;
    mediaType = 'image';
  } else if (!mediaUrl && rawText.startsWith('data:video/')) {
    mediaUrl = rawText;
    mediaType = 'video';
  } else if (!mediaUrl && /^https?:\/\/[^\s]+$/i.test(rawText.trim())) {
    const cleanTrimmed = rawText.trim().toLowerCase();
    if (/\.(mp3|ogg|opus|wav|m4a|aac|webm)(\?.*)?$/i.test(cleanTrimmed)) {
      mediaUrl = rawText.trim();
      mediaType = 'audio';
    } else if (/\.(mp4|mov|avi|mkv|webm)(\?.*)?$/i.test(cleanTrimmed)) {
      mediaUrl = rawText.trim();
      mediaType = 'video';
    } else if (/\.(jpg|jpeg|png|webp|gif|bmp|svg)(\?.*)?$/i.test(cleanTrimmed)) {
      mediaUrl = rawText.trim();
      mediaType = 'image';
    } else if (/\.(pdf|doc|docx|xls|xlsx|txt|zip|rar)(\?.*)?$/i.test(cleanTrimmed)) {
      mediaUrl = rawText.trim();
      mediaType = 'document';
    }
  } else if (!mediaType && (a.title?.toLowerCase().includes('áudio') || a.title?.toLowerCase().includes('voz') || text.includes(WA_LABEL.audio))) {
    mediaType = 'audio';
  }

  let status: 'sending' | 'sent' | 'failed' | 'read' = (a as any).status || 'sent';
  let errorMessage: string | undefined = (a as any).error_message || undefined;

  if (text.startsWith('[failed:')) {
    const failMatch = text.match(/^\[failed:([^\]]+)\]\s*([\s\S]*)$/);
    if (failMatch) {
      status = 'failed';
      errorMessage = failMatch[1];
      text = failMatch[2] || '';
    }
  }

  // Tipo gravado (message_type) manda: o restante acima é só para registros sem tipo.
  const messageType = typeof a.message_type === 'string' && a.message_type ? a.message_type as WaMessageType : undefined;
  // Mídia salva no R2 pelo webhook mas sem o prefixo [media:...] no texto (payload da UAZAPI sem URL na entrada):
  // o link permanente está em metadata.permanentR2Url. Sem isso a tela pedia download manual de algo já salvo.
  const storedUrl = a.metadata && typeof a.metadata === 'object' ? (a.metadata as any).permanentR2Url : undefined;
  if (!mediaUrl && typeof storedUrl === 'string' && /^https:\/\//i.test(storedUrl) && !(a.metadata as any).media_purged) {
    mediaUrl = storedUrl;
  }
  if (messageType) {
    const typed = ({ image: 'image', video: 'video', gif: 'video', audio: 'audio', voice: 'audio', document: 'document', sticker: 'sticker' } as Record<string, LeadActivity['mediaType']>)[messageType];
    if (typed && mediaUrl) mediaType = typed;
  }

  const meta = (typeof a.metadata === 'object' && a.metadata !== null) ? a.metadata : {};
  const messageId = a.message_id || meta.messageId || a.rawPayload?.key?.id || a.rawPayload?.id || undefined;
  const quotedMessage = a.quoted_message || meta.quotedMessage || undefined;

  return {
    id: a.id,
    leadId: a.lead_id,
    timestamp: a.timestamp || a.created_at || new Date().toISOString(),
    type: a.type || 'contact',
    title: a.title || 'Mensagem',
    text,
    authorName: a.author_name || 'Sistema',
    authorId: a.author_id,
    authorAvatarUrl: a.author_avatar_url,
    mediaUrl,
    mediaType,
    messageType,
    messageTypeEstimated: messageType ? Boolean(a.message_type_estimated) : undefined,
    status,
    errorMessage,
    messageId,
    quotedMessage,
    channelId: a.channel_id || meta.channelId,
    channelName: a.channel_name || meta.channelName,
    instanceId: a.instance_id || meta.instanceId || meta.senderSourceId || meta.sourceId,
    metadata: meta,
  };
}

export function formatLeadFromDb(row: any, leadActivities: LeadActivity[] = [], leadParticipants: LeadParticipant[] = []): Lead {
  return {
    id: row.id,
    masterId: row.master_id || undefined,
    code: row.code,
    commercialCode: row.commercial_code || undefined,
    contactId: row.contact_id || undefined,
    contractId: row.contract_id || undefined,
    associated_contract_id: row.contract_id || undefined,
    isClient: Boolean(row.is_client),
    customFieldsData: row.custom_fields_data || {},
    funnelId: row.funnel_id,
    venueId: row.venue_id,
    venueName: row.venue_name || undefined,
    sourceId: row.source_id,
    entryFunnelId: row.entry_funnel_id || undefined,
    sourceName: row.source_name,
    subSource: row.sub_source,
    source: row.source,
    debutanteId: row.debutante_id || '',
    debutanteName: row.debutante_name || 'Indicação Externa',
    debutanteSlug: row.debutante_slug || '',
    name: row.name,
    phone: row.phone,
    whatsappJid: row.custom_field_values?.whatsappJid || row.whatsapp_jid || undefined,
    whatsappLid: row.custom_field_values?.whatsappLid || row.whatsapp_lid || undefined,
    email: row.email,
    avatarUrl: row.custom_field_values?.avatarUrl || row.avatar_url || row.photo_url || row.avatar || undefined,
    neighborhood: row.neighborhood || row.custom_field_values?.neighborhood,
    address: row.address || row.custom_field_values?.address,
    contacts: (row.contacts && Array.isArray(row.contacts) && row.contacts.length > 0) ? row.contacts : (row.custom_field_values?.contacts || []),
    primaryContactRole: row.primary_contact_role || 'indefinido',
    eventType: row.event_type || row.custom_field_values?.eventType || undefined,
    eventDate: row.event_date || row.party_date,
    eventYear: row.event_year || row.custom_field_values?.eventYear || (row.party_date ? new Date(row.party_date).getFullYear().toString() : undefined),
    cpf: row.cpf || row.custom_field_values?.cpf || undefined,
    birthday: row.birthday || row.debutante_birth_date || row.custom_field_values?.birthday || row.custom_field_values?.debutanteBirthDate || undefined,
    debutanteBirthDate: row.debutante_birth_date || row.birthday || row.custom_field_values?.debutanteBirthDate || row.custom_field_values?.birthday || undefined,
    estimatedGuests: row.estimated_guests !== undefined && row.estimated_guests !== null ? row.estimated_guests : row.custom_field_values?.estimatedGuests,
    desiredPeriod: row.desired_period || row.custom_field_values?.desiredPeriod || undefined,
    urgencyLevel: row.urgency_level || row.custom_field_values?.urgencyLevel || undefined,
    adSourceId: row.ad_source_id || undefined,
    adHeadline: row.ad_headline || undefined,
    adSourceUrl: row.ad_source_url || undefined,
    adCtwaClid: row.ad_ctwa_clid || undefined,
    adFirstSeenAt: row.ad_first_seen_at || undefined,
    fromTraffic: row.from_traffic === true,
    firstAttendantName: row.first_attendant_name || undefined,
    firstAttendantIsAgent: Boolean(row.first_attendant_is_agent),
    firstAttendantAt: row.first_attendant_at || undefined,
    interestService: row.interest_service || row.package_sold,
    estimatedBudget: row.estimated_budget ? Number(row.estimated_budget) : (row.deal_value ? Number(row.deal_value) : undefined),
    paymentMethod: row.payment_method || row.custom_field_values?.paymentMethod,
    downPayment: row.down_payment !== undefined && row.down_payment !== null ? Number(row.down_payment) : (row.custom_field_values?.downPayment !== undefined ? Number(row.custom_field_values.downPayment) : undefined),
    installments: row.installments !== undefined && row.installments !== null ? Number(row.installments) : (row.custom_field_values?.installments !== undefined ? Number(row.custom_field_values.installments) : undefined),
    installmentValue: row.installment_value !== undefined && row.installment_value !== null ? Number(row.installment_value) : (row.custom_field_values?.installmentValue !== undefined ? Number(row.custom_field_values.installmentValue) : undefined),
    hasCreditCard: row.has_credit_card !== undefined && row.has_credit_card !== null ? Boolean(row.has_credit_card) : (row.custom_field_values?.hasCreditCard !== undefined ? Boolean(row.custom_field_values.hasCreditCard) : undefined),
    profession: row.profession || row.custom_field_values?.profession || undefined,
    decisionMakers: row.decision_makers || row.custom_field_values?.decisionMakers || undefined,
    temperature: row.temperature || undefined,
    tags: row.tags || [],
    age: row.age || 14,
    group: row.group || 'Amigos',
    notes: row.notes || '',
    stage: row.stage,
    isValidated: row.is_validated || false,
    pointsGranted: row.points_granted || 0,
    rejectionReason: row.rejection_reason,
    lossReason: row.loss_reason || row.rejection_reason || undefined,
    sdrId: row.sdr_id,
    sdrName: row.sdr_name,
    closerId: row.closer_id,
    closerName: row.closer_name,
    assignedTo: row.assigned_to,
    dealValue: row.deal_value ? Number(row.deal_value) : 0,
    packageSold: row.package_sold,
    productItemId: row.product_item_id,
    productQty: row.product_qty,
    contractDate: row.contract_date,
    partyDate: row.party_date,
    funnelEnteredAt: row.funnel_entered_at || row.created_at || new Date().toISOString(),
    mqlScore: row.mql_score !== null && row.mql_score !== undefined ? Number(row.mql_score) : undefined,
    mqlLevel: row.mql_level || undefined,
    mqlAnswers: row.mql_answers || undefined,
    mqlSnapshot: row.mql_snapshot || undefined,
    visitCommitment: row.visit_commitment || undefined,
    tastingCommitment: row.tasting_commitment || undefined,
    extraCommitments: row.extra_commitments || undefined,
    customFieldValues: row.custom_field_values || {},
    createdBy: row.created_by || undefined,
    createdByName: row.created_by_name || undefined,
    createdByAvatar: row.created_by_avatar || undefined,
    linkedParentId: row.linked_parent_id || undefined,
    isArchived: Boolean(row.is_archived ?? row.custom_field_values?.is_archived ?? false),
    archivedAt: row.archived_at || row.custom_field_values?.archived_at || undefined,
    isRemovedFromFunnel: Boolean(row.custom_field_values?.is_removed_from_funnel),
    removalReason: row.custom_field_values?.removal_reason || undefined,
    removedAt: row.custom_field_values?.removed_at || undefined,
    removedBy: row.custom_field_values?.removed_by || undefined,
    unreadCount: row.unread_count !== undefined && row.unread_count !== null ? Number(row.unread_count) : 0,
    lastInteractionAt: row.last_interaction_at || undefined,
    lastMessageDirection: row.last_message_direction || undefined,
    awaitingReplySince: row.awaiting_reply_since || undefined,
    formStatus: row.form_status || undefined,
    formHeartbeatAt: row.form_heartbeat_at || undefined,
    lastMessageText: row.last_message_text || undefined,
    lastMessageAt: row.last_message_at || undefined,
    participants: leadParticipants,
    tasks: [],
    activities: leadActivities,
    createdAt: row.created_at || new Date().toISOString(),
    updatedAt: row.updated_at || new Date().toISOString(),
  };
}

/** Mensagens por página da conversa: abre com as últimas e busca mais conforme a pessoa rola para cima. */
export const CONVERSATION_PAGE = 30;
const CHAT_TYPES = ['contact', 'whatsapp'];
/** Eventos do CRM: não aparecem na conversa, só nas abas Histórico e Jornada (buscados quando elas são abertas). */
const HISTORY_TYPES = ['status_change', 'creation', 'assignment', 'validation', 'deal_closed', 'task_created', 'task_completed'];
const RECEIPT_TITLE = 'Mensagem Visualizada';
const RECEIPT_TITLE_FILTER = '"Mensagem Visualizada"';

/**
 * Perdido parado (sem mensagem há 30 dias, sem não lida, não é cliente): não vem na carga inicial. A etapa mostra a
 * contagem feita no banco e os cards são buscados quando ela é aberta, na busca ou quando uma tela precisa de todos.
 */
const COLD_AFTER_MS = 30 * 24 * 60 * 60 * 1000;
const coldCutoff = () => new Date(Date.now() - COLD_AFTER_MS).toISOString();
export const isColdLead = (l: Pick<Lead, 'stage' | 'isClient' | 'unreadCount' | 'lastMessageAt'>) =>
  l.stage === 'lost' && !l.isClient && !l.unreadCount && (!l.lastMessageAt || Date.parse(l.lastMessageAt) < Date.now() - COLD_AFTER_MS);
const onlyActive = <Q extends { or: (f: string) => Q }>(q: Q) => q.or(`stage.is.null,stage.neq.lost,is_client.is.true,unread_count.gt.0,last_message_at.gte.${coldCutoff()}`);
const onlyCold = (q: any) => q.eq('stage', 'lost').not('is_client', 'is', true)
  .or('unread_count.is.null,unread_count.eq.0').or(`last_message_at.is.null,last_message_at.lt.${coldCutoff()}`);

/**
 * Carga inicial: só o que está em uso (não lida, aguardando resposta, última mensagem do cliente, movimento nos últimos 7 dias, visita ou
 * degustação marcada). O restante é buscado quando o funil é aberto, quando a lista é rolada ou quando uma tela
 * precisa de tudo. A chave `lead_live_load` = 'disabled' em `system_feature_flags` volta à carga de todos os ativos.
 */
const LIVE_DAYS = 7;
const liveCutoff = () => new Date(Date.now() - LIVE_DAYS * 24 * 60 * 60 * 1000).toISOString();
const todayIso = () => new Date(Date.now() - new Date().getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
const onlyLive = <Q extends { or: (f: string) => Q }>(q: Q) => {
  const since = liveCutoff();
  const today = todayIso();
  return q.or(`unread_count.gt.0,awaiting_reply_since.not.is.null,last_message_at.gte.${since},created_at.gte.${since},funnel_id.is.null,and(last_message_direction.eq.incoming,stage.not.in.(lost,deal_closed)),visit_commitment->>date.gte.${today},tasting_commitment->>date.gte.${today}`);
};
/** Mesma regra para uma linha que chega pelo tempo real. */
export const isLiveLeadRow = (row: any) => {
  const since = Date.now() - LIVE_DAYS * 24 * 60 * 60 * 1000;
  const today = todayIso();
  return Boolean(row.unread_count > 0 || row.awaiting_reply_since || !row.funnel_id
    || (row.last_message_direction === 'incoming' && row.stage !== 'lost' && row.stage !== 'deal_closed')
    || Date.parse(row.last_message_at) >= since || Date.parse(row.created_at) >= since
    || String(row.visit_commitment?.date || '') >= today || String(row.tasting_commitment?.date || '') >= today);
};
let liveLoadFlag: Promise<boolean> | null = null;
const isLiveLoadOn = () => (liveLoadFlag ||= Promise.resolve(
  supabase.from('system_feature_flags').select('status').eq('feature_id', 'lead_live_load').maybeSingle()
).then(({ data }) => data?.status !== 'disabled', () => true));

export interface LeadCountQuery {
  funnelIds?: string[]; venueIds?: string[]; createdSince?: string; openOnly?: boolean; noOwner?: boolean;
  ownerId?: string; excludeFunnelIds?: string[]; withoutFunnel?: boolean;
}

export interface ColdLeadQuery { funnelIds?: string[]; venueIds?: string[]; search?: string; limit?: number; offset?: number }

type LeadFilter = <Q extends { or: (f: string) => Q }>(q: Q) => Q;
const fetchAllLeadRows = (masterId?: string, filter?: LeadFilter) => fetchAllRows((from, to) => {
  let q = supabase.from('leads').select('*').order('created_at', { ascending: false }).order('id', { ascending: true });
  if (masterId) q = q.eq('master_id', masterId);
  if (filter) q = filter(q);
  return q.range(from, to);
}, 1000, 4); // 4 páginas por vez

/**
 * Linhas de `leads` do Master. Com cópia local: baixa só os alterados desde a última visita (`updated_at`) e a lista
 * de ids, que remove o que foi apagado ou saiu do acesso. Qualquer erro volta para a carga completa.
 */
async function leadCacheScope(masterId?: string): Promise<string> {
  const userId = masterId ? (await supabase.auth.getSession()).data.session?.user.id : undefined;
  return masterId && userId ? `${masterId}:${userId}` : '';
}

async function loadLeadRows(masterId?: string, activeOnly = false): Promise<{ data: any[]; error: { message: string } | null; save?: (parts: any[]) => void }> {
  const filter: LeadFilter | undefined = activeOnly ? ((await isLiveLoadOn()) ? onlyLive : onlyActive) : undefined;
  const scope = await leadCacheScope(masterId);
  const snap = scope ? await leadRowCache.load(scope) : null;

  if (snap?.reusable) {
    const newest = snap.rows.reduce((max, r) => Math.max(max, Date.parse(r.updated_at) || 0), 0);
    const since = new Date(newest - 5 * 60 * 1000).toISOString(); // folga para gravações longas
    const [changed, ids] = await Promise.all([
      fetchAllRows<any>((from, to) => supabase.from('leads').select('*').eq('master_id', masterId!).gt('updated_at', since).order('id').range(from, to)),
      fetchAllRows<any>((from, to) => {
        const q = supabase.from('leads').select('id').eq('master_id', masterId!);
        return (filter ? filter(q) : q).order('id').range(from, to);
      }, 1000, 4),
    ]);
    if (!changed.error && !ids.error && ids.data.length) {
      const byId = new Map<string, any>(snap.rows.map(r => [r.id, r]));
      changed.data.forEach(r => byId.set(r.id, r));
      const missing = ids.data.map(r => r.id).filter(id => !byId.has(id));
      let missingFailed = false;
      for (let i = 0; i < missing.length && !missingFailed; i += 200) {
        const { data, error } = await supabase.from('leads').select('*').eq('master_id', masterId!).in('id', missing.slice(i, i + 200));
        if (error) missingFailed = true;
        else (data || []).forEach(r => byId.set(r.id, r));
      }
      if (!missingFailed) {
        const rows = ids.data.map(r => byId.get(r.id)).filter(Boolean)
          .sort((a, b) => (a.created_at < b.created_at ? 1 : a.created_at > b.created_at ? -1 : a.id < b.id ? -1 : 1));
        return { data: rows, error: null, save: parts => void leadRowCache.save(scope, rows, snap.fullAt, parts) };
      }
    }
  }

  const full = await fetchAllLeadRows(masterId, filter);
  if (!scope || full.error || !full.data.length) return full;
  return { ...full, save: parts => void leadRowCache.save(scope, full.data, Date.now(), parts) };
}

export const leadService = {
  /** Total de perdidos parados de um conjunto de funis (só a contagem, sem baixar linhas). */
  async countCold(masterId: string, funnelIds: string[], venueIds?: string[]): Promise<number> {
    if (!isSupabaseConfigured || !masterId || !funnelIds.length) return 0;
    let q = onlyCold(supabase.from('leads').select('id', { count: 'exact', head: true }).eq('master_id', masterId).in('funnel_id', funnelIds));
    if (venueIds?.length) q = q.in('venue_id', venueIds);
    const { count, error } = await q;
    return error ? 0 : count || 0;
  },

  /** Perdidos parados sob demanda (por funil ou todos) e busca por nome, telefone ou código em toda a base. */
  async getCold(masterId: string, opts: ColdLeadQuery = {}): Promise<Lead[]> {
    if (!isSupabaseConfigured || !masterId) return [];
    const term = (opts.search || '').replace(/[,()%*\\"]/g, ' ').trim();
    const digitsOnly = term.replace(/\D/g, '');
    const build = (from: number, to: number) => {
      let q = supabase.from('leads').select('*').eq('master_id', masterId);
      if (!term) q = onlyCold(q); // a busca vale para qualquer lead que não esteja na tela
      if (opts.funnelIds?.length) q = q.in('funnel_id', opts.funnelIds);
      if (opts.venueIds?.length) q = q.in('venue_id', opts.venueIds);
      if (term) {
        const parts = [`name.ilike.%${term}%`, `code.ilike.%${term}%`, `commercial_code.ilike.%${term}%`, `debutante_name.ilike.%${term}%`];
        if (digitsOnly.length >= 4) parts.push(`phone.ilike.%${digitsOnly.slice(-8)}%`);
        q = q.or(parts.join(','));
      }
      return q.order('last_interaction_at', { ascending: false, nullsFirst: false }).order('id').range(from, to);
    };
    const res = opts.limit
      ? await build(opts.offset || 0, (opts.offset || 0) + opts.limit - 1)
      : await fetchAllRows<any>(build, 1000, 4);
    if (res.error) { console.warn('Falha ao buscar perdidos:', res.error.message); return []; }
    return ((res.data || []) as any[]).map(row => formatLeadFromDb(row, [], []));
  },

  /** Leads específicos por id (link direto para um perdido que não veio na carga). */
  async getByIds(masterId: string, ids: string[]): Promise<Lead[]> {
    if (!isSupabaseConfigured || !masterId || !ids.length) return [];
    const out: Lead[] = [];
    for (let i = 0; i < ids.length; i += 200) {
      const { data, error } = await supabase.from('leads').select('*').eq('master_id', masterId).in('id', ids.slice(i, i + 200));
      if (error) break;
      out.push(...(data || []).map(row => formatLeadFromDb(row, [], [])));
    }
    return out;
  },

  /** Ativos (tudo menos perdido parado): de um funil e seus subfunis, ou a base toda para telas de relatório. */
  async getOpen(masterId: string, opts: { funnelIds?: string[]; venueIds?: string[] } = {}): Promise<Lead[] | null> {
    if (!isSupabaseConfigured || !masterId) return [];
    const res = await fetchAllRows<any>((from, to) => {
      let q = onlyActive(supabase.from('leads').select('*').eq('master_id', masterId));
      if (opts.funnelIds?.length) q = q.in('funnel_id', opts.funnelIds);
      if (opts.venueIds?.length) q = q.in('venue_id', opts.venueIds);
      return q.order('created_at', { ascending: false }).order('id').range(from, to);
    }, 1000, 4);
    if (res.error) { console.warn('Falha ao buscar leads:', res.error.message); return null; }
    return ((res.data || []) as any[]).map(row => formatLeadFromDb(row, [], []));
  },

  /** O que teve movimento desde uma data (painel do período): criados, com conversa, não lidos, aguardando ou com visita marcada. */
  async getMoved(masterId: string, since: string): Promise<Lead[] | null> {
    if (!isSupabaseConfigured || !masterId) return [];
    const day = since.slice(0, 10);
    const res = await fetchAllRows<any>((from, to) => supabase.from('leads').select('*').eq('master_id', masterId)
      .or(`created_at.gte.${since},last_interaction_at.gte.${since},last_message_at.gte.${since},unread_count.gt.0,awaiting_reply_since.not.is.null,visit_commitment->>date.gte.${day},tasting_commitment->>date.gte.${day}`)
      .order('created_at', { ascending: false }).order('id').range(from, to), 1000, 4);
    if (res.error) { console.warn('Falha ao buscar o período:', res.error.message); return null; }
    return ((res.data || []) as any[]).map(row => formatLeadFromDb(row, [], []));
  },

  /** Alterados desde uma data (para atualizar, ao voltar à aba, o que foi buscado sob demanda). */
  async getChangedSince(masterId: string, since: string): Promise<Lead[]> {
    if (!isSupabaseConfigured || !masterId) return [];
    const { data, error } = await supabase.from('leads').select('*').eq('master_id', masterId).gt('updated_at', since).order('updated_at').limit(1000);
    return error ? [] : (data || []).map(row => formatLeadFromDb(row, [], []));
  },

  /** Conversas anteriores ao que está na tela, da mais recente para a mais antiga. */
  async getOlderConversations(masterId: string, before: string, limit = 200): Promise<Lead[] | null> {
    if (!isSupabaseConfigured || !masterId) return [];
    const { data, error } = await onlyActive(supabase.from('leads').select('*').eq('master_id', masterId))
      .lt('last_message_at', before).order('last_message_at', { ascending: false }).order('id').limit(limit);
    return error ? null : (data || []).map(row => formatLeadFromDb(row, [], []));
  },

  /** Conversas recentes de uma pessoa da equipe (Início do SDR e do Especialista). */
  async getMine(masterId: string, userId: string, limit = 60): Promise<Lead[]> {
    if (!isSupabaseConfigured || !masterId || !/^[0-9a-f-]{36}$/i.test(userId)) return [];
    const { data, error } = await supabase.from('leads').select('*').eq('master_id', masterId).neq('stage', 'lost')
      .or(`sdr_id.eq.${userId},closer_id.eq.${userId}`)
      .order('last_message_at', { ascending: false, nullsFirst: false }).limit(limit);
    return error ? [] : (data || []).map(row => formatLeadFromDb(row, [], []));
  },

  /** Outras oportunidades do mesmo contato. */
  async getByContact(masterId: string, contactId: string): Promise<Lead[]> {
    if (!isSupabaseConfigured || !masterId || !contactId) return [];
    const { data, error } = await supabase.from('leads').select('*').eq('master_id', masterId).eq('contact_id', contactId).limit(50);
    return error ? [] : (data || []).map(row => formatLeadFromDb(row, [], []));
  },

  /** Fechados (poucos): usados na receita e conversão da central de funis. */
  async getWon(masterId: string): Promise<Lead[] | null> {
    if (!isSupabaseConfigured || !masterId) return [];
    const res = await fetchAllRows<any>((from, to) => supabase.from('leads').select('*').eq('master_id', masterId)
      .in('stage', ['contract_signed', 'deal_closed', 'contrato_fechado']).order('id').range(from, to));
    return res.error ? null : ((res.data || []) as any[]).map(row => formatLeadFromDb(row, [], []));
  },

  /** Só a quantidade, contada no banco. */
  async count(masterId: string, opts: LeadCountQuery = {}): Promise<number | null> {
    if (!isSupabaseConfigured || !masterId) return null;
    let q = supabase.from('leads').select('id', { count: 'exact', head: true }).eq('master_id', masterId);
    if (opts.funnelIds?.length) q = q.in('funnel_id', opts.funnelIds);
    if (opts.withoutFunnel) q = q.is('funnel_id', null);
    if (opts.excludeFunnelIds?.length) q = q.not('funnel_id', 'in', `(${opts.excludeFunnelIds.join(',')})`);
    if (opts.venueIds?.length) q = q.in('venue_id', opts.venueIds);
    if (opts.createdSince) q = q.gte('created_at', opts.createdSince);
    if (opts.openOnly) q = q.not('stage', 'in', '(lost,deal_closed)').not('is_client', 'is', true);
    if (opts.noOwner) q = q.is('sdr_id', null).is('closer_id', null).is('assigned_to', null);
    if (opts.ownerId) q = q.or(`sdr_id.eq.${opts.ownerId},closer_id.eq.${opts.ownerId}`);
    const { count, error } = await q;
    return error ? null : count ?? 0;
  },

  async getAll(options?: { messageDays?: number; includeActivities?: boolean; masterId?: string; activeOnly?: boolean }): Promise<Lead[]> {
    if (!isSupabaseConfigured) return [];
    try {
      // Todos os leads do Master: do cache local mais o que mudou no banco; sem cache, baixa tudo
      const { data: leadsData, error: leadsError, save: saveLeadCache } = await loadLeadRows(options?.masterId, options?.activeOnly === true);

      if (leadsError) {
        console.error('Erro ao buscar leads:', leadsError);
        return [];
      }

      // Por padrão NÃO baixa todas as mensagens de WhatsApp de uma vez (economiza até 98% de Egress no Supabase).
      // As mensagens de cada conversa são carregadas sob demanda via loadLeadConversation() ao abrir o chat.
      const activitiesData: any[] = [];
      const includeActivities = options?.includeActivities === true;

      if (includeActivities) {
        const messageDays = options?.messageDays ?? 3;
        const cutoffIso = new Date(Date.now() - messageDays * 24 * 60 * 60 * 1000).toISOString();
        let actFrom = 0;
        const actStep = 1000;
        while (true) {
          let query = supabase
            .from('lead_activities')
            .select('*')
            .order('timestamp', { ascending: true })
            .range(actFrom, actFrom + actStep - 1);

          if (messageDays > 0) {
            query = query.or(`timestamp.gte.${cutoffIso},type.not.in.(contact,whatsapp),type.is.null`);
          }

          let { data: pageData, error: pageErr } = await query;
          if (pageErr && messageDays > 0) {
            // Fallback defensivo caso a sintaxe .or() encontre restrição no driver
            const fallback = await supabase
              .from('lead_activities')
              .select('*')
              .gte('timestamp', cutoffIso)
              .order('timestamp', { ascending: true })
              .range(actFrom, actFrom + actStep - 1);
            pageData = fallback.data;
            pageErr = fallback.error;
          }

          if (pageErr || !pageData || pageData.length === 0) break;
          activitiesData.push(...pageData);
          if (pageData.length < actStep) break;
          actFrom += actStep;
        }
      } else {
        // BLINDAGEM DE EGRESS: Pré-carrega estritamente o resumo leve das atividades recentes para exibição imediata no WhatsApp
        // Seleciona exclusivamente as colunas essenciais (id, lead_id, type, title, text, timestamp, status, error_message), evitando download de metadados pesados
        try {
          // Isolamento: só atividades do Master (master_id preenchido por trigger em lead_activities)
          // Sem o filtro a consulta varre o histórico de todas as contas e estoura o tempo do banco
          const masterId = options?.masterId || (await supabase.rpc('f5_current_master_id')).data;
          if (!masterId) throw new Error('sem conta: histórico não carregado');
          const byMaster = (q: any): any => q.eq('master_id', masterId);
          const chatQuery = (cols: string) => byMaster(supabase
            .from('lead_activities')
            .select(cols as '*')
            .in('type', ['contact', 'whatsapp']))
            .order('timestamp', { ascending: false })
            .limit(600);
          const [chatFirst, auditRes] = await Promise.all([
            chatQuery('id, lead_id, type, title, text, timestamp, status, error_message, metadata, author_name, author_id, author_avatar_url, message_type'),
            byMaster(supabase
              .from('lead_activities')
              .select('id, lead_id, type, title, text, timestamp, status, error_message, metadata, author_name, author_id, author_avatar_url')
              .in('type', ['creation', 'note', 'stage_change', 'status_change']))
              .order('timestamp', { ascending: false })
              .limit(300)
          ]);
          // Banco sem a coluna message_type (migração pendente): carrega sem ela
          const chatRes = chatFirst.error && /message_type/i.test(String(chatFirst.error.message || ''))
            ? await chatQuery('id, lead_id, type, title, text, timestamp, status, error_message, metadata, author_name, author_id, author_avatar_url')
            : chatFirst;

          const combinedActs = [
            ...(chatRes.data || []),
            ...(auditRes.data || [])
          ];

          if (combinedActs.length > 0) {
            combinedActs.sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());

            const leadActsCount = new Map<string, number>();
            const selectedRecent: any[] = [];
            for (const act of combinedActs) {
              const count = leadActsCount.get(act.lead_id) || 0;
              if (count < 5) {
                selectedRecent.push(act);
                leadActsCount.set(act.lead_id, count + 1);
              }
            }
            selectedRecent.sort((a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime());
            activitiesData.push(...selectedRecent);
          }
        } catch (err) {
          console.warn('Erro ao pré-carregar atividades recentes dos leads:', err);
        }
      }

      // Paginação leve de participantes com projeção restrita
      const participantsData: any[] = [];
      let partFrom = 0;
      const partStep = 1000;
      while (true) {
        const { data: partPage, error: partErr } = await supabase
          .from('lead_participants')
          .select('id, lead_id, collaborator_id, collaborator_name, collaborator_role, action, timestamp')
          .order('timestamp', { ascending: false })
          .range(partFrom, partFrom + partStep - 1);
        if (partErr || !partPage || partPage.length === 0) break;
        participantsData.push(...partPage);
        if (partPage.length < partStep || participantsData.length >= 2000) break;
        partFrom += partStep;
      }

      saveLeadCache?.(participantsData);

      // Agrupa por lead uma vez (antes: cada lead percorria as listas inteiras, ~40 milhões de comparações com 12 mil leads)
      const actsByLead = new Map<string, any[]>();
      for (const a of activitiesData) { const l = actsByLead.get(a.lead_id); if (l) l.push(a); else actsByLead.set(a.lead_id, [a]); }
      const partsByLead = new Map<string, any[]>();
      for (const p of participantsData) { const l = partsByLead.get(p.lead_id); if (l) l.push(p); else partsByLead.set(p.lead_id, [p]); }

      return (leadsData || []).map(row => {
        const leadActivities: LeadActivity[] = (actsByLead.get(row.id) || [])
          .map(a => formatActivityFromDb(a));

        const leadParticipants: LeadParticipant[] = (partsByLead.get(row.id) || [])
          .map(p => ({
            id: p.id,
            collaboratorId: p.collaborator_id,
            collaboratorName: p.collaborator_name,
            collaboratorRole: p.collaborator_role,
            collaboratorAvatarUrl: p.collaborator_avatar_url,
            action: p.action,
            timestamp: p.timestamp,
          }));

        return formatLeadFromDb(row, leadActivities, leadParticipants);
      });
    } catch (err) {
      console.error('Falha em leadService.getAll:', err);
      return [];
    }
  },

  /** Leads da última visita, direto do aparelho: servem para abrir a tela enquanto o banco responde. */
  async getCached(masterId: string): Promise<Lead[]> {
    try {
      const scope = await leadCacheScope(masterId);
      const snap = scope ? await leadRowCache.load(scope) : null;
      if (!snap) return [];
      const partsByLead = new Map<string, LeadParticipant[]>();
      for (const p of snap.parts || []) {
        const part: LeadParticipant = { id: p.id, collaboratorId: p.collaborator_id, collaboratorName: p.collaborator_name, collaboratorRole: p.collaborator_role, action: p.action, timestamp: p.timestamp } as LeadParticipant;
        const list = partsByLead.get(p.lead_id);
        if (list) list.push(part); else partsByLead.set(p.lead_id, [part]);
      }
      return snap.rows.map(row => formatLeadFromDb(row, [], partsByLead.get(row.id) || []));
    } catch {
      return [];
    }
  },

  async getById(id: string): Promise<Lead | null> {
    if (!isSupabaseConfigured || !id) return null;
    try {
      let query = supabase.from('leads').select('*');
      if (isUuid(id)) {
        query = query.eq('id', id);
      } else {
        query = query.eq('code', id);
      }
      const { data, error } = await query.maybeSingle();
      if (error || !data) return null;
      return formatLeadFromDb(data);
    } catch {
      return null;
    }
  },

  async getByPhone(phone: string, masterId?: string, venueIds?: string[]): Promise<Lead | null> {
    if (!isSupabaseConfigured || !phone) return null;
    try {
      const clean = phone.replace(/\D/g, '');
      if (clean.length < 8) return null;
      const digits = clean.slice(-8);
      const part1 = digits.slice(0, 4);
      const part2 = digits.slice(4);
      let query = supabase
        .from('leads')
        .select('*')
        .or(`phone.ilike.%${digits}%,phone.ilike.%${part1}%${part2}%`);

      if (masterId) {
        query = query.eq('master_id', masterId);
      } else if (venueIds && venueIds.length > 0) {
        query = query.in('venue_id', venueIds);
      }

      const { data } = await query.limit(1);

      if (!data || data.length === 0) return null;
      return formatLeadFromDb(data[0]);
    } catch (err) {
      console.warn('Erro ao buscar lead por telefone no Supabase:', err);
      return null;
    }
  },

  async update(id: string, updates: Partial<Lead>, masterId?: string): Promise<boolean> {
    if (!isSupabaseConfigured) return false;
    try {
      const payload = mapLeadToDatabase(updates);
      if (Object.keys(payload).length === 0) return true;

      let effectiveMasterId = (updates.masterId && isUuid(updates.masterId))
        ? updates.masterId
        : (masterId && isUuid(masterId) ? masterId : (payload.master_id && isUuid(payload.master_id) ? payload.master_id : null));

      // Resolve master_id, contact_id e custom_field_values do lead existente caso necessário
      let existingLeadRow: { id?: string; master_id?: string; contact_id?: string; name?: string; custom_field_values?: any; venue_id?: string } | null = null;
      if (!effectiveMasterId || updates.phone !== undefined || payload.custom_field_values) {
        try {
          let checkQ = supabase.from('leads').select('id, master_id, contact_id, name, custom_field_values, venue_id');
          if (isUuid(id)) {
            checkQ = checkQ.eq('id', id);
          } else {
            checkQ = checkQ.eq('code', id);
          }
          const { data: row } = await checkQ.maybeSingle();
          if (row) {
            existingLeadRow = row;
            if (!effectiveMasterId && row.master_id) {
              effectiveMasterId = row.master_id;
              payload.master_id = row.master_id;
            }
            if (payload.custom_field_values && row.custom_field_values && typeof row.custom_field_values === 'object') {
              payload.custom_field_values = {
                ...row.custom_field_values,
                ...payload.custom_field_values,
              };
            }
          }
        } catch {
          // Continua normalmente se a consulta falhar
        }
      }

      if (effectiveMasterId) {
        payload.master_id = effectiveMasterId;
      }

      // Sincronização inteligente de contato ao alterar telefone do lead (evita quebra por uq_contacts_master_phone_key)
      if (updates.phone !== undefined && effectiveMasterId) {
        const rawP = typeof updates.phone === 'string' ? updates.phone.trim() : '';
        const cleanDigits = sanitizeBrazilianPhone(rawP);
        if (cleanDigits && cleanDigits.length >= 8) {
          try {
            const existingContact = await contactService.findExisting(effectiveMasterId, {
              phones: [cleanDigits, `55${cleanDigits}`],
              venueId: payload.venue_id || updates.venueId || existingLeadRow?.venue_id,
            });
            if (existingContact) {
              payload.contact_id = existingContact.id;
              updates.contactId = existingContact.id;
            } else if (existingLeadRow?.contact_id) {
              await supabase.from('contacts')
                .update({ primary_phone: cleanDigits, updated_at: new Date().toISOString() })
                .eq('id', existingLeadRow.contact_id)
                .eq('master_id', effectiveMasterId);
            } else {
              const leadName = String(updates.name || existingLeadRow?.name || 'Lead sem nome').trim();
              const { contact: newContact } = await contactService.findOrCreateContact({
                masterId: effectiveMasterId,
                venueId: payload.venue_id || updates.venueId,
                name: leadName,
                primaryPhone: cleanDigits,
              });
              if (newContact) {
                payload.contact_id = newContact.id;
                updates.contactId = newContact.id;
              }
            }
          } catch (cErr) {
            console.warn('⚠️ Não foi possível sincronizar contato na atualização de telefone:', cErr);
          }
        }
      }

      // 1. Tenta atualizar diretamente por ID se for UUID
      if (isUuid(id)) {
        let query = supabase.from('leads').update(payload).eq('id', id);
        if (effectiveMasterId || payload.master_id) {
          query = query.eq('master_id', effectiveMasterId || payload.master_id);
        }
        let { data, error } = await query.select('id');
        if (!error && data && data.length > 0) return true;

        if (error) {
          console.warn('⚠️ Supabase update error no lead, analisando causa:', error.message);

          // Se for conflito de chave única no trigger de contatos (uq_contacts_master_phone_key)
          if (error.code === '23505' || error.message?.includes('uq_contacts_master_phone_key')) {
            try {
              const cleanDigits = sanitizeBrazilianPhone(updates.phone || payload.phone || '');
              if (cleanDigits && effectiveMasterId) {
                const conflictingContact = await contactService.findExisting(effectiveMasterId, {
                  phones: [cleanDigits, `55${cleanDigits}`],
                  venueId: payload.venue_id || updates.venueId || existingLeadRow?.venue_id,
                });
                if (conflictingContact) {
                  payload.contact_id = conflictingContact.id;
                  let retryWithContactQ = supabase.from('leads').update(payload).eq('id', id);
                  if (effectiveMasterId || payload.master_id) {
                    retryWithContactQ = retryWithContactQ.eq('master_id', effectiveMasterId || payload.master_id);
                  }
                  const { data: rData, error: rErr } = await retryWithContactQ.select('id');
                  if (!rErr && rData && rData.length > 0) return true;
                }
              }
            } catch {
              // Segue para fallback
            }
          }

          const fallbackPayload = { ...payload };
          delete fallbackPayload.has_credit_card;
          delete fallbackPayload.urgency_level; // continua em custom_field_values
          delete fallbackPayload.profession;
          delete fallbackPayload.desired_period;
          delete fallbackPayload.event_year;
          delete fallbackPayload.down_payment;
          delete fallbackPayload.installments;
          delete fallbackPayload.installment_value;
          delete fallbackPayload.decision_makers;
          delete fallbackPayload.contacts;
          let retryQ = supabase.from('leads').update(fallbackPayload).eq('id', id);
          if (effectiveMasterId || payload.master_id) {
            retryQ = retryQ.eq('master_id', effectiveMasterId || payload.master_id);
          }
          const { data: retryData, error: retryErr } = await retryQ.select('id');
          if (!retryErr && retryData && retryData.length > 0) return true;
        }
      }

      // 2. Tenta por code
      const targetCode = (!isUuid(id) ? id : updates.code) || updates.code;
      if (targetCode) {
        let codeQ = supabase.from('leads').update(payload).eq('code', targetCode);
        if (effectiveMasterId || payload.master_id) {
          codeQ = codeQ.eq('master_id', effectiveMasterId || payload.master_id);
        }
        const { data, error } = await codeQ.select('id');
        if (!error && data && data.length > 0) return true;
      }

      // 3. Tenta por telefone se fornecido (restringindo ao master do lead)
      if (updates.phone) {
        const cleanPhone = updates.phone.replace(/\D/g, '');
        if (cleanPhone.length >= 8) {
          // Só grava quando o telefone (com DDD) aponta para uma única ficha da conta: os 8 últimos dígitos não bastam
          const targetMaster = effectiveMasterId || payload.master_id;
          if (targetMaster) {
            const { data: rows } = await supabase.from('leads').select('id, phone')
              .eq('master_id', targetMaster).ilike('phone', `%${cleanPhone.slice(-8)}%`).limit(50);
            const same = (rows || []).filter((r: any) => isPhoneMatch(r.phone, cleanPhone));
            if (same.length === 1) {
              const { data, error } = await supabase.from('leads').update(payload).eq('id', same[0].id).select('id');
              if (!error && data && data.length > 0) return true;
            }
          }
        }
      }

      return false;
    } catch (err) {
      console.error('❌ Falha em leadService.update:', err);
      return false;
    }
  },

  /**
   * Pré-carga das últimas mensagens de VÁRIAS conversas em uma única chamada (RPC get_recent_lead_activities).
   * Devolve um mapa leadId -> atividades em ordem cronológica. `since` busca só o que é mais novo (delta).
   * Em erro (ex.: função ainda não criada no banco) devolve null: a conversa carrega normalmente ao abrir.
   */
  async getRecentActivitiesForLeads(leadIds: string[], perLead = 20, since?: string): Promise<Map<string, LeadActivity[]> | null> {
    const out = new Map<string, LeadActivity[]>();
    if (!isSupabaseConfigured) return out;
    const ids = Array.from(new Set((leadIds || []).filter(id => isUuid(id))));
    if (ids.length === 0) return out;
    try {
      for (let i = 0; i < ids.length; i += 100) {
        const chunk = ids.slice(i, i + 100);
        const { data, error } = await supabase.rpc('get_recent_lead_activities', {
          p_lead_ids: chunk,
          p_per_lead: perLead,
          p_since: since || null,
        });
        if (error) {
          console.warn('[leadService] Pré-carga de mensagens indisponível:', error.message);
          return null;
        }
        const byLead = new Map<string, any[]>();
        (data || []).forEach((row: any) => {
          const list = byLead.get(row.lead_id) || [];
          list.push(row);
          byLead.set(row.lead_id, list);
        });
        byLead.forEach((rows, leadId) => {
          const formatted = rows.map(r => formatActivityFromDb(r));
          out.set(leadId, mergeAndSortActivities([], formatted, leadId));
        });
      }
    } catch (err) {
      console.warn('[leadService] Falha na pré-carga de mensagens:', err);
      return null;
    }
    return out;
  },

  /**
   * Total REAL de leads no banco (sem baixar nenhuma linha). É este número que as telas mostram como "total",
   * nunca o tamanho da lista carregada. `venueIds` restringe às casas do usuário (não-master).
   */
  async countLeads(params: { masterId?: string; venueIds?: string[] } = {}): Promise<number> {
    if (!isSupabaseConfigured) return 0;
    try {
      let query = supabase.from('leads').select('id', { count: 'exact', head: true });
      if (params.masterId) query = query.eq('master_id', params.masterId);
      const venues = (params.venueIds || []).filter(v => isUuid(v));
      if (venues.length > 0) query = query.in('venue_id', venues);
      const { count, error } = await query;
      if (error) {
        console.error('Erro ao contar leads:', error);
        return 0;
      }
      return count ?? 0;
    } catch (err) {
      console.error('Exceção em leadService.countLeads:', err);
      return 0;
    }
  },

  // Grava também em rejection_reason: funciona mesmo antes de a coluna loss_reason existir no banco
  async saveLossReason(id: string, reason: string): Promise<void> {
    if (!isSupabaseConfigured || !isUuid(id)) return;
    const value = reason || null;
    const { error } = await supabase.from('leads').update({ loss_reason: value, rejection_reason: value }).eq('id', id);
    if (error) await supabase.from('leads').update({ rejection_reason: value }).eq('id', id);
  },

  async upsert(lead: Partial<Lead> & { id: string }, masterId?: string): Promise<boolean> {
    if (!isSupabaseConfigured) return false;
    try {
      const payload = mapLeadToDatabase(lead);

      // Blindagem estrita de Tenant: Resolve e valida master_id
      let effectiveMasterId = (lead.masterId && isUuid(lead.masterId))
        ? lead.masterId
        : ((lead as any).master_id && isUuid((lead as any).master_id)
            ? (lead as any).master_id
            : (masterId && isUuid(masterId) ? masterId : (payload.master_id && isUuid(payload.master_id) ? payload.master_id : null)));

      if (!effectiveMasterId && payload.venue_id && isUuid(payload.venue_id)) {
        const { data: v } = await supabase.from('venues').select('master_id').eq('id', payload.venue_id).maybeSingle();
        if (v?.master_id && isUuid(v.master_id)) {
          effectiveMasterId = v.master_id;
        }
      }

      if (!effectiveMasterId && isUuid(lead.id)) {
        const { data: existingLead } = await supabase.from('leads').select('master_id').eq('id', lead.id).maybeSingle();
        if (existingLead?.master_id && isUuid(existingLead.master_id)) {
          effectiveMasterId = existingLead.master_id;
        }
      }

      if (effectiveMasterId) {
        payload.master_id = effectiveMasterId;
      }

      // -----------------------------------------------------------------------
      // INGESTÃO LEAD + CONTATO (Regra 2):
      // Ao receber/criar qualquer lead, verificar se o telefone já existe na tabela contacts
      // sob o mesmo master_id. Se não existir, criar o Contact automaticamente e atrelar contactId ao Lead.
      // -----------------------------------------------------------------------
      const rawLeadPhone = String(payload.phone || lead.phone || '').trim();
      const cleanPhone = rawLeadPhone.replace(/\D/g, '');

      if (effectiveMasterId && cleanPhone.length >= 8) {
        try {
          let resolvedContactId: string | null = payload.contact_id || (lead as any).contactId || null;

          if (!resolvedContactId) {
            // Única porta de entrada: acha o contato do Master (telefone/CPF) ou cria
            try {
              const { contact: ensured } = await contactService.findOrCreateContact({
                masterId: effectiveMasterId,
                venueId: payload.venue_id && isUuid(payload.venue_id) ? payload.venue_id : undefined,
                name: payload.name || lead.name || 'Sem nome',
                primaryPhone: cleanPhone || rawLeadPhone,
                email: payload.email || lead.email || undefined,
              });
              resolvedContactId = ensured.id;
            } catch (ensureErr) {
              console.warn('⚠️ Não foi possível localizar/criar contato na ingestão do lead:', ensureErr);
            }
          }

          if (resolvedContactId) {
            payload.contact_id = resolvedContactId;
            (lead as any).contactId = resolvedContactId;

            // Vincula acesso à casa de festas (contact_venue_access)
            if (payload.venue_id && isUuid(payload.venue_id)) {
              await supabase
                .from('contact_venue_access')
                .upsert({
                  master_id: effectiveMasterId,
                  contact_id: resolvedContactId,
                  venue_id: payload.venue_id,
                  last_interaction_at: new Date().toISOString(),
                }, { onConflict: 'contact_id,venue_id' })
                .maybeSingle();
            }
          }
        } catch (contactIngestErr) {
          console.warn('⚠️ Erro na ingestão automática de Contato para Lead:', contactIngestErr);
        }
      }

      // Gravação parcial (trocar SDR, closer...) não pode apagar os outros campos do lead: junta com o que já está no banco
      if (isUuid(lead.id) && payload.custom_field_values) {
        const { data: current } = await supabase.from('leads').select('custom_field_values').eq('id', lead.id).maybeSingle();
        if (current?.custom_field_values && typeof current.custom_field_values === 'object') {
          payload.custom_field_values = { ...current.custom_field_values, ...payload.custom_field_values };
        }
      }

      // 1. Tenta por ID
      if (isUuid(lead.id)) {
        let updateQ = supabase.from('leads').update(payload).eq('id', lead.id);
        if (payload.master_id) updateQ = updateQ.eq('master_id', payload.master_id);
        let { data, error } = await updateQ.select('id');
        if (!error && data && data.length > 0) return true;

        if (error) {
          console.warn('⚠️ Supabase update error no leadService.upsert, tentando fallback seguro:', error.message);
          const fallbackPayload = { ...payload };
          delete fallbackPayload.has_credit_card;
          delete fallbackPayload.urgency_level; // continua em custom_field_values
          delete fallbackPayload.profession;
          delete fallbackPayload.desired_period;
          delete fallbackPayload.event_year;
          delete fallbackPayload.down_payment;
          delete fallbackPayload.installments;
          delete fallbackPayload.installment_value;
          delete fallbackPayload.decision_makers;
          delete fallbackPayload.contacts;
          let retryQ = supabase.from('leads').update(fallbackPayload).eq('id', lead.id);
          if (payload.master_id) retryQ = retryQ.eq('master_id', payload.master_id);
          const { data: retryData, error: retryErr } = await retryQ.select('id');
          if (!retryErr && retryData && retryData.length > 0) return true;
        }
      }

      // 2. Tenta por code
      const targetCode = lead.code || (!isUuid(lead.id) ? lead.id : undefined);
      if (targetCode) {
        let codeQ = supabase.from('leads').update(payload).eq('code', targetCode);
        if (payload.master_id) codeQ = codeQ.eq('master_id', payload.master_id);
        const { data, error } = await codeQ.select('id');
        if (!error && data && data.length > 0) return true;
      }

      // 3. Tenta por telefone dentro do MESMO FUNIL (e mesmo master/empresa).
      // O mesmo contato pode ser lead em vários funis: casar fora do funil sobrescrevia o lead de outro funil.
      if (lead.phone && payload.funnel_id) {
        const cleanPhone = lead.phone.replace(/\D/g, '');
        if (cleanPhone.length >= 8) {
          let checkQuery = supabase
            .from('leads')
            .select('id, venue_id, funnel_id, stage, master_id, phone')
            .eq('funnel_id', payload.funnel_id)
            .ilike('phone', `%${cleanPhone.slice(-8)}%`);

          if (payload.master_id) {
            checkQuery = checkQuery.eq('master_id', payload.master_id);
          } else if (payload.venue_id) {
            checkQuery = checkQuery.eq('venue_id', payload.venue_id);
          }

          const { data: phoneRows } = await checkQuery.limit(50);
          const existingRecords = (phoneRows || []).filter((r: any) => isPhoneMatch(r.phone, cleanPhone));

          if (existingRecords && existingRecords.length > 0) {
            const existingRecord = existingRecords[0];
            const safePayload = { ...payload };
            // Preserva estritamente funil, unidade e etapa para mensagens recebidas não sobrescreverem nem desindexarem leads
            if (existingRecord.funnel_id && (!lead.funnelId || !payload.funnel_id)) {
              safePayload.funnel_id = existingRecord.funnel_id;
            }
            if (existingRecord.venue_id && (!lead.venueId || !payload.venue_id)) {
              safePayload.venue_id = existingRecord.venue_id;
            }
            if (existingRecord.stage && (!lead.stage || !payload.stage)) {
              safePayload.stage = existingRecord.stage;
            }
            if (existingRecord.master_id && !safePayload.master_id) {
              safePayload.master_id = existingRecord.master_id;
            }
            if (payload.contact_id) {
              safePayload.contact_id = payload.contact_id;
            }
            if (payload.commercial_code) {
              safePayload.commercial_code = payload.commercial_code;
            }
            let updQ = supabase.from('leads').update(safePayload).eq('id', existingRecord.id);
            if (safePayload.master_id) updQ = updQ.eq('master_id', safePayload.master_id);
            const { error: updErr } = await updQ;
            if (!updErr) return true;
          }
        }
      }

      // 4. Se não encontrou registro existente, cria novo
      // REGRA SUPREMA DE BLINDAGEM MULTI-TENANT: Bloqueia inserção de novo lead sem master_id
      if (!payload.master_id || !isUuid(payload.master_id)) {
        console.error('❌ Bloqueio de Segurança Multi-Tenant: Tentativa de inserção de lead sem master_id válido.');
        return false;
      }

      payload.id = isUuid(lead.id) ? lead.id : generateUuid();
      // Código comercial só no cadastro: numa atualização ele não pode ser trocado
      if (!payload.commercial_code) payload.commercial_code = (lead as any).commercialCode || generateBase36Code('LEAD', 8);
      if (!payload.code) payload.code = lead.code || (!isUuid(lead.id) ? lead.id : `LEAD-${Math.random().toString(36).substring(2, 8).toUpperCase()}`);
      if (!payload.name) payload.name = lead.name || 'Sem nome';
      if (!payload.phone) payload.phone = lead.phone || '';
      if (!payload.stage) payload.stage = lead.stage || 'new_lead';

      if (!payload.venue_id) {
        let venueQ = supabase.from('venues').select('id').eq('is_active', true);
        if (payload.master_id) venueQ = venueQ.eq('master_id', payload.master_id);
        const { data: v } = await venueQ.limit(1).maybeSingle();
        if (v?.id) payload.venue_id = v.id;
      }
      if (!payload.funnel_id && payload.venue_id) {
        let funnelQ = supabase
          .from('commercial_funnels')
          .select('id')
          .eq('venue_id', payload.venue_id)
          .eq('is_post_sale', false);
        if (payload.master_id) funnelQ = funnelQ.eq('master_id', payload.master_id);
        const { data: f } = await funnelQ
          .order('is_primary', { ascending: false })
          .limit(1)
          .maybeSingle();
        if (f?.id) payload.funnel_id = f.id;
      }
      if (!payload.funnel_id) {
        let funnelQ = supabase
          .from('commercial_funnels')
          .select('id')
          .eq('is_post_sale', false);
        if (payload.master_id) funnelQ = funnelQ.eq('master_id', payload.master_id);
        const { data: f } = await funnelQ
          .order('is_primary', { ascending: false })
          .limit(1)
          .maybeSingle();
        if (f?.id) payload.funnel_id = f.id;
      }

      const { error: insertErr } = await supabase.from('leads').insert(payload);
      if (insertErr) {
        if (insertErr.code === '23505') {
          let finalUpdQ = supabase.from('leads').update(payload).eq('id', payload.id);
          if (payload.master_id) finalUpdQ = finalUpdQ.eq('master_id', payload.master_id);
          const { error: finalUpdErr } = await finalUpdQ;
          if (!finalUpdErr) return true;
        }
        console.error('❌ Erro ao inserir novo lead no Supabase:', insertErr);
        return false;
      }
      return true;
    } catch (err) {
      console.error('❌ Falha crítica em leadService.upsert:', err);
      return false;
    }
  },

  async addActivity(leadId: string, activity: LeadActivity | Omit<LeadActivity, 'id'>): Promise<boolean> {
    if (!isSupabaseConfigured) return false;
    try {
      let finalLeadId = leadId;
      if (!isUuid(leadId)) {
        const { data } = await supabase.from('leads').select('id').eq('code', leadId).maybeSingle();
        if (data?.id) finalLeadId = data.id;
      }

      if (!isUuid(finalLeadId)) {
        console.warn(`Lead ID "${leadId}" não pôde ser resolvido para um UUID no Supabase para salvar atividade.`);
        return false;
      }

      let storedText = activity.text || '';
      if (activity.mediaUrl && !storedText.startsWith('[media:')) {
        let storedType = activity.mediaType;
        if (!storedType || storedType === 'audio') {
          const inferred = inferMediaTypeFromUrlOrName(activity.mediaUrl);
          storedType = (inferred !== 'document' || !activity.mediaType) ? inferred : activity.mediaType;
        }
        storedText = `[media:${activity.mediaUrl}|${storedType}] ${storedText}`.trim();
      }
      if (activity.status === 'failed' && activity.errorMessage && !storedText.startsWith('[failed:')) {
        storedText = `[failed:${activity.errorMessage}] ${storedText}`.trim();
      }

      const activityId = ('id' in activity && activity.id && isUuid(activity.id)) ? activity.id : generateUuid();

      const meta = {
        ...((activity as any).metadata || {}),
        ...(activity.messageId ? { messageId: activity.messageId } : {}),
        ...(activity.quotedMessage ? { quotedMessage: activity.quotedMessage } : {}),
        ...(activity.channelId ? { channelId: activity.channelId } : {}),
        ...(activity.channelName ? { channelName: activity.channelName } : {}),
        ...(activity.instanceId ? { instanceId: activity.instanceId } : {}),
      };

      // ── DEDUPLICAÇÃO E IDEMPOTÊNCIA DE ATIVIDADES NO SUPABASE ──────────────
      // REGRA MESTRA: O messageId é o REI absoluto!
      // Se a mensagem possui messageId (wamid do WhatsApp), a validação de duplicidade é EXCLUSIVAMENTE por ele.
      // Mensagens intencionais sequenciais (ex: testes de "oi, oi, oi" rápidos) possuem messageIds distintos e entram normalmente.
      const targetMsgId = meta.messageId || (activity as any).messageId;
      if (targetMsgId) {
        const { data: existingMsg } = await supabase
          .from('lead_activities')
          .select('id')
          .eq('lead_id', finalLeadId)
          .or(`metadata->>messageId.eq.${targetMsgId},metadata->>message_id.eq.${targetMsgId}`)
          .limit(1);

        if (existingMsg && existingMsg.length > 0) {
          console.log(`[leadService.addActivity] Mensagem com messageId ${targetMsgId} já existente no lead ${finalLeadId}. Idempotente.`);
          return true;
        }
      } else if (!meta.fromApp && !meta.sentByApp && !meta.isOptimistic) {
        // Se a mensagem veio de webhook externo SEM messageId:
        // Compara o texto estritamente com a ÚLTIMA mensagem gravada deste lead para descartar disparos duplos de webhooks
        if (storedText && storedText.trim().length > 0) {
          const { data: lastMsg } = await supabase
            .from('lead_activities')
            .select('id, text, title, timestamp')
            .eq('lead_id', finalLeadId)
            .order('timestamp', { ascending: false })
            .limit(1);

          if (lastMsg && lastMsg.length > 0) {
            const prev = lastMsg[0];
            const prevText = (prev.text || prev.title || '').trim();
            const currText = storedText.trim();

            if (prevText === currText) {
              const prevTime = new Date(prev.timestamp).getTime();
              const currTime = new Date(activity.timestamp || new Date()).getTime();
              const diffSec = Math.abs(currTime - prevTime) / 1000;

              // Se a última mensagem tinha o mesmo texto e ocorreu há <= 3 segundos (duplo disparo de rede/webhook)
              if (diffSec <= 3) {
                console.log(`[leadService.addActivity] Mensagem sem messageId idêntica à última gravada (${diffSec}s). Descartando duplicata de disparo.`);
                return true;
              }
            }
          }
        }
      }

      const insertPayload: Record<string, any> = {
        id: activityId,
        lead_id: finalLeadId,
        type: activity.type,
        title: activity.title,
        text: storedText,
        author_name: activity.authorName || 'Administrador',
        author_id: isUuid(activity.authorId) ? activity.authorId : null,
        author_avatar_url: activity.authorAvatarUrl || '',
        timestamp: activity.timestamp || new Date().toISOString(),
        metadata: meta,
      };

      if (activity.status) insertPayload.status = activity.status;
      if (activity.errorMessage) insertPayload.error_message = activity.errorMessage;

      const { error } = await supabase.from('lead_activities').insert(insertPayload);
      if (error) {
        // Se a atividade já foi gravada por webhook concorrente ou sincronização (idempotência por messageId)
        const errCode = String((error as any).code || '');
        const errMsg = String(error.message || '');
        if (errCode === '23505' || errMsg.includes('idx_lead_activities_unique_msg_id') || errMsg.includes('duplicate key') || errMsg.includes('violates unique constraint')) {
          return true;
        }
        // Se o erro foi por coluna não existente no banco legado, tenta sem as colunas extras
        if (errMsg.includes('status') || errMsg.includes('error_message') || errMsg.includes('metadata')) {
          delete insertPayload.status;
          delete insertPayload.error_message;
          delete insertPayload.metadata;
          const { error: retryError } = await supabase.from('lead_activities').insert(insertPayload);
          if (retryError) {
            const retryCode = String((retryError as any).code || '');
            const retryMsg = String(retryError.message || '');
            if (retryCode === '23505' || retryMsg.includes('duplicate key') || retryMsg.includes('violates unique constraint')) {
              return true;
            }
          }
          return true;
        }
        console.error('❌ Erro ao adicionar atividade no Supabase:', error);
        return false;
      }
      return true;
    } catch (err: any) {
      const errCode = String(err?.code || '');
      const errMsg = String(err?.message || '');
      if (errCode === '23505' || errMsg.includes('idx_lead_activities_unique_msg_id') || errMsg.includes('duplicate key')) {
        return true;
      }
      console.error('❌ Falha em leadService.addActivity:', err);
      return false;
    }
  },

  /**
   * Insere várias atividades de uma vez (sincronização de histórico), em lotes de 100.
   * NÃO checa duplicatas mensagem a mensagem: o chamador já comparou com o banco (plano de sincronização).
   * Retorna quantas foram gravadas.
   */
  async addActivitiesBatch(leadId: string, activities: LeadActivity[]): Promise<number> {
    if (!isSupabaseConfigured || !isUuid(leadId) || activities.length === 0) return 0;
    const rows = activities.map(activity => {
      let storedText = activity.text || '';
      if (activity.mediaUrl && !storedText.startsWith('[media:')) {
        storedText = `[media:${activity.mediaUrl}|${activity.mediaType || 'document'}] ${storedText}`.trim();
      }
      const row: Record<string, any> = {
        id: ('id' in activity && activity.id && isUuid(activity.id)) ? activity.id : generateUuid(),
        lead_id: leadId,
        type: activity.type,
        title: activity.title,
        text: storedText,
        author_name: activity.authorName || 'Administrador',
        author_id: isUuid(activity.authorId) ? activity.authorId : null,
        author_avatar_url: activity.authorAvatarUrl || '',
        timestamp: activity.timestamp || new Date().toISOString(),
        metadata: {
          ...((activity as any).metadata || {}),
          ...(activity.messageId ? { messageId: activity.messageId } : {}),
        },
      };
      if (activity.status) row.status = activity.status;
      return row;
    });

    // Deduplica internamente no lote antes de persistir para evitar duplicatas acidentais
    const seenBatchKeys = new Set<string>();
    const uniqueRows = rows.filter(r => {
      const msgId = r.metadata?.messageId;
      const key = msgId ? `msg:${msgId}` : `text:${r.timestamp}:${(r.text || '').trim()}`;
      if (seenBatchKeys.has(key)) return false;
      seenBatchKeys.add(key);
      return true;
    });

    let saved = 0;
    for (let i = 0; i < uniqueRows.length; i += 100) {
      const chunk = uniqueRows.slice(i, i + 100);
      const { error } = await supabase.from('lead_activities').insert(chunk);
      if (error) {
        console.error('Erro ao gravar lote de atividades:', error.message);
        // Falha do lote não derruba a sincronização inteira: tenta uma a uma só este lote
        for (const row of chunk) {
          const { error: singleErr } = await supabase.from('lead_activities').insert(row);
          if (!singleErr) saved += 1;
        }
      } else {
        saved += chunk.length;
      }
    }
    return saved;
  },

  async updateActivity(activityId: string, updates: Partial<LeadActivity>): Promise<boolean> {
    if (!isSupabaseConfigured || !isUuid(activityId)) return false;
    try {
      const payload: Record<string, any> = {};
      if (updates.type !== undefined) payload.type = updates.type;
      if (updates.title !== undefined) payload.title = updates.title;
      if (updates.text !== undefined || updates.mediaUrl !== undefined || updates.status !== undefined || updates.errorMessage !== undefined) {
        let storedText = updates.text || '';
        if (updates.mediaUrl && !storedText.startsWith('[media:')) {
          let storedType = updates.mediaType;
          if (!storedType || storedType === 'audio') {
            const inferred = inferMediaTypeFromUrlOrName(updates.mediaUrl);
            storedType = (inferred !== 'document' || !updates.mediaType) ? inferred : updates.mediaType;
          }
          storedText = `[media:${updates.mediaUrl}|${storedType}] ${storedText}`.trim();
        }
        if (updates.status === 'failed' && updates.errorMessage && !storedText.startsWith('[failed:')) {
          storedText = `[failed:${updates.errorMessage}] ${storedText}`.trim();
        }
        payload.text = storedText;
      }
      if (updates.authorName !== undefined) payload.author_name = updates.authorName;
      if (updates.authorAvatarUrl !== undefined) payload.author_avatar_url = updates.authorAvatarUrl;
      if (updates.timestamp !== undefined) payload.timestamp = updates.timestamp;
      if (updates.status !== undefined) payload.status = updates.status;
      if (updates.errorMessage !== undefined) payload.error_message = updates.errorMessage;
      if ((updates as any).metadata !== undefined) payload.metadata = (updates as any).metadata;

      const { error } = await supabase.from('lead_activities').update(payload).eq('id', activityId);
      if (error) {
        if (error.message?.includes('status') || error.message?.includes('error_message')) {
          delete payload.status;
          delete payload.error_message;
          await supabase.from('lead_activities').update(payload).eq('id', activityId);
          return true;
        }
        console.error('❌ Erro ao atualizar atividade no Supabase:', error);
        return false;
      }
      return true;
    } catch (err) {
      console.error('❌ Falha em leadService.updateActivity:', err);
      return false;
    }
  },

  /**
   * Busca mensagens anteriores para um lead específico (carregamento sob demanda para o passado)
   */
  /** Existe mensagem no banco anterior a este instante? Conta sem trazer linhas. Em erro, assume que sim. */
  async hasOlderMessages(leadId: string, beforeTimestamp: string): Promise<boolean> {
    if (!isSupabaseConfigured || !isUuid(leadId)) return false;
    const { count, error } = await supabase
      .from('lead_activities')
      .select('id', { count: 'exact', head: true })
      .eq('lead_id', leadId)
      .eq('type', 'contact')
      .lt('timestamp', beforeTimestamp);
    return error ? true : (count || 0) > 0;
  },

  async getOlderActivitiesForLead(
    leadId: string,
    beforeTimestamp: string,
    limit: number = 40,
    chatOnly = false
  ): Promise<LeadActivity[]> {
    if (!isSupabaseConfigured) return [];
    try {
      let finalLeadId = leadId;
      if (!isUuid(leadId)) {
        const { data } = await supabase.from('leads').select('id').eq('code', leadId).maybeSingle();
        if (data?.id) finalLeadId = data.id;
      }
      if (!isUuid(finalLeadId)) return [];

      // Mesma regra da carga inicial: o limite conta so mensagens/notas; recibos vem apenas dentro do periodo retornado.
      let olderQuery = supabase
        .from('lead_activities')
        .select('*')
        .eq('lead_id', finalLeadId);
      // Paginação da conversa conta só mensagens: o histórico já veio na abertura
      if (chatOnly) olderQuery = olderQuery.in('type', CHAT_TYPES);
      const { data: older, error } = await olderQuery
        .lt('timestamp', beforeTimestamp)
        .or(`title.is.null,title.neq.${RECEIPT_TITLE_FILTER}`)
        .order('timestamp', { ascending: false })
        .limit(limit);

      if (error) {
        console.error('Erro ao buscar mensagens anteriores do lead:', error);
        return [];
      }
      const olderRows = older || [];
      let olderReceipts: any[] = [];
      if (olderRows.length >= limit) {
        const { data: rcp } = await supabase.from('lead_activities').select('*').eq('lead_id', finalLeadId).eq('title', RECEIPT_TITLE)
          .lt('timestamp', beforeTimestamp).gte('timestamp', olderRows[olderRows.length - 1].timestamp).order('timestamp', { ascending: false }).limit(60);
        olderReceipts = rcp || [];
      } else {
        // Chegou ao comeco das mensagens: traz tambem os recibos que sobraram antes do ponto atual
        const { data: rcp } = await supabase.from('lead_activities').select('*').eq('lead_id', finalLeadId).eq('title', RECEIPT_TITLE)
          .lt('timestamp', beforeTimestamp).order('timestamp', { ascending: false }).limit(60);
        olderReceipts = rcp || [];
      }
      const data = [...olderRows, ...olderReceipts].sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());

      if (data.length === 0) return [];

      // Retorna em ordem cronológica crescente (mais antigas primeiro) e deduplicada
      const formatted = data
        .map(row => formatActivityFromDb(row))
        .reverse();

      return mergeAndSortActivities([], formatted, finalLeadId);
    } catch (err) {
      console.error('Falha em getOlderActivitiesForLead:', err);
      return [];
    }
  },

  /**
   * Jornada do lead: fecha a passagem aberta (left_at) e abre a nova etapa em lead_stage_history.
   * Falhas (ex.: tabela ainda nao migrada) nunca bloqueiam a movimentacao do lead.
   */
  async recordStageChange(params: {
    leadId: string;
    masterId?: string;
    funnelId?: string;
    stageId: string;
    stageName?: string;
    movedById?: string;
    movedByName?: string;
  }): Promise<void> {
    if (!isSupabaseConfigured || !isUuid(params.leadId) || !params.masterId || !isUuid(params.masterId)) return;
    const nowIso = new Date().toISOString();
    try {
      await supabase
        .from('lead_stage_history')
        .update({ left_at: nowIso })
        .eq('lead_id', params.leadId)
        .eq('master_id', params.masterId)
        .is('left_at', null);
      await supabase.from('lead_stage_history').insert({
        master_id: params.masterId,
        lead_id: params.leadId,
        funnel_id: params.funnelId && isUuid(params.funnelId) ? params.funnelId : null,
        stage_id: params.stageId,
        stage_name: params.stageName || null,
        entered_at: nowIso,
        moved_by_id: params.movedById && isUuid(params.movedById) ? params.movedById : null,
        moved_by_name: params.movedByName || null,
      });
    } catch (err) {
      console.warn('[leadService.recordStageChange] Aviso:', err);
    }
  },

  /** Jornada do lead em ordem cronologica (escopada por master_id). */
  /**
   * O colaborador ja gravou recibo de visualizacao deste lead depois de `sinceMs` (ultima mensagem do ciclo)?
   * Consulta o banco porque as mensagens antigas podem nao estar carregadas na tela (evita recibos repetidos).
   */
  async hasViewReceiptSince(leadId: string, authorId: string, sinceMs: number): Promise<boolean> {
    if (!isSupabaseConfigured || !isUuid(leadId) || !isUuid(authorId)) return false;
    try {
      const { data, error } = await supabase
        .from('lead_activities')
        .select('id')
        .eq('lead_id', leadId)
        .eq('author_id', authorId)
        .eq('title', 'Mensagem Visualizada')
        .gte('timestamp', new Date(sinceMs).toISOString())
        .limit(1);
      if (error) return false;
      return (data || []).length > 0;
    } catch {
      return false;
    }
  },

  /** Passagens por etapa que comecaram na janela (todas as do Master; o painel filtra pelos leads do escopo). */
  async getStageDurations(masterId: string, startISO: string, endISO: string): Promise<{ rows: Array<{ leadId: string; stageId: string; stageName: string; funnelId?: string; enteredAt: string; leftAt?: string }>; truncated: boolean }> {
    if (isDemoMode) return { rows: JSON.parse(localStorage.getItem('f5_demo_stage_history') || '[]').filter((r: { enteredAt: string }) => r.enteredAt >= startISO && r.enteredAt <= endISO), truncated: false };
    if (!isSupabaseConfigured || !masterId) return { rows: [], truncated: false };
    const PAGE = 1000; const MAX = 10;
    const out: Array<{ leadId: string; stageId: string; stageName: string; funnelId?: string; enteredAt: string; leftAt?: string }> = [];
    for (let page = 0; page < MAX; page++) {
      const { data, error } = await supabase.from('lead_stage_history')
        .select('lead_id, stage_id, stage_name, funnel_id, entered_at, left_at')
        .eq('master_id', masterId).gte('entered_at', startISO).lte('entered_at', endISO)
        .order('entered_at', { ascending: true }).range(page * PAGE, page * PAGE + PAGE - 1);
      if (error || !data) return { rows: out, truncated: false };
      data.forEach((r: any) => out.push({ leadId: r.lead_id, stageId: r.stage_id, stageName: r.stage_name || r.stage_id, funnelId: r.funnel_id || undefined, enteredAt: r.entered_at, leftAt: r.left_at || undefined }));
      if (data.length < PAGE) return { rows: out, truncated: false };
    }
    return { rows: out, truncated: true };
  },

  async getStageHistory(leadId: string, masterId: string): Promise<Array<{
    stageId: string; stageName?: string; funnelId?: string; enteredAt: string; leftAt?: string; movedByName?: string;
  }>> {
    if (!isSupabaseConfigured || !isUuid(leadId) || !masterId) return [];
    const { data, error } = await supabase
      .from('lead_stage_history')
      .select('stage_id, stage_name, funnel_id, entered_at, left_at, moved_by_name')
      .eq('lead_id', leadId)
      .eq('master_id', masterId)
      .order('entered_at', { ascending: true });
    if (error || !data) return [];
    return data.map((r: any) => ({
      stageId: r.stage_id,
      stageName: r.stage_name || undefined,
      funnelId: r.funnel_id || undefined,
      enteredAt: r.entered_at,
      leftAt: r.left_at || undefined,
      movedByName: r.moved_by_name || undefined,
    }));
  },

  /**
   * Presenca por colaborador: soma, por dia, de (ultima - primeira) atividade em lead_activities.
   * `authorIds` ja vem escopado por Master (colaboradores do contexto). Paginado (1000/pagina, max. 60 paginas).
   */
  async getAuthorActivityPresence(
    authorIds: string[],
    startISO: string,
    endISO: string,
    /** Com um negócio escolhido, mensagens e conversas contam só as dos leads dele. */
    scope?: { masterId: string; venueIds: string[] }
  ): Promise<{ presence: Record<string, { minutes: number; days: number; messages: number; conversations: number; leadIds?: string[] }>; truncated: boolean }> {
    const presence: Record<string, { minutes: number; days: number; messages: number; conversations: number; leadIds?: string[] }> = {};
    if (isDemoMode) return { presence: JSON.parse(localStorage.getItem('f5_demo_presence') || '{}'), truncated: false };
    if (!isSupabaseConfigured || authorIds.length === 0) return { presence, truncated: false };
    const PAGE = 1000;
    const MAX_PAGES = 60;
    const perDay = new Map<string, { first: number; last: number }>();
    const sent: Array<{ author: string; lead: string }> = [];
    let truncated = false;
    // Páginas buscadas em ondas de 4 em paralelo (antes era uma por vez, até 60 em série)
    const WAVE = 4;
    const fetchPage = (page: number) => supabase
      .from('lead_activities')
      .select('author_id,timestamp,type,title,lead_id')
      .in('author_id', authorIds)
      .gte('timestamp', startISO)
      .lte('timestamp', endISO)
      .order('timestamp', { ascending: false })
      .order('id') // horários iguais não podem repetir nem pular linha entre as páginas
      .range(page * PAGE, page * PAGE + PAGE - 1);
    let reachedEnd = false;
    for (let base = 0; base < MAX_PAGES && !reachedEnd; base += WAVE) {
      const pages = Array.from({ length: Math.min(WAVE, MAX_PAGES - base) }, (_, k) => base + k);
      const results = await Promise.all(pages.map(fetchPage));
      for (let w = 0; w < results.length; w++) {
      const page = pages[w];
      const { data, error } = results[w];
      if (error) throw error;
      const rows = data || [];
      rows.forEach(row => {
        const t = new Date(row.timestamp as string).getTime();
        if (!row.author_id || !Number.isFinite(t)) return;
        const key = `${row.author_id}|${new Date(t).toLocaleDateString('sv-SE')}`;
        const cur = perDay.get(key);
        if (!cur) perDay.set(key, { first: t, last: t });
        else { cur.first = Math.min(cur.first, t); cur.last = Math.max(cur.last, t); }
        if (isSentMessage(row.type as string, row.title as string)) sent.push({ author: row.author_id as string, lead: (row.lead_id as string) || '' });
      });
      if (rows.length < PAGE) { reachedEnd = true; break; }
      if (page === MAX_PAGES - 1) truncated = true;
      }
    }
    perDay.forEach((v, key) => {
      const id = key.split('|')[0];
      const row = presence[id] || { minutes: 0, days: 0, messages: 0, conversations: 0 };
      row.minutes += (v.last - v.first) / 60000;
      row.days += 1;
      presence[id] = row;
    });
    let counted = sent;
    if (scope?.venueIds.length) {
      const venueOf = await productivityService.leadVenues(scope.masterId, [...new Set(sent.map(x => x.lead).filter(Boolean))]);
      const wanted = new Set(scope.venueIds);
      counted = sent.filter(x => wanted.has(venueOf[x.lead]));
    }
    Object.keys(presence).forEach(id => {
      const mine = counted.filter(x => x.author === id);
      const leadIds = [...new Set(mine.map(x => x.lead).filter(Boolean))];
      presence[id].messages = mine.length;
      presence[id].conversations = leadIds.length;
      presence[id].leadIds = leadIds;
    });
    return { presence, truncated };
  },

  /**
   * Helpers para salvar e recuperar atividades recentes do lead no cache local (IndexedDB + memoria)
   * para exibição instantânea (0ms) no WhatsApp Workspace
   */
  saveActivitiesToCache(leadId: string, activities: LeadActivity[]): void {
    if (!leadId || !activities || activities.length === 0) return;
    chatCache.save(leadId, activities);
  },

  getActivitiesFromCache(leadId: string): LeadActivity[] {
    if (!leadId) return [];
    return chatCache.get(leadId);
  },

  /**
   * Abertura da conversa: só a última página de mensagens (o resto vem por getOlderActivitiesForLead),
   * mais as notas e marcadores que aparecem no meio do chat. O histórico do CRM vem por getLeadHistory.
   */
  async getLatestConversation(
    leadId: string
  ): Promise<{ activities: LeadActivity[]; hasOlder: boolean; error?: boolean }> {
    if (!isSupabaseConfigured || !leadId) return { activities: [], hasOlder: false };
    try {
      let finalLeadId = leadId;
      if (!isUuid(leadId)) {
        const { data } = await supabase.from('leads').select('id').eq('code', leadId).maybeSingle();
        if (data?.id) finalLeadId = data.id;
      }
      if (!isUuid(finalLeadId)) return { activities: [], hasOlder: false };

      // As três consultas rodam juntas (uma ida ao banco, não três em sequência)
      const [{ data: msgActs, error: actsErr }, { data: notes }, { data: rcp }] = await Promise.all([
        supabase.from('lead_activities').select('*').eq('lead_id', finalLeadId).in('type', CHAT_TYPES)
          .or(`title.is.null,title.neq.${RECEIPT_TITLE_FILTER}`)
          .order('timestamp', { ascending: false }).limit(CONVERSATION_PAGE),
        supabase.from('lead_activities').select('*').eq('lead_id', finalLeadId).not('type', 'in', `(${[...CHAT_TYPES, ...HISTORY_TYPES].join(',')})`)
          .or(`title.is.null,title.neq.${RECEIPT_TITLE_FILTER}`)
          .order('timestamp', { ascending: false }).limit(100),
        supabase.from('lead_activities').select('*').eq('lead_id', finalLeadId).eq('title', RECEIPT_TITLE).order('timestamp', { ascending: false }).limit(60),
      ]);

      if (actsErr) {
        console.warn('Erro ao carregar histórico da conversa:', actsErr.message);
        return { activities: [], hasOlder: false, error: true };
      }
      const msgs = msgActs || [];
      const hasOlder = msgs.length >= CONVERSATION_PAGE;
      const oldestMsgTs = msgs.length > 0 ? msgs[msgs.length - 1].timestamp : null;
      // Com mensagens mais antigas no banco, só os recibos dentro do período carregado
      const receipts = (rcp || []).filter(r => !(hasOlder && oldestMsgTs) || new Date(r.timestamp).getTime() >= new Date(oldestMsgTs as string).getTime());
      const acts = [...msgs, ...(notes || []), ...receipts];
      if (acts.length === 0) return { activities: [], hasOlder: false };

      const formatted = acts
        .sort((a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime())
        .map(a => formatActivityFromDb(a));
      return { activities: mergeAndSortActivities([], formatted, finalLeadId), hasOlder };
    } catch (err) {
      console.error('Falha em getLatestConversation:', err);
      return { activities: [], hasOlder: false, error: true };
    }
  },

  /** Histórico do CRM (etapas, atribuições, tarefas): só quando a pessoa abre a aba. `lead_id` precisa ser o id do banco. */
  async getLeadHistory(leadId: string): Promise<LeadActivity[] | null> {
    if (!isSupabaseConfigured || !isUuid(leadId)) return [];
    const { data, error } = await supabase.from('lead_activities').select('*').eq('lead_id', leadId).in('type', HISTORY_TYPES)
      .order('timestamp', { ascending: false }).limit(100);
    if (error) {
      console.warn('Erro ao carregar o histórico do lead:', error.message);
      return null;
    }
    return mergeAndSortActivities([], (data || []).map(a => formatActivityFromDb(a)).reverse(), leadId);
  },

  async addParticipant(leadId: string, participant: Omit<LeadParticipant, 'id'>): Promise<boolean> {
    if (!isSupabaseConfigured) return false;
    try {
      let finalLeadId = leadId;
      if (!isUuid(leadId)) {
        const { data } = await supabase.from('leads').select('id').eq('code', leadId).maybeSingle();
        if (data?.id) finalLeadId = data.id;
      }

      if (!isUuid(finalLeadId)) {
        console.warn(`Lead ID "${leadId}" não pôde ser resolvido para um UUID no Supabase para salvar participante.`);
        return false;
      }

      const { error } = await supabase.from('lead_participants').insert({
        id: generateUuid(),
        lead_id: finalLeadId,
        collaborator_id: isUuid(participant.collaboratorId) ? participant.collaboratorId : null,
        collaborator_name: participant.collaboratorName,
        collaborator_role: participant.collaboratorRole || 'sdr',
        collaborator_avatar_url: participant.collaboratorAvatarUrl || '',
        action: participant.action || 'Assumiu o lead',
        timestamp: participant.timestamp || new Date().toISOString(),
      });
      if (error) {
        console.error('❌ Erro ao adicionar participante no Supabase:', error);
        return false;
      }
      return true;
    } catch (err) {
      console.error('❌ Falha em leadService.addParticipant:', err);
      return false;
    }
  },

  /** Exclui guardando uma cópia nos Arquivados por 30 dias (o banco só aceita leads da própria conta). */
  async delete(id: string): Promise<boolean> {
    return this.deleteMultiple([id]);
  },

  async deleteMultiple(ids: string[]): Promise<boolean> {
    const targets = ids.filter(isUuid);
    if (!isSupabaseConfigured || targets.length === 0) return false;
    for (let i = 0; i < targets.length; i += 25) {
      const { error } = await supabase.rpc('f5_trash_delete', { p_kind: 'lead', p_ids: targets.slice(i, i + 25) });
      if (error) {
        console.error('❌ Erro ao arquivar leads no Supabase:', error);
        return false;
      }
    }
    return true;
  },

  /** Vincula dois leads do mesmo funil: o dependente vira contato do principal (RPC escopada ao Master do usuario). */
  async linkLeads(parentId: string, childId: string, authorName?: string, fields?: Record<string, string>): Promise<{ ok: true } | { ok: false; error: string }> {
    if (!isSupabaseConfigured) return { ok: false, error: 'Banco nao configurado.' };
    const { error } = await supabase.rpc('f5_link_leads', { p_parent: parentId, p_child: childId, p_author: authorName || null, p_fields: fields || null });
    return error ? { ok: false, error: error.message } : { ok: true };
  },

  async unlinkLead(childId: string, authorName?: string): Promise<{ ok: true } | { ok: false; error: string }> {
    if (!isSupabaseConfigured) return { ok: false, error: 'Banco nao configurado.' };
    const { error } = await supabase.rpc('f5_unlink_lead', { p_child: childId, p_author: authorName || null });
    return error ? { ok: false, error: error.message } : { ok: true };
  },

  async archive(id: string, masterId?: string): Promise<boolean> {
    if (!isSupabaseConfigured) return false;
    try {
      const now = new Date().toISOString();
      let query = supabase.from('leads').update({
        is_archived: true,
        archived_at: now,
        funnel_id: null,
      }).eq('id', id);
      if (masterId && isUuid(masterId)) query = query.eq('master_id', masterId);

      const { error } = await query;

      if (error) {
        // Fallback para custom_field_values caso a coluna direta ainda não tenha sido aplicada
        let fallbackQ = supabase.from('leads').update({
          funnel_id: null,
          custom_field_values: { is_archived: true, archived_at: now }
        }).eq('id', id);
        if (masterId && isUuid(masterId)) fallbackQ = fallbackQ.eq('master_id', masterId);
        await fallbackQ;
      }
      return true;
    } catch (err) {
      console.error('❌ Falha em leadService.archive:', err);
      return false;
    }
  },

  async unarchive(id: string, funnelId?: string, stageId?: string, masterId?: string): Promise<boolean> {
    if (!isSupabaseConfigured) return false;
    try {
      let query = supabase.from('leads').update({
        is_archived: false,
        archived_at: null,
        funnel_id: funnelId || null,
        stage: stageId || 'new_lead',
      }).eq('id', id);
      if (masterId && isUuid(masterId)) query = query.eq('master_id', masterId);

      const { error } = await query;

      if (error) {
        let fallbackQ = supabase.from('leads').update({
          funnel_id: funnelId || null,
          stage: stageId || 'new_lead',
          custom_field_values: { is_archived: false, archived_at: null }
        }).eq('id', id);
        if (masterId && isUuid(masterId)) fallbackQ = fallbackQ.eq('master_id', masterId);
        await fallbackQ;
      }
      return true;
    } catch (err) {
      console.error('❌ Falha em leadService.unarchive:', err);
      return false;
    }
  },

  /**
   * Consolida leads duplicados com o mesmo número de telefone ou mesmo identificador JID/LID,
   * unificando históricos de mensagens cronologicamente, elegendo o lead com telefone real como Master
   * e eliminando registros duplicados no Supabase.
   */
  async consolidateDuplicatesInDatabase(leadsList?: Lead[]): Promise<{ mergedCount: number; consolidatedLeads: Lead[] }> {
    const list = leadsList || await this.getAll();
    if (!list || list.length === 0) return { mergedCount: 0, consolidatedLeads: [] };

    // 1. Agrupar leads por equivalência de telefone OU JID/LID compartilhado
    const groups: Lead[][] = [];
    for (const lead of list) {
      const cleanPhone = (lead.phone || '').replace(/\D/g, '');
      const leadLid = (lead.whatsappLid || '').replace(/\D/g, '');
      const leadJid = (lead.whatsappJid || '').replace(/:\d+.*$/, '').replace(/:\d+@/, '@').replace(/@.*$/, '').replace(/\D/g, '');

      let matchedGroup = groups.find(g => 
        g.some(existing => {
          // REGRA DE OURO MULTI-TENANT: NUNCA mesclar leads de Masters/Empresas diferentes!
          if (existing.masterId && lead.masterId && existing.masterId !== lead.masterId) {
            return false;
          }

          // REGRA DE ISOLAMENTO DE FUNIS: NUNCA mesclar leads de FUNIS DIFERENTES!
          // Um lead no funil "AAA" e outro no funil "Comercial" ou "Pós-Venda" representam ciclos e processos distintos!
          if (existing.funnelId && lead.funnelId && existing.funnelId !== lead.funnelId) {
            return false;
          }

          // NUNCA mesclar cliente de Pós-Venda com Lead Comercial
          if (Boolean(existing.isClient) !== Boolean(lead.isClient)) {
            return false;
          }

          // NUNCA mesclar card fechado com card aberto: é recompra (cliente voltando a ser lead no mesmo funil)
          const isClosedStage = (st?: string) => /^(deal_closed|contract_signed|contrato_fechado)$/i.test(st || '');
          if (isClosedStage(existing.stage) !== isClosedStage(lead.stage)) {
            return false;
          }

          // REGRA DE CLIENTE + CONTRATO:
          // Dois clientes com o mesmo telefone no mesmo funil são permitidos se tiverem contratos diferentes
          // (ex.: mãe com 2 filhas / 2 festas). Só consolida se compartilharem o mesmo contrato.
          if (existing.isClient || lead.isClient) {
            const cA = existing.contractId || existing.associated_contract_id || (existing as any).migratedToContractId || '';
            const cB = lead.contractId || lead.associated_contract_id || (lead as any).migratedToContractId || '';
            if (cA && cB && cA !== cB) return false;
            if ((cA && !cB) || (!cA && cB)) return false;
          }

          // 1a. Casamento por telefone real
          if (isPhoneMatch(existing.phone, lead.phone)) return true;
          
          // 1b. Casamento por LID compartilhado
          const existingLid = (existing.whatsappLid || (isLidIdentifier(existing.phone) ? existing.phone : '')).replace(/\D/g, '');
          const currentLid = leadLid || (isLidIdentifier(lead.phone) ? cleanPhone : '');
          if (existingLid && currentLid && existingLid.length >= 10 && existingLid === currentLid) return true;

          // 1c. Casamento por JID compartilhado
          const existingJid = (existing.whatsappJid || '').replace(/:\d+.*$/, '').replace(/:\d+@/, '@').replace(/@.*$/, '').replace(/\D/g, '');
          if (existingJid && leadJid && existingJid.length >= 8 && existingJid === leadJid) return true;

          // 1d. Casamento por Nome Exato quando um dos leads possui telefone LID (ex: duplicatas geradas por @lid)
          const isExistingLid = isLidIdentifier(existing.phone);
          const isLeadLid = isLidIdentifier(lead.phone);
          if (
            (isExistingLid || isLeadLid) &&
            existing.name &&
            lead.name &&
            existing.name.trim().toLowerCase() === lead.name.trim().toLowerCase() &&
            existing.name.trim().length >= 3
          ) {
            return true;
          }

          return false;
        })
      );

      if (matchedGroup) {
        matchedGroup.push(lead);
      } else {
        groups.push([lead]);
      }
    }

    let mergedCount = 0;
    const consolidatedLeads: Lead[] = [];

    for (const group of groups) {
      if (group.length === 1) {
        consolidatedLeads.push(group[0]);
        continue;
      }

      // Mais de um lead no mesmo grupo e funil: eleger o Lead Master preservando a interação mais recente
      group.sort((a, b) => {
        const hasRealNameA = !isGenericOrFamilyNickname(a.name);
        const hasRealNameB = !isGenericOrFamilyNickname(b.name);
        if (hasRealNameA !== hasRealNameB) {
          return hasRealNameB ? 1 : -1;
        }
        const scoreA = scoreLeadCompleteness(a);
        const scoreB = scoreLeadCompleteness(b);
        if (scoreB !== scoreA) return scoreB - scoreA;
        return new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime();
      });

      const master = { ...group[0] };
      const secondaries = group.slice(1);

      // Unificar dados e mensagens de todos os secundários no Master
      for (const secondary of secondaries) {
        mergedCount++;

        // Unificar histórico de atividades/mensagens ordenadas cronologicamente
        master.activities = mergeAndSortActivities(master.activities || [], secondary.activities || [], master.id);

        // Preencher campos vazios do Master com dados válidos do secundário
        if (isGenericOrFamilyNickname(master.name) && !isGenericOrFamilyNickname(secondary.name)) {
          master.name = secondary.name;
        }

        // Se o master tiver telefone LID e o secundário tiver telefone real, atualiza
        if (isLidIdentifier(master.phone) && !isLidIdentifier(secondary.phone) && secondary.phone) {
          master.phone = secondary.phone;
        }

        // Herda identificadores WhatsApp
        if (!master.whatsappJid && secondary.whatsappJid) master.whatsappJid = secondary.whatsappJid;
        if (!master.whatsappLid && secondary.whatsappLid) master.whatsappLid = secondary.whatsappLid;
        if (isLidIdentifier(secondary.phone) && !master.whatsappLid) master.whatsappLid = secondary.phone;

        if (!master.avatarUrl && secondary.avatarUrl) master.avatarUrl = secondary.avatarUrl;
        if (!master.email && secondary.email) master.email = secondary.email;
        if (!master.cpf && secondary.cpf) master.cpf = secondary.cpf;
        if (!master.birthday && secondary.birthday) master.birthday = secondary.birthday;
        if (!master.eventDate && secondary.eventDate) master.eventDate = secondary.eventDate;
        if (!master.partyDate && secondary.partyDate) master.partyDate = secondary.partyDate;
        if (!master.estimatedGuests && secondary.estimatedGuests) master.estimatedGuests = secondary.estimatedGuests;
        if (!master.desiredPeriod && secondary.desiredPeriod) master.desiredPeriod = secondary.desiredPeriod;
        if (!master.interestService && secondary.interestService) master.interestService = secondary.interestService;
        if (!master.estimatedBudget && secondary.estimatedBudget) master.estimatedBudget = secondary.estimatedBudget;
        if (!master.sdrId && secondary.sdrId) {
          master.sdrId = secondary.sdrId;
          master.sdrName = secondary.sdrName;
        }
        if (!master.closerId && secondary.closerId) {
          master.closerId = secondary.closerId;
          master.closerName = secondary.closerName;
        }
        if (secondary.notes && secondary.notes !== master.notes) {
          master.notes = master.notes ? `${master.notes}\n---\n${secondary.notes}` : secondary.notes;
        }

        // Migrar no Supabase
        if (isSupabaseConfigured && isUuid(master.id) && isUuid(secondary.id)) {
          try {
            await supabase.from('lead_activities').update({ lead_id: master.id }).eq('lead_id', secondary.id);
            await supabase.from('admin_tasks').update({ lead_id: master.id }).eq('lead_id', secondary.id);
            await supabase.from('appointments').update({ lead_id: master.id }).eq('lead_id', secondary.id);
            await supabase.from('leads').delete().eq('id', secondary.id);
          } catch (err) {
            console.warn(`[Consolidate DB] Falha ao migrar/deletar secundário ${secondary.id}:`, err);
          }
        }
      }

      // Atualiza o Master no Supabase com os dados enriquecidos
      if (isSupabaseConfigured && isUuid(master.id)) {
        try {
          await this.update(master.id, master);
        } catch (err) {
          console.warn(`[Consolidate DB] Falha ao atualizar master ${master.id}:`, err);
        }
      }

      consolidatedLeads.push(master);
    }

    return { mergedCount, consolidatedLeads };
  },

  /**
   * Unifica explicitamente dois leads selecionados pelo usuário.
   * Transfere todas as atividades, tarefas e dados de contato do secundário para o primário,
   * adiciona uma nota/atividade de auditoria da unificação e remove o secundário no Supabase.
   */
  async mergeTwoLeads(
    primaryLead: Lead,
    secondaryLead: Lead,
    authorName: string = 'Administrador'
  ): Promise<Lead> {
    const master = { ...primaryLead };

    // 1. Unificar histórico de atividades com desduplicação e ordenação cronológica
    const combinedActs = mergeAndSortActivities(master.activities || [], secondaryLead.activities || [], master.id);
    
    // Adiciona atividade de auditoria da unificação
    const auditActivity: LeadActivity = {
      id: generateUuid(),
      leadId: master.id,
      timestamp: new Date().toISOString(),
      type: 'status_change',
      title: 'Leads Unificados',
      text: `Lead unificado manualmente com histórico e dados de "${secondaryLead.name}" (${secondaryLead.phone || 'Sem telefone'}).`,
      authorName,
    };
    master.activities = [...combinedActs, auditActivity];

    // 2. Herança inteligente de dados faltantes no Master
    if (isGenericOrFamilyNickname(master.name) && !isGenericOrFamilyNickname(secondaryLead.name)) {
      master.name = secondaryLead.name;
    }
    if (isLidIdentifier(master.phone) && !isLidIdentifier(secondaryLead.phone) && secondaryLead.phone) {
      master.phone = secondaryLead.phone;
    }
    if (!master.whatsappJid && secondaryLead.whatsappJid) master.whatsappJid = secondaryLead.whatsappJid;
    if (!master.whatsappLid && secondaryLead.whatsappLid) master.whatsappLid = secondaryLead.whatsappLid;
    if (isLidIdentifier(secondaryLead.phone) && !master.whatsappLid) master.whatsappLid = secondaryLead.phone;

    if (!master.avatarUrl && secondaryLead.avatarUrl) master.avatarUrl = secondaryLead.avatarUrl;
    if (!master.email && secondaryLead.email) master.email = secondaryLead.email;
    if (!master.cpf && secondaryLead.cpf) master.cpf = secondaryLead.cpf;
    if (!master.birthday && secondaryLead.birthday) master.birthday = secondaryLead.birthday;
    if (!master.eventDate && secondaryLead.eventDate) master.eventDate = secondaryLead.eventDate;
    if (!master.partyDate && secondaryLead.partyDate) master.partyDate = secondaryLead.partyDate;
    if (!master.estimatedGuests && secondaryLead.estimatedGuests) master.estimatedGuests = secondaryLead.estimatedGuests;
    if (!master.desiredPeriod && secondaryLead.desiredPeriod) master.desiredPeriod = secondaryLead.desiredPeriod;
    if (!master.interestService && secondaryLead.interestService) master.interestService = secondaryLead.interestService;
    if (!master.estimatedBudget && secondaryLead.estimatedBudget) master.estimatedBudget = secondaryLead.estimatedBudget;
    if (!master.sdrId && secondaryLead.sdrId) {
      master.sdrId = secondaryLead.sdrId;
      master.sdrName = secondaryLead.sdrName;
    }
    if (!master.closerId && secondaryLead.closerId) {
      master.closerId = secondaryLead.closerId;
      master.closerName = secondaryLead.closerName;
    }
    if (!master.venueId && secondaryLead.venueId) {
      master.venueId = secondaryLead.venueId;
      master.venueName = secondaryLead.venueName;
    }
    if (!master.eventType && secondaryLead.eventType) master.eventType = secondaryLead.eventType;
    if (!(master as any).payerName && (secondaryLead as any).payerName) (master as any).payerName = (secondaryLead as any).payerName;
    if (!(master as any).payerPhone && (secondaryLead as any).payerPhone) (master as any).payerPhone = (secondaryLead as any).payerPhone;
    if (!(master as any).birthdayPersonName && (secondaryLead as any).birthdayPersonName) (master as any).birthdayPersonName = (secondaryLead as any).birthdayPersonName;
    if (!(master as any).birthdayPersonAge && (secondaryLead as any).birthdayPersonAge) (master as any).birthdayPersonAge = (secondaryLead as any).birthdayPersonAge;
    if (!master.debutanteName && secondaryLead.debutanteName) master.debutanteName = secondaryLead.debutanteName;
    if (!master.dealValue && secondaryLead.dealValue) master.dealValue = secondaryLead.dealValue;
    if (!master.packageSold && secondaryLead.packageSold) master.packageSold = secondaryLead.packageSold;
    if (!master.profession && secondaryLead.profession) master.profession = secondaryLead.profession;
    if (!master.address && secondaryLead.address) master.address = secondaryLead.address;
    if (!master.neighborhood && secondaryLead.neighborhood) master.neighborhood = secondaryLead.neighborhood;
    if (!(master as any).city && (secondaryLead as any).city) (master as any).city = (secondaryLead as any).city;
    if (!master.mqlScore && secondaryLead.mqlScore) {
      master.mqlScore = secondaryLead.mqlScore;
      master.mqlLevel = secondaryLead.mqlLevel;
      master.mqlAnswers = secondaryLead.mqlAnswers;
      master.mqlSnapshot = secondaryLead.mqlSnapshot;
    }
    if (secondaryLead.tags && secondaryLead.tags.length > 0) {
      const tagSet = new Set(master.tags || []);
      secondaryLead.tags.forEach(t => tagSet.add(t));
      master.tags = Array.from(tagSet);
    }
    if (secondaryLead.notes && secondaryLead.notes !== master.notes) {
      master.notes = master.notes ? `${master.notes}\n---\n${secondaryLead.notes}` : secondaryLead.notes;
    }

    // 3. Mesclar contatos adicionais sem duplicatas
    const existingPhones = new Set([
      (master.phone || '').replace(/\D/g, ''),
      ...(master.contacts || []).map(c => (c.phone || '').replace(/\D/g, ''))
    ]);
    const mergedContacts = [...(master.contacts || [])];
    if (secondaryLead.phone && !existingPhones.has(secondaryLead.phone.replace(/\D/g, ''))) {
      mergedContacts.push({
        id: generateUuid(),
        name: secondaryLead.name || 'Contato Secundário',
        phone: secondaryLead.phone,
        role: 'outro',
        isPrimaryDecisionMaker: false,
      });
      existingPhones.add(secondaryLead.phone.replace(/\D/g, ''));
    }
    for (const c of secondaryLead.contacts || []) {
      const clean = (c.phone || '').replace(/\D/g, '');
      if (clean && !existingPhones.has(clean)) {
        mergedContacts.push(c);
        existingPhones.add(clean);
      }
    }
    master.contacts = mergedContacts;
    master.updatedAt = new Date().toISOString().split('T')[0];

    // 4. Migração e Exclusão no Supabase
    if (isSupabaseConfigured && isUuid(master.id) && isUuid(secondaryLead.id)) {
      try {
        await supabase.from('lead_activities').update({ lead_id: master.id }).eq('lead_id', secondaryLead.id);
        await supabase.from('admin_tasks').update({ lead_id: master.id }).eq('lead_id', secondaryLead.id);
        await supabase.from('appointments').update({ lead_id: master.id }).eq('lead_id', secondaryLead.id);
        await supabase.from('leads').delete().eq('id', secondaryLead.id);
        await this.update(master.id, master);
      } catch (err) {
        console.warn(`[Merge Leads DB] Falha ao migrar banco:`, err);
      }
    }

    return master;
  },
};

/**
 * Detecta apelidos informais de agenda pessoal ou nomes genéricos (ex: Mãe, Pai, Amor, LEAD-XXXX)
 * que não devem substituir o nome completo do lead no CRM.
 */
export function isGenericOrFamilyNickname(name?: string): boolean {
  if (!name || !name.trim()) return true;
  const clean = name.trim().toLowerCase();
  if (
    clean === 'sem nome' ||
    clean === 'lead sem nome' ||
    clean.startsWith('lead-') ||
    clean.startsWith('cliente (') ||
    clean.startsWith('whatsapp')
  ) {
    return true;
  }
  const familyNicknames = new Set([
    'mãe', 'mae', 'painho', 'pai', 'mainha', 'amor', 'vida', 'mozi', 'esposa', 'marido',
    'filho', 'filha', 'filhão', 'filhote', 'irmão', 'irmao', 'irmã', 'irma',
    'tia', 'tio', 'vó', 'vo', 'vovó', 'vovo', 'vô', 'vovô', 'sobrinho', 'sobrinha',
    'casa', 'trabalho', 'namorado', 'namorada', 'noivo', 'noiva', 'contato', 'indicação'
  ]);
  return familyNicknames.has(clean);
}

/**
 * Função utilitária para verificar correspondência entre números de telefone
 * com tolerância ao nono dígito e DDD.
 */
// Índice por 8 últimos dígitos (todo par que isPhoneMatch aceita tem esse final em comum), montado uma vez por lista.
const phoneIndexes = new WeakMap<object, Map<string, unknown[]>>();
const phoneTail = (p?: string): string => (p || '').replace(/\D/g, '').slice(-8);
export function leadsSharingPhone<T extends { phone?: string }>(list: T[], phone?: string): T[] {
  let index = phoneIndexes.get(list) as Map<string, T[]> | undefined;
  if (!index) {
    index = new Map<string, T[]>();
    for (const item of list) {
      const key = phoneTail(item.phone);
      if (!key) continue;
      const bucket = index.get(key);
      if (bucket) bucket.push(item); else index.set(key, [item]);
    }
    phoneIndexes.set(list, index as Map<string, unknown[]>);
  }
  return (index.get(phoneTail(phone)) || []).filter(item => isPhoneMatch(item.phone, phone));
}

export function isPhoneMatch(p1?: string, p2?: string): boolean {
  if (!p1 || !p2) return false;
  const c1 = p1.replace(/\D/g, '');
  const c2 = p2.replace(/\D/g, '');
  if (!c1 || !c2) return false;
  if (c1 === c2) return true;
  // Mesma chave do banco (public.phone_match_key): sem DDI 55 e sem o 9 extra do celular → DDD + 8 dígitos.
  const brKey = (d: string): string => {
    let x = (d.length === 12 || d.length === 13) && d.startsWith('55') ? d.slice(2) : d;
    if (x.length === 11 && x[2] === '9') x = x.slice(0, 2) + x.slice(3);
    return x.length === 10 ? x : '';
  };
  const k1 = brKey(c1);
  const k2 = brKey(c2);
  if (k1 && k2) return k1 === k2;
  const s1 = c1.slice(-8);
  const s2 = c2.slice(-8);
  if (s1.length === 8 && s2.length === 8 && s1 === s2) {
    const ddd1 = c1.length >= 10 ? c1.slice(-10, -8) : '';
    const ddd2 = c2.length >= 10 ? c2.slice(-10, -8) : '';
    if (ddd1 && ddd2 && ddd1 !== ddd2) return false;
    return true;
  }
  return false;
}

/**
 * Mescla e ordena rigorosamente todas as atividades de forma cronológica ascendente
 * eliminando duplicatas exatas.
 */
export function mergeAndSortActivities(acts1: LeadActivity[] = [], acts2: LeadActivity[] = [], masterLeadId: string): LeadActivity[] {
  const allActs = [...acts1, ...acts2].map(a => ({ ...a, leadId: masterLeadId }));
  const uniqueActs: LeadActivity[] = [];

  for (const act of allActs) {
    const duplicateOf = uniqueActs.find(existing => {
      if (existing.id && act.id && existing.id === act.id) return true;

      // Identificação por código único da mensagem no WhatsApp (wamid / messageId da API)
      const existingMsgId = normalizeMessageId(existing.messageId || (existing.metadata as any)?.messageId);
      const actMsgId = normalizeMessageId(act.messageId || (act.metadata as any)?.messageId);

      // REGRA FUNDAMENTAL DO WHATSAPP:
      // Se ambas as mensagens possuem messageId do WhatsApp:
      // - Se os IDs normalizados forem IGUAIS, é a exata mesma mensagem (duplicata de eco) -> descarta
      // - Se os IDs forem DIFERENTES, são DUAS MENSAGENS DISTINTAS (ex: envio sequencial de "oi", "e", links, etc.) -> NUNCA descarta!
      if (existingMsgId && actMsgId) {
        return existingMsgId === actMsgId;
      }

      // Reconciliação EXCLUSIVA entre uma mensagem otimista local (opt_ / isOptimistic)
      // e o eco real retornado pela API/Webhook (que possui messageId e não é otimista).
      // NUNCA mescla duas mensagens otimistas entre si nem descarta reenvio intencional de texto igual.
      const isExistingOpt = Boolean(existing.id?.startsWith('opt_') || (existing.metadata as any)?.isOptimistic);
      const isActOpt = Boolean(act.id?.startsWith('opt_') || (act.metadata as any)?.isOptimistic);
      const isOptToServerPair =
        (isExistingOpt && !isActOpt && Boolean(actMsgId)) ||
        (isActOpt && !isExistingOpt && Boolean(existingMsgId));

      if (isOptToServerPair && existing.type === act.type) {
        const text1 = (existing.text || existing.title || '').trim().toLowerCase();
        const text2 = (act.text || act.title || '').trim().toLowerCase();
        const actBothAudio = (existing.mediaType === 'audio' || isAudioLabel(text1)) &&
                             (act.mediaType === 'audio' || isAudioLabel(text2));
        if (text1 === text2 || actBothAudio) {
          const t1 = new Date(existing.timestamp || 0).getTime();
          const t2 = new Date(act.timestamp || 0).getTime();
          if (Math.abs(t1 - t2) < 8000) {
            if (actMsgId && !existingMsgId) {
              existing.messageId = actMsgId;
              if (existing.metadata) (existing.metadata as any).messageId = actMsgId;
            }
            if (act.id && !existing.id) {
              existing.id = act.id;
            }
            return true;
          }
        }
      }

      return false;
    });
    if (!duplicateOf) {
      uniqueActs.push(act);
    } else if ((act.metadata as any)?.via === 'ai_agent' && (duplicateOf.metadata as any)?.via !== 'ai_agent') {
      // a mesma mensagem gravada duas vezes: vale sempre o registro do agente de IA, nunca a cópia
      Object.assign(duplicateOf, act);
    } else if (duplicateOf.id && act.id && duplicateOf.id === act.id) {
      // A carga leve da lista traz a atividade SEM metadados (telefone de quem falou, canal, instancia...).
      // Ao abrir o chat, a versao completa e a mesma atividade: completa a versao pobre em vez de descartar a rica.
      const meta = (duplicateOf.metadata || {}) as Record<string, unknown>;
      if (Object.keys(meta).length === 0 && act.metadata && Object.keys(act.metadata).length > 0) duplicateOf.metadata = act.metadata;
      // cópia antiga guardada sem o autor (aparecia como "Sistema"): usa o autor da versão completa
      if (duplicateOf.authorName === 'Sistema' && act.authorName && act.authorName !== 'Sistema') {
        duplicateOf.authorName = act.authorName;
        duplicateOf.authorId = act.authorId;
        duplicateOf.authorAvatarUrl = act.authorAvatarUrl;
      }
      if (!duplicateOf.messageId && act.messageId) duplicateOf.messageId = act.messageId;
      if (!duplicateOf.channelId && act.channelId) duplicateOf.channelId = act.channelId;
      if (!duplicateOf.channelName && act.channelName) duplicateOf.channelName = act.channelName;
      if (!duplicateOf.instanceId && act.instanceId) duplicateOf.instanceId = act.instanceId;
      if (!duplicateOf.mediaUrl && act.mediaUrl) { duplicateOf.mediaUrl = act.mediaUrl; duplicateOf.mediaType = act.mediaType; }
    }
  }

  // Ordenação cronológica estrita respeitando horas, minutos, segundos e milissegundos
  uniqueActs.sort((a, b) => new Date(a.timestamp || 0).getTime() - new Date(b.timestamp || 0).getTime());
  return uniqueActs;
}

/**
 * Avalia o nível de completude e qualidade do Lead.
 * Prioriza DECISIVAMENTE leads com número de telefone real e nomes completos de clientes.
 */
export function scoreLeadCompleteness(l: Lead): number {
  let score = 0;
  
  // 1. Telefone real (10 a 13 dígitos e não LID): +150 pontos
  const isLid = isLidIdentifier(l.phone);
  const cleanPhone = (l.phone || '').replace(/\D/g, '');
  if (!isLid && cleanPhone.length >= 10 && cleanPhone.length <= 13) {
    score += 150;
  }

  // 2. Nome completo real (não genérico e não apelido de agenda "Mãe"): +60 pontos
  if (l.name && !isGenericOrFamilyNickname(l.name)) {
    score += 60;
  }

  if (l.dealValue && l.dealValue > 0) score += 30;
  if (l.eventDate || l.partyDate) score += 20;
  if (l.sdrId || l.closerId) score += 10;
  if (l.avatarUrl) score += 10;
  if (l.email) score += 10;
  if (l.notes) score += 5;
  score += (l.activities || []).length;
  return score;
}

/**
 * Busca de lead em duas etapas:
 * 1ª Prioridade (90%+ dos casos): Correspondência por Número de Telefone Real.
 * 2ª Prioridade (Fallback JID/LID): Correspondência por JID/LID registrado (whatsappLid, whatsappJid, ou phone temporário).
 */
export function findMatchingLead(
  leads: Lead[],
  identifiers: {
    phone?: string;
    jid?: string;
    lid?: string;
    rawPayload?: any;
  }
): { matchedLead: Lead | null; matchType: 'phone' | 'jid' | 'lid' | null } {
  if (!leads || leads.length === 0) return { matchedLead: null, matchType: null };

  const cleanPhone = (identifiers.phone || '').replace(/\D/g, '');
  const cleanJid = (identifiers.jid || '').trim();
  const cleanLid = (identifiers.lid || '').trim();
  const rawJidClean = (identifiers.rawPayload?.key?.remoteJid || identifiers.rawPayload?.remoteJid || '').replace(/:\d+.*$/, '').replace(/:\d+@/, '@').replace(/@.*$/, '').replace(/\D/g, '');

  // ── ETAPA 1 (Prioridade Absoluta - 90%+ das vezes): Telefone Real ──────────────────
  if (cleanPhone && !isLidIdentifier(cleanPhone) && cleanPhone.length >= 8 && cleanPhone.length <= 13) {
    // 1a. Prioridade máxima: Telefone principal do Lead (l.phone)
    const directMatch = leads.find(l => l.phone && !isLidIdentifier(l.phone) && isPhoneMatch(l.phone, cleanPhone));
    if (directMatch) return { matchedLead: directMatch, matchType: 'phone' };

    // 1b. Prioridade secundária: Telefone de Contatos Adicionais (apenas se nenhum lead tiver como telefone principal)
    const contactMatch = leads.find(l => l.contacts && l.contacts.some(c => c.phone && !isLidIdentifier(c.phone) && isPhoneMatch(c.phone, cleanPhone)));
    if (contactMatch) return { matchedLead: contactMatch, matchType: 'phone' };
  }

  // Se rawJidClean for telefone real
  if (rawJidClean && !isLidIdentifier(rawJidClean) && rawJidClean.length >= 8 && rawJidClean.length <= 13) {
    const directMatch = leads.find(l => l.phone && !isLidIdentifier(l.phone) && isPhoneMatch(l.phone, rawJidClean));
    if (directMatch) return { matchedLead: directMatch, matchType: 'phone' };

    const contactMatch = leads.find(l => l.contacts && l.contacts.some(c => c.phone && !isLidIdentifier(c.phone) && isPhoneMatch(c.phone, rawJidClean)));
    if (contactMatch) return { matchedLead: contactMatch, matchType: 'phone' };
  }

  // ── ETAPA 2: JID / LID (Fallback secundário) ─────────────────────
  const getLeadLid = (l: Lead) => (l.whatsappLid || (l.customFieldValues as any)?.whatsappLid || (l.customFieldValues as any)?.whatsapp_lid || '').toString();
  const getLeadJid = (l: Lead) => (l.whatsappJid || (l.customFieldValues as any)?.whatsappJid || (l.customFieldValues as any)?.whatsapp_jid || '').toString();

  // 2a. Busca por whatsappLid ou whatsappJid explícito
  if (cleanLid || cleanJid) {
    const targetLidDigits = (cleanLid || cleanJid).replace(/\D/g, '');
    const matched = leads.find(l => {
      const lidVal = getLeadLid(l);
      const jidVal = getLeadJid(l);
      if (cleanLid && lidVal && (lidVal === cleanLid || lidVal.replace(/\D/g, '') === targetLidDigits)) return true;
      if (cleanJid && jidVal && (jidVal === cleanJid || jidVal.replace(/\D/g, '') === targetLidDigits)) return true;
      if (targetLidDigits && isLidIdentifier(l.phone) && l.phone.replace(/\D/g, '') === targetLidDigits) return true;
      return false;
    });
    if (matched) return { matchedLead: matched, matchType: cleanLid ? 'lid' : 'jid' };
  }

  // 2b. Se o próprio cleanPhone for LID
  if (cleanPhone && isLidIdentifier(cleanPhone)) {
    const targetDigits = cleanPhone.replace(/\D/g, '');
    const matched = leads.find(l => {
      const lidVal = getLeadLid(l);
      const jidVal = getLeadJid(l);
      if (lidVal && (lidVal === cleanPhone || lidVal.replace(/\D/g, '') === targetDigits)) return true;
      if (jidVal && (jidVal === cleanPhone || jidVal.replace(/\D/g, '') === targetDigits)) return true;
      if (isLidIdentifier(l.phone) && l.phone.replace(/\D/g, '') === targetDigits) return true;
      return false;
    });
    if (matched) return { matchedLead: matched, matchType: 'lid' };
  }

  return { matchedLead: null, matchType: null };
}
