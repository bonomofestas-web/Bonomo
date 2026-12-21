import type { VercelRequest, VercelResponse } from '@vercel/node';
import { signedMediaUpload, storageConfigured } from './_handlers/storage.js';
import { isAllowedUpload, isSafeUploadPath, requireUser } from './_handlers/require-user.js';
import { applyCors } from './_handlers/cors.js';

export default async function handler(req: VercelRequest, res: VercelResponse) {
  // Allow CORS so the browser can PUT directly to R2
  applyCors(req, res, 'POST, OPTIONS');

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Método não permitido. Use POST.' });
  }

  const user = await requireUser(req);
  if (!user) return res.status(401).json({ error: 'Autenticação obrigatória.' });

  if (!storageConfigured()) {
    return res.status(500).json({ error: 'Armazenamento (Supabase Storage) não configurado no servidor.' });
  }

  try {
    const { fileName, contentType, folder = 'videos', customKey } = req.body || {};

    if (!contentType) {
      return res.status(400).json({ error: 'contentType não fornecido.' });
    }

    if (!isAllowedUpload(fileName, contentType) || (customKey && !isAllowedUpload(customKey, contentType))) return res.status(415).json({ error: 'Tipo de arquivo não permitido.' });
    if (!isSafeUploadPath(folder, customKey, user.masterId)) return res.status(400).json({ error: 'Caminho de arquivo inválido.' });

    let ext = fileName && fileName.includes('.') ? fileName.split('.').pop()?.toLowerCase() : '';
    if (!ext || ext === 'bin') {
      const mime = (contentType || '').toLowerCase();
      if (mime.includes('ogg')) ext = 'ogg';
      else if (mime.includes('webm')) ext = 'webm';
      else if (mime.includes('mp4')) ext = 'mp4';
      else if (mime.includes('mp3') || mime.includes('mpeg')) ext = 'mp3';
      else if (mime.includes('wav')) ext = 'wav';
      else if (mime.includes('png')) ext = 'png';
      else if (mime.includes('jpeg') || mime.includes('jpg')) ext = 'jpg';
      else if (mime.includes('webp')) ext = 'webp';
      else if (mime.includes('pdf')) ext = 'pdf';
      else ext = 'bin';
    }
    const timestamp  = Date.now();
    const randomHex  = Math.random().toString(36).substring(2, 8);
    const key        = customKey ? `${folder}/${customKey}` : `${folder}/${timestamp}_${randomHex}.${ext}`;

    // URL assinada do Supabase Storage (bucket media): o navegador envia direto por PUT
    const { uploadUrl, publicUrl } = await signedMediaUpload(key);

    return res.status(200).json({
      success: true,
      presignedUrl: uploadUrl,
      publicUrl,
      key,
    });
  } catch (error: any) {
    console.error('Erro ao gerar presigned URL:', error);
    return res.status(500).json({
      error: error.message || 'Falha ao gerar URL de upload.',
    });
  }
}
