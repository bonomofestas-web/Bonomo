import React, { useEffect, useRef, useState } from 'react';
import { CheckCircle2, Loader2, QrCode, X } from 'lucide-react';
import { fioreService } from '../../../services/fioreService';

const card: React.CSSProperties = { background: 'var(--adm-bg-card)', border: '1px solid var(--adm-border)', borderRadius: 18, padding: 20, display: 'flex', flexDirection: 'column', gap: 14, width: 'min(440px, 100%)' };
const input: React.CSSProperties = { padding: '10px 12px', borderRadius: 10, border: '1px solid var(--adm-border)', background: 'var(--adm-bg-input, transparent)', color: 'var(--adm-text-title)', fontSize: '0.88rem' };
const btn: React.CSSProperties = { display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 6, padding: '10px 16px', borderRadius: 10, border: 'none', cursor: 'pointer', background: 'var(--adm-accent)', color: '#fff', fontWeight: 700, fontSize: '0.84rem' };
const hint: React.CSSProperties = { margin: 0, fontSize: '0.8rem', lineHeight: 1.6, color: 'var(--adm-text-muted)' };

/**
 * Conectar um número do Fiore: apelido + QR Code (mesmo fluxo do número de WhatsApp das origens).
 * O número é só da F5 (tabela própria) e o token da UAZAPI nunca chega ao navegador.
 */
export const FioreNumberModal: React.FC<{ onClose: () => void; onDone: () => void; existing?: { id: string; name: string } }> = ({ onClose, onDone, existing }) => {
  const [nickname, setNickname] = useState(existing?.name || '');
  const [instanceId, setInstanceId] = useState<string | null>(existing?.id || null);
  const [qr, setQr] = useState<string | null>(null);
  const [code, setCode] = useState<string | null>(null);
  const [phone, setPhone] = useState<string | null>(null);
  const [status, setStatus] = useState<'idle' | 'creating' | 'waiting' | 'connected'>('idle');
  const [error, setError] = useState('');
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);
  const stop = () => { if (timer.current) { clearInterval(timer.current); timer.current = null; } };
  useEffect(() => stop, []);

  const start = async () => {
    setError(''); setStatus('creating');
    try {
      let id = instanceId;
      if (!id) { id = (await fioreService.createInstance(nickname)).id; setInstanceId(id); }
      const r = await fioreService.connectInstance(id);
      if (r.connected) { setPhone(r.phone); setStatus('connected'); onDone(); return; }
      setQr(r.qrcode); setCode(r.pairing_code); setStatus('waiting');
      const started = Date.now();
      let busy = false;
      stop();
      timer.current = setInterval(async () => {
        if (busy) return;
        if (Date.now() - started > 180_000) { stop(); setStatus('idle'); setError('O QR Code expirou. Gere outro.'); return; }
        busy = true;
        try {
          const st = await fioreService.instanceStatus(id as string);
          if (st.connected) { stop(); setPhone(st.phone); setStatus('connected'); onDone(); }
          else if (st.qrcode) setQr(st.qrcode);
        } catch { /* próxima tentativa */ } finally { busy = false; }
      }, 2500);
    } catch (e: any) { setError(e.message); setStatus('idle'); }
  };

  return (
    <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.55)', zIndex: 1000, display: 'grid', placeItems: 'center', padding: 16 }}>
      <div style={card}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <QrCode size={18} color="var(--adm-accent)" />
          <span style={{ flex: 1, fontWeight: 800, fontSize: '1rem', color: 'var(--adm-text-title)' }}>Conectar número do Fiore</span>
          <button type="button" aria-label="Fechar" onClick={() => { stop(); onClose(); }} style={{ border: 'none', background: 'transparent', cursor: 'pointer', color: 'var(--adm-text-muted)' }}><X size={18} /></button>
        </div>

        {status === 'connected' ? (
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 10, padding: '12px 0' }}>
            <CheckCircle2 size={44} color="var(--adm-green, #10B981)" />
            <div style={{ fontWeight: 800, color: 'var(--adm-text-title)' }}>Número conectado</div>
            {phone && <div style={hint}>{phone}</div>}
            <button type="button" style={btn} onClick={onClose}>Concluir</button>
          </div>
        ) : status === 'waiting' ? (
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 10 }}>
            <p style={{ ...hint, textAlign: 'center' }}>No WhatsApp do número do Fiore: Configurações, Aparelhos conectados, Conectar um aparelho, e leia o código.</p>
            {qr
              ? <img alt="QR Code do WhatsApp" style={{ width: 240, height: 240, background: '#fff', borderRadius: 12, padding: 8 }}
                  src={qr.startsWith('data:') || qr.startsWith('http') ? qr : `data:image/png;base64,${qr}`} />
              : <Loader2 size={22} className="spin" />}
            {code && <code style={{ fontSize: '1.05rem', fontWeight: 800 }}>{code}</code>}
            <span style={hint}>Aguardando a leitura...</span>
          </div>
        ) : (
          <>
            <p style={hint}>Dê um apelido ao número (ex.: Fiore 1). Depois leia o QR Code com o WhatsApp que será o do Fiore. Esse número é só da F5; nenhum número de cliente é usado.</p>
            <input style={input} placeholder="Apelido do número" value={nickname} onChange={e => setNickname(e.target.value)} autoFocus />
            {error && <div style={{ color: 'var(--adm-red, #EF4444)', fontSize: '0.8rem' }}>{error}</div>}
            <button type="button" style={{ ...btn, opacity: status === 'creating' || !nickname.trim() ? 0.6 : 1 }} disabled={status === 'creating' || !nickname.trim()} onClick={() => void start()}>
              {status === 'creating' ? <Loader2 size={15} className="spin" /> : <QrCode size={15} />} Gerar QR Code
            </button>
          </>
        )}
      </div>
    </div>
  );
};
