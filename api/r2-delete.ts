import type { VercelRequest, VercelResponse } from '@vercel/node';
import { removeMedia, storageConfigured } from './_handlers/storage.js';
import { canDeleteFile, requireUser } from './_handlers/require-user.js';
import { applyCors } from './_handlers/cors.js';

export default async function handler(req: VercelRequest, res: VercelResponse) {
  applyCors(req, res, 'POST, OPTIONS');

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Método não permitido. Use POST.' });
  }

  if (!storageConfigured()) {
    return res.status(500).json({ error: 'Armazenamento (Supabase Storage) não configurado no servidor.' });
  }

  // Exige sessão válida e vale a conta do espaço aberto: ninguém apaga arquivo de outra conta
  const user = await requireUser(req);
  if (!user) return res.status(401).json({ error: 'Autenticação obrigatória.' });

  try {
    const { key } = req.body || {};

    if (!key || typeof key !== 'string' || key.includes('..') || key.startsWith('/')) {
      return res.status(400).json({ error: 'Chave "key" do arquivo inválida ou não fornecida.' });
    }
    if (!canDeleteFile(key, user.masterId)) return res.status(403).json({ error: 'Este arquivo não pode ser excluído por esta conta.' });

    await removeMedia([key]);

    return res.status(200).json({
      success: true,
      message: `Objeto ${key} excluído com sucesso.`,
    });
  } catch (error: any) {
    console.error('Erro ao excluir objeto do Storage:', error);
    return res.status(500).json({
      error: error.message || 'Falha ao excluir o arquivo.',
    });
  }
}
