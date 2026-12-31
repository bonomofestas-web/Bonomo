import { isLidIdentifier } from './uazapiSseService';
import { normalizeWhatsAppNumber } from '../utils/phoneFormatter';
import { ensureMessagingEnabled, isMessagingPaused } from '../utils/messagingPause';
import { supabase } from '../lib/supabase';
import { connectionOf, setConnection } from '../utils/connectionState';

/** Chama /api/uazapi-admin (operações que exigem o token admin, que só existe no servidor). */
async function uazapiAdminApi<T>(action: string, payload: Record<string, unknown> = {}): Promise<T> {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) throw new Error('Sessão expirada. Entre novamente.');
  const res = await fetch(`/api/uazapi-admin?action=${encodeURIComponent(action)}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', authorization: `Bearer ${token}` },
    body: JSON.stringify(payload),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((body as any).error || `Erro HTTP ${res.status}`);
  return body as T;
}
import type {
  UazapiConnectOptions,
  UazapiConnectResponse,
  UazapiInstanceStatusResponse,
  UazapiInstance,
  UazapiSendTextPayload,
  UazapiSendMediaPayload,
  UazapiSendMessageResponse,
  UazapiDownloadMediaPayload,
  UazapiDownloadMediaResponse,
  UazapiReactPayload,
  UazapiWebhookConfig,
  UazapiGlobalWebhookConfig,
} from '../types/uazapi';
import { WA_LABEL, documentLabel } from '../utils/whatsappMediaLabels';

/** Erro de rede no envio: o servidor do WhatsApp não respondeu, então a mensagem PODE ter saído. */
export class UazapiNetworkError extends Error {
  readonly isNetworkError = true;
  constructor() {
    super('Sem resposta do servidor do WhatsApp. Confira se a mensagem chegou antes de reenviar.');
    this.name = 'UazapiNetworkError';
  }
}

export const isUazapiNetworkError = (err: unknown): err is UazapiNetworkError =>
  Boolean(err && (err as any).isNetworkError === true);

/** fetch de envio: troca o "Failed to fetch" cru (queda de rede, timeout, 5xx sem CORS) por erro tipado em português. */
async function sendFetch(url: string, init: RequestInit): Promise<Response> {
  try {
    return await fetch(url, init);
  } catch (err) {
    if (err instanceof TypeError) throw new UazapiNetworkError();
    throw err;
  }
}

const STORAGE_KEYS = {
  SERVER_URL: 'f5_uazapi_server_url',
  ADMIN_TOKEN: 'f5_uazapi_admin_token',
};

/**
 * Traduz o erro de envio para quem está atendendo: o que houve e o que fazer (erros da documentação da UAZAPI).
 * Vale também para erros já gravados na conversa. Mensagem desconhecida passa como veio.
 */
const SEND_ERRORS: Array<[RegExp, string]> = [
  [/not on whatsapp/i, 'Número inválido. Não foi possível enviar mensagem para esse número. Verifique o número e tente novamente.'],
  [/\b463\b|reachout_timelock|restri[cç][aã]o tempor[aá]ria|temporary restriction/i, 'O WhatsApp limitou temporariamente este número para iniciar conversas novas, por volume de envios. Aguarde a liberação, responda só quem já está conversando ou use outro número.'],
  [/rate limit|\b429\b/i, 'Muitos envios em pouco tempo. Aguarde alguns segundos e tente novamente.'],
  [/invalid token|no active session|no session|not connected|disconnected|not logged|instance not found/i, 'O WhatsApp deste número está desconectado. Peça à gerência para reconectar em Origens e tente novamente.'],
  [/file size|too large|\b413\b/i, 'Arquivo grande demais para o WhatsApp. Envie um arquivo menor.'],
  [/unsupported media|invalid media|\b415\b/i, 'O WhatsApp não aceita este formato de arquivo. Converta o arquivo e envie novamente.'],
  [/failed to upload/i, 'Não foi possível anexar o arquivo. Tente novamente.'],
  [/^true$|failed to send|HTTP 5\d\d/i, 'O WhatsApp não aceitou o envio. Tente novamente em instantes. Se repetir, confira o número e a conexão do WhatsApp.'],
];

export const friendlySendError = (message: string): string => SEND_ERRORS.find(([pattern]) => pattern.test(message))?.[1] ?? message;

/** Número "hibernado" no provedor: sessão guardada. Desconectar ou apagar joga a sessão fora. */
export const PAUSED_SESSION_MSG = 'Este número está pausado pelo serviço de WhatsApp e a sessão dele está guardada. Não dá para desconectar nem excluir agora: não é preciso criar outro, ele volta a ser reconectado quando o serviço for regularizado.';

export const uazapiService = {
  /** Pergunta ao provedor na hora; se a consulta falhar, vale a marca gravada na origem. */
  async isSessionPaused(instanceToken?: string, savedFlag?: boolean): Promise<boolean> {
    if (!instanceToken) return false;
    try {
      return String((await this.getInstanceStatus(instanceToken)).status) === 'hibernated';
    } catch {
      return savedFlag === true;
    }
  },

  /**
   * Resolve o número de telefone real, nome e foto de perfil de um contato a partir de seu LID ou identificador.
   * Garante que contatos novos criados a partir do WhatsApp venham com o número de telefone real e não o @lid.
   */
  async resolveContactPhoneAndProfile(
    instanceToken: string,
    candidate: string,
    rawPayload?: any
  ): Promise<{ phone: string; name?: string; avatarUrl?: string }> {
    const rawClean = candidate.replace(/\D/g, '');
    const isLid = isLidIdentifier(candidate) || (rawPayload?.key?.remoteJid && isLidIdentifier(rawPayload.key.remoteJid));

    // 1. Se já não for LID e tiver tamanho de telefone brasileiro/internacional (10 a 13 dígitos), tenta extrair nome do payload
    if (!isLid && rawClean.length >= 10 && rawClean.length <= 13) {
      return {
        phone: rawClean,
        name: rawPayload?.pushName || rawPayload?.notifyName || rawPayload?.name,
        avatarUrl: rawPayload?.profilePicUrl,
      };
    }

    // 2. Tenta extrair telefone real diretamente de campos alternativos do rawPayload
    if (rawPayload) {
      const candidates = [
        rawPayload?.chatid,
        rawPayload?.wa_chatid,
        rawPayload?.chatId,
        rawPayload?.chat,
        rawPayload?.key?.cleanedParticipantPn,
        rawPayload?.key?.remoteJidPn,
        rawPayload?.key?.participantPn,
        rawPayload?.participantPn,
        rawPayload?.remoteJidPn,
        rawPayload?.senderPhone,
        rawPayload?.phone,
        rawPayload?.userPn,
        rawPayload?.data?.phone,
        rawPayload?.data?.senderPhone,
      ];
      for (const c of candidates) {
        if (!c || typeof c !== 'string') continue;
        if (c.includes('@lid')) continue;
        const clean = c.replace(/:\d+@/, '@').replace(/@.*$/, '').replace(/\D/g, '');
        if (clean.length >= 10 && clean.length <= 13 && !isLidIdentifier(clean)) {
          return {
            phone: clean,
            name: rawPayload?.pushName || rawPayload?.notifyName || rawPayload?.name,
            avatarUrl: rawPayload?.profilePicUrl,
          };
        }
      }
    }

    // 3. Consulta a API da UAZAPI via POST /chat/find (busca por wa_chatlid ou wa_chatid)
    if (instanceToken) {
      try {
        const info = await this.fetchChatContactInfo(instanceToken, rawClean);
        if (info.realPhone && !isLidIdentifier(info.realPhone) && info.realPhone.length >= 10 && info.realPhone.length <= 13) {
          return {
            phone: info.realPhone,
            name: info.contactName || rawPayload?.pushName || rawPayload?.notifyName,
            avatarUrl: info.profilePicUrl || undefined,
          };
        }
      } catch (err) {
        console.warn('[UAZAPI resolveContact fetchChatContactInfo Warning]:', err);
      }

      // 4. Consulta a API da UAZAPI via POST /chat/details
      try {
        const details = await this.fetchChatDetails(instanceToken, rawClean);
        if (details?.phone && !isLidIdentifier(details.phone) && details.phone.length >= 10 && details.phone.length <= 13) {
          return {
            phone: details.phone,
            name: details.name || details.wa_name || details.wa_contactName || rawPayload?.pushName || rawPayload?.notifyName,
            avatarUrl: details.image || details.imagePreview || undefined,
          };
        }
      } catch (err) {
        console.warn('[UAZAPI resolveContact fetchChatDetails Warning]:', err);
      }
    }

    // Fallback final: se mesmo após todas as tentativas a API não retornar o número, retorna o limpo
    return {
      phone: rawClean,
      name: rawPayload?.pushName || rawPayload?.notifyName || rawPayload?.name,
      avatarUrl: rawPayload?.profilePicUrl,
    };
  },
  /**
   * Obtém a Server URL configurada (Prioridade: LocalStorage > .env > default)
   */
  getServerUrl(): string {
    const fromStorage = typeof window !== 'undefined' ? localStorage.getItem(STORAGE_KEYS.SERVER_URL) : null;
    const fromEnv = (import.meta as any).env?.VITE_UAZAPI_SERVER_URL;
    const url = (fromStorage || fromEnv || '').trim();
    return url.replace(/\/$/, '');
  },

  /**
   * Salva a URL do servidor localmente (testes). O token admin NÃO fica mais no navegador:
   * as operações admin rodam em /api/uazapi-admin.
   */
  saveConfig(serverUrl: string, _adminToken?: string) {
    if (typeof window !== 'undefined') {
      if (serverUrl) localStorage.setItem(STORAGE_KEYS.SERVER_URL, serverUrl.trim().replace(/\/$/, ''));
      else localStorage.removeItem(STORAGE_KEYS.SERVER_URL);
      localStorage.removeItem(STORAGE_KEYS.ADMIN_TOKEN);
    }
  },

  /**
   * Verifica se o serviço está com a URL do servidor configurada
   */
  isConfigured(): boolean {
    return Boolean(this.getServerUrl());
  },

  /**
   * Testa conectividade com o servidor UAZAPI
   */
  async pingServer(): Promise<{ ok: boolean; message: string }> {
    const baseUrl = this.getServerUrl();
    if (!baseUrl) {
      return { ok: false, message: 'URL do servidor UAZAPI não configurada.' };
    }
    try {
      const res = await fetch(`${baseUrl}/`, { method: 'GET' });
      return { ok: res.status < 500, message: `Servidor acessível (HTTP ${res.status})` };
    } catch (err: any) {
      return { ok: false, message: err.message || 'Falha de conexão com o servidor.' };
    }
  },

  /**
   * Lista de instâncias do servidor: exige o token admin, que não fica mais no navegador.
   */
  async listInstances(): Promise<UazapiInstance[]> {
    return [];
  },

  /**
   * Cria uma nova instância no servidor UAZAPI (no servidor do F5, que guarda o token admin).
   */
  async createInstance(name: string): Promise<{ success: boolean; token?: string; error?: string }> {
    const r = await uazapiAdminApi<{ success: boolean; token?: string }>('create-instance', { name });
    return { success: Boolean(r.token), token: r.token };
  },

  /**
   * Obtém um token de instância existente ou cria uma nova com isolamento total
   */
  async getOrCreateInstance(name: string, preferredToken?: string): Promise<{ token: string; isNew: boolean }> {
    if (preferredToken && preferredToken.trim()) {
      return { token: preferredToken.trim(), isNew: false };
    }
    const sanitizedName = name.toLowerCase().replace(/[^a-z0-9]/g, '_').substring(0, 16);
    const uniqueSuffix = `${Date.now().toString(36)}_${Math.random().toString(36).substring(2, 6)}`;
    const created = await this.createInstance(`f5_${sanitizedName}_${uniqueSuffix}`);
    if (!created.token) throw new Error('Não foi possível criar a instância do WhatsApp.');
    return { token: created.token, isNew: true };
  },

  /**
   * Aponta o webhook das instâncias do Master para o servidor (com segredo). Roda no servidor do F5.
   */
  async configureWebhooksViaServer(sourceIds?: string[]): Promise<{ configured: number; total: number; secured: boolean }> {
    return uazapiAdminApi('configure-webhooks', sourceIds ? { sourceIds } : {});
  },

  /**
   * Exclui uma instância permanentemente do servidor UAZAPI
   */
  async deleteInstance(instanceToken: string): Promise<boolean> {
    const baseUrl = this.getServerUrl();
    if (!baseUrl || !instanceToken) return false;

    try {
      // Rota oficial (doc UAZAPI): DELETE /instance. A antiga /instance/delete fica só como reserva.
      const res = await fetch(`${baseUrl}/instance`, {
        method: 'DELETE',
        headers: { 'token': instanceToken },
      });
      if (res.ok) return true;
      if (res.status !== 404 && res.status !== 405) return false;
      const old = await fetch(`${baseUrl}/instance/delete`, {
        method: 'DELETE',
        headers: {
          'Content-Type': 'application/json',
          'token': instanceToken,
        },
        body: JSON.stringify({ token: instanceToken }),
      });
      return old.ok;
    } catch {
      return false;
    }
  },

  /**
   * Inicia o fluxo de conexão do WhatsApp (Gera QR Code ou Código de Pareamento)
   */
  async connectInstance(
    instanceToken: string, 
    options?: string | UazapiConnectOptions
  ): Promise<UazapiConnectResponse> {
    const baseUrl = this.getServerUrl();
    if (!baseUrl) throw new Error('URL do servidor UAZAPI não configurada.');
    if (!instanceToken) throw new Error('Token da instância não fornecido.');

    const body: Record<string, any> = {};

    if (typeof options === 'string') {
      const clean = options.replace(/\D/g, '');
      if (clean) body.phone = clean;
    } else if (options && typeof options === 'object') {
      if (options.phone) {
        const clean = options.phone.replace(/\D/g, '');
        if (clean) body.phone = clean;
      }
      if (options.proxy_managed_country) body.proxy_managed_country = options.proxy_managed_country;
      if (options.proxy_managed_state) body.proxy_managed_state = options.proxy_managed_state;
      if (options.proxy_managed_city) body.proxy_managed_city = options.proxy_managed_city;
    }

    const res = await fetch(`${baseUrl}/instance/connect`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'token': instanceToken,
      },
      body: JSON.stringify(body),
    });

    if (!res.ok) {
      // Caso 409 (Já existe fluxo de conexão em andamento), tenta consultar status atual
      if (res.status === 409) {
        try {
          const statusRes = await this.getInstanceStatus(instanceToken);
          return {
            status: statusRes.status || 'connecting',
            qrcode: statusRes.instance?.qrcode,
            pairingCode: statusRes.instance?.paircode,
            loggedIn: statusRes.loggedIn,
            connected: statusRes.connected,
            instance: statusRes.instance,
          };
        } catch {
          // Continua para erro padrão se falhar
        }
      }

      const err = await res.json().catch(() => ({}));
      throw new Error(err.message || err.error || `Erro HTTP ${res.status} ao iniciar conexão.`);
    }

    const data = await res.json();
    const inst = data.instance || {};

    const qrcode = inst.qrcode || data.qrcode || data.base64 || data.qr || undefined;
    const pairingCode = inst.paircode || data.pairingCode || data.paircode || data.code || undefined;
    const isConnected = data.connected ?? (data.status === 'connected' || inst.status === 'connected' || false);
    const isLoggedIn = data.loggedIn ?? (isConnected || data.status === 'connected' || inst.status === 'connected' || false);

    return {
      connected: isConnected,
      loggedIn: isLoggedIn,
      jid: data.jid || null,
      status: data.status || inst.status || (isLoggedIn ? 'connected' : 'connecting'),
      qrcode,
      pairingCode,
      instance: data.instance || {
        token: instanceToken,
        status: data.status || 'connecting',
        qrcode,
        paircode: pairingCode,
      },
      count: data.count,
    };
  },

  /**
   * Consulta o status da instância (disconnected, connecting, connected, hibernated)
   */
  /**
   * Número caído não envia. Antes de recusar, confere ao vivo: se já reconectou, segue.
   * Se a consulta falhar, mantém o bloqueio.
   */
  async ensureConnected(instanceToken: string): Promise<void> {
    if (connectionOf(instanceToken) !== false) return;
    await this.getInstanceStatus(instanceToken).catch(() => undefined);
    if (connectionOf(instanceToken) === false) throw new Error('Este WhatsApp está desconectado. Reconecte o número ou escolha outro.');
  },

  async getInstanceStatus(instanceToken: string): Promise<UazapiInstanceStatusResponse> {
    const baseUrl = this.getServerUrl();
    if (!baseUrl) throw new Error('URL do servidor UAZAPI não configurada.');
    if (!instanceToken) throw new Error('Token da instância não fornecido.');

    const res = await fetch(`${baseUrl}/instance/status`, {
      method: 'GET',
      headers: {
        'token': instanceToken,
      },
    });

    if (!res.ok) {
      if (res.status === 401) {
        setConnection(instanceToken, false);
        return { status: 'disconnected', loggedIn: false, connected: false };
      }
      const err = await res.json().catch(() => ({}));
      throw new Error(err.message || err.error || `Erro HTTP ${res.status} ao consultar status.`);
    }

    const data = await res.json();
    const inst = data.instance || {};
    const statusObj = data.status || {};

    const isConnected = typeof statusObj === 'object' && typeof statusObj.connected === 'boolean'
      ? statusObj.connected
      : (data.connected === true || inst.status === 'connected' || statusObj === 'connected' || false);

    const isLoggedIn = typeof statusObj === 'object' && typeof statusObj.loggedIn === 'boolean'
      ? statusObj.loggedIn
      : (isConnected || inst.loggedIn === true);

    setConnection(instanceToken, isConnected || isLoggedIn);

    const rawPhone = (typeof statusObj === 'object' && statusObj?.jid?.user) || data.phone || inst.owner || inst.phone || '';
    const phone = rawPhone ? String(rawPhone).replace(/@.*$/, '').replace(/\D/g, '') : '';

    const effectiveStatus: string = inst.status || (typeof statusObj === 'string' ? statusObj : (isConnected ? 'connected' : 'disconnected'));

    // Ignora códigos técnicos internos como 'f5_teste_...' para o nome de exibição
    const candidateName = inst.profileName || data.profileName || inst.name || data.name || '';
    const isTechnicalName = candidateName.toLowerCase().startsWith('f5_') || candidateName.toLowerCase().startsWith('inst_');
    const profileName = isTechnicalName ? '' : candidateName;

    let profilePictureUrl = inst.profilePicUrl || inst.profilePictureUrl || data.profilePicUrl || data.profilePictureUrl || inst.avatar || '';

    // Se estiver conectado mas sem foto, tenta buscar a foto do perfil ativamente
    if (isLoggedIn && phone && !profilePictureUrl) {
      try {
        const fetchedPic = await this.fetchProfilePicture(instanceToken, phone);
        if (fetchedPic) profilePictureUrl = fetchedPic;
      } catch {
        // Ignora falha de busca de foto
      }
    }

    return {
      status: effectiveStatus as any,
      phone,
      profileName,
      profilePictureUrl,
      loggedIn: isLoggedIn,
      connected: isConnected,
      instance: {
        ...inst,
        owner: phone || inst.owner,
        profileName,
        profilePicUrl: profilePictureUrl,
        status: effectiveStatus,
      },
    };
  },

  /**
   * Desconecta a sessão do WhatsApp
   */
  async disconnectInstance(instanceToken: string): Promise<boolean> {
    const baseUrl = this.getServerUrl();
    if (!baseUrl) throw new Error('URL do servidor UAZAPI não configurada.');
    if (!instanceToken) return false;

    const res = await fetch(`${baseUrl}/instance/disconnect`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'token': instanceToken,
      },
      body: JSON.stringify({}),
    });

    return res.ok;
  },

  /**
   * Envia uma mensagem de texto pelo WhatsApp
   */
  async sendText(instanceToken: string, payload: UazapiSendTextPayload): Promise<UazapiSendMessageResponse> {
    await ensureMessagingEnabled(); // pausa geral de mensagens
    await this.ensureConnected(instanceToken);
    const baseUrl = this.getServerUrl();
    if (!baseUrl) throw new Error('URL do servidor UAZAPI não configurada.');
    if (!instanceToken) throw new Error('Token da instância não fornecido.');

    let finalNumber = payload.number.trim();
    const cleanDigits = finalNumber.replace(/@.*$/, '').replace(/\D/g, '');

    if (finalNumber.includes('@lid') || (cleanDigits.length >= 14 && cleanDigits.startsWith('15'))) {
      const contact = await this.fetchChatContactInfo(instanceToken, cleanDigits);
      if (contact.realPhone && contact.realPhone.length <= 13) {
        finalNumber = normalizeWhatsAppNumber(contact.realPhone);
      } else {
        finalNumber = `${cleanDigits}@lid`;
      }
    } else {
      finalNumber = normalizeWhatsAppNumber(cleanDigits);
    }

    const body: Record<string, any> = {
      number: finalNumber,
      text: payload.text,
    };
    if (payload.linkPreview !== undefined) body.linkPreview = payload.linkPreview;
    if (payload.readchat !== undefined) body.readchat = payload.readchat;
    if (payload.delay && payload.delay > 0) body.delay = payload.delay;
    if (payload.async !== undefined) body.async = payload.async;
    if (payload.replyid) body.replyid = payload.replyid;
    if (payload.track_source) body.track_source = payload.track_source;
    if (payload.track_id) body.track_id = payload.track_id;

    const res = await sendFetch(`${baseUrl}/send/text`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'token': instanceToken,
      },
      body: JSON.stringify(body),
    });

    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      const ptbrMsg = err.message_ptbr || err.provider_message_ptbr;
      const codePrefix = err.provider_code ? `[Erro ${err.provider_code}] ` : (err.error_key ? `[${err.error_key}] ` : '');
      const finalMsg = ptbrMsg 
        ? `${codePrefix}${ptbrMsg}`
        : ((typeof err.error === 'string' && err.error) || (typeof err.message === 'string' && err.message) || `Falha ao enviar mensagem (HTTP ${res.status})`);
      throw new Error(friendlySendError(finalMsg));
    }

    return await res.json();
  },

  /** Botões, lista, enquete, carrossel e chave PIX (rota e corpo vêm de utils/interactiveMessage). */
  async sendInteractive(instanceToken: string, number: string, request: { path: string; body: Record<string, unknown> }): Promise<UazapiSendMessageResponse> {
    await ensureMessagingEnabled(); // pausa geral de mensagens
    await this.ensureConnected(instanceToken);
    const baseUrl = this.getServerUrl();
    if (!baseUrl) throw new Error('URL do servidor UAZAPI não configurada.');
    if (!instanceToken) throw new Error('Token da instância não fornecido.');

    const digits = number.trim().replace(/@.*$/, '').replace(/\D/g, '');
    let finalNumber = normalizeWhatsAppNumber(digits);
    if (number.includes('@lid') || (digits.length >= 14 && digits.startsWith('15'))) {
      const contact = await this.fetchChatContactInfo(instanceToken, digits);
      finalNumber = contact.realPhone && contact.realPhone.length <= 13 ? normalizeWhatsAppNumber(contact.realPhone) : `${digits}@lid`;
    }

    const res = await sendFetch(`${baseUrl}${request.path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'token': instanceToken },
      body: JSON.stringify({ ...request.body, number: finalNumber }),
    });
    const out = await res.json().catch(() => ({}));
    if (!res.ok || out?.error) {
      throw new Error(friendlySendError(String(out?.message_ptbr || out?.error || out?.message || `Falha ao enviar mensagem (HTTP ${res.status})`)));
    }
    return out;
  },

  /**
   * Envia uma mídia (imagem, vídeo, áudio/voz PTT, documento)
   */
  async sendMedia(instanceToken: string, payload: UazapiSendMediaPayload): Promise<UazapiSendMessageResponse> {
    await ensureMessagingEnabled(); // pausa geral de mensagens
    await this.ensureConnected(instanceToken);
    const baseUrl = this.getServerUrl();
    if (!baseUrl) throw new Error('URL do servidor UAZAPI não configurada.');
    if (!instanceToken) throw new Error('Token da instância não fornecido.');

    let finalNumber = payload.number.trim();
    const cleanDigits = finalNumber.replace(/@.*$/, '').replace(/\D/g, '');

    if (finalNumber.includes('@lid') || (cleanDigits.length >= 14 && cleanDigits.startsWith('15'))) {
      const contact = await this.fetchChatContactInfo(instanceToken, cleanDigits);
      if (contact.realPhone && contact.realPhone.length <= 13) {
        finalNumber = normalizeWhatsAppNumber(contact.realPhone);
      } else {
        finalNumber = `${cleanDigits}@lid`;
      }
    } else {
      finalNumber = normalizeWhatsAppNumber(cleanDigits);
    }

    const captionText = payload.text || payload.caption || undefined;
    const res = await sendFetch(`${baseUrl}/send/media`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'token': instanceToken,
      },
      body: JSON.stringify({
        ...payload,
        text: captionText,
        caption: captionText,
        number: finalNumber,
      }),
    });

    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      const ptbrMsg = err.message_ptbr || err.provider_message_ptbr;
      const codePrefix = err.provider_code ? `[Erro ${err.provider_code}] ` : (err.error_key ? `[${err.error_key}] ` : '');
      const finalMsg = ptbrMsg 
        ? `${codePrefix}${ptbrMsg}`
        : ((typeof err.error === 'string' && err.error) || (typeof err.message === 'string' && err.message) || `Falha ao enviar mídia (HTTP ${res.status})`);
      throw new Error(friendlySendError(finalMsg));
    }

    return await res.json();
  },

  /**
   * Envia uma figurinha / sticker para o WhatsApp
   */
  async sendSticker(instanceToken: string, payload: { number: string; file: string; delay?: number }): Promise<UazapiSendMessageResponse> {
    await ensureMessagingEnabled(); // pausa geral de mensagens
    await this.ensureConnected(instanceToken);
    const baseUrl = this.getServerUrl();
    if (!baseUrl) throw new Error('URL do servidor UAZAPI não configurada.');
    if (!instanceToken) throw new Error('Token da instância não fornecido.');

    let finalNumber = normalizeWhatsAppNumber(payload.number.trim());

    // 1. Rota oficial (doc UAZAPI): /send/media com type 'sticker'
    try {
      return await this.sendMedia(instanceToken, {
        number: finalNumber,
        file: payload.file,
        type: 'sticker' as any,
        delay: payload.delay,
      });
    } catch (officialErr) {
      // 2. Reserva: rota antiga /send/sticker (servidores UAZAPI mais velhos)
      try {
        const res = await fetch(`${baseUrl}/send/sticker`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'token': instanceToken },
          body: JSON.stringify({ number: finalNumber, file: payload.file, delay: payload.delay }),
        });
        if (res.ok) return await res.json();
      } catch { /* mantém o erro da rota oficial */ }
      throw officialErr;
    }
  },

  /**
   * Envia um cartão de contato (vCard) pelo WhatsApp via UAZAPI /send/contact
   */
  async sendContact(instanceToken: string, payload: {
    number: string;
    fullName?: string;
    phoneNumber?: string;
    contactName?: string;
    contactPhone?: string;
    organization?: string;
    email?: string;
    url?: string;
    delay?: number;
    replyid?: string;
  }): Promise<UazapiSendMessageResponse> {
    await ensureMessagingEnabled();
    await this.ensureConnected(instanceToken);
    const baseUrl = this.getServerUrl();
    if (!baseUrl) throw new Error('URL do servidor UAZAPI não configurada.');
    if (!instanceToken) throw new Error('Token da instância não fornecido.');

    let finalNumber = payload.number.trim();
    const cleanDigits = finalNumber.replace(/@.*$/, '').replace(/\D/g, '');

    if (finalNumber.includes('@lid') || (cleanDigits.length >= 14 && cleanDigits.startsWith('15'))) {
      const contact = await this.fetchChatContactInfo(instanceToken, cleanDigits);
      if (contact.realPhone && contact.realPhone.length <= 13) {
        finalNumber = normalizeWhatsAppNumber(contact.realPhone);
      } else {
        finalNumber = `${cleanDigits}@lid`;
      }
    } else {
      finalNumber = normalizeWhatsAppNumber(cleanDigits);
    }

    const contactName = (payload.fullName || payload.contactName || '').trim();
    const rawContactPhone = (payload.phoneNumber || payload.contactPhone || '').trim();
    const cleanContactPhone = normalizeWhatsAppNumber(rawContactPhone);

    if (!finalNumber) throw new Error('Número de destino inválido.');
    if (!contactName) throw new Error('Nome do contato é obrigatório.');
    if (!cleanContactPhone) throw new Error('Telefone do contato é obrigatório.');

    const body: Record<string, any> = {
      number: finalNumber,
      fullName: contactName,
      phoneNumber: cleanContactPhone,
      readchat: true,
      track_source: 'f5_system',
      track_id: `cnt_${Date.now()}`,
    };

    if (payload.organization?.trim()) body.organization = payload.organization.trim();
    if (payload.email?.trim()) body.email = payload.email.trim();
    if (payload.url?.trim()) body.url = payload.url.trim();
    if (payload.delay) body.delay = payload.delay;
    if (payload.replyid) body.replyid = payload.replyid;

    // 1. Tenta endpoint /send/contact oficial da UAZAPI com fullName e phoneNumber
    try {
      const res = await fetch(`${baseUrl}/send/contact`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'token': instanceToken,
        },
        body: JSON.stringify(body),
      });

      if (res.ok) {
        return await res.json();
      }

      const errText = await res.text();
      console.error('❌ Erro na API UAZAPI /send/contact:', res.status, errText);
    } catch (fetchErr) {
      console.error('❌ Falha na requisição /send/contact:', fetchErr);
    }

    // 2. Fallback: Envia mensagem de texto estruturada com link do WhatsApp
    return this.sendText(instanceToken, {
      number: finalNumber,
      text: `*Contato compartilhado:*\n*Nome:* ${contactName}\n*WhatsApp:* https://wa.me/${cleanContactPhone}`,
      delay: payload.delay,
      replyid: payload.replyid,
    });
  },

  /**
   * Baixa a mídia transitória do CDN da UAZAPI e transcreve áudio se solicitado
   */
  async downloadMedia(instanceToken: string, payload: UazapiDownloadMediaPayload): Promise<UazapiDownloadMediaResponse> {
    const baseUrl = this.getServerUrl();
    if (!baseUrl) throw new Error('URL do servidor UAZAPI não configurada.');
    if (!instanceToken) throw new Error('Token da instância não fornecido.');

    const res = await fetch(`${baseUrl}/message/download`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'token': instanceToken,
      },
      body: JSON.stringify(payload),
    });

    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      const downloadError: any = new Error(err.message || err.error || `Falha no download da mídia (HTTP ${res.status})`);
      downloadError.status = res.status; // permite classificar 404 (fora da janela) x 400 (sem mídia) x 5xx
      throw downloadError;
    }

    return await res.json();
  },

  /**
   * Pede ao CELULAR uma nova cópia de uma mensagem (POST /message/reload).
   * Só confirma o pedido: a cópia chega depois por webhook/SSE. Exige o celular online com o WhatsApp ativo.
   * Erros: 404 = mensagem fora do histórico local (use requestHistorySync antes); 500 = sem sessão ativa.
   */
  async reloadMessage(instanceToken: string, id: string): Promise<{ ok: boolean; status: number; error?: string }> {
    const baseUrl = this.getServerUrl();
    if (!baseUrl || !instanceToken || !id) return { ok: false, status: 0, error: 'config' };
    try {
      const res = await fetch(`${baseUrl}/message/reload`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', token: instanceToken },
        body: JSON.stringify({ id }),
      });
      if (res.ok) return { ok: true, status: res.status };
      const err = await res.json().catch(() => ({}));
      return { ok: false, status: res.status, error: err.error || err.message };
    } catch (e: any) {
      return { ok: false, status: 0, error: e?.message || 'network' };
    }
  },

  /**
   * Pede ao CELULAR mensagens anteriores a uma âncora (POST /message/history-sync, sync:true espera até ~25 s).
   * Retorna o status da UAZAPI (completed | pending | timeout | blocked) para decidir se vale tentar baixar de novo.
   */
  async requestHistorySync(
    instanceToken: string,
    params: { number: string; messageid?: string; timestamp?: number; fromMe?: boolean; count?: number }
  ): Promise<{ ok: boolean; status: string; httpStatus: number; error?: string; hasMore?: boolean | null }> {
    if (isMessagingPaused()) return { ok: false, status: 'paused', httpStatus: 0, error: 'Função desabilitada temporariamente' };
    const baseUrl = this.getServerUrl();
    if (!baseUrl || !instanceToken || !params.number) return { ok: false, status: 'config', httpStatus: 0 };
    try {
      const res = await fetch(`${baseUrl}/message/history-sync`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', token: instanceToken },
        body: JSON.stringify({ count: 100, sync: true, timeoutMs: 25000, ...params }),
      });
      const body: any = await res.json().catch(() => ({}));
      // 200 = resposta final/pending; 202 = sem resposta no prazo; demais = falha
      if (res.ok || res.status === 202) {
        return {
          ok: true,
          status: String(body.status || (res.status === 202 ? 'timeout' : 'completed')),
          httpStatus: res.status,
          // has_more: false = início da conversa alcançado; null/ausente = não confirmado
          hasMore: typeof body.has_more === 'boolean' ? body.has_more : null,
        };
      }
      return { ok: false, status: 'error', httpStatus: res.status, error: body.error || body.message };
    } catch (e: any) {
      return { ok: false, status: 'network', httpStatus: 0, error: e?.message };
    }
  },

  /**
   * Reage a uma mensagem existente com emoji
   */
  async reactMessage(instanceToken: string, payload: UazapiReactPayload): Promise<boolean> {
    await ensureMessagingEnabled(); // pausa geral de mensagens
    await this.ensureConnected(instanceToken);
    const baseUrl = this.getServerUrl();
    if (!baseUrl) return false;

    const res = await fetch(`${baseUrl}/message/react`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'token': instanceToken,
      },
      body: JSON.stringify(payload),
    });

    return res.ok;
  },

  /**
   * Envia uma atualização de presença em tempo real para o WhatsApp (digitando, gravando áudio ou pausado)
   * Rota oficial: POST /message/presence
   */
  async sendPresence(
    instanceToken: string,
    payload: {
      number: string;
      presence: 'composing' | 'recording' | 'paused';
      delay?: number;
    }
  ): Promise<boolean> {
    if (isMessagingPaused()) return false; // pausa geral: nao sinaliza "digitando"
    const baseUrl = this.getServerUrl();
    if (!baseUrl || !instanceToken) return false;
    const cleanNumber = normalizeWhatsAppNumber(payload.number);
    if (!cleanNumber || cleanNumber.length < 8) return false;

    const body: Record<string, any> = {
      number: cleanNumber,
      presence: payload.presence,
    };
    if (typeof payload.delay === 'number' && payload.delay > 0) {
      // Delay em milissegundos conforme doc oficial (máx 5 minutos / 300000ms)
      body.delay = payload.delay <= 300 ? payload.delay * 1000 : Math.min(300000, Math.round(payload.delay));
    }

    try {
      // Rota oficial da UAZAPI: POST /message/presence
      let res = await fetch(`${baseUrl}/message/presence`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'token': instanceToken,
        },
        body: JSON.stringify(body),
      });

      if (!res.ok) {
        // Fallback defensivo para rotas legadas
        res = await fetch(`${baseUrl}/send/presence`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'token': instanceToken,
          },
          body: JSON.stringify(body),
        });
      }

      return res.ok;
    } catch (err) {
      console.warn('[UAZAPI Presence Warning]:', err);
      return false;
    }
  },

  /**
   * Configura webhook na instância
   */
  async setWebhook(instanceToken: string, config: UazapiWebhookConfig): Promise<boolean> {
    const baseUrl = this.getServerUrl();
    if (!baseUrl) return false;

    const res = await fetch(`${baseUrl}/webhook`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'token': instanceToken,
      },
      body: JSON.stringify(config),
    });

    return res.ok;
  },

  /**
   * Configura webhook global no servidor UAZAPI (Requer Admin Token)
   */
  async setGlobalWebhook(_config: UazapiGlobalWebhookConfig): Promise<{ success: boolean; data?: any; error?: string }> {
    return { success: false, error: 'Webhook global exige o token admin, que só existe no servidor.' };
  },

  /**
   * Obtém informações completas de contato e foto do chat na UAZAPI
   */
  async fetchChatContactInfo(instanceToken: string, identifier: string): Promise<{ profilePicUrl: string | null; realPhone?: string; contactName?: string }> {
    const baseUrl = this.getServerUrl();
    if (!baseUrl || !instanceToken) return { profilePicUrl: null };
    const cleanNumber = identifier.replace(/\D/g, '');
    if (!cleanNumber || cleanNumber.length < 8) return { profilePicUrl: null };

    const queryBodies = [
      cleanNumber.length >= 14 || cleanNumber.startsWith('15') ? { wa_chatlid: `${cleanNumber}@lid` } : { wa_chatid: `${cleanNumber}@s.whatsapp.net` },
      { wa_chatid: `${cleanNumber}@s.whatsapp.net` },
      { wa_chatlid: `${cleanNumber}@lid` },
      { phone: cleanNumber },
    ];

    for (const body of queryBodies) {
      try {
        const res = await fetch(`${baseUrl}/chat/find`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'token': instanceToken,
          },
          body: JSON.stringify(body),
        });

        if (res.ok) {
          const data = await res.json();
          const chat = data.chats?.[0];
          if (chat) {
            const pic = chat.image || chat.imagePreview || chat.profilePictureUrl || chat.avatar || null;
            const realPhone = chat.wa_chatid ? chat.wa_chatid.replace(/@.*$/, '').replace(/\D/g, '') : (chat.phone ? chat.phone.replace(/\D/g, '') : undefined);
            const contactName = chat.wa_name || chat.wa_contactName || chat.name || undefined;
            return {
              profilePicUrl: typeof pic === 'string' && pic.startsWith('http') ? pic : null,
              realPhone,
              contactName,
            };
          }
        }
      } catch {
        // Continua
      }
    }

    return { profilePicUrl: null };
  },

  /**
   * Consulta os detalhes completos de um chat/contato (POST /chat/details)
   */
  async fetchChatDetails(instanceToken: string, number: string, preview = false): Promise<{
    name?: string;
    wa_name?: string;
    wa_contactName?: string;
    phone?: string;
    image?: string;
    imagePreview?: string;
    wa_unreadCount?: number;
    raw?: any;
  } | null> {
    const baseUrl = this.getServerUrl();
    if (!baseUrl || !instanceToken) return null;
    const cleanNumber = number.replace(/\D/g, '');
    if (!cleanNumber || cleanNumber.length < 8) return null;

    try {
      const res = await fetch(`${baseUrl}/chat/details`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'token': instanceToken,
        },
        body: JSON.stringify({
          number: cleanNumber,
          preview,
        }),
      });

      if (res.ok) {
        const data = await res.json();
        const rawJid = data.jid || data.id || data.wa_jid || data.wa_id || '';
        let realPhone = '';
        if (data.phone) {
          const p = String(data.phone).replace(/\D/g, '');
          if (p.length >= 10 && p.length <= 13) realPhone = p;
        }
        if (!realPhone && typeof rawJid === 'string' && rawJid.includes('@s.whatsapp.net')) {
          const p = rawJid.replace(/@.*$/, '').replace(/\D/g, '');
          if (p.length >= 10 && p.length <= 13) realPhone = p;
        }

        return {
          name: data.name || data.lead_name || data.lead_fullName || data.wa_name || data.wa_contactName,
          wa_name: data.wa_name,
          wa_contactName: data.wa_contactName,
          phone: realPhone || data.phone || cleanNumber,
          image: data.image || data.profilePicUrl,
          imagePreview: data.imagePreview,
          wa_unreadCount: data.wa_unreadCount,
          raw: data,
        };
      }
    } catch (err) {
      console.warn('Erro em fetchChatDetails:', err);
    }
    return null;
  },

  /**
   * Obtém a foto de perfil atualizada de um contato no WhatsApp
   */
  async fetchProfilePicture(instanceToken: string, phone: string): Promise<string | null> {
    const details = await this.fetchChatDetails(instanceToken, phone);
    if (details?.image) return details.image;
    const info = await this.fetchChatContactInfo(instanceToken, phone);
    return info.profilePicUrl;
  },

  /**
   * Lista conversas recentes ativas na instância do WhatsApp
   */
  async listRecentChats(instanceToken: string, limit = 100): Promise<any[]> {
    if (isMessagingPaused()) return []; // pausa geral: nao puxa conversas
    const baseUrl = this.getServerUrl();
    if (!baseUrl || !instanceToken) return [];

    const queryBodies = [
      { limit, sort: '-updatedAt' },
      { limit },
      {},
    ];

    for (const body of queryBodies) {
      try {
        const res = await fetch(`${baseUrl}/chat/find`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'token': instanceToken,
          },
          body: JSON.stringify(body),
        });

        if (res.ok) {
          const data = await res.json();
          const chats = Array.isArray(data) ? data : (data.chats || data.data || []);
          if (Array.isArray(chats) && chats.length > 0) {
            return chats;
          }
        }
      } catch {
        // Tenta próximo formato
      }
    }
    return [];
  },

  /**
   * Lista TODAS as conversas (paginando por nextOffset), do formato compacto da UAZAPI, mais recentes primeiro.
   * Sem o teto fixo de 100 conversas; respeita 429 com uma nova tentativa e aceita cancelamento.
   */
  async listChatsPaged(instanceToken: string, opts: {
    maxChats?: number;
    signal?: AbortSignal;
    onProgress?: (loaded: number) => void;
  } = {}): Promise<any[]> {
    if (isMessagingPaused()) return []; // pausa geral: nao puxa conversas
    const baseUrl = this.getServerUrl();
    if (!baseUrl || !instanceToken) return [];
    const max = opts.maxChats || 1000;
    const out: any[] = [];
    const seen = new Set<string>();
    let offset = 0;

    while (out.length < max) {
      if (opts.signal?.aborted) break;
      let res: Response | null = null;
      for (let attempt = 0; attempt < 4; attempt++) {
        res = await fetch(`${baseUrl}/chat/find`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', token: instanceToken },
          body: JSON.stringify({ compact: true, sort: '-wa_lastMsgTimestamp', limit: 200, offset }),
          signal: opts.signal,
        });
        if (res.status !== 429) break;
        // Rate limit: respeita Retry-After (segundos) ou espera crescente (1,2 s, 2,4 s, 4,8 s)
        const retryAfter = Number(res.headers.get('retry-after'));
        const waitMs = Number.isFinite(retryAfter) && retryAfter > 0 ? Math.min(retryAfter * 1000, 30_000) : 1200 * 2 ** attempt;
        await new Promise(r => setTimeout(r, waitMs));
      }
      if (!res || !res.ok) {
        // Primeira página falhou: cai no formato antigo (até 100) em vez de falhar a sincronização
        if (offset === 0) return this.listRecentChats(instanceToken, Math.min(max, 100));
        break;
      }
      const data: any = await res.json();
      const chats: any[] = Array.isArray(data) ? data : (data.chats || data.data || []);
      for (const c of chats) {
        const id = c.wa_chatid || c.id || c.jid;
        if (id && seen.has(id)) continue; // a lista pode deslocar durante a paginação
        if (id) seen.add(id);
        out.push(c);
      }
      opts.onProgress?.(out.length);
      const p = data.pagination;
      if (chats.length === 0 || !p?.hasMore || p?.nextOffset == null) break;
      offset = p.nextOffset;
    }
    return out.slice(0, max);
  },

  /**
   * Busca histórico de mensagens de uma conversa específica.
   * A UAZAPI retorna mensagens do mais recente para o mais antigo (offset-based).
   * Paginamos com pagination.nextOffset até cobrir o `limit` solicitado e
   * reordenamos cronologicamente antes de retornar.
   */
  async fetchChatMessages(instanceToken: string, phoneOrChatId: string, limit = 50, chatJid?: string): Promise<any[]> {
    if (isMessagingPaused()) return []; // pausa geral: nao puxa mensagens
    const baseUrl = this.getServerUrl();
    if (!baseUrl || !instanceToken) return [];
    const cleanPhone = phoneOrChatId.replace(/\D/g, '');
    if (!cleanPhone || cleanPhone.length < 8) return [];

    const possibleChatIds = [
      // Endereço real da conversa primeiro (há conversas guardadas só pelo @lid)
      ...(chatJid && chatJid.includes('@') ? [chatJid] : []),
      cleanPhone.length >= 14 || cleanPhone.startsWith('15') ? `${cleanPhone}@lid` : `${cleanPhone}@s.whatsapp.net`,
      `${cleanPhone}@s.whatsapp.net`,
      cleanPhone,
    ];

    for (const chatId of possibleChatIds) {
      try {
        // /message/find (UAZAPI v2): retorna mais recentes primeiro com paginação por offset
        const allMessages: any[] = [];
        let offset = 0;
        const pageSize = Math.min(limit, 200); // Busca em páginas de até 200
        let hasMore = true;

        while (hasMore && allMessages.length < limit) {
          let res: Response;
          for (let attempt = 0; ; attempt++) {
            res = await fetch(`${baseUrl}/message/find`, {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                'token': instanceToken,
              },
              body: JSON.stringify({
                chatid: chatId,
                limit: pageSize,
                offset,
              }),
            });
            // Limite de chamadas: espera e repete, senão a conversa sumia do resultado sem aviso
            if (res.status !== 429 || attempt >= 3) break;
            await new Promise(r => setTimeout(r, 1200 * 2 ** attempt));
          }

          if (!res.ok) break;

          const data = await res.json();
          const messages: any[] = Array.isArray(data) ? data : (data.messages || data.data || []);
          if (!Array.isArray(messages) || messages.length === 0) break;

          allMessages.push(...messages);

          // Usa pagination.nextOffset quando disponível para evitar saltos
          const pagination = data.pagination;
          if (pagination?.hasMore && pagination?.nextOffset != null) {
            offset = pagination.nextOffset;
            hasMore = true;
          } else {
            hasMore = false;
          }
        }

        if (allMessages.length > 0) {
          // Reordena cronologicamente (mais antigo primeiro) para exibição correta na tela
          allMessages.sort((a, b) => {
            const tsA = typeof a.messageTimestamp === 'number'
              ? (a.messageTimestamp > 1e11 ? a.messageTimestamp : a.messageTimestamp * 1000)
              : new Date(a.timestamp || a.createdAt || 0).getTime();
            const tsB = typeof b.messageTimestamp === 'number'
              ? (b.messageTimestamp > 1e11 ? b.messageTimestamp : b.messageTimestamp * 1000)
              : new Date(b.timestamp || b.createdAt || 0).getTime();
            return tsA - tsB;
          });
          return allMessages.slice(-limit); // Retorna as `limit` mais recentes em ordem cronológica
        }
      } catch {
        // Tenta fallback
      }

      try {
        const resOld = await fetch(`${baseUrl}/chat/findMessages`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'token': instanceToken,
          },
          body: JSON.stringify({
            chatid: chatId,
            chatId: chatId,
            remoteJid: chatId.includes('@') ? chatId : `${chatId}@s.whatsapp.net`,
            phone: cleanPhone,
            limit,
            order: 'asc',
          }),
        });

        if (resOld.ok) {
          const dataOld = await resOld.json();
          const messagesOld = Array.isArray(dataOld) ? dataOld : (dataOld.messages || dataOld.data || []);
          if (Array.isArray(messagesOld) && messagesOld.length > 0) {
            return messagesOld;
          }
        }
      } catch {}
    }
    return [];
  },

  /**
   * Recupera mensagens recebidas e enviadas dentro de um intervalo de tempo (Gap Recovery)
   * Útil para sincronizar mensagens perdidas durante período de desconexão ou queda de internet.
   */
  async recoverMessagesInInterval(instanceToken: string, options: {
    startTimestamp: number;
    endTimestamp?: number;
    limitPerChat?: number;
    /** Quando > 100, pagina a lista de conversas (/chat/find compacto) em vez do teto antigo de 100 */
    maxChats?: number;
    /** Restringe a recuperação a estas conversas (não lista o chip): usado para reler UMA conversa após pedir histórico ao celular */
    onlyChats?: Array<{ wa_chatid: string; phone: string; wa_name?: string; image?: string }>;
    /** Toda conversa individual do período, mesmo sem nenhuma mensagem no provedor. Sem telefone real: phone vazio. */
    onChat?: (chat: { phone: string; name: string; avatarUrl?: string; jid: string }) => void;
    signal?: AbortSignal;
    /** Progresso real: fase 'chats' (listando) e 'messages' (conversa a conversa) */
    onProgress?: (p: { phase: 'chats' | 'messages'; done: number; total: number; name?: string }) => void;
  }): Promise<Array<{
    instanceToken: string;
    senderPhone: string;
    senderName: string;
    profilePicUrl?: string;
    text: string;
    mediaType?: 'text' | 'image' | 'video' | 'audio' | 'document';
    mediaUrl?: string;
    timestamp: string;
    fromMe?: boolean;
    rawPayload: any;
  }>> {
    await ensureMessagingEnabled(); // pausa geral: sincronizacao de historico bloqueada
    const { startTimestamp, endTimestamp = Date.now(), limitPerChat = 50, signal, onProgress } = options;
    const chats = options.onlyChats
      ? options.onlyChats
      : (options.maxChats && options.maxChats > 100)
      ? await this.listChatsPaged(instanceToken, {
          maxChats: options.maxChats,
          signal,
          onProgress: (n) => onProgress?.({ phase: 'chats', done: n, total: n }),
        })
      : await this.listRecentChats(instanceToken, 100);
    if (!chats || chats.length === 0) return [];

    const recoveredMessages: Array<any> = [];
    const seenMsgIds = new Set<string>();
    let chatIndex = 0;

    for (const chat of chats) {
      if (signal?.aborted) break;
      chatIndex += 1;
      const rawJid = chat.wa_chatid || chat.id || chat.jid || '';

      // Conversa cuja última mensagem é anterior ao período não tem nada a recuperar: não gasta chamadas
      const chatLastRaw = Number(chat.wa_lastMsgTimestamp || chat.wa_lastMessageTimestamp || 0);
      if (chatLastRaw > 0) {
        const chatLastMs = chatLastRaw > 1e11 ? chatLastRaw : chatLastRaw * 1000;
        if (chatLastMs < startTimestamp) { onProgress?.({ phase: 'messages', done: chatIndex, total: chats.length }); continue; }
      }
      onProgress?.({ phase: 'messages', done: chatIndex, total: chats.length, name: chat.wa_name || chat.name || chat.wa_contactName });

      if (rawJid.includes('@g.us') || rawJid.includes('@newsletter') || rawJid.includes('@broadcast') || rawJid === 'status@broadcast') {
        continue;
      }

      const phone = chat.phone ? chat.phone.replace(/\D/g, '') : (rawJid ? rawJid.replace(/:\d+.*$/, '').replace(/:\d+@/, '@').replace(/@.*$/, '').replace(/\D/g, '') : '');
      if (!phone || phone.length < 8) continue;

      const chatName = chat.wa_name || chat.name || chat.wa_contactName || '';
      const chatImage = chat.image || chat.imagePreview || chat.profilePictureUrl || undefined;

      const hiddenPhone = !chat.phone && (rawJid.includes('@lid') || phone.length >= 14);
      options.onChat?.({ phone: hiddenPhone ? '' : phone, name: chatName, avatarUrl: chatImage, jid: rawJid });

      // 1. Tenta buscar mensagens detalhadas do chat via findMessages
      const messages = await this.fetchChatMessages(instanceToken, phone, limitPerChat, rawJid);

      if (messages.length > 0) {
        for (const msg of messages) {
          // Mesma regra do webhook e do SSE: envio feito pelo sistema (equipe ou agente de IA) já foi registrado
          // por quem enviou. Recuperar aqui duplicava a mensagem como se fosse do celular.
          if ((msg as any).wasSentByApi === true) continue;
          const msgId = msg.id || msg.key?.id;
          if (msgId && seenMsgIds.has(msgId)) continue;
          if (msgId) seenMsgIds.add(msgId);

          let msgTime = 0;
          if (typeof msg.messageTimestamp === 'number') {
            msgTime = msg.messageTimestamp > 1e11 ? msg.messageTimestamp : msg.messageTimestamp * 1000;
          } else if (msg.timestamp) {
            msgTime = new Date(msg.timestamp).getTime();
          } else if (msg.createdAt) {
            msgTime = new Date(msg.createdAt).getTime();
          }

          // Filtra pelo intervalo de tempo especificado
          if (msgTime > 0 && (msgTime < startTimestamp || msgTime > endTimestamp)) {
            continue;
          }

          const isFromMe = msg.fromMe === true || msg.fromMe === 'true' || msg.fromMe === 1 ||
            msg.key?.fromMe === true || msg.key?.fromMe === 'true' || msg.key?.fromMe === 1 ||
            msg.sender === 'me' || msg.sender === 'user' || msg.source === 'fromMe' ||
            msg.direction === 'outgoing' || msg.direction === 'outbound';
          let text = '';
          if (typeof msg.message === 'string') text = msg.message;
          else if (typeof msg.text === 'string') text = msg.text;
          else if (msg.message?.conversation) text = msg.message.conversation;
          else if (msg.message?.extendedTextMessage?.text) text = msg.message.extendedTextMessage.text;
          else if (msg.message?.imageMessage?.caption) text = msg.message.imageMessage.caption;
          else if (msg.message?.videoMessage?.caption) text = msg.message.videoMessage.caption;
          else if (msg.message?.documentMessage?.caption) text = msg.message.documentMessage.caption;
          else if (msg.caption) text = msg.caption;

          // Detecção precisa de tipo de mídia
          let detectedMediaType: 'text' | 'image' | 'video' | 'audio' | 'document' = 'text';
          const msgType = String(msg.messageType || msg.type || '').toLowerCase();
          const hasImage = Boolean(msg.message?.imageMessage || msgType.includes('image'));
          const hasVideo = Boolean(msg.message?.videoMessage || msgType.includes('video') || msgType.includes('ptv'));
          const hasAudio = Boolean(msg.message?.audioMessage || msg.message?.voiceMessage || msgType.includes('audio') || msgType.includes('ptt') || msgType.includes('voice'));
          const hasDocument = Boolean(msg.message?.documentMessage || msgType.includes('document'));

          if (hasImage) detectedMediaType = 'image';
          else if (hasVideo) detectedMediaType = 'video';
          else if (hasAudio) detectedMediaType = 'audio';
          else if (hasDocument) detectedMediaType = 'document';

          // Extração completa de URL de mídia da UAZAPI
          const mediaUrl = msg.mediaUrl || msg.fileURL || msg.url || msg.file || 
            msg.data?.mediaUrl || msg.data?.fileURL || msg.data?.url ||
            msg.message?.imageMessage?.url || msg.message?.videoMessage?.url || 
            msg.message?.audioMessage?.url || msg.message?.documentMessage?.url || undefined;

          // Texto amigável de fallback para mídias sem legenda
          if (!text) {
            if (hasAudio) text = WA_LABEL.audio;
            else if (hasImage) text = WA_LABEL.image;
            else if (hasVideo) text = WA_LABEL.video;
            else if (hasDocument) text = msg.fileName ? documentLabel(msg.fileName) : WA_LABEL.document;
          }

          if (!text && !mediaUrl) continue;

          // Ids da UAZAPI v2: `id` = owner:messageid (completo) e `messageid` = curto. Sem isso a mídia não pode ser baixada depois.
          const fullWaId = typeof msg.id === 'string' ? msg.id : undefined;
          const shortWaId = msg.messageid || msg.messageId || (fullWaId && fullWaId.includes(':') ? fullWaId.split(':').pop() : fullWaId) || msg.key?.id;

          const isForwarded = Boolean(
            msg.isForwarded === true || msg.isForwarded === 'true' ||
            msg.contextInfo?.isForwarded === true || msg.contextInfo?.isForwarded === 'true' ||
            msg.content?.contextInfo?.isForwarded === true || msg.content?.contextInfo?.isForwarded === 'true' ||
            msg.message?.extendedTextMessage?.contextInfo?.isForwarded === true ||
            msg.message?.imageMessage?.contextInfo?.isForwarded === true ||
            msg.message?.videoMessage?.contextInfo?.isForwarded === true ||
            msg.message?.documentMessage?.contextInfo?.isForwarded === true
          );

          recoveredMessages.push({
            instanceToken,
            senderPhone: phone,
            senderName: isFromMe ? 'WhatsApp App / Web' : (chatName || 'Cliente (WhatsApp)'),
            profilePicUrl: chatImage,
            text: text || '[Mensagem]',
            mediaType: detectedMediaType,
            mediaUrl,
            timestamp: new Date(msgTime || Date.now()).toISOString(),
            fromMe: isFromMe,
            isForwarded,
            messageId: shortWaId,
            waId: fullWaId,
            rawPayload: msg,
          } as any);
        }
      } else if (chat.wa_lastMessage && chat.wa_lastMessageTimestamp) {
        // Fallback: Usa o lastMessage do chat se caiu no intervalo
        let lastTime = 0;
        if (typeof chat.wa_lastMessageTimestamp === 'number') {
          lastTime = chat.wa_lastMessageTimestamp > 1e11 ? chat.wa_lastMessageTimestamp : chat.wa_lastMessageTimestamp * 1000;
        } else {
          lastTime = new Date(chat.wa_lastMessageTimestamp).getTime();
        }

        if (lastTime >= startTimestamp && lastTime <= endTimestamp) {
          const isFromMe = chat.wa_lastMessageFromMe === true;
          recoveredMessages.push({
            instanceToken,
            senderPhone: phone,
            senderName: isFromMe ? 'WhatsApp App / Web' : (chatName || 'Cliente (WhatsApp)'),
            profilePicUrl: chatImage,
            text: typeof chat.wa_lastMessage === 'string' ? chat.wa_lastMessage : '[Mensagem]',
            timestamp: new Date(lastTime).toISOString(),
            fromMe: isFromMe,
            rawPayload: chat,
          });
        }
      }
    }

    // Ordena todas as mensagens recuperadas por timestamp ascendente
    recoveredMessages.sort((a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime());
    return recoveredMessages;
  },

  /**
   * Configura o Webhook da Instância WhatsApp na UAZAPI
   * Endpoint: POST /webhook
   * Header: token: $INSTANCE_TOKEN
   */
  async configureWebhook(
    instanceToken: string,
    options: {
      url: string;
      enabled?: boolean;
      events?: string[];
      excludeMessages?: string[];
      addUrlEvents?: boolean;
      addUrlTypesMessages?: boolean;
    }
  ): Promise<{ success: boolean; data?: any; error?: string }> {
    const baseUrl = this.getServerUrl();
    if (!baseUrl || !instanceToken) {
      return { success: false, error: 'Server URL ou Instance Token não configurados.' };
    }

    try {
      const payload = {
        enabled: options.enabled ?? true,
        url: options.url,
        events: options.events || ['messages', 'messages_update', 'connection'],
        excludeMessages: options.excludeMessages || ['wasSentByApi'],
        addUrlEvents: options.addUrlEvents ?? false,
        addUrlTypesMessages: options.addUrlTypesMessages ?? false,
      };

      const res = await fetch(`${baseUrl}/webhook`, {
        method: 'POST',
        headers: {
          token: instanceToken,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(payload),
      });

      if (!res.ok) {
        const errText = await res.text();
        return { success: false, error: `Erro HTTP ${res.status}: ${errText}` };
      }

      const data = await res.json().catch(() => ({}));
      return { success: true, data };
    } catch (err: any) {
      return { success: false, error: err.message || 'Falha ao configurar webhook na UAZAPI.' };
    }
  },

  /**
   * Consulta a configuração atual do Webhook da Instância
   * Endpoint: GET /webhook
   * Header: token: $INSTANCE_TOKEN
   */
  async getWebhook(instanceToken: string): Promise<{ success: boolean; data?: any; error?: string }> {
    const baseUrl = this.getServerUrl();
    if (!baseUrl || !instanceToken) {
      return { success: false, error: 'Server URL ou Instance Token não configurados.' };
    }

    try {
      const res = await fetch(`${baseUrl}/webhook`, {
        method: 'GET',
        headers: {
          token: instanceToken,
        },
      });

      if (!res.ok) {
        const errText = await res.text();
        return { success: false, error: `Erro HTTP ${res.status}: ${errText}` };
      }

      const data = await res.json();
      return { success: true, data };
    } catch (err: any) {
      return { success: false, error: err.message || 'Falha ao consultar webhook da UAZAPI.' };
    }
  },

  /**
   * Remove ou desativa o Webhook da Instância
   * Endpoint: DELETE /webhook ou POST /webhook com enabled: false
   */
  async deleteWebhook(instanceToken: string): Promise<{ success: boolean; error?: string }> {
    const baseUrl = this.getServerUrl();
    if (!baseUrl || !instanceToken) {
      return { success: false, error: 'Server URL ou Instance Token não configurados.' };
    }

    try {
      // Rota oficial (doc UAZAPI): POST /webhook com enabled: false
      const off = await this.configureWebhook(instanceToken, { url: '', enabled: false });
      if (off.success) return off;

      // Reserva: DELETE /webhook (servidores mais velhos)
      const res = await fetch(`${baseUrl}/webhook`, {
        method: 'DELETE',
        headers: { token: instanceToken },
      });
      return res.ok ? { success: true } : off;
    } catch (err: any) {
      return { success: false, error: err.message || 'Falha ao remover webhook.' };
    }
  },

  /**
   * Configura o Webhook Global da UAZAPI (para todas as instâncias de uma só vez)
   * Endpoint: POST /globalwebhook
   * Header: admintoken: $ADMIN_TOKEN
   */
  async configureGlobalWebhook(_options: {
    url: string;
    enabled?: boolean;
    events?: string[];
    excludeMessages?: string[];
  }): Promise<{ success: boolean; data?: any; error?: string }> {
    return { success: false, error: 'Webhook global exige o token admin, que só existe no servidor.' };
  },

  /**
   * Consulta o Webhook Global da UAZAPI
   * Endpoint: GET /globalwebhook
   * Header: admintoken: $ADMIN_TOKEN
   */
  async getGlobalWebhook(): Promise<{ success: boolean; data?: any; error?: string }> {
    return { success: false, error: 'Webhook global exige o token admin, que só existe no servidor.' };
  },

  /**
   * Obtém a URL de foto de perfil de um contato do WhatsApp via UAZAPI.
   * Endpoint oficial: POST /chat/details (reserva: GET /chat/profilePicture?phone={phone})
   * Header: token: $INSTANCE_TOKEN
   * Retorna a URL da foto ou null se o contato não tiver foto ou for privado.
   */
  async getProfilePicture(instanceToken: string, phone: string): Promise<string | null> {
    const baseUrl = this.getServerUrl();
    if (!baseUrl || !instanceToken || !phone) return null;
    const cleanPhone = phone.replace(/\D/g, '');
    if (!cleanPhone) return null;

    try {
      // Rota oficial (doc UAZAPI): /chat/details traz a foto; /chat/profilePicture fica como reserva
      const details = await this.fetchChatDetails(instanceToken, cleanPhone).catch(() => null);
      if (details?.image) return details.image;
      const res = await fetch(`${baseUrl}/chat/profilePicture?phone=${encodeURIComponent(cleanPhone)}`, {
        method: 'GET',
        headers: { token: instanceToken },
      });
      if (!res.ok) return null;
      const data = await res.json().catch(() => null);
      // UAZAPI retorna { profilePictureUrl: "https://..." } ou { url: "..." }
      const url: string | null =
        data?.profilePictureUrl || data?.url || data?.image || data?.imagePreview || null;
      return url || null;
    } catch {
      return null;
    }
  },
};

