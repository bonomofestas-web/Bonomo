import React, { useEffect, useState } from 'react';
import { privacyService, type LegalInfo } from '../../services/privacyService';
import { CompanyFooter } from './CompanyFooter';
import { LEGAL_PAGES, LEGAL_UPDATED, legalDocument, type LegalPage } from './legalText';

/** Páginas jurídicas públicas (/termos, /privacidade, /cookies...). Dados do responsável vêm da Central; sem eles, o texto usa o nome do sistema. */
export const LegalPages: React.FC<{ page: LegalPage }> = ({ page }) => {
  const [info, setInfo] = useState<LegalInfo | null | undefined>(undefined);
  const title = LEGAL_PAGES.find(p => p.id === page)?.title || 'Termos de Uso';
  useEffect(() => {
    document.title = `${title} | F5 System`;
    void privacyService.legalPublic().then(setInfo);
  }, [page, title]);

  const sections = info === undefined ? [] : legalDocument(page, info ?? { name: null, document: null, email: null, city: null, ready: false });
  return (
    <div style={{ minHeight: '100vh', background: '#0b0912', color: '#d8d4e2', fontFamily: 'system-ui, sans-serif' }}>
      <div style={{ maxWidth: 780, margin: '0 auto', padding: '48px 20px 80px' }}>
        <a href="/" style={{ color: '#9a94ad', fontSize: '0.85rem', textDecoration: 'none' }}>F5 System</a>
        <h1 style={{ color: '#fff', fontSize: '1.8rem', margin: '10px 0 4px' }}>{title}</h1>
        {info !== undefined && <div style={{ color: '#8f89a3', fontSize: '0.85rem', marginBottom: 28 }}>Vigência: {LEGAL_UPDATED}</div>}
        {info === undefined && <p>Carregando...</p>}
        {sections.map(s => (
          <section key={s.title} style={{ marginBottom: 26 }}>
            <h2 style={{ color: '#fff', fontSize: '1.05rem', margin: '0 0 8px' }}>{s.title}</h2>
            {s.paragraphs.map(p => <p key={p} style={{ lineHeight: 1.65, margin: '0 0 10px' }}>{p}</p>)}
            {s.items && <ul style={{ lineHeight: 1.65, paddingLeft: 20, margin: '0 0 10px' }}>{s.items.map(it => <li key={it}>{it}</li>)}</ul>}
          </section>
        ))}
        <div style={{ marginTop: 36, paddingTop: 16, borderTop: '1px solid #2a2638', fontSize: '0.85rem', display: 'flex', flexWrap: 'wrap', gap: '8px 16px' }}>
          {LEGAL_PAGES.map(p => <a key={p.id} href={`/${p.id}`} style={{ color: p.id === page ? '#fff' : '#9a94ad' }}>{p.title}</a>)}
        </div>
        {info !== undefined && <CompanyFooter info={info} style={{ marginTop: 18 }} />}
      </div>
    </div>
  );
};
