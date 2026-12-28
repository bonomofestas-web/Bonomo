// Miniatura fiel: a própria página, desenhada em tamanho de computador e reduzida.
import React, { useEffect, useRef, useState } from 'react';
import { PageRenderer } from './PageRenderer';
import type { Device, PageContent } from './model';

const WIDTH: Record<Device, number> = { desktop: 1200, tablet: 820, mobile: 390 };

export const Thumb: React.FC<{ content: PageContent; height: number; device?: Device; scroll?: boolean }> = ({ content, height, device = 'desktop', scroll }) => {
  const box = useRef<HTMLDivElement>(null);
  const sheet = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ scale: 0, full: 0 });
  useEffect(() => {
    const measure = () => {
      if (!box.current || !sheet.current) return;
      const scale = Math.min(1, box.current.clientWidth / WIDTH[device]);
      setSize({ scale, full: sheet.current.offsetHeight * scale });
    };
    measure();
    const watch = new ResizeObserver(measure);
    if (box.current) watch.observe(box.current);
    if (sheet.current) watch.observe(sheet.current);
    return () => watch.disconnect();
  }, [device, content]);
  useEffect(() => { box.current?.scrollTo({ top: 0 }); }, [content, device]);

  return (
    <div ref={box} style={{ height, width: '100%', overflowY: scroll ? 'auto' : 'hidden', overflowX: 'hidden', background: content.settings.background }}>
      <div style={{ height: size.full, overflow: 'hidden', position: 'relative' }} aria-hidden>
        <div ref={sheet} style={{ width: WIDTH[device], position: 'absolute', top: 0, left: '50%', transformOrigin: 'top center', transform: `translateX(-50%) scale(${size.scale})`, pointerEvents: 'none', visibility: size.scale ? 'visible' : 'hidden' }}>
          <PageRenderer content={content} device={device} frozen />
        </div>
      </div>
    </div>
  );
};
