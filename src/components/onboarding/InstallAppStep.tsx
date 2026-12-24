import React, { useState } from 'react';
import { Check, Download, Share, Smartphone } from 'lucide-react';
import { canPromptInstall, platformOf, promptInstall } from '../../utils/pwa';

/** Missão "coloque o F5 na tela inicial": passo a passo do aparelho; a pessoa marca que instalou ou deixa para depois. */
export const InstallAppStep: React.FC<{ onDone: () => void; onSkip: () => void }> = ({ onDone, onSkip }) => {
  const platform = platformOf();
  const [busy, setBusy] = useState(false);
  const install = async () => { setBusy(true); const ok = await promptInstall(); setBusy(false); if (ok) onDone(); };
  const steps = platform === 'ios'
    ? ['Toque no botão Compartilhar do Safari (quadrado com uma seta para cima).', 'Escolha "Adicionar à Tela de Início".', 'Toque em "Adicionar". O ícone do F5 aparece na sua tela.']
    : ['Toque nos três pontos no canto do navegador.', 'Escolha "Instalar app" ou "Adicionar à tela inicial".', 'Confirme. O ícone do F5 aparece na sua tela.'];
  return (
    <div className="ob-wiz" style={{ maxWidth: 520, margin: '0 auto', padding: 'max(24px, env(safe-area-inset-top)) 20px max(24px, env(safe-area-inset-bottom))', minHeight: '100svh', boxSizing: 'border-box', display: 'flex', flexDirection: 'column', justifyContent: 'center', gap: 16 }}>
      <div className="ob-num"><Smartphone size={18} /> Primeira missão</div>
      <h1 className="ob-title" style={{ fontSize: '1.7rem', margin: 0 }}>Coloque o F5 na tela inicial do seu celular</h1>
      <p className="ob-sub" style={{ margin: 0, fontSize: '.98rem' }}>Assim ele abre como um aplicativo de verdade, em tela cheia. Ao abrir o app instalado, você vai precisar entrar de novo, e o tutorial recomeça.</p>
      {platform === 'android' && canPromptInstall() && (
        <button type="button" className="ob-btn" disabled={busy} onClick={() => void install()}><Download size={16} /> Instalar agora</button>
      )}
      <ol style={{ margin: 0, paddingLeft: 20, color: 'var(--text, #cbd5e1)', lineHeight: 1.6, fontSize: '.95rem', display: 'flex', flexDirection: 'column', gap: 6 }}>
        {steps.map((t, i) => <li key={i}>{i === 0 && platform === 'ios' && <Share size={14} style={{ verticalAlign: '-2px', marginRight: 6 }} />}{t}</li>)}
      </ol>
      <button type="button" className="ob-btn" onClick={onDone}><Check size={16} /> Já instalei</button>
      <button type="button" className="ob-btn ghost" onClick={onSkip}>Fazer depois</button>
    </div>
  );
};
export default InstallAppStep;
