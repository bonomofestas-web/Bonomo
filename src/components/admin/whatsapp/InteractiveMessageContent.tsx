import React from 'react';
import { BarChart3, Copy, ExternalLink, FileText, KeyRound, List, Phone, Reply } from 'lucide-react';
import { Linkify } from '../../ui';
import type { InteractiveSpec, MessageButton } from '../../../utils/interactiveMessage';

const ICON = { reply: Reply, url: ExternalLink, call: Phone, copy: Copy };

/** Como a mensagem especial aparece na conversa (e na prévia de quem está montando). */
export const InteractiveMessageContent: React.FC<{ spec: InteractiveSpec; isDarkMode: boolean }> = ({ spec, isDarkMode }) => {
  const color = isDarkMode ? '#e9edef' : '#111b21';
  const muted = isDarkMode ? '#8696a0' : '#667781';
  const rule = `1px solid ${isDarkMode ? 'rgba(255,255,255,0.12)' : 'rgba(0,0,0,0.1)'}`;
  const action: React.CSSProperties = { display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6, padding: '7px 8px', borderTop: rule, color: 'var(--brand, #0284C7)', fontSize: '0.8rem', fontWeight: 700, textAlign: 'center', overflowWrap: 'anywhere' };
  const text = (v?: string) => v ? <div style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}><Linkify text={v} /></div> : null;
  const buttons = (list: MessageButton[]) => list.map((b, i) => {
    const Icon = ICON[b.type] || Reply;
    return <div key={i} style={action} title={b.value}><Icon size={13} /> {b.label || 'Botão'}</div>;
  });
  const image: React.CSSProperties = { display: 'block', width: '100%', maxHeight: 180, objectFit: 'cover', borderRadius: 8 };
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6, width: 280, maxWidth: '100%', fontSize: '0.84rem', lineHeight: 1.45, color, textAlign: 'left' }}>
      {spec.kind === 'buttons' && spec.media && (spec.media.type === 'image' ? <img src={spec.media.url} alt="" style={image} />
        : spec.media.type === 'video' ? <video src={spec.media.url} controls preload="metadata" style={image} />
          : <a href={spec.media.url} target="_blank" rel="noopener noreferrer" style={{ display: 'flex', alignItems: 'center', gap: 6, color: 'var(--brand, #0284C7)', fontWeight: 700 }}><FileText size={15} /> {spec.media.name || 'Documento'}</a>)}
      {spec.kind === 'poll' && <div style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: '0.68rem', fontWeight: 800, color: muted }}><BarChart3 size={12} /> ENQUETE</div>}
      {spec.kind !== 'pix' && text(spec.text)}
      {(spec.kind === 'buttons' || spec.kind === 'list') && spec.footer && <div style={{ fontSize: '0.72rem', color: muted }}>{spec.footer}</div>}
      {spec.kind === 'buttons' && <div>{buttons(spec.buttons)}</div>}
      {spec.kind === 'list' && (
        <div>
          <div style={action}><List size={13} /> {spec.listButton || 'Ver opções'}</div>
          {spec.sections.flatMap(s => s.items).map((it, i) => (
            <div key={i} style={{ padding: '4px 2px', fontSize: '0.76rem' }}><strong>{it.title || 'Opção'}</strong>{it.description ? <span style={{ color: muted }}>{` · ${it.description}`}</span> : null}</div>
          ))}
        </div>
      )}
      {spec.kind === 'poll' && spec.options.map((o, i) => <div key={i} style={{ border: rule, borderRadius: 8, padding: '6px 10px', fontSize: '0.8rem' }}>{o || 'Opção'}</div>)}
      {spec.kind === 'carousel' && (
        <div style={{ display: 'flex', gap: 8, overflowX: 'auto' }}>
          {spec.cards.map((c, i) => (
            <div key={i} style={{ flex: '0 0 200px', border: rule, borderRadius: 10, overflow: 'hidden', display: 'flex', flexDirection: 'column' }}>
              {c.image ? <img src={c.image} alt="" style={{ ...image, height: 120, borderRadius: 0 }} /> : <div style={{ height: 120, display: 'grid', placeItems: 'center', color: muted, fontSize: '0.72rem' }}>Sem imagem</div>}
              <div style={{ padding: 8, fontSize: '0.78rem', flex: 1 }}>{text(c.text)}</div>
              {buttons(c.buttons)}
            </div>
          ))}
        </div>
      )}
      {spec.kind === 'pix' && (
        <div style={{ border: rule, borderRadius: 10, padding: 10, display: 'flex', gap: 8, alignItems: 'center' }}>
          <KeyRound size={18} color="#059669" />
          <div style={{ minWidth: 0 }}><strong>{spec.pixName || 'Pix'}</strong><div style={{ fontSize: '0.74rem', color: muted, overflowWrap: 'anywhere' }}>{spec.pixKey || 'Chave PIX'}</div></div>
        </div>
      )}
    </div>
  );
};
