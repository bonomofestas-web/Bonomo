// Agentes de IA: mídia das mensagens entregue por LINK (o agente baixa o arquivo, se precisar).
// Ordem do link: R2/Supabase permanente → link temporário já decifrado da UAZAPI → link do texto se não for o
// arquivo criptografado do WhatsApp (mmg.whatsapp.net / .enc, inútil fora do aparelho).

export type AgentMedia = {
  type: string;
  url: string | null;
  available: boolean;
  mimetype: string | null;
  file_name: string | null;
  caption: string | null;
  transcription: string | null;
};

const MEDIA_PREFIX = /^\[media:([^|\]]*)\|?([^\]]*)\]\s*/;
const isEncrypted = (u: string) => /(^|\.)whatsapp\.net\//i.test(u) || /\.enc(\?|$)/i.test(u);

/** Texto sem o prefixo técnico de mídia (para o agente ler a legenda). */
export function cleanMessageText(text: unknown): string {
  return String(text || '').replace(MEDIA_PREFIX, '').replace(/^\[failed:[^\]]*\]\s*/, '').slice(0, 4000);
}

/** Mídia da mensagem (ou null se for só texto). */
export function mediaOf(text: unknown, messageType: string | null | undefined, metadata: any): AgentMedia | null {
  const raw = String(text || '');
  const m = raw.match(MEDIA_PREFIX);
  const meta = metadata && typeof metadata === 'object' ? metadata : {};
  const type = (m?.[2] || messageType || '').trim();
  if (!m && !meta.permanentR2Url && !meta.tempMediaUrl) return null;
  if (!type || type === 'text') return null;
  const candidates = [meta.permanentR2Url, meta.tempMediaUrl, m?.[1]].filter((u): u is string => typeof u === 'string' && /^https:\/\//i.test(u));
  const url = candidates.find(u => !isEncrypted(u)) || null;
  const caption = cleanMessageText(raw).trim();
  return {
    type,
    url,
    available: !!url,
    mimetype: (meta.mediaMime as string) || null,
    file_name: (meta.fileName as string) || (meta.mediaFileName as string) || null,
    caption: caption || null,
    transcription: (meta.transcription as string) || null,
  };
}
