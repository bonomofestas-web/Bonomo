// Capa de um marco da Agenda (festa ou agendamento): a ilustração fica à direita sobre a cor do próprio fundo,
// então a mesma imagem serve em qualquer largura. Nome, idade, data e categoria são sempre escritos aqui.
import React from 'react';
import { Baby, Briefcase, Cake, Crown, Gem, GraduationCap, PartyPopper, ToyBrick } from 'lucide-react';
import { SmartVenueLogo } from '../../common/SmartVenueLogo';
import type { BannerLook } from './agendaLook';
import { CARD_FONTS } from './cardFonts';
import { AdaptiveLogo, BandLogo } from './AdaptiveLogo';
import { artOf, coverById, partyCover, themeOf, zoomStyle, type CoverValue, type PartyTheme } from './coverCatalog';

export { shuffleCovers } from './coverCatalog';

const ICONS: Record<PartyTheme, React.ElementType> = { quinze: Crown, wedding: Gem, baby: Baby, kids: ToyBrick, birthday: Cake, graduation: GraduationCap, corporate: Briefcase, party: PartyPopper };
/** Ícone do tipo de festa (Mês, listas e painel). */
export const partyIcon = (title: string, type?: string): React.ElementType => ICONS[themeOf(`${type || ''} ${title}`)];

export interface BannerProps {
  title: string;
  type?: string;
  line?: string;
  date?: string;
  height?: number;
  /** Capa escolhida; vazio usa a automática. */
  cover?: CoverValue | null;
  /** Capa automática de um agendamento ou prazo. Sem ela, é uma festa. */
  auto?: string;
  /** Fotos e selos mostrados abaixo da linha. */
  footer?: React.ReactNode;
  onClick?: () => void;
  style?: React.CSSProperties;
  /** Personalização do tipo de agendamento (fundo, véu e logo). */
  look?: BannerLook;
}

export const PartyBanner: React.FC<BannerProps> = ({ title, type, line, date, height = 96, cover, auto, footer, onClick, style, look }) => {
  const fallback = auto ? coverById(auto) || coverById('padrao')! : partyCover(title, type);
  const chosen = artOf(cover, fallback);
  const { src, focus, x, word: artWord } = chosen;
  const bg = look?.tone?.bg || chosen.bg;
  const ink = look?.tone?.ink || chosen.ink;
  const small = height < 60;
  const age = auto ? undefined : /(\d{1,3})\s*anos/i.exec(title)?.[1];
  // palavra grande, sempre numa linha: a idade, "Casamento" nas festas e a categoria nos agendamentos
  const bigWord = small ? undefined : age ? `${age} anos` : auto ? artWord || (type && type.length <= 14 ? type : undefined) : themeOf(`${type || ''} ${title}`) === 'wedding' ? 'Casamento' : undefined;
  // largura fixa da imagem: festas e agendamentos, grandes ou compactos, ficam alinhados
  const wide = height >= 90;
  const artW = wide ? 266 : height * 1.9;
  const art = `min(${artW}px, 58%)`;
  const side = `calc(${art} - 14px)`;
  const wordSize = wide ? 2 : 1.35;
  const word: React.CSSProperties = { fontFamily: 'Georgia, "Times New Roman", serif', fontStyle: 'italic', fontWeight: 700, lineHeight: 1.1, whiteSpace: 'nowrap' };
  const fontClass = look?.font ? CARD_FONTS[look.font].className : '';
  const mark = look?.accent || ink;
  const day = date ? new Date(`${date.slice(0, 10)}T12:00:00`).toLocaleDateString('pt-BR', { day: 'numeric', month: 'long' }) : '';
  const fade = 'linear-gradient(90deg, transparent, #000 28%)';
  const clamp: React.CSSProperties = { overflow: 'hidden', display: '-webkit-box', WebkitLineClamp: small ? 1 : 2, WebkitBoxOrient: 'vertical' };
  return (
    <div className="f5-cover" role={onClick ? 'button' : undefined} tabIndex={onClick ? 0 : undefined} onClick={onClick ? e => { e.stopPropagation(); onClick(); } : undefined} title={[title, type].filter(Boolean).join(' · ')}
      style={{ position: 'relative', height, borderRadius: small ? '8px' : '12px', overflow: 'hidden', flexShrink: 0, background: bg, cursor: onClick ? 'pointer' : 'default', textAlign: 'left', ...style }}>
      <div style={{ position: 'absolute', right: 0, top: 0, height: '100%', width: artW, maxWidth: '58%', overflow: 'hidden', maskImage: fade, WebkitMaskImage: fade }}>
        <img src={src} alt="" loading="lazy" onError={e => { e.currentTarget.style.display = 'none'; }} style={{ display: 'block', width: '100%', height: '100%', objectFit: 'cover', objectPosition: `${x}% ${focus}%`, ...zoomStyle(chosen) }} />
        {!!look?.dim && <div style={{ position: 'absolute', inset: 0, background: bg, opacity: look.dim / 100 }} />}
      </div>
      {/* acima do título quando a capa é estreita */}
      {bigWord && <span className={`f5-cover-word-side ${fontClass}`} style={{ ...word, position: 'absolute', top: '50%', transform: 'translateY(-50%)', right: side, color: mark, fontSize: `${wordSize}rem` }}>{bigWord}</span>}
      <div style={{ position: 'relative', height: '100%', display: 'flex', alignItems: 'center', gap: '12px', padding: small ? '0 8px' : '0 16px', boxSizing: 'border-box', color: ink }}>
        {!small && look?.logo && (look.logo.band
          ? <BandLogo src={look.logo.src} background={look.logo.background} bg={bg} ink={mark} height={height} />
          : look.logo.box
          ? <SmartVenueLogo src={look.logo.src} background={look.logo.background} size={Math.min(52, height - 20)} borderRadius={12} />
          : <AdaptiveLogo src={look.logo.src} background={look.logo.background} bg={bg} ink={mark} maxWidth={84} maxHeight={Math.min(52, height - 20)} />)}
        <div style={{ minWidth: 0, maxWidth: bigWord ? `calc(100% - ${art} - ${look?.logo?.band ? 320 : look?.logo ? 250 : 186}px)` : '60%' }} className={bigWord ? 'f5-cover-text' : undefined}>
          {bigWord && <div className={`f5-cover-word-top ${fontClass}`} style={{ ...word, color: mark, fontSize: wide ? '1.45rem' : '1.05rem' }}>{bigWord}</div>}
          <div style={{ fontSize: small ? '0.72rem' : '1.02rem', fontWeight: 800, lineHeight: 1.25, ...clamp }}>{title}</div>
          {!small && (day || type || line) && <div style={{ fontSize: '0.74rem', fontWeight: 600, marginTop: '2px', opacity: 0.85, ...clamp }}>{[day, type, line].filter(Boolean).join(' · ')}</div>}
          {!small && footer && <div style={{ display: 'flex', alignItems: 'center', gap: '6px', marginTop: '4px' }}>{footer}</div>}
        </div>
      </div>
    </div>
  );
};
