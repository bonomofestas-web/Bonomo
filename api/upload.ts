import type { VercelRequest, VercelResponse } from '@vercel/node';
import { putMedia, storageConfigured } from './_handlers/storage.js';
import { MAX_UPLOAD_BYTES, isAllowedUpload, isSafeUploadPath, requireUser } from './_handlers/require-user.js';

// Force serverless nodejs runtime
export const config = {
  api: {
    bodyParser: {
      sizeLimit: '50mb',
    },
  },
};

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Método não permitido. Use POST.' });
  }

  const user = await requireUser(req);
  if (!user) return res.status(401).json({ error: 'Autenticação obrigatória.' });

  if (!storageConfigured()) {
    return res.status(500).json({ error: 'Armazenamento (Supabase Storage) não configurado no servidor.' });
  }

  try {
    const { fileBase64, fileName, contentType, folder = 'uploads', customKey } = req.body || {};

    if (!fileBase64) {
      return res.status(400).json({ error: 'Arquivo fileBase64 não fornecido.' });
    }

    if (!isAllowedUpload(fileName, contentType) || (customKey && !isAllowedUpload(customKey, contentType))) return res.status(415).json({ error: 'Tipo de arquivo não permitido.' });
    if (!isSafeUploadPath(folder, customKey, user.masterId)) return res.status(400).json({ error: 'Caminho de arquivo inválido.' });

    // Convert base64 to buffer
    const base64Data = fileBase64.replace(/^data:([A-Za-z-+/]+);base64,/, '');
    const buffer = Buffer.from(base64Data, 'base64');
    if (buffer.length > MAX_UPLOAD_BYTES) return res.status(413).json({ error: 'Arquivo grande demais.' });

    const ext = fileName ? fileName.split('.').pop() : (contentType ? contentType.split('/')[1] : 'bin');
    const timestamp = Date.now();
    const randomHex = Math.random().toString(36).substring(2, 8);
    const key = customKey ? `${folder}/${customKey}` : `${folder}/${timestamp}_${randomHex}.${ext}`;

    const finalUrl = await putMedia(key, buffer, contentType || 'application/octet-stream');

    return res.status(200).json({
      success: true,
      url: finalUrl,
      key,
    });
  } catch (error: any) {
    console.error('Erro no upload para o Supabase Storage:', error);
    return res.status(500).json({
      error: 'Falha ao realizar upload do arquivo',
    });
  }
}
