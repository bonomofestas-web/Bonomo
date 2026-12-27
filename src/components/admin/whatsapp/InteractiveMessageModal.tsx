import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import { Plus, Send, Trash2, Upload, X } from 'lucide-react';
import { toast } from 'sonner';
import { Select, Switch } from '../../ui';
import { cloudflareR2Service } from '../../../lib/cloudflareR2';
import { INTERACTIVE_LIMITS as L, KIND_NAME, PIX_TYPES, parseInteractive, type ButtonType, type CarouselCard, type InteractiveSpec, type MessageButton } from '../../../utils/interactiveMessage';
import { InteractiveMessageContent } from './InteractiveMessageContent';

type Kind = InteractiveSpec['kind'];
type Media = { url: string; type: 'image' | 'video' | 'document'; name?: string };

const input: React.CSSProperties = { width: '100%', boxSizing: 'border-box', minWidth: 0, background: 'var(--adm-bg-input)', border: '1px solid var(--adm-border)', borderRadius: 8, padding: '8px 10px', color: 'var(--adm-text-title)', fontSize: '0.82rem', fontFamily: 'inherit', outline: 'none' };
const label: React.CSSProperties = { display: 'flex', flexDirection: 'column', gap: 4, fontSize: '0.68rem', fontWeight: 800, color: 'var(--adm-text-muted)', textTransform: 'uppercase' };
const ghost: React.CSSProperties = { display: 'inline-flex', alignItems: 'center', gap: 6, alignSelf: 'flex-start', border: '1px solid var(--adm-border)', borderRadius: 8, background: 'transparent', color: 'var(--adm-text-title)', fontSize: '0.76rem', fontWeight: 800, padding: '7px 12px', cursor: 'pointer' };
const iconBtn: React.CSSProperties = { ...ghost, alignSelf: 'center', padding: 7, flexShrink: 0 };
const box: React.CSSProperties = { border: '1px solid var(--adm-border)', borderRadius: 10, padding: 10, display: 'flex', flexDirection: 'column', gap: 8 };

const BUTTON_HINT: Record<ButtonType, string> = { reply: '', url: 'Link (https://...)', call: 'Telefone com DDD', copy: 'Código ou texto a copiar' };
const newButton = (): MessageButton => ({ type: 'reply', label: '', value: '' });

const ButtonsEditor: React.FC<{ buttons: MessageButton[]; onChange: (b: MessageButton[]) => void }> = ({ buttons, onChange }) => {
  const patch = (i: number, p: Partial<MessageButton>) => onChange(buttons.map((b, k) => (k === i ? { ...b, ...p } : b)));
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      {buttons.map((b, i) => (
        <div key={i} style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
          <div style={{ width: 130 }}>
            <Select value={b.type} aria-label="Tipo do botão" onChange={(e: any) => patch(i, { type: e.target.value })}>
              <option value="reply">Resposta</option><option value="url">Abrir link</option><option value="call">Ligar</option><option value="copy">Copiar</option>
            </Select>
          </div>
          <input style={{ ...input, flex: 1, width: 'auto', minWidth: 120 }} value={b.label} maxLength={L.label} placeholder="Nome do botão" onChange={e => patch(i, { label: e.target.value })} />
          {b.type !== 'reply' && <input style={{ ...input, flex: 1, width: 'auto', minWidth: 140 }} value={b.value || ''} placeholder={BUTTON_HINT[b.type]} onChange={e => patch(i, { value: e.target.value })} />}
          {buttons.length > 1 && <button type="button" style={iconBtn} aria-label="Remover botão" onClick={() => onChange(buttons.filter((_, k) => k !== i))}><Trash2 size={13} /></button>}
        </div>
      ))}
      {buttons.length < L.buttons && <button type="button" style={ghost} onClick={() => onChange([...buttons, { ...newButton(), type: buttons[0]?.type || 'reply' }])}><Plus size={13} /> Botão</button>}
    </div>
  );
};

