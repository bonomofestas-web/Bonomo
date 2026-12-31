// Central de Gestão > Site: todas as páginas públicas da F5, com prévia, link para abrir e copiar.
import React from 'react';
import { Copy, ExternalLink } from 'lucide-react';
import { toast } from 'sonner';
import { APP_ORIGIN } from '../../../utils/siteHost';
import { BIO_PAGES, SITE_ORIGIN, SITE_PAGES, type SitePageInfo } from '../../../utils/sitePages';
import { LEGAL_PAGES } from '../../public/legalText';
import { card, iconBtn, label, muted } from './platformUi';

const WIDTH = 320, HEIGHT = 200, VIEW = 1280;

const copy = (url: string) => void navigator.clipboard.writeText(url).then(() => toast.success('Link copiado.')).catch(() => toast.error('Não foi possível copiar.'));

const Actions: React.FC<{ url: string }> = ({ url }) => (
  <span style={{ display: 'inline-flex', gap: 6, flexShrink: 0 }}>
    <button type="button" style={iconBtn} title="Copiar link" aria-label={`Copiar ${url}`} onClick={() => copy(url)}><Copy size={14} /></button>
    <a style={iconBtn} href={url} target="_blank" rel="noreferrer" title="Abrir em outra aba" aria-label={`Abrir ${url}`}><ExternalLink size={14} /></a>
  </span>
);

const address = (url: string) => url.replace(/^https:\/\//, '').replace(/\/$/, '');

const PageCard: React.FC<{ page: SitePageInfo }> = ({ page }) => {
  const url = page.url || `${SITE_ORIGIN}${page.path}`;
  return (
    <div style={{ ...card, padding: 0, overflow: 'hidden', width: WIDTH }}>
      <a href={url} target="_blank" rel="noreferrer" aria-label={`Abrir ${page.title}`} style={{ display: 'block', width: WIDTH, height: HEIGHT, overflow: 'hidden', borderBottom: '1px solid var(--adm-border)', background: '#fff' }}>
        {/* mesma origem do sistema: a prévia mostra a página como está no ar */}
        <iframe src={page.preview || page.path} title={`Prévia: ${page.title}`} loading="lazy" tabIndex={-1} scrolling="no"
          style={{ width: VIEW, height: HEIGHT * (VIEW / WIDTH), border: 0, transform: `scale(${WIDTH / VIEW})`, transformOrigin: '0 0', pointerEvents: 'none' }} />
      </a>
      <div style={{ padding: 12, display: 'flex', gap: 8, alignItems: 'flex-start' }}>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontSize: '0.88rem', fontWeight: 800, color: 'var(--adm-text-title)' }}>{page.title}</div>
          <div style={muted}>{page.description}</div>
          <div style={{ ...muted, fontWeight: 700, wordBreak: 'break-all' }}>{address(url)}</div>
        </div>
        <Actions url={url} />
      </div>
    </div>
  );
};

const Links: React.FC<{ title: string; items: Array<{ title: string; url: string }> }> = ({ title, items }) => (
  <div style={card}>
    <div style={{ ...label, marginBottom: 6 }}>{title}</div>
    {items.map(i => (
      <div key={i.url} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '8px 0', borderTop: '1px solid var(--adm-border)' }}>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontSize: '0.84rem', fontWeight: 800, color: 'var(--adm-text-title)' }}>{i.title}</div>
          <div style={{ ...muted, wordBreak: 'break-all' }}>{address(i.url)}</div>
        </div>
        <Actions url={i.url} />
      </div>
    ))}
  </div>
);

export const PlatformSite: React.FC = () => (
  <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
    {([['Páginas do site', SITE_PAGES.filter(p => p.path !== '/conheca')], ['Link da bio', BIO_PAGES]] as Array<[string, SitePageInfo[]]>).map(([title, pages]) => (
      <div key={title}>
        <div style={{ ...label, marginBottom: 10 }}>{title} ({pages.length})</div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 14 }}>{pages.map(p => <PageCard key={p.path} page={p} />)}</div>
      </div>
    ))}
    <Links title="Sistema e outros endereços" items={[
      { title: 'Sistema (login)', url: APP_ORIGIN },
      { title: 'Atualizações', url: `${SITE_ORIGIN}/atualizacoes` },
      ...SITE_PAGES.filter(p => p.path === '/conheca').map(p => ({ title: 'Página principal (endereço alternativo)', url: `${SITE_ORIGIN}${p.path}` })),
    ]} />
    <Links title="Páginas jurídicas e de suporte" items={LEGAL_PAGES.map(p => ({ title: p.title, url: `${SITE_ORIGIN}/${p.id}` }))} />
  </div>
);
