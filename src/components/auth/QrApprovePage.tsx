// /qr?s=<id>: aberto pela câmera do celular. Se esta aba tem sessão, pede a confirmação; senão explica o caminho certo.
import React, { useEffect, useState } from 'react';
import { supabase } from '../../lib/supabase';
import { QrApprove } from './QrLogin';

const QrApprovePage: React.FC = () => {
  const id = new URLSearchParams(window.location.search).get('s') || '';
  const [logged, setLogged] = useState<boolean | null>(null);
  useEffect(() => { void supabase.auth.getSession().then(({ data }) => setLogged(!!data.session)); }, []);
  const close = () => window.location.assign('/');
  if (logged === null) return null;
  if (logged && /^[0-9a-f-]{36}$/i.test(id)) return <QrApprove id={id} onClose={close} />;
  return (
    <div style={{ minHeight: '100svh', display: 'grid', placeItems: 'center', padding: 24, background: '#f6f8fb', color: '#0b1526', textAlign: 'center', fontFamily: 'Inter, sans-serif' }}>
      <div style={{ maxWidth: 420 }}>
        <h2 style={{ marginTop: 0 }}>Escaneie pelo aplicativo do F5</h2>
        <p style={{ lineHeight: 1.6, color: '#475569' }}>Para entrar no computador, abra o F5 System no celular em que você já está logado e toque em <b>Escanear QR Code</b>. A câmera do celular comum não consegue autorizar a entrada.</p>
        <button type="button" onClick={close} style={{ minHeight: 48, padding: '0 22px', borderRadius: 12, border: 'none', background: '#14A9D7', color: '#fff', fontWeight: 800 }}>Abrir o F5 System</button>
      </div>
    </div>
  );
};
export default QrApprovePage;
