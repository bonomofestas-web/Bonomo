import type { VercelRequest, VercelResponse } from '@vercel/node';

/** Só as mídias do próprio F5: sem isso a rota buscava qualquer endereço da internet em nome do servidor. */
function isAllowed(url: string): boolean {
  let target: URL;
  try { target = new URL(url); } catch { return false; }
  if (target.protocol !== 'https:' || target.port) return false;
  const own = [process.env.VITE_SUPABASE_URL, process.env.VITE_CLOUDFLARE_R2_PUBLIC_URL, process.env.CLOUDFLARE_R2_PUBLIC_URL]
    .map(v => { try { return new URL(String(v)).hostname; } catch { return ''; } })
    .filter(Boolean);
  return own.includes(target.hostname) || target.hostname.endsWith('.r2.dev') || target.hostname === 'images.unsplash.com';
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method === 'OPTIONS') {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', '*');
    return res.status(200).end();
  }

  if (req.method !== 'GET') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  try {
    const targetUrl = typeof req.query.url === 'string' ? req.query.url : '';
    if (!targetUrl || (!targetUrl.startsWith('https://') && !targetUrl.startsWith('http://'))) {
      return res.status(400).json({ error: 'Invalid or missing url parameter' });
    }

    if (!isAllowed(targetUrl)) return res.status(403).json({ error: 'Endereço não permitido.' });

    // redirect: 'error' impede pular da lista permitida para outro endereço
    const remoteRes = await fetch(targetUrl, { redirect: 'error' });
    if (!remoteRes.ok) {
      return res.status(remoteRes.status).json({ error: 'Remote image fetch failed' });
    }

    const contentType = remoteRes.headers.get('content-type') || 'image/png';
    if (!contentType.startsWith('image/')) return res.status(415).json({ error: 'O endereço não é uma imagem.' });
    const arrayBuffer = await remoteRes.arrayBuffer();

    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Content-Type', contentType);
    res.setHeader('Cache-Control', 'public, max-age=86400');
    return res.status(200).send(Buffer.from(arrayBuffer));
  } catch (err: any) {
    console.error('[Proxy Image Error]:', err);
    res.setHeader('Access-Control-Allow-Origin', '*');
    return res.status(500).json({ error: err?.message || 'Proxy error' });
  }
}

