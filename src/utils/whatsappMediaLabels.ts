/**
 * Rótulos de mídia do WhatsApp (texto gravado quando a mensagem não tem legenda).
 *
 * Regra do F5: sem emoji na interface. Antes os rótulos eram "📷 Foto", "🎵 Mensagem de voz" etc. e a tela
 * dependia deles para decidir como exibir a mensagem. Agora os rótulos são só texto, e os detectores abaixo
 * reconhecem OS DOIS formatos (mensagens antigas já gravadas continuam exibidas corretamente).
 *
 * api/whatsapp-webhook.ts usa os mesmos textos (cópia, porque roda no servidor).
 */

export const WA_LABEL = {
  image: 'Foto',
  video: 'Vídeo',
  videoNote: 'Vídeo rápido',
  gif: 'GIF',
  audio: 'Mensagem de voz',
  document: 'Documento',
  sticker: 'Figurinha',
  contact: 'Contato',
  file: 'Arquivo de mídia',
} as const;

export type WaLabelKind = 'image' | 'video' | 'audio' | 'document' | 'sticker' | 'contact';

/** "Documento: nome.pdf" (sem emoji) */
export const documentLabel = (fileName?: string) => (fileName ? `${WA_LABEL.document}: ${fileName}` : WA_LABEL.document);

const LEGACY_PREFIX = /^(?:📷|🎥|🎬|🎵|📄|✨|👤|📎)️?\s*/u;

/** Remove o emoji de rótulo antigo do começo do texto ("📷 Foto" → "Foto"). Emojis digitados pelo cliente ficam. */
export const stripLabelEmoji = (text?: string | null): string => String(text ?? '').replace(LEGACY_PREFIX, '');

/** Tipo indicado por um rótulo de mídia (antigo ou novo); null se o texto não é rótulo. */
export function labelKind(text?: string | null): WaLabelKind | null {
  const raw = String(text ?? '').trim();
  if (!raw) return null;
  if (raw.startsWith('🎵')) return 'audio';
  if (raw.startsWith('📷')) return 'image';
  if (raw.startsWith('🎥') || raw.startsWith('🎬')) return 'video';
  if (raw.startsWith('📄')) return 'document';
  if (raw.startsWith('✨ Figurinh')) return 'sticker';
  if (raw.startsWith('👤 Contato')) return 'contact';
  const t = raw.toLowerCase();
  if (/^mensagem de voz\b/.test(t) || /^áudio(:|$)/.test(t)) return 'audio';
  if (t === 'foto') return 'image';
  if (t === 'vídeo' || t === 'video' || t === 'gif' || t === 'vídeo rápido') return 'video';
  if (t === 'documento' || t.startsWith('documento:')) return 'document';
  if (t === 'figurinha') return 'sticker';
  if (t.startsWith('contato:')) return 'contact';
  return null;
}

/** Texto de áudio (rótulo antigo com 🎵 ou "Mensagem de voz"). */
export const isAudioLabel = (text?: string | null): boolean => {
  const t = String(text ?? '');
  return t.includes('🎵') || labelKind(t) === 'audio';
};

/** Texto de figurinha (antigo "✨ Figurinha" ou novo "Figurinha"). */
export const isStickerLabel = (text?: string | null): boolean => labelKind(text) === 'sticker';

/** O texto é só o rótulo padrão (sem legenda de verdade): a tela não repete "Foto" embaixo da foto. */
export const isDefaultMediaCaption = (text?: string | null): boolean => {
  const t = stripLabelEmoji(text).trim().toLowerCase();
  return t === 'foto' || t === 'vídeo' || t === 'video' || t === 'gif' || t === 'vídeo rápido' || t === 'figurinha' || t === 'documento' || t === 'arquivo de mídia';
};
