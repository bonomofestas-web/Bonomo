import type { SupabaseClient } from '@supabase/supabase-js';
import { validateWebhookUrl } from './agent-webhook.js';
import { MEDIA_BUCKET, mediaPublicBase, mediaKeyFromUrl, signedMediaUpload, storageConfigured } from './storage.js';

/**
 * Agentes de IA: o F5 é o intermediário da mídia que o agente envia. O agente manda o arquivo (link ou base64),
 * o F5 guarda no MESMO padrão das mídias do chat (whatsapp/{número}/{AAAA-MM}/...), anexa na conversa e dispara.
 * Destino: Supabase Storage (bucket media), como no webhook.
 * Sem dependência de mcp-scope.ts (evita import circular): erros saem como MediaError e lá viram AgentError.
 */

export class MediaError extends Error {}

const FALLBACK_BUCKET = 'media-fallback';
const MAX_FETCH_BYTES = 25 * 1024 * 1024;
const MAX_BASE64_BYTES = 3 * 1024 * 1024;

const MIME_EXT: Record<string, string> = {
  'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif',
  'video/mp4': 'mp4', 'video/quicktime': 'mov', 'video/webm': 'webm',
  'audio/ogg': 'ogg', 'audio/mpeg': 'mp3', 'audio/mp4': 'm4a', 'audio/wav': 'wav', 'audio/webm': 'webm',
  'application/pdf': 'pdf', 'text/plain': 'txt', 'text/csv': 'csv',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'docx',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': 'xlsx',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation': 'pptx',
};
const EXT_MIME: Record<string, string> = { ...Object.fromEntries(Object.entries(MIME_EXT).map(([m, e]) => [e, m])), jpeg: 'image/jpeg' };

/** Pasta padrão das mídias do chat: whatsapp/{source}/{AAAA-MM}. */
const folderOf = (sourceId: string) => `whatsapp/${String(sourceId || 'default').replace(/[^A-Za-z0-9_-]/g, '_')}/${new Date().toISOString().slice(0, 7)}`;

/** Nome seguro (sem caminho): letras, números, ponto, hífen e sublinhado. */
export function safeName(raw: string, mime: string): string {
  const base = String(raw || '').split(/[\\/]/).pop() || '';
  let name = base.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-Za-z0-9._-]+/g, '_').replace(/^[._]+/, '').slice(0, 100);
  const ext = MIME_EXT[mime];
  if (!name) name = `arquivo.${ext || 'bin'}`;
  else if (!/\.[A-Za-z0-9]{1,5}$/.test(name) && ext) name = `${name}.${ext}`;
  return name;
}

export function mimeOf(contentType: unknown, fileName: string): string {
  const ct = String(contentType || '').split(';')[0].trim().toLowerCase();
  if (/^[a-z]+\/[a-z0-9.+-]+$/.test(ct) && ct !== 'application/octet-stream') return ct;
  return EXT_MIME[(fileName.split('.').pop() || '').toLowerCase()] || 'application/octet-stream';
}

/** Link já é do nosso armazenamento (Supabase Storage, ou link antigo do R2/reserva)? Então não precisa guardar de novo. */
export function isOurStorageUrl(url: string): boolean {
  const sb = (process.env.VITE_SUPABASE_URL || '').replace(/\/$/, '');
  return url.startsWith(`${mediaPublicBase()}/whatsapp/`) || (!!sb && url.startsWith(`${sb}/storage/v1/object/public/${FALLBACK_BUCKET}/whatsapp/`));
}

/** Chave do arquivo no bucket media (null se for da reserva antiga). */
export const ourStorageKey = (url: string): string | null => (url.startsWith(`${mediaPublicBase()}/`) ? mediaKeyFromUrl(url) : null);

