// Site e páginas: escolhe o negócio, vê as páginas dele e entra no modo construção.
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Copy, ExternalLink, Eye, FilePlus2, LayoutTemplate, Loader2, Pencil, Sparkles, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { useAdminState } from '../../context/AdminStateContext';
import { landingService, type LandingPage } from '../../services/landingService';
import { isEventsSegment, isModuleEnabled } from '../../utils/entitlements';
import { previewUrl, siteAddress } from './address';
import { NewPageWizard, VenueLogo, type WizardVenue } from './NewPageWizard';
import { SiteBuilder } from './SiteBuilder';
import { Thumb } from './Thumb';
import type { PageContent } from './model';

const muted: React.CSSProperties = { color: 'var(--adm-text-muted)', fontSize: '0.8rem', margin: 0 };

export const SitesView: React.FC = () => {
  // `venues` do contexto já vem limitado ao workspace aberto
  const { scopedMasterId, venues: allowedVenues, sources, activeVenueId, entitlements } = useAdminState();
  const [pages, setPages] = useState<LandingPage[] | null>(null);
  const [sites, setSites] = useState<Record<string, string>>({});
  const [drafts, setDrafts] = useState<Record<string, PageContent>>({});
  const [picked, setPicked] = useState('');
  const [creating, setCreating] = useState(false);
  const [open, setOpen] = useState<{ page: LandingPage; content: PageContent } | null>(null);
  const limit: number | null = entitlements?.limits?.pages_per_venue ?? null;
  const allowed = isModuleEnabled(entitlements, 'sites');

  const formsOf = useCallback((venueId: string) => sources.filter(s => s.type === 'form' && s.venueId === venueId && s.slug && s.status === 'active').map(s => ({ slug: s.slug as string, name: s.name })), [sources]);
  const venues: WizardVenue[] = useMemo(() => allowedVenues
    .filter(v => !activeVenueId || activeVenueId === 'all' || activeVenueId === 'multi' || v.id === activeVenueId)
    .map(v => ({
      id: v.id, name: v.name, logoUrl: v.logoUrl, logoBackground: v.logoBackground,
      brand: { name: v.name, logoUrl: v.logoUrl, address: v.address, phone: v.phone, formSlug: formsOf(v.id)[0]?.slug },
    })), [allowedVenues, activeVenueId, formsOf]);
  const venueId = venues.some(v => v.id === picked) ? picked : venues[0]?.id || '';

  const load = useCallback(() => {
    if (!scopedMasterId) return;
    void landingService.list(scopedMasterId).then(setPages).catch(() => { setPages([]); toast.error('Não foi possível carregar as páginas.'); });
    void landingService.sites(scopedMasterId).then(setSites).catch(() => undefined);
  }, [scopedMasterId]);
  useEffect(() => { setPages(null); setSites({}); setOpen(null); load(); }, [load]);
  // o Fiore pode criar ou começar uma página a qualquer momento: a lista se atualiza sozinha
  useEffect(() => {
    if (!scopedMasterId || open || !allowed) return;
    const t = window.setInterval(() => { if (!document.hidden) void landingService.list(scopedMasterId).then(setPages).catch(() => undefined); }, 12_000);
    return () => window.clearInterval(t);
  }, [scopedMasterId, open, allowed]);
  useEffect(() => {
    if (!scopedMasterId || !venueId || open) return;
    void landingService.drafts(scopedMasterId, venueId).then(d => setDrafts(old => ({ ...old, ...d }))).catch(() => undefined);
  }, [scopedMasterId, venueId, open, pages]);

  const list = (pages || []).filter(p => p.venueId === venueId);
  const full = limit !== null && list.length >= limit;
  const slug = sites[venueId] || '';

  const openPage = async (page: LandingPage) => {
    try { setOpen({ page, content: await landingService.draft(page.id) }); }
    catch { toast.error('Não foi possível abrir a página.'); }
  };
  const removePage = async (page: LandingPage) => {
    if (!window.confirm(`Apagar a página "${page.name}"? Ela sai do ar e não dá para recuperar.`)) return;
    try { await landingService.remove(page.id); setPages(all => (all || []).filter(p => p.id !== page.id)); }
    catch (e) { toast.error(e instanceof Error ? e.message : 'Não foi possível apagar.'); }
  };
  const newButton = (
    <button type="button" className="f5b-btn is-primary" disabled={!allowed || !venueId || full} title={full ? 'Limite do plano atingido' : undefined} onClick={() => setCreating(true)}><FilePlus2 size={15} /> Criar nova página</button>
  );

  return (
    <div style={{ padding: 18, display: 'flex', flexDirection: 'column', gap: 16, maxWidth: 1200, width: '100%', margin: '0 auto', boxSizing: 'border-box', fontSize: '0.82rem' }}>
      <div style={{ display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap' }}>
        <div style={{ flex: 1, minWidth: 220 }}>
          <h1 style={{ margin: 0, fontSize: '1.15rem', color: 'var(--adm-text-title)' }}>Site e páginas</h1>
          <p style={muted}>Escolha o negócio para ver e criar as páginas dele.</p>
        </div>
        {limit !== null && venueId && <span style={muted}>{list.length} de {limit} página(s)</span>}
        {newButton}
      </div>

      {!allowed && <p style={{ ...muted, color: '#F59E0B', fontWeight: 700 }}>Site e páginas ainda não está liberado para este plano.</p>}

      <div role="tablist" aria-label="Negócio" style={{ display: 'flex', gap: 10, overflowX: 'auto', paddingBottom: 2 }}>
        {venues.map(v => (
          <button key={v.id} type="button" role="tab" aria-selected={v.id === venueId} onClick={() => setPicked(v.id)}
            style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '8px 14px 8px 8px', borderRadius: 12, cursor: 'pointer', fontFamily: 'inherit', fontWeight: 800, whiteSpace: 'nowrap', color: 'var(--adm-text-title)', border: `2px solid ${v.id === venueId ? 'var(--adm-accent)' : 'var(--adm-border)'}`, background: v.id === venueId ? 'var(--adm-accent-bg)' : 'var(--adm-bg-card)' }}>
            <VenueLogo venue={v} size={34} />{v.name}
          </button>
        ))}
      </div>

      {slug && <p style={muted}>Endereço deste negócio: <strong style={{ color: 'var(--adm-text-title)' }}>{siteAddress(slug)}</strong></p>}

      {pages === null ? <div style={{ textAlign: 'center', padding: 40 }}><Loader2 size={22} className="animate-spin" /></div>
        : list.length === 0 ? (
          <div style={{ border: '2px dashed var(--adm-border)', borderRadius: 18, padding: '64px 20px', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 12, textAlign: 'center' }}>
            <LayoutTemplate size={44} color="var(--adm-text-muted)" />
            <strong style={{ color: 'var(--adm-text-title)', fontSize: '1rem' }}>Este negócio ainda não tem página</strong>
            <p style={muted}>Escolha um estilo pronto e deixe com a sua cara em poucos minutos.</p>
            {newButton}
          </div>
        ) : (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(300px, 1fr))', gap: 16 }}>
            {list.map(p => (
              <article key={p.id} style={{ background: 'var(--adm-bg-card)', border: p.builder === 'fiore' ? '2px solid #7C3AED' : '1px solid var(--adm-border)', boxShadow: p.builder === 'fiore' ? '0 0 0 4px rgba(124,58,237,.18)' : undefined, borderRadius: 16, overflow: 'hidden', display: 'flex', flexDirection: 'column' }}>
                <button type="button" aria-label={`Editar ${p.name}`} onClick={() => void openPage(p)} style={{ padding: 0, border: 'none', borderBottom: '1px solid var(--adm-border)', cursor: 'pointer', background: '#fff', display: 'block' }}>
                  {drafts[p.id] ? <Thumb content={drafts[p.id]} height={220} /> : <div style={{ height: 220, display: 'grid', placeItems: 'center' }}><Loader2 size={18} className="animate-spin" /></div>}
                </button>
                <div style={{ padding: 14, display: 'flex', flexDirection: 'column', gap: 10 }}>
                  <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                    <strong style={{ flex: 1, color: 'var(--adm-text-title)' }}>{p.name}</strong>
                    {p.builder === 'fiore' && <span style={{ fontSize: '0.7rem', fontWeight: 800, padding: '3px 8px', borderRadius: 999, background: '#7C3AED', color: '#fff', display: 'inline-flex', alignItems: 'center', gap: 5 }}><Sparkles size={11} /> Fiore construindo</span>}
                    <span style={{ fontSize: '0.7rem', fontWeight: 800, padding: '3px 8px', borderRadius: 999, background: p.publishedAt ? 'rgba(16,185,129,0.15)' : 'var(--adm-bg-input)', color: p.publishedAt ? '#10B981' : 'var(--adm-text-muted)' }}>{p.publishedAt ? 'No ar' : 'Rascunho'}</span>
                  </div>
                  <span style={muted}>{slug ? siteAddress(slug, p.path) : p.path ? `/${p.path}` : 'Página inicial'}</span>
                  <div style={{ display: 'flex', gap: 8 }}>
                    <button type="button" className="f5b-btn" style={{ flex: 1 }} onClick={() => void openPage(p)}>{p.builder === 'fiore' ? <><Eye size={13} /> Acompanhar</> : <><Pencil size={13} /> Editar</>}</button>
                    {p.publishedAt && slug && (
                      <>
                        <button type="button" className="f5b-btn" aria-label="Copiar endereço" title="Copiar endereço" onClick={() => { void navigator.clipboard?.writeText(previewUrl(slug, p.path)); toast.success('Link copiado.'); }}><Copy size={13} /></button>
                        <a className="f5b-btn" aria-label="Abrir página" title="Abrir página" href={previewUrl(slug, p.path)} target="_blank" rel="noopener noreferrer"><ExternalLink size={13} /></a>
                      </>
                    )}
                    <button type="button" className="f5b-btn" aria-label="Apagar página" title="Apagar página" onClick={() => void removePage(p)}><Trash2 size={13} /></button>
                  </div>
                </div>
              </article>
            ))}
          </div>
        )}

      {creating && scopedMasterId && (
        <NewPageWizard masterId={scopedMasterId} venues={venues} initialVenueId={venueId} events={isEventsSegment(entitlements)} pages={pages || []} sites={sites} limit={limit}
          onClose={() => setCreating(false)}
          onCreated={(page, content, address) => {
            setSites(all => ({ ...all, [page.venueId]: address }));
            setPages(all => [...(all || []), page]);
            setDrafts(all => ({ ...all, [page.id]: content }));
            setPicked(page.venueId);
            setCreating(false);
            setOpen({ page, content });
          }} />
      )}

      {open && scopedMasterId && (
        <SiteBuilder page={open.page} initial={open.content} masterId={scopedMasterId} publicUrl={sites[open.page.venueId] ? previewUrl(sites[open.page.venueId], open.page.path) : ''} forms={formsOf(open.page.venueId)}
          onClose={() => { setOpen(null); load(); }}
          onChanged={patch => { setOpen(o => (o ? { ...o, page: { ...o.page, ...patch } } : o)); setPages(all => (all || []).map(p => (p.id === open.page.id ? { ...p, ...patch } : p))); }} />
      )}
    </div>
  );
};

export default SitesView;
