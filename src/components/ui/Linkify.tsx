import React from 'react';

export const linkHref = (v: string) => (/^https?:\/\//i.test(v) ? v : `https://${v}`);

/** Texto com os endereços (http, https ou www.) clicáveis. */
export const Linkify: React.FC<{ text: string }> = ({ text }) => (
  <>
    {text.split(/((?:https?:\/\/|www\.)[^\s<>"']+)/gi).map((part, i) => {
      if (i % 2 === 0) return part;
      // pontuação colada no fim da frase não faz parte do endereço
      const tail = part.match(/[.,;:!?)\]]+$/)?.[0] || '';
      const url = part.slice(0, part.length - tail.length);
      return (
        <React.Fragment key={i}>
          <a href={linkHref(url)} target="_blank" rel="noopener noreferrer" onClick={e => e.stopPropagation()} style={{ color: 'var(--brand, #0284C7)', textDecoration: 'underline', overflowWrap: 'anywhere' }}>{url}</a>
          {tail}
        </React.Fragment>
      );
    })}
  </>
);
