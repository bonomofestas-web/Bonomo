import { supabase } from '../lib/supabase';
import { LEGAL_VERSION } from '../components/public/legalText';

/** Registra o aceite do pacote jurídico vigente para a pessoa logada (falha em silêncio: o aviso do portal pede de novo). */
export async function recordLegalAccept(): Promise<void> {
  try { await supabase.rpc('legal_accept', { p_version: LEGAL_VERSION }); } catch { /* o LegalGate cobra no portal */ }
}
