import { supabase } from '../lib/supabase';
/**
 * Utilitário de Link de Entrada / Convite Direto para Colaboradores (F5 System)
 * Permite que novos colaboradores acessem diretamente sem depender de e-mail de confirmação.
 * O link é assinado pelo servidor e vale 7 dias.
 */

export async function generateCollabInviteLink(collab: { id: string; email: string; name?: string }): Promise<string> {
  const { data } = await supabase.auth.getSession();
  const resp = await fetch('/api/activate-collaborator', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${data?.session?.access_token || ''}` },
    body: JSON.stringify({ action: 'invite_link', collabId: collab.id }),
  });
  const signed = await resp.json().catch(() => null);
  if (!resp.ok || !signed?.sig) throw new Error(signed?.error || 'Não foi possível gerar o link de acesso.');
  const payload = JSON.stringify({
    id: collab.id,
    email: collab.email.toLowerCase().trim(),
    name: collab.name?.trim() || '',
    exp: signed.exp,
    sig: signed.sig,
  });
  const token = btoa(encodeURIComponent(payload));
  const baseUrl = typeof window !== 'undefined' ? window.location.origin : '';
  return `${baseUrl}/?collab_invite=${token}`;
}

export function decodeCollabInviteToken(token: string): { id: string; email: string; name?: string; exp?: number; sig?: string } | null {
  try {
    const raw = decodeURIComponent(atob(token));
    const parsed = JSON.parse(raw);
    if (parsed && parsed.id && parsed.email) {
      return parsed;
    }
    return null;
  } catch {
    return null;
  }
}
