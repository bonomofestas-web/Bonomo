import { validateWebhookUrl } from './agent-webhook.js';
import { putMedia, storageConfigured } from './storage.js';

/**
 * Anúncio do Meta ("clique para o WhatsApp") aberto pelo F5 para o agente.
 * O link do anúncio exige login/JavaScript e o agente não consegue abri-lo: o servidor lê a página pública,
 * guarda imagem e vídeo no nosso armazenamento e entrega tudo pronto (texto, imagem, vídeo, link).
 * Segurança: só hosts do Meta (https), cada redirecionamento é revalidado, tempo e tamanho limitados.
 */

const PAGE_HOSTS = /(^|\.)(facebook\.com|fb\.com|fb\.me|fb\.watch|instagram\.com|instagr\.am|meta\.com)$/i;
const CDN_HOSTS = /(^|\.)(fbcdn\.net|cdninstagram\.com|facebook\.com|fbsbx\.com|whatsapp\.net)$/i;
const MAX_HTML = 1_500_000;
const MAX_IMAGE = 8 * 1024 * 1024;
const MAX_VIDEO = 50 * 1024 * 1024;
const PAGE_TIMEOUT_MS = 7000;
const FILE_TIMEOUT_MS = 25_000;
/** Crawler de pré-visualização: é o que a Meta serve com título, descrição e imagem sem exigir login. */
const PREVIEW_UA = 'facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uagent.php)';

const memory = new Map<string, { at: number; value: AdOpened }>();
const MEMORY_TTL_MS = 30 * 60_000;

export interface AdOpened {
  page?: { title: string | null; description: string | null; site: string | null; video: boolean; fetched_at: string };
  storedImageUrl?: string;
  storedVideoUrl?: string;
}

const httpsUrl = (raw: unknown): URL | null => {
  try { const u = new URL(String(raw || '').trim()); return u.protocol === 'https:' && !u.username && !u.password ? u : null; } catch { return null; }
};

async function safeGet(raw: string, hosts: RegExp, accept: string, timeoutMs: number): Promise<Response | null> {
  let url = httpsUrl(raw);
  for (let hop = 0; url && hop < 5; hop++) {
    if (!hosts.test(url.hostname)) return null;
    if (await validateWebhookUrl(url.toString())) return null;
    const res = await fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(timeoutMs), headers: { 'User-Agent': PREVIEW_UA, Accept: accept, 'Accept-Language': 'pt-BR,pt;q=0.9' } }).catch(() => null);
    if (!res) return null;
    if (res.status >= 300 && res.status < 400) {
      const loc = res.headers.get('location');
      url = loc ? httpsUrl(new URL(loc, url).toString()) : null;
      continue;
    }
    return res.ok ? res : null;
  }
  return null;
}

async function readCapped(res: Response, max: number): Promise<Buffer | null> {
  const declared = Number(res.headers.get('content-length'));
  if (Number.isFinite(declared) && declared > max) return null;
  if (!res.body) return null;
  const chunks: Buffer[] = [];
  let total = 0;
  const reader = res.body.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > max) { await reader.cancel().catch(() => undefined); return null; }
    chunks.push(Buffer.from(value));
  }
  return total ? Buffer.concat(chunks) : null;
}

const decodeEntities = (s: string) => s.replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#0?39;|&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>')
  .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16))).replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)));

/** Lê as tags og:* e a descrição do HTML (sem executar nada). */
function metaOf(html: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const m of html.matchAll(/<meta\s+[^>]*>/gi)) {
    const tag = m[0];
    const key = (tag.match(/(?:property|name)\s*=\s*["']([^"']+)["']/i) || [])[1]?.toLowerCase();
    const val = (tag.match(/content\s*=\s*"([^"]*)"/i) || tag.match(/content\s*=\s*'([^']*)'/i) || [])[1];
    if (key && val != null && !(key in out)) out[key] = decodeEntities(val).trim();
  }
  const title = (html.match(/<title[^>]*>([^<]*)<\/title>/i) || [])[1];
  if (title && !out['og:title']) out['og:title'] = decodeEntities(title).trim();
  return out;
}

