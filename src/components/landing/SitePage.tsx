import React, { useEffect } from 'react';
import { ArrowRight } from 'lucide-react';
import { CompanyFooter } from '../public/CompanyFooter';
import { applySeo } from '../../utils/seo';
import './landing.css';
import './pages.css';

/** Moldura das páginas públicas avulsas do site (sem login e sem acesso ao banco). */
export const SitePage: React.FC<{ title: string; description: string; path: string; className?: string; cta: string; onCta: () => void; logo?: React.ReactNode; children: React.ReactNode }> = ({ title, description, path, className, cta, onCta, logo = <img src="/f5_logo.webp" alt="F5 System" />, children }) => {
  useEffect(() => {
    applySeo({ title: `${title} | F5 System`, description, path });
    document.querySelector('meta[name="viewport"]')?.setAttribute('content', 'width=device-width, initial-scale=1.0, viewport-fit=cover');
  }, [title, description, path]);
  return (
    <div className={`lp ${className || ''}`}>
      <nav className="lp-nav">
        <div className="lp-wrap">
          {logo}
          <button type="button" className="lp-btn is-small" onClick={onCta}>{cta} <ArrowRight size={15} /></button>
        </div>
      </nav>
      <main>{children}</main>
      <footer className="lp-footer">
        <div className="lp-wrap">
          {logo}
          <small><a href="/termos" style={{ color: 'inherit' }}>Termos de Uso</a><a href="/privacidade" style={{ color: 'inherit' }}>Política de Privacidade</a></small>
          <CompanyFooter className="lp-company" style={{ fontSize: '0.64rem', color: '#566074' }} />
        </div>
      </footer>
    </div>
  );
};

export const Title: React.FC<{ eyebrow: string; title: string; accent?: string; text?: string }> = ({ eyebrow, title, accent, text }) => (
  <header className="lp-head">
    <span className="lp-eyebrow">{eyebrow}</span>
    <h2>{title}{accent && <> <span>{accent}</span></>}</h2>
    {text && <p>{text}</p>}
  </header>
);
