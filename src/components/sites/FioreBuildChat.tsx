// Conversa com o Fiore ao lado da página: a mesma fila do WhatsApp, com envio de fotos.
import React, { useEffect, useRef, useState } from 'react';
import { ArrowUp, ImagePlus, Loader2 } from 'lucide-react';
import { fioreChat, type FioreChatMessage } from '../../services/fioreService';
import { cloudflareR2Service } from '../../lib/cloudflareR2';

const PHOTO_LINE = /^\[foto\] (https:\/\/\S+)$/;

export const FioreBuildChat: React.FC<{ masterId: string; active: boolean }> = ({ masterId, active }) => {
  const [messages, setMessages] = useState<FioreChatMessage[]>([]);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const bottom = useRef<HTMLDivElement>(null);
  const file = useRef<HTMLInputElement>(null);
  const last = useRef('');

  useEffect(() => {
    let stop = false;
    let timer = 0;
    const tick = async () => {
      try {
        const r = await fioreChat.poll(last.current || undefined);
        if (stop) return;
        if (r.messages.length) {
          last.current = r.messages[r.messages.length - 1].created_at;
          setMessages(list => [...list.filter(m => !m.id.startsWith('local-')), ...r.messages.filter(m => !list.some(x => x.id === m.id))]);
        }
        setError('');
      } catch (e) {
        if (!stop) setError(e instanceof Error ? e.message : 'Não consegui abrir a conversa.');
      }
      // com o Fiore trabalhando a conversa anda mais; parada, consulta pouco
      if (!stop) timer = window.setTimeout(() => void tick(), active ? 5000 : 15_000);
    };
    void tick();
    return () => { stop = true; window.clearTimeout(timer); };
  }, [active]);
  useEffect(() => { bottom.current?.scrollIntoView({ block: 'end' }); }, [messages]);

  const send = async (value: string, photo?: string) => {
    setError('');
    const shown = [value, photo ? `[foto] ${photo}` : ''].filter(Boolean).join('\n');
    setMessages(list => [...list, { id: `local-${Date.now()}`, role: 'user', text: shown, created_at: new Date().toISOString() }]);
    try {
      const r = await fioreChat.send(value, photo);
      setMessages(list => [...list.filter(m => !m.id.startsWith('local-') && m.id !== r.message.id), r.message]);
    } catch (e) { setError(e instanceof Error ? e.message : 'Não consegui enviar.'); }
  };
  const submit = () => { const value = text.trim(); if (!value) return; setText(''); void send(value); };
  const attach = async (f?: File) => {
    if (!f) return;
    setBusy(true);
    try { await send('', await cloudflareR2Service.uploadFile(f, `sites/${masterId}`)); }
    catch { setError('Não consegui enviar a foto.'); }
    finally { setBusy(false); if (file.current) file.current.value = ''; }
  };

  return (
    <aside className="f5b-chat" aria-label="Conversa com o Fiore">
      <div className="f5b-chat-list">
        {!messages.length && !error && <p className="f5b-hint">A conversa com o Fiore sobre esta página aparece aqui. Responda as perguntas e mande as fotos por aqui ou pelo WhatsApp.</p>}
        {messages.map(m => (
          <div key={m.id} className={`f5b-msg${m.role === 'user' ? ' is-user' : ''}`}>
            {m.text.split('\n').map((line, i) => { const photo = line.match(PHOTO_LINE)?.[1]; return photo ? <img key={i} src={photo} alt="Foto enviada" loading="lazy" /> : <div key={i}>{line}</div>; })}
          </div>
        ))}
        {error && <p className="f5b-hint" style={{ color: '#EF4444' }}>{error}</p>}
        <div ref={bottom} />
      </div>
      <div className="f5b-chat-form">
        <input ref={file} type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={e => void attach(e.target.files?.[0])} />
        <button type="button" className="f5b-btn" aria-label="Enviar foto" title="Enviar foto" disabled={busy} onClick={() => file.current?.click()}>{busy ? <Loader2 size={15} className="animate-spin" /> : <ImagePlus size={15} />}</button>
        <textarea className="f5b-input" rows={2} value={text} maxLength={2000} placeholder="Responda ao Fiore" aria-label="Mensagem para o Fiore" onChange={e => setText(e.target.value)}
          onKeyDown={e => { e.stopPropagation(); if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); submit(); } }} />
        <button type="button" className="f5b-btn is-primary" aria-label="Enviar" disabled={!text.trim()} onClick={submit}><ArrowUp size={15} /></button>
      </div>
    </aside>
  );
};