async function storeFile(res: Response, max: number, key: string, fallbackType: string): Promise<string | null> {
  if (!storageConfigured()) return null;
  const buf = await readCapped(res, max);
  if (!buf) return null;
  const type = String(res.headers.get('content-type') || fallbackType).split(';')[0].trim() || fallbackType;
  try { return await putMedia(key, buf, type); } catch (e: any) { console.warn('[anuncio] arquivo não salvo:', e?.message); return null; }
}

const extOf = (type: string, def: string) => (/png/.test(type) ? 'png' : /webp/.test(type) ? 'webp' : /jpe?g/.test(type) ? 'jpg' : /mp4/.test(type) ? 'mp4' : def);

/**
 * Abre o anúncio: página pública (título, descrição), imagem e vídeo guardados. Devolve só o que conseguiu.
 * `ad` é o adReferral gravado; `folder` é a pasta padrão da origem; `id` identifica o arquivo (atividade/mensagem).
 */
export async function openAd(ad: Record<string, any>, folder: string, id: string): Promise<AdOpened> {
  const link = String(ad.sourceUrl || ad.mediaUrl || '');
  const cached = link ? memory.get(link) : null;
  if (cached && Date.now() - cached.at < MEMORY_TTL_MS) return cached.value;

  const safeId = String(id).replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 80) || String(Date.now());
  const base = `whatsapp/${String(folder || 'default').replace(/[^A-Za-z0-9_-]/g, '_')}/ads/${safeId}`;
  const out: AdOpened = {};
  let meta: Record<string, string> = {};

  // 1) página pública do anúncio/publicação
  const pageUrl = httpsUrl(link);
  if (pageUrl && PAGE_HOSTS.test(pageUrl.hostname)) {
    const res = await safeGet(pageUrl.toString(), PAGE_HOSTS, 'text/html', PAGE_TIMEOUT_MS);
    if (res && /html/i.test(res.headers.get('content-type') || 'html')) {
      const buf = await readCapped(res, MAX_HTML);
      if (buf) meta = metaOf(buf.toString('utf8'));
    }
  }
  const hasVideo = !!(meta['og:video'] || meta['og:video:secure_url'] || ad.videoUrl || /video/i.test(String(ad.mediaType || '')));
  if (meta['og:title'] || meta['og:description'] || meta['description']) {
    out.page = {
      title: (meta['og:title'] || '').slice(0, 300) || null,
      description: (meta['og:description'] || meta['description'] || '').slice(0, 1200) || null,
      site: (meta['og:site_name'] || '').slice(0, 80) || null,
      video: hasVideo, fetched_at: new Date().toISOString(),
    };
  }

  // 2) imagem (se a mensagem não trouxe uma guardada)
  if (!ad.storedImageUrl) {
    const imgUrl = [meta['og:image:secure_url'], meta['og:image'], ad.originalImageUrl, ad.thumbnailUrl].find(u => { const x = httpsUrl(u); return !!x && CDN_HOSTS.test(x.hostname); });
    if (imgUrl) {
      const res = await safeGet(imgUrl, CDN_HOSTS, 'image/*', FILE_TIMEOUT_MS);
      const ct = String(res?.headers.get('content-type') || '');
      if (res && ct.startsWith('image/')) { const url = await storeFile(res, MAX_IMAGE, `${base}_img.${extOf(ct, 'jpg')}`, 'image/jpeg'); if (url) out.storedImageUrl = url; }
    }
  }

  // 3) vídeo do anúncio
  if (hasVideo && !ad.storedVideoUrl) {
    const vidUrl = [ad.videoUrl, meta['og:video:secure_url'], meta['og:video'], ad.mediaUrl].find(u => { const x = httpsUrl(u); return !!x && CDN_HOSTS.test(x.hostname) && !/\.(jpe?g|png|webp)(\?|$)/i.test(String(u)); });
    if (vidUrl) {
      const res = await safeGet(vidUrl, CDN_HOSTS, 'video/*', FILE_TIMEOUT_MS);
      const ct = String(res?.headers.get('content-type') || '');
      if (res && ct.startsWith('video/')) { const url = await storeFile(res, MAX_VIDEO, `${base}_video.${extOf(ct, 'mp4')}`, 'video/mp4'); if (url) out.storedVideoUrl = url; }
    }
  }

  if (link && (out.page || out.storedImageUrl || out.storedVideoUrl)) memory.set(link, { at: Date.now(), value: out });
  return out;
}
