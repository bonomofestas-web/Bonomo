import { useCallback, useEffect, useState } from 'react';
import { supabase, isSupabaseConfigured } from '../lib/supabase';
import { DEFAULT_MAIN_FORMATS } from '../utils/standardFormats';

/** Formatos principais da conta; quem não é dono só lê (o banco confere). */
export function useStandardFormats(masterId: string) {
  const [main, setMain] = useState<string[]>(DEFAULT_MAIN_FORMATS);
  useEffect(() => {
    if (!isSupabaseConfigured || !masterId) return;
    let alive = true;
    void supabase.from('agenda_standard_formats').select('formats').eq('master_id', masterId).maybeSingle()
      .then(({ data }) => { if (alive && Array.isArray(data?.formats)) setMain(data.formats as string[]); });
    return () => { alive = false; };
  }, [masterId]);
  const save = useCallback(async (next: string[]): Promise<boolean> => {
    const previous = main;
    setMain(next);
    if (!isSupabaseConfigured) return true;
    const { error } = await supabase.from('agenda_standard_formats').upsert({ master_id: masterId, formats: next, updated_at: new Date().toISOString() });
    if (error) { console.error('Falha ao salvar os formatos:', error.message); setMain(previous); }
    return !error;
  }, [main, masterId]);
  return { main, save };
}