/** Baixa um link https público com teto de tamanho (sem seguir redirecionamento). */
export async function download(url: string): Promise<{ buf: Buffer; mime: string }> {
  const err = await validateWebhookUrl(url);
  if (err) throw new MediaError(`Link não permitido: ${err}`);
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), 25_000);
  try {
    const res = await fetch(url, { redirect: 'error', signal: abort.signal });
    if (!res.ok || !res.body) throw new MediaError(`Não consegui baixar o arquivo (HTTP ${res.status}).`);
    const declared = Number(res.headers.get('content-length'));
    if (Number.isFinite(declared) && declared > MAX_FETCH_BYTES) throw new MediaError('Arquivo acima de 25 MB: use get_media_upload_link.');
    const chunks: Buffer[] = [];
    let total = 0;
    const reader = res.body.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > MAX_FETCH_BYTES) { abort.abort(); throw new MediaError('Arquivo acima de 25 MB: use get_media_upload_link.'); }
      chunks.push(Buffer.from(value));
    }
    return { buf: Buffer.concat(chunks), mime: String(res.headers.get('content-type') || '') };
  } catch (e: any) {
    if (e instanceof MediaError) throw e;
    throw new MediaError(e?.name === 'AbortError' ? 'Tempo esgotado ao baixar o arquivo.' : 'Não consegui baixar o arquivo (link inválido ou redirecionado).');
  } finally {
    clearTimeout(timer);
  }
}

export type StoredMedia = { url: string; r2Key: string | null; mimetype: string; fileName: string; sizeBytes: number };

/** Guarda a mídia do agente (link externo ou base64) na pasta padrão do número que vai enviar. */
export async function storeAgentMedia(dbc: SupabaseClient, sourceId: string, p: { url?: string; base64?: string; fileName?: string; contentType?: string }): Promise<StoredMedia> {
  if (p.url && p.base64) throw new MediaError('Mande url OU base64, não os dois.');
  let buf: Buffer;
  let mime: string;
  let name = String(p.fileName || '');
  if (p.url) {
    const url = String(p.url).trim();
    if (!/^https:\/\//i.test(url) || url.length > 2000) throw new MediaError('url deve ser um link https público do arquivo.');
    const got = await download(url);
    buf = got.buf;
    if (!name) { try { name = decodeURIComponent(new URL(url).pathname.split('/').pop() || ''); } catch { name = ''; } }
    mime = mimeOf(p.contentType || got.mime, name);
  } else if (p.base64) {
    const raw = String(p.base64).replace(/^data:[^;]+;base64,/, '').replace(/\s+/g, '');
    if (!/^[A-Za-z0-9+/]+={0,2}$/.test(raw)) throw new MediaError('base64 inválido.');
    buf = Buffer.from(raw, 'base64');
    if (buf.length > MAX_BASE64_BYTES) throw new MediaError('Arquivo acima de 3 MB em base64: mande por url ou use get_media_upload_link.');
    mime = mimeOf(p.contentType, name);
  } else {
    throw new MediaError('Mande o arquivo em url (link https) ou base64.');
  }
  if (buf.length === 0) throw new MediaError('Arquivo vazio.');

  const fileName = safeName(name, mime);
  const key = `${folderOf(sourceId)}/agent_${Date.now()}_${fileName}`;
  const { error } = await dbc.storage.from(MEDIA_BUCKET).upload(key, buf, { contentType: mime, cacheControl: '31536000', upsert: false });
  if (error) throw new MediaError('Não consegui guardar o arquivo agora. Tente de novo em instantes.');
  return { url: dbc.storage.from(MEDIA_BUCKET).getPublicUrl(key).data.publicUrl, r2Key: key, mimetype: mime, fileName, sizeBytes: buf.length };
}

/** Arquivo grande: link de envio (PUT, 2 h) direto para o Storage, na mesma pasta padrão. */
export async function mediaUploadLink(sourceId: string, p: { fileName?: string; contentType?: string }) {
  if (!storageConfigured()) throw new MediaError('Armazenamento indisponível no momento.');
  const mime = mimeOf(p.contentType, String(p.fileName || ''));
  if (mime === 'application/octet-stream') throw new MediaError('Informe content_type (ex.: application/pdf) ou um file_name com extensão.');
  const key = `${folderOf(sourceId)}/agent_${Date.now()}_${safeName(String(p.fileName || ''), mime)}`;
  const { uploadUrl, publicUrl } = await signedMediaUpload(key);
  return { upload_url: uploadUrl, method: 'PUT', headers: { 'Content-Type': mime }, expires_in_seconds: 7200, url: publicUrl };
}
