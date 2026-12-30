// Marca própria do workspace (tela de login, cor e logo). Leitura e gravação só pelas funções do banco.
import { useEffect, useState } from 'react';
import { supabase, isSupabaseConfigured } from '../lib/supabase';

export interface BrandVenue { name: string; logoUrl?: string; logoBackground?: 'dark' | 'light' | 'auto' }
export interface Branding {
  enabled: boolean; slug: string; logoMode: 'custom' | 'venues'; logoUrl: string; accentColor: string; headline: string; backgroundColor?: string;
  images: string[]; name: string; venues: BrandVenue[]; allowed?: boolean; canEdit?: boolean;
}

const fromRow = (r: any): Branding => ({
  enabled: Boolean(r.enabled), slug: r.slug || '', logoMode: r.logo_mode === 'custom' ? 'custom' : 'venues',
  logoUrl: r.logo_url || '', accentColor: r.accent_color || '', headline: r.headline || '', backgroundColor: r.background_color || '',
  images: Array.isArray(r.images) ? r.images : [], name: r.name || '',
  venues: (r.venues || []).map((v: any) => ({ name: v.name, logoUrl: v.logo_url || undefined, logoBackground: v.logo_background || undefined })),
  allowed: r.allowed, canEdit: r.can_edit,
});

/** Endereço da marca: empresa.app.sistemaf5.com.br, ou ?marca=empresa para conferir antes de o endereço existir. */
export const brandSlugFromLocation = (host: string, search: string): string =>
  host.match(/^([a-z0-9-]+)\.app\.sistemaf5\.com\.br$/i)?.[1]?.toLowerCase() || new URLSearchParams(search).get('marca')?.toLowerCase() || '';

/** Prévia da tela de login em outra aba: lê o rascunho deste navegador, mesmo antes de salvar. */
export const BRAND_PREVIEW_PATH = '/previa-login';
const PREVIEW_KEY = 'f5_brand_preview';
export const openLoginPreview = (draft: Branding) => {
  localStorage.setItem(PREVIEW_KEY, JSON.stringify(draft));
  window.open(BRAND_PREVIEW_PATH, '_blank');
};
export const isLoginPreview = () => window.location.pathname.replace(/\/+$/, '') === BRAND_PREVIEW_PATH;
export const loginPreviewDraft = (): Branding | null => {
  try { return JSON.parse(localStorage.getItem(PREVIEW_KEY) || 'null'); } catch { return null; }
};

export const brandingService = {
  async forLogin(slug: string): Promise<Branding | null> {
    if (!isSupabaseConfigured) return null;
    const { data, error } = await supabase.rpc('f5_login_brand', { p_slug: slug });
    return !error && data ? fromRow(data) : null;
  },
  async mine(): Promise<Branding | null> {
    if (!isSupabaseConfigured) return null;
    const { data, error } = await supabase.rpc('f5_my_branding');
    return !error && data ? fromRow(data) : null;
  },
  async save(b: Branding): Promise<Branding> {
    const { data, error } = await supabase.rpc('f5_save_branding', {
      p: { enabled: b.enabled, slug: b.slug, logo_mode: b.logoMode, logo_url: b.logoUrl, accent_color: b.accentColor, headline: b.headline, images: b.images, background_color: b.backgroundColor || '' },
    });
    if (error) throw new Error(error.message);
    window.dispatchEvent(new Event('f5-branding-changed'));
    return fromRow(data);
  },
};

/** Marca ligada do workspace aberto, para a cor e a logo dentro do sistema. */
export const useMyBranding = (masterId?: string | null): Branding | null => {
  const [brand, setBrand] = useState<Branding | null>(null);
  useEffect(() => {
    let alive = true;
    const load = () => void brandingService.mine().then(b => { if (alive) setBrand(b?.allowed && b.enabled ? b : null); });
    setBrand(null);
    if (masterId) load();
    window.addEventListener('f5-branding-changed', load);
    return () => { alive = false; window.removeEventListener('f5-branding-changed', load); };
  }, [masterId]);
  return brand;
};

/** Texto legível sobre a cor escolhida. */
export const textOn = (hex: string): string => {
  const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));
  return r * 0.299 + g * 0.587 + b * 0.114 > 160 ? '#0B1526' : '#FFFFFF';
};

/** Variáveis de cor do sistema quando o workspace tem cor própria. Sem ela, tudo segue no azul padrão. */
export const brandCss = (hex: string): string => {
  if (!/^#[0-9a-f]{6}$/i.test(hex)) return '';
  const rgb = (h: string) => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16)).join(', ');
  const mix = (h: string, to: number, p: number) => '#' + [1, 3, 5].map(i => Math.round(parseInt(h.slice(i, i + 2), 16) * (1 - p) + to * p).toString(16).padStart(2, '0')).join('');
  const vars = (c: string, light: string) => `--brand: ${c}; --brand-dark: ${mix(c, 0, 0.18)}; --brand-light: ${light}; --brand-rgb: ${rgb(c)}; --brand-on: ${textOn(c)};`;
  const adm = (c: string) => `--adm-accent: ${c}; --adm-accent-gradient: ${c}; --adm-accent-hover: ${mix(c, 0, 0.18)}; --adm-accent-bg: rgba(${rgb(c)}, 0.14);`;
  // No tema claro, cores muito claras escurecem um pouco para o texto continuar legível.
  const day = textOn(hex) === '#FFFFFF' ? hex : mix(hex, 0, 0.22);
  return `:root { ${vars(hex, mix(hex, 255, 0.22))} } .admin-theme-dark { ${adm(hex)} } .admin-theme-light { ${vars(day, day)} ${adm(day)} }`;
};
