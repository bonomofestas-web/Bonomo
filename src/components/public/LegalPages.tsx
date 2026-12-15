import React, { useEffect, useState } from 'react';
import { privacyService, type LegalInfo } from '../../services/privacyService';
import { LEGAL_UPDATED, privacyPolicy, termsOfUse } from './legalText';

/** /termos e /privacidade: páginas públicas. Sem os dados do responsável preenchidos na Central, nada é publicado. */
export const LegalPages: React.FC<{ page: 'termos' | 'privacidade' }> = ({ page }) => {
  const [info, setInfo] = useState<LegalInfo | null | undefined>(undefined);
  useEffect(() => {
    document.title = page === 'termos' ? 'Termos de Uso | F5 System' : 'Política de Privacidade | F5 System';
    void privacyService.legalPublic().then(setInfo);
  }, [page]);

  const sections = info?.ready ? (page === 'termos' ? termsOfUse(info) : privacyPolicy(info)) : [];
  return (
    <div style={{ minHeight: '100vh', background: '#0b0912', color: '#d8d4e2', fontFamily: 'system-ui, sans-serif' }}>
      <div style={{ maxWidth: 780, margin: '0 auto', padding: '48px 20px 80px' }}>
        <a href="/" style={{ color: '#9a94ad', fontSize: '0.85rem', textDecoration: 'none' }}>F5 System</a>
        <h1 style={{ color: '#fff', fontSize: '1.8rem', margin: '10px 0 4px' }}>{page === 'termos' ? 'Termos de Uso' : 'Política de Privacidade'}</h1>
        {info?.ready && <div style={{ color: '#8f89a3', fontSize: '0.85rem', marginBottom: 28 }}>Vigência: {LEGAL_UPDATED}</div>}
        {info === undefined && <p>Carregando...</p>}
        {info !== undefined && !info?.ready && (
          <p style={{ color: '#b8b2c9' }}>Este documento ainda não está disponível. Estamos concluindo as informações do responsável. Volte em breve.</p>
        )}
        {sections.map(s => (
          <section key={s.title} style={{ marginBottom: 26 }}>
            <h2 style={{ color: '#fff', fontSize: '1.05rem', margin: '0 0 8px' }}>{s.title}</h2>
            {s.paragraphs.map(p => <p key={p} style={{ lineHeight: 1.65, margin: '0 0 10px' }}>{p}</p>)}
            {s.items && <ul style={{ lineHeight: 1.65, paddingLeft: 20, margin: '0 0 10px' }}>{s.items.map(it => <li key={it}>{it}</li>)}</ul>}
          </section>
        ))}
        <div style={{ marginTop: 36, paddingTop: 16, borderTop: '1px solid #2a2638', fontSize: '0.85rem' }}>
          <a href="/termos" style={{ color: '#9a94ad', marginRight: 16 }}>Termos de Uso</a>
          <a href="/privacidade" style={{ color: '#9a94ad' }}>Política de Privacidade</a>
        </div>
      </div>
    </div>
  );
};