/** Monta uma mensagem especial (botões, lista, enquete, carrossel ou PIX) com prévia ao lado. */
export const InteractiveMessageModal: React.FC<{ masterId: string; recipientName: string; isDarkMode: boolean; onClose: () => void; onSend: (spec: InteractiveSpec) => Promise<boolean> }> = ({ masterId, recipientName, isDarkMode, onClose, onSend }) => {
  const [kind, setKind] = useState<Kind>('buttons');
  const [text, setText] = useState('');
  const [footer, setFooter] = useState('');
  const [media, setMedia] = useState<Media | null>(null);
  const [buttons, setButtons] = useState<MessageButton[]>([newButton()]);
  const [listButton, setListButton] = useState('Ver opções');
  const [items, setItems] = useState([{ title: '', description: '' }]);
  const [options, setOptions] = useState(['', '']);
  const [multiple, setMultiple] = useState(false);
  const emptyCard = (): CarouselCard => ({ text: '', image: '', buttons: [newButton()] });
  const [cards, setCards] = useState<CarouselCard[]>([emptyCard(), emptyCard()]);
  const [pix, setPix] = useState({ type: 'CNPJ', key: '', name: '' });
  const [uploading, setUploading] = useState(false);
  const [sending, setSending] = useState(false);

  const draft = (): InteractiveSpec => kind === 'buttons' ? { kind, text, footer, media: media || undefined, buttons }
    : kind === 'list' ? { kind, text, footer, listButton, sections: [{ items }] }
      : kind === 'poll' ? { kind, text, options, multiple }
        : kind === 'carousel' ? { kind, text, cards }
          : { kind: 'pix', pixType: pix.type, pixKey: pix.key, pixName: pix.name };

  const upload = async (file: File | undefined, done: (url: string) => void) => {
    if (!file) return;
    if (file.size > 16 * 1024 * 1024) { toast.error('Arquivo acima de 16 MB.'); return; }
    setUploading(true);
    try { done(await cloudflareR2Service.uploadFile(file, `whatsapp/interativas/${masterId}`)); }
    catch { toast.error('Não foi possível enviar o arquivo.'); }
    setUploading(false);
  };
  const filePicker = (title: string, accept: string, onFile: (f?: File) => void) => (
    <label style={ghost}>
      <Upload size={13} /> {uploading ? 'Enviando...' : title}
      <input type="file" accept={accept} hidden disabled={uploading} onChange={e => { onFile(e.target.files?.[0]); e.target.value = ''; }} />
    </label>
  );

  const send = async () => {
    let spec: InteractiveSpec;
    try { spec = parseInteractive(draft()); }
    catch (e: any) { toast.error(e?.message || 'Confira a mensagem.'); return; }
    setSending(true);
    const ok = await onSend(spec);
    setSending(false);
    if (ok) onClose();
  };

  const patchCard = (i: number, p: Partial<CarouselCard>) => setCards(cs => cs.map((c, k) => (k === i ? { ...c, ...p } : c)));

  return createPortal(
    <div style={{ position: 'fixed', inset: 0, zIndex: 9000, background: 'rgba(2,6,23,0.6)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 12 }}>
      <div role="dialog" aria-label="Mensagem com formato" style={{ width: '100%', maxWidth: 920, maxHeight: '92vh', display: 'flex', flexDirection: 'column', background: 'var(--adm-bg-card, #fff)', border: '1px solid var(--adm-border)', borderRadius: 16, overflow: 'hidden' }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, padding: '14px 18px', borderBottom: '1px solid var(--adm-border)' }}>
          <div style={{ minWidth: 0 }}>
            <strong style={{ fontSize: '0.96rem', color: 'var(--adm-text-title)' }}>Mensagem com formato</strong>
            <div style={{ fontSize: '0.72rem', color: 'var(--adm-text-muted)' }}>Para {recipientName}</div>
          </div>
          <button type="button" onClick={onClose} aria-label="Fechar" style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--adm-text-muted)' }}><X size={20} /></button>
        </div>
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', padding: '10px 18px 0' }}>
          {(Object.keys(KIND_NAME) as Kind[]).map(k => (
            <button key={k} type="button" onClick={() => setKind(k)} style={{ ...ghost, ...(k === kind ? { background: 'var(--adm-accent)', borderColor: 'var(--adm-accent)', color: '#fff' } : {}) }}>{KIND_NAME[k]}</button>
          ))}
        </div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 18, padding: 18, overflowY: 'auto' }}>
          <div style={{ flex: '1 1 380px', minWidth: 0, display: 'flex', flexDirection: 'column', gap: 10 }}>
            {kind === 'buttons' && (
              <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                {filePicker(media ? 'Trocar arquivo' : 'Imagem, vídeo ou PDF (opcional)', 'image/*,video/mp4,application/pdf', f => void upload(f, url => setMedia({ url, type: f!.type.startsWith('image/') ? 'image' : f!.type.startsWith('video/') ? 'video' : 'document', name: f!.name })))}
                {media && <button type="button" style={ghost} onClick={() => setMedia(null)}><Trash2 size={13} /> Tirar arquivo</button>}
              </div>
            )}
            {kind !== 'pix' && (
              <label style={label}>{kind === 'poll' ? 'Pergunta' : 'Texto da mensagem'}
                <textarea rows={4} maxLength={L.text} value={text} onChange={e => setText(e.target.value)} style={{ ...input, resize: 'vertical', textTransform: 'none', fontWeight: 400 }} />
              </label>
            )}
            {(kind === 'buttons' || kind === 'list') && (
              <label style={label}>Rodapé (opcional)<input style={input} maxLength={60} value={footer} onChange={e => setFooter(e.target.value)} /></label>
            )}
            {kind === 'buttons' && (
              <>
                <ButtonsEditor buttons={buttons} onChange={setButtons} />
                <span style={{ fontSize: '0.72rem', color: 'var(--adm-text-muted)' }}>Use só botões de resposta, ou só de link, ligar e copiar. Alguns aparelhos não mostram botões: escreva o texto de modo que dê para responder digitando.</span>
              </>
            )}
            {kind === 'list' && (
              <>
                <label style={label}>Botão que abre a lista<input style={input} maxLength={20} value={listButton} onChange={e => setListButton(e.target.value)} /></label>
                {items.map((it, i) => (
                  <div key={i} style={{ display: 'flex', gap: 6 }}>
                    <input style={input} maxLength={24} placeholder={`Opção ${i + 1}`} value={it.title} onChange={e => setItems(s => s.map((x, k) => (k === i ? { ...x, title: e.target.value } : x)))} />
                    <input style={input} maxLength={72} placeholder="Descrição (opcional)" value={it.description} onChange={e => setItems(s => s.map((x, k) => (k === i ? { ...x, description: e.target.value } : x)))} />
                    {items.length > 1 && <button type="button" style={iconBtn} aria-label="Remover opção" onClick={() => setItems(s => s.filter((_, k) => k !== i))}><Trash2 size={13} /></button>}
                  </div>
                ))}
                {items.length < L.listItems && <button type="button" style={ghost} onClick={() => setItems(s => [...s, { title: '', description: '' }])}><Plus size={13} /> Opção</button>}
              </>
            )}
            {kind === 'poll' && (
              <>
                {options.map((o, i) => (
                  <div key={i} style={{ display: 'flex', gap: 6 }}>
                    <input style={input} maxLength={100} placeholder={`Opção ${i + 1}`} value={o} onChange={e => setOptions(s => s.map((x, k) => (k === i ? e.target.value : x)))} />
                    {options.length > 2 && <button type="button" style={iconBtn} aria-label="Remover opção" onClick={() => setOptions(s => s.filter((_, k) => k !== i))}><Trash2 size={13} /></button>}
                  </div>
                ))}
                {options.length < L.pollOptions && <button type="button" style={ghost} onClick={() => setOptions(s => [...s, ''])}><Plus size={13} /> Opção</button>}
                <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: '0.8rem', color: 'var(--adm-text-title)' }}><Switch checked={multiple} onChange={(e: any) => setMultiple(e.target.checked)} /> Pode marcar mais de uma</label>
              </>
            )}
            {kind === 'carousel' && (
              <>
                {cards.map((c, i) => (
                  <div key={i} style={box}>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                      <strong style={{ fontSize: '0.8rem', color: 'var(--adm-text-title)' }}>Cartão {i + 1}</strong>
                      {cards.length > 2 && <button type="button" style={iconBtn} aria-label="Remover cartão" onClick={() => setCards(s => s.filter((_, k) => k !== i))}><Trash2 size={13} /></button>}
                    </div>
                    {filePicker(c.image ? 'Trocar imagem' : 'Imagem do cartão', 'image/*', f => void upload(f, url => patchCard(i, { image: url })))}
                    <textarea rows={2} style={{ ...input, resize: 'vertical' }} placeholder="Texto do cartão" value={c.text} onChange={e => patchCard(i, { text: e.target.value })} />
                    <ButtonsEditor buttons={c.buttons} onChange={b => patchCard(i, { buttons: b })} />
                  </div>
                ))}
                {cards.length < L.cards && <button type="button" style={ghost} onClick={() => setCards(s => [...s, emptyCard()])}><Plus size={13} /> Cartão</button>}
              </>
            )}
            {kind === 'pix' && (
              <>
                <label style={label}>Tipo da chave
                  <Select value={pix.type} aria-label="Tipo da chave PIX" onChange={(e: any) => setPix(p => ({ ...p, type: e.target.value }))}>
                    {PIX_TYPES.map(t => <option key={t} value={t}>{({ CPF: 'CPF', CNPJ: 'CNPJ', PHONE: 'Telefone', EMAIL: 'E-mail', EVP: 'Chave aleatória' } as Record<string, string>)[t]}</option>)}
                  </Select>
                </label>
                <label style={label}>Chave PIX<input style={input} value={pix.key} onChange={e => setPix(p => ({ ...p, key: e.target.value }))} /></label>
                <label style={label}>Nome de quem recebe<input style={input} maxLength={60} value={pix.name} onChange={e => setPix(p => ({ ...p, name: e.target.value }))} /></label>
              </>
            )}
          </div>
          <div style={{ flex: '1 1 280px', minWidth: 0, display: 'flex', flexDirection: 'column', gap: 8 }}>
            <span style={label}>Prévia</span>
            <div style={{ padding: 14, borderRadius: 12, background: isDarkMode ? '#0b141a' : '#efeae2', overflow: 'auto' }}>
              <div style={{ background: isDarkMode ? '#005c4b' : '#d9fdd3', borderRadius: 10, padding: 8, width: 'fit-content', maxWidth: '100%' }}>
                <InteractiveMessageContent spec={draft()} isDarkMode={isDarkMode} />
              </div>
            </div>
          </div>
        </div>
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, padding: '12px 18px', borderTop: '1px solid var(--adm-border)' }}>
          <button type="button" style={ghost} onClick={onClose}>Cancelar</button>
          <button type="button" disabled={sending || uploading} onClick={() => void send()} style={{ ...ghost, border: 'none', background: '#059669', color: '#fff', opacity: sending || uploading ? 0.6 : 1 }}><Send size={13} /> {sending ? 'Enviando...' : 'Enviar'}</button>
        </div>
      </div>
    </div>, document.body);
};
