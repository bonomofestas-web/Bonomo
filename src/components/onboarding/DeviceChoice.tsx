import React from 'react';
import { Monitor, Smartphone } from 'lucide-react';
import { ScanQrButton } from '../auth/QrLogin';

const wrap: React.CSSProperties = { maxWidth: 520, margin: '0 auto', padding: 'max(24px, env(safe-area-inset-top)) 20px max(24px, env(safe-area-inset-bottom))', minHeight: '100svh', boxSizing: 'border-box', display: 'flex', flexDirection: 'column', justifyContent: 'center', gap: 16 };

/**
 * No celular, logo depois de criar a senha: recomenda fazer a introdução pelo computador e ensina a entrar lá pelo QR Code.
 * "Continuar por aqui" segue para a instalação do app; escolher o computador deixa a pessoa nesta tela de espera.
 */
export const DeviceChoice: React.FC<{ waiting: boolean; onPhone: () => void; onComputer: () => void }> = ({ waiting, onPhone, onComputer }) => (
  <div className="ob-wiz" style={wrap}>
    <div className="ob-num"><Monitor size={18} /> {waiting ? 'Estamos te aguardando no computador' : 'Uma recomendação'}</div>
    <h1 className="ob-title" style={{ fontSize: '1.6rem', margin: 0 }}>{waiting ? 'Perfeito, estamos te aguardando por lá.' : 'Para uma melhor experiência, faça a sua introdução pelo computador'}</h1>
    <ol style={{ margin: 0, paddingLeft: 20, color: 'var(--text)', lineHeight: 1.6, fontSize: '.95rem', display: 'flex', flexDirection: 'column', gap: 6 }}>
      <li>No computador, abra o F5 System e, na tela de login, toque em <b>Entrar com QR Code</b>.</li>
      <li>Aqui no celular, toque em <b>Escanear QR Code</b> e aponte a câmera para a tela do computador.</li>
      <li>Escolha o número que aparece no computador. Ele entra sozinho, já na sua conta.</li>
    </ol>
    <ScanQrButton final />
    {!waiting && <button type="button" className="ob-btn ghost" onClick={onPhone}><Smartphone size={16} /> Continuar por aqui</button>}
    {waiting && (
      <div style={{ marginTop: 28, textAlign: 'center' }}>
        <button type="button" onClick={onPhone} style={{ background: 'none', border: 'none', color: 'rgba(255,255,255,.3)', fontSize: '.74rem', textDecoration: 'underline', cursor: 'pointer', padding: 12, minHeight: 44, fontFamily: 'inherit' }}>Mudei de ideia e quero continuar por aqui</button>
      </div>
    )}
    {!waiting && <button type="button" onClick={onComputer} style={{ background: 'none', border: 'none', color: 'rgba(255,255,255,.3)', fontSize: '.74rem', textDecoration: 'underline', cursor: 'pointer', padding: 8, fontFamily: 'inherit' }}>Vou fazer pelo computador, só preciso aguardar</button>}
  </div>
);
export default DeviceChoice;
