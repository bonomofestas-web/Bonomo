import { createHmac, timingSafeEqual } from 'node:crypto';

/** Assinatura do link de primeiro acesso: só o servidor cria, vale 7 dias e só para aquele colaborador. */
const DAYS = 7;

const sign = (collabId: string, exp: number) => createHmac('sha256', `f5-collab-invite:${process.env.SUPABASE_SERVICE_ROLE_KEY}`)
  .update(`${collabId}.${exp}`).digest('base64url');

export function createInvite(collabId: string): { exp: number; sig: string } {
  const exp = Date.now() + DAYS * 86_400_000;
  return { exp, sig: sign(collabId, exp) };
}

export function validInvite(collabId: string, invite: unknown): boolean {
  const { exp, sig } = (invite || {}) as { exp?: unknown; sig?: unknown };
  if (!process.env.SUPABASE_SERVICE_ROLE_KEY || typeof exp !== 'number' || typeof sig !== 'string' || exp < Date.now()) return false;
  const a = Buffer.from(sig);
  const b = Buffer.from(sign(collabId, exp));
  return a.length === b.length && timingSafeEqual(a, b);
}
