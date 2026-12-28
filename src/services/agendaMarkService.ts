import { supabase, isSupabaseConfigured as isBackendConfigured } from '../lib/supabase';
import { isDemoAccount } from '../demo/demoMode';

const isSupabaseConfigured = isBackendConfigured || isDemoAccount;

/** Como um item aparece: capa grande, capa compacta, linha simples ou não aparece. */
export type MarkMode = 'card' | 'compact' | 'line' | 'off';
/** Logo da casa nos cartões (chave `logo`, vale para todos os negócios). */
export type LogoMode = 'box' | 'plain' | 'band' | 'off';
export type AgendaMarks = Record<string, MarkMode | LogoMode>;

/** Visão de cada pessoa e o padrão do espaço (`scope = 'default'`). O banco confere quem pode gravar. */
export const agendaMarkService = {
  async load(masterId: string, userId: string): Promise<{ team: AgendaMarks; mine: AgendaMarks } | null> {
    if (!isSupabaseConfigured) return null;
    const { data, error } = await supabase.from('agenda_mark_prefs').select('scope, marks').eq('master_id', masterId).in('scope', ['default', userId]);
    if (error) { console.warn('Visão da agenda indisponível:', error.message); return null; }
    const of = (scope: string) => ((data || []).find((r: any) => r.scope === scope)?.marks || {}) as AgendaMarks;
    return { team: of('default'), mine: of(userId) };
  },

  async save(masterId: string, scope: string, marks: AgendaMarks): Promise<void> {
    const { error } = Object.keys(marks).length
      ? await supabase.from('agenda_mark_prefs').upsert({ master_id: masterId, scope, marks, updated_at: new Date().toISOString() }, { onConflict: 'master_id,scope' })
      : await supabase.from('agenda_mark_prefs').delete().eq('master_id', masterId).eq('scope', scope);
    if (error) throw new Error(error.message);
  },
};
