import React, { useEffect, useRef, useState } from 'react';

/**
 * PDF desenhado pelo próprio sistema (pdf.js): não depende do leitor do navegador, que bloqueava o arquivo dentro da tela
 * em alguns aparelhos. A biblioteca só é baixada quando um PDF é aberto.
 */
export const PdfPages: React.FC<{ url: string; title: string }> = ({ url, title }) => {
  const box = useRef<HTMLDivElement | null>(null);
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading');

  useEffect(() => {
    let cancelled = false;
    let task: { destroy: () => Promise<void> } | null = null;
    setState('loading');
    const el = box.current;
    if (el) el.innerHTML = '';
    void (async () => {
      try {
        const [pdfjs, worker] = await Promise.all([import('pdfjs-dist/legacy/build/pdf.mjs'), import('pdfjs-dist/legacy/build/pdf.worker.min.mjs?url')]);
        pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
        const loading = pdfjs.getDocument({ url, isEvalSupported: false });
        task = loading;
        const doc = await loading.promise;
        const width = Math.max(280, (el?.clientWidth || 800) - 24);
        for (let n = 1; n <= doc.numPages && !cancelled && el; n++) {
          const page = await doc.getPage(n);
          const scale = width / page.getViewport({ scale: 1 }).width;
          const viewport = page.getViewport({ scale: scale * Math.min(2, window.devicePixelRatio || 1) });
          const canvas = document.createElement('canvas');
          canvas.width = viewport.width;
          canvas.height = viewport.height;
          canvas.setAttribute('aria-label', `${title}, página ${n}`);
          canvas.style.cssText = `width:${width}px;max-width:100%;display:block;margin:0 auto 12px;background:#fff;box-shadow:0 1px 6px rgba(0,0,0,.18)`;
          el.appendChild(canvas);
          await page.render({ canvasContext: canvas.getContext('2d')!, viewport }).promise;
          if (!cancelled) setState('ready');
        }
      } catch (e) {
        console.error('[pdf]', e);
        if (!cancelled) setState('error');
      }
    })();
    return () => { cancelled = true; void task?.destroy(); };
  }, [url, title]);

  return (
    <div style={{ height: '100%', overflow: 'auto', padding: 12, boxSizing: 'border-box' }}>
      {state === 'loading' && <div style={{ padding: 24, textAlign: 'center', fontSize: '0.8rem', color: 'var(--adm-text-muted)' }}>Carregando documento...</div>}
      {state === 'error' && (
        <div style={{ padding: 24, textAlign: 'center', fontSize: '0.8rem', color: 'var(--adm-text-muted)' }}>
          Não foi possível mostrar o documento aqui. <a href={url} target="_blank" rel="noopener noreferrer" style={{ color: 'var(--adm-accent)', fontWeight: 800 }}>Abrir em nova aba</a>
        </div>
      )}
      <div ref={box} />
    </div>
  );
};
