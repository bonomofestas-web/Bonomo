import React from 'react';
import { Compass } from 'lucide-react';

/** Link que não existe (nem aplicativo de aniversariante, nem convite, nem página do sistema): tela neutra do F5, sem marca de nenhuma casa. */
export const PageNotFoundView: React.FC = () => (
  <div style={{ minHeight: '100vh', background: '#070b13', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 24, fontFamily: "'Plus Jakarta Sans', 'Inter', sans-serif", color: '#fff' }}>
    <div style={{ maxWidth: 440, width: '100%', textAlign: 'center', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 18 }}>
      <img src="/f5_logo.webp" alt="F5 System" style={{ height: 34 }} />
      <div style={{ width: 64, height: 64, borderRadius: 20, background: 'rgba(16,168,220,.12)', color: '#10a8dc', display: 'grid', placeItems: 'center' }}><Compass size={30} /></div>
      <div>
        <h1 style={{ margin: '0 0 8px', fontSize: '1.6rem', fontWeight: 800, letterSpacing: '-.02em' }}>Página não encontrada</h1>
        <p style={{ margin: 0, color: '#8494ac', lineHeight: 1.6, fontSize: '.95rem' }}>O endereço que você abriu não existe ou foi desativado. Confira o link ou volte para o início.</p>
      </div>
      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', justifyContent: 'center' }}>
        <a href="/" style={{ padding: '12px 22px', borderRadius: 12, background: 'linear-gradient(120deg,#10a8dc,#57bcbb)', color: '#04121c', fontWeight: 800, textDecoration: 'none', fontSize: '.9rem' }}>Voltar ao início</a>
        <a href="/conheca" style={{ padding: '12px 22px', borderRadius: 12, border: '1px solid rgba(255,255,255,.18)', color: '#cbd5e1', fontWeight: 700, textDecoration: 'none', fontSize: '.9rem' }}>Conhecer o F5</a>
      </div>
    </div>
  </div>
);

export default PageNotFoundView;
