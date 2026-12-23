import { supabase, isSupabaseConfigured } from '../lib/supabase';
import { CHANGELOG_DATA, type ChangelogFeature, type ChangelogItem } from '../data/changelogData';

/**
 * Central de Atualizações: as versões publicadas vêm do banco (public.system_changelog), para publicar sem deploy.
 * Se o banco não responder (ou a tabela ainda não existir), usa o histórico embutido no código como reserva.
 */
const idDate = (id: string) => id.match(/^deploy-(\d{4}-\d{2}-\d{2})/)?.[1] || '';

export const changelogService = {
  /**
   * O código é a fonte do histórico (cada versão sai com o deploy). O banco só acrescenta versões que não estão no código
   * (publicadas sem deploy), no lugar certo pela data. Antes, o banco sozinho mandava e a página parou na v3.0.0.
   */
  async listPublished(): Promise<ChangelogItem[]> {
    if (!isSupabaseConfigured) return CHANGELOG_DATA;
    try {
      const { data, error } = await supabase
        .from('system_changelog')
        .select('id, version, release_date, date_label, title, type, badge, summary, features')
        .eq('published', true)
        .order('release_date', { ascending: false })
        .order('sort_order', { ascending: false });
      if (error || !data || data.length === 0) return CHANGELOG_DATA;
      const inCode = new Set(CHANGELOG_DATA.map(c => c.id));
      const codeVersions = new Set(CHANGELOG_DATA.map(c => c.version));
      const extra = data.filter(r => !inCode.has(String(r.id)) && !codeVersions.has(String(r.version))).map(r => ({
        item: {
          id: String(r.id),
          version: String(r.version),
          date: String(r.date_label),
          title: String(r.title),
          type: r.type as ChangelogItem['type'],
          badge: String(r.badge ?? ''),
          summary: String(r.summary ?? ''),
          features: (Array.isArray(r.features) ? r.features : []) as ChangelogFeature[],
        } as ChangelogItem,
        day: String(r.release_date || ''),
      }));
      if (!extra.length) return CHANGELOG_DATA;
      const all = [
        ...CHANGELOG_DATA.map((item, i) => ({ item, day: idDate(item.id), i })),
        ...extra.map((e, i) => ({ ...e, i: CHANGELOG_DATA.length + i })),
      ];
      all.sort((a, b) => (a.day < b.day ? 1 : a.day > b.day ? -1 : a.i - b.i));
      return all.map(x => x.item);
    } catch {
      return CHANGELOG_DATA;
    }
  },
};
