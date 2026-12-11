import { useEffect, useState } from 'react';
import { supabase, isSupabaseConfigured } from '../lib/supabase';

export interface MessageHit { snippet: string; timestamp: string }

const EMPTY = new Map<string, MessageHit>();

/** Trecho da mensagem em volta do termo encontrado. */
const snippetOf = (text: string, term: string) => {
  const clean = text.replace(/^\[(media|failed):[^\]]*\]\s*/i, '').replace(/\s+/g, ' ');
  const i = clean.toLowerCase().indexOf(term.toLowerCase());
  const from = Math.max(0, i - 24);
  return `${from > 0 ? '…' : ''}${clean.slice(from, from + 90)}`;
};

/**
 * Busca o termo dentro das mensagens trocadas com os leads da conta (a mais recente por lead).
 * Sempre filtrada por master_id. Quem chama cruza o resultado com os leads que o usuário pode ver.
 */
export function useMessageSearch(term: string, masterId?: string | null): Map<string, MessageHit> {
  const [hits, setHits] = useState<Map<string, MessageHit>>(EMPTY);
  useEffect(() => {
    const q = term.trim();
    setHits(EMPTY);
    if (!isSupabaseConfigured || !masterId || q.length < 3) return;
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      const pattern = `%${q.replace(/[\\%_]/g, '\\$&')}%`;
      const { data, error } = await supabase
        .from('lead_activities')
        .select('lead_id, text, timestamp')
        .eq('master_id', masterId)
        .eq('type', 'contact')
        .ilike('text', pattern)
        .order('timestamp', { ascending: false })
        .limit(300);
      if (cancelled) return;
      if (error) { console.warn('[busca de mensagens]', error.message); return; }
      const next = new Map<string, MessageHit>();
      for (const row of data || []) {
        if (row.lead_id && !next.has(row.lead_id)) next.set(row.lead_id, { snippet: snippetOf(String(row.text || ''), q), timestamp: row.timestamp });
      }
      setHits(next);
    }, 400);
    return () => { cancelled = true; window.clearTimeout(timer); };
  }, [term, masterId]);
  return hits;
}
