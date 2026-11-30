// Tempo real do OpenTask usando o cliente Supabase único do F5 (sessão já aplicada).
import type { RealtimeChannel } from '@supabase/supabase-js';
import { supabase } from '../../../lib/supabase';

export function getBrowserSupabase() {
  return supabase;
}

/** Abre um canal de tempo real autenticado. Devolve uma função para encerrar. */
export function subscribeAuthed(setup: (client: typeof supabase) => RealtimeChannel): () => void {
  let channel: RealtimeChannel | null = null;
  let cancelled = false;
  void supabase.auth.getSession().then(({ data }) => {
    if (cancelled) return;
    if (data.session) supabase.realtime.setAuth(data.session.access_token);
    channel = setup(supabase);
  });
  return () => {
    cancelled = true;
    if (channel) void supabase.removeChannel(channel);
  };
}
