/**
 * Armazenamento de arquivos: Supabase Storage (bucket publico "media"). Substitui o Cloudflare R2 (descontinuado em 08/12/2026).
 * As chaves continuam as mesmas do R2 (ex.: whatsapp/<source>/<mes>/<arquivo>), so muda o endereco publico.
 */
import { createClient, type SupabaseClient } from '@supabase/supabase-js';

export const MEDIA_BUCKET = 'media';
const SUPABASE_URL = (process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL || '').replace(/\/$/, '');
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || '';

let client: SupabaseClient | null = null;
export function storageClient(): SupabaseClient | null {
  if (!SUPABASE_URL || !SERVICE_KEY) return null;
  if (!client) client = createClient(SUPABASE_URL, SERVICE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
  return client;
}

export const storageConfigured = () => Boolean(SUPABASE_URL && SERVICE_KEY);

/** Prefixo publico: https://<ref>.supabase.co/storage/v1/object/public/media */
export const mediaPublicBase = () => `${SUPABASE_URL}/storage/v1/object/public/${MEDIA_BUCKET}`;
export const mediaPublicUrl = (key: string) => `${mediaPublicBase()}/${key}`;

/** Grava um arquivo e devolve a URL publica. */
export async function putMedia(key: string, body: Buffer | Uint8Array | ArrayBuffer, contentType: string): Promise<string> {
  const sb = storageClient();
  if (!sb) throw new Error('Supabase Storage nao configurado (VITE_SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY).');
  const { error } = await sb.storage.from(MEDIA_BUCKET).upload(key, body, { contentType: contentType || 'application/octet-stream', cacheControl: '31536000', upsert: true });
  if (error) throw new Error(error.message);
  return mediaPublicUrl(key);
}

/** URL assinada para o navegador enviar o arquivo direto (PUT, valida por 2 h). */
export async function signedMediaUpload(key: string): Promise<{ uploadUrl: string; publicUrl: string }> {
  const sb = storageClient();
  if (!sb) throw new Error('Supabase Storage nao configurado (VITE_SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY).');
  const { data, error } = await sb.storage.from(MEDIA_BUCKET).createSignedUploadUrl(key, { upsert: true });
  if (error || !data) throw new Error(error?.message || 'Falha ao gerar URL de upload.');
  return { uploadUrl: data.signedUrl, publicUrl: mediaPublicUrl(key) };
}

export async function removeMedia(keys: string[]): Promise<void> {
  const sb = storageClient();
  if (!sb || !keys.length) return;
  const { error } = await sb.storage.from(MEDIA_BUCKET).remove(keys);
  if (error) throw new Error(error.message);
}

/** Chave a partir de uma URL publica (nova do Storage ou antiga do R2). */
export function mediaKeyFromUrl(url: string): string | null {
  const s = String(url || '');
  const marker = `/storage/v1/object/public/${MEDIA_BUCKET}/`;
  const i = s.indexOf(marker);
  if (i >= 0) return decodeURIComponent(s.slice(i + marker.length).split('?')[0]);
  const r2 = s.match(/^https?:\/\/[^/]*r2\.dev\/(.+)$/);
  return r2 ? decodeURIComponent(r2[1].split('?')[0]) : null;
}
