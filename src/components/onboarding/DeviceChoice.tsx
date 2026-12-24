import React from 'react';
import { Monitor, Smartphone } from 'lucide-react';

/** No celular: recomenda o computador para o primeiro tutorial. "Vou para o computador" deixa a pessoa numa tela de espera. */
export const DeviceChoice: React.FC<{ waiting: boolean; onPhone: () => void; onComputer: () => void }> = ({ waiting, onPhone, onComputer }) => (
  <div className="ob-wiz" style={{ maxWidth: 520, margin: '0 auto', padding: 'max(24px, env(safe-area-inset-top)) 20px max(24px, env(safe-area-inset-bottom))', minHeight: '100svh', boxSizing: 'border-box', display: 'flex', flexDirection: 'column', justifyContent: 'center', gap: 16 }}>
    {waiting ? (
      <>
        <div className="ob-num"><Monitor size={18} /> Tudo certo</div>
        <h1 className="ob-title" style={{ fontSize: '1.7rem', margin: 0 }}>Perfeito, estamos te aguardando por lá.</h1>
        <p className="ob-sub" style={{ margin: 0, fontSize: '.98rem' }}>Entre no sistema pelo computador, com o mesmo e-mail e senha, e o tutorial começa na tela grande.</p>
        <div style={{ marginTop: 48, textAlign: 'center' }}>
          <button type="button" onClick={onPhone} style={{ background: 'none', border: 'none', color: 'rgba(255,255,255,.28)', fontSize: '.74rem', textDecoration: 'underline', cursor: 'pointer', padding: 12, minHeight: 44 }}>Mudei de ideia e quero continuar por aqui</button>
        </div>
      </>
    ) : (
      <>
        <div className="ob-num"><Monitor size={18} /> Uma recomendação</div>
        <h1 className="ob-title" style={{ fontSize: '1.7rem', margin: 0 }}>Recomendamos fazer este primeiro tutorial pelo computador</h1>
        <p className="ob-sub" style={{ margin: 0, fontSize: '.98rem' }}>A tela é maior e fica mais fácil de acompanhar. Se preferir, dá para fazer tudo pelo celular também.</p>
        <button type="button" className="ob-btn" onClick={onComputer}><Monitor size={16} /> Vou para o computador</button>
        <button type="button" className="ob-btn ghost" onClick={onPhone}><Smartphone size={16} /> Continuar por aqui</button>
      </>
    )}
  </div>
);
export default DeviceChoice;
