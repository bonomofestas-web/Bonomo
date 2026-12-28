// Topo da confirmação (comprovante e prévia da configuração): imagem composta, logo e textos nos dois modelos.
import React from 'react';
import { SmartVenueLogo } from '../../common/SmartVenueLogo';
import { AdaptiveLogo } from './AdaptiveLogo';
import { RECEIPT_SIZE, type ReceiptLayout } from '../../../utils/receiptBanner';

interface Props {
  banner: string;
  layout: ReceiptLayout;
  /** Cor dos textos sobre a imagem. */
  ink: string;
  background: string;
  accent: string;
  /** Fonte escolhida para o nome do compromisso. */
  titleClass?: string;
  venueName: string;
  title: string;
  status: string;
  logo?: string;
  logoBackground?: 'auto' | 'dark' | 'light';
  logoBox: boolean;
  /** 1 no comprovante; menor na prévia. */
  scale?: number;
}

export const ReceiptTop: React.FC<Props> = ({ banner, layout, ink, background, accent, titleClass, venueName, title, status, logo, logoBackground, logoBox, scale = 1 }) => {
  const px = (n: number) => Math.round(n * scale);
  const size = layout === 'center' ? 104 : 60;
  const mark = logoBox || !logo
    ? <SmartVenueLogo src={logo} alt={venueName} background={logoBackground} size={px(size)} borderRadius={px(size * 0.22)} />
    : <AdaptiveLogo src={logo} alt={venueName} background={logoBackground} bg={background} ink={ink} maxWidth={px(layout === 'center' ? 220 : 130)} maxHeight={px(layout === 'center' ? 130 : 60)} />;
  const titleSize = px(title.length > 20 ? 23 : 31);
  const { w, h } = RECEIPT_SIZE[layout];
  return (
    <div style={{ position: 'relative', width: '100%', aspectRatio: `${w} / ${h}`, flexShrink: 0, background, color: ink, overflow: 'hidden' }}>
      {banner && <img src={banner} alt="" style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', display: 'block' }} />}
      {layout === 'center' ? (
        <>
          <div style={{ position: 'absolute', left: 0, right: 0, top: 0, height: '68%', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>{mark}</div>
          <div style={{ position: 'absolute', left: px(32), right: px(32), bottom: 0, textAlign: 'center' }}>
            <div style={{ fontSize: px(15), fontWeight: 800, lineHeight: 1.4, opacity: 0.85 }}>{venueName}</div>
            <div className={titleClass} style={{ fontSize: titleSize, fontWeight: 800, lineHeight: 1.25 }}>{title}</div>
            <div style={{ fontSize: px(14), fontWeight: 700, lineHeight: 1.5, color: accent }}>{status}</div>
          </div>
        </>
      ) : (
        <>
          <div style={{ position: 'absolute', left: px(28), top: px(22), display: 'flex', alignItems: 'center', gap: px(12), maxWidth: '62%' }}>
            {mark}
            <div style={{ fontSize: px(15), fontWeight: 800, lineHeight: 1.3 }}>{venueName}</div>
          </div>
          <div style={{ position: 'absolute', left: px(28), bottom: px(38), maxWidth: '58%' }}>
            <div className={titleClass} style={{ fontSize: titleSize, fontWeight: 800, lineHeight: 1.25 }}>{title}</div>
            <div style={{ fontSize: px(14), fontWeight: 700, lineHeight: 1.5, color: status === 'Pendente de registro' ? accent : 'inherit', opacity: 0.9 }}>{status}</div>
          </div>
        </>
      )}
    </div>
  );
};
