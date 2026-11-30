import { supabase, isSupabaseConfigured } from '../lib/supabase';
import { CHANGELOG_DATA, type ChangelogFeature, type ChangelogItem } from '../data/changelogData';

/**
 * Central de Atualizações: as versões publicadas vêm do banco (public.system_changelog), para publicar sem deploy.
 * Se o banco não responder (ou a tabela ainda não existir), usa o histórico embutido no código como reserva.
 */
export const changelogService = {
  async listPublished(): Promise<ChangelogItem[]> {
    if (!isSupabaseConfigured) return CHANGELOG_DATA;
    try {
      const { data, error } = await supabase
        .from('system_changelog')
        .select('id, version, date_label, title, type, badge, summary, features')
        .eq('published', true)
        .order('release_date', { ascending: false })
        .order('sort_order', { ascending: false });
      if (error || !data || data.length === 0) return CHANGELOG_DATA;
      return data.map(r => ({
        id: String(r.id),
        version: String(r.version),
        date: String(r.date_label),
        title: String(r.title),
        type: r.type as ChangelogItem['type'],
        badge: String(r.badge ?? ''),
        summary: String(r.summary ?? ''),
        features: (Array.isArray(r.features) ? r.features : []) as ChangelogFeature[],
      }));
    } catch {
      return CHANGELOG_DATA;
    }
  },
};
