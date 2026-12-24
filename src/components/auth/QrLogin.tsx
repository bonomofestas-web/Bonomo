// Entrar no computador autorizando pelo celular (QR Code). O QR leva só o id; o segredo fica nesta aba. O celular logado confirma um número.
import React, { useCallback, useEffect, useRef, useState } from 'react';
import QRCode from 'qrcode';
import jsQR from 'jsqr';
import { Camera, Check, QrCode, RefreshCw, X } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { markLoginSuccess } from './LoginSuccess';

const ID_RE = /([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/i;
const mmss = (n: number) => `${Math.floor(n / 60)}:${String(n % 60).padStart(2, '0')}`;
const post = async (action: string, body?: unknown) => {
  const r = await fetch(`/api/qr-login?action=${action}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || 'Não foi possível continuar.');
  return j;
};

/** Tela do computador: mostra o QR Code, o número de conferência e entra sozinha quando o celular autoriza. */
export const QrLoginPanel: React.FC = () => {
  const [qr, setQr] = useState('');
  const [code, setCode] = useState<number | null>(null);
  const [left, setLeft] = useState(0);
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const session = useRef<{ id: string; secret: string } | null>(null);
  const done = useRef(false);

  const start = useCallback(async () => {
    done.current = false; setMsg(''); setQr(''); setBusy(true);
    try {
      const s = await post('start');
      session.current = { id: s.id, secret: s.secret };
      setCode(s.code); setLeft(s.expires_in);
      setQr(await QRCode.toDataURL(`${window.location.origin}/qr?s=${s.id}`, { margin: 1, width: 240, errorCorrectionLevel: 'M' }));
    } catch (e) { setMsg(e instanceof Error ? e.message : 'Não foi possível gerar o QR Code.'); }
    setBusy(false);
  }, []);
  useEffect(() => { void start(); }, [start]);

  useEffect(() => {
    if (!qr) return;
    const tick = window.setInterval(() => setLeft(n => Math.max(0, n - 1)), 1000);
    const poll = window.setInterval(async () => {
      const s = session.current; if (!s || done.current) return;
      try {
        const { status } = await post('poll', s);
        if (status === 'approved') {
          done.current = true;
          const { token_hash } = await post('claim', s);
          markLoginSuccess();
          const { error } = await supabase.auth.verifyOtp({ token_hash, type: 'magiclink' });
          if (error) throw new Error('Não foi possível entrar. Gere outro QR Code.');
          window.location.assign('/');
        } else if (status === 'denied') { done.current = true; setMsg('O número escolhido no celular não era o desta tela. Gere outro QR Code e tente de novo.'); setQr(''); }
        else if (status === 'expired') { done.current = true; setMsg('O QR Code venceu.'); setQr(''); }
      } catch (e) { done.current = true; setMsg(e instanceof Error ? e.message : 'Erro ao entrar.'); setQr(''); }
    }, 2000);
    return () => { window.clearInterval(tick); window.clearInterval(poll); };
  }, [qr]);

  return (
    <div style={{ textAlign: 'center' }}>
      <h2 style={{ fontSize: '1.35rem', fontWeight: 800, color: '#0B1526', margin: '0 0 6px' }}>Entre com o QR Code</h2>
      <p style={{ fontSize: '0.8rem', color: '#5B6B7F', margin: '0 0 14px', lineHeight: 1.5 }}>No celular onde você já entrou no F5, toque em <b>Escanear QR Code</b> e aponte para a imagem abaixo.</p>
      {qr ? (
        <>
          <img src={qr} alt="QR Code para entrar" width={240} height={240} style={{ borderRadius: 12, border: '1px solid rgba(15,23,42,.12)' }} />
          <div style={{ margin: '10px 0 2px', fontSize: '0.74rem', color: '#5B6B7F' }}>No celular, escolha este número:</div>
          <div style={{ fontSize: '2.2rem', fontWeight: 900, letterSpacing: 4, color: '#14A9D7' }}>{code}</div>
          <div style={{ fontSize: '0.74rem', color: '#5B6B7F', marginTop: 4 }}>Este QR Code vale por mais {mmss(left)}</div>
        </>
      ) : (
        <div style={{ minHeight: 120, display: 'grid', placeItems: 'center', gap: 10 }}>
          {msg && <div role="alert" style={{ color: '#DC2626', fontSize: '0.82rem', fontWeight: 700 }}>{msg}</div>}
          <button type="button" disabled={busy} onClick={() => void start()} style={{ display: 'inline-flex', alignItems: 'center', gap: 8, background: '#14A9D7', color: '#fff', border: 'none', borderRadius: 10, padding: '11px 18px', fontWeight: 800, cursor: 'pointer', fontFamily: 'inherit' }}><RefreshCw size={14} /> Gerar novo QR Code</button>
        </div>
      )}
    </div>
  );
};

/** Celular logado: mostra de onde veio o pedido e pede para escolher o número da tela do computador. */
export const QrApprove: React.FC<{ id: string; onClose: () => void; final?: boolean }> = ({ id, onClose, final }) => {
  const [info, setInfo] = useState<{ agent: string; seconds_left: number; options: number[] } | null>(null);
  const [state, setState] = useState<'loading' | 'ask' | 'ok' | 'no' | 'error'>('loading');
  const [err, setErr] = useState('');
  useEffect(() => {
    void supabase.rpc('qr_login_info', { p_id: id }).then(({ data, error }) => {
      if (error || !data) { setErr(error?.message || 'Este QR Code venceu. Gere outro no computador.'); setState('error'); return; }
      setInfo(data as any); setState('ask');
    });
  }, [id]);
  const choose = async (n: number) => {
    const { data, error } = await supabase.rpc('qr_login_approve', { p_id: id, p_choice: n });
    if (error) { setErr(error.message); setState('error'); return; }
    setState(data ? 'ok' : 'no');
  };
  const box: React.CSSProperties = { position: 'fixed', inset: 0, zIndex: 100002, background: '#f6f8fb', color: '#0b1526', overflowY: 'auto', padding: 'max(20px, env(safe-area-inset-top)) 20px 24px', display: 'flex', flexDirection: 'column', justifyContent: 'center', gap: 14, textAlign: 'center' };
  const btn: React.CSSProperties = { minHeight: 56, borderRadius: 14, border: '2px solid #14A9D7', background: '#fff', color: '#0b1526', fontSize: '1.6rem', fontWeight: 900, cursor: 'pointer', fontFamily: 'inherit' };
  return (
    <div style={box} role="dialog" aria-label="Autorizar entrada no computador">
      {state === 'loading' && <p>Verificando...</p>}
      {state === 'ask' && info && (
        <>
          <QrCode size={32} color="#14A9D7" style={{ alignSelf: 'center' }} />
          <h2 style={{ margin: 0 }}>Entrar no F5 pelo computador?</h2>
          <p style={{ margin: 0, color: '#475569', lineHeight: 1.5 }}>Pedido de: <b>{info.agent || 'um computador'}</b>.<br />Toque no número que aparece na tela do computador. Se você não pediu isso, toque em Cancelar.</p>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 10 }}>{info.options.map(n => <button key={n} type="button" style={btn} onClick={() => void choose(n)}>{n}</button>)}</div>
          <button type="button" onClick={onClose} style={{ background: 'none', border: 'none', color: '#64748b', textDecoration: 'underline', minHeight: 44, fontFamily: 'inherit' }}>Cancelar</button>
        </>
      )}
      {state === 'ok' && final && (<><Check size={44} color="#10B981" style={{ alignSelf: 'center' }} /><h2 style={{ margin: 0 }}>Login realizado com sucesso</h2><p style={{ margin: 0, color: '#475569', lineHeight: 1.6 }}>O seu login já foi realizado pelo computador. Faça com tranquilidade o seu tutorial por lá.</p></>)}
      {state === 'ok' && !final && (<><Check size={36} color="#10B981" style={{ alignSelf: 'center' }} /><h2 style={{ margin: 0 }}>Pronto!</h2><p style={{ margin: 0, color: '#475569' }}>O computador já está entrando. Pode olhar para a tela dele.</p><button type="button" className="ob-btn" style={{ minHeight: 48, borderRadius: 12, border: 'none', background: '#14A9D7', color: '#fff', fontWeight: 800 }} onClick={onClose}>Fechar</button></>)}
      {state === 'no' && (<><X size={36} color="#DC2626" style={{ alignSelf: 'center' }} /><h2 style={{ margin: 0 }}>Número diferente</h2><p style={{ margin: 0, color: '#475569' }}>Por segurança, o pedido foi cancelado. Gere outro QR Code no computador.</p><button type="button" style={{ minHeight: 48, borderRadius: 12, border: 'none', background: '#14A9D7', color: '#fff', fontWeight: 800 }} onClick={onClose}>Fechar</button></>)}
      {state === 'error' && (<><X size={36} color="#DC2626" style={{ alignSelf: 'center' }} /><p style={{ margin: 0, color: '#475569' }}>{err}</p><button type="button" style={{ minHeight: 48, borderRadius: 12, border: 'none', background: '#14A9D7', color: '#fff', fontWeight: 800 }} onClick={onClose}>Fechar</button></>)}
    </div>
  );
};

/** Câmera do celular lendo o QR Code do computador (sem enviar imagem a lugar nenhum: a leitura é no próprio aparelho). */
export const QrScanner: React.FC<{ onClose: () => void; final?: boolean }> = ({ onClose, final }) => {
  const video = useRef<HTMLVideoElement>(null);
  const [found, setFound] = useState('');
  const [err, setErr] = useState('');
  useEffect(() => {
    let stream: MediaStream | null = null; let raf = 0; let stop = false;
    const canvas = document.createElement('canvas');
    const loop = () => {
      const v = video.current;
      if (stop || !v) return;
      if (v.readyState >= 2 && v.videoWidth) {
        canvas.width = v.videoWidth; canvas.height = v.videoHeight;
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        if (ctx) {
          ctx.drawImage(v, 0, 0);
          const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
          const r = jsQR(img.data, img.width, img.height);
          const id = r?.data.match(ID_RE)?.[1];
          if (id && /\/qr\?s=/.test(r!.data)) { setFound(id); return; }
        }
      }
      raf = window.setTimeout(loop, 200) as unknown as number;
    };
    navigator.mediaDevices?.getUserMedia({ video: { facingMode: 'environment' }, audio: false })
      .then(s => { stream = s; if (video.current) { video.current.srcObject = s; void video.current.play(); } loop(); })
      .catch(() => setErr('Não foi possível abrir a câmera. Libere o acesso à câmera nas configurações do navegador.'));
    return () => { stop = true; window.clearTimeout(raf); stream?.getTracks().forEach(t => t.stop()); };
  }, []);
  if (found) return <QrApprove id={found} onClose={onClose} final={final} />;
  return (
    <div style={{ position: 'fixed', inset: 0, zIndex: 100002, background: '#000', display: 'flex', flexDirection: 'column' }} role="dialog" aria-label="Escanear QR Code">
      <video ref={video} playsInline muted style={{ flex: 1, width: '100%', objectFit: 'cover' }} />
      <div style={{ position: 'absolute', top: 'max(14px, env(safe-area-inset-top))', left: 14, right: 14, display: 'flex', justifyContent: 'space-between', alignItems: 'center', color: '#fff', fontWeight: 700 }}>
        <span>Aponte para o QR Code do computador</span>
        <button type="button" onClick={onClose} aria-label="Fechar" style={{ width: 44, height: 44, borderRadius: 22, border: 'none', background: 'rgba(255,255,255,.2)', color: '#fff' }}><X size={20} /></button>
      </div>
      {err && <div role="alert" style={{ position: 'absolute', bottom: 40, left: 20, right: 20, background: '#fff', color: '#b91c1c', padding: 14, borderRadius: 12, fontWeight: 700 }}>{err}</div>}
    </div>
  );
};

export const ScanQrButton: React.FC<{ label?: string; style?: React.CSSProperties; final?: boolean }> = ({ label = 'Escanear QR Code', style, final }) => {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 8, minHeight: 54, width: '100%', borderRadius: 12, border: 'none', background: '#14A9D7', color: '#fff', fontWeight: 800, fontSize: '1.02rem', cursor: 'pointer', fontFamily: 'inherit', ...style }}><Camera size={18} /> {label}</button>
      {open && <QrScanner onClose={() => setOpen(false)} final={final} />}
    </>
  );
};
