// Páginas do site do cliente. Toda leitura e gravação é escopada pelo workspace (master_id) e pelas regras do banco.
import { supabase, isSupabaseConfigured } from '../lib/supabase';
import type { PageContent, PageNode } from '../components/sites/model';
import type { BuildStep } from '../components/sites/steps';

/** Quem está com a construção: o Fiore, a pessoa (assumiu) ou ninguém. */
export type Builder = 'fiore' | 'person' | null;
export interface LandingPage { id: string; venueId: string; name: string; path: string; publishedAt: string | null; updatedAt: string; builder: Builder }
export interface SavedBlock { id: string; name: string; content: PageNode }
export type SlugStatus = 'free' | 'taken' | 'reserved' | 'invalid';

export const SLUG_MESSAGE: Record<SlugStatus, string> = {
  free: 'Disponível', taken: 'Este endereço já está em uso', reserved: 'Este endereço é reservado', invalid: 'Use de 3 a 40 letras, números ou hífen',
};

const META = 'id, venue_id, name, path, published_at, updated_at, builder';
const toPage = (r: any): LandingPage => ({ id: r.id, venueId: r.venue_id, name: r.name, path: r.path, publishedAt: r.published_at, updatedAt: r.updated_at, builder: r.builder ?? null });
const fail = (error: { message: string; code?: string } | null) => {
  if (!error) return;
  throw new Error(error.code === '23505' ? 'Já existe uma página neste endereço.' : error.message);
};

export const slugify = (v: string) => v.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+/, '').slice(0, 40);

export const landingService = {
  async list(masterId: string): Promise<LandingPage[]> {
    const { data, error } = await supabase.from('landing_pages').select(META).eq('master_id', masterId).order('created_at');
    fail(error);
    return (data || []).map(toPage);
  },
  async draft(id: string): Promise<PageContent> {
    const { data, error } = await supabase.from('landing_pages').select('draft').eq('id', id).single();
    fail(error);
    return data!.draft as PageContent;
  },
  async builderOf(id: string): Promise<Builder> {
    const { data, error } = await supabase.from('landing_pages').select('builder').eq('id', id).single();
    fail(error);
    return (data!.builder as Builder) ?? null;
  },
  /** Assumir ('person') ou devolver ao Fiore ('fiore'). */
  async setBuilder(id: string, builder: Exclude<Builder, null>): Promise<void> {
    const { error } = await supabase.from('landing_pages').update({ builder }).eq('id', id).select('id').single();
    fail(error);
  },
  async lastStepId(pageId: string): Promise<number> {
    const { data, error } = await supabase.from('landing_build_steps').select('id').eq('page_id', pageId).order('id', { ascending: false }).limit(1);
    fail(error);
    return Number(data?.[0]?.id || 0);
  },
  async steps(pageId: string, after: number): Promise<Array<{ id: number; step: BuildStep }>> {
    const { data, error } = await supabase.from('landing_build_steps').select('id, step').eq('page_id', pageId).gt('id', after).order('id').limit(40);
    fail(error);
    return (data || []).map(r => ({ id: Number(r.id), step: r.step as BuildStep }));
  },
  async create(masterId: string, venueId: string, name: string, path: string, draft: PageContent): Promise<LandingPage> {
    const { data, error } = await supabase.from('landing_pages').insert({ master_id: masterId, venue_id: venueId, name, path, draft }).select(META).single();
    fail(error);
    return toPage(data);
  },
  async saveDraft(id: string, draft: PageContent): Promise<void> {
    const { error } = await supabase.from('landing_pages').update({ draft }).eq('id', id).select('id').single();
    fail(error);
  },
  async publish(masterId: string, id: string, content: PageContent): Promise<string> {
    const at = new Date().toISOString();
    const { error } = await supabase.from('landing_pages').update({ draft: content, published: content, published_at: at }).eq('id', id).select('id').single();
    fail(error);
    const { error: versionError } = await supabase.from('landing_versions').insert({ master_id: masterId, page_id: id, content });
    if (versionError) console.warn('[sites] versão não registrada:', versionError.message);
    return at;
  },
  async unpublish(id: string): Promise<void> {
    const { error } = await supabase.from('landing_pages').update({ published: null, published_at: null }).eq('id', id).select('id').single();
    fail(error);
  },
  async remove(id: string): Promise<void> {
    const { error } = await supabase.from('landing_pages').delete().eq('id', id).select('id').single();
    fail(error);
  },
  async versions(pageId: string): Promise<Array<{ id: string; createdAt: string }>> {
    const { data, error } = await supabase.from('landing_versions').select('id, created_at').eq('page_id', pageId).order('created_at', { ascending: false }).limit(20);
    fail(error);
    return (data || []).map(r => ({ id: r.id, createdAt: r.created_at }));
  },
  async version(id: string): Promise<PageContent> {
    const { data, error } = await supabase.from('landing_versions').select('content').eq('id', id).single();
    fail(error);
    return data!.content as PageContent;
  },
  async blocks(masterId: string): Promise<SavedBlock[]> {
    const { data, error } = await supabase.from('landing_blocks').select('id, name, content').eq('master_id', masterId).order('created_at', { ascending: false }).limit(50);
    fail(error);
    return (data || []) as SavedBlock[];
  },
  async saveBlock(masterId: string, name: string, content: PageNode): Promise<void> {
    const { error } = await supabase.from('landing_blocks').insert({ master_id: masterId, name, content });
    fail(error);
  },
  async removeBlock(id: string): Promise<void> {
    const { error } = await supabase.from('landing_blocks').delete().eq('id', id);
    fail(error);
  },
  /** Endereço do site de cada negócio do workspace. */
  async sites(masterId: string): Promise<Record<string, string>> {
    const { data, error } = await supabase.from('landing_sites').select('venue_id, slug').eq('master_id', masterId);
    fail(error);
    return Object.fromEntries((data || []).map(r => [r.venue_id, r.slug]));
  },
  /** Rascunhos de um negócio, para as miniaturas. */
  async drafts(masterId: string, venueId: string): Promise<Record<string, PageContent>> {
    const { data, error } = await supabase.from('landing_pages').select('id, draft').eq('master_id', masterId).eq('venue_id', venueId);
    fail(error);
    return Object.fromEntries((data || []).map(r => [r.id, r.draft as PageContent]));
  },
  async slugStatus(slug: string, venueId?: string): Promise<SlugStatus | null> {
    if (!isSupabaseConfigured) return null;
    const { data, error } = venueId
      ? await supabase.rpc('f5_site_slug_status', { p_slug: slug, p_venue: venueId })
      : await supabase.rpc('f5_slug_status', { p_slug: slug });
    return error ? null : (data as SlugStatus);
  },
  async suggestSlug(venueId: string): Promise<string> {
    const { data, error } = await supabase.rpc('f5_suggest_site_slug', { p_venue: venueId });
    fail(error);
    return (data as string) || '';
  },
  async setSiteSlug(venueId: string, slug: string): Promise<string> {
    const { data, error } = await supabase.rpc('f5_set_site_slug', { p_venue: venueId, p_slug: slug });
    fail(error);
    return data as string;
  },
  async publicPage(slug: string, path: string): Promise<{ name: string; content: PageContent } | null> {
    if (!isSupabaseConfigured) return null;
    const { data, error } = await supabase.rpc('f5_public_page', { p_slug: slug, p_path: path });
    return error ? null : data;
  },
};
