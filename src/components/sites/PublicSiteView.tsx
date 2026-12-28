// Página publicada, aberta por qualquer visitante.
import React, { useEffect, useState } from 'react';
import { MessageCircle } from 'lucide-react';
import { landingService } from '../../services/landingService';
import { PageRenderer } from './PageRenderer';
import { normalize } from './model';
import type { Device, PageContent } from './model';

const deviceNow = (): Device => (window.innerWidth <= 640 ? 'mobile' : window.innerWidth <= 1024 ? 'tablet' : 'desktop');

export const PublicSiteView: React.FC<{ slug: string; path: string }> = ({ slug, path }) => {
  const [content, setContent] = useState<PageContent | null | undefined>(undefined);
  const [device, setDevice] = useState<Device>(deviceNow);

  useEffect(() => {
    void landingService.publicPage(slug, path).then(found => {
      setContent(found ? normalize(found.content) : null);
      if (!found) return;
      document.title = found.content.settings.title || found.name;
      let meta = document.querySelector<HTMLMetaElement>('meta[name="description"]');
      if (!meta) { meta = document.createElement('meta'); meta.name = 'description'; document.head.appendChild(meta); }
      meta.content = found.content.settings.description;
    });
  }, [slug, path]);
  useEffect(() => {
    const onResize = () => setDevice(deviceNow());
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  if (content === undefined) return <div style={{ minHeight: '100vh', background: '#fff' }} />;
  if (!content) return <div style={{ minHeight: '100vh', display: 'grid', placeItems: 'center', background: '#fff', color: '#475569', fontFamily: 'sans-serif', padding: 24, textAlign: 'center' }}>Esta página não está no ar.</div>;
  const whatsapp = content.settings.whatsapp.replace(/\D/g, '');
  return (
    // o app trava a rolagem do corpo; a página rola aqui dentro
    <div style={{ position: 'fixed', inset: 0, overflowY: 'auto', scrollBehavior: 'smooth', background: content.settings.background }}>
      <PageRenderer content={content} device={device} />
      {whatsapp.length >= 10 && (
        <a href={`https://wa.me/${whatsapp.startsWith('55') ? whatsapp : `55${whatsapp}`}`} target="_blank" rel="noopener noreferrer" aria-label="Falar no WhatsApp"
          style={{ position: 'fixed', right: 18, bottom: 18, width: 56, height: 56, borderRadius: '50%', background: '#25D366', color: '#fff', display: 'grid', placeItems: 'center', boxShadow: '0 10px 25px rgba(2,6,23,.3)' }}>
          <MessageCircle size={28} />
        </a>
      )}
    </div>
  );
};
