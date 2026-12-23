import { supabase } from '../lib/supabase';
import { LEGAL_PAGES, LEGAL_VERSION, legalDocument } from '../components/public/legalText';

export type LegalMethod = 'gate' | 'first_access' | 'invite';

/** Impressão digital (SHA-256) dos textos vigentes no momento do aceite: prova de qual conteúdo a pessoa viu. */
async function textsHash(): Promise<string | null> {
  try {
    const neutral = { name: 'F5 System', document: null, email: null, city: null, ready: false };
    const body = JSON.stringify(LEGAL_PAGES.map(p => ({ id: p.id, sections: legalDocument(p.id, neutral) })));
    const bytes = new TextEncoder().encode(`${LEGAL_VERSION}\n${body}`);
    const digest = await crypto.subtle.digest('SHA-256', bytes);
    return Array.from(new Uint8Array(digest)).map(b => b.toString(16).padStart(2, '0')).join('');
  } catch { return null; }
}

/** Registra o aceite do pacote jurídico vigente. O banco acrescenta data/hora, conta, e-mail, IP e navegador. */
export async function acceptLegal(method: LegalMethod): Promise<boolean> {
  const { error } = await supabase.rpc('legal_accept', {
    p_version: LEGAL_VERSION, p_method: method, p_hash: await textsHash(), p_documents: LEGAL_PAGES.map(p => p.id),
  });
  return !error;
}

/** Nos primeiros acessos: falha em silêncio (o aviso do portal pede de novo). */
export async function recordLegalAccept(method: LegalMethod = 'first_access'): Promise<void> {
  try { await acceptLegal(method); } catch { /* o LegalGate cobra no portal */ }
}
