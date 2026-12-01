import { createCipheriv, createDecipheriv, randomBytes } from 'crypto';

/**
 * Criptografia dos segredos dos agentes de IA (chave de IA do cliente e segredo de assinatura do webhook).
 * AES-256-GCM, formato `v1.<iv>.<tag>.<dados>` (mesmo de opentask-drive). A chave vem de AI_KEYS_ENCRYPTION_KEY
 * (32 bytes em hexadecimal ou base64), só no servidor, nunca com prefixo VITE_.
 */
function encKey(): Buffer {
  const raw = process.env.AI_KEYS_ENCRYPTION_KEY || '';
  if (!raw) throw new Error('AI_KEYS_ENCRYPTION_KEY não configurada no servidor (32 bytes em hexadecimal ou base64).');
  const buf = /^[0-9a-fA-F]{64}$/.test(raw) ? Buffer.from(raw, 'hex') : Buffer.from(raw, 'base64');
  if (buf.length !== 32) throw new Error('AI_KEYS_ENCRYPTION_KEY precisa ter 32 bytes.');
  return buf;
}

export function encryptSecret(plain: string): string {
  const iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', encKey(), iv);
  const data = Buffer.concat([c.update(plain, 'utf8'), c.final()]);
  return ['v1', iv.toString('base64url'), c.getAuthTag().toString('base64url'), data.toString('base64url')].join('.');
}

export function decryptSecret(token: string): string {
  const [v, iv, tag, data] = token.split('.');
  if (v !== 'v1' || !iv || !tag || !data) throw new Error('Segredo em formato inválido');
  const d = createDecipheriv('aes-256-gcm', encKey(), Buffer.from(iv, 'base64url'));
  d.setAuthTag(Buffer.from(tag, 'base64url'));
  return Buffer.concat([d.update(Buffer.from(data, 'base64url')), d.final()]).toString('utf8');
}
